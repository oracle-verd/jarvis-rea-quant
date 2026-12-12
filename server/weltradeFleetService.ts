import fs from 'node:fs';
import path from 'node:path';
import {
  analyzeWeltradeInstrument,
  WELTRADE_SYNTX_CATALOG,
  type WeltradeCategory,
  type WeltradeFleetItem,
  type WeltradeFleetSnapshot,
  type WeltradeInstrumentSpec,
} from '../src/lib/weltradeFleet.ts';
import {
  fetchLiveOhlcvCandles,
  fetchWeltradeBatchLiveQuotes,
  getWeltradeRateLimitUntilMs,
  type LiveQuoteSnapshot,
  readWeltradeDiskBarsSync,
} from './marketDataService.ts';
import { getDataRoot } from './store.ts';

const FLEET_FILE = path.resolve(getDataRoot(), 'weltrade-syntx-fleet.json');

let fleetState: WeltradeFleetSnapshot | null = null;
let bgTimer: ReturnType<typeof setInterval> | null = null;
let activeScanPromise: Promise<WeltradeFleetSnapshot> | null = null;
let bgCursorIndex = 0;

function computeSummary(items: WeltradeFleetItem[]): WeltradeFleetSnapshot['summary'] {
  const analyzedWithBars = items.filter((i) => i.barsCount >= 10).length;
  const executeCount = items.filter((i) => i.status === 'EXECUTE').length;
  const limitCount = items.filter((i) => i.status === 'LIMIT_POI').length;
  const conditionalCount = items.filter((i) => i.status === 'CONDITIONAL').length;
  const watchCount = items.filter((i) => i.status === 'WATCH' || i.status === 'SYNCING').length;
  const avgConfluence =
    items.length > 0
      ? Number((items.reduce((acc, i) => acc + i.confluenceScore, 0) / items.length).toFixed(1))
      : 0;
  return {
    totalInstruments: items.length,
    analyzedWithBars,
    executeCount,
    limitCount,
    conditionalCount,
    watchCount,
    avgConfluence,
  };
}

function sortItems(items: WeltradeFleetItem[]): WeltradeFleetItem[] {
  const priority: Record<WeltradeFleetItem['status'], number> = {
    EXECUTE: 0,
    LIMIT_POI: 1,
    CONDITIONAL: 2,
    WATCH: 3,
    SYNCING: 4,
  };
  return [...items].sort((a, b) => {
    const pDiff = priority[a.status] - priority[b.status];
    if (pDiff !== 0) return pDiff;
    if (b.confluenceScore !== a.confluenceScore) return b.confluenceScore - a.confluenceScore;
    return a.code.localeCompare(b.code);
  });
}

function saveFleetToDisk(snap: WeltradeFleetSnapshot): void {
  try {
    fs.mkdirSync(path.dirname(FLEET_FILE), { recursive: true });
    fs.writeFileSync(FLEET_FILE, JSON.stringify(snap, null, 2), 'utf8');
  } catch {
    // Non-fatal disk write error
  }
}

function hydrateFleetFromDiskAndBars(): WeltradeFleetSnapshot {
  const existingMap = new Map<string, WeltradeFleetItem>();
  if (fs.existsSync(FLEET_FILE)) {
    try {
      const saved = JSON.parse(fs.readFileSync(FLEET_FILE, 'utf8')) as WeltradeFleetSnapshot;
      if (saved && Array.isArray(saved.items)) {
        for (const item of saved.items) {
          existingMap.set(item.code, item);
        }
      }
    } catch {
      // Ignore corrupt saved fleet snapshot
    }
  }

  const items: WeltradeFleetItem[] = WELTRADE_SYNTX_CATALOG.map((spec) => {
    const cached5m = readWeltradeDiskBarsSync(spec.code, '5M', 72 * 3_600_000);
    const cached15m = readWeltradeDiskBarsSync(spec.code, '15M', 72 * 3_600_000);
    if (cached5m || cached15m) {
      const prior = existingMap.get(spec.code);
      return analyzeWeltradeInstrument({
        spec,
        candles5m: cached5m,
        candles15m: cached15m,
        liveQuote:
          prior && prior.spotPrice !== null
            ? {
                bid: prior.bid ?? prior.spotPrice,
                ask: prior.ask ?? prior.spotPrice,
                mid: prior.spotPrice,
                change24hPct: prior.change24hPct,
              }
            : null,
        feedSource: 'DISK_CACHE',
      });
    }
    const existing = existingMap.get(spec.code);
    if (existing) return existing;
    return analyzeWeltradeInstrument({
      spec,
      candles5m: null,
      candles15m: null,
      liveQuote: null,
      feedSource: 'PENDING_SYNC',
    });
  });

  const sorted = sortItems(items);
  const rlUntil = getWeltradeRateLimitUntilMs();
  return {
    ok: true,
    updatedAtUtc: new Date().toISOString(),
    scanning: false,
    scanProgress: {
      completed: sorted.filter((i) => i.barsCount >= 10).length,
      total: sorted.length,
      currentSymbol: null,
    },
    rateLimitedUntilUtc: rlUntil > Date.now() ? new Date(rlUntil).toISOString() : null,
    summary: computeSummary(sorted),
    items: sorted,
  };
}

function ensureFleetLoaded(): WeltradeFleetSnapshot {
  if (!fleetState) {
    fleetState = hydrateFleetFromDiskAndBars();
  }
  return fleetState;
}

async function analyzeSpecLive(
  spec: WeltradeInstrumentSpec,
  quoteMap?: Map<string, LiveQuoteSnapshot>,
  forceLiveFetch = true,
): Promise<WeltradeFleetItem> {
  let feed5m = null;
  let feed15m = null;
  let feedSource: WeltradeFleetItem['feedSource'] = 'DISK_CACHE';

  const cached5m = readWeltradeDiskBarsSync(spec.code, '5M', 72 * 3_600_000);
  const cached15m = readWeltradeDiskBarsSync(spec.code, '15M', 72 * 3_600_000);

  if (forceLiveFetch && Date.now() >= getWeltradeRateLimitUntilMs()) {
    feed5m = await fetchLiveOhlcvCandles(spec.symbol, '5M').catch(() => null);
    if (feed5m?.ok && feed5m.candles.length >= 10) {
      feedSource = 'LIVE_BARS';
    }
    // Only fetch 15M separately if rate-limit window clear and 5M succeeded
    if (feed5m?.ok && Date.now() >= getWeltradeRateLimitUntilMs()) {
      feed15m = await fetchLiveOhlcvCandles(spec.symbol, '15M').catch(() => null);
    }
  }

  const wsQuote = quoteMap?.get(spec.code) ?? feed5m?.liveQuote ?? null;
  const candles5m = feed5m?.ok && feed5m.candles.length >= 10 ? feed5m.candles : cached5m;
  const candles15m = feed15m?.ok && feed15m.candles.length >= 10 ? feed15m.candles : cached15m;

  if (feedSource !== 'LIVE_BARS') {
    feedSource =
      candles5m || candles15m ? 'DISK_CACHE' : wsQuote ? 'WS_QUOTE' : 'PENDING_SYNC';
  }

  return analyzeWeltradeInstrument({
    spec,
    candles5m,
    candles15m,
    liveQuote: wsQuote
      ? {
          bid: wsQuote.bid,
          ask: wsQuote.ask,
          mid: wsQuote.mid,
          change24hPct: wsQuote.change24hPct,
        }
      : null,
    feedSource,
    precisionOverride: feed5m?.precision ?? undefined,
  });
}

export async function getWeltradeFleetSnapshot(refreshQuotes = false): Promise<WeltradeFleetSnapshot> {
  const snap = ensureFleetLoaded();
  if (refreshQuotes) {
    try {
      const quoteMap = await fetchWeltradeBatchLiveQuotes(WELTRADE_SYNTX_CATALOG.map((s) => s.code));
      if (quoteMap.size > 0) {
        const updatedItems = snap.items.map((item) => {
          const q = quoteMap.get(item.code);
          if (!q) return item;
          const spec = WELTRADE_SYNTX_CATALOG.find((s) => s.code === item.code);
          if (!spec) return item;
          const c5 = readWeltradeDiskBarsSync(spec.code, '5M', 72 * 3_600_000);
          const c15 = readWeltradeDiskBarsSync(spec.code, '15M', 72 * 3_600_000);
          if (c5 || c15) {
            return analyzeWeltradeInstrument({
              spec,
              candles5m: c5,
              candles15m: c15,
              liveQuote: { bid: q.bid, ask: q.ask, mid: q.mid, change24hPct: q.change24hPct },
              feedSource: item.feedSource === 'LIVE_BARS' ? 'LIVE_BARS' : 'DISK_CACHE',
            });
          }
          return {
            ...item,
            spotPrice: q.mid,
            bid: q.bid,
            ask: q.ask,
            change24hPct: q.change24hPct,
            feedSource: 'WS_QUOTE' as const,
            status: item.status === 'SYNCING' ? ('WATCH' as const) : item.status,
          };
        });
        const sorted = sortItems(updatedItems);
        fleetState = {
          ...snap,
          updatedAtUtc: new Date().toISOString(),
          summary: computeSummary(sorted),
          items: sorted,
        };
        saveFleetToDisk(fleetState);
      }
    } catch {
      // Non-fatal WS batch quote failure
    }
  }
  const rlUntil = getWeltradeRateLimitUntilMs();
  fleetState = {
    ...ensureFleetLoaded(),
    rateLimitedUntilUtc: rlUntil > Date.now() ? new Date(rlUntil).toISOString() : null,
  };
  return fleetState;
}

export async function analyzeSingleWeltradeFleetItem(rawSymbol: string): Promise<{
  ok: boolean;
  item: WeltradeFleetItem | null;
  snapshot: WeltradeFleetSnapshot;
}> {
  const snap = ensureFleetLoaded();
  const clean = rawSymbol.replace(/^WELTRADE:/i, '').trim().toLowerCase();
  const spec =
    WELTRADE_SYNTX_CATALOG.find(
      (s) => s.code.toLowerCase() === clean || s.symbol.toLowerCase() === rawSymbol.trim().toLowerCase(),
    ) ?? null;
  if (!spec) {
    return { ok: false, item: null, snapshot: snap };
  }

  const quoteMap = await fetchWeltradeBatchLiveQuotes([spec.code]).catch(() => new Map());
  const updatedItem = await analyzeSpecLive(spec, quoteMap, true);

  const nextItems = sortItems(
    snap.items.map((existing) => (existing.code === updatedItem.code ? updatedItem : existing)),
  );
  const rlUntil = getWeltradeRateLimitUntilMs();
  fleetState = {
    ok: true,
    updatedAtUtc: new Date().toISOString(),
    scanning: snap.scanning,
    scanProgress: {
      completed: nextItems.filter((i) => i.barsCount >= 10).length,
      total: nextItems.length,
      currentSymbol: null,
    },
    rateLimitedUntilUtc: rlUntil > Date.now() ? new Date(rlUntil).toISOString() : null,
    summary: computeSummary(nextItems),
    items: nextItems,
  };
  saveFleetToDisk(fleetState);
  return { ok: true, item: updatedItem, snapshot: fleetState };
}

export async function scanWeltradeFleetBatch(options?: {
  category?: WeltradeCategory | 'ALL';
  limit?: number;
}): Promise<WeltradeFleetSnapshot> {
  if (activeScanPromise) {
    return activeScanPromise;
  }

  activeScanPromise = (async () => {
    const base = ensureFleetLoaded();
    const category = options?.category ?? 'ALL';
    const maxBatch = Math.min(WELTRADE_SYNTX_CATALOG.length, Math.max(1, options?.limit ?? 10));

    const candidates = WELTRADE_SYNTX_CATALOG.filter((s) =>
      category === 'ALL' ? true : s.category === category,
    );

    // Prioritize items missing bars or oldest analyzed first
    const byPriority = [...candidates].sort((a, b) => {
      const ia = base.items.find((x) => x.code === a.code);
      const ib = base.items.find((x) => x.code === b.code);
      const barsA = ia?.barsCount ?? 0;
      const barsB = ib?.barsCount ?? 0;
      if ((barsA < 10) !== (barsB < 10)) return barsA < 10 ? -1 : 1;
      return String(ia?.lastAnalyzedUtc ?? '').localeCompare(String(ib?.lastAnalyzedUtc ?? ''));
    });

    const batch = byPriority.slice(0, maxBatch);
    const quoteMap = await fetchWeltradeBatchLiveQuotes(WELTRADE_SYNTX_CATALOG.map((s) => s.code)).catch(
      () => new Map<string, LiveQuoteSnapshot>(),
    );

    let workingItems = [...base.items];
    fleetState = {
      ...base,
      scanning: true,
      scanProgress: { completed: 0, total: batch.length, currentSymbol: batch[0]?.code ?? null },
    };

    for (let idx = 0; idx < batch.length; idx++) {
      const spec = batch[idx];
      fleetState = {
        ...fleetState,
        scanning: true,
        scanProgress: {
          completed: idx,
          total: batch.length,
          currentSymbol: spec.code,
        },
      };

      const analyzed = await analyzeSpecLive(spec, quoteMap, true);
      workingItems = workingItems.map((it) => (it.code === analyzed.code ? analyzed : it));

      if (Date.now() < getWeltradeRateLimitUntilMs()) {
        // Hydrate remaining from WS quotes & disk cache without hammering HTTP 429
        break;
      }
      await new Promise((r) => setTimeout(r, 420));
    }

    // Also update live WS spots across the whole catalog
    const finalItems = sortItems(
      workingItems.map((it) => {
        const q = quoteMap.get(it.code);
        if (!q || it.spotPrice === q.mid) return it;
        return {
          ...it,
          spotPrice: q.mid,
          bid: q.bid,
          ask: q.ask,
          change24hPct: q.change24hPct ?? it.change24hPct,
        };
      }),
    );

    const rlUntil = getWeltradeRateLimitUntilMs();
    fleetState = {
      ok: true,
      updatedAtUtc: new Date().toISOString(),
      scanning: false,
      scanProgress: {
        completed: finalItems.filter((i) => i.barsCount >= 10).length,
        total: finalItems.length,
        currentSymbol: null,
      },
      rateLimitedUntilUtc: rlUntil > Date.now() ? new Date(rlUntil).toISOString() : null,
      summary: computeSummary(finalItems),
      items: finalItems,
    };
    saveFleetToDisk(fleetState);
    return fleetState;
  })().finally(() => {
    activeScanPromise = null;
  });

  return activeScanPromise;
}

export function startWeltradeFleetBackgroundLoop(): void {
  ensureFleetLoaded();
  if (bgTimer) return;

  // Initial warm-up after 4 seconds: refresh WS quotes across all 34 symbols + 2 bar fetches
  setTimeout(() => {
    void getWeltradeFleetSnapshot(true).catch(() => undefined);
    void stepBackgroundSweep().catch(() => undefined);
  }, 4000);

  // Gentle paced sweep every 22 seconds (~2 instruments per tick) so all 34 SyntX assets stay analyzed 24/7
  bgTimer = setInterval(() => {
    void stepBackgroundSweep().catch(() => undefined);
  }, 22_000);
}

async function stepBackgroundSweep(): Promise<void> {
  if (activeScanPromise || Date.now() < getWeltradeRateLimitUntilMs()) {
    return;
  }
  const snap = ensureFleetLoaded();
  const quoteMap = await fetchWeltradeBatchLiveQuotes(
    WELTRADE_SYNTX_CATALOG.slice(bgCursorIndex, bgCursorIndex + 6).map((s) => s.code),
  ).catch(() => new Map<string, LiveQuoteSnapshot>());

  let working = [...snap.items];
  for (let i = 0; i < 2; i++) {
    const spec = WELTRADE_SYNTX_CATALOG[bgCursorIndex % WELTRADE_SYNTX_CATALOG.length];
    bgCursorIndex = (bgCursorIndex + 1) % WELTRADE_SYNTX_CATALOG.length;
    const item = await analyzeSpecLive(spec, quoteMap, true);
    working = working.map((it) => (it.code === item.code ? item : it));
    if (Date.now() < getWeltradeRateLimitUntilMs()) break;
  }

  const sorted = sortItems(working);
  const rlUntil = getWeltradeRateLimitUntilMs();
  fleetState = {
    ok: true,
    updatedAtUtc: new Date().toISOString(),
    scanning: false,
    scanProgress: {
      completed: sorted.filter((i) => i.barsCount >= 10).length,
      total: sorted.length,
      currentSymbol: null,
    },
    rateLimitedUntilUtc: rlUntil > Date.now() ? new Date(rlUntil).toISOString() : null,
    summary: computeSummary(sorted),
    items: sorted,
  };
  saveFleetToDisk(fleetState);
}
