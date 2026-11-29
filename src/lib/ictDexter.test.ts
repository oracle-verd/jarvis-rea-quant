import test from 'node:test';
import assert from 'node:assert/strict';
import {
  analyzeIct2022Setup,
  calculateDexterLabProjections,
  SAMPLE_EURUSD_BULLISH_CANDLES,
  SAMPLE_NQ_BEARISH_CANDLES,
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
