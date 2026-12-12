import { useEffect, useRef, useState } from 'react';
import type {
  PaperPosition,
  TradingWorkspace,
  WorkspaceCapitalMetrics,
} from '../components/types';

export interface LiveTickQuote {
  symbol: string;
  price: number;
  changePct?: number;
  source: string;
  timestampUtc: string;
}

export interface LiveSweepAlertBanner {
  id: string;
  symbol: string;
  label: string;
  score: number;
  bias: 'BULLISH' | 'BEARISH' | 'NEUTRAL';
  sweepStatus: string;
  sweptLevel: number | null;
  poiZone: string;
  timestampUtc: string;
}

export interface LiveStreamHudCallbacks {
  onWorkspacePulse?: (payload: {
    workspaceId?: string;
    openPositions?: PaperPosition[];
    capitalMetrics?: WorkspaceCapitalMetrics;
    activeWorkspace?: TradingWorkspace;
    shouldRefreshJournal?: boolean;
  }) => void;
  onSweepAlert?: (alert: LiveSweepAlertBanner) => void;
  onBrokerExecution?: (summary: string) => void;
}

export function useHudLiveStream(callbacks: LiveStreamHudCallbacks) {
  const [connected, setConnected] = useState(false);
  const [lastEventUtc, setLastEventUtc] = useState<string | null>(null);
  const [liveTicksBySymbol, setLiveTicksBySymbol] = useState<Record<string, LiveTickQuote>>({});
  const [latestSweepAlert, setLatestSweepAlert] = useState<LiveSweepAlertBanner | null>(null);
  const callbacksRef = useRef(callbacks);
  callbacksRef.current = callbacks;

  useEffect(() => {
    if (typeof window === 'undefined' || typeof EventSource === 'undefined') {
      return;
    }

    let es: EventSource | null = null;
    let reconnectTimer: number | null = null;
    let closedByCleanup = false;

    const connect = () => {
      if (closedByCleanup) return;
      if (typeof navigator !== 'undefined' && !navigator.onLine) return;

      es = new EventSource('/api/stream');

      es.addEventListener('hud:init', (evt) => {
        setConnected(true);
        setLastEventUtc(new Date().toISOString());
        try {
          const data = JSON.parse((evt as MessageEvent<string>).data) as {
            activeWorkspace?: TradingWorkspace;
            capitalMetrics?: WorkspaceCapitalMetrics;
          };
          if (data.activeWorkspace || data.capitalMetrics) {
            callbacksRef.current.onWorkspacePulse?.({
              activeWorkspace: data.activeWorkspace,
              capitalMetrics: data.capitalMetrics,
            });
          }
        } catch {
          // Ignore malformed init chunk
        }
      });

      es.addEventListener('price:tick', (evt) => {
        setConnected(true);
        try {
          const data = JSON.parse((evt as MessageEvent<string>).data) as {
            ticks?: LiveTickQuote[];
            workspaceId?: string;
            openPositions?: PaperPosition[];
            capitalMetrics?: WorkspaceCapitalMetrics;
            timestampUtc?: string;
          };
          setLastEventUtc(data.timestampUtc ?? new Date().toISOString());
          if (Array.isArray(data.ticks) && data.ticks.length > 0) {
            setLiveTicksBySymbol((prev) => {
              const next = { ...prev };
              for (const t of data.ticks!) {
                next[t.symbol] = t;
              }
              return next;
            });
          }
          callbacksRef.current.onWorkspacePulse?.({
            workspaceId: data.workspaceId,
            openPositions: data.openPositions,
            capitalMetrics: data.capitalMetrics,
          });
        } catch {
          // Ignore malformed tick frame
        }
      });

      es.addEventListener('paper:event', (evt) => {
        setConnected(true);
        try {
          const data = JSON.parse((evt as MessageEvent<string>).data) as {
            eventType?: 'OPEN' | 'BE' | 'CLOSE' | 'COOLDOWN';
            workspaceId?: string;
            activeWorkspace?: TradingWorkspace;
            capitalMetrics?: WorkspaceCapitalMetrics;
            timestampUtc?: string;
          };
          setLastEventUtc(data.timestampUtc ?? new Date().toISOString());
          callbacksRef.current.onWorkspacePulse?.({
            workspaceId: data.workspaceId,
            activeWorkspace: data.activeWorkspace,
            capitalMetrics: data.capitalMetrics,
            shouldRefreshJournal: data.eventType === 'CLOSE' || data.eventType === 'COOLDOWN',
          });
        } catch {
          // Ignore malformed paper event
        }
      });

      es.addEventListener('radar:sweep', (evt) => {
        setConnected(true);
        try {
          const data = JSON.parse((evt as MessageEvent<string>).data) as Omit<LiveSweepAlertBanner, 'id'>;
          const banner: LiveSweepAlertBanner = {
            id: `sweep-${Date.now().toString(36)}`,
            ...data,
          };
          setLastEventUtc(data.timestampUtc);
          setLatestSweepAlert(banner);
          callbacksRef.current.onSweepAlert?.(banner);
        } catch {
          // Ignore malformed sweep alert
        }
      });

      es.addEventListener('broker:execution', (evt) => {
        setConnected(true);
        try {
          const data = JSON.parse((evt as MessageEvent<string>).data) as {
            adapter: string;
            mode: string;
            symbol: string;
            side: string;
            status: string;
            detail: string;
            timestampUtc: string;
          };
          setLastEventUtc(data.timestampUtc);
          callbacksRef.current.onBrokerExecution?.(
            `[${data.adapter} ${data.status}] ${data.side} ${data.symbol}: ${data.detail}`,
          );
        } catch {
          // Ignore malformed broker execution frame
        }
      });

      es.onerror = () => {
        setConnected(false);
        es?.close();
        es = null;
        if (!closedByCleanup && reconnectTimer === null) {
          reconnectTimer = window.setTimeout(() => {
            reconnectTimer = null;
            connect();
          }, 4000);
        }
      };
    };

    const handleOnline = () => {
      if (!es) connect();
    };
    window.addEventListener('online', handleOnline);
    connect();

    return () => {
      closedByCleanup = true;
      window.removeEventListener('online', handleOnline);
      if (reconnectTimer !== null) {
        window.clearTimeout(reconnectTimer);
      }
      es?.close();
    };
  }, []);

  return {
    sseConnected: connected,
    lastSseEventUtc: lastEventUtc,
    liveTicksBySymbol,
    latestSweepAlert,
  };
}
