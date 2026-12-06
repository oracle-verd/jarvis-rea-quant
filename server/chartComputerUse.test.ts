import test from 'node:test';
import assert from 'node:assert/strict';
import {
  resolveSafeChartTarget,
  validateAllowedChartUrl,
} from './chartComputerUse';

test('validateAllowedChartUrl allows TradingView and Weltrade HTTPS chart hosts only', () => {
  assert.ok(
    validateAllowedChartUrl('https://weltradecharts.com/chart?symbol=PlusX-1').startsWith(
      'https://weltradecharts.com',
    ),
  );
  assert.ok(
    validateAllowedChartUrl('https://s.tradingview.com/widgetembed/?symbol=CAPITALCOM:US100').startsWith(
      'https://s.tradingview.com',
    ),
  );
  assert.throws(() => validateAllowedChartUrl('http://127.0.0.1:3000/secret'));
  assert.throws(() => validateAllowedChartUrl('https://169.254.169.254/latest/meta-data'));
  assert.throws(() => validateAllowedChartUrl('https://evil.example.com/chart'));
});

test('resolveSafeChartTarget maps Weltrade and TradingView symbols safely', () => {
  const wt = resolveSafeChartTarget({ symbol: 'WELTRADE:PlusX-1', timeframe: '5M', theme: 'dark' });
  assert.equal(wt.source, 'weltrade');
  assert.equal(wt.slotName, '5M');
  assert.ok(wt.embedUrl.includes('weltradecharts.com/chart'));
  assert.ok(wt.embedUrl.includes('PlusX-1'));

  const tv = resolveSafeChartTarget({ symbol: 'CAPITALCOM:US100', timeframe: '15M', theme: 'light' });
  assert.equal(tv.source, 'tradingview');
  assert.equal(tv.slotName, '15M');
  assert.ok(tv.embedUrl.includes('s.tradingview.com/widgetembed'));
});
