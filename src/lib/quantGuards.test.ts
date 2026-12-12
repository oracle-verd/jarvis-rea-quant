import assert from 'node:assert/strict';
import test from 'node:test';
import {
  evaluateAutonomousCandidateGate,
  evaluateCorrelatedExposure,
  getCorrelationCluster,
} from './quantGuards.ts';

test('getCorrelationCluster separates USD indices, EUR/GBP FX, Metals, Crypto, Deriv & Weltrade', () => {
  assert.equal(getCorrelationCluster('CAPITALCOM:US100'), 'USD_INDICES');
  assert.equal(getCorrelationCluster('CAPITALCOM:US500'), 'USD_INDICES');
  assert.equal(getCorrelationCluster('FX:EURUSD'), 'EUR_GBP_FX');
  assert.equal(getCorrelationCluster('FX:GBPUSD'), 'EUR_GBP_FX');
  assert.equal(getCorrelationCluster('CAPITALCOM:DXY'), 'EUR_GBP_FX');
  assert.equal(getCorrelationCluster('OANDA:XAUUSD'), 'METALS_DOLLAR');
  assert.equal(getCorrelationCluster('DERIV:VOLATILITY_75_INDEX'), 'DERIV_SYNTHETICS');
  assert.equal(getCorrelationCluster('WELTRADE:PlusX-1'), 'WELTRADE_SYNTHETICS');
});

test('evaluateCorrelatedExposure enforces SINGLE_PER_CLUSTER and SPLIT_RISK modes cleanly', () => {
  const openPositions = [
    { id: 'p1', symbol: 'CAPITALCOM:US100', side: 'LONG' as const, riskPct: 1.0, beMoved: false },
  ];

  const blocked = evaluateCorrelatedExposure({
    candidateSymbol: 'CAPITALCOM:US500',
    candidateSide: 'LONG',
    openPositions,
    maxRiskPct: 1.0,
    mode: 'SINGLE_PER_CLUSTER',
  });
  assert.equal(blocked.allowed, false);
  assert.equal(blocked.adjustedRiskPct, 0);

  // If US100 is already BE shielded, active risk is 0% so US500 is allowed
  const afterBe = evaluateCorrelatedExposure({
    candidateSymbol: 'CAPITALCOM:US500',
    candidateSide: 'LONG',
    openPositions: [{ ...openPositions[0], beMoved: true }],
    maxRiskPct: 1.0,
    mode: 'SINGLE_PER_CLUSTER',
  });
  assert.equal(afterBe.allowed, true);
  assert.equal(afterBe.adjustedRiskPct, 1.0);

  // Split risk allows 0.50% when active trade took 0.50%
  const split = evaluateCorrelatedExposure({
    candidateSymbol: 'CAPITALCOM:US500',
    candidateSide: 'LONG',
    openPositions: [{ id: 'p2', symbol: 'CAPITALCOM:US100', side: 'LONG', riskPct: 0.5, beMoved: false }],
    maxRiskPct: 1.0,
    mode: 'SPLIT_RISK',
  });
  assert.equal(split.allowed, true);
  assert.equal(split.adjustedRiskPct, 0.5);
});

test('evaluateAutonomousCandidateGate blocks model conflict and red-folder blackout windows', () => {
  const blocked = evaluateAutonomousCandidateGate({
    candidateSymbol: 'FX:EURUSD',
    candidateSide: 'LONG',
    openPositions: [],
    maxRiskPct: 1.0,
    macroPauseEnabled: true,
    macroBlackout: {
      symbol: 'FX:EURUSD',
      phase: 'ACTIVE_BLACKOUT',
      inBlackout: true,
      preWindowMinutes: 20,
      postWindowMinutes: 15,
      affectedCurrencies: ['EUR', 'USD'],
      activeEvents: [],
      nextHighImpactEvent: null,
      minutesUntilNext: -2,
      countdownText: 'BLACKOUT',
      reason: 'CPI release inside blackout window',
    },
    reconciliation: {
      symbol: 'FX:EURUSD',
      status: 'TIMEFRAME_CONFLICT_STANDBY',
      conflictSeverity: 'HIGH',
      effectiveAction: 'NO_TRADE_WAIT',
      headline: 'TIMEFRAME CONFLICT — STANDBY',
      badgeLabel: 'CONFLICT',
      section10Direction: 'BUY',
      dexterDirection: 'SELL',
      section10Summary: '',
      dexterSummary: '',
      acknowledgmentNote: '',
      conditionalTriggers: [],
      sharedInvalidationNote: '',
    },
  });

  assert.equal(blocked.allowed, false);
  assert.ok(blocked.blockedBy.includes('MACRO_BLACKOUT'));
  assert.ok(blocked.blockedBy.includes('MODEL_CONFLICT'));
});
