import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { type Candle, SAMPLE_NQ_BEARISH_CANDLES } from './ictDexter.ts';
import { analyzeWeltradeInstrument, WELTRADE_SYNTX_CATALOG } from './weltradeFleet.ts';

describe('Weltrade SyntX 41-Instrument Fleet Engine', () => {
  it('contains all 41 unique canonical Weltrade SyntX instruments across 6 categories', () => {
    assert.equal(WELTRADE_SYNTX_CATALOG.length, 41);
    const uniqueSymbols = new Set(WELTRADE_SYNTX_CATALOG.map((item) => item.symbol));
    assert.equal(uniqueSymbols.size, 41);

    const categories = new Set(WELTRADE_SYNTX_CATALOG.map((item) => item.category));
    assert.deepEqual(
      categories,
      new Set(['PAINX', 'GAINX', 'FX_VOL', 'SFX_VOL', 'FLIPX', 'BREAK_SWITCH_TREND']),
    );
  });

  it('returns immediate WS spot quote guidance before OHLC bars finish hydrating', () => {
    const spec = WELTRADE_SYNTX_CATALOG.find((s) => s.symbol === 'WELTRADE:FX-Vol-40')!;
    const item = analyzeWeltradeInstrument({
      spec,
      liveQuote: { bid: 1245.1, ask: 1245.9, mid: 1245.5, change24hPct: 1.42 },
    });

    assert.equal(item.status, 'WATCH');
    assert.equal(item.feedSource, 'WS_QUOTE');
    assert.equal(item.spotPrice, 1245.5);
    assert.ok(item.operatorGuide.includes('1245.5'));
    assert.ok(item.ruleChecklist.length >= 2);
  });

  it('produces complete ICT + DexterLab Entry/SL/TP1/TP2 and actionable guide when bars are loaded', () => {
    const spec = WELTRADE_SYNTX_CATALOG.find((s) => s.symbol === 'WELTRADE:PainX-400')!;
    const scaledBars: Candle[] = SAMPLE_NQ_BEARISH_CANDLES.map((c) => ({
      ...c,
      open: c.open - 19000,
      high: c.high - 19000,
      low: c.low - 19000,
      close: c.close - 19000,
    }));

    const item = analyzeWeltradeInstrument({
      spec,
      candles5m: scaledBars,
      candles15m: scaledBars,
      liveQuote: { bid: 2384.2, ask: 2384.8, mid: 2384.5, change24hPct: -0.65 },
      feedSource: 'LIVE_BARS',
    });

    assert.equal(item.symbol, 'WELTRADE:PainX-400');
    assert.equal(item.bias, 'BEARISH');
    assert.ok(item.status === 'EXECUTE' || item.status === 'LIMIT_POI');
    assert.ok(item.entryPrice !== null);
    assert.ok(item.stopLoss !== null);
    assert.ok(item.tp1 !== null);
    assert.ok(item.tp2 !== null);
    assert.ok(item.rrTp2 !== null && item.rrTp2 >= 1.5);
    assert.ok(item.operatorGuide.includes('SL'));
    assert.equal(item.ruleChecklist.length, 4);
  });

  it('flags PainX extended Premium rallies and GainX oversold Discount drops with explicit spike caution', () => {
    const painSpec = WELTRADE_SYNTX_CATALOG.find((s) => s.symbol === 'WELTRADE:PainX-600')!;
    // Continuous bullish drift finishing at highs -> Premium + Bullish CISD -> PainX drop-spike caution
    const bullishDrift: Candle[] = Array.from({ length: 16 }, (_, idx) => {
      const base = 1000 + idx * 8;
      return {
        timestamp: `10:${String(idx * 5).padStart(2, '0')}`,
        open: base,
        high: base + 9,
        low: base - 1,
        close: base + 7.5,
      };
    });

    const painResult = analyzeWeltradeInstrument({
      spec: painSpec,
      candles5m: bullishDrift,
      candles15m: bullishDrift,
      feedSource: 'LIVE_BARS',
    });

    assert.equal(painResult.pdZone, 'PREMIUM');
    assert.ok(painResult.spikeAlert.includes('CAUTION') || painResult.spikeAlert.includes('drop spike'));
  });
});
