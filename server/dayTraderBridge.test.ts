import test from 'node:test';
import assert from 'node:assert/strict';
import {
  evaluateUnifiedDayTraderSuite,
  getDayTraderSkillStatus,
} from './dayTraderBridge.ts';
import { SAMPLE_NQ_BEARISH_CANDLES } from '../src/lib/ictDexter.ts';

test('getDayTraderSkillStatus confirms all 11 day-trader-skill folders and Python 3 runtime are synced', async () => {
  const status = await getDayTraderSkillStatus();
  assert.equal(status.installed, true);
  assert.equal(status.pythonAvailable, true);
  assert.equal(status.skillsCount, 11);
  assert.ok(status.skills.includes('trader-timemachine'));
  assert.ok(status.skills.includes('trader-budget'));
  assert.ok(status.skills.includes('trader-risk'));
});

test('evaluateUnifiedDayTraderSuite computes consistent Time Machine + Risk Firewall digest', () => {
  const suite = evaluateUnifiedDayTraderSuite({
    candles: SAMPLE_NQ_BEARISH_CANDLES,
    symbol: 'CAPITALCOM:US100',
    timeframe: '5M',
    direction: 'BEARISH',
    entry: 21420,
    stopLoss: 21460,
    takeProfit: 21340,
    accountBudgetUsd: 5000,
    maxRiskPct: 1.0,
    replays: 500,
    precision: 2,
  });

  assert.equal(suite.timeMachine.ok, true);
  assert.equal(suite.riskGate.verdict, 'PASS');
  assert.ok(suite.promptDigest.includes('DAY-TRADER-SKILL QUANT GATE'));
  assert.ok(suite.promptDigest.includes('Risk Firewall Verdict: PASS'));
});
