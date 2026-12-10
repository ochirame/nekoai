import { CronJob } from 'cron';
import { config } from '../config';

/**
 * Validate a cron expression and return the next run timestamp (ms).
 * Throws if the expression is invalid.
 */
export function getNextRun(expression: string, timeZone: string = config.timezone): number {
  const job = new CronJob(expression, () => undefined, null, false, timeZone);
  const next = job.nextDate();
  return next.toJSDate().getTime();
}

export function isValidCron(expression: string, timeZone: string = config.timezone): boolean {
  try {
    getNextRun(expression, timeZone);
    return true;
  } catch {
    return false;
  }
}
