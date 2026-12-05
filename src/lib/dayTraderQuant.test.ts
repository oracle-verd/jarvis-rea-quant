import test from 'node:test';
import assert from 'node:assert/strict';
import {
  deriveQuantBracketFromSetup,
  evaluateDayTraderBudgetAndRisk,
  runUniversalTimeMachineSimulation,
} from './dayTraderQuant.ts';
import {
  analyzeIct2022Setup,
  SAMPLE_EURUSD_BULLISH_CANDLES,
  SAMPLE_NQ_BEARISH_CANDLES,
} from './ictDexter.ts';

test('runUniversalTimeMachineSimulation is deterministic with seed=19 and sums outcome shares to 100%', () => {
  const first = runUniversalTimeMachineSimulation({
    candles: SAMPLE_NQ_BEARISH_CANDLES,
    symbol: 'CAPITALCOM:US100',
    timeframe: '5M',
    direction: 'BEARISH',
    entry: 21420,
    stop: 21460,
    target: 21340,
    replays: 1000,
    barsPerPath: 24,
    seed: 19,
    precision: 2,
  });

  const second = runUniversalTimeMachineSimulation({
    candles: SAMPLE_NQ_BEARISH_CANDLES,
    symbol: 'CAPITALCOM:US100',
    timeframe: '5M',
    direction: 'BEARISH',
    entry: 21420,
    stop: 21460,
    target: 21340,
    replays: 1000,
    barsPerPath: 24,
    seed: 19,
    precision: 2,
  });

  assert.equal(first.ok, true);
  assert.equal(first.seed, 19);
  assert.equal(first.replays, 1000);
  assert.equal(first.targetR, 2);
  assert.equal(first.breakEvenNeedPct, 33.3);
  assert.equal(first.targetFirstPct, second.targetFirstPct);
  assert.equal(first.stopFirstPct, second.stopFirstPct);
  assert.equal(first.averageR, second.averageR);

  const sumPct = Number((first.targetFirstPct + first.stopFirstPct + first.neitherPct).toFixed(1));
  assert.ok(sumPct >= 99.8 && sumPct <= 100.2, `Expected ~100%, got ${sumPct}`);
  assert.ok(first.p05Close <= first.medianClose);
  assert.ok(first.medianClose <= first.p95Close);
});

test('runUniversalTimeMachineSimulation blocks wrong-side stop/target orientation and insufficient bars', () => {
  const wrongSide = runUniversalTimeMachineSimulation({
    candles: SAMPLE_EURUSD_BULLISH_CANDLES,
    symbol: 'FX:EURUSD',
    timeframe: '5M',
    direction: 'BULLISH',
    entry: 1.055,
    stop: 1.058, // Invalid: stop above entry on BULLISH
    target: 1.06,
    precision: 4,
  });
  assert.equal(wrongSide.ok, false);
  assert.match(wrongSide.verdict, /wrong side of Entry/i);

  const tooShort = runUniversalTimeMachineSimulation({
    candles: SAMPLE_NQ_BEARISH_CANDLES.slice(0, 5),
    symbol: 'NQ1!',
    timeframe: '5M',
    entry: 21420,
    stop: 21460,
    target: 21340,
  });
  assert.equal(tooShort.ok, false);
});

test('evaluateDayTraderBudgetAndRisk enforces <= 1.00% hard risk cap, sizing, and PASS/BLOCK verdicts', () => {
  const passRes = evaluateDayTraderBudgetAndRisk({
    symbol: 'NASDAQ:NVDA',
    direction: 'BULLISH',
    entry: 120,
    stopLoss: 118,
    takeProfit: 126,
    accountBudgetUsd: 5000,
    maxRiskPct: 1.0,
  });

  assert.equal(passRes.ok, true);
  assert.equal(passRes.verdict, 'PASS');
  // Max loss = $50, riskPerUnit = $2 -> 25 shares ($3000 notional <= 75% cap $3750)
  assert.equal(passRes.recommendedUnits, 25);
  assert.equal(passRes.worstCaseLossUsd, 50);
  assert.equal(passRes.rewardToRisk, 3);
  assert.equal(passRes.limitingFactor, 'MAX_LOSS');

  // Risk cap clamped to 1.0% even if caller passes higher, and R:R < minRewardRisk blocks
  const lowRrBlock = evaluateDayTraderBudgetAndRisk({
    symbol: 'NASDAQ:NVDA',
    direction: 'BULLISH',
    entry: 120,
    stopLoss: 115,
    takeProfit: 122, // 0.4R < 1.0 minRewardRisk
    accountBudgetUsd: 5000,
    maxRiskPct: 5.0,
  });
  assert.equal(lowRrBlock.maxRiskPct, 1.0);
  assert.equal(lowRrBlock.verdict, 'BLOCK');
  assert.ok(lowRrBlock.reasons.some((r) => r.includes('min_reward_risk')));

  // Fractional support for Deriv synthetic high-price indices like V75
  const v75Pass = evaluateDayTraderBudgetAndRisk({
    symbol: 'DERIV:VOLATILITY_75_INDEX',
    direction: 'BEARISH',
    entry: 86650,
    stopLoss: 86820,
    takeProfit: 86000,
    accountBudgetUsd: 5000,
    maxRiskPct: 1.0,
  });
  assert.equal(v75Pass.verdict, 'PASS');
  assert.ok(v75Pass.recommendedUnits > 0);
  assert.ok(v75Pass.worstCaseLossUsd <= 50.5);
});

test('deriveQuantBracketFromSetup falls back cleanly to dealing-range bracket when ICT executionPlan is null', () => {
  const bracket = deriveQuantBracketFromSetup({
    candles: SAMPLE_NQ_BEARISH_CANDLES,
    analysis: null,
    precision: 2,
  });
  assert.ok(bracket !== null);
  assert.equal(bracket.source, 'DEALING_RANGE_REFERENCE');
  if (bracket.direction === 'BEARISH') {
    assert.ok(bracket.stopLoss > bracket.entry);
    assert.ok(bracket.takeProfit < bracket.entry);
  } else {
    assert.ok(bracket.stopLoss < bracket.entry);
    assert.ok(bracket.takeProfit > bracket.entry);
  }
});

test('deriveQuantBracketFromSetup preserves BULLISH executionPlan geometry when verdict is NO_TRADE_WAIT', () => {
  // Bullish EURUSD SSL sweep analyzed with opposing BEARISH HTF bias -> verdict is NO_TRADE_WAIT,
  // while executionPlan remains bullish (stopLoss < entry < tp2Neg2_0Sd).
  const mismatchAnalysis = analyzeIct2022Setup({
    candles: SAMPLE_EURUSD_BULLISH_CANDLES,
    symbol: 'FX:EURUSD',
    timeframe: '5M',
    sessionKillzone: 'London Open',
    htfBias: 'BEARISH',
    precision: 4,
  });

  assert.equal(mismatchAnalysis.verdict, 'NO_TRADE_WAIT');
  assert.equal(mismatchAnalysis.ltfBias, 'BULLISH');
  assert.ok(mismatchAnalysis.executionPlan !== null);
  assert.ok(mismatchAnalysis.executionPlan.stopLoss < mismatchAnalysis.executionPlan.entry);
  assert.ok(mismatchAnalysis.executionPlan.tp2Neg2_0Sd > mismatchAnalysis.executionPlan.entry);

  const bracket = deriveQuantBracketFromSetup({
    candles: SAMPLE_EURUSD_BULLISH_CANDLES,
    analysis: mismatchAnalysis,
    precision: 4,
  });
  assert.ok(bracket !== null);
  assert.equal(bracket.direction, 'BULLISH');
  assert.equal(bracket.source, 'DEALING_RANGE_REFERENCE');
  assert.match(bracket.label, /LTF BULLISH Sweep Bracket/i);

  const riskGate = evaluateDayTraderBudgetAndRisk({
    symbol: 'FX:EURUSD',
    direction: bracket.direction,
    entry: bracket.entry,
    stopLoss: bracket.stopLoss,
    takeProfit: bracket.takeProfit,
    accountBudgetUsd: 10000,
  });
  assert.equal(riskGate.verdict, 'PASS');

  const sim = runUniversalTimeMachineSimulation({
    candles: SAMPLE_EURUSD_BULLISH_CANDLES,
    symbol: 'FX:EURUSD',
    timeframe: '5M',
    direction: bracket.direction,
    entry: bracket.entry,
    stop: bracket.stopLoss,
    target: bracket.takeProfit,
    replays: 500,
    precision: 4,
  });
  assert.equal(sim.ok, true);
});

