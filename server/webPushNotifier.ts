import fs from 'node:fs';
import { createRequire } from 'node:module';
import net from 'node:net';
import path from 'node:path';
import type webPushTypes from 'web-push';
import { getDataRoot } from './store.ts';

const require = createRequire(import.meta.url);
const webpush = require('web-push') as typeof webPushTypes;

export type WebPushCategory =
  | 'killzoneSweeps'
  | 'entryTriggers'
  | 'tpSlHits'
  | 'cooldownLocks'
  | 'trainingEpochs';

export interface WebPushToggles {
  killzoneSweeps: boolean;
  entryTriggers: boolean;
  tpSlHits: boolean;
  cooldownLocks: boolean;
  trainingEpochs: boolean;
}

export interface StoredPushSubscriptionRecord {
  id: string;
  endpoint: string;
  expirationTime: number | null;
  keys: {
    p256dh: string;
    auth: string;
  };
  deviceLabel: string;
  createdAtUtc: string;
  lastDeliveredAtUtc?: string;
}

export interface WebPushDeliveryLog {
  id: string;
  timestampUtc: string;
  category: WebPushCategory | 'test';
  title: string;
  deliveredCount: number;
  failedCount: number;
  statusText: string;
}

interface StoredWebPushState {
  vapidPublicKey: string;
  vapidPrivateKey: string;
  vapidSubject: string;
  enabled: boolean;
  toggles: WebPushToggles;
  subscriptions: StoredPushSubscriptionRecord[];
  recentDeliveries: WebPushDeliveryLog[];
}

export interface PublicWebPushStatus {
  supported: boolean;
  publicKey: string;
  enabled: boolean;
  subscriptionCount: number;
  devices: Array<{
    id: string;
    deviceLabel: string;
    createdAtUtc: string;
    lastDeliveredAtUtc?: string;
  }>;
  toggles: WebPushToggles;
  recentDeliveries: WebPushDeliveryLog[];
}

const DEFAULT_TOGGLES: WebPushToggles = {
  killzoneSweeps: true,
  entryTriggers: true,
  tpSlHits: true,
  cooldownLocks: true,
  trainingEpochs: true,
};

function getWebPushFilePath(): string {
  return path.resolve(getDataRoot(), 'webpush.json');
}

function isPrivateOrLocalHostname(hostname: string): boolean {
  const lower = hostname.toLowerCase();
  if (lower === 'localhost' || lower.endsWith('.local') || lower === 'ip6-localhost') return true;
  if (net.isIP(lower)) {
    if (lower === '127.0.0.1' || lower === '::1' || lower === '0.0.0.0') return true;
    if (lower.startsWith('10.') || lower.startsWith('192.168.') || lower.startsWith('169.254.')) {
      return true;
    }
    if (/^172\.(1[6-9]|2\d|3[0-1])\./.test(lower)) return true;
    if (lower.startsWith('fc') || lower.startsWith('fd') || lower.startsWith('fe80:')) return true;
  }
  return false;
}

export function validatePushEndpointUrl(rawEndpoint: string): string {
  const parsed = new URL(rawEndpoint);
  if (parsed.protocol !== 'https:') {
    throw new Error('Push subscription endpoint must use HTTPS.');
  }
  if (!parsed.hostname || isPrivateOrLocalHostname(parsed.hostname)) {
    throw new Error('Push subscription endpoint hostname is not permitted.');
  }
  return parsed.toString();
}

function createInitialState(): StoredWebPushState {
  const envPub = process.env.VAPID_PUBLIC_KEY?.trim() ?? '';
  const envPriv = process.env.VAPID_PRIVATE_KEY?.trim() ?? '';
  const subject = process.env.VAPID_SUBJECT?.trim() || 'mailto:alerts@jarvis-marklvi.local';
  const generated =
    envPub && envPriv ? { publicKey: envPub, privateKey: envPriv } : webpush.generateVAPIDKeys();
  return {
    vapidPublicKey: generated.publicKey,
    vapidPrivateKey: generated.privateKey,
    vapidSubject: subject,
    enabled: true,
    toggles: { ...DEFAULT_TOGGLES },
    subscriptions: [],
    recentDeliveries: [],
  };
}

function readState(): StoredWebPushState {
  const filePath = getWebPushFilePath();
  if (!fs.existsSync(filePath)) {
    const initial = createInitialState();
    fs.writeFileSync(filePath, JSON.stringify(initial, null, 2), 'utf8');
    return initial;
  }
  try {
    const parsed = JSON.parse(fs.readFileSync(filePath, 'utf8')) as Partial<StoredWebPushState>;
    const envPub = process.env.VAPID_PUBLIC_KEY?.trim() ?? '';
    const envPriv = process.env.VAPID_PRIVATE_KEY?.trim() ?? '';
    const vapidPublicKey = envPub && envPriv ? envPub : (parsed.vapidPublicKey ?? '');
    const vapidPrivateKey = envPub && envPriv ? envPriv : (parsed.vapidPrivateKey ?? '');
    if (!vapidPublicKey || !vapidPrivateKey) {
      const fresh = createInitialState();
      fs.writeFileSync(filePath, JSON.stringify(fresh, null, 2), 'utf8');
      return fresh;
    }
    return {
      vapidPublicKey,
      vapidPrivateKey,
      vapidSubject: process.env.VAPID_SUBJECT?.trim() || parsed.vapidSubject || 'mailto:alerts@jarvis-marklvi.local',
      enabled: parsed.enabled !== false,
      toggles: { ...DEFAULT_TOGGLES, ...(parsed.toggles ?? {}) },
      subscriptions: Array.isArray(parsed.subscriptions) ? parsed.subscriptions.slice(0, 32) : [],
      recentDeliveries: Array.isArray(parsed.recentDeliveries) ? parsed.recentDeliveries.slice(0, 20) : [],
    };
  } catch {
    const initial = createInitialState();
    fs.writeFileSync(filePath, JSON.stringify(initial, null, 2), 'utf8');
    return initial;
  }
}

function writeState(state: StoredWebPushState): StoredWebPushState {
  fs.writeFileSync(getWebPushFilePath(), JSON.stringify(state, null, 2), 'utf8');
  return state;
}

export function getPublicWebPushStatus(): PublicWebPushStatus {
  const st = readState();
  return {
    supported: true,
    publicKey: st.vapidPublicKey,
    enabled: st.enabled,
    subscriptionCount: st.subscriptions.length,
    devices: st.subscriptions.map((s) => ({
      id: s.id,
      deviceLabel: s.deviceLabel,
      createdAtUtc: s.createdAtUtc,
      lastDeliveredAtUtc: s.lastDeliveredAtUtc,
    })),
    toggles: st.toggles,
    recentDeliveries: st.recentDeliveries,
  };
}

export function saveWebPushSubscription(params: {
  endpoint: string;
  expirationTime?: number | null;
  keys: { p256dh: string; auth: string };
  deviceLabel?: string;
}): PublicWebPushStatus {
  const cleanEndpoint = validatePushEndpointUrl(params.endpoint);
  const p256dh = String(params.keys?.p256dh ?? '').trim();
  const auth = String(params.keys?.auth ?? '').trim();
  if (!p256dh || !auth) {
    throw new Error('Push subscription keys (p256dh and auth) are required.');
  }

  const st = readState();
  const now = new Date().toISOString();
  const label = (params.deviceLabel?.trim() || 'Browser / PWA Client').slice(0, 64);
  const existingIdx = st.subscriptions.findIndex((s) => s.endpoint === cleanEndpoint);
  if (existingIdx >= 0) {
    st.subscriptions[existingIdx] = {
      ...st.subscriptions[existingIdx],
      expirationTime: params.expirationTime ?? null,
      keys: { p256dh, auth },
      deviceLabel: label,
    };
  } else {
    st.subscriptions.unshift({
      id: `wps-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 5)}`,
      endpoint: cleanEndpoint,
      expirationTime: params.expirationTime ?? null,
      keys: { p256dh, auth },
      deviceLabel: label,
      createdAtUtc: now,
    });
    st.subscriptions = st.subscriptions.slice(0, 32);
  }
  writeState(st);
  return getPublicWebPushStatus();
}

export function removeWebPushSubscription(endpoint: string): PublicWebPushStatus {
  const st = readState();
  st.subscriptions = st.subscriptions.filter((s) => s.endpoint !== endpoint);
  writeState(st);
  return getPublicWebPushStatus();
}

export function updateWebPushSettings(params: {
  enabled?: boolean;
  toggles?: Partial<WebPushToggles>;
}): PublicWebPushStatus {
  const st = readState();
  if (typeof params.enabled === 'boolean') {
    st.enabled = params.enabled;
  }
  if (params.toggles) {
    st.toggles = {
      killzoneSweeps:
        typeof params.toggles.killzoneSweeps === 'boolean'
          ? params.toggles.killzoneSweeps
          : st.toggles.killzoneSweeps,
      entryTriggers:
        typeof params.toggles.entryTriggers === 'boolean'
          ? params.toggles.entryTriggers
          : st.toggles.entryTriggers,
      tpSlHits:
        typeof params.toggles.tpSlHits === 'boolean'
          ? params.toggles.tpSlHits
          : st.toggles.tpSlHits,
      cooldownLocks:
        typeof params.toggles.cooldownLocks === 'boolean'
          ? params.toggles.cooldownLocks
          : st.toggles.cooldownLocks,
      trainingEpochs:
        typeof params.toggles.trainingEpochs === 'boolean'
          ? params.toggles.trainingEpochs
          : st.toggles.trainingEpochs,
    };
  }
  writeState(st);
  return getPublicWebPushStatus();
}

export async function sendWebPushAlert(params: {
  category: WebPushCategory | 'test';
  title: string;
  body: string;
  tag?: string;
  url?: string;
}): Promise<{ ok: boolean; deliveredCount: number; failedCount: number; error?: string }> {
  const st = readState();
  if (params.category !== 'test') {
    if (!st.enabled) {
      return { ok: false, deliveredCount: 0, failedCount: 0, error: 'Web Push alerts disabled.' };
    }
    if (!st.toggles[params.category]) {
      return { ok: false, deliveredCount: 0, failedCount: 0, error: `Web Push category ${params.category} muted.` };
    }
  }

  if (st.subscriptions.length === 0) {
    return {
      ok: false,
      deliveredCount: 0,
      failedCount: 0,
      error: 'No browser or PWA devices subscribed to Web Push yet.',
    };
  }

  webpush.setVapidDetails(st.vapidSubject, st.vapidPublicKey, st.vapidPrivateKey);

  const payload = JSON.stringify({
    title: params.title,
    body: params.body,
    tag: params.tag ?? `jarvis-${params.category}`,
    url: params.url ?? '/',
  });

  let deliveredCount = 0;
  let failedCount = 0;
  const expiredEndpoints = new Set<string>();
  const now = new Date().toISOString();

  await Promise.all(
    st.subscriptions.map(async (sub) => {
      try {
        await webpush.sendNotification(
          {
            endpoint: sub.endpoint,
            expirationTime: sub.expirationTime,
            keys: sub.keys,
          },
          payload,
          { TTL: 900 },
        );
        deliveredCount += 1;
        sub.lastDeliveredAtUtc = now;
      } catch (err) {
        failedCount += 1;
        const statusCode =
          typeof err === 'object' && err !== null && 'statusCode' in err
            ? Number((err as { statusCode?: number }).statusCode)
            : 0;
        if (statusCode === 404 || statusCode === 410) {
          expiredEndpoints.add(sub.endpoint);
        }
      }
    }),
  );

  if (expiredEndpoints.size > 0) {
    st.subscriptions = st.subscriptions.filter((s) => !expiredEndpoints.has(s.endpoint));
  }

  st.recentDeliveries.unshift({
    id: `wpd-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 5)}`,
    timestampUtc: now,
    category: params.category,
    title: params.title,
    deliveredCount,
    failedCount,
    statusText: deliveredCount > 0 ? `DELIVERED (${deliveredCount})` : 'FAILED (0 DELIVERED)',
  });
  st.recentDeliveries = st.recentDeliveries.slice(0, 20);
  writeState(st);

  return {
    ok: deliveredCount > 0,
    deliveredCount,
    failedCount,
    error: deliveredCount === 0 ? 'All push deliveries failed or subscriptions expired.' : undefined,
  };
}
