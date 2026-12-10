import {
  initializeDatabase,
  userRepo,
  conversationRepo,
  messageRepo,
  adminRepo,
  blockRepo,
  reminderRepo,
  groupSettingsRepo,
  settingsRepo,
} from '../database';

describe('Database Operations', () => {
  beforeEach(async () => {
    await initializeDatabase(':memory:');
  });

  test('user CRUD', async () => {
    const user = await userRepo.create('123@s.whatsapp.net', 'Test User');
    expect(user.jid).toBe('123@s.whatsapp.net');
    expect(user.name).toBe('Test User');
    expect(user.isAdmin).toBe(false);

    const found = await userRepo.getByJid('123@s.whatsapp.net');
    expect(found).toBeDefined();
    expect(found?.id).toBe(user.id);

    await userRepo.updateName(user.id, 'Updated Name');
    const updated = await userRepo.getById(user.id);
    expect(updated?.name).toBe('Updated Name');

    await userRepo.setAdmin(user.id, true);
    const adminUser = await userRepo.getById(user.id);
    expect(adminUser?.isAdmin).toBe(true);

    await userRepo.setBlocked(user.id, true);
    const blockedUser = await userRepo.getById(user.id);
    expect(blockedUser?.isBlocked).toBe(true);

    expect(blockedUser?.notificationsEnabled).toBe(false);
    await userRepo.setNotifications(user.id, true);
    const notifiedUser = await userRepo.getById(user.id);
    expect(notifiedUser?.notificationsEnabled).toBe(true);
  });

  test('conversation CRUD', async () => {
    const user = await userRepo.create('456@s.whatsapp.net');
    const conv = await conversationRepo.create(user.id, 'You are a test bot');
    expect(conv.systemPrompt).toBe('You are a test bot');

    const found = await conversationRepo.getByUserId(user.id);
    expect(found?.id).toBe(conv.id);

    await conversationRepo.updateSystemPrompt(conv.id, 'New prompt');
    const updated = await conversationRepo.getByUserId(user.id);
    expect(updated?.systemPrompt).toBe('New prompt');

    await conversationRepo.delete(conv.id);
    const deleted = await conversationRepo.getByUserId(user.id);
    expect(deleted).toBeUndefined();
  });

  test('message history', async () => {
    const user = await userRepo.create('789@s.whatsapp.net');
    const conv = await conversationRepo.create(user.id, 'System prompt');

    await messageRepo.add(conv.id, 'system', 'System prompt');
    await messageRepo.add(conv.id, 'user', 'Hello');
    await messageRepo.add(conv.id, 'assistant', 'Hi there!');

    const messages = await messageRepo.getRecent(conv.id, 10);
    expect(messages.length).toBe(3);
    expect(messages[0].role).toBe('system');
    expect(messages[1].role).toBe('user');
    expect(messages[2].role).toBe('assistant');

    await messageRepo.clear(conv.id);
    const cleared = await messageRepo.getRecent(conv.id, 10);
    expect(cleared.length).toBe(0);
  });

  test('admin management', async () => {
    const user = await userRepo.create('admin@s.whatsapp.net');
    const admin = await adminRepo.add('admin@s.whatsapp.net', user.id);
    expect(admin.jid).toBe('admin@s.whatsapp.net');

    expect(await adminRepo.isAdmin('admin@s.whatsapp.net')).toBe(true);
    expect(await adminRepo.isAdmin('notadmin@s.whatsapp.net')).toBe(false);

    await adminRepo.remove('admin@s.whatsapp.net');
    expect(await adminRepo.isAdmin('admin@s.whatsapp.net')).toBe(false);
  });

  test('blocklist', async () => {
    const user = await userRepo.create('blocker@s.whatsapp.net');
    const blocked = await blockRepo.add('baduser@s.whatsapp.net', user.id, 'Spam');
    expect(blocked.jid).toBe('baduser@s.whatsapp.net');
    expect(blocked.reason).toBe('Spam');

    expect(await blockRepo.isBlocked('baduser@s.whatsapp.net')).toBe(true);
    expect(await blockRepo.isBlocked('gooduser@s.whatsapp.net')).toBe(false);

    await blockRepo.remove('baduser@s.whatsapp.net');
    expect(await blockRepo.isBlocked('baduser@s.whatsapp.net')).toBe(false);
  });

  test('reminders', async () => {
    const user = await userRepo.create('remindme@s.whatsapp.net');
    const nextRun = Date.now() + 60000;
    const reminder = await reminderRepo.add(user.id, 'Take a break', '0 9 * * *', nextRun);
    expect(reminder.message).toBe('Take a break');
    expect(reminder.schedule).toBe('0 9 * * *');
    expect(reminder.isActive).toBe(true);

    await reminderRepo.updateNextRun(reminder.id, Date.now() + 120000);
    await reminderRepo.deactivate(reminder.id);
    const inactive = await reminderRepo.getByUser(user.id);
    expect(inactive[0].isActive).toBe(false);

    await reminderRepo.delete(reminder.id);
    const deleted = await reminderRepo.getByUser(user.id);
    expect(deleted.length).toBe(0);
  });

  test('group settings', async () => {
    const groupJid = 'group@g.us';
    const settings = await groupSettingsRepo.upsert({
      jid: groupJid,
      aiEnabled: true,
      aiMentionOnly: false,
      welcomeEnabled: true,
      welcomeMessage: 'Welcome!',
    });
    expect(settings.aiEnabled).toBe(true);
    expect(settings.welcomeMessage).toBe('Welcome!');

    const found = await groupSettingsRepo.getByJid(groupJid);
    expect(found?.jid).toBe(groupJid);

    const updated = await groupSettingsRepo.upsert({ ...settings, aiEnabled: false });
    expect(updated.aiEnabled).toBe(false);
  });

  test('bot settings', async () => {
    await settingsRepo.set('test_key', 'test_value');
    expect(await settingsRepo.get('test_key')).toBe('test_value');

    await settingsRepo.set('test_key', 'updated_value');
    expect(await settingsRepo.get('test_key')).toBe('updated_value');
  });
});