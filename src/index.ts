import { config } from './config';
import { logger } from './utils/logger';
import { initializeDatabase, adminRepo, userRepo } from './database';
import { connectToWhatsApp } from './connection';
import { startReminderScheduler } from './scheduler';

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