import { getAIResponse, resetConversation, setSystemPrompt } from '../ai';
import { initializeDatabase, userRepo, conversationRepo, messageRepo } from '../database';
import { config } from '../config';

// Mock OpenAI
jest.mock('openai', () => {
  return jest.fn().mockImplementation(() => ({
    chat: {
      completions: {
        create: jest.fn(),
      },
    },
  }));
});

function getCreateMock(): jest.Mock {
  const OpenAICtor: any = require('openai');
  return OpenAICtor.mock.results[0].value.chat.completions.create;
}

let mockCreate: jest.Mock;

jest.mock('../config', () => ({
  config: {
    ...jest.requireActual('../config').config,
    baseUrl: 'http://localhost:20128/v1',
    apiKey: 'test-key',
    model: 'test-model',
    maxContextMessages: 10,
    aiTimeoutMs: 5000,
    aiMaxRetries: 1,
    defaultSystemPrompt: 'Test prompt',
    dbPath: ':memory:',
  },
}));

jest.mock('../utils/logger', () => ({
  logger: {
    info: jest.fn(),
    warn: jest.fn(),
    error: jest.fn(),
    debug: jest.fn(),
    fatal: jest.fn(),
  },
}));

describe('AI Service', () => {
  beforeEach(async () => {
    await initializeDatabase(':memory:');
    mockCreate = getCreateMock();
    mockCreate.mockReset();
  });

  test('creates new conversation and gets response', async () => {
    mockCreate.mockResolvedValue({
      choices: [{ message: { content: 'Hello!' } }],
      usage: { prompt_tokens: 10, completion_tokens: 5, total_tokens: 15 },
    });

    const user = await userRepo.create('test@s.whatsapp.net');
    const response = await getAIResponse(user.id, 'Hi', 'Test prompt');

    expect(response.content).toBe('Hello!');
    expect(response.usage?.totalTokens).toBe(15);

    const conv = await conversationRepo.getByUserId(user.id);
    expect(conv).toBeDefined();
    expect(conv?.systemPrompt).toBe('Test prompt');

    const messages = await messageRepo.getRecent(conv!.id, 10);
    expect(messages.length).toBe(3); // system, user, assistant
    expect(messages[0].role).toBe('system');
    expect(messages[1].role).toBe('user');
    expect(messages[2].role).toBe('assistant');
  });

  test('uses existing conversation', async () => {
    mockCreate.mockResolvedValue({
      choices: [{ message: { content: 'Reply' } }],
      usage: { prompt_tokens: 5, completion_tokens: 5, total_tokens: 10 },
    });

    const user = await userRepo.create('test2@s.whatsapp.net');
    await getAIResponse(user.id, 'First', 'Prompt');
    const response = await getAIResponse(user.id, 'Second', 'Prompt');

    expect(response.content).toBe('Reply');

    const conv = await conversationRepo.getByUserId(user.id);
    const messages = await messageRepo.getRecent(conv!.id, 10);
    expect(messages.length).toBe(5);
  });

  test('respects max context limit', async () => {
    mockCreate.mockResolvedValue({
      choices: [{ message: { content: 'Ok' } }],
      usage: { prompt_tokens: 1, completion_tokens: 1, total_tokens: 2 },
    });

    const user = await userRepo.create('test3@s.whatsapp.net');
    const conv = await conversationRepo.create(user.id, 'Prompt');
    for (let i = 0; i < 15; i++) {
      await messageRepo.add(conv.id, 'user', `Message ${i}`);
      await messageRepo.add(conv.id, 'assistant', `Reply ${i}`);
    }

    await getAIResponse(user.id, 'New message', 'Prompt');

    const callArgs = mockCreate.mock.calls[0][0];
    expect(callArgs.messages.length).toBeLessThanOrEqual(config.maxContextMessages + 1);
  });

  test('retries on failure', async () => {
    mockCreate
      .mockRejectedValueOnce(new Error('Network error'))
      .mockResolvedValueOnce({
        choices: [{ message: { content: 'Success after retry' } }],
        usage: { prompt_tokens: 1, completion_tokens: 1, total_tokens: 2 },
      });

    const user = await userRepo.create('test4@s.whatsapp.net');
    const response = await getAIResponse(user.id, 'Test', 'Prompt');

    expect(response.content).toBe('Success after retry');
    expect(mockCreate).toHaveBeenCalledTimes(2);
  });

  test('throws after max retries', async () => {
    mockCreate.mockRejectedValue(new Error('Persistent error'));

    const user = await userRepo.create('test5@s.whatsapp.net');
    await expect(getAIResponse(user.id, 'Test', 'Prompt')).rejects.toThrow('Persistent error');
    expect(mockCreate).toHaveBeenCalledTimes(2);
  });

  test('resetConversation clears history', async () => {
    const user = await userRepo.create('test6@s.whatsapp.net');
    const conv = await conversationRepo.create(user.id, 'Prompt');
    await messageRepo.add(conv.id, 'system', 'Prompt');
    await messageRepo.add(conv.id, 'user', 'Hello');
    await messageRepo.add(conv.id, 'assistant', 'Hi');

    await resetConversation(user.id);

    const deletedConv = await conversationRepo.getByUserId(user.id);
    expect(deletedConv).toBeUndefined();

    const messages = await messageRepo.getRecent(conv.id, 10);
    expect(messages.length).toBe(0);
  });

  test('setSystemPrompt updates prompt and clears history', async () => {
    const user = await userRepo.create('test7@s.whatsapp.net');
    const conv = await conversationRepo.create(user.id, 'Old prompt');
    await messageRepo.add(conv.id, 'system', 'Old prompt');
    await messageRepo.add(conv.id, 'user', 'Hello');
    await messageRepo.add(conv.id, 'assistant', 'Hi');

    await setSystemPrompt(user.id, 'New prompt');

    const updatedConv = await conversationRepo.getByUserId(user.id);
    expect(updatedConv?.systemPrompt).toBe('New prompt');

    const messages = await messageRepo.getRecent(updatedConv!.id, 10);
    expect(messages.length).toBe(1);
    expect(messages[0].role).toBe('system');
    expect(messages[0].content).toBe('New prompt');
  });
});