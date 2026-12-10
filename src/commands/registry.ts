import { Command, CommandContext } from '../types';
import { config } from '../config';
import { logger } from '../utils/logger';
import { userRepo, blockRepo, adminRepo, groupSettingsRepo, settingsRepo, reminderRepo } from '../database';
import { getAIResponse, resetConversation } from '../ai';
import { safeEvaluate } from '../utils/math';
import { getNextRun, isValidCron } from '../utils/cron';
import { sendToJid, downloadMedia } from '../services/whatsapp';
import { getBotStatus, formatBotStatus } from '../services/status';
import { Sticker, StickerTypes } from 'wa-sticker-formatter';
import { normalizeJid, truncate } from '../utils/validation';

/** Extract image message from a WA message object. */
function getImageMessage(msg: any): any | null {
  const m: any = msg?.message;
  return m?.imageMessage || m?.ephemeralMessage?.message?.imageMessage || m?.viewOnceMessage?.message?.imageMessage || null;
}

const commands: Map<string, Command> = new Map();
const aliases: Map<string, string> = new Map();

export function registerCommand(command: Command) {
  const name = command.name.toLowerCase();
  if (commands.has(name)) {
    logger.warn({ name }, 'Command already registered, overwriting');
  }
  commands.set(name, command);
  if (command.aliases) {
    for (const alias of command.aliases) {
      aliases.set(alias.toLowerCase(), name);
    }
  }
  logger.debug({ name, aliases: command.aliases }, 'Command registered');
}

export function getCommand(name: string): Command | undefined {
  const normalized = name.toLowerCase();
  const direct = commands.get(normalized);
  if (direct) return direct;
  const aliasTarget = aliases.get(normalized);
  if (aliasTarget) return commands.get(aliasTarget);
  return undefined;
}

export function getAllCommands(): Command[] {
  return Array.from(commands.values());
}

/** Split a string into tokens, keeping quoted strings together. */
function tokenize(input: string): string[] {
  const tokens: string[] = [];
  let current = '';
  let quote: '"' | "'" | null = null;
  let hasContent = false;

  for (const char of input) {
    if (quote) {
      if (char === quote) {
        quote = null;
      } else {
        current += char;
      }
      continue;
    }
    if (char === '"' || char === "'") {
      quote = char;
      hasContent = true;
      continue;
    }
    if (/\s/.test(char)) {
      if (hasContent || current) {
        tokens.push(current);
        current = '';
        hasContent = false;
      }
      continue;
    }
    current += char;
  }

  if (hasContent || current) tokens.push(current);
  return tokens;
}

export function parseCommand(text: string): { name: string; args: string[] } | null {
  const prefix = config.prefix;
  if (!text.startsWith(prefix)) return null;
  const withoutPrefix = text.slice(prefix.length).trim();
  if (!withoutPrefix) return null;
  const parts = tokenize(withoutPrefix);
  if (parts.length === 0) return null;
  const name = parts[0].toLowerCase();
  const args = parts.slice(1);
  return { name, args };
}

// Permission check middleware
export async function checkPermissions(ctx: CommandContext, command: Command): Promise<boolean> {
  // Blocklist
  if (await blockRepo.isBlocked(ctx.senderJid)) {
    await ctx.reply('⛔ You are blocked from using this bot.');
    return false;
  }

  // Owner only
  if (command.ownerOnly && !ctx.isOwner) {
    await ctx.reply('⛔ This command is only available to the bot owner.');
    return false;
  }

  // Admin only
  if (command.adminOnly && !ctx.isAdmin && !ctx.isOwner) {
    await ctx.reply('⛔ This command is only available to admins.');
    return false;
  }

  // Group only
  if (command.groupOnly && !ctx.isGroup) {
    await ctx.reply('⛔ This command can only be used in groups.');
    return false;
  }

  // Private only
  if (command.privateOnly && ctx.isGroup) {
    await ctx.reply('⛔ This command can only be used in private chats.');
    return false;
  }

  return true;
}

// Rate limiting (simple in-memory)
const rateLimitMap = new Map<string, number[]>();
let rateLimitSweepCounter = 0;

export function resetRateLimits(): void {
  rateLimitMap.clear();
  rateLimitSweepCounter = 0;
}

export function checkRateLimit(jid: string): boolean {
  const now = Date.now();
  const windowMs = config.rateLimitWindowMs;
  const maxRequests = config.rateLimitMaxRequests;

  const timestamps = rateLimitMap.get(jid) || [];
  const recent = timestamps.filter(ts => now - ts < windowMs);
  if (recent.length >= maxRequests) {
    rateLimitMap.set(jid, recent);
    return false;
  }
  recent.push(now);
  rateLimitMap.set(jid, recent);

  // Periodically drop stale keys so the map does not grow forever.
  if (++rateLimitSweepCounter % 500 === 0) {
    for (const [key, values] of rateLimitMap) {
      if (!values.some(ts => now - ts < windowMs)) {
        rateLimitMap.delete(key);
      }
    }
  }

  return true;
}

// Helper to get or create user
async function ensureUser(senderJid: string, senderName?: string) {
  let user = await userRepo.getByJid(senderJid);
  if (!user) {
    user = await userRepo.create(senderJid, senderName);
  }
  return user;
}

// Command implementations
// ============================================

// /menu
registerCommand({
  name: 'menu',
  description: 'Display all available commands',
  usage: '/menu',
  handler: async (ctx) => {
    const cmds = getAllCommands().filter(c => {
      if (c.ownerOnly && !ctx.isOwner) return false;
      if (c.adminOnly && !ctx.isAdmin && !ctx.isOwner) return false;
      if (c.groupOnly && !ctx.isGroup) return false;
      if (c.privateOnly && ctx.isGroup) return false;
      return true;
    });

    let text = `📋 *${config.botName} Commands*\n\n`;
    for (const cmd of cmds) {
      const prefix = config.prefix;
      text += `• ${prefix}${cmd.name}${cmd.aliases ? ` (${cmd.aliases.map(a => prefix + a).join(', ')})` : ''}\n`;
      text += `  ${cmd.description}\n`;
      text += `  Usage: ${cmd.usage}\n\n`;
    }
    await ctx.reply(text.trim());
  },
});

// /help
registerCommand({
  name: 'help',
  description: 'Show bot instructions',
  usage: '/help',
  handler: async (ctx) => {
    const text = `🤖 *${config.botName} Help*

I'm an AI-powered WhatsApp assistant. Here's how to use me:

*Basic Commands:*
${config.prefix}menu - List all commands
${config.prefix}help - Show this help
${config.prefix}ping - Check if I'm alive
${config.prefix}ai [question] - Ask me anything
${config.prefix}reset - Clear our conversation history

*Utility Commands:*
${config.prefix}time - Show current time
${config.prefix}calc [expression] - Calculate math (e.g. ${config.prefix}calc 2+2*3)
${config.prefix}translate [lang] [text] - Translate text
${config.prefix}summarize [text] - Summarize long text
${config.prefix}notifications [on/off] - Opt in/out of announcements

*Info Commands:*
${config.prefix}status - Bot status
${config.prefix}info - Bot information
${config.prefix}owner - Owner information

*Admin Commands (owner/admin only):*
${config.prefix}block [@user] - Block a user
${config.prefix}unblock [@user] - Unblock a user
${config.prefix}addadmin [@user] - Promote a user to admin (owner)
${config.prefix}removeadmin [@user] - Demote an admin (owner)
${config.prefix}admins - List bot admins
${config.prefix}broadcast [message] - Send to all users (owner only)
${config.prefix}enable - Re-enable the bot (owner)
${config.prefix}disable - Disable the bot for non-owners (owner)
${config.prefix}maintenance [on/off] - Toggle maintenance mode

*Group Commands:*
${config.prefix}groupai [on/off] - Toggle AI in group
${config.prefix}welcome [on/off] [msg] - Toggle welcome messages

*Reminders:*
${config.prefix}remind "cron" "message" - Set a reminder
${config.prefix}reminders - List your reminders
${config.prefix}cancelreminder [id] - Cancel a reminder

*Tips:*
- Mention me in groups to trigger AI (if enabled)
- Use ${config.prefix}ai before your question in private chat
- Conversation history is saved per user
- Use ${config.prefix}reset to start fresh

Need more help? Contact my owner!`;
    await ctx.reply(text);
  },
});

// /ping
registerCommand({
  name: 'ping',
  description: 'Check bot response time',
  usage: '/ping',
  handler: async (ctx) => {
    const start = Date.now();
    await ctx.reply('🏓 Pong!');
    const latency = Date.now() - start;
    await ctx.reply(`⚡ Latency: ${latency}ms`);
  },
});

// /ai
registerCommand({
  name: 'ai',
  description: 'Ask AI a question',
  usage: '/ai [your question]',
  aliases: ['ask'],
  handler: async (ctx) => {
    if (ctx.args.length === 0) {
      await ctx.reply(`❓ Please provide a question. Usage: ${config.prefix}ai [your question]`);
      return;
    }
    const question = ctx.args.join(' ');
    await ctx.react('⏳');

    try {
      const user = await ensureUser(ctx.senderJid, ctx.senderName);
      const response = await getAIResponse(user.id, question, config.defaultSystemPrompt);
      await ctx.reply(response.content);
      await ctx.react('✅');
    } catch (error: any) {
      logger.error({ error: error.message, sender: ctx.senderJid }, 'AI request failed');
      await ctx.react('❌');
      await ctx.reply('❌ Sorry, I encountered an error. Please try again later.');
    }
  },
});

// /reset
registerCommand({
  name: 'reset',
  description: 'Clear current conversation memory',
  usage: '/reset',
  handler: async (ctx) => {
    const user = await userRepo.getByJid(ctx.senderJid);
    if (!user) {
      await ctx.reply('No conversation history found.');
      return;
    }
    await resetConversation(user.id);
    await ctx.reply('🔄 Conversation history cleared. Starting fresh!');
  },
});

// /notifications
registerCommand({
  name: 'notifications',
  description: 'Opt in or out of bot broadcast notifications',
  usage: '/notifications [on/off]',
  aliases: ['notify'],
  handler: async (ctx) => {
    const user = await ensureUser(ctx.senderJid, ctx.senderName);

    if (ctx.args.length === 0) {
      await ctx.reply(
        `🔔 Notifications are currently ${user.notificationsEnabled ? 'ON' : 'OFF'}.\n` +
          `Use ${config.prefix}notifications on to receive occasional announcements, or ${config.prefix}notifications off to opt out.`
      );
      return;
    }

    const value = ctx.args[0].toLowerCase();
    if (value === 'on' || value === 'true' || value === '1') {
      await userRepo.setNotifications(user.id, true);
      await ctx.reply('🔔 Notifications enabled. You will receive occasional announcements.');
    } else if (value === 'off' || value === 'false' || value === '0') {
      await userRepo.setNotifications(user.id, false);
      await ctx.reply('🔕 Notifications disabled. You will no longer receive announcements.');
    } else {
      await ctx.reply('❌ Invalid value. Use "on" or "off".');
    }
  },
});

// /status
registerCommand({
  name: 'status',
  description: 'Show bot status',
  usage: '/status',
  handler: async (ctx) => {
    await ctx.reply(formatBotStatus(getBotStatus()));
  },
});

// /info
registerCommand({
  name: 'info',
  description: 'Show bot information',
  usage: '/info',
  handler: async (ctx) => {
    const text = `ℹ️ *${config.botName} Information*

🤖 Name: ${config.botName}
🔧 Version: 1.0.0
🧠 AI Provider: 9Router (OpenAI-compatible)
📱 WhatsApp Library: Baileys
💾 Database: SQLite
⚙️ Prefix: ${config.prefix}
👑 Owner: ${config.ownerJid || 'Not set'}

*Features:*
• AI Conversation with context memory
• Per-user conversation history
• Group AI with mention/prefix trigger
• Admin system with blocklist
• Scheduled reminders
• Rate limiting
• Multi-language support

*Source:* https://github.com/ochirame/nekoai`;
    await ctx.reply(text);
  },
});

// /owner
registerCommand({
  name: 'owner',
  description: 'Show owner information',
  usage: '/owner',
  handler: async (ctx) => {
    if (!config.ownerJid) {
      await ctx.reply('Owner not configured.');
      return;
    }
    const text = `👑 *Bot Owner*

JID: ${config.ownerJid}
Contact: wa.me/${config.ownerJid.split('@')[0]}`;
    await ctx.reply(text);
  },
});

// /time
registerCommand({
  name: 'time',
  description: 'Display current time',
  usage: '/time',
  handler: async (ctx) => {
    const now = new Date();
    const options: Intl.DateTimeFormatOptions = {
      timeZone: config.timezone,
      weekday: 'long',
      year: 'numeric',
      month: 'long',
      day: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
    };
    const formatted = now.toLocaleString('en-US', options);
    await ctx.reply(`🕐 Current time (${config.timezone}):\n${formatted}`);
  },
});

// /calc
registerCommand({
  name: 'calc',
  description: 'Perform safe mathematical calculations',
  usage: '/calc [expression]',
  aliases: ['calculate', 'math'],
  handler: async (ctx) => {
    if (ctx.args.length === 0) {
      await ctx.reply(`🔢 Please provide an expression. Usage: ${config.prefix}calc 2 + 2 * 3`);
      return;
    }
    const expression = ctx.args.join(' ');
    try {
      const result = safeEvaluate(expression);
      await ctx.reply(`🔢 *Calculation Result*\n\`${expression}\` = **${result}**`);
    } catch (error: any) {
      await ctx.reply(`❌ Invalid expression: ${error.message}`);
    }
  },
});

// /translate
registerCommand({
  name: 'translate',
  description: 'Translate text to target language',
  usage: '/translate [language] [text]',
  aliases: ['tr'],
  handler: async (ctx) => {
    if (ctx.args.length < 2) {
      await ctx.reply(`🌐 Usage: ${config.prefix}translate [language] [text]\nExample: ${config.prefix}translate id Hello world`);
      return;
    }
    const targetLang = ctx.args[0];
    const text = ctx.args.slice(1).join(' ');
    await ctx.react('⏳');

    try {
      const user = await ensureUser(ctx.senderJid, ctx.senderName);
      const prompt = `Translate the following text to ${targetLang}. Only return the translation, nothing else:\n\n${text}`;
      const response = await getAIResponse(user.id, prompt, 'You are a professional translator.');
      await ctx.reply(`🌐 *Translation (${targetLang})*\n${response.content}`);
      await ctx.react('✅');
    } catch (error: any) {
      logger.error({ error: error.message }, 'Translation failed');
      await ctx.react('❌');
      await ctx.reply('❌ Translation failed. Please try again.');
    }
  },
});

// /summarize
registerCommand({
  name: 'summarize',
  description: 'Summarize long text',
  usage: '/summarize [text]',
  aliases: ['summary', 'tl;dr'],
  handler: async (ctx) => {
    if (ctx.args.length === 0) {
      await ctx.reply(`📝 Usage: ${config.prefix}summarize [text to summarize]`);
      return;
    }
    const text = ctx.args.join(' ');
    await ctx.react('⏳');

    try {
      const user = await ensureUser(ctx.senderJid, ctx.senderName);
      const prompt = `Summarize the following text concisely, keeping key points:\n\n${text}`;
      const response = await getAIResponse(user.id, prompt, 'You are a helpful assistant that creates concise summaries.');
      await ctx.reply(`📝 *Summary*\n${response.content}`);
      await ctx.react('✅');
    } catch (error: any) {
      logger.error({ error: error.message }, 'Summarization failed');
      await ctx.react('❌');
      await ctx.reply('❌ Summarization failed. Please try again.');
    }
  },
});

// Admin commands
// ============================================

// /block
registerCommand({
  name: 'block',
  description: 'Block a user (admin only)',
  usage: '/block @user [reason]',
  adminOnly: true,
  handler: async (ctx) => {
    if (ctx.args.length === 0) {
      await ctx.reply(`⛔ Usage: ${config.prefix}block @user [reason]`);
      return;
    }
    const targetJid = normalizeJid(ctx.args[0]);
    const reason = ctx.args.slice(1).join(' ') || 'No reason provided';

    if (targetJid === config.ownerJid) {
      await ctx.reply('⛔ Cannot block the bot owner.');
      return;
    }

    await blockRepo.add(targetJid, ctx.senderJid, reason);
    await ctx.reply(`⛔ User ${targetJid} has been blocked.\nReason: ${reason}`);
  },
});

// /unblock
registerCommand({
  name: 'unblock',
  description: 'Unblock a user (admin only)',
  usage: '/unblock @user',
  adminOnly: true,
  handler: async (ctx) => {
    if (ctx.args.length === 0) {
      await ctx.reply(`⛔ Usage: ${config.prefix}unblock @user`);
      return;
    }
    const targetJid = normalizeJid(ctx.args[0]);
    await blockRepo.remove(targetJid);
    await ctx.reply(`✅ User ${targetJid} has been unblocked.`);
  },
});

// /addadmin (owner only)
registerCommand({
  name: 'addadmin',
  description: 'Promote a user to bot admin (owner only)',
  usage: '/addadmin @user',
  ownerOnly: true,
  handler: async (ctx) => {
    if (ctx.args.length === 0) {
      await ctx.reply(`👑 Usage: ${config.prefix}addadmin @user`);
      return;
    }
    const targetJid = normalizeJid(ctx.args[0]);
    if (await adminRepo.isAdmin(targetJid)) {
      await ctx.reply(`ℹ️ ${targetJid} is already an admin.`);
      return;
    }
    await adminRepo.add(targetJid, ctx.senderJid);
    await ctx.reply(`✅ ${targetJid} is now a bot admin.`);
  },
});

// /removeadmin (owner only)
registerCommand({
  name: 'removeadmin',
  description: 'Demote a bot admin (owner only)',
  usage: '/removeadmin @user',
  ownerOnly: true,
  handler: async (ctx) => {
    if (ctx.args.length === 0) {
      await ctx.reply(`👑 Usage: ${config.prefix}removeadmin @user`);
      return;
    }
    const targetJid = normalizeJid(ctx.args[0]);
    await adminRepo.remove(targetJid);
    await ctx.reply(`✅ ${targetJid} is no longer a bot admin.`);
  },
});

// /admins
registerCommand({
  name: 'admins',
  description: 'List bot admins',
  usage: '/admins',
  adminOnly: true,
  handler: async (ctx) => {
    const admins = await adminRepo.getAll();
    if (admins.length === 0) {
      await ctx.reply('👑 No extra admins configured. The owner is always an admin.');
      return;
    }
    let text = '👑 *Bot Admins*\n\n';
    for (const admin of admins) {
      text += `• ${admin.jid}\n`;
    }
    await ctx.reply(text.trim());
  },
});

// /broadcast (owner only)
registerCommand({
  name: 'broadcast',
  description: 'Send message to all users (owner only)',
  usage: '/broadcast [message]',
  ownerOnly: true,
  handler: async (ctx) => {
    if (ctx.args.length === 0) {
      await ctx.reply(`📢 Usage: ${config.prefix}broadcast [message]`);
      return;
    }
    const message = ctx.args.join(' ');
    const users = (await userRepo.getAll()).filter((u) => u.notificationsEnabled);
    let sent = 0;
    let failed = 0;

    if (users.length === 0) {
      await ctx.reply('📢 No users have opted in to notifications yet. Ask them to use /notifications on.');
      return;
    }

    await ctx.reply(`📢 Broadcasting to ${users.length} opted-in users...`);

    for (const user of users) {
      try {
        await sendToJid(user.jid, `📢 *Broadcast from ${config.botName}*\n\n${message}`);
        sent++;
      } catch (error: any) {
        logger.warn({ error: error.message, jid: user.jid }, 'Broadcast delivery failed');
        failed++;
      }
    }

    await ctx.reply(`📢 Broadcast complete: ${sent} sent, ${failed} failed.`);
  },
});

// /enable and /disable (owner only)
registerCommand({
  name: 'disable',
  description: 'Disable the bot for everyone except the owner',
  usage: '/disable',
  ownerOnly: true,
  handler: async (ctx) => {
    await settingsRepo.set('maintenance_mode', 'true');
    await ctx.reply('🛑 Bot disabled. Only the owner will get responses. Use /enable to turn it back on.');
  },
});

registerCommand({
  name: 'enable',
  description: 'Re-enable the bot for everyone',
  usage: '/enable',
  ownerOnly: true,
  handler: async (ctx) => {
    await settingsRepo.set('maintenance_mode', 'false');
    await ctx.reply('✅ Bot enabled. Everyone can use the bot again.');
  },
});

// /maintenance
registerCommand({
  name: 'maintenance',
  description: 'Toggle maintenance mode (owner only)',
  usage: '/maintenance [on/off]',
  ownerOnly: true,
  handler: async (ctx) => {
    if (ctx.args.length === 0) {
      const current = await settingsRepo.get('maintenance_mode') === 'true';
      await ctx.reply(`🔧 Maintenance mode is currently ${current ? 'ON' : 'OFF'}.`);
      return;
    }
    const value = ctx.args[0].toLowerCase();
    if (value === 'on' || value === 'true' || value === '1') {
      await settingsRepo.set('maintenance_mode', 'true');
      await ctx.reply('🔧 Maintenance mode enabled. Bot will not respond to non-owners.');
    } else if (value === 'off' || value === 'false' || value === '0') {
      await settingsRepo.set('maintenance_mode', 'false');
      await ctx.reply('✅ Maintenance mode disabled. Bot is back online.');
    } else {
      await ctx.reply('❌ Invalid value. Use "on" or "off".');
    }
  },
});

// Group commands
// ============================================

// /groupai
registerCommand({
  name: 'groupai',
  description: 'Toggle AI replies in group (admin only)',
  usage: '/groupai [on/off]',
  adminOnly: true,
  groupOnly: true,
  handler: async (ctx) => {
    const groupJid = ctx.message.key.remoteJid!;
    let settings = await groupSettingsRepo.getByJid(groupJid);
    if (!settings) {
      settings = await groupSettingsRepo.upsert({
        jid: groupJid,
        aiEnabled: config.groupAiEnabled,
        aiMentionOnly: config.groupAiMentionOnly,
        welcomeEnabled: config.groupWelcomeEnabled,
        welcomeMessage: config.groupWelcomeMessage,
      });
    }

    if (ctx.args.length === 0) {
      await ctx.reply(`🤖 Group AI is currently ${settings.aiEnabled ? 'ON' : 'OFF'}.`);
      return;
    }
    const value = ctx.args[0].toLowerCase();
    if (value === 'on' || value === 'true' || value === '1') {
      await groupSettingsRepo.upsert({ ...settings, aiEnabled: true });
      await ctx.reply('🤖 Group AI enabled. I will respond when mentioned.');
    } else if (value === 'off' || value === 'false' || value === '0') {
      await groupSettingsRepo.upsert({ ...settings, aiEnabled: false });
      await ctx.reply('🤖 Group AI disabled.');
    } else {
      await ctx.reply('❌ Invalid value. Use "on" or "off".');
    }
  },
});

// /welcome
registerCommand({
  name: 'welcome',
  description: 'Toggle welcome messages in group (admin only)',
  usage: '/welcome [on/off] [message]',
  adminOnly: true,
  groupOnly: true,
  handler: async (ctx) => {
    const groupJid = ctx.message.key.remoteJid!;
    let settings = await groupSettingsRepo.getByJid(groupJid);
    if (!settings) {
      settings = await groupSettingsRepo.upsert({
        jid: groupJid,
        aiEnabled: config.groupAiEnabled,
        aiMentionOnly: config.groupAiMentionOnly,
        welcomeEnabled: config.groupWelcomeEnabled,
        welcomeMessage: config.groupWelcomeMessage,
      });
    }

    if (ctx.args.length === 0) {
      await ctx.reply(`👋 Welcome messages are currently ${settings.welcomeEnabled ? 'ON' : 'OFF'}.`);
      return;
    }
    const value = ctx.args[0].toLowerCase();
    if (value === 'on' || value === 'true' || value === '1') {
      const customMsg = ctx.args.slice(1).join(' ') || config.groupWelcomeMessage;
      await groupSettingsRepo.upsert({ ...settings, welcomeEnabled: true, welcomeMessage: customMsg });
      await ctx.reply(`👋 Welcome messages enabled.\nMessage: ${customMsg}`);
    } else if (value === 'off' || value === 'false' || value === '0') {
      await groupSettingsRepo.upsert({ ...settings, welcomeEnabled: false });
      await ctx.reply('👋 Welcome messages disabled.');
    } else {
      await ctx.reply('❌ Invalid value. Use "on" or "off".');
    }
  },
});

// /sticker
registerCommand({
  name: 'sticker',
  description: 'Turn an image into a sticker (send/reply to an image)',
  usage: '/sticker [name] | [author]',
  aliases: ['s', 'stiker'],
  handler: async (ctx) => {
    const imageMessage = getImageMessage(ctx.message);
    const quotedImage = getImageMessage(ctx.quotedMessage);
    const target = imageMessage ? ctx.message : quotedImage ? ctx.quotedMessage : null;

    if (!target || !getImageMessage(target)) {
      await ctx.reply(
        `🖼️ Send an image with caption *${config.prefix}sticker*, or reply to an image with *${config.prefix}sticker*.\n` +
          `Optional: ${config.prefix}sticker pack name | author`
      );
      return;
    }

    // Parse optional "pack | author" (also accept "pack - author")
    const raw = ctx.args.join(' ').trim();
    let pack = config.botName || 'NekoAI';
    let author = ctx.senderName || 'NekoAI';
    if (raw) {
      const parts = raw.split('|').length > 1 ? raw.split('|') : raw.split(' - ');
      if (parts[0]?.trim()) pack = parts[0].trim();
      if (parts.slice(1).join('|').trim()) author = parts.slice(1).join('|').trim();
    }

    await ctx.react('⏳');
    try {
      const media = await downloadMedia(target);
      const sticker = new Sticker(media, {
        pack,
        author,
        type: StickerTypes.FULL,
        quality: 70,
      });
      const buffer = await sticker.toBuffer();
      if (ctx.sendSticker) {
        await ctx.sendSticker(buffer);
      }
      await ctx.react('✅');
    } catch (error: any) {
      logger.error({ error: error.message, sender: ctx.senderJid }, 'Sticker creation failed');
      await ctx.react('❌');
      await ctx.reply('❌ Gagal bikin stiker. Pastikan yang dikirim itu gambar (bukan video/GIF) lalu coba lagi.');
    }
  },
});

// Reminder commands
// ============================================

// /remind
registerCommand({
  name: 'remind',
  description: 'Set a personal reminder',
  usage: '/remind [cron] [message]',
  aliases: ['reminder'],
  handler: async (ctx) => {
    if (ctx.args.length < 2) {
      await ctx.reply(`⏰ Usage: ${config.prefix}remind [cron] [message]\nExample: ${config.prefix}remind "0 9 * * *" "Take a break"`);
      return;
    }
    const cronExpr = ctx.args[0];
    const message = ctx.args.slice(1).join(' ');

    if (!isValidCron(cronExpr)) {
      await ctx.reply('❌ Invalid cron expression. Use format: "minute hour day month weekday"');
      return;
    }

    const user = await ensureUser(ctx.senderJid, ctx.senderName);
    let nextRun: number;
    try {
      nextRun = getNextRun(cronExpr);
    } catch {
      await ctx.reply('❌ Could not schedule that reminder. Please check the cron expression.');
      return;
    }

    await reminderRepo.add(user.id, truncate(message, 500), cronExpr, nextRun);
    await ctx.reply(`⏰ Reminder set!\n📅 Schedule: ${cronExpr}\n💬 Message: ${truncate(message, 500)}`);
  },
});

// /reminders
registerCommand({
  name: 'reminders',
  description: 'List your reminders',
  usage: '/reminders',
  handler: async (ctx) => {
    const user = await userRepo.getByJid(ctx.senderJid);
    if (!user) {
      await ctx.reply('No reminders found.');
      return;
    }
    const reminders = await reminderRepo.getByUser(user.id);
    if (reminders.length === 0) {
      await ctx.reply('📭 No reminders set.');
      return;
    }
    let text = '⏰ *Your Reminders*\n\n';
    for (const r of reminders) {
      const status = r.isActive ? '🟢 Active' : '🔴 Inactive';
      text += `${status} ${r.message}\n📅 ${r.schedule}\n🆔 ${r.id}\n\n`;
    }
    await ctx.reply(text.trim());
  },
});

// /cancelreminder
registerCommand({
  name: 'cancelreminder',
  description: 'Cancel a reminder by ID',
  usage: '/cancelreminder [id]',
  handler: async (ctx) => {
    if (ctx.args.length === 0) {
      await ctx.reply(`❌ Usage: ${config.prefix}cancelreminder [id]`);
      return;
    }
    await reminderRepo.delete(ctx.args[0]);
    await ctx.reply('✅ Reminder cancelled.');
  },
});

logger.info({ count: commands.size }, 'All commands registered');