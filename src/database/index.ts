import initSqlJs, { Database as SqlJsDatabase, SqlJsStatic } from 'sql.js';
import { config } from '../config';
import {
  User,
  Conversation,
  Message,
  BotSettings,
  Admin,
  BlockedUser,
  Reminder,
  GroupSettings,
} from '../types';
import { mkdirSync, readFileSync, writeFileSync, existsSync } from 'fs';
import { dirname } from 'path';
import { logger } from '../utils/logger';
import { toBareJid } from '../utils/validation';

let SQL: SqlJsStatic | null = null;
let db: SqlJsDatabase | null = null;
let dbPath: string = config.dbPath;
let isInitialized = false;

/**
 * Thin async wrapper around sql.js. sql.js is synchronous in-memory,
 * but we persist to disk after writes and expose an async API so callers
 * stay consistent with a real async driver.
 */
interface Row {
  [key: string]: any;
}

function camelize(row: Row): Row {
  const out: Row = {};
  for (const key of Object.keys(row)) {
    const camel = key.replace(/_([a-z])/g, (_, c) => c.toUpperCase());
    out[camel] = row[key];
  }
  return out;
}

function toUser(row: Row | undefined): User | undefined {
  if (!row) return undefined;
  return {
    ...(row as User),
    isAdmin: !!row.isAdmin,
    isBlocked: !!row.isBlocked,
    notificationsEnabled: !!row.notificationsEnabled,
  };
}

function toReminder(row: Row | undefined): Reminder | undefined {
  if (!row) return undefined;
  return { ...(row as Reminder), isActive: !!row.isActive };
}

function toGroupSettings(row: Row | undefined): GroupSettings | undefined {
  if (!row) return undefined;
  return {
    ...(row as GroupSettings),
    aiEnabled: !!row.aiEnabled,
    aiMentionOnly: !!row.aiMentionOnly,
    welcomeEnabled: !!row.welcomeEnabled,
  };
}

const helpers = {
  all(sql: string, params: any[] = []): Row[] {
    if (!db) throw new Error('Database not initialized');
    const stmt = db.prepare(sql);
    try {
      stmt.bind(params);
      const rows: Row[] = [];
      while (stmt.step()) {
        rows.push(camelize(stmt.getAsObject() as Row));
      }
      return rows;
    } finally {
      stmt.free();
    }
  },
  get(sql: string, params: any[] = []): Row | undefined {
    const rows = this.all(sql, params);
    return rows[0];
  },
  run(sql: string, params: any[] = []): void {
    if (!db) throw new Error('Database not initialized');
    db.run(sql, params);
    persist();
  },
};

function persist(): void {
  if (!db || dbPath === ':memory:') return;
  try {
    const data = db.export();
    writeFileSync(dbPath, Buffer.from(data));
  } catch (error: any) {
    logger.error({ error: error.message }, 'Failed to persist database');
  }
}

export async function initializeDatabase(path?: string): Promise<void> {
  if (path) {
    dbPath = path;
    isInitialized = false;
  }
  if (isInitialized && db) {
    return;
  }

  if (dbPath !== ':memory:') {
    mkdirSync(dirname(dbPath), { recursive: true });
  }

  SQL = await initSqlJs();

  if (dbPath !== ':memory:' && existsSync(dbPath)) {
    const buffer = readFileSync(dbPath);
    db = new SQL.Database(new Uint8Array(buffer));
  } else {
    db = new SQL.Database();
  }

  db.run('PRAGMA foreign_keys = ON;');

  createSchema();
  persist();
  isInitialized = true;
  logger.info({ path: dbPath }, 'Database initialized');
}

function createSchema(): void {
  if (!db) throw new Error('Database not initialized');

  db.run(`
    CREATE TABLE IF NOT EXISTS users (
      id TEXT PRIMARY KEY,
      jid TEXT UNIQUE NOT NULL,
      name TEXT,
      is_admin INTEGER DEFAULT 0,
      is_blocked INTEGER DEFAULT 0,
      notifications_enabled INTEGER DEFAULT 0,
      created_at INTEGER NOT NULL,
      updated_at INTEGER NOT NULL
    );
  `);

  db.run(`
    CREATE TABLE IF NOT EXISTS conversations (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL,
      system_prompt TEXT NOT NULL,
      created_at INTEGER NOT NULL,
      updated_at INTEGER NOT NULL,
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
    );
  `);

  db.run(`
    CREATE TABLE IF NOT EXISTS messages (
      id TEXT PRIMARY KEY,
      conversation_id TEXT NOT NULL,
      role TEXT NOT NULL CHECK (role IN ('system','user','assistant')),
      content TEXT NOT NULL,
      timestamp INTEGER NOT NULL,
      FOREIGN KEY (conversation_id) REFERENCES conversations(id) ON DELETE CASCADE
    );
  `);

  db.run(`
    CREATE TABLE IF NOT EXISTS bot_settings (
      key TEXT PRIMARY KEY,
      value TEXT NOT NULL,
      updated_at INTEGER NOT NULL
    );
  `);

  db.run(`
    CREATE TABLE IF NOT EXISTS admins (
      id TEXT PRIMARY KEY,
      jid TEXT UNIQUE NOT NULL,
      added_by TEXT NOT NULL,
      created_at INTEGER NOT NULL
    );
  `);

  db.run(`
    CREATE TABLE IF NOT EXISTS blocked_users (
      id TEXT PRIMARY KEY,
      jid TEXT UNIQUE NOT NULL,
      reason TEXT,
      blocked_by TEXT NOT NULL,
      created_at INTEGER NOT NULL
    );
  `);

  db.run(`
    CREATE TABLE IF NOT EXISTS reminders (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL,
      message TEXT NOT NULL,
      schedule TEXT NOT NULL,
      next_run INTEGER NOT NULL,
      is_active INTEGER DEFAULT 1,
      created_at INTEGER NOT NULL,
      updated_at INTEGER NOT NULL
    );
  `);

  db.run(`
    CREATE TABLE IF NOT EXISTS group_settings (
      id TEXT PRIMARY KEY,
      jid TEXT UNIQUE NOT NULL,
      ai_enabled INTEGER DEFAULT 0,
      ai_mention_only INTEGER DEFAULT 1,
      welcome_enabled INTEGER DEFAULT 0,
      welcome_message TEXT,
      updated_at INTEGER NOT NULL
    );
  `);

  db.run(`CREATE INDEX IF NOT EXISTS idx_messages_conversation ON messages(conversation_id);`);
  db.run(`CREATE INDEX IF NOT EXISTS idx_reminders_next_run ON reminders(next_run);`);
  db.run(`CREATE INDEX IF NOT EXISTS idx_users_jid ON users(jid);`);
  db.run(`CREATE INDEX IF NOT EXISTS idx_admins_jid ON admins(jid);`);
  db.run(`CREATE INDEX IF NOT EXISTS idx_blocked_jid ON blocked_users(jid);`);
  db.run(`CREATE INDEX IF NOT EXISTS idx_group_settings_jid ON group_settings(jid);`);

  // Safe, additive migrations for databases created by older versions.
  ensureColumn('users', 'name', 'TEXT');
  ensureColumn('users', 'is_admin', 'INTEGER DEFAULT 0');
  ensureColumn('users', 'is_blocked', 'INTEGER DEFAULT 0');
  ensureColumn('users', 'notifications_enabled', 'INTEGER DEFAULT 0');
  ensureColumn('conversations', 'system_prompt', "TEXT NOT NULL DEFAULT 'You are a helpful assistant.'");
  ensureColumn('reminders', 'is_active', 'INTEGER DEFAULT 1');
  ensureColumn('group_settings', 'ai_mention_only', 'INTEGER DEFAULT 1');
  ensureColumn('group_settings', 'welcome_message', 'TEXT');

  db.run('PRAGMA user_version = 1;');
}

function ensureColumn(table: string, column: string, definition: string): void {
  const columns = helpers.all(`PRAGMA table_info(${table})`);
  if (!columns.some((c) => c.name === column)) {
    db!.run(`ALTER TABLE ${table} ADD COLUMN ${column} ${definition}`);
    logger.info({ table, column }, 'Applied database migration: added column');
  }
}

function generateId(): string {
  return `${Date.now()}-${Math.random().toString(36).substring(2, 11)}`;
}

// User operations
export const userRepo = {
  async getByJid(jid: string): Promise<User | undefined> {
    const bareJid = toBareJid(jid);
    return toUser(helpers.get('SELECT * FROM users WHERE jid = ?', [bareJid]));
  },

  async getById(id: string): Promise<User | undefined> {
    return toUser(helpers.get('SELECT * FROM users WHERE id = ?', [id]));
  },

  async create(jid: string, name?: string): Promise<User> {
    const now = Date.now();
    const id = generateId();
    const bareJid = toBareJid(jid);
    helpers.run(
      'INSERT INTO users (id, jid, name, is_admin, is_blocked, notifications_enabled, created_at, updated_at) VALUES (?, ?, ?, 0, 0, 0, ?, ?)',
      [id, bareJid, name || null, now, now]
    );
    return {
      id,
      jid: bareJid,
      name,
      isAdmin: false,
      isBlocked: false,
      notificationsEnabled: false,
      createdAt: now,
      updatedAt: now,
    };
  },

  async updateName(id: string, name: string): Promise<void> {
    helpers.run('UPDATE users SET name = ?, updated_at = ? WHERE id = ?', [name, Date.now(), id]);
  },

  async setAdmin(id: string, isAdmin: boolean): Promise<void> {
    helpers.run('UPDATE users SET is_admin = ?, updated_at = ? WHERE id = ?', [isAdmin ? 1 : 0, Date.now(), id]);
  },

  async setBlocked(id: string, isBlocked: boolean): Promise<void> {
    helpers.run('UPDATE users SET is_blocked = ?, updated_at = ? WHERE id = ?', [isBlocked ? 1 : 0, Date.now(), id]);
  },

  async setNotifications(id: string, enabled: boolean): Promise<void> {
    helpers.run('UPDATE users SET notifications_enabled = ?, updated_at = ? WHERE id = ?', [enabled ? 1 : 0, Date.now(), id]);
  },

  async getAll(): Promise<User[]> {
    return helpers.all('SELECT * FROM users').map((row) => toUser(row) as User);
  },
};

// Conversation operations
export const conversationRepo = {
  async getByUserId(userId: string): Promise<Conversation | undefined> {
    return helpers.get('SELECT * FROM conversations WHERE user_id = ? ORDER BY updated_at DESC, rowid DESC LIMIT 1', [userId]) as Conversation | undefined;
  },

  async create(userId: string, systemPrompt: string): Promise<Conversation> {
    const now = Date.now();
    const id = generateId();
    helpers.run(
      'INSERT INTO conversations (id, user_id, system_prompt, created_at, updated_at) VALUES (?, ?, ?, ?, ?)',
      [id, userId, systemPrompt, now, now]
    );
    return { id, userId, systemPrompt, createdAt: now, updatedAt: now };
  },

  async updateSystemPrompt(id: string, systemPrompt: string): Promise<void> {
    helpers.run('UPDATE conversations SET system_prompt = ?, updated_at = ? WHERE id = ?', [systemPrompt, Date.now(), id]);
  },

  async delete(id: string): Promise<void> {
    // cascade delete messages manually (sql.js foreign keys need pragma per connection)
    helpers.run('DELETE FROM messages WHERE conversation_id = ?', [id]);
    helpers.run('DELETE FROM conversations WHERE id = ?', [id]);
  },
};

// Message operations
export const messageRepo = {
  async add(conversationId: string, role: 'system' | 'user' | 'assistant', content: string): Promise<Message> {
    const now = Date.now();
    const id = generateId();
    helpers.run(
      'INSERT INTO messages (id, conversation_id, role, content, timestamp) VALUES (?, ?, ?, ?, ?)',
      [id, conversationId, role, content, now]
    );
    return { id, conversationId, role, content, timestamp: now };
  },

  async getRecent(conversationId: string, limit: number): Promise<Message[]> {
    const rows = helpers.all(
      'SELECT * FROM messages WHERE conversation_id = ? ORDER BY timestamp DESC, rowid DESC LIMIT ?',
      [conversationId, limit]
    ) as Message[];
    return rows.reverse();
  },

  async clear(conversationId: string): Promise<void> {
    helpers.run('DELETE FROM messages WHERE conversation_id = ?', [conversationId]);
  },
};

// Bot Settings
export const settingsRepo = {
  async get(key: string): Promise<string | undefined> {
    const row = helpers.get('SELECT value FROM bot_settings WHERE key = ?', [key]);
    return row?.value;
  },

  async set(key: string, value: string): Promise<void> {
    helpers.run(
      'INSERT INTO bot_settings (key, value, updated_at) VALUES (?, ?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at',
      [key, value, Date.now()]
    );
  },

  async getAll(): Promise<BotSettings[]> {
    return helpers.all('SELECT * FROM bot_settings') as BotSettings[];
  },
};

// Admin operations
export const adminRepo = {
  async getByJid(jid: string): Promise<Admin | undefined> {
    const bareJid = toBareJid(jid);
    return helpers.get('SELECT * FROM admins WHERE jid = ?', [bareJid]) as Admin | undefined;
  },

  async add(jid: string, addedBy: string): Promise<Admin> {
    const now = Date.now();
    const id = generateId();
    const bareJid = toBareJid(jid);
    helpers.run('INSERT INTO admins (id, jid, added_by, created_at) VALUES (?, ?, ?, ?)', [id, bareJid, addedBy, now]);
    return { id, jid: bareJid, addedBy, createdAt: now };
  },

  async remove(jid: string): Promise<void> {
    const bareJid = toBareJid(jid);
    helpers.run('DELETE FROM admins WHERE jid = ?', [bareJid]);
  },

  async getAll(): Promise<Admin[]> {
    return helpers.all('SELECT * FROM admins') as Admin[];
  },

  async isAdmin(jid: string): Promise<boolean> {
    const admin = await this.getByJid(jid);
    return !!admin;
  },
};

// Blocked users
export const blockRepo = {
  async getByJid(jid: string): Promise<BlockedUser | undefined> {
    const bareJid = toBareJid(jid);
    return helpers.get('SELECT * FROM blocked_users WHERE jid = ?', [bareJid]) as BlockedUser | undefined;
  },

  async add(jid: string, blockedBy: string, reason?: string): Promise<BlockedUser> {
    const now = Date.now();
    const id = generateId();
    const bareJid = toBareJid(jid);
    helpers.run('INSERT INTO blocked_users (id, jid, reason, blocked_by, created_at) VALUES (?, ?, ?, ?, ?)', [id, bareJid, reason || null, blockedBy, now]);
    return { id, jid: bareJid, reason, blockedBy, createdAt: now };
  },

  async remove(jid: string): Promise<void> {
    const bareJid = toBareJid(jid);
    helpers.run('DELETE FROM blocked_users WHERE jid = ?', [bareJid]);
  },

  async getAll(): Promise<BlockedUser[]> {
    return helpers.all('SELECT * FROM blocked_users') as BlockedUser[];
  },

  async isBlocked(jid: string): Promise<boolean> {
    const blocked = await this.getByJid(jid);
    return !!blocked;
  },
};

// Reminders
export const reminderRepo = {
  async add(userId: string, message: string, schedule: string, nextRun: number): Promise<Reminder> {
    const now = Date.now();
    const id = generateId();
    helpers.run(
      'INSERT INTO reminders (id, user_id, message, schedule, next_run, is_active, created_at, updated_at) VALUES (?, ?, ?, ?, ?, 1, ?, ?)',
      [id, userId, message, schedule, nextRun, now, now]
    );
    return { id, userId, message, schedule, nextRun, isActive: true, createdAt: now, updatedAt: now };
  },

  async getDue(limit = 50): Promise<Reminder[]> {
    return helpers
      .all('SELECT * FROM reminders WHERE is_active = 1 AND next_run <= ? ORDER BY next_run ASC LIMIT ?', [Date.now(), limit])
      .map((row) => toReminder(row) as Reminder);
  },

  async updateNextRun(id: string, nextRun: number): Promise<void> {
    helpers.run('UPDATE reminders SET next_run = ?, updated_at = ? WHERE id = ?', [nextRun, Date.now(), id]);
  },

  async deactivate(id: string): Promise<void> {
    helpers.run('UPDATE reminders SET is_active = 0, updated_at = ? WHERE id = ?', [Date.now(), id]);
  },

  async getByUser(userId: string): Promise<Reminder[]> {
    return helpers
      .all('SELECT * FROM reminders WHERE user_id = ? ORDER BY created_at DESC', [userId])
      .map((row) => toReminder(row) as Reminder);
  },

  async delete(id: string): Promise<void> {
    helpers.run('DELETE FROM reminders WHERE id = ?', [id]);
  },
};

// Group Settings
export const groupSettingsRepo = {
  async getByJid(jid: string): Promise<GroupSettings | undefined> {
    const bareJid = toBareJid(jid);
    return toGroupSettings(helpers.get('SELECT * FROM group_settings WHERE jid = ?', [bareJid]));
  },

  async upsert(settings: Omit<GroupSettings, 'id' | 'updatedAt'>): Promise<GroupSettings> {
    const now = Date.now();
    const bareJid = toBareJid(settings.jid);
    const existing = await this.getByJid(settings.jid);
    if (existing) {
      helpers.run(
        'UPDATE group_settings SET ai_enabled = ?, ai_mention_only = ?, welcome_enabled = ?, welcome_message = ?, updated_at = ? WHERE jid = ?',
        [settings.aiEnabled ? 1 : 0, settings.aiMentionOnly ? 1 : 0, settings.welcomeEnabled ? 1 : 0, settings.welcomeMessage, now, bareJid]
      );
      return { ...existing, ...settings, updatedAt: now };
    }
    const id = generateId();
    helpers.run(
      'INSERT INTO group_settings (id, jid, ai_enabled, ai_mention_only, welcome_enabled, welcome_message, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?)',
      [id, settings.jid, settings.aiEnabled ? 1 : 0, settings.aiMentionOnly ? 1 : 0, settings.welcomeEnabled ? 1 : 0, settings.welcomeMessage, now]
    );
    return { ...settings, id, updatedAt: now };
  },

  async getAll(): Promise<GroupSettings[]> {
    return helpers.all('SELECT * FROM group_settings').map((row) => toGroupSettings(row) as GroupSettings);
  },
};

export function closeDatabase(): void {
  if (db) {
    persist();
    db.close();
    db = null;
    isInitialized = false;
    logger.info('Database connection closed');
  }
}

// Graceful shutdown
process.on('SIGINT', () => {
  closeDatabase();
  process.exit(0);
});

process.on('SIGTERM', () => {
  closeDatabase();
  process.exit(0);
});

export { db }; 
