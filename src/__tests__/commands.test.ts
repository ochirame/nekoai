import {
  parseCommand,
  getCommand,
  checkRateLimit,
  resetRateLimits,
  registerCommand,
} from '../commands/registry';

jest.mock('../config', () => ({
  config: {
    prefix: '/',
    rateLimitWindowMs: 60000,
    rateLimitMaxRequests: 5,
    logLevel: 'silent',
    botName: 'TestBot',
    model: 'test-model',
    baseUrl: 'http://localhost:20128/v1',
    apiKey: 'test',
    dbPath: ':memory:',
  },
}));

describe('Command Parsing', () => {
  test('parses simple command', () => {
    const result = parseCommand('/ping');
    expect(result).toEqual({ name: 'ping', args: [] });
  });

  test('parses command with args', () => {
    const result = parseCommand('/ai hello world');
    expect(result).toEqual({ name: 'ai', args: ['hello', 'world'] });
  });

  test('returns null for non-command', () => {
    expect(parseCommand('hello world')).toBeNull();
  });

  test('returns null for empty after prefix', () => {
    expect(parseCommand('/')).toBeNull();
  });

  test('handles extra spaces', () => {
    const result = parseCommand('/calc   2 + 2');
    expect(result).toEqual({ name: 'calc', args: ['2', '+', '2'] });
  });

  test('case-insensitive command name', () => {
    expect(parseCommand('/PING')?.name).toBe('ping');
  });

  test('keeps quoted arguments together', () => {
    const result = parseCommand('/remind "0 9 * * *" "Take a break"');
    expect(result).toEqual({ name: 'remind', args: ['0 9 * * *', 'Take a break'] });
  });

  test('handles mixed quoted and unquoted arguments', () => {
    const result = parseCommand('/broadcast Hello "valued users" now');
    expect(result).toEqual({ name: 'broadcast', args: ['Hello', 'valued users', 'now'] });
  });
});

describe('Command Registry', () => {
  test('registers and retrieves command', () => {
    const cmd = {
      name: 'testcmd',
      description: 'Test command',
      usage: '/testcmd',
      handler: jest.fn(),
    };
    registerCommand(cmd);
    const retrieved = getCommand('testcmd');
    expect(retrieved).toBeDefined();
    expect(retrieved?.name).toBe('testcmd');
  });

  test('resolves aliases', () => {
    const cmd = {
      name: 'main',
      description: 'Main',
      usage: '/main',
      aliases: ['alias1', 'alias2'],
      handler: jest.fn(),
    };
    registerCommand(cmd);
    expect(getCommand('alias1')?.name).toBe('main');
    expect(getCommand('alias2')?.name).toBe('main');
  });

  test('case insensitive lookup', () => {
    const cmd = {
      name: 'TestCase',
      description: 'Test',
      usage: '/TestCase',
      handler: jest.fn(),
    };
    registerCommand(cmd);
    expect(getCommand('testcase')).toBeDefined();
    expect(getCommand('TESTCASE')).toBeDefined();
  });
});

describe('Rate Limiting', () => {
  beforeEach(() => {
    resetRateLimits();
  });

  test('allows requests under limit', () => {
    for (let i = 0; i < 5; i++) {
      expect(checkRateLimit('user1')).toBe(true);
    }
  });

  test('blocks requests over limit', () => {
    for (let i = 0; i < 5; i++) {
      checkRateLimit('user2');
    }
    expect(checkRateLimit('user2')).toBe(false);
  });

  test('separate limits per user', () => {
    for (let i = 0; i < 5; i++) {
      checkRateLimit('userA');
    }
    expect(checkRateLimit('userA')).toBe(false);
    expect(checkRateLimit('userB')).toBe(true);
  });
});