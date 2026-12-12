import {
  type Candle,
  detectSwings,
  type IctSetupAnalysis,
  type TimeframeIctDossier,
} from './ictDexter.ts';

export interface SdOverlayLine {
  id: string;
  label: string;
  shortTag: string;
  price: number;
  y: number;
  labelY: number;
  color: string;
  dash: string;
  strokeWidth: number;
}

export interface ClippedSdLevel {
  id: string;
  label: string;
  price: number;
  direction: 'ABOVE' | 'BELOW';
  color: string;
}

export interface SdOverlayCandleRect {
  idx: number;
  cx: number;
  wickY1: number;
  wickY2: number;
  bodyTop: number;
  bodyH: number;
  bodyW: number;
  bullish: boolean;
  candle: Candle;
}

export interface SdOverlayGeometry {
  width: number;
  height: number;
  padLeft: number;
  plotRight: number;
  padTop: number;
  plotBottom: number;
  lowBound: number;
  highBound: number;
  precision: number;
  yTicks: { price: number; y: number; label: string }[];
  xTicks: { idx: number; cx: number; label: string }[];
  candleRects: SdOverlayCandleRect[];
  swingPins: {
    idx: number;
    cx: number;
    y: number;
    kind: 'BSL_HIGH' | 'SSL_LOW';
    price: number;
  }[];
  fvgZone: {
    yTop: number;
    yBot: number;
    ceY: number;
    high: number;
    low: number;
    ce: number;
    direction: 'BULLISH' | 'BEARISH';
    mitigated: boolean;
  } | null;
  obZone: {
    yTop: number;
    yBot: number;
    mtY: number;
    high: number;
    low: number;
    mt: number;
    direction: 'BULLISH' | 'BEARISH';
  } | null;
  oteBand: {
    yTop: number;
    yBot: number;
    y705: number;
    low: number;
    high: number;
    ote705: number;
  } | null;
  anchorBand: {
    yHigh: number;
    yLow: number;
    yEq: number;
    high: number;
    low: number;
    eq: number;
  } | null;
  visibleLines: SdOverlayLine[];
  clippedLevels: ClippedSdLevel[];
  currentPrice: { price: number; y: number; bullish: boolean } | null;
  yOf: (price: number) => number;
  priceOfY: (y: number) => number;
}

export function formatTimestampTick(ts: string): string {
  const trimmed = ts.trim();
  if (!trimmed) return '';
  // ISO string or space-separated timestamp -> extract HH:MM
  const match = trimmed.match(/(\d{2}:\d{2})/);
  if (match) return match[1];
  return trimmed.slice(0, 8);
}

function clamp(v: number, lo: number, hi: number): number {
  return Math.max(lo, Math.min(hi, v));
}

export function computeSdOverlayGeometry(params: {
  candles: Candle[];
  analysis: IctSetupAnalysis | null;
  dossier?: TimeframeIctDossier | null;
  fourHourOpen?: number | null;
  precision?: number;
  width?: number;
  height?: number;
}): SdOverlayGeometry {
  const {
    candles,
    analysis,
    dossier = null,
    fourHourOpen = null,
    precision = 2,
    width = 860,
    height = 380,
  } = params;

  const padLeft = 18;
  const plotRight = width - 148;
  const padTop = 30;
  const plotBottom = height - 30;
  const plotH = Math.max(80, plotBottom - padTop);

  if (!candles || candles.length === 0) {
    const emptyY = () => padTop + plotH / 2;
    return {
      width,
      height,
      padLeft,
      plotRight,
      padTop,
      plotBottom,
      lowBound: 0,
      highBound: 1,
      precision,
      yTicks: [],
      xTicks: [],
      candleRects: [],
      swingPins: [],
      fvgZone: null,
      obZone: null,
      oteBand: null,
      anchorBand: null,
      visibleLines: [],
      clippedLevels: [],
      currentPrice: null,
      yOf: emptyY,
      priceOfY: () => 0,
    };
  }

  const candleMin = Math.min(...candles.map((c) => c.low));
  const candleMax = Math.max(...candles.map((c) => c.high));
  const candleSpan = Math.max(candleMax - candleMin, Math.abs(candleMax) * 0.0005, 1e-6);

  // Allow near-range ICT levels (FVG, sweep, MSS, entry, SL, -1.0 SD, and moderate -2.0 SD)
  // to expand the Y-axis, while keeping candles tall and readable by pinning distant SD projections.
  const maxExpansion = candleSpan * 1.45;
  const envelopeLow = candleMin - maxExpansion;
  const envelopeHigh = candleMax + maxExpansion;

  const isWithinEnvelope = (p: number | null | undefined): p is number =>
    typeof p === 'number' && Number.isFinite(p) && p >= envelopeLow && p <= envelopeHigh;

  const visiblePrices: number[] = [candleMin, candleMax];
  const considerPrice = (p: number | null | undefined) => {
    if (isWithinEnvelope(p)) visiblePrices.push(p);
  };

  if (analysis?.activeFvg) {
    considerPrice(analysis.activeFvg.high);
    considerPrice(analysis.activeFvg.low);
  }
  if (analysis?.sweep) {
    considerPrice(analysis.sweep.sweptLevel);
    considerPrice(analysis.sweep.extremePrice);
  }
  if (analysis?.mss?.confirmed && analysis.mss.brokenLevel !== null) {
    considerPrice(analysis.mss.brokenLevel);
  }
  if (analysis?.executionPlan) {
    considerPrice(analysis.executionPlan.entry);
    considerPrice(analysis.executionPlan.stopLoss);
    considerPrice(analysis.executionPlan.tp1Neg1_0Sd);
    considerPrice(analysis.executionPlan.tp2Neg2_0Sd);
  }
  if (analysis?.dexterlabSd) {
    considerPrice(analysis.dexterlabSd.ote705);
    considerPrice(analysis.dexterlabSd.sdNeg1_0);
    considerPrice(analysis.dexterlabSd.sdNeg1_5);
    considerPrice(analysis.dexterlabSd.sdNeg2_0);
  }
  considerPrice(fourHourOpen);

  const rawMin = Math.min(...visiblePrices);
  const rawMax = Math.max(...visiblePrices);
  const pad = Math.max((rawMax - rawMin) * 0.09, 10 ** -precision);
  const lowBound = rawMin - pad;
  const highBound = rawMax + pad;
  const totalSpan = Math.max(highBound - lowBound, 1e-9);

  const yOf = (price: number) =>
    Number((plotBottom - ((price - lowBound) / totalSpan) * plotH).toFixed(2));
  const priceOfY = (y: number) =>
    lowBound + ((plotBottom - clamp(y, padTop, plotBottom)) / plotH) * totalSpan;

  // Y grid ticks
  const tickCount = 5;
  const yTicks = Array.from({ length: tickCount + 1 }, (_, i) => {
    const frac = i / tickCount;
    const price = lowBound + frac * totalSpan;
    return {
      price,
      y: yOf(price),
      label: price.toFixed(precision),
    };
  });

  // Candlestick slots
  const plotW = Math.max(120, plotRight - padLeft - 14);
  const slotW = plotW / Math.max(candles.length, 1);
  const bodyW = clamp(slotW * 0.62, 3.5, 16);

  const candleRects: SdOverlayCandleRect[] = candles.map((c, idx) => {
    const cx = Number((padLeft + 7 + idx * slotW + slotW / 2).toFixed(2));
    const yHigh = yOf(c.high);
    const yLow = yOf(c.low);
    const yOpen = yOf(c.open);
    const yClose = yOf(c.close);
    const bullish = c.close >= c.open;
    const bodyTop = Math.min(yOpen, yClose);
    const bodyH = Math.max(2, Math.abs(yClose - yOpen));
    return {
      idx,
      cx,
      wickY1: yHigh,
      wickY2: yLow,
      bodyTop,
      bodyH,
      bodyW,
      bullish,
      candle: c,
    };
  });

  // X timestamp ticks (up to 6 evenly spaced)
  const xStep = Math.max(1, Math.floor(candles.length / 6));
  const xTicks: { idx: number; cx: number; label: string }[] = [];
  for (let i = 0; i < candles.length; i += xStep) {
    const rect = candleRects[i];
    if (rect) {
      xTicks.push({
        idx: i,
        cx: rect.cx,
        label: formatTimestampTick(candles[i].timestamp),
      });
    }
  }
  if (candles.length > 2) {
    const lastIdx = candles.length - 1;
    const prevTick = xTicks[xTicks.length - 1];
    if (!prevTick || lastIdx - prevTick.idx >= Math.max(2, Math.floor(xStep / 2))) {
      const lastRect = candleRects[lastIdx];
      xTicks.push({
        idx: lastIdx,
        cx: lastRect.cx,
        label: formatTimestampTick(candles[lastIdx].timestamp),
      });
    }
  }

  // Swing markers (BSL highs / SSL lows)
  const swings = detectSwings(candles, candles.length >= 20 ? 2 : 1);
  const swingPins = swings
    .filter((s) => candleRects[s.index] !== undefined)
    .slice(-10)
    .map((s) => ({
      idx: s.index,
      cx: candleRects[s.index].cx,
      y: yOf(s.price),
      kind: s.kind,
      price: s.price,
    }));

  // FVG box
  const dossierFvg =
    dossier?.bullishFvgs?.slice(-1)[0] ?? dossier?.bearishFvgs?.slice(-1)[0] ?? null;
  const fvgSource = analysis?.activeFvg ?? dossierFvg;
  const fvgZone =
    fvgSource && fvgSource.high <= highBound && fvgSource.low >= lowBound
      ? {
          yTop: Math.min(yOf(fvgSource.high), yOf(fvgSource.low)),
          yBot: Math.max(yOf(fvgSource.high), yOf(fvgSource.low)),
          ceY: yOf(fvgSource.consequentEncroachment),
          high: fvgSource.high,
          low: fvgSource.low,
          ce: fvgSource.consequentEncroachment,
          direction: fvgSource.direction,
          mitigated: fvgSource.mitigated,
        }
      : null;

  // Order block box (from live dossier)
  const activeOb = dossier?.orderBlocks?.filter((o) => !o.mitigated).slice(-1)[0] ?? null;
  const obZone =
    activeOb && activeOb.high <= highBound && activeOb.low >= lowBound
      ? {
          yTop: Math.min(yOf(activeOb.high), yOf(activeOb.low)),
          yBot: Math.max(yOf(activeOb.high), yOf(activeOb.low)),
          mtY: yOf(activeOb.meanThreshold50),
          high: activeOb.high,
          low: activeOb.low,
          mt: activeOb.meanThreshold50,
          direction: activeOb.direction,
        }
      : null;

  // Anchor & OTE zones
  const sd = analysis?.dexterlabSd ?? null;
  const anchorBand =
    sd && sd.anchorLow >= lowBound && sd.anchorHigh <= highBound
      ? {
          yHigh: yOf(sd.anchorHigh),
          yLow: yOf(sd.anchorLow),
          yEq: yOf(sd.equilibrium50),
          high: sd.anchorHigh,
          low: sd.anchorLow,
          eq: sd.equilibrium50,
        }
      : null;

  const oteLowPrice = sd ? Math.min(sd.ote62, sd.ote79) : 0;
  const oteHighPrice = sd ? Math.max(sd.ote62, sd.ote79) : 0;
  const oteBand =
    sd && oteLowPrice >= lowBound && oteHighPrice <= highBound
      ? {
          yTop: Math.min(yOf(oteHighPrice), yOf(oteLowPrice)),
          yBot: Math.max(yOf(oteHighPrice), yOf(oteLowPrice)),
          y705: yOf(sd.ote705),
          low: oteLowPrice,
          high: oteHighPrice,
          ote705: sd.ote705,
        }
      : null;

  // Classify horizontal target/structure lines into visible vs clipped
  const candidates: Array<{
    id: string;
    label: string;
    shortTag: string;
    price: number | null | undefined;
    color: string;
    dash: string;
    strokeWidth: number;
  }> = [
    {
      id: 'sweep',
      label: `SWEPT ${analysis?.sweep?.sweptPoolKind ?? 'LIQ'}`,
      shortTag: 'SWEPT',
      price: analysis?.sweep?.sweptLevel,
      color: '#f59e0b',
      dash: '4 4',
      strokeWidth: 1.25,
    },
    {
      id: 'mss',
      label: 'MSS BREAK',
      shortTag: 'MSS',
      price: analysis?.mss?.confirmed ? analysis.mss.brokenLevel : null,
      color: '#38bdf8',
      dash: '3 3',
      strokeWidth: 1.2,
    },
    {
      id: 'entry',
      label: 'ENTRY',
      shortTag: 'ENTRY',
      price: analysis?.executionPlan?.entry,
      color: '#22d3ee',
      dash: '0',
      strokeWidth: 1.4,
    },
    {
      id: 'sl',
      label: 'HARD SL',
      shortTag: 'SL',
      price: analysis?.executionPlan?.stopLoss,
      color: '#f43f5e',
      dash: '4 2',
      strokeWidth: 1.35,
    },
    {
      id: '4h_open',
      label: '4H OPEN',
      shortTag: '4H OPEN',
      price: fourHourOpen,
      color: '#fbbf24',
      dash: '6 3',
      strokeWidth: 1.25,
    },
    {
      id: 'sd1',
      label: '-1.0 SD',
      shortTag: '-1.0 SD',
      price: sd?.sdNeg1_0,
      color: '#38bdf8',
      dash: '3 3',
      strokeWidth: 1.2,
    },
    {
      id: 'sd15',
      label: '-1.5 SD',
      shortTag: '-1.5 SD',
      price: sd?.sdNeg1_5,
      color: '#06b6d4',
      dash: '4 3',
      strokeWidth: 1.15,
    },
    {
      id: 'sd2',
      label: '-2.0 SD',
      shortTag: '-2.0 SD',
      price: sd?.sdNeg2_0,
      color: '#10b981',
      dash: '5 3',
      strokeWidth: 1.35,
    },
    {
      id: 'sd25',
      label: '-2.5 SD',
      shortTag: '-2.5 SD',
      price: sd?.sdNeg2_5,
      color: '#34d399',
      dash: '2 4',
      strokeWidth: 1.1,
    },
    {
      id: 'sd4',
      label: '-4.0 SD',
      shortTag: '-4.0 SD',
      price: sd?.sdNeg4_0,
      color: '#a855f7',
      dash: '2 4',
      strokeWidth: 1.1,
    },
  ];

  const rawVisible: SdOverlayLine[] = [];
  const clippedLevels: ClippedSdLevel[] = [];

  for (const item of candidates) {
    if (typeof item.price !== 'number' || !Number.isFinite(item.price)) continue;
    if (item.price >= lowBound && item.price <= highBound) {
      const y = yOf(item.price);
      rawVisible.push({
        id: item.id,
        label: item.label,
        shortTag: item.shortTag,
        price: item.price,
        y,
        labelY: y,
        color: item.color,
        dash: item.dash,
        strokeWidth: item.strokeWidth,
      });
    } else {
      clippedLevels.push({
        id: item.id,
        label: item.label,
        price: item.price,
        direction: item.price > highBound ? 'ABOVE' : 'BELOW',
        color: item.color,
      });
    }
  }

  // De-overlap right-side label positions cleanly
  rawVisible.sort((a, b) => a.y - b.y);
  const minGap = 14;
  for (let i = 1; i < rawVisible.length; i++) {
    if (rawVisible[i].labelY - rawVisible[i - 1].labelY < minGap) {
      rawVisible[i].labelY = rawVisible[i - 1].labelY + minGap;
    }
  }
  for (const line of rawVisible) {
    line.labelY = clamp(line.labelY, padTop + 8, plotBottom - 6);
  }

  const lastCandle = candles[candles.length - 1];
  const currentPrice = lastCandle
    ? {
        price: lastCandle.close,
        y: yOf(lastCandle.close),
        bullish: lastCandle.close >= lastCandle.open,
      }
    : null;

  return {
    width,
    height,
    padLeft,
    plotRight,
    padTop,
    plotBottom,
    lowBound,
    highBound,
    precision,
    yTicks,
    xTicks,
    candleRects,
    swingPins,
    fvgZone,
    obZone,
    oteBand,
    anchorBand,
    visibleLines: rawVisible,
    clippedLevels,
    currentPrice,
    yOf,
    priceOfY,
  };
}
