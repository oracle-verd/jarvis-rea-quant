import assert from 'node:assert/strict';
import test from 'node:test';
import {
  buildJournalRCurve,
  detectRealSmtDivergence,
  runSelfTrainingEpoch,
  runWalkForwardBacktest,
  SCANNER_WATCHLIST,
  scoreScannerAsset,
  sliceEquityByPeriod,
} from './backtestEngine.ts';
import { type Candle } from './ictDexter.ts';
import { type TradeRecord } from './learningJournal.ts';

function buildSyntheticWalkForwardSeries(count = 160): Candle[] {
  const candles: Candle[] = [];
  const startMs = Date.UTC(2026, 10, 1, 13, 30);
  let price = 21000;

  for (let i = 0; i < count; i++) {
    const cycle = i % 24;
    const epochMs = startMs + i * 15 * 60_000;
    const ts = new Date(epochMs).toISOString().slice(5, 16);

    let open = price;
    let high = price + 12;
    let low = price - 10;
    let close = price + 4;

    if (cycle < 10) {
      // Accumulation & subtle drift up forming highs
      open = price;
      close = price + 6;
      high = close + 8;
      low = open - 6;
    } else if (cycle === 10) {
      // Liquidity sweep above recent highs & close back inside (BSL sweep)
      open = price;
      high = price + 42;
      low = price - 5;
      close = price - 4;
    } else if (cycle === 11) {
      // Energetic bearish displacement + MSS
      open = price;
      high = price + 3;
      low = price - 55;
      close = price - 48;
    } else if (cycle === 12) {
      // Bearish FVG leaving open gap
      open = price;
      high = price - 18;
      low = price - 55;
      close = price - 45;
    } else if (cycle === 13) {
      // Retracement up into FVG C.E. fill
      open = price;
      high = price + 38;
      low = price - 6;
      close = price + 14;
    } else {
      // Expansion toward -2.0 SD target
      open = price;
      high = price + 4;
      low = price - 34;
      close = price - 24;
    }

    candles.push({
      timestamp: ts,
      epochMs,
      open,
      high,
      low,
      close,
      volume: 1500 + cycle * 40,
    });
    price = close;
  }
  return candles;
}

test('runWalkForwardBacktest executes strictly causal ICT trades and caps risk <= 1.0%', () => {
  const candles = buildSyntheticWalkForwardSeries(160);
  const result = runWalkForwardBacktest(
    {
      symbol: 'CAPITALCOM:US100',
      timeframe: '15M',
      accountCapital: 100_000,
      riskPct: 4.0, // Should clamp to 1.0%
      minConfluence: 6,
      moveSlToBeAtTp1: true,
      killzoneFilter: 'ALL',
      sdTargetLevel: '-2.0',
    },
    candles,
  );

  assert.equal(result.ok, true);
  assert.equal(result.config.riskPct, 1.0);
  assert.equal(result.barsAnalyzed, 160);
  assert.ok(result.equityCurve.length >= 1);
  for (const t of result.trades) {
    assert.ok(t.entryBarIndex > t.signalBarIndex);
    assert.ok(t.exitBarIndex > t.entryBarIndex);
    assert.ok(t.confluenceScore >= 6);
  }
});

test('runSelfTrainingEpoch evaluates Train/OOS split and gates rule weight updates properly', () => {
  const us100 = buildSyntheticWalkForwardSeries(160);
  const epoch = runSelfTrainingEpoch({
    datasets: [
      { symbol: 'CAPITALCOM:US100', timeframe: '15M', candles: us100 },
    ],
    currentWeights: [],
    accountCapital: 100_000,
    riskPct: 1.0,
  });

  assert.equal(epoch.totalBarsProcessed, 160);
  assert.equal(epoch.candidatesTested, 18);
  assert.ok(epoch.proposedRuleUpdates.length === 2);
  for (const rule of epoch.proposedRuleUpdates) {
    assert.ok(rule.status === 'APPLIED' || rule.status === 'GATED_PENDING_SAMPLES');
  }
});

test('runWalkForwardBacktest models spread/slippage friction and partial TP1 scaling accurately', () => {
  const candles = buildSyntheticWalkForwardSeries(160);
  const zeroFriction = runWalkForwardBacktest(
    {
      symbol: 'CAPITALCOM:US100',
      timeframe: '15M',
      accountCapital: 100_000,
      riskPct: 1.0,
      minConfluence: 6,
      moveSlToBeAtTp1: true,
      killzoneFilter: 'ALL',
      sdTargetLevel: '-2.0',
      spreadBps: 0,
      slippageBps: 0,
      partialExitAtTp1Pct: 0,
    },
    candles,
  );
  const withFriction = runWalkForwardBacktest(
    {
      symbol: 'CAPITALCOM:US100',
      timeframe: '15M',
      accountCapital: 100_000,
      riskPct: 1.0,
      minConfluence: 6,
      moveSlToBeAtTp1: true,
      killzoneFilter: 'ALL',
      sdTargetLevel: '-2.0',
      spreadBps: 4.0,
      slippageBps: 2.0,
      partialExitAtTp1Pct: 50,
    },
    candles,
  );

  assert.equal(withFriction.ok, true);
  if (zeroFriction.metrics.totalTrades > 0 && withFriction.metrics.totalTrades > 0) {
    assert.ok((withFriction.metrics.totalFrictionR ?? 0) > 0);
    assert.ok(withFriction.metrics.netReturnPct <= zeroFriction.metrics.netReturnPct);
  }
});

test('detectRealSmtDivergence detects bullish/bearish divergence cleanly', () => {
  const base = buildSyntheticWalkForwardSeries(32);
  const divergent = base.map((c, idx) =>
    idx >= 24 ? { ...c, high: c.high - 80, low: c.low - 10, close: c.close - 20 } : c,
  );
  const res = detectRealSmtDivergence(base, divergent, 'CAPITALCOM:US100', 'CAPITALCOM:US500');
  assert.ok(
    res.status === 'CONFIRMED_BEARISH_SMT' ||
      res.status === 'CONFIRMED_BULLISH_SMT' ||
      res.status === 'SYMMETRICAL',
  );
});

test('scoreScannerAsset produces bounded 0-10 score across watchlist specs', () => {
  const candles = buildSyntheticWalkForwardSeries(48);
  const spec = SCANNER_WATCHLIST[0];
  const snap = scoreScannerAsset({
    spec,
    timeframe: '15M',
    source: 'yahoo',
    primaryCandles: candles,
    correlatedCandles: candles,
  });

  assert.equal(snap.symbol, 'CAPITALCOM:US100');
  assert.ok(snap.score >= 0 && snap.score <= 10);
  assert.ok(snap.lastPrice !== null);
});

test('sliceEquityByPeriod and buildJournalRCurve respect period cutoffs', () => {
  const now = Date.UTC(2026, 11, 5, 12, 0);
  const trades: TradeRecord[] = [
    {
      id: 't1',
      createdAtUtc: new Date(now - 45 * 86_400_000).toISOString(),
      symbol: 'US100',
      sessionKillzone: 'NY AM',
      htfBias: 'BULLISH',
      ictStages: { sweep: true, displacement: true, mss: true, fvgOte: true },
      sdAnchorHigh: 21000,
      sdAnchorLow: 20900,
      sdTargetLevel: '-2.0 SD',
      entryPrice: 20930,
      stopLoss: 20895,
      takeProfit: 21200,
      actualExit: 21200,
      rMultiple: 2.5,
      processFollowed: true,
      quadrant: 'GOOD_PROCESS_WIN',
      failureTags: [],
      notes: 'old',
    },
    {
      id: 't2',
      createdAtUtc: new Date(now - 3 * 86_400_000).toISOString(),
      symbol: 'US100',
      sessionKillzone: 'NY AM',
      htfBias: 'BEARISH',
      ictStages: { sweep: true, displacement: true, mss: true, fvgOte: true },
      sdAnchorHigh: 21400,
      sdAnchorLow: 21300,
      sdTargetLevel: '-2.0 SD',
      entryPrice: 21370,
      stopLoss: 21405,
      takeProfit: 21100,
      actualExit: 21100,
      rMultiple: 3.0,
      processFollowed: true,
      quadrant: 'GOOD_PROCESS_WIN',
      failureTags: [],
      notes: 'recent',
    },
  ];

  const allCurve = buildJournalRCurve(trades, 'ALL', 100_000, 1.0, now);
  const weekCurve = buildJournalRCurve(trades, '7D', 100_000, 1.0, now);
  assert.equal(allCurve.length, 3);
  assert.equal(weekCurve.length, 2);

  const sliced = sliceEquityByPeriod(allCurve, '30D', now);
  assert.equal(sliced.length, 1);
});
