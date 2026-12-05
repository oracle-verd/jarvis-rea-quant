import test from 'node:test';
import assert from 'node:assert/strict';
import {
  classifyQuadrant,
  computeJournalStats,
  evaluateWeightUpdateGate,
  type TradeRecord,
} from './learningJournal.ts';

test('classifyQuadrant separates process from outcome', () => {
  assert.equal(classifyQuadrant(true, 2.5), 'GOOD_PROCESS_WIN');
  assert.equal(classifyQuadrant(true, -1.0), 'GOOD_PROCESS_LOSS');
  assert.equal(classifyQuadrant(false, 1.5), 'BAD_PROCESS_WIN');
  assert.equal(classifyQuadrant(false, -1.0), 'BAD_PROCESS_LOSS');
});

test('sample-size gate blocks rule weight updates under minimum threshold', () => {
  const blocked = evaluateWeightUpdateGate({
    ruleKey: 'ny_am_fvg_weight',
    currentWeight: 1.0,
    proposedDelta: -0.2,
    evidenceSampleCount: 5,
    minSamplesRequired: 20,
    rationale: 'Too few trades',
  });
  assert.equal(blocked.status, 'GATED_PENDING_SAMPLES');
  assert.equal(blocked.weight, 1.0);

  const applied = evaluateWeightUpdateGate({
    ruleKey: 'ny_am_fvg_weight',
    currentWeight: 1.0,
    proposedDelta: 0.15,
    evidenceSampleCount: 22,
    minSamplesRequired: 20,
    rationale: 'Validated over 22 out-of-sample trades',
  });
  assert.equal(applied.status, 'APPLIED');
  assert.equal(applied.weight, 1.15);
});

test('computeJournalStats aggregates expectancy and adherence accurately', () => {
  const trades: TradeRecord[] = [
    {
      id: '1',
      createdAtUtc: '2026-11-27T12:00:00Z',
      symbol: 'NQ1!',
      sessionKillzone: 'NY AM',
      htfBias: 'BEARISH',
      ictStages: { sweep: true, displacement: true, mss: true, fvgOte: true },
      sdAnchorHigh: 21450,
      sdAnchorLow: 21380,
      sdTargetLevel: '-2.0 SD',
      entryPrice: 21425,
      stopLoss: 21452,
      takeProfit: 21240,
      actualExit: 21240,
      rMultiple: 2.5,
      processFollowed: true,
      quadrant: 'GOOD_PROCESS_WIN',
      failureTags: [],
      notes: 'Clean NY AM execution.',
    },
    {
      id: '2',
      createdAtUtc: '2026-11-27T13:00:00Z',
      symbol: 'NQ1!',
      sessionKillzone: 'NY Lunch',
      htfBias: 'BEARISH',
      ictStages: { sweep: false, displacement: true, mss: false, fvgOte: false },
      sdAnchorHigh: 21450,
      sdAnchorLow: 21380,
      sdTargetLevel: '-2.0 SD',
      entryPrice: 21410,
      stopLoss: 21430,
      takeProfit: 21370,
      actualExit: 21430,
      rMultiple: -1.0,
      processFollowed: false,
      quadrant: 'BAD_PROCESS_LOSS',
      failureTags: ['NO_LIQUIDITY_SWEEP', 'NO_MSS_CONFIRMATION'],
      notes: 'Entered during lunch without MSS.',
    },
  ];
  const stats = computeJournalStats(trades);
  assert.equal(stats.totalTrades, 2);
  assert.equal(stats.winRatePct, 50);
  assert.equal(stats.processAdherencePct, 50);
  assert.equal(stats.expectancyR, 0.75);
  assert.equal(stats.failureTagCounts.NO_LIQUIDITY_SWEEP, 1);
});
