import { config } from './config';
import { logger } from './utils/logger';
import { initializeDatabase, adminRepo, userRepo } from './database';
import { connectToWhatsApp } from './connection';
import { startReminderScheduler } from './scheduler';

/**
 * Baileys 6.7.x has a fire-and-forget rejection in its message-retry path:
 * when an incoming message cannot be decrypted, it first asks the primary
 * phone to resend it (`sendPeerDataOperationMessage`). If WhatsApp answers
 * with `bad-request`, that promise is never awaited, so Node treats it as an
 * unhandled rejection and terminates the whole process — usually right after
 * "Connected to WhatsApp!" when offline messages arrive.
 *
 * Keep the bot alive and log it instead. The affected message is skipped, but
 * the connection and every later message keep working.
 */
process.on('unhandledRejection', (reason: any) => {
  const message = reason?.message ?? String(reason);
  const isRetryRejection = message === 'bad-request' || reason?.data === 400;

  if (isRetryRejection) {
    logger.warn(
      'WhatsApp rejected a message-retry request (known Baileys 6.7.x issue); skipping that message and staying connected'
    );
    return;
  }

  logger.error({ error: message, stack: reason?.stack }, 'Unhandled promise rejection (ignored to keep the bot running)');
});

async function main() {
  logger.info('Starting NekoAI...');
  logger.info({ botName: config.botName, model: config.model }, 'Configuration loaded');

  // Initialize database
  await initializeDatabase();

  // Ensure owner is admin
  if (config.ownerJid) {
    let owner = await userRepo.getByJid(config.ownerJid);
    if (!owner) {
      owner = await userRepo.create(config.ownerJid, 'Owner');
    }
    if (!(await adminRepo.isAdmin(config.ownerJid))) {
      await adminRepo.add(config.ownerJid, owner.id);
      logger.info({ ownerJid: config.ownerJid }, 'Owner added as admin');
    }
  }

  // Start WhatsApp connection
  await connectToWhatsApp();

  // Start reminder scheduler
  startReminderScheduler();

  logger.info('NekoAI started successfully');
}

main().catch((error) => {
  logger.fatal({ error: error.message, stack: error.stack }, 'Failed to start NekoAI');
  process.exit(1);
});