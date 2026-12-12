import {
  analyzeFullTimeframeStructure,
  analyzeIct2022Setup,
  type Candle,
  getNyKillzoneStatus,
} from './ictDexter.ts';
import { computeIpdaLookbackMatrix } from './ipdaEngine.ts';

export type WeltradeCategory =
  | 'PAINX'
  | 'GAINX'
  | 'FX_VOL'
  | 'SFX_VOL'
  | 'FLIPX'
  | 'BREAK_SWITCH_TREND';

export type WeltradeActionStatus =
  | 'EXECUTE'
  | 'LIMIT_POI'
  | 'CONDITIONAL'
  | 'WATCH'
  | 'SYNCING';

export interface WeltradeInstrumentSpec {
  symbol: string;
  code: string;
  label: string;
  category: WeltradeCategory;
  correlatedSymbol: string;
  defaultPrecision: number;
  spikeProfile: string;
  ictEdgeRule: string;
}

export interface WeltradeFleetItem {
  symbol: string;
  code: string;
  label: string;
  category: WeltradeCategory;
  correlatedSymbol: string;
  status: WeltradeActionStatus;
  bias: 'BULLISH' | 'BEARISH' | 'NEUTRAL';
  spotPrice: number | null;
  bid: number | null;
  ask: number | null;
  change24hPct: number | null;
  precision: number;
  po3Phase: string;
  pdZone: 'PREMIUM' | 'DISCOUNT' | 'EQUILIBRIUM' | 'UNKNOWN';
  entryModel: string;
  confluenceScore: number;
  entryPrice: number | null;
  stopLoss: number | null;
  tp1: number | null;
  tp2: number | null;
  tp3: number | null;
  rrTp1: number | null;
  rrTp2: number | null;
  spikeProfile: string;
  spikeAlert: string;
  operatorGuide: string;
  ruleChecklist: string[];
  feedSource: 'LIVE_BARS' | 'DISK_CACHE' | 'WS_QUOTE' | 'PENDING_SYNC';
  lastAnalyzedUtc: string;
  barsCount: number;
}

export interface WeltradeFleetSnapshot {
  ok: boolean;
  updatedAtUtc: string;
  scanning: boolean;
  scanProgress: {
    completed: number;
    total: number;
    currentSymbol: string | null;
  };
  rateLimitedUntilUtc: string | null;
  summary: {
    totalInstruments: number;
    analyzedWithBars: number;
    executeCount: number;
    limitCount: number;
    conditionalCount: number;
    watchCount: number;
    avgConfluence: number;
  };
  items: WeltradeFleetItem[];
}

export const WELTRADE_SYNTX_CATALOG: WeltradeInstrumentSpec[] = [
  // PainX (Upward algorithmic drift + sudden downward drop spikes)
  {
    symbol: 'WELTRADE:PainX-400',
    code: 'PainX-400',
    label: 'PainX 400',
    category: 'PAINX',
    correlatedSymbol: 'WELTRADE:GainX-400',
    defaultPrecision: 2,
    spikeProfile: 'Frequent ~400-tick average downward crash spikes inside steady upward drift.',
    ictEdgeRule: 'Buy Discount OBs/FVGs immediately post-spike flush, or catch Bearish OB/BSL sweep drops before overextended Premium rallies.',
  },
  {
    symbol: 'WELTRADE:PainX-600',
    code: 'PainX-600',
    label: 'PainX 600',
    category: 'PAINX',
    correlatedSymbol: 'WELTRADE:GainX-600',
    defaultPrecision: 2,
    spikeProfile: 'Medium-frequency ~600-tick downward drop spikes with cleaner 5M drift legs.',
    ictEdgeRule: 'Wait for SSL sweep on drop spike -> 1M/5M Bullish CISD -> Discount FVG long, OR fade BSL sweep into Bearish OB.',
  },
  {
    symbol: 'WELTRADE:PainX-800',
    code: 'PainX-800',
    label: 'PainX 800',
    category: 'PAINX',
    correlatedSymbol: 'WELTRADE:GainX-800',
    defaultPrecision: 2,
    spikeProfile: 'Wider ~800-tick drift expansions followed by sharp liquidity-clearing drop spikes.',
    ictEdgeRule: 'Favor Discount OTE longs right after spike purge; place SL below spike extreme.',
  },
  {
    symbol: 'WELTRADE:PainX-999',
    code: 'PainX-999',
    label: 'PainX 999',
    category: 'PAINX',
    correlatedSymbol: 'WELTRADE:GainX-999',
    defaultPrecision: 2,
    spikeProfile: 'Extended ~999-tick drift windows; high reward if entering right after deep drop purge.',
    ictEdgeRule: 'Avoid chasing highs in upper 80% Premium; wait for downward spike into Discount POI.',
  },
  {
    symbol: 'WELTRADE:PainX-1200',
    code: 'PainX-1200',
    label: 'PainX 1200',
    category: 'PAINX',
    correlatedSymbol: 'WELTRADE:GainX-1200',
    defaultPrecision: 2,
    spikeProfile: 'Longest PainX cycle (~1200 ticks) with heavy single-candle drop displacement.',
    ictEdgeRule: 'Respect 15M/5M Discount FVG C.E. entries post-flush; target -1.0 and -2.0 SD of spike leg.',
  },
  {
    symbol: 'WELTRADE:MAX-PainX-1000',
    code: 'MAX-PainX-1000',
    label: 'MAX PainX 1000',
    category: 'PAINX',
    correlatedSymbol: 'WELTRADE:MAX-GainX-1000',
    defaultPrecision: 2,
    spikeProfile: 'Amplified PainX spike magnitude (~1000 ticks) with aggressive slippage risk across tight stops.',
    ictEdgeRule: 'Trade half-size (<=0.50% risk) with SL strictly outside the last crash spike wick.',
  },
  {
    symbol: 'WELTRADE:MAX-PainX-2000',
    code: 'MAX-PainX-2000',
    label: 'MAX PainX 2000',
    category: 'PAINX',
    correlatedSymbol: 'WELTRADE:MAX-GainX-2000',
    defaultPrecision: 2,
    spikeProfile: 'Extreme volatility MAX-PainX drop events (~2000 ticks); deep liquidity vacuums.',
    ictEdgeRule: 'Only enter after completed drop spike + Bullish CISD or clean 15M Bearish Breaker drop trigger.',
  },

  // GainX (Downward algorithmic drift + sudden upward surge spikes)
  {
    symbol: 'WELTRADE:GainX-400',
    code: 'GainX-400',
    label: 'GainX 400',
    category: 'GAINX',
    correlatedSymbol: 'WELTRADE:PainX-400',
    defaultPrecision: 2,
    spikeProfile: 'Frequent ~400-tick upward surge spikes against steady downward drift.',
    ictEdgeRule: 'Sell Premium Bearish FVGs/OBs immediately post-surge spike, or catch Bullish OB/SSL sweep surges.',
  },
  {
    symbol: 'WELTRADE:GainX-600',
    code: 'GainX-600',
    label: 'GainX 600',
    category: 'GAINX',
    correlatedSymbol: 'WELTRADE:PainX-600',
    defaultPrecision: 2,
    spikeProfile: 'Balanced ~600-tick surge cycles creating clean 5M Bearish drift channels.',
    ictEdgeRule: 'Wait for upward spike BSL purge -> Bearish CISD -> Premium FVG/OB short to -1.0 / -2.0 SD.',
  },
  {
    symbol: 'WELTRADE:GainX-800',
    code: 'GainX-800',
    label: 'GainX 800',
    category: 'GAINX',
    correlatedSymbol: 'WELTRADE:PainX-800',
    defaultPrecision: 2,
    spikeProfile: 'Longer downward drift legs punctuated by violent ~800-tick upward spikes.',
    ictEdgeRule: 'Never short oversold Discount lows late in drift; wait for upward surge into Premium POI.',
  },
  {
    symbol: 'WELTRADE:GainX-999',
    code: 'GainX-999',
    label: 'GainX 999',
    category: 'GAINX',
    correlatedSymbol: 'WELTRADE:PainX-999',
    defaultPrecision: 2,
    spikeProfile: 'Extended ~999-tick GainX cycle; high-R:R shorts right after upward spike exhaustion.',
    ictEdgeRule: 'Anchor DexterLab SD on post-surge MSS leg and scale shorts at -1.0 and -2.0 SD.',
  },
  {
    symbol: 'WELTRADE:GainX-1200',
    code: 'GainX-1200',
    label: 'GainX 1200',
    category: 'GAINX',
    correlatedSymbol: 'WELTRADE:PainX-1200',
    defaultPrecision: 2,
    spikeProfile: 'Slowest GainX surge cadence (~1200 ticks) with deep single-candle upside expansion.',
    ictEdgeRule: 'Enter post-surge Bearish OTE/FVG shorts with SL above the surge spike high.',
  },
  {
    symbol: 'WELTRADE:MAX-GainX-1000',
    code: 'MAX-GainX-1000',
    label: 'MAX GainX 1000',
    category: 'GAINX',
    correlatedSymbol: 'WELTRADE:MAX-PainX-1000',
    defaultPrecision: 2,
    spikeProfile: 'High-amplitude upward surge spikes (~1000 ticks); gap-like candles on 1M.',
    ictEdgeRule: 'Cap risk <=0.50% and anchor SL strictly above the MAX surge wick extreme.',
  },
  {
    symbol: 'WELTRADE:MAX-GainX-2000',
    code: 'MAX-GainX-2000',
    label: 'MAX GainX 2000',
    category: 'GAINX',
    correlatedSymbol: 'WELTRADE:MAX-PainX-2000',
    defaultPrecision: 2,
    spikeProfile: 'Extreme MAX-GainX upside surges (~2000 ticks); heavy stop-run risk.',
    ictEdgeRule: 'Wait for confirmed 15M/5M Bearish Breaker or CISD after surge spike before shorting.',
  },

  // FX-Vol (Continuous annualized volatility 24/7 — purest ICT 2022 + DexterLab SD instruments)
  {
    symbol: 'WELTRADE:FX-Vol-20',
    code: 'FX-Vol-20',
    label: 'FX Vol 20',
    category: 'FX_VOL',
    correlatedSymbol: 'WELTRADE:SFX-Vol-20',
    defaultPrecision: 2,
    spikeProfile: 'Continuous 20% annualized smooth volatility — zero programmed jump spikes.',
    ictEdgeRule: 'Purest low-noise ICT 2022 + Unicorn + FVG C.E. delivery; tight precision stops work cleanly.',
  },
  {
    symbol: 'WELTRADE:FX-Vol-40',
    code: 'FX-Vol-40',
    label: 'FX Vol 40',
    category: 'FX_VOL',
    correlatedSymbol: 'WELTRADE:SFX-Vol-40',
    defaultPrecision: 2,
    spikeProfile: 'Balanced 40% continuous volatility; crisp 15M/5M institutional swings without artificial spikes.',
    ictEdgeRule: 'Prime instrument for standard ICT 2022 Sweep -> MSS -> FVG C.E. -> -2.0 SD runs.',
  },
  {
    symbol: 'WELTRADE:FX-Vol-60',
    code: 'FX-Vol-60',
    label: 'FX Vol 60',
    category: 'FX_VOL',
    correlatedSymbol: 'WELTRADE:SFX-Vol-60',
    defaultPrecision: 2,
    spikeProfile: 'Energetic 60% continuous volatility with rapid FVG creation and clean ERL draws.',
    ictEdgeRule: 'Use 5M/15M CISD + OTE (0.62–0.79); move SL to BE quickly at -1.0 SD.',
  },
  {
    symbol: 'WELTRADE:FX-Vol-80',
    code: 'FX-Vol-80',
    label: 'FX Vol 80',
    category: 'FX_VOL',
    correlatedSymbol: 'WELTRADE:SFX-Vol-80',
    defaultPrecision: 2,
    spikeProfile: 'High-beta 80% continuous synthetic volatility; fast intraday expansions.',
    ictEdgeRule: 'Prefer limit orders at FVG C.E. / Order Block MT rather than chasing expanded candles.',
  },
  {
    symbol: 'WELTRADE:FX-Vol-99',
    code: 'FX-Vol-99',
    label: 'FX Vol 99',
    category: 'FX_VOL',
    correlatedSymbol: 'WELTRADE:SFX-Vol-99',
    defaultPrecision: 2,
    spikeProfile: 'Maximum 99% continuous synthetic volatility; wide sweeps and deep displacement legs.',
    ictEdgeRule: 'Use full sweep extreme + small volatility buffer for SL; scale partials at -1.0 SD.',
  },

  // SFX-Vol (Continuous volatility + programmed ~30-minute spike shocks)
  {
    symbol: 'WELTRADE:SFX-Vol-20',
    code: 'SFX-Vol-20',
    label: 'SFX Vol 20',
    category: 'SFX_VOL',
    correlatedSymbol: 'WELTRADE:FX-Vol-20',
    defaultPrecision: 2,
    spikeProfile: '20% baseline volatility PLUS structural spikes averaging every ~30 minutes.',
    ictEdgeRule: 'Expect ~30m liquidity raids around :00/:30 windows; enter AFTER spike sweeps EQH/EQL.',
  },
  {
    symbol: 'WELTRADE:SFX-Vol-40',
    code: 'SFX-Vol-40',
    label: 'SFX Vol 40',
    category: 'SFX_VOL',
    correlatedSymbol: 'WELTRADE:FX-Vol-40',
    defaultPrecision: 2,
    spikeProfile: '40% volatility with ~30-minute jump shocks capable of sweeping tight intraday highs/lows.',
    ictEdgeRule: 'Treat ~30m spikes as engineered Judas Swings; trade CISD/iFVG immediately post-spike.',
  },
  {
    symbol: 'WELTRADE:SFX-Vol-60',
    code: 'SFX-Vol-60',
    label: 'SFX Vol 60',
    category: 'SFX_VOL',
    correlatedSymbol: 'WELTRADE:FX-Vol-60',
    defaultPrecision: 2,
    spikeProfile: '60% volatility + ~30m spike impulses; strong 5M imbalance formations.',
    ictEdgeRule: 'Wait for spike wick to tag 15M OB/Liquidity Pool before triggering 5M/1M reversal.',
  },
  {
    symbol: 'WELTRADE:SFX-Vol-80',
    code: 'SFX-Vol-80',
    label: 'SFX Vol 80',
    category: 'SFX_VOL',
    correlatedSymbol: 'WELTRADE:FX-Vol-80',
    defaultPrecision: 2,
    spikeProfile: '80% volatility + ~30m shock spikes; aggressive stop-runs.',
    ictEdgeRule: 'Keep SL outside spike swing extreme and cap risk <=0.50–0.75%.',
  },
  {
    symbol: 'WELTRADE:SFX-Vol-99',
    code: 'SFX-Vol-99',
    label: 'SFX Vol 99',
    category: 'SFX_VOL',
    correlatedSymbol: 'WELTRADE:FX-Vol-99',
    defaultPrecision: 2,
    spikeProfile: '99% high-speed volatility + ~30m shock spikes; highest slippage/wick risk in SFX group.',
    ictEdgeRule: 'Only execute post-spike Unicorn / ICT 2022 setups with explicit hard SL.',
  },

  // FlipX (Regime-flipping synthetics)
  {
    symbol: 'WELTRADE:FlipX-1',
    code: 'FlipX-1',
    label: 'FlipX 1',
    category: 'FLIPX',
    correlatedSymbol: 'WELTRADE:FlipX-2',
    defaultPrecision: 2,
    spikeProfile: 'Alternating bullish/bearish regime-flipping index; sharp polarity transitions.',
    ictEdgeRule: 'Watch CISD + Inversion FVG (iFVG) closely — polarity flips signal immediate regime change.',
  },
  {
    symbol: 'WELTRADE:FlipX-2',
    code: 'FlipX-2',
    label: 'FlipX 2',
    category: 'FLIPX',
    correlatedSymbol: 'WELTRADE:FlipX-1',
    defaultPrecision: 2,
    spikeProfile: 'Fast alternating trend-polarity synthetic index.',
    ictEdgeRule: 'Respect 15M/5M CISD flip + Breaker blocks; avoid holding runners past opposing PD array.',
  },
  {
    symbol: 'WELTRADE:FlipX-3',
    code: 'FlipX-3',
    label: 'FlipX 3',
    category: 'FLIPX',
    correlatedSymbol: 'WELTRADE:FlipX-1',
    defaultPrecision: 2,
    spikeProfile: 'Moderate-cadence regime flipper with clean intraday PO3 AMD phases.',
    ictEdgeRule: 'Take -1.0 SD partial aggressively due to scheduled polarity reversals.',
  },
  {
    symbol: 'WELTRADE:FlipX-4',
    code: 'FlipX-4',
    label: 'FlipX 4',
    category: 'FLIPX',
    correlatedSymbol: 'WELTRADE:FlipX-5',
    defaultPrecision: 2,
    spikeProfile: 'Extended flip cycles allowing deeper OTE retracements before flip.',
    ictEdgeRule: 'Anchor DexterLab SD on flip displacement leg and exit by -2.0 SD.',
  },
  {
    symbol: 'WELTRADE:FlipX-5',
    code: 'FlipX-5',
    label: 'FlipX 5',
    category: 'FLIPX',
    correlatedSymbol: 'WELTRADE:FlipX-4',
    defaultPrecision: 2,
    spikeProfile: 'Long-window FlipX index with crisp 15M structure legs.',
    ictEdgeRule: 'Wait for 5M Sweep + MSS before committing to flipped regime.',
  },
  {
    symbol: 'WELTRADE:PlusX-1',
    code: 'PlusX-1',
    label: 'PlusX 1',
    category: 'FLIPX',
    correlatedSymbol: 'WELTRADE:QuadX',
    defaultPrecision: 2,
    spikeProfile: 'Step-acceleration synthetic with clean expansion bursts.',
    ictEdgeRule: 'Trade Discount/Premium FVG pullbacks during active expansion phase.',
  },
  {
    symbol: 'WELTRADE:QuadX',
    code: 'QuadX',
    label: 'QuadX',
    category: 'FLIPX',
    correlatedSymbol: 'WELTRADE:PlusX-1',
    defaultPrecision: 2,
    spikeProfile: 'Four-phase algorithmic cycle mimicking classic PO3 accumulation/manipulation/distribution.',
    ictEdgeRule: 'Ideal for Quarterly Theory & PO3 AMD cycle entries post manipulation sweep.',
  },
  {
    symbol: 'WELTRADE:FiboX',
    code: 'FiboX',
    label: 'FiboX',
    category: 'FLIPX',
    correlatedSymbol: 'WELTRADE:QuadX',
    defaultPrecision: 2,
    spikeProfile: 'Ratio-governed synthetic engineered around Fib OTE (0.62–0.79) & SD harmonics.',
    ictEdgeRule: 'Respect 0.705 OTE limit entries and exact -1.0 / -2.0 / -2.5 SD targets.',
  },

  // BreakX / SwitchX / TrendX (600 / 1200 / 1800)
  {
    symbol: 'WELTRADE:BreakX-600',
    code: 'BreakX-600',
    label: 'BreakX 600',
    category: 'BREAK_SWITCH_TREND',
    correlatedSymbol: 'WELTRADE:SwitchX-600',
    defaultPrecision: 2,
    spikeProfile: 'Range-consolidation & ~600-tick breakout synthetic.',
    ictEdgeRule: 'Wait for consolidation EQH/EQL raid -> breakout displacement FVG retest.',
  },
  {
    symbol: 'WELTRADE:BreakX-1200',
    code: 'BreakX-1200',
    label: 'BreakX 1200',
    category: 'BREAK_SWITCH_TREND',
    correlatedSymbol: 'WELTRADE:SwitchX-1200',
    defaultPrecision: 2,
    spikeProfile: 'Medium-cycle ~1200-tick range expansion synthetic.',
    ictEdgeRule: 'Use Breaker / Unicorn zones at range boundary breaks for -2.0 SD expansion.',
  },
  {
    symbol: 'WELTRADE:BreakX-1800',
    code: 'BreakX-1800',
    label: 'BreakX 1800',
    category: 'BREAK_SWITCH_TREND',
    correlatedSymbol: 'WELTRADE:SwitchX-1800',
    defaultPrecision: 2,
    spikeProfile: 'Extended ~1800-tick compression and breakout regime.',
    ictEdgeRule: 'Avoid middle of compression; only trade confirmed breakouts with FVG.',
  },
  {
    symbol: 'WELTRADE:SwitchX-600',
    code: 'SwitchX-600',
    label: 'SwitchX 600',
    category: 'BREAK_SWITCH_TREND',
    correlatedSymbol: 'WELTRADE:TrendX-600',
    defaultPrecision: 2,
    spikeProfile: 'Directional bias-switching ~600-tick regime index.',
    ictEdgeRule: 'Follow latest 15M/5M CISD + MSS; never fight fresh regime switch.',
  },
  {
    symbol: 'WELTRADE:SwitchX-1200',
    code: 'SwitchX-1200',
    label: 'SwitchX 1200',
    category: 'BREAK_SWITCH_TREND',
    correlatedSymbol: 'WELTRADE:TrendX-1200',
    defaultPrecision: 2,
    spikeProfile: 'Balanced ~1200-tick regime-switching index.',
    ictEdgeRule: 'Enter OTE pullback after switch MSS completes and leaves FVG.',
  },
  {
    symbol: 'WELTRADE:SwitchX-1800',
    code: 'SwitchX-1800',
    label: 'SwitchX 1800',
    category: 'BREAK_SWITCH_TREND',
    correlatedSymbol: 'WELTRADE:TrendX-1800',
    defaultPrecision: 2,
    spikeProfile: 'Macro ~1800-tick regime switch cadence.',
    ictEdgeRule: 'Hold winners toward -2.0 SD once post-switch structure confirms.',
  },
  {
    symbol: 'WELTRADE:TrendX-600',
    code: 'TrendX-600',
    label: 'TrendX 600',
    category: 'BREAK_SWITCH_TREND',
    correlatedSymbol: 'WELTRADE:SwitchX-600',
    defaultPrecision: 2,
    spikeProfile: 'Clean ~600-tick directional trend persistence synthetic.',
    ictEdgeRule: 'Trend continuation Order Blocks and shallow FVGs outperform counter-trend fades.',
  },
  {
    symbol: 'WELTRADE:TrendX-1200',
    code: 'TrendX-1200',
    label: 'TrendX 1200',
    category: 'BREAK_SWITCH_TREND',
    correlatedSymbol: 'WELTRADE:SwitchX-1200',
    defaultPrecision: 2,
    spikeProfile: 'Sustained ~1200-tick institutional trend legs.',
    ictEdgeRule: 'Trade with 15M bias on 5M Discount/Premium pullbacks; trail SL behind swing pivots.',
  },
  {
    symbol: 'WELTRADE:TrendX-1800',
    code: 'TrendX-1800',
    label: 'TrendX 1800',
    category: 'BREAK_SWITCH_TREND',
    correlatedSymbol: 'WELTRADE:SwitchX-1800',
    defaultPrecision: 2,
    spikeProfile: 'Long ~1800-tick persistent trend phases.',
    ictEdgeRule: 'High-conviction trend continuation entries at FVG C.E. toward -2.0 / -4.0 SD.',
  },
];

function roundVal(val: number, precision: number): number {
  const f = 10 ** precision;
  return Math.round(val * f) / f;
}

function computeRr(entry: number, stopLoss: number, target: number, bias: 'BULLISH' | 'BEARISH'): number | null {
  const risk = Math.abs(entry - stopLoss);
  if (!(risk > 0)) return null;
  const reward = bias === 'BULLISH' ? target - entry : entry - target;
  return roundVal(reward / risk, 2);
}

export function analyzeWeltradeInstrument(params: {
  spec: WeltradeInstrumentSpec;
  candles5m?: Candle[] | null;
  candles15m?: Candle[] | null;
  liveQuote?: { bid: number; ask: number; mid: number; change24hPct: number | null } | null;
  feedSource?: WeltradeFleetItem['feedSource'];
  precisionOverride?: number;
}): WeltradeFleetItem {
  const { spec, liveQuote } = params;
  const candles5m = Array.isArray(params.candles5m) ? params.candles5m : [];
  const candles15m = Array.isArray(params.candles15m) ? params.candles15m : [];
  const primaryCandles = candles5m.length >= 12 ? candles5m : candles15m;
  const precision = params.precisionOverride ?? spec.defaultPrecision;
  const ny = getNyKillzoneStatus();

  if (primaryCandles.length < 10) {
    const spot = liveQuote?.mid ?? null;
    return {
      symbol: spec.symbol,
      code: spec.code,
      label: spec.label,
      category: spec.category,
      correlatedSymbol: spec.correlatedSymbol,
      status: liveQuote ? 'WATCH' : 'SYNCING',
      bias: 'NEUTRAL',
      spotPrice: spot !== null ? roundVal(spot, precision) : null,
      bid: liveQuote ? roundVal(liveQuote.bid, precision) : null,
      ask: liveQuote ? roundVal(liveQuote.ask, precision) : null,
      change24hPct: liveQuote?.change24hPct ?? null,
      precision,
      po3Phase: 'AWAITING OHLC BARS',
      pdZone: 'UNKNOWN',
      entryModel: 'Hydrating 5M/15M History',
      confluenceScore: 1,
      entryPrice: null,
      stopLoss: null,
      tp1: null,
      tp2: null,
      tp3: null,
      rrTp1: null,
      rrTp2: null,
      spikeProfile: spec.spikeProfile,
      spikeAlert: spec.ictEdgeRule,
      operatorGuide: liveQuote
        ? `${spec.label} live WS spot is ${roundVal(liveQuote.mid, precision)}. Click "Refresh Asset" or wait for background fleet bar hydration to unlock full ICT + DexterLab levels.`
        : `Queued for paced OHLC bar download (${spec.label}). ${spec.ictEdgeRule}`,
      ruleChecklist: [
        `Spot Feed: ${liveQuote ? `Verified WS @ ${roundVal(liveQuote.mid, precision)}` : 'Queued'}`,
        `ICT Edge: ${spec.ictEdgeRule}`,
      ],
      feedSource: liveQuote ? 'WS_QUOTE' : 'PENDING_SYNC',
      lastAnalyzedUtc: new Date().toISOString(),
      barsCount: primaryCandles.length,
    };
  }

  const htfCandles = candles15m.length >= 10 ? candles15m : primaryCandles;
  const htfDossier = analyzeFullTimeframeStructure(htfCandles, candles15m.length >= 10 ? '15M' : '5M', precision);
  const ltfDossier = analyzeFullTimeframeStructure(primaryCandles, '5M', precision);
  const ipda = computeIpdaLookbackMatrix(htfCandles, precision);

  const htfBias: 'BULLISH' | 'BEARISH' | 'NO_TRADE_WAIT' =
    htfDossier?.bias === 'BULLISH'
      ? 'BULLISH'
      : htfDossier?.bias === 'BEARISH'
        ? 'BEARISH'
        : 'NO_TRADE_WAIT';

  const setup = analyzeIct2022Setup({
    candles: primaryCandles,
    symbol: spec.symbol,
    timeframe: '5M',
    sessionKillzone: `${ny.killzone} · 24/7 SyntX`,
    htfBias,
    precision,
  });

  const lastBar = primaryCandles[primaryCandles.length - 1];
  const spotPrice = roundVal(liveQuote?.mid ?? lastBar.close, precision);
  const pdZone = ipda?.activeZone ?? ltfDossier?.metrics.zoneLabel ?? 'EQUILIBRIUM';
  const po3Phase = (ltfDossier?.po3Phase ?? htfDossier?.po3Phase ?? 'ACCUMULATION').replace(/_/g, ' ');

  // Synthesize Spike-Aware Guidance + Verdict
  let status: WeltradeActionStatus = 'WATCH';
  if (setup.verdict !== 'NO_TRADE_WAIT') {
    status = setup.actionState === 'EXECUTE_NOW' ? 'EXECUTE' : 'LIMIT_POI';
  } else if (setup.actionState === 'CONDITIONAL_TRIGGER' || setup.executionPlan !== null) {
    status = 'CONDITIONAL';
  }

  // PainX/GainX spike-aligned bias check
  let spikeAlert = spec.ictEdgeRule;
  if (spec.category === 'PAINX' && pdZone === 'PREMIUM' && setup.ltfBias === 'BULLISH') {
    spikeAlert = `CAUTION: ${spec.label} is in Premium (${ipda?.windows[0]?.positionPct ?? '—'}%); upward drift is extended and vulnerable to a sudden PainX drop spike. Prefer Discount pullback entries.`;
  } else if (spec.category === 'GAINX' && pdZone === 'DISCOUNT' && setup.ltfBias === 'BEARISH') {
    spikeAlert = `CAUTION: ${spec.label} is in Discount (${ipda?.windows[0]?.positionPct ?? '—'}%); downward drift is extended and vulnerable to a GainX upward surge spike. Wait for surge into Premium.`;
  } else if (spec.category === 'SFX_VOL') {
    const mins = new Date().getUTCMinutes();
    const nearThirtyMinWindow = mins >= 26 && mins <= 34 || mins >= 56 || mins <= 4;
    if (nearThirtyMinWindow) {
      spikeAlert = `SFX 30m WINDOW ACTIVE (:00/:30): High probability of programmed shock spike right now — wait for spike wick sweep before triggering entry.`;
    }
  }

  const plan = setup.executionPlan;
  const resolvedBias: 'BULLISH' | 'BEARISH' | 'NEUTRAL' =
    setup.verdict !== 'NO_TRADE_WAIT'
      ? setup.verdict
      : setup.ltfBias !== 'NO_TRADE_WAIT'
        ? setup.ltfBias
        : htfDossier?.bias ?? 'NEUTRAL';

  const rrTp1 =
    plan && (resolvedBias === 'BULLISH' || resolvedBias === 'BEARISH')
      ? computeRr(plan.entry, plan.stopLoss, plan.tp1Neg1_0Sd, resolvedBias)
      : null;
  const rrTp2 =
    plan && (resolvedBias === 'BULLISH' || resolvedBias === 'BEARISH')
      ? computeRr(plan.entry, plan.stopLoss, plan.tp2Neg2_0Sd, resolvedBias)
      : null;

  let operatorGuide = '';
  if (status === 'EXECUTE' && plan) {
    operatorGuide = `${resolvedBias === 'BULLISH' ? 'BUY NOW' : 'SELL NOW'} near ${plan.entry} (${setup.entryModelLabel}) | Hard SL ${plan.stopLoss} | TP1 ${plan.tp1Neg1_0Sd} (${rrTp1 ?? '—'}R, move SL to BE) -> TP2 ${plan.tp2Neg2_0Sd} (${rrTp2 ?? '—'}R). ${spikeAlert}`;
  } else if (status === 'LIMIT_POI' && plan) {
    operatorGuide = `Place ${resolvedBias === 'BULLISH' ? 'BUY LIMIT' : 'SELL LIMIT'} at ${plan.entry} (${setup.poiZone?.label ?? 'POI'}) | Hard SL ${plan.stopLoss} | Targets ${plan.tp1Neg1_0Sd} / ${plan.tp2Neg2_0Sd} (${rrTp2 ?? '—'}R). Cancel if TP1 hits before fill.`;
  } else if (status === 'CONDITIONAL' && plan) {
    operatorGuide = `Wait for ${resolvedBias === 'BULLISH' ? 'Bullish' : 'Bearish'} CISD/MSS confirmation around ${plan.entry} (SL ${plan.stopLoss}, TP1 ${plan.tp1Neg1_0Sd}, TP2 ${plan.tp2Neg2_0Sd}) before committing <=0.75% risk.`;
  } else {
    operatorGuide = `Stand aside in ${pdZone} (${po3Phase}). Watch BSL @ ${ipda?.nearestBsl ?? '—'} and SSL @ ${ipda?.nearestSsl ?? '—'} for sweep + displacement.`;
  }

  const checklist: string[] = [
    `15M/5M Bias: ${htfDossier?.bias ?? 'NEUTRAL'} (15M) / ${ltfDossier?.bias ?? 'NEUTRAL'} (5M) · PO3 ${po3Phase} · ${pdZone}`,
    `ICT Stages: Sweep=${setup.ictStages.liquiditySweep ? 'YES' : 'NO'} · CISD=${setup.cisd?.confirmed ? setup.cisd.direction : 'NO'} · MSS=${setup.mss.confirmed ? 'YES' : 'NO'} · FVG/POI=${setup.ictStages.fvgOte ? 'YES' : 'NO'}`,
    ipda ? `IPDA Range: EQ ${ipda.activeEquilibrium50} | BSL ${ipda.nearestBsl} | SSL ${ipda.nearestSsl}` : 'IPDA Range computed from active bars',
    `Spike Rule: ${spikeAlert}`,
  ];

  return {
    symbol: spec.symbol,
    code: spec.code,
    label: spec.label,
    category: spec.category,
    correlatedSymbol: spec.correlatedSymbol,
    status,
    bias: resolvedBias,
    spotPrice,
    bid: liveQuote ? roundVal(liveQuote.bid, precision) : null,
    ask: liveQuote ? roundVal(liveQuote.ask, precision) : null,
    change24hPct: liveQuote?.change24hPct ?? ltfDossier?.metrics.changePct ?? null,
    precision,
    po3Phase,
    pdZone,
    entryModel: setup.entryModelLabel ?? 'ICT + DexterLab SD',
    confluenceScore: setup.confluenceScore,
    entryPrice: plan?.entry ?? null,
    stopLoss: plan?.stopLoss ?? null,
    tp1: plan?.tp1Neg1_0Sd ?? null,
    tp2: plan?.tp2Neg2_0Sd ?? null,
    tp3: plan?.runnerNeg4_0Sd ?? null,
    rrTp1,
    rrTp2,
    spikeProfile: spec.spikeProfile,
    spikeAlert,
    operatorGuide,
    ruleChecklist: checklist,
    feedSource: params.feedSource ?? 'LIVE_BARS',
    lastAnalyzedUtc: new Date().toISOString(),
    barsCount: primaryCandles.length,
  };
}
