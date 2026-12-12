import assert from 'node:assert/strict';
import test from 'node:test';
import { type Candle } from './ictDexter.ts';
import {
  analyzeCoupled15m5m1m,
  analyzeFourHourPo3,
  buildSampleCoupledStack,
} from './ictPo3MtfEngine.ts';
import { computeSdOverlayGeometry } from './sdOverlayGeometry.ts';
import { buildUnifiedIctSynthesis } from './unifiedIctSynthesis.ts';

test('analyzeFourHourPo3 detects Bearish OHLC C2 sweep of C1 high + inside body closure + SD targets', () => {
  const stack = buildSampleCoupledStack('NQ');
  const po3 = analyzeFourHourPo3({
    candles4h: stack.candles4h,
    livePrice: 21398.0,
    precision: 2,
  });

  assert.equal(po3.ok, true);
  assert.equal(po3.bias, 'BEARISH');
  assert.equal(po3.profile, 'OHLC_BEARISH');
  assert.equal(po3.c2SweptC1Side, 'SWEPT_C1_HIGH');
  assert.equal(po3.c2ClosedInsideC1, true);
  assert.equal(po3.activeCandleRole, 'C3_EXPANSION');
  assert.equal(po3.current4hOpen, 21406.0);
  assert.ok(po3.dexterSd4h !== null);
  assert.ok(po3.dexterSd4h.sdNeg1_5 < po3.dexterSd4h.sdNeg1_0);
  assert.ok(po3.dexterSd4h.sdNeg2_0 < po3.dexterSd4h.sdNeg1_5);
  assert.ok(po3.dexterSd4h.sdNeg2_5 < po3.dexterSd4h.sdNeg2_0);
  assert.ok(po3.dexterSd4h.sdNeg4_0 < po3.dexterSd4h.sdNeg2_5);
  assert.equal(po3.exhaustedAtTerminus, false);
});

test('analyzeFourHourPo3 detects Bullish OLHC C2 sweep of C1 low + inside body closure + SD ladder', () => {
  const stack = buildSampleCoupledStack('EURUSD');
  const po3 = analyzeFourHourPo3({
    candles4h: stack.candles4h,
    livePrice: 1.0562,
    precision: 4,
  });

  assert.equal(po3.ok, true);
  assert.equal(po3.bias, 'BULLISH');
  assert.equal(po3.profile, 'OLHC_BULLISH');
  assert.equal(po3.c2SweptC1Side, 'SWEPT_C1_LOW');
  assert.equal(po3.c2ClosedInsideC1, true);
  assert.ok(po3.dexterSd4h !== null);
  assert.ok(po3.dexterSd4h.sdNeg1_5 > po3.dexterSd4h.sdNeg1_0);
  assert.ok(po3.dexterSd4h.sdNeg2_0 > po3.dexterSd4h.sdNeg1_5);
  assert.ok(po3.dexterSd4h.sdNeg4_0 > po3.dexterSd4h.sdNeg2_5);
});

test('analyzeFourHourPo3 flags exhaustion when price already swept past -2.5 SD terminus', () => {
  const stack = buildSampleCoupledStack('NQ');
  const po3 = analyzeFourHourPo3({
    candles4h: stack.candles4h,
    livePrice: 21150.0,
    precision: 2,
  });

  assert.equal(po3.exhaustedAtTerminus, true);
  assert.equal(po3.currentSdZone, 'EXHAUSTION_BEYOND_2_5_SD');
  assert.ok(po3.missingRules.some((m) => m.includes('-2.5 SD')));
});

test('analyzeCoupled15m5m1m achieves FULL_TRIPLE_ALIGNMENT on aligned NQ bearish stack with valid R:R', () => {
  const stack = buildSampleCoupledStack('NQ');
  const coupled = analyzeCoupled15m5m1m({
    symbol: 'NQ1!',
    candles15m: stack.candles15m,
    candles5m: stack.candles5m,
    candles1m: stack.candles1m,
    candles4h: stack.candles4h,
    htfDailyBias: 'BEARISH',
    slBuffer: 0.5,
    precision: 2,
    sessionKillzone: 'NY AM Silver Bullet',
  });

  assert.equal(coupled.ok, true);
  assert.equal(coupled.bias, 'BEARISH');
  assert.equal(coupled.alignmentState, 'FULL_TRIPLE_ALIGNMENT');
  assert.equal(coupled.tf15m.bias, 'BEARISH');
  assert.equal(coupled.tf5m.bias, 'BEARISH');
  assert.equal(coupled.tf1m.bias, 'BEARISH');
  assert.equal(coupled.ict2022Checklist.oneMinMssAndBodyCisd, true);
  assert.equal(coupled.ict2022Checklist.fourHourPo3Aligned, true);
  assert.ok(coupled.executionPlan !== null);
  assert.ok(coupled.executionPlan.stopLoss > coupled.executionPlan.entry);
  assert.ok(coupled.executionPlan.tp1Neg1_0Sd < coupled.executionPlan.entry);
  assert.ok(coupled.executionPlan.tp1bNeg1_5Sd < coupled.executionPlan.tp1Neg1_0Sd);
  assert.ok(coupled.executionPlan.tp2Neg2_0Sd < coupled.executionPlan.tp1bNeg1_5Sd);
  assert.ok(coupled.executionPlan.rrTp2 >= 1.5);
});

test('analyzeCoupled15m5m1m achieves FULL_TRIPLE_ALIGNMENT on aligned EURUSD bullish stack', () => {
  const stack = buildSampleCoupledStack('EURUSD');
  const coupled = analyzeCoupled15m5m1m({
    symbol: 'EURUSD',
    candles15m: stack.candles15m,
    candles5m: stack.candles5m,
    candles1m: stack.candles1m,
    candles4h: stack.candles4h,
    htfDailyBias: 'BULLISH',
    slBuffer: 0.0002,
    precision: 4,
    sessionKillzone: 'NY AM Killzone',
  });

  assert.equal(coupled.ok, true);
  assert.equal(coupled.bias, 'BULLISH');
  assert.equal(coupled.alignmentState, 'FULL_TRIPLE_ALIGNMENT');
  assert.ok(coupled.executionPlan !== null);
  assert.ok(coupled.executionPlan.stopLoss < coupled.executionPlan.entry);
  assert.ok(coupled.executionPlan.tp2Neg2_0Sd > coupled.executionPlan.tp1Neg1_0Sd);
});

test('analyzeCoupled15m5m1m refuses to bluff when 15M/4H bearish oppose 1M bullish micro bounce', () => {
  const nq = buildSampleCoupledStack('NQ');
  const eurusdScaledAsBull1m: Candle[] = buildSampleCoupledStack('EURUSD').candles1m.map((c) => ({
    timestamp: c.timestamp,
    open: Number((21380 + (c.open - 1.053) * 10000).toFixed(2)),
    high: Number((21380 + (c.high - 1.053) * 10000).toFixed(2)),
    low: Number((21380 + (c.low - 1.053) * 10000).toFixed(2)),
    close: Number((21380 + (c.close - 1.053) * 10000).toFixed(2)),
  }));

  const coupled = analyzeCoupled15m5m1m({
    symbol: 'NQ1!',
    candles15m: nq.candles15m,
    candles5m: nq.candles5m,
    candles1m: eurusdScaledAsBull1m,
    candles4h: nq.candles4h,
    htfDailyBias: 'BEARISH',
    precision: 2,
  });

  assert.equal(coupled.alignmentState, 'CONFLICT_NO_BLUFF');
  assert.equal(coupled.bias, 'NO_TRADE_WAIT');
  assert.equal(coupled.actionState, 'WAIT');
  assert.ok(coupled.conflictReasons.length > 0);
  if (coupled.executionPlan) {
    assert.ok(coupled.executionPlan.rrTp1 > 0);
    assert.ok(coupled.executionPlan.rrTp2 > 0);
    assert.ok(
      coupled.executionPlan.stopLoss > coupled.executionPlan.entry
        ? coupled.invalidation.includes('above')
        : coupled.invalidation.includes('below'),
    );
  }
});

test('computeSdOverlayGeometry renders 4H Open and -1.5 SD alongside -1/-2/-2.5/-4 SD', () => {
  const nq = buildSampleCoupledStack('NQ');
  const geom = computeSdOverlayGeometry({
    candles: nq.candles5m,
    analysis: {
      ok: true,
      symbol: 'NQ1!',
      timeframe: '5M',
      sessionKillzone: 'NY AM',
      htfBias: 'BEARISH',
      ltfBias: 'BEARISH',
      verdict: 'BEARISH',
      ictStages: { liquiditySweep: true, displacement: true, mss: true, fvgOte: true },
      sweep: null,
      mss: { confirmed: true, brokenLevel: 21410, breakIndex: 6, timestamp: null },
      activeFvg: null,
      dexterlabSd: {
        bias: 'BEARISH',
        anchorHigh: 21456.5,
        anchorLow: 21380.0,
        legRange: 76.5,
        equilibrium50: 21418.25,
        ote62: 21427.43,
        ote705: 21433.93,
        ote79: 21440.44,
        sdNeg1_0: 21303.5,
        sdNeg1_5: 21265.25,
        sdNeg2_0: 21227.0,
        sdNeg2_5: 21188.75,
        sdNeg4_0: 21074.0,
      },
      executionPlan: {
        entry: 21421,
        stopLoss: 21457,
        tp1Neg1_0Sd: 21303.5,
        tp2Neg2_0Sd: 21227,
        tp2ExtNeg2_5Sd: 21188.75,
        runnerNeg4_0Sd: 21074,
        rrTp1: 3.26,
        rrTp2: 5.39,
        rrRunner: 9.64,
      },
      confluenceScore: 9,
      invalidation: 'Above 21457',
    },
    fourHourOpen: 21406.0,
    precision: 2,
  });

  const ids = [...geom.visibleLines.map((l) => l.id), ...geom.clippedLevels.map((c) => c.id)];
  assert.ok(ids.includes('4h_open'));
  assert.ok(ids.includes('sd15'));
  assert.ok(ids.includes('sd1'));
  assert.ok(ids.includes('sd2'));
});

test('buildUnifiedIctSynthesis incorporates 4H PO3 and 15M->5M->1M Alignment votes', () => {
  const nq = buildSampleCoupledStack('NQ');
  const po3 = analyzeFourHourPo3({ candles4h: nq.candles4h, livePrice: 21398, precision: 2 });
  const coupled = analyzeCoupled15m5m1m({
    symbol: 'CAPITALCOM:US100',
    candles15m: nq.candles15m,
    candles5m: nq.candles5m,
    candles1m: nq.candles1m,
    candles4h: nq.candles4h,
    fourHourPo3: po3,
    precision: 2,
  });

  const report = buildUnifiedIctSynthesis({
    symbol: 'CAPITALCOM:US100',
    livePrice: 21398,
    precision: 2,
    fourHourPo3: po3,
    coupledMtf: coupled,
  });

  assert.ok(report.engineVotes.some((v) => v.moduleName === 'DexterLab 4H Candlestick PO3'));
  assert.ok(report.engineVotes.some((v) => v.moduleName === '15M → 5M → 1M ICT 2022 Alignment'));
  assert.equal(report.fourHourPo3?.profile, 'OHLC_BEARISH');
});
