import test from 'node:test';
import assert from 'node:assert/strict';
import {
  aggregateCandles,
  analyzeIct2022Setup,
  buildTradingViewEmbedUrl,
  calculateDexterLabProjections,
  computeMarketSnapshotMetrics,
  getCorrelatedSmtSymbol,
  getNextTopDownTimeframe,
  isTopDownExecutionReady,
  mapTvSymbolToBinanceTicker,
  mapTvSymbolToYahooTicker,
  normalizeTradingViewSymbol,
  resolveTvInterval,
  SAMPLE_EURUSD_BULLISH_CANDLES,
  SAMPLE_NQ_BEARISH_CANDLES,
  TOP_DOWN_SEQUENCE,
} from './ictDexter';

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

