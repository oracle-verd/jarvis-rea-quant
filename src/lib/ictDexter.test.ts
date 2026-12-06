import test from 'node:test';
import assert from 'node:assert/strict';
import {
  aggregateCandles,
  analyzeFullTimeframeStructure,
  analyzeIct2022Setup,
  buildTradingViewEmbedUrl,
  buildWeltradeEmbedUrl,
  calculateDexterLabProjections,
  type Candle,
  computeMarketSnapshotMetrics,
  detectBreakersAndUnicorns,
  detectCisd,
  detectFvgs,
  detectIfvgs,
  detectLiquidityPools,
  detectMicroChannelState,
  detectObsidianWicks,
  detectOrderBlocks,
  detectSwings,
  getCorrelatedSmtSymbol,
  getNextTopDownTimeframe,
  isTopDownExecutionReady,
  mapSlotToWeltradeInterval,
  mapTvSymbolToBinanceTicker,
  mapTvSymbolToYahooTicker,
  normalizeTradingViewSymbol,
  resolveTvInterval,
  SAMPLE_EURUSD_BULLISH_CANDLES,
  SAMPLE_NQ_BEARISH_CANDLES,
  TOP_DOWN_SEQUENCE,
} from './ictDexter.ts';

test('DexterLab bearish SD projections compute exact levels', () => {
  const sd = calculateDexterLabProjections(21450, 21380, 'BEARISH', 2);
  assert.equal(sd.legRange, 70);
  assert.equal(sd.equilibrium50, 21415);
  assert.equal(sd.sdNeg1_0, 21310);
  assert.equal(sd.sdNeg2_0, 21240);
  assert.equal(sd.sdNeg2_5, 21205);
  assert.equal(sd.sdNeg4_0, 21100);
});

test('DexterLab rejects invalid anchor range', () => {
  assert.throws(() => calculateDexterLabProjections(100, 100, 'BULLISH'), /strictly greater/);
});

test('ICT 2022 analyzer detects bearish sweep, displacement, MSS, and FVG on NQ sample', () => {
  const analysis = analyzeIct2022Setup({
    candles: SAMPLE_NQ_BEARISH_CANDLES,
    symbol: 'NQ1!',
    timeframe: '5M',
    sessionKillzone: 'NY AM',
    htfBias: 'BEARISH',
    slBuffer: 0.5,
    swingLookback: 2,
    precision: 2,
  });

  assert.equal(analysis.verdict, 'BEARISH');
  assert.equal(analysis.ictStages.liquiditySweep, true);
  assert.equal(analysis.ictStages.displacement, true);
  assert.equal(analysis.ictStages.mss, true);
  assert.equal(analysis.ictStages.fvgOte, true);
  assert.ok(analysis.executionPlan !== null);
  assert.ok(analysis.executionPlan.rrTp2 >= 2.0);
  assert.ok(analysis.confluenceScore >= 8);
});

test('ICT 2022 analyzer detects bullish setup on EURUSD sample', () => {
  const analysis = analyzeIct2022Setup({
    candles: SAMPLE_EURUSD_BULLISH_CANDLES,
    symbol: 'EURUSD',
    timeframe: '5M',
    sessionKillzone: 'London Open',
    htfBias: 'BULLISH',
    swingLookback: 2,
    precision: 4,
  });

  assert.equal(analysis.verdict, 'BULLISH');
  assert.equal(analysis.ltfBias, 'BULLISH');
  assert.ok(analysis.activeFvg?.consequentEncroachment !== undefined);
});

test('TradingView helpers normalize tickers, map timeframes, pair SMT, and construct embed URL', () => {
  assert.equal(normalizeTradingViewSymbol('nq1!'), 'CAPITALCOM:US100');
  assert.equal(normalizeTradingViewSymbol('eurusd'), 'FX:EURUSD');
  assert.equal(normalizeTradingViewSymbol('NASDAQ:QQQ'), 'NASDAQ:QQQ');

  assert.equal(resolveTvInterval('Monthly'), 'M');
  assert.equal(resolveTvInterval('4H'), '240');
  assert.equal(resolveTvInterval('15M'), '15');
  assert.equal(resolveTvInterval('5M'), '5');

  assert.equal(getCorrelatedSmtSymbol('NQ1!'), 'CAPITALCOM:US500');
  assert.equal(getCorrelatedSmtSymbol('FX:EURUSD'), 'CAPITALCOM:DXY');

  const url = buildTradingViewEmbedUrl({
    symbol: 'NQ1!',
    interval: '4H',
    theme: 'dark',
    timezone: 'America/New_York',
  });
  assert.ok(url.startsWith('https://s.tradingview.com/widgetembed/?'));
  assert.ok(url.includes('symbol=CAPITALCOM%3AUS100'));
  assert.ok(url.includes('interval=240'));
  assert.ok(url.includes('timezone=America%2FNew_York'));
});

test('Top-down sequence progresses strictly from Monthly to 1M and checks 1M execution gate', () => {
  assert.equal(TOP_DOWN_SEQUENCE[0], 'Monthly');
  assert.equal(TOP_DOWN_SEQUENCE[TOP_DOWN_SEQUENCE.length - 1], '1M');
  assert.equal(getNextTopDownTimeframe('Monthly'), 'Weekly');
  assert.equal(getNextTopDownTimeframe('4H'), '1H');
  assert.equal(getNextTopDownTimeframe('5M'), '1M');
  assert.equal(getNextTopDownTimeframe('1M'), null);

  assert.equal(isTopDownExecutionReady(['Monthly', '4H', '5M']), false);
  assert.equal(isTopDownExecutionReady(['Monthly', '4H', '1M']), true);
});

test('Data feed mappers, 4H aggregation, and snapshot metrics calculate cleanly', () => {
  assert.equal(mapTvSymbolToYahooTicker('CAPITALCOM:US100'), 'NQ=F');
  assert.equal(mapTvSymbolToYahooTicker('FX:EURUSD'), 'EURUSD=X');
  assert.equal(mapTvSymbolToYahooTicker('OANDA:XAUUSD'), 'GC=F');
  assert.equal(mapTvSymbolToBinanceTicker('BINANCE:BTCUSDT'), 'BTCUSDT');
  assert.equal(mapTvSymbolToBinanceTicker('FX:EURUSD'), null);

  const fourHour = aggregateCandles(SAMPLE_NQ_BEARISH_CANDLES.slice(0, 8), 4);
  assert.equal(fourHour.length, 2);
  assert.equal(fourHour[0].open, SAMPLE_NQ_BEARISH_CANDLES[0].open);
  assert.equal(fourHour[0].close, SAMPLE_NQ_BEARISH_CANDLES[3].close);
  assert.equal(
    fourHour[0].high,
    Math.max(...SAMPLE_NQ_BEARISH_CANDLES.slice(0, 4).map((c) => c.high)),
  );

  const metrics = computeMarketSnapshotMetrics(SAMPLE_NQ_BEARISH_CANDLES, 2);
  assert.ok(metrics !== null);
  assert.equal(metrics.rangeHigh, 21456.5);
  assert.equal(metrics.rangeLow, 21380.0);
  assert.equal(metrics.equilibrium50, 21418.25);
});

test('Deterministic ICT detectors identify CISD, OBs, IFVGs, Breakers/Unicorns, Obsidian Wicks, Liquidity Pools, and Micro-Channel', () => {
  // Synthetic series containing:
  // 1) Bearish FVG that gets inverted upward (Bullish IFVG) + Bullish OB + Bearish mitigated OB (Unicorn/Breaker)
  // 2) Equal lows cluster + Obsidian long rejection wick + CISD + Bullish micro-channel
  const synthetic: Candle[] = [
    { timestamp: '09:00', open: 105, high: 106, low: 100, close: 101 },
    { timestamp: '09:05', open: 101, high: 102, low: 95, close: 96 }, // Bearish impulse candle
    { timestamp: '09:10', open: 96, high: 98, low: 92, close: 93 }, // Creates Bearish FVG [98..100]
    { timestamp: '09:15', open: 93, high: 95, low: 91, close: 94.5 }, // Down/consolidation
    { timestamp: '09:20', open: 94.5, high: 95.5, low: 91.02, close: 92 }, // EQL swing around 91.0 & Bearish OB candidate
    { timestamp: '09:25', open: 92, high: 96, low: 89.5, close: 95.5 }, // Long lower Obsidian wick (89.5 to 92) + up close
    { timestamp: '09:30', open: 95.5, high: 102, low: 95, close: 101.5 }, // Displaces above Bearish FVG [98..100] -> Bullish IFVG & CISD!
    { timestamp: '09:35', open: 101.5, high: 104, low: 100.5, close: 103.5 },
    { timestamp: '09:40', open: 103.5, high: 106.5, low: 102.5, close: 106 },
    { timestamp: '09:45', open: 106, high: 108.5, low: 105, close: 108 },
    { timestamp: '09:50', open: 108, high: 110.5, low: 107, close: 110 },
  ];

  const cisd = detectCisd(synthetic, 2);
  assert.equal(cisd.confirmed, true);
  assert.equal(cisd.direction, 'BULLISH');
  assert.ok(cisd.referenceOpenLevel !== null);

  const obs = detectOrderBlocks(synthetic, 2);
  assert.ok(obs.length >= 1);
  assert.ok(obs.some((ob) => ob.meanThreshold50 !== undefined));

  const ifvgs = detectIfvgs(synthetic, 2);
  assert.ok(ifvgs.some((z) => z.direction === 'BULLISH' && z.low === 98 && z.high === 100));

  const bullFvgs = detectFvgs(synthetic, 1, 'BULLISH');
  const bearFvgs = detectFvgs(synthetic, 1, 'BEARISH');
  const breakers = detectBreakersAndUnicorns(synthetic, obs, bullFvgs, bearFvgs, 2);
  assert.ok(Array.isArray(breakers));

  const swings = detectSwings(synthetic, 1);
  const wicks = detectObsidianWicks(synthetic, swings, 2);
  assert.ok(wicks.some((w) => w.direction === 'BULLISH_REJECTION' && w.wickRatioPct >= 36));

  const eqCandles: Candle[] = [
    { timestamp: '10:00', open: 102, high: 103, low: 101, close: 101.5 },
    { timestamp: '10:05', open: 101.5, high: 102, low: 100.0, close: 101 },
    { timestamp: '10:10', open: 101, high: 102.5, low: 100.8, close: 102 },
    { timestamp: '10:15', open: 102, high: 102.2, low: 100.02, close: 101.8 },
    { timestamp: '10:20', open: 101.8, high: 103.5, low: 101.2, close: 103 },
  ];
  const pools = detectLiquidityPools(eqCandles, detectSwings(eqCandles, 1), 2);
  assert.ok(pools.some((p) => p.kind === 'EQL' && p.touches >= 2));

  const micro = detectMicroChannelState(synthetic, 2);
  assert.equal(micro.direction, 'BULLISH_CHANNEL');
  assert.ok(micro.slopePct > 0);

  const dossier = analyzeFullTimeframeStructure(SAMPLE_NQ_BEARISH_CANDLES, '5M', 2);
  assert.ok(dossier !== null);
  assert.equal(dossier.timeframe, '5M');
  assert.ok(dossier.summaryLine.includes('5M: OHLC('));
  assert.ok(dossier.summaryLine.includes('Micro='));
});

test('Weltrade SyntX helpers preserve case-sensitive codes and derive inverse SMT pairs', () => {
  assert.equal(normalizeTradingViewSymbol('PainX 400'), 'WELTRADE:PainX-400');
  assert.equal(normalizeTradingViewSymbol('WELTRADE:painx-400'), 'WELTRADE:PainX-400');
  assert.equal(normalizeTradingViewSymbol('fx vol 40'), 'WELTRADE:FX-Vol-40');
  assert.equal(getCorrelatedSmtSymbol('WELTRADE:PainX-400'), 'WELTRADE:GainX-400');
  assert.equal(getCorrelatedSmtSymbol('WELTRADE:FX-Vol-40'), 'WELTRADE:SFX-Vol-40');

  assert.equal(mapSlotToWeltradeInterval('Monthly'), '1M');
  assert.equal(mapSlotToWeltradeInterval('5M'), '5');
  assert.equal(mapSlotToWeltradeInterval('15M'), '15');

  const url = buildWeltradeEmbedUrl({
    symbol: 'WELTRADE:PlusX-1',
    interval: '5M',
    theme: 'dark',
    lang: 'en',
  });
  assert.ok(url.includes('https://weltradecharts.com/chart?'));
  assert.ok(url.includes('symbol=PlusX-1'));
  assert.ok(url.includes('interval=5'));
  assert.ok(url.includes('theme=dark'));
});




