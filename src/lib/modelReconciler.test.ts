import assert from 'node:assert/strict';
import test from 'node:test';
import { type IctSetupAnalysis } from './ictDexter.ts';
import { formatDexterLabContextForPrompt, reconcileSection10AndDexterLab } from './modelReconciler.ts';

function buildSample5mSell(): IctSetupAnalysis {
  return {
    ok: true,
    symbol: 'WELTRADE:PlusX-1',
    timeframe: '5M',
    sessionKillzone: 'NY AM Killzone',
    htfBias: 'BEARISH',
    ltfBias: 'BEARISH',
    verdict: 'BEARISH',
    ictStages: {
      liquiditySweep: true,
      displacement: true,
      mss: true,
      fvgOte: true,
    },
    sweep: null,
    mss: { confirmed: true, brokenLevel: 86120, breakIndex: 30, timestamp: '2026-12-08T14:00:00Z' },
    activeFvg: null,
    dexterlabSd: {
      bias: 'BEARISH',
      anchorHigh: 86392.4,
      anchorLow: 85958,
      legRange: 434.4,
      equilibrium50: 86175.2,
      ote62: 86227.3,
      ote705: 86260.04,
      ote79: 86301.1,
      sdNeg1_0: 85532,
      sdNeg1_5: 85318.5,
      sdNeg2_0: 85105,
      sdNeg2_5: 84891.5,
      sdNeg4_0: 84251,
    },
    executionPlan: {
      entry: 86104.5,
      stopLoss: 86392.4,
      tp1Neg1_0Sd: 85532,
      tp2Neg2_0Sd: 85105,
      tp2ExtNeg2_5Sd: 84891.5,
      runnerNeg4_0Sd: 84251,
      rrTp1: 1.99,
      rrTp2: 3.47,
      rrRunner: 6.44,
    },
    confluenceScore: 8,
    invalidation: 'Close above 86392.4',
  };
}

test('reconcileSection10AndDexterLab flags TIMEFRAME_CONFLICT_STANDBY when Section 10 calls BUY vs 5M DexterLab SELL', () => {
  const result = reconcileSection10AndDexterLab({
    symbol: 'WELTRADE:PlusX-1',
    section10: {
      operationalStatus: 'EXECUTE MARKET BUY',
      parsedLevels: {
        scenario: '1M OB Reversal Bounce',
        bias: 'BULLISH',
        ipdaPhase: 'Repricing',
        poiZone: '1M OB 86110',
        entryPrice: 86136,
        stopLoss: 86095,
        tp1: 86188,
        tp2: 86220,
        tp3: 86313,
        confluenceScore: 7,
        invalidationRule: 'Below 86095',
        narrativeSummary: '1M Bullish Order Block bounce.',
      },
    },
    dexterAnalysis: buildSample5mSell(),
  });

  assert.equal(result.status, 'TIMEFRAME_CONFLICT_STANDBY');
  assert.equal(result.effectiveAction, 'NO_TRADE_WAIT');
  assert.equal(result.conflictSeverity, 'HIGH');
  assert.equal(result.section10Direction, 'BUY');
  assert.equal(result.dexterDirection, 'SELL');
  assert.ok(result.conditionalTriggers.some((t) => t.includes('86104.5') && t.includes('86260.04')));
  assert.ok(result.conditionalTriggers.some((t) => t.includes('86392.4')));
});

test('reconcileSection10AndDexterLab flags ALIGNED_EXECUTION when both models agree on SELL', () => {
  const result = reconcileSection10AndDexterLab({
    symbol: 'WELTRADE:PlusX-1',
    section10: {
      operationalStatus: 'EXECUTE MARKET SELL',
      parsedLevels: {
        scenario: '5M/1M Bearish Distribution',
        bias: 'BEARISH',
        ipdaPhase: 'Distribution',
        poiZone: '5M FVG CE 86104.5',
        entryPrice: 86108,
        stopLoss: 86392.4,
        tp1: 85532,
        tp2: 85105,
        tp3: 84891.5,
        confluenceScore: 9,
        invalidationRule: 'Body close above 86392.4',
        narrativeSummary: 'Aligned bearish continuation.',
      },
    },
    dexterAnalysis: buildSample5mSell(),
  });

  assert.equal(result.status, 'ALIGNED_EXECUTION');
  assert.equal(result.effectiveAction, 'EXECUTE_WITH_GUARDRAIL');
  assert.equal(result.conflictSeverity, 'NONE');
});

test('formatDexterLabContextForPrompt includes 5M levels and reconciliation instructions', () => {
  const promptText = formatDexterLabContextForPrompt(buildSample5mSell());
  assert.ok(promptText.includes('86104.5'));
  assert.ok(promptText.includes('86392.4'));
  assert.ok(promptText.includes('85532'));
  assert.ok(promptText.includes('CROSS-MODEL RECONCILIATION MANDATE'));
});
