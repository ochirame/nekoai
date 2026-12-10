import pino from 'pino';
import { config } from '../config';
import { mkdirSync } from 'fs';

mkdirSync('./logs', { recursive: true });

export const logger = pino({
  level: config.logLevel || 'info',
  transport: {
    target: 'pino-pretty',
    options: {
      colorize: Boolean(process.stdout.isTTY),
      translateTime: 'HH:MM:ss Z',
      ignore: 'pid,hostname',
      destination: 1,
    },
  },
});

// File logger for persistent logs
const fileTransport = pino({
  level: config.logLevel || 'info',
  transport: {
    target: 'pino/file',
    options: {
      destination: './logs/app.log',
      mkdir: true,
    },
  },
});

export const createChildLogger = (bindings: Record<string, any>) => logger.child(bindings);

// Also write to file for important events
export const fileLogger = fileTransport;