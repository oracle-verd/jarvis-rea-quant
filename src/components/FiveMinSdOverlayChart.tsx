import { MouseEvent, TouchEvent, useMemo, useState } from 'react';
import { AlertTriangle, CheckCircle2, Clock, Layers, RefreshCw, TrendingDown, TrendingUp } from 'lucide-react';
import {
  buildTradingViewEmbedUrl,
  buildWeltradeEmbedUrl,
  type Candle,
  extractWeltradeCode,
  type IctSetupAnalysis,
  isWeltradeSymbol,
  type TimeframeIctDossier,
} from '../lib/ictDexter';
import {
  type Coupled15m5m1mAnalysis,
  type FourHourPo3Analysis,
} from '../lib/ictPo3MtfEngine';
import { computeSdOverlayGeometry, formatTimestampTick } from '../lib/sdOverlayGeometry';
import { type ThemeMode } from './types';

type OverlayTf = '15M' | '5M' | '1M' | '4H';

interface FiveMinSdOverlayChartProps {
  symbol: string;
  shortSymbol: string;
  timeframe: string;
  candles: Candle[];
  candlesByTf?: Partial<Record<OverlayTf, Candle[]>>;
  dossiersByTf?: Partial<Record<OverlayTf, TimeframeIctDossier | null>>;
  analysis: IctSetupAnalysis | null;
  dossier: TimeframeIctDossier | null;
  fourHourPo3?: FourHourPo3Analysis | null;
  coupledMtf?: Coupled15m5m1mAnalysis | null;
  source: string;
  precision: number;
  loading?: boolean;
  themeMode?: ThemeMode;
  liveQuote?: {
    ok?: boolean;
    mid?: number;
    bid?: number;
    ask?: number;
    change24hPct?: number | null;
    source?: string;
  } | null;
  feedError?: string | null;
  onSyncReal5m?: () => void;
}

export function FiveMinSdOverlayChart({
  symbol,
  shortSymbol,
  timeframe,
  candles,
  candlesByTf,
  dossiersByTf,
  analysis,
  dossier,
  fourHourPo3 = null,
  coupledMtf = null,
  source,
  precision,
  loading = false,
  themeMode = 'dark',
  liveQuote = null,
  feedError = null,
  onSyncReal5m,
}: FiveMinSdOverlayChartProps) {
  const [viewMode, setViewMode] = useState<'candles' | 'terminal'>('candles');
  const [selectedTf, setSelectedTf] = useState<OverlayTf>('5M');
  const [hoverIdx, setHoverIdx] = useState<number | null>(null);
  const [hoverY, setHoverY] = useState<number | null>(null);

  const displayedCandles = useMemo(() => {
    const tfCandles = candlesByTf?.[selectedTf];
    if (tfCandles && tfCandles.length >= 3) return tfCandles;
    if (selectedTf === '5M') return candles;
    return candles;
  }, [candles, candlesByTf, selectedTf]);

  const displayedDossier = useMemo(() => {
    if (selectedTf === '5M') return dossiersByTf?.['5M'] ?? dossier;
    return dossiersByTf?.[selectedTf] ?? null;
  }, [dossier, dossiersByTf, selectedTf]);

  const displayedAnalysis = useMemo<IctSetupAnalysis | null>(() => {
    if (selectedTf === '4H' && fourHourPo3?.ok) {
      const sd4 = fourHourPo3.dexterSd4h;
      return {
        ok: true,
        symbol: shortSymbol,
        timeframe: '4H',
        sessionKillzone: analysis?.sessionKillzone ?? '4H PO3 Cycle',
        htfBias: fourHourPo3.bias === 'BULLISH' ? 'BULLISH' : fourHourPo3.bias === 'BEARISH' ? 'BEARISH' : 'NO_TRADE_WAIT',
        ltfBias: fourHourPo3.bias === 'BULLISH' ? 'BULLISH' : fourHourPo3.bias === 'BEARISH' ? 'BEARISH' : 'NO_TRADE_WAIT',
        verdict: fourHourPo3.bias === 'BULLISH' ? 'BULLISH' : fourHourPo3.bias === 'BEARISH' ? 'BEARISH' : 'NO_TRADE_WAIT',
        ictStages: {
          liquiditySweep: fourHourPo3.c2SweptC1Side !== 'NONE',
          displacement: fourHourPo3.activeCandleRole === 'C3_EXPANSION' || fourHourPo3.activeCandleRole === 'C4_EXTENSION',
          mss: fourHourPo3.c2ClosedInsideC1,
          fvgOte: Boolean(sd4),
        },
        sweep: null,
        mss: { confirmed: fourHourPo3.c2ClosedInsideC1, brokenLevel: null, breakIndex: null, timestamp: null },
        activeFvg: null,
        dexterlabSd: sd4,
        executionPlan: sd4
          ? {
              entry: fourHourPo3.current4hOpen,
              stopLoss: fourHourPo3.invalidationLevel ?? (fourHourPo3.bias === 'BULLISH' ? sd4.anchorLow : sd4.anchorHigh),
              tp1Neg1_0Sd: sd4.sdNeg1_0,
              tp2Neg2_0Sd: sd4.sdNeg2_0,
              tp2ExtNeg2_5Sd: sd4.sdNeg2_5,
              runnerNeg4_0Sd: sd4.sdNeg4_0,
              rrTp1: 1,
              rrTp2: 2,
              rrRunner: 4,
            }
          : null,
        confluenceScore: analysis?.confluenceScore ?? 7,
        invalidation: fourHourPo3.actionDirective,
      };
    }
    if (selectedTf === '1M' && coupledMtf?.executionPlan?.entrySourceTf === '1M') {
      const ep = coupledMtf.executionPlan;
      return {
        ok: true,
        symbol: shortSymbol,
        timeframe: '1M',
        sessionKillzone: coupledMtf.sessionKillzone,
        htfBias: coupledMtf.bias,
        ltfBias: coupledMtf.bias,
        verdict: coupledMtf.bias,
        ictStages: {
          liquiditySweep: coupledMtf.ict2022Checklist.liquiditySweepOrPoiTap,
          displacement: coupledMtf.ict2022Checklist.displacementLeavingFvg,
          mss: coupledMtf.ict2022Checklist.oneMinMssAndBodyCisd,
          fvgOte: coupledMtf.ict2022Checklist.retracementIntoFvgOrOte,
        },
        sweep: null,
        mss: { confirmed: coupledMtf.tf1m.mssConfirmed, brokenLevel: coupledMtf.tf1m.mssLevel, breakIndex: null, timestamp: null },
        activeFvg: coupledMtf.tf1m.activeFvg ?? null,
        dexterlabSd: coupledMtf.dexterSd5m,
        executionPlan: {
          entry: ep.entry,
          stopLoss: ep.stopLoss,
          tp1Neg1_0Sd: ep.tp1Neg1_0Sd,
          tp2Neg2_0Sd: ep.tp2Neg2_0Sd,
          tp2ExtNeg2_5Sd: ep.tp2ExtNeg2_5Sd,
          runnerNeg4_0Sd: ep.runnerNeg4_0Sd,
          rrTp1: ep.rrTp1,
          rrTp2: ep.rrTp2,
          rrRunner: ep.rrRunner,
        },
        confluenceScore: coupledMtf.confluenceScore,
        invalidation: coupledMtf.invalidation,
      };
    }
    return analysis;
  }, [analysis, coupledMtf, fourHourPo3, selectedTf, shortSymbol]);

  const geom = useMemo(
    () =>
      computeSdOverlayGeometry({
        candles: displayedCandles,
        analysis: displayedAnalysis,
        dossier: displayedDossier,
        fourHourOpen: fourHourPo3?.ok ? fourHourPo3.current4hOpen : null,
        precision,
      }),
    [displayedCandles, displayedAnalysis, displayedDossier, fourHourPo3, precision],
  );

  const activeCandle = useMemo(() => {
    if (displayedCandles.length === 0) return null;
    if (hoverIdx !== null && displayedCandles[hoverIdx]) return displayedCandles[hoverIdx];
    return displayedCandles[displayedCandles.length - 1];
  }, [displayedCandles, hoverIdx]);

  const activeCandleRect = useMemo(() => {
    if (geom.candleRects.length === 0) return null;
    if (hoverIdx !== null && geom.candleRects[hoverIdx]) return geom.candleRects[hoverIdx];
    return null;
  }, [geom.candleRects, hoverIdx]);

  const tvIntervalCode =
    selectedTf === '4H' ? '240' : selectedTf === '15M' ? '15' : selectedTf === '1M' ? '1' : '5';

  const terminal5mUrl = useMemo(() => {
    if (isWeltradeSymbol(symbol)) {
      return buildWeltradeEmbedUrl({
        symbol,
        interval: tvIntervalCode,
        theme: themeMode,
        lang: 'en',
      });
    }
    return buildTradingViewEmbedUrl({
      symbol,
      interval: tvIntervalCode,
      theme: themeMode,
      timezone: 'America/New_York',
      hideSideToolbar: true,
    });
  }, [symbol, themeMode, tvIntervalCode]);

  function updatePointerFromClientCoords(
    clientX: number,
    clientY: number,
    svgElement: SVGSVGElement,
  ) {
    if (geom.candleRects.length === 0) return;
    const svgRect = svgElement.getBoundingClientRect();
    if (!svgRect.width || !svgRect.height) return;
    const svgX = ((clientX - svgRect.left) / svgRect.width) * geom.width;
    const svgY = ((clientY - svgRect.top) / svgRect.height) * geom.height;

    if (svgX < geom.padLeft || svgX > geom.plotRight) {
      setHoverIdx(null);
      setHoverY(null);
      return;
    }

    let nearestIdx = 0;
    let bestDist = Infinity;
    for (const r of geom.candleRects) {
      const dist = Math.abs(r.cx - svgX);
      if (dist < bestDist) {
        bestDist = dist;
        nearestIdx = r.idx;
      }
    }
    setHoverIdx(nearestIdx);
    setHoverY(Math.max(geom.padTop, Math.min(geom.plotBottom, svgY)));
  }

  function handleSvgMouseMove(e: MouseEvent<SVGSVGElement>) {
    updatePointerFromClientCoords(e.clientX, e.clientY, e.currentTarget);
  }

  function handleSvgTouch(e: TouchEvent<SVGSVGElement>) {
    const touch = e.touches[0];
    if (!touch) return;
    updatePointerFromClientCoords(touch.clientX, touch.clientY, e.currentTarget);
  }

  function handleSvgMouseLeave() {
    setHoverIdx(null);
    setHoverY(null);
  }

  const activeDeltaPct =
    activeCandle && activeCandle.open !== 0
      ? (((activeCandle.close - activeCandle.open) / activeCandle.open) * 100).toFixed(2)
      : '0.00';
  const activeBodyRatioPct = activeCandle
    ? (() => {
        const body = Math.abs(activeCandle.close - activeCandle.open);
        const effHigh = Math.max(activeCandle.high, activeCandle.open, activeCandle.close);
        const effLow = Math.min(activeCandle.low, activeCandle.open, activeCandle.close);
        const range = effHigh - effLow;
        return range > 0 ? Math.min(100, Math.round((body / range) * 100)) : 0;
      })()
    : 0;

  const hoverPrice = hoverY !== null ? geom.priceOfY(hoverY) : null;
  const sourceLabel =
    displayedCandles.length === 0
      ? liveQuote?.ok
        ? 'LIVE WS QUOTE'
        : loading
          ? 'SYNCING...'
          : `AWAITING ${selectedTf} BARS`
      : source === 'sample'
        ? 'QUANT SAMPLE'
        : `LIVE ${selectedTf} · ${source.toUpperCase()}`;

  const usingFallback5m =
    selectedTf !== '5M' && (!candlesByTf?.[selectedTf] || (candlesByTf[selectedTf]?.length ?? 0) < 3) && candles.length > 0;

  return (
    <section
      data-testid="five-min-sd-overlay"
      className="xl:col-span-7 ac-surface rounded-2xl p-4 space-y-3"
    >
      {/* Header Controls */}
      <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
        <div className="flex flex-wrap items-center gap-2">
          <h3 className="font-display font-semibold text-[#161B18] dark:text-[#E8ECE9]">
            {shortSymbol} ({selectedTf}) Price Delivery &amp; SD Projection Overlay
          </h3>
          <span
            data-testid="five-min-source-badge"
            className={`px-2 py-0.5 rounded-lg border text-[10px] font-mono ${
              source === 'sample'
                ? 'bg-amber-500/10 border-amber-500/35 text-amber-700 dark:text-amber-300'
                : 'bg-emerald-500/10 border-emerald-500/35 text-[#2A8556] dark:text-[#5DBE8A]'
            }`}
          >
            {usingFallback5m ? `5M FALLBACK (${displayedCandles.length} bars)` : `${sourceLabel} (${displayedCandles.length} bars)`}
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {/* Coupled Timeframe Switcher (15M HTF -> 5M Structure -> 1M Sniper -> 4H PO3) */}
          <div
            data-testid="overlay-tf-switcher"
            className="ac-segmented inline-flex p-0.5 rounded-xl text-[11px] font-mono"
            role="group"
            aria-label="Overlay timeframe switcher"
          >
            {(['15M', '5M', '1M', '4H'] as const).map((tfOpt) => {
              const hasRealBars = tfOpt === '5M' ? candles.length >= 3 : (candlesByTf?.[tfOpt]?.length ?? 0) >= 3;
              return (
                <button
                  key={tfOpt}
                  type="button"
                  data-testid={`overlay-tf-btn-${tfOpt}`}
                  onClick={() => {
                    setSelectedTf(tfOpt);
                    setHoverIdx(null);
                    setHoverY(null);
                  }}
                  className={`px-2 py-1 rounded-lg cursor-pointer transition-colors ${
                    selectedTf === tfOpt
                      ? 'ac-segmented-item-active font-semibold'
                      : hasRealBars
                        ? 'text-[#353C38] dark:text-[#CBD3CE]'
                        : 'text-[#646D67]/60 dark:text-[#8E9892]/60'
                  }`}
                >
                  {tfOpt}
                </button>
              );
            })}
          </div>

          <div className="ac-segmented inline-flex p-0.5 rounded-xl text-[11px] font-mono">
            <button
              type="button"
              onClick={() => setViewMode('candles')}
              className={`px-2.5 py-1 rounded-lg cursor-pointer transition-colors ${
                viewMode === 'candles'
                  ? 'ac-segmented-item-active font-semibold'
                  : 'text-[#646D67] dark:text-[#8E9892]'
              }`}
            >
              ICT + SD Candles
            </button>
            <button
              type="button"
              onClick={() => setViewMode('terminal')}
              className={`px-2.5 py-1 rounded-lg cursor-pointer transition-colors ${
                viewMode === 'terminal'
                  ? 'ac-segmented-item-active font-semibold'
                  : 'text-[#646D67] dark:text-[#8E9892]'
              }`}
            >
              Live Terminal {selectedTf}
            </button>
          </div>

          {onSyncReal5m && (
            <button
              type="button"
              data-testid="sync-5m-real-btn"
              disabled={loading}
              onClick={onSyncReal5m}
              className="ac-glass-btn inline-flex items-center gap-1 px-2.5 py-1 rounded-xl text-[11px] font-mono cursor-pointer disabled:opacity-50"
            >
              <RefreshCw className={`w-3 h-3 ${loading ? 'animate-spin' : ''}`} aria-hidden="true" />
              {loading ? 'Syncing...' : 'Sync MTF'}
            </button>
          )}

          {displayedAnalysis && (
            <span className="inline-flex items-center gap-1.5 font-mono text-[#2A8556] dark:text-[#5DBE8A]">
              {displayedAnalysis.verdict === 'BULLISH' ? (
                <TrendingUp className="w-3.5 h-3.5 text-emerald-500" aria-hidden="true" />
              ) : (
                <TrendingDown className="w-3.5 h-3.5 text-rose-500" aria-hidden="true" />
              )}
              {displayedAnalysis.verdict} · {displayedAnalysis.confluenceScore}/10
            </span>
          )}
        </div>
      </div>

      {viewMode === 'terminal' ? (
        <div className="rounded-xl overflow-hidden border border-black/15 dark:border-white/10 bg-[#070b12]">
          <iframe
            key={
              isWeltradeSymbol(symbol)
                ? `wt-${selectedTf}-${extractWeltradeCode(symbol)}-${themeMode}`
                : `tv-${selectedTf}-${symbol}-${themeMode}`
            }
            title={`${shortSymbol} Live ${selectedTf} Terminal`}
            src={terminal5mUrl}
            className="w-full h-[290px] sm:h-[360px] border-0"
            allowFullScreen
          />
        </div>
      ) : displayedCandles.length === 0 ? (
        <div
          data-testid="five-min-empty-state"
          className="rounded-xl bg-[#070b12] border border-black/15 dark:border-white/10 p-6 min-h-[260px] flex flex-col items-center justify-center text-center space-y-3"
        >
          <div className="text-xs font-mono text-sky-300 uppercase tracking-wider">
            {shortSymbol} ({selectedTf || timeframe}) {loading ? 'Syncing Real Multi-TF Data...' : 'Awaiting Real OHLC Bars'}
          </div>
          {liveQuote?.ok && typeof liveQuote.mid === 'number' && (
            <div className="px-3 py-1.5 rounded-lg bg-emerald-500/10 border border-emerald-500/35 text-xs font-mono text-emerald-300 tabular-nums">
              Verified Live Spot: {liveQuote.mid.toFixed(precision)}
              {typeof liveQuote.bid === 'number' && typeof liveQuote.ask === 'number'
                ? ` · Bid ${liveQuote.bid.toFixed(precision)} / Ask ${liveQuote.ask.toFixed(precision)}`
                : ''}
            </div>
          )}
          <p className="text-[11px] font-mono text-slate-400 max-w-lg leading-relaxed">
            {feedError
              ? feedError
              : `Stale prices from previous assets are cleared automatically on switch. Click "Sync 5M" or switch to Live Terminal 5M to view ${shortSymbol} candles.`}
          </p>
          <div className="flex flex-wrap items-center justify-center gap-2">
            {onSyncReal5m && (
              <button
                type="button"
                disabled={loading}
                onClick={onSyncReal5m}
                className="ac-glass-btn px-3 py-1.5 rounded-xl text-xs font-mono cursor-pointer disabled:opacity-50"
              >
                {loading ? 'Syncing...' : 'Retry Sync 5M'}
              </button>
            )}
            <button
              type="button"
              onClick={() => setViewMode('terminal')}
              className="ac-primary-btn px-3 py-1.5 rounded-xl text-xs font-mono cursor-pointer"
            >
              Open Live Terminal 5M
            </button>
          </div>
        </div>
      ) : (
        <div className="rounded-xl bg-[#070b12] border border-black/15 dark:border-white/10 p-2.5 space-y-2">
          {/* Interactive OHLCV Bar HUD */}
          {activeCandle && (
            <div className="flex flex-wrap items-center justify-between gap-2 px-2 py-1 rounded-lg bg-[#0d1421] border border-white/10 text-[11px] font-mono tabular-nums">
              <div className="flex flex-wrap items-center gap-2.5 text-slate-300">
                <span className="text-sky-400 font-semibold">
                  {formatTimestampTick(activeCandle.timestamp) || activeCandle.timestamp}
                </span>
                <span>
                  O:<span className="text-slate-100 ml-0.5">{activeCandle.open.toFixed(precision)}</span>
                </span>
                <span>
                  H:<span className="text-emerald-400 ml-0.5">{activeCandle.high.toFixed(precision)}</span>
                </span>
                <span>
                  L:<span className="text-rose-400 ml-0.5">{activeCandle.low.toFixed(precision)}</span>
                </span>
                <span>
                  C:
                  <span
                    className={`ml-0.5 font-semibold ${
                      activeCandle.close >= activeCandle.open ? 'text-emerald-400' : 'text-rose-400'
                    }`}
                  >
                    {activeCandle.close.toFixed(precision)}
                  </span>
                </span>
                <span
                  className={
                    Number(activeDeltaPct) >= 0 ? 'text-emerald-400' : 'text-rose-400'
                  }
                >
                  ({Number(activeDeltaPct) >= 0 ? '+' : ''}
                  {activeDeltaPct}% · Body {activeBodyRatioPct}%)
                </span>
              </div>

              {displayedDossier && (
                <div className="text-slate-400">
                  PO3: <span className="text-cyan-300">{displayedDossier.po3Phase}</span> · Zone:{' '}
                  <span className="text-amber-300">
                    {displayedDossier.metrics.zoneLabel} ({displayedDossier.metrics.positionInRangePct}%)
                  </span>
                </div>
              )}
            </div>
          )}

          {/* Real 5M Candlestick + ICT/DexterLab SVG Canvas */}
          <div className="overflow-x-auto scrollbar-thin">
            <svg
              data-testid="ict-sd-chart"
              viewBox={`0 0 ${geom.width} ${geom.height}`}
              onMouseMove={handleSvgMouseMove}
              onMouseLeave={handleSvgMouseLeave}
              onTouchStart={handleSvgTouch}
              onTouchMove={handleSvgTouch}
              onTouchEnd={handleSvgMouseLeave}
              onTouchCancel={handleSvgMouseLeave}
              className="w-full h-[270px] sm:h-[330px] min-w-[540px] sm:min-w-0 select-none cursor-crosshair"
              role="img"
              aria-label={`${shortSymbol} 5M Candlestick and DexterLab Standard Deviation chart`}
            >
              {/* Plot background & border */}
              <rect
                x={geom.padLeft}
                y={geom.padTop}
                width={geom.plotRight - geom.padLeft}
                height={geom.plotBottom - geom.padTop}
                fill="#070b12"
                stroke="rgba(148, 163, 184, 0.16)"
                strokeWidth={1}
              />

              {/* Horizontal gridlines + Right-axis price ladder */}
              {geom.yTicks.map((tick, idx) => (
                <g key={`yt-${idx}`}>
                  <line
                    x1={geom.padLeft}
                    x2={geom.plotRight}
                    y1={tick.y}
                    y2={tick.y}
                    stroke="rgba(148, 163, 184, 0.12)"
                    strokeWidth={0.8}
                  />
                  <text
                    x={geom.plotRight + 8}
                    y={tick.y + 3}
                    fill="#64748b"
                    fontSize="9.5"
                    fontFamily="JetBrains Mono, monospace"
                  >
                    {tick.label}
                  </text>
                </g>
              ))}

              {/* Anchor Range 50% Equilibrium */}
              {geom.anchorBand && (
                <g>
                  <line
                    x1={geom.padLeft}
                    x2={geom.plotRight}
                    y1={geom.anchorBand.yEq}
                    y2={geom.anchorBand.yEq}
                    stroke="rgba(148, 163, 184, 0.38)"
                    strokeDasharray="6 4"
                    strokeWidth={1}
                  />
                  <text
                    x={geom.padLeft + 6}
                    y={geom.anchorBand.yEq - 4}
                    fill="#94a3b8"
                    fontSize="9"
                    fontFamily="JetBrains Mono, monospace"
                  >
                    EQ 50% {geom.anchorBand.eq.toFixed(precision)}
                  </text>
                </g>
              )}

              {/* OTE 0.62–0.79 Zone */}
              {geom.oteBand && (
                <g>
                  <rect
                    x={geom.padLeft}
                    y={geom.oteBand.yTop}
                    width={geom.plotRight - geom.padLeft}
                    height={Math.max(4, geom.oteBand.yBot - geom.oteBand.yTop)}
                    fill="rgba(16, 185, 129, 0.08)"
                    stroke="rgba(16, 185, 129, 0.25)"
                    strokeDasharray="2 3"
                  />
                  <line
                    x1={geom.padLeft}
                    x2={geom.plotRight}
                    y1={geom.oteBand.y705}
                    y2={geom.oteBand.y705}
                    stroke="rgba(52, 211, 153, 0.48)"
                    strokeDasharray="2 4"
                    strokeWidth={0.9}
                  />
                  <text
                    x={geom.padLeft + 215}
                    y={geom.oteBand.y705 - 3}
                    fill="#34d399"
                    fontSize="9"
                    fontFamily="JetBrains Mono, monospace"
                  >
                    OTE 0.705 ({geom.oteBand.ote705.toFixed(precision)})
                  </text>
                </g>
              )}

              {/* Active Order Block + Mean Threshold 50% */}
              {geom.obZone && (
                <g>
                  <rect
                    x={geom.padLeft}
                    y={geom.obZone.yTop}
                    width={geom.plotRight - geom.padLeft}
                    height={Math.max(4, geom.obZone.yBot - geom.obZone.yTop)}
                    fill={
                      geom.obZone.direction === 'BULLISH'
                        ? 'rgba(56, 189, 248, 0.09)'
                        : 'rgba(244, 63, 94, 0.09)'
                    }
                    stroke={
                      geom.obZone.direction === 'BULLISH'
                        ? 'rgba(56, 189, 248, 0.42)'
                        : 'rgba(244, 63, 94, 0.42)'
                    }
                    strokeWidth={0.9}
                  />
                  <line
                    x1={geom.padLeft}
                    x2={geom.plotRight}
                    y1={geom.obZone.mtY}
                    y2={geom.obZone.mtY}
                    stroke="rgba(226, 232, 240, 0.38)"
                    strokeDasharray="2 2"
                    strokeWidth={0.8}
                  />
                  <text
                    x={geom.plotRight - 142}
                    y={geom.obZone.yTop + 10}
                    fill="#cbd5e1"
                    fontSize="8.8"
                    fontFamily="JetBrains Mono, monospace"
                  >
                    {geom.obZone.direction} OB · MT {geom.obZone.mt.toFixed(precision)}
                  </text>
                </g>
              )}

              {/* Active FVG + 50% Consequent Encroachment */}
              {geom.fvgZone && (
                <g>
                  <rect
                    x={geom.padLeft}
                    y={geom.fvgZone.yTop}
                    width={geom.plotRight - geom.padLeft}
                    height={Math.max(5, geom.fvgZone.yBot - geom.fvgZone.yTop)}
                    fill="rgba(0, 229, 255, 0.13)"
                    stroke="rgba(0, 229, 255, 0.45)"
                    strokeDasharray="3 3"
                  />
                  <line
                    x1={geom.padLeft}
                    x2={geom.plotRight}
                    y1={geom.fvgZone.ceY}
                    y2={geom.fvgZone.ceY}
                    stroke="#22d3ee"
                    strokeDasharray="4 3"
                    strokeWidth={1}
                  />
                  <text
                    x={geom.padLeft + 6}
                    y={geom.fvgZone.yTop + 10}
                    fill="#67e8f9"
                    fontSize="9"
                    fontFamily="JetBrains Mono, monospace"
                  >
                    {geom.fvgZone.direction} FVG · C.E. {geom.fvgZone.ce.toFixed(precision)}
                  </text>
                </g>
              )}

              {/* Visible ICT & DexterLab SD Lines */}
              {geom.visibleLines.map((line) => (
                <g key={line.id}>
                  <line
                    x1={geom.padLeft}
                    x2={geom.plotRight}
                    y1={line.y}
                    y2={line.y}
                    stroke={line.color}
                    strokeDasharray={line.dash === '0' ? undefined : line.dash}
                    strokeWidth={line.strokeWidth}
                    opacity={0.92}
                  />
                  <line
                    x1={geom.plotRight}
                    x2={geom.plotRight + 5}
                    y1={line.y}
                    y2={line.labelY}
                    stroke={line.color}
                    strokeWidth={0.8}
                    opacity={0.65}
                  />
                  <text
                    x={geom.plotRight + 8}
                    y={line.labelY + 3}
                    fill={line.color}
                    fontSize="9.5"
                    fontWeight="600"
                    fontFamily="JetBrains Mono, monospace"
                  >
                    {line.shortTag} {line.price.toFixed(precision)}
                  </text>
                </g>
              ))}

              {/* Real Visible Candlesticks (Wick + Body + Hover Highlight) */}
              {geom.candleRects.map((rect) => {
                const bodyColor = rect.bullish ? '#10b981' : '#ef4444';
                const wickColor = rect.bullish ? '#34d399' : '#f87171';
                const isHovered = activeCandleRect?.idx === rect.idx;
                return (
                  <g key={`c-${rect.idx}-${rect.candle.timestamp}`}>
                    {isHovered && (
                      <rect
                        x={rect.cx - rect.bodyW * 0.72}
                        y={geom.padTop}
                        width={rect.bodyW * 1.44}
                        height={geom.plotBottom - geom.padTop}
                        fill="rgba(56, 189, 248, 0.08)"
                      />
                    )}
                    <line
                      x1={rect.cx}
                      x2={rect.cx}
                      y1={rect.wickY1}
                      y2={rect.wickY2}
                      stroke={wickColor}
                      strokeWidth={Math.max(1.2, rect.bodyW * 0.16)}
                    />
                    <rect
                      x={rect.cx - rect.bodyW / 2}
                      y={rect.bodyTop}
                      width={rect.bodyW}
                      height={rect.bodyH}
                      fill={bodyColor}
                      stroke={isHovered ? '#e2e8f0' : bodyColor}
                      strokeWidth={isHovered ? 1 : 0.4}
                      rx={1}
                    />
                  </g>
                );
              })}

              {/* Swing High / Low Liquidity Markers */}
              {geom.swingPins.map((pin) => (
                <circle
                  key={`sw-${pin.idx}-${pin.kind}`}
                  cx={pin.cx}
                  cy={pin.kind === 'BSL_HIGH' ? pin.y - 4 : pin.y + 4}
                  r={2.4}
                  fill={pin.kind === 'BSL_HIGH' ? '#f59e0b' : '#38bdf8'}
                  opacity={0.9}
                />
              ))}

              {/* Current Live Price Dotted Tracker + Right-Axis Badge */}
              {geom.currentPrice && (
                <g>
                  <line
                    x1={geom.padLeft}
                    x2={geom.plotRight}
                    y1={geom.currentPrice.y}
                    y2={geom.currentPrice.y}
                    stroke={geom.currentPrice.bullish ? '#10b981' : '#ef4444'}
                    strokeDasharray="1.5 2.5"
                    strokeWidth={1}
                  />
                  <rect
                    x={geom.plotRight + 4}
                    y={geom.currentPrice.y - 8}
                    width={78}
                    height={16}
                    rx={3}
                    fill={geom.currentPrice.bullish ? '#059669' : '#dc2626'}
                  />
                  <text
                    x={geom.plotRight + 8}
                    y={geom.currentPrice.y + 3}
                    fill="#ffffff"
                    fontSize="9.5"
                    fontWeight="700"
                    fontFamily="JetBrains Mono, monospace"
                  >
                    {geom.currentPrice.price.toFixed(precision)}
                  </text>
                </g>
              )}

              {/* Bottom X-Axis Timestamps */}
              {geom.xTicks.map((xt) => (
                <g key={`xt-${xt.idx}`}>
                  <line
                    x1={xt.cx}
                    x2={xt.cx}
                    y1={geom.plotBottom}
                    y2={geom.plotBottom + 4}
                    stroke="rgba(148, 163, 184, 0.35)"
                  />
                  <text
                    x={xt.cx}
                    y={geom.plotBottom + 16}
                    textAnchor="middle"
                    fill="#64748b"
                    fontSize="9.5"
                    fontFamily="JetBrains Mono, monospace"
                  >
                    {xt.label}
                  </text>
                </g>
              ))}

              {/* Interactive Hover Crosshair */}
              {activeCandleRect && hoverY !== null && hoverPrice !== null && (
                <g pointerEvents="none">
                  <line
                    x1={activeCandleRect.cx}
                    x2={activeCandleRect.cx}
                    y1={geom.padTop}
                    y2={geom.plotBottom}
                    stroke="rgba(226, 232, 240, 0.32)"
                    strokeDasharray="3 3"
                  />
                  <line
                    x1={geom.padLeft}
                    x2={geom.plotRight}
                    y1={hoverY}
                    y2={hoverY}
                    stroke="rgba(226, 232, 240, 0.32)"
                    strokeDasharray="3 3"
                  />
                  <rect
                    x={geom.plotRight + 4}
                    y={hoverY - 8}
                    width={78}
                    height={16}
                    rx={3}
                    fill="#1e293b"
                    stroke="#64748b"
                    strokeWidth={0.8}
                  />
                  <text
                    x={geom.plotRight + 8}
                    y={hoverY + 3}
                    fill="#f8fafc"
                    fontSize="9.5"
                    fontFamily="JetBrains Mono, monospace"
                  >
                    {hoverPrice.toFixed(precision)}
                  </text>
                </g>
              )}
            </svg>
          </div>

          {/* Out-of-Frame Pinned SD Targets (keeps candles tall without losing extreme targets) */}
          {geom.clippedLevels.length > 0 && (
            <div className="flex flex-wrap items-center gap-1.5 px-1 text-[10px] font-mono tabular-nums">
              <span className="text-slate-400 mr-1">Extended SD Targets:</span>
              {geom.clippedLevels.map((lvl) => (
                <span
                  key={lvl.id}
                  className="px-2 py-0.5 rounded-md border border-white/15 bg-white/[0.04]"
                  style={{ color: lvl.color }}
                >
                  {lvl.label}: {lvl.price.toFixed(precision)} {lvl.direction === 'ABOVE' ? '↑' : '↓'}
                </span>
              ))}
            </div>
          )}

          {/* Legend Strip */}
          <div className="flex flex-wrap items-center gap-x-4 gap-y-1 px-1 text-[10px] font-mono text-slate-400">
            <span className="inline-flex items-center gap-1">
              <span className="w-2.5 h-2 rounded-xs bg-cyan-400/35 border border-cyan-400/70 inline-block" />
              FVG + 50% C.E.
            </span>
            <span className="inline-flex items-center gap-1">
              <span className="w-2.5 h-2 rounded-xs bg-emerald-500/25 border border-emerald-400/60 inline-block" />
              OTE 0.62–0.79
            </span>
            <span className="inline-flex items-center gap-1">
              <span className="w-2.5 h-2 rounded-xs bg-sky-400/25 border border-sky-400/60 inline-block" />
              Active OB + MT
            </span>
            <span className="inline-flex items-center gap-1 text-amber-300">
              --- 4H Open / Swept
            </span>
            <span className="inline-flex items-center gap-1 text-emerald-400">
              --- DexterLab -1/-1.5/-2/-2.5/-4 SD
            </span>
          </div>
        </div>
      )}

      {/* DexterLab 4-Hour Candlestick PO3 Tracker (C1 -> C2 -> C3 -> C4) */}
      {fourHourPo3?.ok && (
        <div
          data-testid="four-hour-po3-card"
          className="rounded-xl bg-[#0d1421] border border-cyan-500/25 p-3 space-y-2 text-xs font-mono"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Clock className="w-3.5 h-3.5 text-cyan-400 shrink-0" aria-hidden="true" />
              <span className="font-semibold text-slate-100 uppercase tracking-wider text-[11px]">
                DexterLab 4H Candlestick PO3 ({fourHourPo3.profile.replace(/_/g, ' ')})
              </span>
            </div>
            <div className="flex flex-wrap items-center gap-1.5 text-[10px]">
              <span className="px-2 py-0.5 rounded border border-cyan-500/35 bg-cyan-500/10 text-cyan-300">
                {fourHourPo3.activeCandleRole.replace(/_/g, ' ')}
              </span>
              <span
                className={`px-2 py-0.5 rounded border ${
                  fourHourPo3.c2ClosedInsideC1
                    ? 'border-emerald-500/40 bg-emerald-500/15 text-emerald-300'
                    : 'border-amber-500/40 bg-amber-500/15 text-amber-300'
                }`}
              >
                {fourHourPo3.c2ClosedInsideC1 ? 'C2 Closed Inside C1' : 'Awaiting C2 Inside Close'}
              </span>
              <span className="px-2 py-0.5 rounded border border-white/15 bg-white/[0.04] text-amber-300 tabular-nums">
                4H Open {fourHourPo3.current4hOpen.toFixed(precision)}
              </span>
            </div>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-[11px] tabular-nums">
            <div className="rounded-lg bg-black/25 border border-white/10 p-2">
              <div className="text-[10px] text-slate-400">C1 Reference</div>
              <div className="text-slate-200 mt-0.5">
                {fourHourPo3.c1 ? `${fourHourPo3.c1.low} – ${fourHourPo3.c1.high}` : '—'}
              </div>
            </div>
            <div className="rounded-lg bg-black/25 border border-white/10 p-2">
              <div className="text-[10px] text-slate-400">C2 Sweep &amp; Wick</div>
              <div className="text-slate-200 mt-0.5">
                {fourHourPo3.c2SweptC1Side.replace(/_/g, ' ')} ({fourHourPo3.c2WickRatioPct}%)
              </div>
            </div>
            <div className="rounded-lg bg-black/25 border border-white/10 p-2">
              <div className="text-[10px] text-slate-400">4H SD Zone Now</div>
              <div className="text-cyan-300 mt-0.5 leading-snug break-words" title={fourHourPo3.currentSdZone}>
                {fourHourPo3.currentSdZone.replace(/_/g, ' ')}
              </div>
            </div>
            <div className="rounded-lg bg-black/25 border border-white/10 p-2">
              <div className="text-[10px] text-slate-400">4H SD Targets (-1.5 / -2.0 / -2.5)</div>
              <div className="text-emerald-300 mt-0.5 leading-snug break-words">
                {fourHourPo3.dexterSd4h
                  ? `${fourHourPo3.dexterSd4h.sdNeg1_5} / ${fourHourPo3.dexterSd4h.sdNeg2_0} / ${fourHourPo3.dexterSd4h.sdNeg2_5}`
                  : '—'}
              </div>
            </div>
          </div>

          <p className="text-[11px] text-slate-300 leading-relaxed">{fourHourPo3.actionDirective}</p>
        </div>
      )}

      {/* Coupled 15M (HTF) -> 5M (Structure) -> 1M (Sniper Execution) ICT 2022 Alignment Strip */}
      {coupledMtf?.ok && (
        <div
          data-testid="coupled-15m-5m-1m-strip"
          className="rounded-xl bg-[#0d1421] border border-white/15 p-3 space-y-2.5 text-xs font-mono"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Layers className="w-3.5 h-3.5 text-emerald-400 shrink-0" aria-hidden="true" />
              <span className="font-semibold text-slate-100 uppercase tracking-wider text-[11px]">
                Coupled 15M → 5M → 1M ICT 2022 Alignment
              </span>
            </div>
            <span
              data-testid="coupled-alignment-badge"
              className={`inline-flex items-center gap-1 px-2.5 py-0.5 rounded-lg border text-[10px] font-semibold ${
                coupledMtf.alignmentState === 'FULL_TRIPLE_ALIGNMENT'
                  ? 'border-emerald-500/45 bg-emerald-500/15 text-emerald-300'
                  : coupledMtf.alignmentState === 'HTF_LTF_PULLBACK_SYNC'
                    ? 'border-cyan-500/45 bg-cyan-500/15 text-cyan-200'
                    : coupledMtf.alignmentState === 'CONFIRMING_WAIT_1M_MSS'
                      ? 'border-sky-500/45 bg-sky-500/15 text-sky-200'
                      : 'border-rose-500/45 bg-rose-500/15 text-rose-300'
              }`}
            >
              {coupledMtf.alignmentState === 'FULL_TRIPLE_ALIGNMENT' ? (
                <CheckCircle2 className="w-3 h-3" aria-hidden="true" />
              ) : (
                <AlertTriangle className="w-3 h-3" aria-hidden="true" />
              )}
              {coupledMtf.alignmentState.replace(/_/g, ' ')} · {coupledMtf.confluenceScore}/10
            </span>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 text-[11px]">
            {([
              { gate: coupledMtf.tf15m, role: '15M HTF Anchor & DOL' },
              { gate: coupledMtf.tf5m, role: '5M Structure & SD' },
              { gate: coupledMtf.tf1m, role: '1M Sniper Execution' },
            ] as const).map(({ gate, role }) => (
              <div
                key={gate.timeframe}
                className="rounded-lg bg-black/25 border border-white/10 p-2 space-y-1"
              >
                <div className="flex items-center justify-between gap-1">
                  <span className="font-semibold text-slate-200">{role}</span>
                  <span
                    className={`px-1.5 py-0.5 rounded text-[10px] font-semibold ${
                      gate.bias === 'BULLISH'
                        ? 'bg-emerald-500/15 text-emerald-300'
                        : gate.bias === 'BEARISH'
                          ? 'bg-rose-500/15 text-rose-300'
                          : 'bg-slate-500/20 text-slate-300'
                    }`}
                  >
                    {gate.available ? gate.bias : 'NO BARS'}
                  </span>
                </div>
                <div className="text-[10px] text-slate-400">
                  Zone: <span className="text-amber-300">{gate.zone} ({gate.positionInRangePct}%)</span>
                </div>
                <div className="text-[10px] text-slate-400 leading-snug break-words" title={gate.sweepDetail}>
                  Sweep: <span className={gate.sweepConfirmed ? 'text-emerald-300' : 'text-slate-400'}>{gate.sweepDetail}</span>
                </div>
                <div className="flex flex-wrap gap-1.5 text-[10px]">
                  <span className={gate.displacementConfirmed ? 'text-emerald-300' : 'text-slate-500'}>
                    Disp:{gate.displacementConfirmed ? 'YES' : 'NO'}
                  </span>
                  <span className={gate.mssConfirmed ? 'text-emerald-300' : 'text-slate-500'}>
                    MSS:{gate.mssConfirmed ? 'YES' : 'NO'}
                  </span>
                  <span className={gate.cisdConfirmed ? 'text-cyan-300' : 'text-slate-500'}>
                    CISD:{gate.cisdConfirmed ? gate.cisdDirection : 'NO'}
                  </span>
                </div>
                <div className="text-[10px] text-cyan-300 leading-snug break-words" title={gate.poiLabel}>
                  POI: {gate.poiLabel}
                </div>
              </div>
            ))}
          </div>

          <p className="text-[11px] text-slate-200 leading-relaxed">{coupledMtf.honestSummary}</p>
          {(coupledMtf.conflictReasons.length > 0 || coupledMtf.unmetGates.length > 0) && (
            <div className="rounded-lg border border-amber-500/30 bg-amber-500/10 px-2.5 py-1.5 text-[10px] text-amber-200 space-y-0.5">
              {[...coupledMtf.conflictReasons, ...coupledMtf.unmetGates].slice(0, 3).map((note, idx) => (
                <div key={idx}>• {note}</div>
              ))}
            </div>
          )}
        </div>
      )}
    </section>
  );
}
