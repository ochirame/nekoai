import {
  WASocket,
  makeWASocket,
  DisconnectReason,
  useMultiFileAuthState,
  Browsers,
  WAMessage,
  makeCacheableSignalKeyStore,
  fetchLatestWaWebVersion,
  fetchLatestBaileysVersion,
  downloadMediaMessage,
} from '@whiskeysockets/baileys';
import { rm } from 'fs/promises';
import pino from 'pino';
import qrcode from 'qrcode-terminal';
import { Boom } from '@hapi/boom';
import { config } from '../config';
import { logger } from '../utils/logger';
import { userRepo, adminRepo, blockRepo, groupSettingsRepo } from '../database';
import { getCommand, parseCommand, checkPermissions, checkRateLimit } from '../commands/registry';
import { getAIResponse } from '../ai';
import { registerSender, registerMediaDownloader, setConnected } from '../services/whatsapp';
import { canBypassMaintenance, registerOwnerLid, isOwner as isOwnerJid, isKnownOwnerLid } from '../middleware/access';
import { toBareJid, sameJid } from '../utils/validation';

let sock: WASocket | null = null;
let isShuttingDown = false;
let reconnectAttempts = 0;
let replacedCount = 0;
let openAt = 0;
let cachedWaVersion: [number, number, number] | null = null;

/**
 * WhatsApp rejects handshakes from outdated web-client versions with a
 * 405 "Connection Failure". The version bundled with Baileys goes stale, so
 * fetch the current one from WhatsApp (cached for the process lifetime).
 */
async function getWaVersion(): Promise<[number, number, number] | undefined> {
  if (cachedWaVersion) return cachedWaVersion;

  const candidates: Array<{ name: string; fn: () => Promise<any> }> = [
    { name: 'WhatsApp Web', fn: () => fetchLatestWaWebVersion({ timeout: 15000 }) },
    { name: 'Baileys', fn: () => fetchLatestBaileysVersion({ timeout: 15000 }) },
  ];

  for (const { name, fn } of candidates) {
    try {
      const result: any = await fn();
      const version = result?.version;
      if (result?.isLatest && Array.isArray(version) && version.length === 3) {
        cachedWaVersion = version as [number, number, number];
        logger.info({ version: cachedWaVersion, source: name }, 'Using latest WhatsApp Web version');
        return cachedWaVersion;
      }
      logger.warn({ source: name, error: result?.error?.message }, 'Version source unavailable');
    } catch (error: any) {
      logger.warn({ source: name, error: error.message }, 'Failed to fetch WhatsApp Web version');
    }
  }

  logger.warn('Using Baileys bundled WhatsApp Web version; a 405 may occur if it is outdated');
  return undefined;
}

/**
 * Resolve LID (Linked Identity) to PN (Phone Number) using Baileys' lidMapping.
 * WhatsApp may send messages from LID (e.g., 123456789@lid) instead of PN (e.g., 6281234567890@s.whatsapp.net).
 * This ensures owner/admin checks work regardless of which identifier is used.
 */
// Cache for LID -> PN resolutions
const lidToPnCache = new Map<string, string>();

async function resolveLidToPn(jid: string): Promise<string> {
  // Already a PN (s.whatsapp.net) or group JID → return as-is
  if (!jid.endsWith('@lid')) {
    return jid;
  }

  // Fast path: a LID already known to belong to the owner.
  if (isKnownOwnerLid(jid)) {
    lidToPnCache.set(jid, config.ownerJid);
    return config.ownerJid;
  }

  // Check cache first
  if (lidToPnCache.has(jid)) {
    return lidToPnCache.get(jid)!;
  }

  // Baileys 6.7.x does not expose `signalRepository.lidMapping`, so resolve
  // only when the API is actually present. Never block the message pipeline
  // waiting for it — unresolved LIDs are simply used as-is.
  const lidMapping = (sock?.signalRepository as any)?.lidMapping;
  if (lidMapping) {
    try {
      const pn = await lidMapping.getPNForLID(jid);
      if (pn) {
        lidToPnCache.set(jid, pn);
        logger.info({ lid: jid, pn }, '✅ Resolved LID to PN via lidMapping');
        registerOwnerLid(jid, pn);
        return pn;
      }
      logger.debug({ jid }, 'getPNForLID returned null/undefined');
    } catch (error: any) {
      logger.debug({ lid: jid, error: error.message }, 'LID resolution via lidMapping failed');
    }
  }

  logger.debug({ jid }, 'LID not resolvable yet, using LID as-is');
  return jid;
}

/** Clear LID cache (for testing) */
export function clearLidCache(): void {
  lidToPnCache.clear();
}

// Check if bot should respond in group
async function shouldRespondInGroup(groupJid: string, message: WAMessage): Promise<boolean> {
  const settings = await groupSettingsRepo.getByJid(groupJid);
  if (!settings || !settings.aiEnabled) return false;

  const botJid = sock?.user?.id;
  const mentionedJids =
    message.message?.extendedTextMessage?.contextInfo?.mentionedJid ||
    message.message?.imageMessage?.contextInfo?.mentionedJid ||
    message.message?.videoMessage?.contextInfo?.mentionedJid ||
    message.message?.documentMessage?.contextInfo?.mentionedJid ||
    [];
  const mentioned = botJid ? mentionedJids.some((jid) => sameJid(jid, botJid)) : false;
  const body = getMessageText(message);

  if (settings.aiMentionOnly) {
    return mentioned || body.startsWith(config.prefix + 'ai');
  }
  return true;
}

// Extract text from message
function getMessageText(message: WAMessage): string {
  if (message.message?.conversation) return message.message.conversation;
  if (message.message?.extendedTextMessage?.text) return message.message.extendedTextMessage.text;
  if (message.message?.imageMessage?.caption) return message.message.imageMessage.caption;
  if (message.message?.videoMessage?.caption) return message.message.videoMessage.caption;
  if (message.message?.documentMessage?.caption) return message.message.documentMessage.caption;
  if (message.message?.buttonsResponseMessage?.selectedButtonId) return message.message.buttonsResponseMessage.selectedButtonId;
  if (message.message?.listResponseMessage?.singleSelectReply?.selectedRowId) {
    return message.message.listResponseMessage.singleSelectReply.selectedRowId;
  }
  return '';
}

// Detect media type for graceful fallbacks when no text is available
function getMediaType(message: WAMessage): string | null {
  const m = message.message;
  if (!m) return null;
  if (m.imageMessage) return 'image';
  if (m.videoMessage) return 'video';
  if (m.documentMessage) return 'document';
  if (m.audioMessage) return 'audio';
  if (m.stickerMessage) return 'sticker';
  return null;
}

// Get sender name
function getSenderName(message: WAMessage): string | undefined {
  return message.pushName || undefined;
}

// Send reply helper
async function sendReply(jid: string, text: string, quoted?: WAMessage): Promise<void> {
  if (!sock) return;
  // Baileys expects the full WAMessage in `quoted`, not just its key.
  await sock.sendMessage(jid, { text }, quoted ? { quoted } : undefined);
}

// Send reaction
async function sendReaction(jid: string, emoji: string, message: WAMessage): Promise<void> {
  if (!sock) return;
  await sock.sendMessage(jid, {
    react: { text: emoji, key: message.key },
  });
}

async function sendSticker(jid: string, sticker: Buffer, quoted?: WAMessage): Promise<void> {
  if (!sock) return;
  await sock.sendMessage(jid, { sticker }, quoted ? { quoted } : undefined);
}

function getQuotedMessage(message: WAMessage): WAMessage | null {
  const m: any = message.message;
  const ctx =
    m?.extendedTextMessage?.contextInfo ||
    m?.imageMessage?.contextInfo ||
    m?.videoMessage?.contextInfo ||
    m?.documentMessage?.contextInfo ||
    m?.stickerMessage?.contextInfo;
  const quoted = ctx?.quotedMessage;
  if (!quoted) return null;
  // Rehydrate a minimal WAMessage so Baileys' downloadMediaMessage can read it.
  return {
    key: {
      remoteJid: message.key.remoteJid,
      fromMe: false,
      id: ctx?.stanzaId,
      participant: ctx?.participant,
    },
    message: quoted,
  } as WAMessage;
}

function getImageMessage(msg: WAMessage | null | undefined): any | null {
  const m: any = msg?.message;
  return m?.imageMessage || m?.ephemeralMessage?.message?.imageMessage || m?.viewOnceMessage?.message?.imageMessage || null;
}

async function downloadImageFromMessage(msg: WAMessage): Promise<Buffer> {
  const buffer = await downloadMediaMessage(
    msg,
    'buffer',
    {},
    { logger: pino({ level: 'silent' }) as any, reuploadRequest: sock!.updateMediaMessage }
  );
  return buffer as Buffer;
}

// Handle incoming messages
async function handleMessage(message: WAMessage): Promise<void> {
  if (!message.key.remoteJid || message.key.fromMe) return; // Ignore own messages

  const remoteJid = message.key.remoteJid;
  const participant = message.key.participant as string | undefined;
  const senderJid = toBareJid(participant || remoteJid);
  // Resolve LID to PN early so all downstream logic uses consistent PN
  const resolvedSenderJid = await resolveLidToPn(senderJid);
  
  // DEBUG: Log JIDs for troubleshooting
  logger.info({ 
    senderJid, 
    resolvedSenderJid, 
    ownerJid: config.ownerJid,
    isOwner: isOwnerJid(resolvedSenderJid),
    remoteJid,
    participant
  }, '🔍 Incoming message JID debug');
  
  const isGroup = remoteJid.endsWith('@g.us');
  const groupJid = isGroup ? remoteJid : null;
  const body = getMessageText(message);
  const senderName = getSenderName(message);

  // Ensure user exists in DB (use resolved PN)
  let user = await userRepo.getByJid(resolvedSenderJid);
  if (!user) {
    user = await userRepo.create(resolvedSenderJid, senderName);
  } else if (senderName && user.name !== senderName) {
    await userRepo.updateName(user.id, senderName);
  }

  // Check blocklist (use resolved PN)
  if (await blockRepo.isBlocked(resolvedSenderJid)) {
    logger.debug({ senderJid: resolvedSenderJid }, 'Blocked user tried to message');
    return;
  }

  // Admin/Owner status — use access.isOwner so owner LIDs are honored too.
  const isOwner = isOwnerJid(resolvedSenderJid);
  const isAdmin = isOwner || await adminRepo.isAdmin(resolvedSenderJid);

  // Check maintenance mode (use resolved JID)
  if (!(await canBypassMaintenance(resolvedSenderJid))) {
    await sendReply(remoteJid, '🔧 Bot is in maintenance mode. Please try again later.', message);
    return;
  }

  // Rate limiting (use resolved JID)
  if (!checkRateLimit(resolvedSenderJid)) {
    await sendReaction(remoteJid, '⏳', message);
    await sendReply(remoteJid, '⏳ Too many requests. Please slow down.', message);
    return;
  }

  // Handle commands
  const parsed = parseCommand(body);
  if (parsed) {
    const command = getCommand(parsed.name);
    if (command) {
      // In groups, require /groupai on for ANY command (owner bypasses)
      if (isGroup && !isOwner) {
        const groupSettings = await groupSettingsRepo.getByJid(groupJid!);
        if (!groupSettings || !groupSettings.aiEnabled) {
          logger.debug({ groupJid, command: command.name }, 'Command ignored: group AI not enabled');
          return; // Silently ignore — bot stays quiet
        }
      }

      const ctx = {
        message,
        args: parsed.args,
        isGroup,
        isOwner,
        isAdmin,
        senderJid: resolvedSenderJid,
        senderName,
        reply: (text: string) => sendReply(remoteJid, text, message),
        react: (emoji: string) => sendReaction(remoteJid, emoji, message),
        sendSticker: (sticker: Buffer) => sendSticker(remoteJid, sticker, message),
        quotedMessage: getQuotedMessage(message) || undefined,
      };

      const allowed = await checkPermissions(ctx, command);
      if (!allowed) return;

      try {
        logger.info({ command: command.name, sender: resolvedSenderJid, isGroup }, 'Executing command');
        await command.handler(ctx);
      } catch (error: any) {
        logger.error({ error: error.message, command: command.name, sender: resolvedSenderJid }, 'Command error');
        await ctx.reply('❌ An error occurred while executing the command.');
      }
      return;
    }

    // Unknown command in a private chat: guide the user instead of sending
    // the raw command to the AI. Stay silent in groups to avoid noise.
    if (!isGroup) {
      await sendReply(
        remoteJid,
        `❓ Unknown command: ${config.prefix}${parsed.name}\nTry ${config.prefix}menu to see available commands.`,
        message
      );
    }
    return;
  }

  // Non-command messages: AI responses
  const mediaType = getMediaType(message);

  if (!body.trim()) {
    if (!mediaType) return;
    if (isGroup) {
      if (!groupJid || !(await shouldRespondInGroup(groupJid, message))) return;
    }
    const fallback: Record<string, string> = {
      image: '🖼️ I received your image, but I can only read text right now. Add a caption or send a text message and I will help!',
      video: '🎬 I received your video, but I can only read text right now. Send a text message and I will help!',
      document: '📄 I received your document, but I cannot open files yet. Paste the text or add a caption and I will help!',
      audio: '🎤 I received your voice note, but audio transcription is not enabled. Please send a text message instead.',
      sticker: '🙂 Nice sticker! Send me a text message if you need help.',
    };
    await sendReply(remoteJid, fallback[mediaType] || '📎 I can only read text messages right now.', message);
    return;
  }

  if (isGroup) {
    if (!groupJid || !(await shouldRespondInGroup(groupJid, message))) return;
  }

  // Private chat or group with AI enabled
  await sendReaction(remoteJid, '⏳', message);
  try {
    const response = await getAIResponse(user.id, body, config.defaultSystemPrompt);
    await sendReply(remoteJid, response.content, message);
    await sendReaction(remoteJid, '✅', message);
  } catch (error: any) {
    logger.error({ error: error.message, sender: senderJid }, 'AI response failed');
    await sendReaction(remoteJid, '❌', message);
    await sendReply(remoteJid, '❌ Sorry, I encountered an error. Please try again later.', message);
  }
}

// Handle group participants update (welcome)
async function handleGroupParticipantsUpdate(update: {
  id: string;
  participants: string[];
  action: string;
}): Promise<void> {
  if (update.action !== 'add') return;

  const groupJid = update.id;
  const settings = await groupSettingsRepo.getByJid(groupJid);
  if (!settings || !settings.welcomeEnabled) return;

  const template = settings.welcomeMessage || config.groupWelcomeMessage;

  for (const participant of update.participants) {
    const participantJid = toBareJid(participant);
    const welcomeText = template.replace(/\{user\}|@user/g, `@${participantJid.split('@')[0]}`);
    try {
      await sock?.sendMessage(groupJid, { text: welcomeText, mentions: [participantJid] });
    } catch (error: any) {
      logger.warn({ error: error.message, groupJid }, 'Failed to send welcome message');
    }
  }
}

// Connection loop
export async function connectToWhatsApp(): Promise<void> {
  const { state, saveCreds } = await useMultiFileAuthState('./data/auth');
  const version = await getWaVersion();

  // Use fetched version (latest) - Baileys v6.7.24+ supports current WhatsApp Web
  const useVersion = version || [2, 2412, 1];
  logger.info({ version: useVersion }, '🔧 Using WhatsApp Web version');

  sock = makeWASocket({
    version: useVersion,
    auth: {
      creds: state.creds,
      keys: makeCacheableSignalKeyStore(state.keys, pino({ level: 'silent' })),
    },
    printQRInTerminal: false,
    logger: pino({ level: 'silent' }),
    // Ubuntu Chrome works well for both QR and pairing
    browser: Browsers.ubuntu('Chrome'),
    markOnlineOnConnect: true,
    syncFullHistory: false,
  });

  // Allow other modules (broadcast, reminders) to send messages through the
  // active socket without importing Baileys.
  registerSender(async (jid: string, text: string) => {
    if (!sock) throw new Error('WhatsApp socket is not ready');
    await sock.sendMessage(jid, { text });
  });
  registerMediaDownloader(async (msg: WAMessage) => downloadImageFromMessage(msg));

  // Pairing code login.
  // Request the code only once the socket has completed the Noise handshake,
  // which is signalled by the first `qr` event. Requesting any earlier — even
  // after waitForSocketOpen() — makes WhatsApp terminate the socket with 428.
  let pairingCodeRequested = false;
  if (config.loginMethod === 'pairing' && config.pairingPhoneNumber) {
    const pairingPhone = config.pairingPhoneNumber.replace(/\D/g, '');
    if (pairingPhone !== config.pairingPhoneNumber) {
      logger.warn({ raw: config.pairingPhoneNumber, normalized: pairingPhone }, 'PAIRING_PHONE_NUMBER normalized to digits only');
    }
    if (pairingPhone.startsWith('0')) {
      logger.warn('PAIRING_PHONE_NUMBER starts with 0 — use country code (e.g. 62...) without the leading 0');
    }

    sock.ev.on('connection.update', async (update) => {
      if (!update.qr || pairingCodeRequested) return;
      pairingCodeRequested = true;
      logger.info({ phoneNumber: pairingPhone }, '🔗 Socket ready — requesting pairing code...');
      try {
        const code = await sock!.requestPairingCode(pairingPhone);
        logger.info({ phoneNumber: pairingPhone, code }, '🔗 Pairing code generated');
        console.log(`\n🔗 Pairing Code: ${code}`);
        console.log(`📱 On the bot's phone: WhatsApp → Linked Devices → Link a Device → Link with phone number instead`);
        console.log(`📞 Phone number: ${pairingPhone}`);
        console.log(`⏳ Enter the code within ~60 seconds.\n`);
      } catch (error: any) {
        logger.error({ error: error.message, phoneNumber: pairingPhone }, 'Failed to request pairing code');
        logger.error('Check that the number is active on WhatsApp, uses digits only with country code (e.g. 62...), and is not at the linked-device limit.');
        pairingCodeRequested = false; // Allow retry on the next connect
      }
    });
  }

  // QR code handling (only for QR login method)
  sock.ev.on('connection.update', (update) => {
    const { connection, lastDisconnect, qr } = update;
    logger.debug({ connection, hasQr: !!qr }, '🔄 Connection state update');
    if (qr && config.loginMethod === 'qr') {
      logger.info('QR code received. Scan with WhatsApp.');
      qrcode.generate(qr, { small: true });
    }

    if (connection === 'open') {
      setConnected(true);
      reconnectAttempts = 0;
      openAt = Date.now();
      logger.info('✅ Connected to WhatsApp!');
      console.log(`\n🤖 ${config.botName} is ready!`);
      console.log(`📱 Owner: ${config.ownerJid || 'Not set'}`);
      console.log(`⚙️ Prefix: ${config.prefix}`);
      console.log(`🧠 Model: ${config.model}\n`);
    }
    if (connection === 'close') {
      setConnected(false);
      const statusCode = (lastDisconnect?.error as Boom)?.output?.statusCode;
      const isLoggedOut = statusCode === DisconnectReason.loggedOut || statusCode === 401;
      const shouldReconnect = !isLoggedOut;
      logger.warn({ reason: lastDisconnect?.error, reconnect: shouldReconnect, statusCode }, 'Connection closed');

      // 440 "conflict/replaced" means another process or device is using the
      // same WhatsApp session. Reconnecting in a tight loop makes it worse, so
      // back off progressively and surface the real cause.
      const isReplaced = statusCode === 440;
      if (isReplaced) {
        if (Date.now() - openAt > 30000) replacedCount = 0;
        replacedCount++;
        logger.error(
          { replacedCount },
          '⚠️ Connection replaced (440). Another process/session is using these WhatsApp credentials. Ensure only ONE bot instance is running (and that the number is not linked elsewhere).'
        );
      }

      if (isLoggedOut) {
        // Auto-cleanup corrupted auth state
        logger.warn('🗑️ Auth state corrupted/logged out - removing auth files and restarting...');
        rm('./data/auth', { recursive: true, force: true })
          .then(() => logger.info('✅ Auth state removed'))
          .catch((e: Error) => logger.warn({ error: e.message }, 'Failed to remove auth state, will retry anyway'));
      }
      
      if (shouldReconnect && !isShuttingDown) {
        const delay = isReplaced
          ? Math.min(5000 * replacedCount, 60000)
          : Math.min(5000 * 2 ** reconnectAttempts, 60000);
        reconnectAttempts++;
        if (statusCode === 405) {
          logger.warn(
            'WhatsApp rejected the connection (405). This usually means the client version is outdated or the network/IP is blocked. Retrying...'
          );
        }
        setTimeout(connectToWhatsApp, delay);
      } else if (!shouldReconnect) {
        logger.error('Logged out. Please delete ./data/auth and restart.');
        if (!isShuttingDown) {
          setTimeout(connectToWhatsApp, 5000); // Retry after cleanup
        }
      }
    }
  });

  sock.ev.on('creds.update', saveCreds);

  sock.ev.on('messages.upsert', async ({ messages, type }) => {
    if (type !== 'notify') return;
    for (const message of messages) {
      if (message.key.fromMe) continue;
      try {
        await handleMessage(message);
      } catch (error: any) {
        logger.error({ error: error.message }, 'Unhandled message error');
      }
    }
  });

  sock.ev.on('groups.update', async (updates) => {
    for (const update of updates) {
      logger.debug({ id: update.id, subject: update.subject }, 'Group info updated');
    }
  });

  sock.ev.on('group-participants.update', async (update) => {
    try {
      await handleGroupParticipantsUpdate(update);
    } catch (error: any) {
      logger.warn({ error: error.message }, 'Failed to handle group participants update');
    }
  });

  // Contacts event - helps populate lidMapping for LID -> PN resolution
  sock.ev.on('contacts.upsert', async (contacts) => {
    for (const contact of contacts) {
      if (contact.lid && contact.id) {
        lidToPnCache.set(contact.lid, contact.id);
        logger.info({ lid: contact.lid, pn: contact.id }, '📇 Cached LID -> PN from contacts');
        // Register LID if it maps to owner PN
        registerOwnerLid(contact.lid, contact.id);
      }
    }
  });

  // Handle incoming call (reject)
  sock.ev.on('call', async (call: any[]) => {
    for (const c of call) {
      logger.info({ call: c }, 'Incoming call rejected');
      await sock?.rejectCall(c.from, c.info.callId);
    }
  });
}

// Graceful shutdown
export async function shutdown(): Promise<void> {
  logger.info('Shutting down...');
  isShuttingDown = true;
  setConnected(false);
  if (sock) {
    sock.end(undefined);
    sock = null;
  }
  logger.info('Goodbye!');
  process.exit(0);
}

process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);

// Export for testing
export { sock, handleMessage, getMessageText, getImageMessage, downloadImageFromMessage, sendSticker };