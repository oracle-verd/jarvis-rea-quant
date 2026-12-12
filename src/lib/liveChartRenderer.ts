import { type Candle, type MarketSnapshotMetrics, type TimeframeIctDossier } from './ictDexter.ts';
import { type Coupled15m5m1mAnalysis, type FourHourPo3Analysis } from './ictPo3MtfEngine.ts';
import { type IpdaLookbackMatrix, type IpdaTimeEngineState } from './ipdaEngine.ts';

export interface LiveFeedPayload {
  ok: boolean;
  source: 'yahoo' | 'binance' | 'tradingview' | 'weltrade' | 'deriv' | 'unavailable';
  tvSymbol: string;
  feedTicker: string;
  timeframe: string;
  precision: number;
  candles: Candle[];
  metrics: MarketSnapshotMetrics | null;
  latestSweep: {
    kind: 'BSL' | 'SSL';
    sweptLevel: number;
    extremePrice: number;
    expectedDirection: string;
  } | null;
  latestFvg: {
    direction: 'BULLISH' | 'BEARISH';
    high: number;
    low: number;
    ce50: number;
    mitigated: boolean;
  } | null;
  ictDossier?: TimeframeIctDossier | null;
  liveQuote?: {
    ok: boolean;
    source: string;
    tvSymbol: string;
    code: string;
    bid: number;
    ask: number;
    mid: number;
    change24hPct: number | null;
    timestampMs: number;
  } | null;
  error?: string;
}

export interface LiveMtfPairResponse {
  ok: boolean;
  nyTime: string;
  killzone: string;
  primary: LiveFeedPayload;
  correlated: LiveFeedPayload | null;
  smtComparisonSummary: string;
  ipdaTime?: IpdaTimeEngineState;
  ipdaLookback?: IpdaLookbackMatrix | null;
  coupledFrames?: Partial<Record<'4H' | '15M' | '5M' | '1M', LiveFeedPayload>>;
  fourHourPo3?: FourHourPo3Analysis | null;
  coupled15m5m1m?: Coupled15m5m1mAnalysis | null;
}

function drawCandlePane(
  ctx: CanvasRenderingContext2D,
  paneX: number,
  paneY: number,
  paneW: number,
  paneH: number,
  feed: LiveFeedPayload,
  titlePrefix: string,
) {
  ctx.fillStyle = '#070b12';
  ctx.fillRect(paneX, paneY, paneW, paneH);
  ctx.strokeStyle = '#1e293b';
  ctx.lineWidth = 1;
  ctx.strokeRect(paneX, paneY, paneW, paneH);

  // Header strip
  ctx.fillStyle = '#0d1421';
  ctx.fillRect(paneX, paneY, paneW, 38);
  ctx.fillStyle = '#38bdf8';
  ctx.font = 'bold 12px "JetBrains Mono", monospace';
  const lastStr = feed.metrics ? feed.metrics.lastClose.toFixed(feed.precision) : '—';
  const zoneStr = feed.metrics ? `${feed.metrics.zoneLabel} (${feed.metrics.positionInRangePct}%)` : '';
  const cisdStr = feed.ictDossier?.cisd.confirmed ? `CISD:${feed.ictDossier.cisd.direction}` : '';
  const microStr = feed.ictDossier ? `MICRO:${feed.ictDossier.microChannel.direction}` : '';
  ctx.fillText(
    `${titlePrefix}: ${feed.tvSymbol} (${feed.timeframe})  |  Close: ${lastStr}  ${zoneStr}  ${cisdStr}  ${microStr}`,
    paneX + 12,
    paneY + 16,
  );
  if (feed.ictDossier) {
    const c = feed.ictDossier.currentCandle;
    ctx.fillStyle = '#94a3b8';
    ctx.font = '10px "JetBrains Mono", monospace';
    ctx.fillText(
      `O:${c.open.toFixed(feed.precision)} H:${c.high.toFixed(feed.precision)} L:${c.low.toFixed(feed.precision)} C:${c.close.toFixed(feed.precision)} | Bias:${feed.ictDossier.bias} | PO3:${feed.ictDossier.po3Phase}`,
      paneX + 12,
      paneY + 31,
    );
  }

  const candles = feed.candles;
  if (!candles || candles.length === 0) {
    ctx.fillStyle = '#94a3b8';
    ctx.font = '12px "JetBrains Mono", monospace';
    ctx.fillText(feed.error ?? 'No OHLC bars returned for pane.', paneX + 14, paneY + 70);
    return;
  }

  const plotLeft = paneX + 14;
  const plotRight = paneX + paneW - 92;
  const plotTop = paneY + 48;
  const plotBottom = paneY + paneH - 28;
  const plotW = Math.max(plotRight - plotLeft, 60);
  const plotH = Math.max(plotBottom - plotTop, 60);

  const prices = candles.flatMap((c) => [c.high, c.low]);
  const rawMin = Math.min(...prices);
  const rawMax = Math.max(...prices);
  const pad = (rawMax - rawMin) * 0.08 || 0.001;
  const minP = rawMin - pad;
  const maxP = rawMax + pad;
  const span = maxP - minP || 1;

  const yOf = (price: number) => plotBottom - ((price - minP) / span) * plotH;

  // Grid & right-side price ladder
  ctx.strokeStyle = 'rgba(148, 163, 184, 0.12)';
  ctx.fillStyle = '#94a3b8';
  ctx.font = '11px "JetBrains Mono", monospace';
  for (let i = 0; i <= 4; i++) {
    const frac = i / 4;
    const price = minP + frac * span;
    const y = yOf(price);
    ctx.beginPath();
    ctx.moveTo(plotLeft, y);
    ctx.lineTo(plotRight, y);
    ctx.stroke();
    ctx.fillText(price.toFixed(feed.precision), plotRight + 6, y + 4);
  }

  // 50% Equilibrium line
  if (feed.metrics) {
    const eqY = yOf(feed.metrics.equilibrium50);
    ctx.save();
    ctx.setLineDash([5, 4]);
    ctx.strokeStyle = '#38bdf8';
    ctx.beginPath();
    ctx.moveTo(plotLeft, eqY);
    ctx.lineTo(plotRight, eqY);
    ctx.stroke();
    ctx.fillStyle = '#38bdf8';
    ctx.fillText(`50% ${feed.metrics.equilibrium50.toFixed(feed.precision)}`, plotLeft + 4, eqY - 4);
    ctx.restore();
  }

  // Algorithmic ICT Order Blocks & Unicorns/Breakers
  const activeOb = feed.ictDossier?.orderBlocks.filter((o) => !o.mitigated).slice(-1)[0];
  if (activeOb) {
    const yTop = yOf(activeOb.high);
    const yBot = yOf(activeOb.low);
    const boxY = Math.min(yTop, yBot);
    const boxH = Math.max(4, Math.abs(yBot - yTop));
    ctx.fillStyle = activeOb.direction === 'BULLISH' ? 'rgba(56, 189, 248, 0.10)' : 'rgba(244, 63, 94, 0.10)';
    ctx.fillRect(plotLeft, boxY, plotW, boxH);
    ctx.strokeStyle = activeOb.direction === 'BULLISH' ? 'rgba(56, 189, 248, 0.55)' : 'rgba(244, 63, 94, 0.55)';
    ctx.strokeRect(plotLeft, boxY, plotW, boxH);
    ctx.fillStyle = '#cbd5e1';
    ctx.font = '10px "JetBrains Mono", monospace';
    ctx.fillText(
      `OB(${activeOb.direction}) MT:${activeOb.meanThreshold50.toFixed(feed.precision)}`,
      plotLeft + plotW * 0.48,
      boxY + 11,
    );
  }

  const activeUnicorn = feed.ictDossier?.breakersAndUnicorns.slice(-1)[0];
  if (activeUnicorn) {
    const uy = yOf(activeUnicorn.midpoint);
    ctx.save();
    ctx.setLineDash([3, 3]);
    ctx.strokeStyle = '#a855f7';
    ctx.beginPath();
    ctx.moveTo(plotLeft, uy);
    ctx.lineTo(plotRight, uy);
    ctx.stroke();
    ctx.fillStyle = '#d8b4fe';
    ctx.font = '10px "JetBrains Mono", monospace';
    ctx.fillText(
      `${activeUnicorn.kind} ${activeUnicorn.midpoint.toFixed(feed.precision)}`,
      plotLeft + 4,
      uy - 3,
    );
    ctx.restore();
  }

  // Liquidity Pools (EQH / EQL)
  const pool = feed.ictDossier?.liquidityPools.slice(-1)[0];
  if (pool) {
    const py = yOf(pool.level);
    ctx.save();
    ctx.setLineDash([2, 3]);
    ctx.strokeStyle = pool.swept ? '#fbbf24' : '#38bdf8';
    ctx.beginPath();
    ctx.moveTo(plotLeft, py);
    ctx.lineTo(plotRight, py);
    ctx.stroke();
    ctx.fillStyle = pool.swept ? '#fbbf24' : '#7dd3fc';
    ctx.font = '10px "JetBrains Mono", monospace';
    ctx.fillText(
      `${pool.kind}@${pool.level.toFixed(feed.precision)}${pool.swept ? '(SWEPT)' : ''}`,
      plotRight - 140,
      py - 3,
    );
    ctx.restore();
  }

  // Latest FVG shading
  if (feed.latestFvg) {
    const yTop = yOf(feed.latestFvg.high);
    const yBot = yOf(feed.latestFvg.low);
    ctx.fillStyle =
      feed.latestFvg.direction === 'BULLISH'
        ? 'rgba(16, 185, 129, 0.14)'
        : 'rgba(244, 63, 94, 0.14)';
    ctx.fillRect(plotLeft, Math.min(yTop, yBot), plotW, Math.max(3, Math.abs(yBot - yTop)));
    ctx.strokeStyle = feed.latestFvg.direction === 'BULLISH' ? '#10b981' : '#f43f5e';
    ctx.strokeRect(plotLeft, Math.min(yTop, yBot), plotW, Math.max(3, Math.abs(yBot - yTop)));
  }

  // Swept liquidity line
  if (feed.latestSweep) {
    const sy = yOf(feed.latestSweep.sweptLevel);
    ctx.save();
    ctx.setLineDash([4, 3]);
    ctx.strokeStyle = '#f59e0b';
    ctx.beginPath();
    ctx.moveTo(plotLeft, sy);
    ctx.lineTo(plotRight, sy);
    ctx.stroke();
    ctx.fillStyle = '#f59e0b';
    ctx.fillText(
      `SWEPT ${feed.latestSweep.kind} ${feed.latestSweep.sweptLevel.toFixed(feed.precision)}`,
      plotLeft + 4,
      sy + 12,
    );
    ctx.restore();
  }

  // Candlesticks
  const slotW = plotW / candles.length;
  const bodyW = Math.max(2, Math.min(12, slotW * 0.62));
  candles.forEach((c, idx) => {
    const cx = plotLeft + idx * slotW + slotW / 2;
    const yH = yOf(c.high);
    const yL = yOf(c.low);
    const yO = yOf(c.open);
    const yC = yOf(c.close);
    const bull = c.close >= c.open;
    const color = bull ? '#10b981' : '#ef4444';

    ctx.strokeStyle = color;
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    ctx.moveTo(cx, yH);
    ctx.lineTo(cx, yL);
    ctx.stroke();

    ctx.fillStyle = color;
    const top = Math.min(yO, yC);
    const h = Math.max(2, Math.abs(yC - yO));
    ctx.fillRect(cx - bodyW / 2, top, bodyW, h);
  });

  // Footer timestamps
  ctx.fillStyle = '#64748b';
  ctx.font = '10px "JetBrains Mono", monospace';
  const firstTs = candles[0]?.timestamp ?? '';
  const midTs = candles[Math.floor(candles.length / 2)]?.timestamp ?? '';
  const lastTs = candles[candles.length - 1]?.timestamp ?? '';
  ctx.fillText(firstTs, plotLeft, paneY + paneH - 8);
  ctx.fillText(midTs, plotLeft + plotW * 0.45, paneY + paneH - 8);
  ctx.fillText(lastTs, plotRight - 72, paneY + paneH - 8);
}

export function renderLiveFeedChartImage(
  snapshot: LiveMtfPairResponse,
  includeSmt = true,
): { mimeType: string; dataBase64: string; previewUrl: string } | null {
  if (!snapshot.primary?.ok || snapshot.primary.candles.length === 0) {
    return null;
  }

  const canvas = document.createElement('canvas');
  const showSmt = Boolean(includeSmt && snapshot.correlated?.ok && snapshot.correlated.candles.length > 0);
  canvas.width = 1280;
  canvas.height = showSmt ? 680 : 620;

  const ctx = canvas.getContext('2d');
  if (!ctx) return null;

  ctx.fillStyle = '#05080f';
  ctx.fillRect(0, 0, canvas.width, canvas.height);

  // Top telemetry bar
  ctx.fillStyle = '#0d1421';
  ctx.fillRect(0, 0, canvas.width, 32);
  ctx.fillStyle = '#e2e8f0';
  ctx.font = 'bold 12px "JetBrains Mono", monospace';
  ctx.fillText(
    `JARVIS VISION FEED  |  ${snapshot.primary.tvSymbol} @ ${snapshot.primary.timeframe}  |  NY: ${snapshot.nyTime} (${snapshot.killzone})  |  Feed: ${snapshot.primary.source.toUpperCase()}`,
    14,
    20,
  );

  if (showSmt && snapshot.correlated) {
    const paneW = (canvas.width - 36) / 2;
    const paneH = canvas.height - 76;
    drawCandlePane(ctx, 12, 42, paneW, paneH, snapshot.primary, 'PRIMARY');
    drawCandlePane(ctx, 24 + paneW, 42, paneW, paneH, snapshot.correlated, 'SMT PAIR');

    ctx.fillStyle = '#fbbf24';
    ctx.font = '11px "JetBrains Mono", monospace';
    ctx.fillText(`SMT: ${snapshot.smtComparisonSummary}`, 14, canvas.height - 12);
  } else {
    drawCandlePane(ctx, 12, 42, canvas.width - 24, canvas.height - 54, snapshot.primary, 'PRIMARY');
  }

  const dataUrl = canvas.toDataURL('image/jpeg', 0.9);
  const commaIdx = dataUrl.indexOf(',');
  return {
    mimeType: 'image/jpeg',
    dataBase64: commaIdx >= 0 ? dataUrl.slice(commaIdx + 1) : dataUrl,
    previewUrl: dataUrl,
  };
}
