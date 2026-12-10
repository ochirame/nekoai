/**
 * Holds a reference to the active WhatsApp socket so that commands and
 * services (e.g. broadcast, reminders) can send messages without importing
 * the connection module directly. The connection module registers the sender
 * once the socket is created.
 */

export type MessageSender = (jid: string, text: string) => Promise<void>;

let sender: MessageSender | null = null;
let connected = false;

export function registerSender(fn: MessageSender): void {
  sender = fn;
}

export function setConnected(value: boolean): void {
  connected = value;
}

export function isConnected(): boolean {
  return connected && sender !== null;
}

export async function sendToJid(jid: string, text: string): Promise<void> {
  if (!sender) {
    throw new Error('WhatsApp is not connected');
  }
  await sender(jid, text);
}
