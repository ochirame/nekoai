import { parseHHMM, currentMinutes, isQuietHours } from '../utils/time';

jest.mock('../config', () => ({
  config: {
    ...jest.requireActual('../config').config,
    quietHoursStart: '22:00',
    quietHoursEnd: '08:00',
    timezone: 'UTC',
  },
}));

describe('Time Utilities', () => {
  test('parseHHMM parses valid times', () => {
    expect(parseHHMM('00:00')).toBe(0);
    expect(parseHHMM('09:30')).toBe(570);
    expect(parseHHMM('23:59')).toBe(1439);
  });

  test('parseHHMM rejects invalid times', () => {
    expect(parseHHMM('24:00')).toBeNull();
    expect(parseHHMM('9:00')).toBeNull();
    expect(parseHHMM('12:60')).toBeNull();
    expect(parseHHMM('noon')).toBeNull();
  });

  test('currentMinutes respects timezone', () => {
    const now = new Date('2026-01-01T12:34:00Z');
    expect(currentMinutes('UTC', now)).toBe(12 * 60 + 34);
  });

  test('detects quiet hours across midnight', () => {
    expect(isQuietHours(new Date('2026-01-01T23:30:00Z'), 'UTC')).toBe(true);
    expect(isQuietHours(new Date('2026-01-01T03:00:00Z'), 'UTC')).toBe(true);
    expect(isQuietHours(new Date('2026-01-01T12:00:00Z'), 'UTC')).toBe(false);
  });

  test('quiet hours boundaries are start-inclusive and end-exclusive', () => {
    expect(isQuietHours(new Date('2026-01-01T22:00:00Z'), 'UTC')).toBe(true);
    expect(isQuietHours(new Date('2026-01-01T08:00:00Z'), 'UTC')).toBe(false);
  });
});
