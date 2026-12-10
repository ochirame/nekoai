import { isValidJid, normalizeJid, toBareJid, sameJid, isGroupJid, truncate, sanitizeSingleLine } from '../utils/validation';

describe('Validation Utilities', () => {
  test('validates JIDs', () => {
    expect(isValidJid('6281234567890@s.whatsapp.net')).toBe(true);
    expect(isValidJid('123456789-123@g.us')).toBe(true);
    expect(isValidJid('not-a-jid')).toBe(false);
  });

  test('normalizes mentions to JIDs', () => {
    expect(normalizeJid('@6281234567890')).toBe('6281234567890@s.whatsapp.net');
    expect(normalizeJid('6281234567890@s.whatsapp.net')).toBe('6281234567890@s.whatsapp.net');
  });

  test('strips device suffixes from JIDs', () => {
    expect(toBareJid('6281234567890:12@s.whatsapp.net')).toBe('6281234567890@s.whatsapp.net');
    expect(toBareJid('6281234567890@s.whatsapp.net')).toBe('6281234567890@s.whatsapp.net');
  });

  test('compares JIDs ignoring device suffixes', () => {
    expect(sameJid('6281234567890:12@s.whatsapp.net', '6281234567890@s.whatsapp.net')).toBe(true);
    expect(sameJid('6281234567890@s.whatsapp.net', '6289999999999@s.whatsapp.net')).toBe(false);
  });

  test('detects group JIDs', () => {
    expect(isGroupJid('123456789-123@g.us')).toBe(true);
    expect(isGroupJid('6281234567890@s.whatsapp.net')).toBe(false);
  });

  test('truncates and sanitizes text', () => {
    expect(truncate('hello world', 8)).toBe('hello...');
    expect(truncate('short', 10)).toBe('short');
    expect(sanitizeSingleLine('line one\nline two')).toBe('line one line two');
  });
});
