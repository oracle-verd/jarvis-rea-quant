import type express from 'express';
import {
  computeWorkspaceCapitalMetrics,
  type PaperPosition,
  type TradingWorkspace,
} from './autonomousWorkspaceStore.ts';
import type { TradeRecord } from '../src/lib/learningJournal.ts';

type WorkspaceCapitalMetrics = ReturnType<typeof computeWorkspaceCapitalMetrics>;

export type HudStreamEventName =
  | 'hud:init'
  | 'price:tick'
  | 'paper:event'
  | 'radar:sweep'
  | 'broker:execution';

export interface HudPriceTickItem {
  symbol: string;
  price: number;
  changePct?: number;
  source: string;
  timestampUtc: string;
}

export interface HudPriceTickPayload {
  ticks: HudPriceTickItem[];
  workspaceId: string;
  openPositions: PaperPosition[];
  capitalMetrics: WorkspaceCapitalMetrics;
  cycleCount?: number;
  timestampUtc: string;
}

export interface HudPaperEventPayload {
  eventType: 'OPEN' | 'BE' | 'CLOSE' | 'COOLDOWN';
  workspaceId: string;
  workspaceName: string;
  position?: PaperPosition;
  trade?: TradeRecord;
  reason?: string;
  summary: string;
  activeWorkspace?: TradingWorkspace;
  capitalMetrics?: WorkspaceCapitalMetrics;
  timestampUtc: string;
}

export interface HudRadarSweepPayload {
  symbol: string;
  label: string;
  score: number;
  bias: 'BULLISH' | 'BEARISH' | 'NEUTRAL';
  sweepStatus: string;
  sweptLevel: number | null;
  poiZone: string;
  timestampUtc: string;
}

export interface HudBrokerExecutionPayload {
  adapter: string;
  mode: 'LIVE' | 'PAPER';
  symbol: string;
  side: 'LONG' | 'SHORT';
  externalOrderId?: string;
  status: 'SUBMITTED' | 'FILLED' | 'REJECTED' | 'PAPER_ONLY';
  detail: string;
  timestampUtc: string;
}

const MAX_SSE_CLIENTS = 64;
const clients = new Set<express.Response>();

export function getLiveStreamClientCount(): number {
  return clients.size;
}

export function broadcastHudEvent(eventName: HudStreamEventName, payload: unknown): void {
  if (clients.size === 0) return;
  const serialized = `event: ${eventName}\ndata: ${JSON.stringify(payload)}\n\n`;
  for (const res of Array.from(clients)) {
    try {
      res.write(serialized);
    } catch {
      clients.delete(res);
    }
  }
}

export function registerHudSseClient(
  req: express.Request,
  res: express.Response,
  initialPayload: {
    activeWorkspace: TradingWorkspace;
    capitalMetrics: WorkspaceCapitalMetrics;
  },
): void {
  res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
  res.setHeader('Cache-Control', 'no-cache, no-transform');
  res.setHeader('Connection', 'keep-alive');
  res.setHeader('X-Accel-Buffering', 'no');
  if (typeof res.flushHeaders === 'function') {
    res.flushHeaders();
  }

  if (clients.size >= MAX_SSE_CLIENTS) {
    const oldest = clients.values().next().value;
    if (oldest) {
      try {
        oldest.end();
      } catch {
        // Ignore stale client cleanup
      }
      clients.delete(oldest);
    }
  }

  clients.add(res);
  res.write(
    `event: hud:init\ndata: ${JSON.stringify({
      ...initialPayload,
      timestampUtc: new Date().toISOString(),
    })}\n\n`,
  );

  const heartbeat = setInterval(() => {
    try {
      res.write(`: heartbeat ${Date.now()}\n\n`);
    } catch {
      clearInterval(heartbeat);
      clients.delete(res);
    }
  }, 20_000);
  if (typeof heartbeat.unref === 'function') {
    heartbeat.unref();
  }

  req.on('close', () => {
    clearInterval(heartbeat);
    clients.delete(res);
  });
}
