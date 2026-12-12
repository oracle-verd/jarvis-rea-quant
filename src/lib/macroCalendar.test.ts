import assert from 'node:assert/strict';
import test from 'node:test';
import {
  evaluateMacroBlackout,
  getAffectedCurrenciesForSymbol,
  normalizeFaireconomyCalendar,
} from './macroCalendar.ts';

test('getAffectedCurrenciesForSymbol isolates 24/7 synthetics from FX/Indices USD/EUR/GBP macro releases', () => {
  assert.deepEqual(getAffectedCurrenciesForSymbol('DERIV:VOLATILITY_75_INDEX'), []);
  assert.deepEqual(getAffectedCurrenciesForSymbol('WELTRADE:PlusX-1'), []);
  assert.deepEqual(getAffectedCurrenciesForSymbol('CAPITALCOM:US100'), ['USD']);
  assert.deepEqual(getAffectedCurrenciesForSymbol('FX:EURUSD'), ['EUR', 'USD']);
  assert.deepEqual(getAffectedCurrenciesForSymbol('FX:GBPUSD'), ['GBP', 'USD']);
  assert.deepEqual(getAffectedCurrenciesForSymbol('OANDA:XAUUSD'), ['USD']);
});

test('evaluateMacroBlackout triggers ACTIVE_BLACKOUT inside [-20m, +15m] around red-folder USD CPI', () => {
  const baseMs = Date.UTC(2026, 11, 10, 13, 30, 0);
  const events = normalizeFaireconomyCalendar([
    {
      title: 'CPI m/m',
      country: 'USD',
      date: new Date(baseMs).toISOString(),
      impact: 'High',
      forecast: '0.3%',
      previous: '0.2%',
    },
    {
      title: 'Retail Sales',
      country: 'GBP',
      date: new Date(baseMs + 3600_000).toISOString(),
      impact: 'Medium',
      forecast: '0.1%',
      previous: '0.0%',
    },
  ]);

  // 10 minutes before CPI -> BLACKOUT
  const before = evaluateMacroBlackout({
    events,
    symbol: 'CAPITALCOM:US100',
    nowMs: baseMs - 10 * 60_000,
  });
  assert.equal(before.inBlackout, true);
  assert.equal(before.phase, 'ACTIVE_BLACKOUT');
  assert.ok(before.countdownText.includes('BLACKOUT'));

  // Synthetic index at exact CPI timestamp -> CLEAR
  const synth = evaluateMacroBlackout({
    events,
    symbol: 'DERIV:VOLATILITY_75_INDEX',
    nowMs: baseMs,
  });
  assert.equal(synth.inBlackout, false);
  assert.equal(synth.phase, 'CLEAR');

  // 45 minutes before CPI -> APPROACHING
  const approaching = evaluateMacroBlackout({
    events,
    symbol: 'OANDA:XAUUSD',
    nowMs: baseMs - 45 * 60_000,
  });
  assert.equal(approaching.inBlackout, false);
  assert.equal(approaching.phase, 'APPROACHING');
  assert.equal(approaching.minutesUntilNext, 45);
});
