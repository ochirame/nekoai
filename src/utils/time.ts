import { config } from '../config';

/** Parse an "HH:MM" string into minutes since midnight. Returns null if invalid. */
export function parseHHMM(value: string): number | null {
  const match = /^([01]\d|2[0-3]):([0-5]\d)$/.exec(value.trim());
  if (!match) return null;
  return Number(match[1]) * 60 + Number(match[2]);
}

/** Current minutes since midnight in the configured timezone. */
export function currentMinutes(timeZone: string = config.timezone, now: Date = new Date()): number {
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone,
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  }).formatToParts(now);
  const hour = Number(parts.find((p) => p.type === 'hour')?.value ?? '0');
  const minute = Number(parts.find((p) => p.type === 'minute')?.value ?? '0');
  return hour * 60 + minute;
}

/**
 * Returns true when the current time falls inside the configured quiet hours.
 * Supports windows that cross midnight (e.g. 22:00 → 08:00).
 */
export function isQuietHours(now: Date = new Date(), timeZone: string = config.timezone): boolean {
  const start = parseHHMM(config.quietHoursStart);
  const end = parseHHMM(config.quietHoursEnd);
  if (start === null || end === null || start === end) return false;

  const current = currentMinutes(timeZone, now);
  if (start < end) return current >= start && current < end;
  return current >= start || current < end;
}
