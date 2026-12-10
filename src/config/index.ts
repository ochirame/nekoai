import dotenv from 'dotenv';
dotenv.config();

export const config = {
  // 9Router / OpenAI-compatible API
  baseUrl: process.env.BASE_URL || 'http://localhost:20128/v1',
  apiKey: process.env.API_KEY || '',
  model: process.env.MODEL || 'gpt-3.5-turbo',

  // WhatsApp
  ownerJid: process.env.OWNER_JID || '',
  // Optional owner LID fallback (e.g. 123456789012345@lid). Most accounts do
  // not need this; it helps when WhatsApp identifies the owner by LID.
  ownerLid: process.env.OWNER_LID || '',
  // Login method: 'qr' (default) or 'pairing'
  loginMethod: (process.env.LOGIN_METHOD || 'qr') as 'qr' | 'pairing',
  // Phone number for pairing code login (format: 6281234567890)
  pairingPhoneNumber: process.env.PAIRING_PHONE_NUMBER || '',

  // Database
  dbPath: process.env.DB_PATH || './data/nekoai.sqlite',

  // Logging
  logLevel: process.env.LOG_LEVEL || 'info',

  // Bot Settings
  botName: process.env.BOT_NAME || 'NekoAI',
  prefix: process.env.PREFIX || '/',
  defaultSystemPrompt: process.env.DEFAULT_SYSTEM_PROMPT || 'You are NekoAI, a helpful WhatsApp assistant.',
  maxContextMessages: parseInt(process.env.MAX_CONTEXT_MESSAGES || '20', 10),
  aiTimeoutMs: parseInt(process.env.AI_TIMEOUT_MS || '30000', 10),
  aiMaxRetries: parseInt(process.env.AI_MAX_RETRIES || '3', 10),

  // Rate Limiting
  rateLimitWindowMs: parseInt(process.env.RATE_LIMIT_WINDOW_MS || '60000', 10),
  rateLimitMaxRequests: parseInt(process.env.RATE_LIMIT_MAX_REQUESTS || '30', 10),

  // Group Settings
  groupAiEnabled: process.env.GROUP_AI_ENABLED === 'true',
  // Default to mention-only so the bot never replies to every group message.
  groupAiMentionOnly: process.env.GROUP_AI_MENTION_ONLY !== 'false',
  groupWelcomeEnabled: process.env.GROUP_WELCOME_ENABLED === 'true',
  groupWelcomeMessage: process.env.GROUP_WELCOME_MESSAGE || 'Welcome to the group, @user!',

  // Scheduler
  quietHoursStart: process.env.QUIET_HOURS_START || '22:00',
  quietHoursEnd: process.env.QUIET_HOURS_END || '08:00',
  timezone: process.env.TIMEZONE || 'Asia/Jakarta',
};

export type Config = typeof config;