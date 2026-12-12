import test from 'node:test';
import assert from 'node:assert/strict';
import type { TradeRecord } from './learningJournal.ts';
import {
  defaultPropRulesForWorkspace,
  evaluatePropCompliance,
  evaluatePropEntryGate,
  isWeekendHoldWindow,
} from './propCompliance.ts';

function mkTrade(id: string, date: string, rMultiple: number, symbol = 'CAPITALCOM:US100'): TradeRecord {
  return {
    id,
    createdAtUtc: `${date}T14:30:00.000Z`,
    symbol,
    sessionKillzone: 'NY AM (08:30-11:00 EST)',
    htfBias: 'BULLISH',
    ictStages: { sweep: true, displacement: true, mss: true, fvgOte: true },
    sdAnchorHigh: 21000,
    sdAnchorLow: 20950,
    sdTargetLevel: '-2.0 SD (21100)',
    entryPrice: 20975,
    stopLoss: 20945,
    takeProfit: 21095,
    actualExit: rMultiple > 0 ? 21095 : 20945,
    rMultiple,
    processFollowed: true,
    quadrant: rMultiple > 0 ? 'GOOD_PROCESS_WIN' : 'GOOD_PROCESS_LOSS',
    failureTags: [],
    notes: 'Test trade',
  };
}

test('HWM trailing drawdown rises with peak equity and detects breach', () => {
  const rules = defaultPropRulesForWorkspace('prop-100k', 100_000);
  // 1% risk = $1,000 per R. +6R win -> peak = $106,000 -> 5% floor = $100,700.
  const trades = [
    mkTrade('t1', '2026-12-01', 6.0),
    mkTrade('t2', '2026-12-02', -5.5),
  ];
  // Equity = 100,000 + 6,000 - 5,500 = 100,500 (below 100,700 trailing floor!)
  const report = evaluatePropCompliance({
    startingCapitalUsd: 100_000,
    maxRiskPct: 1.0,
    currentEquityUsd: 100_500,
    trades,
    rules,
  });

  assert.equal(report.peakEquityUsd, 106_000);
  assert.equal(report.trailingFloorUsd, 100_700);
  assert.equal(report.trailingBreached, true);
  assert.equal(report.maxTotalBreached, false);
  assert.equal(report.status, 'BREACHED');
});

test('best-day consistency rule flags single-day concentration above cap', () => {
  const rules = defaultPropRulesForWorkspace('prop-100k', 100_000);
  const trades = [
    mkTrade('t1', '2026-12-01', 5.0), // $5,000
    mkTrade('t2', '2026-12-02', 1.0), // $1,000 -> total $6,000 -> best day = 83.3% > 35%
  ];
  const report = evaluatePropCompliance({
    startingCapitalUsd: 100_000,
    maxRiskPct: 1.0,
    currentEquityUsd: 106_000,
    trades,
    rules,
  });

  assert.equal(report.consistencyWarning, true);
  assert.ok(report.bestDaySharePct > 80);
  assert.equal(report.profitTargetProgressPct, 75);
  assert.equal(report.status, 'WARNING');
});

test('weekend hold lock blocks US100 on Saturday UTC while allowing 24/7 V75', () => {
  const rules = defaultPropRulesForWorkspace('prop-100k', 100_000);
  const saturdayUtc = new Date('2026-12-05T15:00:00.000Z');
  assert.equal(isWeekendHoldWindow(saturdayUtc), true);

  const report = evaluatePropCompliance({
    startingCapitalUsd: 100_000,
    maxRiskPct: 1.0,
    currentEquityUsd: 101_000,
    trades: [mkTrade('t1', '2026-12-04', 1.0)],
    rules,
    nowUtc: saturdayUtc,
  });

  const us100Gate = evaluatePropEntryGate({
    report,
    rules,
    symbol: 'CAPITALCOM:US100',
    nowUtc: saturdayUtc,
  });
  assert.equal(us100Gate.allowed, false);
  assert.match(us100Gate.reasons[0], /Weekend Hold/i);

  const v75Gate = evaluatePropEntryGate({
    report,
    rules,
    symbol: 'DERIV:VOLATILITY_75_INDEX',
    nowUtc: saturdayUtc,
  });
  assert.equal(v75Gate.allowed, true);
});
