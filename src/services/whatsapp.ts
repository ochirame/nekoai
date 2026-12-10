/**
 * Holds a reference to the active WhatsApp socket so that commands and
 * services (e.g. broadcast, reminders) can send messages without importing
 * the connection module directly. The connection module registers the sender
 * once the socket is created.
 */

export type MessageSender = (jid: string, text: string) => Promise<void>;
export type MediaDownloader = (message: any) => Promise<Buffer>;

let sender: MessageSender | null = null;
let mediaDownloader: MediaDownloader | null = null;
let connected = false;

export function registerSender(fn: MessageSender): void {
  sender = fn;
}

export function registerMediaDownloader(fn: MediaDownloader): void {
  mediaDownloader = fn;
}

export async function downloadMedia(message: any): Promise<Buffer> {
  if (!mediaDownloader) throw new Error('WhatsApp is not connected');
  return mediaDownloader(message);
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
