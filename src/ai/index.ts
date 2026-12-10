import OpenAI from 'openai';
import { config } from '../config';
import { logger } from '../utils/logger';
import { messageRepo, conversationRepo } from '../database';

const openai = new OpenAI({
  baseURL: config.baseUrl,
  apiKey: config.apiKey,
  timeout: config.aiTimeoutMs,
  // Retries are handled by withRetry() below so the total attempt count
  // matches AI_MAX_RETRIES.
  maxRetries: 0,
});

export interface AIResponse {
  content: string;
  usage?: {
    promptTokens: number;
    completionTokens: number;
    totalTokens: number;
  };
}

async function sleep(ms: number): Promise<void> {
  return new Promise(resolve => setTimeout(resolve, ms));
}

async function withRetry<T>(fn: () => Promise<T>, retries = config.aiMaxRetries): Promise<T> {
  let lastError: Error;
  for (let attempt = 0; attempt <= retries; attempt++) {
    try {
      return await fn();
    } catch (error: any) {
      lastError = error;
      if (attempt < retries) {
        const delay = Math.min(1000 * 2 ** attempt, 10000) + Math.random() * 1000;
        logger.warn({ attempt: attempt + 1, delay, error: error.message }, 'AI request failed, retrying...');
        await sleep(delay);
      }
    }
  }
  throw lastError!;
}

export async function getAIResponse(
  userId: string,
  userMessage: string,
  systemPrompt: string
): Promise<AIResponse> {
  // Get or create conversation
  let conversation = await conversationRepo.getByUserId(userId);
  if (!conversation) {
    conversation = await conversationRepo.create(userId, systemPrompt);
    // Add system prompt as first message
    await messageRepo.add(conversation.id, 'system', systemPrompt);
  }

  // Add user message
  await messageRepo.add(conversation.id, 'user', userMessage);

  // Get recent messages for context
  const recentMessages = await messageRepo.getRecent(conversation.id, config.maxContextMessages);
  const messages: OpenAI.Chat.Completions.ChatCompletionMessageParam[] = recentMessages.map(msg => ({
    role: msg.role,
    content: msg.content,
  }));

  logger.debug({ userId, messageCount: messages.length }, 'Sending request to AI');

  const completion = await withRetry(() =>
    openai.chat.completions.create({
      model: config.model,
      messages,
      temperature: 0.7,
      max_tokens: 2000,
    })
  );

  const assistantMessage = completion.choices[0]?.message?.content || '';
  if (!assistantMessage) {
    throw new Error('Empty response from AI');
  }

  // Add assistant response to history
  await messageRepo.add(conversation.id, 'assistant', assistantMessage);

  logger.info({ userId, tokens: completion.usage?.total_tokens }, 'AI response received');

  return {
    content: assistantMessage,
    usage: completion.usage
      ? {
          promptTokens: completion.usage.prompt_tokens,
          completionTokens: completion.usage.completion_tokens,
          totalTokens: completion.usage.total_tokens,
        }
      : undefined,
  };
}

export async function resetConversation(userId: string): Promise<void> {
  const conversation = await conversationRepo.getByUserId(userId);
  if (conversation) {
    await messageRepo.clear(conversation.id);
    await conversationRepo.delete(conversation.id);
    logger.info({ userId }, 'Conversation reset');
  }
}

export async function setSystemPrompt(userId: string, systemPrompt: string): Promise<void> {
  let conversation = await conversationRepo.getByUserId(userId);
  if (conversation) {
    await conversationRepo.updateSystemPrompt(conversation.id, systemPrompt);
    await messageRepo.clear(conversation.id);
    await messageRepo.add(conversation.id, 'system', systemPrompt);
  } else {
    conversation = await conversationRepo.create(userId, systemPrompt);
    await messageRepo.add(conversation.id, 'system', systemPrompt);
  }
  logger.info({ userId }, 'System prompt updated');
}