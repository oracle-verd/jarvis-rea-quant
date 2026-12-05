import fs from 'node:fs';
import path from 'node:path';
import { getDataRoot } from './store.ts';

export type TelegramAlertCategory =
  | 'killzoneSweeps'
  | 'entryTriggers'
  | 'tpSlHits'
  | 'trainingEpochs'
  | 'routineAlerts';

export interface TelegramAlertToggles {
  killzoneSweeps: boolean;
  entryTriggers: boolean;
  tpSlHits: boolean;
  trainingEpochs: boolean;
  routineAlerts: boolean;
}

export interface TelegramDeliveryEntry {
  id: string;
  timestampUtc: string;
  category: TelegramAlertCategory | 'test';
  title: string;
  ok: boolean;
  statusText: string;
}

interface StoredTelegramConfig {
  botToken?: string;
  chatId: string;
  enabled: boolean;
  toggles: TelegramAlertToggles;
  recentDeliveries: TelegramDeliveryEntry[];
}

export interface PublicTelegramStatus {
  configured: boolean;
  source: 'env' | 'stored' | 'none';
  maskedToken: string;
  chatId: string;
  enabled: boolean;
  toggles: TelegramAlertToggles;
  recentDeliveries: TelegramDeliveryEntry[];
}

const DEFAULT_TOGGLES: TelegramAlertToggles = {
  killzoneSweeps: true,
  entryTriggers: true,
  tpSlHits: true,
  trainingEpochs: true,
  routineAlerts: true,
};

function getTelegramConfigPath(): string {
  return path.resolve(getDataRoot(), 'telegram.json');
}

function readRawTelegramConfig(): StoredTelegramConfig {
  const filePath = getTelegramConfigPath();
  if (!fs.existsSync(filePath)) {
    return {
      chatId: '',
      enabled: true,
      toggles: { ...DEFAULT_TOGGLES },
      recentDeliveries: [],
    };
  }
  try {
    const parsed = JSON.parse(fs.readFileSync(filePath, 'utf8')) as Partial<StoredTelegramConfig>;
    return {
      botToken: typeof parsed.botToken === 'string' ? parsed.botToken : undefined,
      chatId: typeof parsed.chatId === 'string' ? parsed.chatId : '',
      enabled: parsed.enabled !== false,
      toggles: { ...DEFAULT_TOGGLES, ...(parsed.toggles ?? {}) },
      recentDeliveries: Array.isArray(parsed.recentDeliveries) ? parsed.recentDeliveries.slice(0, 25) : [],
    };
  } catch {
    return {
      chatId: '',
      enabled: true,
      toggles: { ...DEFAULT_TOGGLES },
      recentDeliveries: [],
    };
  }
}

function writeRawTelegramConfig(cfg: StoredTelegramConfig): void {
  fs.writeFileSync(getTelegramConfigPath(), JSON.stringify(cfg, null, 2), 'utf8');
}

function maskToken(token: string): string {
  if (!token || token.length < 10) return token ? '***' : '';
  return `${token.slice(0, 6)}...${token.slice(-4)}`;
}

function resolveActiveCredentials(): { token: string; chatId: string; source: 'env' | 'stored' | 'none' } {
  const stored = readRawTelegramConfig();
  const envToken = process.env.TELEGRAM_BOT_TOKEN?.trim() ?? '';
  const envChat = process.env.TELEGRAM_CHAT_ID?.trim() ?? '';
  const token = envToken || stored.botToken?.trim() || '';
  const chatId = stored.chatId.trim() || envChat;
  const source: 'env' | 'stored' | 'none' = envToken ? 'env' : stored.botToken?.trim() ? 'stored' : 'none';
  return { token, chatId, source };
}

export function getPublicTelegramStatus(): PublicTelegramStatus {
  const stored = readRawTelegramConfig();
  const creds = resolveActiveCredentials();
  return {
    configured: Boolean(creds.token && creds.chatId),
    source: creds.source,
    maskedToken: maskToken(creds.token),
    chatId: creds.chatId,
    enabled: stored.enabled,
    toggles: stored.toggles,
    recentDeliveries: stored.recentDeliveries,
  };
}

export function updateTelegramConfig(input: {
  botToken?: string;
  clearStoredToken?: boolean;
  chatId?: string;
  enabled?: boolean;
  toggles?: Partial<TelegramAlertToggles>;
}): PublicTelegramStatus {
  const current = readRawTelegramConfig();
  if (input.clearStoredToken) {
    delete current.botToken;
  } else if (typeof input.botToken === 'string' && input.botToken.trim()) {
    const clean = input.botToken.trim();
    if (!/^\d{5,15}:[A-Za-z0-9_-]{20,}$/.test(clean)) {
      throw new Error('Invalid Telegram Bot Token format (expected <digits>:<secret>).');
    }
    current.botToken = clean;
  }

  if (typeof input.chatId === 'string') {
    const cleanChat = input.chatId.trim();
    if (cleanChat && !/^-?\d{4,20}$/.test(cleanChat)) {
      throw new Error('Invalid Telegram Chat ID (expected numeric user/channel ID).');
    }
    current.chatId = cleanChat;
  }

  if (typeof input.enabled === 'boolean') {
    current.enabled = input.enabled;
  }

  if (input.toggles) {
    current.toggles = { ...current.toggles, ...input.toggles };
  }

  writeRawTelegramConfig(current);
  return getPublicTelegramStatus();
}

function recordDelivery(entry: TelegramDeliveryEntry): void {
  const cfg = readRawTelegramConfig();
  cfg.recentDeliveries = [entry, ...cfg.recentDeliveries].slice(0, 25);
  writeRawTelegramConfig(cfg);
}

export async function sendTelegramAlert(params: {
  category: TelegramAlertCategory | 'test';
  title: string;
  lines: string[];
}): Promise<{ ok: boolean; statusText: string }> {
  const cfg = readRawTelegramConfig();
  if (!cfg.enabled && params.category !== 'test') {
    return { ok: false, statusText: 'Telegram dispatch muted by operator.' };
  }
  if (params.category !== 'test' && !cfg.toggles[params.category]) {
    return { ok: false, statusText: `Alert category '${params.category}' disabled.` };
  }

  const creds = resolveActiveCredentials();
  if (!creds.token || !creds.chatId) {
    const statusText = 'Unconfigured: set TELEGRAM_BOT_TOKEN and TELEGRAM_CHAT_ID on server.';
    if (params.category === 'test') {
      recordDelivery({
        id: `tg-${Date.now().toString(36)}`,
        timestampUtc: new Date().toISOString(),
        category: params.category,
        title: params.title,
        ok: false,
        statusText,
      });
    }
    return { ok: false, statusText };
  }

  const text = [
    `[JARVIS // ${params.title}]`,
    ...params.lines.filter(Boolean).slice(0, 12),
    `UTC: ${new Date().toISOString()}`,
  ].join('\n');

  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 6500);
  try {
    const resp = await fetch(
      `https://api.telegram.org/bot${encodeURIComponent(creds.token)}/sendMessage`,
      {
        method: 'POST',
        signal: ctrl.signal,
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          chat_id: creds.chatId,
          text,
          disable_web_page_preview: true,
        }),
      },
    );

    const payload = (await resp.json().catch(() => ({}))) as {
      ok?: boolean;
      description?: string;
    };

    const ok = resp.ok && Boolean(payload.ok);
    const statusText = ok
      ? 'Delivered to Telegram.'
      : `Telegram API rejected (${resp.status}): ${payload.description ?? 'Unknown error'}`;

    recordDelivery({
      id: `tg-${Date.now().toString(36)}`,
      timestampUtc: new Date().toISOString(),
      category: params.category,
      title: params.title,
      ok,
      statusText,
    });
    return { ok, statusText };
  } catch (err) {
    const statusText = err instanceof Error ? err.message : 'Telegram request timed out or failed.';
    recordDelivery({
      id: `tg-${Date.now().toString(36)}`,
      timestampUtc: new Date().toISOString(),
      category: params.category,
      title: params.title,
      ok: false,
      statusText,
    });
    return { ok: false, statusText };
  } finally {
    clearTimeout(timer);
  }
}
