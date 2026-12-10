export interface User {
  id: string;
  jid: string;
  name?: string;
  isAdmin: boolean;
  isBlocked: boolean;
  notificationsEnabled: boolean;
  createdAt: number;
  updatedAt: number;
}

export interface Conversation {
  id: string;
  userId: string;
  systemPrompt: string;
  createdAt: number;
  updatedAt: number;
}

export interface Message {
  id: string;
  conversationId: string;
  role: 'system' | 'user' | 'assistant';
  content: string;
  timestamp: number;
}

export interface BotSettings {
  key: string;
  value: string;
  updatedAt: number;
}

export interface Admin {
  id: string;
  jid: string;
  addedBy: string;
  createdAt: number;
}

export interface BlockedUser {
  id: string;
  jid: string;
  reason?: string;
  blockedBy: string;
  createdAt: number;
}

export interface Reminder {
  id: string;
  userId: string;
  message: string;
  schedule: string; // cron expression
  nextRun: number;
  isActive: boolean;
  createdAt: number;
  updatedAt: number;
}

export interface GroupSettings {
  id: string;
  jid: string;
  aiEnabled: boolean;
  aiMentionOnly: boolean;
  welcomeEnabled: boolean;
  welcomeMessage: string;
  updatedAt: number;
}

export interface CommandContext {
  message: any; // Baileys message type
  args: string[];
  isGroup: boolean;
  isOwner: boolean;
  isAdmin: boolean;
  senderJid: string;
  senderName?: string;
  reply: (text: string) => Promise<void>;
  react: (emoji: string) => Promise<void>;
  /** Send a sticker (WebP buffer) to the current chat. */
  sendSticker?: (sticker: Buffer) => Promise<void>;
  /** The quoted/replied-to message, if any. */
  quotedMessage?: any;
}

export type CommandHandler = (ctx: CommandContext) => Promise<void>;

export interface Command {
  name: string;
  description: string;
  usage: string;
  aliases?: string[];
  adminOnly?: boolean;
  ownerOnly?: boolean;
  groupOnly?: boolean;
  privateOnly?: boolean;
  handler: CommandHandler;
}