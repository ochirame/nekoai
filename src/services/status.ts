import { config } from '../config';
import { isConnected } from './whatsapp';

export interface BotStatus {
  uptimeSeconds: number;
  uptimeHuman: string;
  heapUsedMb: number;
  heapTotalMb: number;
  nodeVersion: string;
  model: string;
  botName: string;
  connected: boolean;
  timezone: string;
}

export function getBotStatus(): BotStatus {
  const uptime = process.uptime();
  const hours = Math.floor(uptime / 3600);
  const minutes = Math.floor((uptime % 3600) / 60);
  const seconds = Math.floor(uptime % 60);
  const mem = process.memoryUsage();

  return {
    uptimeSeconds: Math.floor(uptime),
    uptimeHuman: `${hours}h ${minutes}m ${seconds}s`,
    heapUsedMb: Number((mem.heapUsed / 1024 / 1024).toFixed(2)),
    heapTotalMb: Number((mem.heapTotal / 1024 / 1024).toFixed(2)),
    nodeVersion: process.version,
    model: config.model,
    botName: config.botName,
    connected: isConnected(),
    timezone: config.timezone,
  };
}

export function formatBotStatus(status: BotStatus): string {
  return `📊 *${status.botName} Status*

⏱ Uptime: ${status.uptimeHuman}
💾 Memory: ${status.heapUsedMb} MB / ${status.heapTotalMb} MB
🟢 Node: ${status.nodeVersion}
🤖 Model: ${status.model}
🔗 Connected: ${status.connected ? 'Yes' : 'No'}`;
}
