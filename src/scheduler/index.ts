import { CronJob } from 'cron';
import { reminderRepo, userRepo } from '../database';
import { sendToJid } from '../services/whatsapp';
import { getNextRun } from '../utils/cron';
import { isQuietHours } from '../utils/time';
import { logger } from '../utils/logger';

let reminderJob: CronJob | null = null;
let reminderJobRunning = false;

async function processDueReminders(): Promise<void> {
  if (reminderJobRunning) return;

  // Respect quiet hours: leave due reminders queued so they are delivered
  // once the quiet window ends.
  if (isQuietHours()) {
    logger.debug('Quiet hours active; deferring reminders');
    return;
  }

  reminderJobRunning = true;
  try {
    const due = await reminderRepo.getDue(50);
    for (const reminder of due) {
      try {
        const user = await userRepo.getById(reminder.userId);
        if (!user) {
          logger.warn({ reminderId: reminder.id }, 'Reminder owner no longer exists; deactivating');
          await reminderRepo.deactivate(reminder.id);
          continue;
        }

        await sendToJid(user.jid, `⏰ *Reminder*\n${reminder.message}`);

        try {
          const nextRun = getNextRun(reminder.schedule);
          await reminderRepo.updateNextRun(reminder.id, nextRun);
        } catch {
          logger.warn({ reminderId: reminder.id }, 'Invalid reminder schedule; deactivating');
          await reminderRepo.deactivate(reminder.id);
        }
      } catch (error: any) {
        logger.error({ error: error.message, reminderId: reminder.id }, 'Failed to send reminder');
      }
    }
  } finally {
    reminderJobRunning = false;
  }
}

export function startReminderScheduler(): void {
  if (reminderJob) return;
  reminderJob = new CronJob('* * * * *', processDueReminders, null, true);
  logger.info('Reminder scheduler started');
}

export function stopReminderScheduler(): void {
  if (reminderJob) {
    reminderJob.stop();
    reminderJob = null;
  }
}
