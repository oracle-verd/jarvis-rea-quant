import test from 'node:test';
import assert from 'node:assert/strict';
import type { TradeRecord } from './learningJournal.ts';
import {
  computeAssetSpecificScannerAdjustment,
  computePerformanceMatrix,
} from './performanceMatrix.ts';

function mkTrade(
  id: string,
  symbol: string,
  sessionKillzone: string,
  sdTargetLevel: string,
  rMultiple: number,
): TradeRecord {
  return {
    id,
    createdAtUtc: '2026-12-01T14:00:00.000Z',
    symbol,
    sessionKillzone,
    htfBias: 'BULLISH',
    ictStages: { sweep: true, displacement: true, mss: true, fvgOte: true },
    sdAnchorHigh: 100,
    sdAnchorLow: 90,
    sdTargetLevel,
    entryPrice: 95,
    stopLoss: 89,
    takeProfit: 110,
    actualExit: rMultiple > 0 ? 110 : 89,
    rMultiple,
    processFollowed: true,
    quadrant: rMultiple > 0 ? 'GOOD_PROCESS_WIN' : 'GOOD_PROCESS_LOSS',
    failureTags: [],
    notes: 'Matrix test trade',
  };
}

test('computePerformanceMatrix groups by normalized Asset x Killzone and finds best SD', () => {
  const trades: TradeRecord[] = [
    mkTrade('1', 'US100', 'NY AM (08:30-11:00 EST)', '-2.0 SD (21100)', 2.4),
    mkTrade('2', 'CAPITALCOM:US100', 'NY AM', '-2.0 SD (21200)', 2.0),
    mkTrade('3', 'CAPITALCOM:US100', 'NY AM', '-1.0 SD (21050)', -1.0),
    mkTrade('4', 'FX:EURUSD', 'London Open', '-1.0 SD (1.0620)', 1.5),
    mkTrade('5', 'FX:EURUSD', 'London Open', '-1.0 SD (1.0630)', 1.5),
    mkTrade('6', 'FX:EURUSD', 'London Open', '-2.0 SD (1.0680)', -1.0),
  ];

  const matrix = computePerformanceMatrix(trades);
  assert.equal(matrix.cells.length, 2);

  const us100 = matrix.cells.find((c) => c.symbol === 'CAPITALCOM:US100' && c.killzone === 'NY AM');
  assert.ok(us100);
  assert.equal(us100.tradesCount, 3);
  assert.equal(us100.wins, 2);
  assert.equal(us100.netR, 3.4);
  assert.equal(us100.profitFactor, 4.4);
  assert.equal(us100.recommendedSd, '-2.0 SD');

  const eurusd = matrix.cells.find((c) => c.symbol === 'FX:EURUSD' && c.killzone === 'London');
  assert.ok(eurusd);
  assert.equal(eurusd.recommendedSd, '-1.0 SD');
});

test('computeAssetSpecificScannerAdjustment applies bounded positive/negative delta', () => {
  const trades: TradeRecord[] = [
    mkTrade('1', 'DERIV:VOLATILITY_75_INDEX', '24/7 Synthetic', '-2.0 SD', 3.0),
    mkTrade('2', 'DERIV:VOLATILITY_75_INDEX', '24/7 Synthetic', '-2.0 SD', 2.5),
    mkTrade('3', 'DERIV:VOLATILITY_75_INDEX', '24/7 Synthetic', '-2.0 SD', 2.0),
    mkTrade('4', 'OANDA:XAUUSD', 'NY PM', '-1.0 SD', -1.0),
    mkTrade('5', 'OANDA:XAUUSD', 'NY PM', '-1.0 SD', -1.0),
    mkTrade('6', 'OANDA:XAUUSD', 'NY PM', '-1.0 SD', -1.0),
  ];
  const matrix = computePerformanceMatrix(trades);

  const v75Adj = computeAssetSpecificScannerAdjustment({
    matrix,
    symbol: 'DERIV:VOLATILITY_75_INDEX',
    killzone: '24/7 Synthetic',
    targetSd: '-2.0 SD',
  });
  assert.ok(v75Adj.delta > 0);
  assert.ok(v75Adj.delta <= 0.75);
  assert.equal(v75Adj.recommendedSd, '-2.0 SD');

  const xauAdj = computeAssetSpecificScannerAdjustment({
    matrix,
    symbol: 'OANDA:XAUUSD',
    killzone: 'NY PM',
  });
  assert.ok(xauAdj.delta < 0);
  assert.ok(xauAdj.delta >= -0.75);
});
