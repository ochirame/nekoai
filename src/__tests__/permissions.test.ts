import { checkPermissions, registerCommand } from '../commands/registry';
import { blockRepo, adminRepo, userRepo, initializeDatabase } from '../database';

jest.mock('../config', () => ({
  config: {
    ...jest.requireActual('../config').config,
    ownerJid: 'owner@s.whatsapp.net',
    dbPath: ':memory:',
  },
}));

describe('Permission Checks', () => {
  const mockReply = jest.fn();
  const mockReact = jest.fn();

  const createCtx = (overrides: Partial<any> = {}) => ({
    message: { key: { remoteJid: 'user@s.whatsapp.net' } },
    args: [],
    isGroup: false,
    isOwner: false,
    isAdmin: false,
    senderJid: 'user@s.whatsapp.net',
    senderName: 'Test User',
    reply: mockReply,
    react: mockReact,
    ...overrides,
  });

  beforeEach(async () => {
    jest.clearAllMocks();
    await initializeDatabase(':memory:');
  });

  test('blocks blocked users', async () => {
    const user = await userRepo.create('blocked@s.whatsapp.net');
    await blockRepo.add('blocked@s.whatsapp.net', user.id, 'Test');

    const cmd = {
      name: 'test',
      description: 'Test',
      usage: '/test',
      handler: jest.fn(),
    };
    registerCommand(cmd);

    const ctx = createCtx({ senderJid: 'blocked@s.whatsapp.net' });
    const allowed = await checkPermissions(ctx, cmd);

    expect(allowed).toBe(false);
    expect(mockReply).toHaveBeenCalledWith('⛔ You are blocked from using this bot.');
  });

  test('allows owner for ownerOnly commands', async () => {
    const cmd = {
      name: 'owneronly',
      description: 'Owner only',
      usage: '/owneronly',
      ownerOnly: true,
      handler: jest.fn(),
    };
    registerCommand(cmd);

    const ctx = createCtx({ senderJid: 'owner@s.whatsapp.net', isOwner: true });
    const allowed = await checkPermissions(ctx, cmd);

    expect(allowed).toBe(true);
  });

  test('denies non-owner for ownerOnly commands', async () => {
    const cmd = {
      name: 'owneronly',
      description: 'Owner only',
      usage: '/owneronly',
      ownerOnly: true,
      handler: jest.fn(),
    };
    registerCommand(cmd);

    const ctx = createCtx({ senderJid: 'user@s.whatsapp.net', isOwner: false });
    const allowed = await checkPermissions(ctx, cmd);

    expect(allowed).toBe(false);
    expect(mockReply).toHaveBeenCalledWith('⛔ This command is only available to the bot owner.');
  });

  test('allows admin for adminOnly commands', async () => {
    const user = await userRepo.create('admin@s.whatsapp.net');
    await adminRepo.add('admin@s.whatsapp.net', user.id);

    const cmd = {
      name: 'adminonly',
      description: 'Admin only',
      usage: '/adminonly',
      adminOnly: true,
      handler: jest.fn(),
    };
    registerCommand(cmd);

    const ctx = createCtx({ senderJid: 'admin@s.whatsapp.net', isAdmin: true });
    const allowed = await checkPermissions(ctx, cmd);

    expect(allowed).toBe(true);
  });

  test('allows owner for adminOnly commands', async () => {
    const cmd = {
      name: 'adminonly',
      description: 'Admin only',
      usage: '/adminonly',
      adminOnly: true,
      handler: jest.fn(),
    };
    registerCommand(cmd);

    const ctx = createCtx({ senderJid: 'owner@s.whatsapp.net', isOwner: true, isAdmin: false });
    const allowed = await checkPermissions(ctx, cmd);

    expect(allowed).toBe(true);
  });

  test('denies regular user for adminOnly commands', async () => {
    const cmd = {
      name: 'adminonly',
      description: 'Admin only',
      usage: '/adminonly',
      adminOnly: true,
      handler: jest.fn(),
    };
    registerCommand(cmd);

    const ctx = createCtx({ senderJid: 'user@s.whatsapp.net', isAdmin: false, isOwner: false });
    const allowed = await checkPermissions(ctx, cmd);

    expect(allowed).toBe(false);
    expect(mockReply).toHaveBeenCalledWith('⛔ This command is only available to admins.');
  });

  test('enforces groupOnly', async () => {
    const cmd = {
      name: 'grouponly',
      description: 'Group only',
      usage: '/grouponly',
      groupOnly: true,
      handler: jest.fn(),
    };
    registerCommand(cmd);

    const ctx = createCtx({ isGroup: false });
    const allowed = await checkPermissions(ctx, cmd);

    expect(allowed).toBe(false);
    expect(mockReply).toHaveBeenCalledWith('⛔ This command can only be used in groups.');
  });

  test('enforces privateOnly', async () => {
    const cmd = {
      name: 'privateonly',
      description: 'Private only',
      usage: '/privateonly',
      privateOnly: true,
      handler: jest.fn(),
    };
    registerCommand(cmd);

    const ctx = createCtx({ isGroup: true });
    const allowed = await checkPermissions(ctx, cmd);

    expect(allowed).toBe(false);
    expect(mockReply).toHaveBeenCalledWith('⛔ This command can only be used in private chats.');
  });
});