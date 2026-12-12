import { normalizeTradingViewSymbol } from './ictDexter.ts';
import type { TradeRecord } from './learningJournal.ts';

export type CanonicalKillzone =
  | 'NY AM'
  | 'London'
  | 'NY PM'
  | '24/7 Synthetic'
  | 'Asian / Other';

export type CanonicalSdBucket = '-1.0 SD' | '-1.5 SD' | '-2.0 SD' | '-2.5 SD' | '-4.0 SD' | 'Other';

export interface SdBucketMetric {
  sdBucket: CanonicalSdBucket;
  tradesCount: number;
  wins: number;
  winRatePct: number;
  netR: number;
  expectancyR: number;
}

export interface AssetKillzoneCell {
  symbol: string;
  killzone: CanonicalKillzone;
  tradesCount: number;
  wins: number;
  losses: number;
  winRatePct: number;
  profitFactor: number;
  netR: number;
  expectancyR: number;
  processRatePct: number;
  recommendedSd: CanonicalSdBucket;
  sdBreakdown: SdBucketMetric[];
}

export interface PerformanceMatrixSummary {
  totalTrades: number;
  uniqueAssets: string[];
  uniqueKillzones: CanonicalKillzone[];
  cells: AssetKillzoneCell[];
  sdSummary: SdBucketMetric[];
  bestCell: AssetKillzoneCell | null;
  worstCell: AssetKillzoneCell | null;
}

function round2(n: number): number {
  return Math.round(n * 100) / 100;
}

export function canonicalizeKillzone(raw: string): CanonicalKillzone {
  const lower = String(raw || '').toLowerCase();
  if (lower.includes('24/7') || lower.includes('synthetic')) return '24/7 Synthetic';
  if (lower.includes('ny am') || lower.includes('new york am')) return 'NY AM';
  if (lower.includes('ny pm') || lower.includes('lunch') || lower.includes('silver bullet pm')) {
    return 'NY PM';
  }
  if (lower.includes('london')) return 'London';
  return 'Asian / Other';
}

export function canonicalizeSdTarget(raw: string): CanonicalSdBucket {
  const s = String(raw || '');
  if (s.includes('-1.0')) return '-1.0 SD';
  if (s.includes('-1.5')) return '-1.5 SD';
  if (s.includes('-2.0')) return '-2.0 SD';
  if (s.includes('-2.5')) return '-2.5 SD';
  if (s.includes('-4.0')) return '-4.0 SD';
  return 'Other';
}

function summarizeSdBreakdown(trades: TradeRecord[]): SdBucketMetric[] {
  const map = new Map<CanonicalSdBucket, TradeRecord[]>();
  for (const t of trades) {
    const bucket = canonicalizeSdTarget(t.sdTargetLevel);
    const list = map.get(bucket) ?? [];
    list.push(t);
    map.set(bucket, list);
  }
  const metrics: SdBucketMetric[] = [];
  for (const [sdBucket, items] of map.entries()) {
    const wins = items.filter((t) => t.rMultiple > 0).length;
    const netR = round2(items.reduce((s, t) => s + t.rMultiple, 0));
    metrics.push({
      sdBucket,
      tradesCount: items.length,
      wins,
      winRatePct: Math.round((wins / items.length) * 1000) / 10,
      netR,
      expectancyR: round2(netR / items.length),
    });
  }
  return metrics.sort((a, b) => b.expectancyR - a.expectancyR || b.tradesCount - a.tradesCount);
}

export function computePerformanceMatrix(trades: TradeRecord[]): PerformanceMatrixSummary {
  if (!Array.isArray(trades) || trades.length === 0) {
    return {
      totalTrades: 0,
      uniqueAssets: [],
      uniqueKillzones: [],
      cells: [],
      sdSummary: [],
      bestCell: null,
      worstCell: null,
    };
  }

  const groups = new Map<string, { symbol: string; killzone: CanonicalKillzone; items: TradeRecord[] }>();
  const assetSet = new Set<string>();
  const kzSet = new Set<CanonicalKillzone>();

  for (const t of trades) {
    const symbol = normalizeTradingViewSymbol(t.symbol || 'UNKNOWN');
    const killzone = canonicalizeKillzone(t.sessionKillzone);
    assetSet.add(symbol);
    kzSet.add(killzone);
    const key = `${symbol}::${killzone}`;
    const existing = groups.get(key);
    if (existing) {
      existing.items.push(t);
    } else {
      groups.set(key, { symbol, killzone, items: [t] });
    }
  }

  const cells: AssetKillzoneCell[] = [];
  for (const { symbol, killzone, items } of groups.values()) {
    let wins = 0;
    let losses = 0;
    let grossWinR = 0;
    let grossLossR = 0;
    let processOk = 0;

    for (const t of items) {
      const r = Number.isFinite(t.rMultiple) ? t.rMultiple : 0;
      if (r > 0) {
        wins++;
        grossWinR += r;
      } else {
        losses++;
        grossLossR += Math.abs(r);
      }
      if (t.processFollowed) processOk++;
    }

    const netR = round2(grossWinR - grossLossR);
    const expectancyR = round2(netR / items.length);
    const profitFactor =
      grossLossR > 0
        ? round2(grossWinR / grossLossR)
        : grossWinR > 0
          ? 9.99
          : 0;

    const sdBreakdown = summarizeSdBreakdown(items);
    const bestSd =
      sdBreakdown.find((s) => s.sdBucket !== 'Other' && s.tradesCount >= 1) ?? sdBreakdown[0];

    cells.push({
      symbol,
      killzone,
      tradesCount: items.length,
      wins,
      losses,
      winRatePct: Math.round((wins / items.length) * 1000) / 10,
      profitFactor,
      netR,
      expectancyR,
      processRatePct: Math.round((processOk / items.length) * 1000) / 10,
      recommendedSd: bestSd?.sdBucket ?? '-2.0 SD',
      sdBreakdown,
    });
  }

  cells.sort((a, b) => b.netR - a.netR || b.expectancyR - a.expectancyR || b.tradesCount - a.tradesCount);
  const rankedByExp = [...cells].sort((a, b) => b.expectancyR - a.expectancyR);

  return {
    totalTrades: trades.length,
    uniqueAssets: Array.from(assetSet).sort(),
    uniqueKillzones: Array.from(kzSet),
    cells,
    sdSummary: summarizeSdBreakdown(trades),
    bestCell: rankedByExp[0] ?? null,
    worstCell: rankedByExp[rankedByExp.length - 1] ?? null,
  };
}

export function computeAssetSpecificScannerAdjustment(params: {
  matrix: PerformanceMatrixSummary;
  symbol: string;
  killzone: string;
  targetSd?: CanonicalSdBucket;
}): {
  delta: number;
  recommendedSd: CanonicalSdBucket;
  rationale: string | null;
} {
  const { matrix, symbol, killzone, targetSd } = params;
  const sym = normalizeTradingViewSymbol(symbol);
  const kz = canonicalizeKillzone(killzone);

  const exactCell = matrix.cells.find((c) => c.symbol === sym && c.killzone === kz);
  const assetCells = matrix.cells.filter((c) => c.symbol === sym);

  let chosenExp = 0;
  let sampleCount = 0;
  let recommendedSd: CanonicalSdBucket = '-2.0 SD';
  let scopeLabel = '';

  if (exactCell && exactCell.tradesCount >= 3) {
    chosenExp = exactCell.expectancyR;
    sampleCount = exactCell.tradesCount;
    recommendedSd = exactCell.recommendedSd;
    scopeLabel = `${sym} × ${kz}`;
  } else if (assetCells.length > 0) {
    const totalCount = assetCells.reduce((s, c) => s + c.tradesCount, 0);
    if (totalCount >= 4) {
      const totalNet = assetCells.reduce((s, c) => s + c.netR, 0);
      chosenExp = round2(totalNet / totalCount);
      sampleCount = totalCount;
      recommendedSd = assetCells[0].recommendedSd;
      scopeLabel = `${sym} aggregate`;
    }
  }

  if (sampleCount === 0) {
    return { delta: 0, recommendedSd: '-2.0 SD', rationale: null };
  }

  const confidence = Math.min(1, sampleCount / 10);
  // Bounded [-0.75, +0.75] based on empirical expectancyR
  let rawDelta = Math.max(-0.75, Math.min(0.75, chosenExp * 0.4 * confidence));

  if (targetSd && exactCell) {
    const sdRow = exactCell.sdBreakdown.find((s) => s.sdBucket === targetSd);
    if (sdRow && sdRow.tradesCount >= 2) {
      rawDelta += Math.max(-0.2, Math.min(0.2, sdRow.expectancyR * 0.1));
    }
  }

  const delta = Math.round(Math.max(-0.75, Math.min(0.75, rawDelta)) * 100) / 100;
  return {
    delta,
    recommendedSd,
    rationale: `${scopeLabel} (${sampleCount} trades, ${chosenExp >= 0 ? '+' : ''}${chosenExp}R exp, best ${recommendedSd})`,
  };
}
