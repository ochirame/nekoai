const JID_PATTERN = /^[0-9]+(-[0-9]+)?@(s\.whatsapp\.net|g\.us|lid)$/;
const JID_WITH_DEVICE_PATTERN = /^[0-9]+:[0-9]+@(s\.whatsapp\.net|g\.us|lid)$/;

export function isValidJid(jid: string): boolean {
  return JID_PATTERN.test(jid) || JID_WITH_DEVICE_PATTERN.test(jid);
}

/** Normalize a mention/argument into a WhatsApp JID. */
export function normalizeJid(input: string): string {
  const cleaned = input.replace(/^@/, '').trim();
  if (cleaned.includes('@')) return cleaned;
  return `${cleaned.replace(/\D/g, '')}@s.whatsapp.net`;
}

/** Strip the device/agent suffix from a JID (e.g. 123:4@s.whatsapp.net → 123@s.whatsapp.net). */
export function toBareJid(jid: string): string {
  const at = jid.indexOf('@');
  if (at === -1) return jid;
  const local = jid.slice(0, at).split(':')[0];
  return `${local}${jid.slice(at)}`;
}

/** Compare two JIDs ignoring device suffixes. */
export function sameJid(a: string, b: string): boolean {
  return toBareJid(a) === toBareJid(b);
}

export function isGroupJid(jid: string): boolean {
  return jid.endsWith('@g.us');
}

export function truncate(text: string, maxLength: number): string {
  if (text.length <= maxLength) return text;
  return `${text.slice(0, maxLength - 3)}...`;
}

export function sanitizeSingleLine(text: string): string {
  return text.replace(/[\r\n]+/g, ' ').trim();
}
