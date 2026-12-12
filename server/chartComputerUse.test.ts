import test from 'node:test';
import assert from 'node:assert/strict';
import {
  getChartChromiumPoolStatus,
  resolveSafeChartTarget,
  validateAllowedChartUrl,
} from './chartComputerUse.ts';

test('validateAllowedChartUrl enforces https and chart host allowlist', () => {
  const validTv = validateAllowedChartUrl('https://s.tradingview.com/widgetembed/?symbol=CAPITALCOM:US100');
  assert.ok(validTv.startsWith('https://s.tradingview.com'));

  const validWt = validateAllowedChartUrl('https://weltradecharts.com/?symbol=PainX-400');
  assert.ok(validWt.startsWith('https://weltradecharts.com'));

  assert.throws(() => validateAllowedChartUrl('http://s.tradingview.com/widgetembed/'), /https/i);
  assert.throws(() => validateAllowedChartUrl('https://127.0.0.1:8080/chart'), /Disallowed chart host/i);
  assert.throws(() => validateAllowedChartUrl('https://evil.example.com/steal'), /Disallowed chart host/i);
});

test('resolveSafeChartTarget routes Weltrade vs TradingView targets accurately', () => {
  const wt = resolveSafeChartTarget({ symbol: 'WELTRADE:PainX-400', timeframe: '15M' });
  assert.equal(wt.source, 'weltrade');
  assert.equal(wt.slotName, '15M');
  assert.ok(wt.embedUrl.includes('weltradecharts.com'));

  const tv = resolveSafeChartTarget({ symbol: 'US100', timeframe: '5M', theme: 'light' });
  assert.equal(tv.source, 'tradingview');
  assert.equal(tv.canonicalSymbol, 'CAPITALCOM:US100');
  assert.ok(tv.embedUrl.includes('tradingview.com'));
});

test('getChartChromiumPoolStatus reports structured warm pool telemetry', () => {
  const status = getChartChromiumPoolStatus();
  assert.equal(typeof status.chromiumAvailable, 'boolean');
  assert.equal(typeof status.poolWarm, 'boolean');
  assert.equal(typeof status.totalCaptures, 'number');
  assert.equal(typeof status.warmPoolCaptures, 'number');
});
