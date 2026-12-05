import test from 'node:test';
import assert from 'node:assert/strict';
import {
  computeIpdaLookbackMatrix,
  evaluateSetupAgainstMarket,
  getIpdaTimeEngineState,
  parseMasterAnalysisLevels,
} from './ipdaEngine.ts';
import { type Candle, normalizeTradingViewSymbol } from './ictDexter.ts';

test('normalizeTradingViewSymbol maps Deriv Volatility 75 aliases cleanly', () => {
  assert.equal(normalizeTradingViewSymbol('V75'), 'DERIV:VOLATILITY_75_INDEX');
  assert.equal(normalizeTradingViewSymbol('R_75'), 'DERIV:VOLATILITY_75_INDEX');
  assert.equal(normalizeTradingViewSymbol('volatility 75'), 'DERIV:VOLATILITY_75_INDEX');
  assert.equal(normalizeTradingViewSymbol('1HZ75V'), 'DERIV:VOLATILITY_75_1S_INDEX');
  assert.equal(normalizeTradingViewSymbol('V100'), 'DERIV:VOLATILITY_100_INDEX');
});

test('computeIpdaLookbackMatrix computes 20/40/60-day IPDA ranges and discount/premium zones', () => {
  const daily: Candle[] = Array.from({ length: 65 }, (_, i) => {
    const base = 40000 + i * 20;
    return {
      timestamp: `2026-10-${String((i % 28) + 1).padStart(2, '0')}`,
      open: base,
      high: base + 120,
      low: base - 80,
      close: base + 40,
    };
  });
  // Drop final candle close down into discount
  daily[daily.length - 1] = {
    timestamp: '2026-12-02',
    open: 41000,
    high: 41020,
    low: 40700,
    close: 40750,
  };

  const matrix = computeIpdaLookbackMatrix(daily, 2);
  assert.ok(matrix);
  assert.equal(matrix.windows.length, 3);
  assert.equal(matrix.windows[0].lookbackDays, 20);
  assert.equal(matrix.windows[1].lookbackDays, 40);
  assert.equal(matrix.windows[2].lookbackDays, 60);
  assert.ok(matrix.activeDealingRangeHigh > matrix.activeEquilibrium50);
  assert.ok(matrix.activeEquilibrium50 > matrix.activeDealingRangeLow);
});

test('getIpdaTimeEngineState identifies NY Macro window and Synthetic 24/7 mode', () => {
  // 2026-12-02 10:00:00 EST == 15:00:00 UTC
  const nyMorning = new Date('2026-12-02T15:00:00.000Z');
  const fxState = getIpdaTimeEngineState(nyMorning, false);
  assert.equal(fxState.macroQuarter, 'Q3_NY_AM (06:00-12:00 NY)');
  assert.ok(fxState.activeMacroWindow?.includes('09:50–10:10'));

  const synthState = getIpdaTimeEngineState(nyMorning, true);
  assert.equal(synthState.sessionProfileMode, '24_7_SYNTHETIC_ALGORITHMIC');
});

test('parseMasterAnalysisLevels extracts structured execution plan from 10-Section report', () => {
  const sampleReport = `
**MASTER STANDARD ANALYSIS**
**Active Scenario: #2 – Deep Manipulation / Retracement Profile**
- **PO3 State:** Transitioning from Manipulation to Bullish Expansion.
- **Matrix Note:** Intermediate pool (TP1 / TP2 candidate) inside 20D discount.
- **Confluence Score:** **8/10**
### **9. Higher-Timeframe Context Summary & Forward Outlook**
V75 purged daily SSL at 41,200.00 and displaced into 41,650.00 aiming for 42,100.00 BSL.
### **10. Precision Trade Execution Protocols**
- **Current Operational Status:** **EXECUTE MARKET BUY**
- **Point of Interest (POI):** **41,420.00 – 41,460.00** (15M Bullish FVG)
- **Entry Execution:** **41,440.00** (Limit at FVG C.E.)
- **Hard Stop Loss (SL):** **41,190.00** (Invalidation: 15M body close below 41,190.00)
- **TP1 (-1.0 SD / Internal DOL):** **41,690.00** (**1.00R**)
- **TP2 (-2.0 SD / Primary DOL):** **41,940.00** (**2.00R**)
- **TP3 (-4.0 SD / Extended Runner):** **42,440.00** (**4.00R**)
- **Invalidation Criteria:** **15M body close below 41,190.00**
`;
  const parsed = parseMasterAnalysisLevels(sampleReport);
  assert.equal(parsed.bias, 'BULLISH');
  assert.equal(parsed.entryPrice, 41440);
  assert.equal(parsed.stopLoss, 41190);
  assert.equal(parsed.tp1, 41690);
  assert.equal(parsed.tp2, 41940);
  assert.equal(parsed.tp3, 42440);
  assert.equal(parsed.confluenceScore, 8);
});

test('evaluateSetupAgainstMarket detects TP2 hit vs Wick Stop-Run vs Body-Close Invalidation', () => {
  const bullSetup = {
    symbol: 'DERIV:VOLATILITY_75_INDEX',
    bias: 'BULLISH' as const,
    entryPrice: 41440,
    stopLoss: 41190,
    tp1: 41690,
    tp2: 41940,
    tp3: 42440,
  };

  // Case 1: TP2 hit cleanly
  const tp2Candles: Candle[] = [
    { timestamp: '10:00', open: 41480, high: 41500, low: 41420, close: 41490 },
    { timestamp: '10:05', open: 41490, high: 41720, low: 41485, close: 41700 },
    { timestamp: '10:10', open: 41700, high: 41980, low: 41690, close: 41950 },
  ];
  const tp2Res = evaluateSetupAgainstMarket({ setup: bullSetup, candles: tp2Candles, precision: 2 });
  assert.equal(tp2Res.outcomeStatus, 'TP2_HIT');
  assert.equal(tp2Res.stillInLineWithAnalysis, 'IN_LINE_WITH_ANALYSIS');
  assert.equal(tp2Res.realizedR, 2);

  // Case 2: Wick sweeps SL then recovers above entry (Wick stop-run, bias intact!)
  const wickSweepCandles: Candle[] = [
    { timestamp: '10:00', open: 41450, high: 41470, low: 41430, close: 41445 },
    { timestamp: '10:05', open: 41445, high: 41460, low: 41170, close: 41350 },
    { timestamp: '10:10', open: 41350, high: 41600, low: 41340, close: 41580 },
  ];
  const wickRes = evaluateSetupAgainstMarket({ setup: bullSetup, candles: wickSweepCandles, precision: 2 });
  assert.equal(wickRes.outcomeStatus, 'SL_HIT');
  assert.equal(wickRes.slMechanism, 'WICK_STOP_RUN_BIAS_INTACT');
  assert.equal(wickRes.stillInLineWithAnalysis, 'IN_LINE_WITH_ANALYSIS');

  // Case 3: Full body close below SL (Structurally invalidated!)
  const bodyBreakCandles: Candle[] = [
    { timestamp: '10:00', open: 41450, high: 41470, low: 41430, close: 41445 },
    { timestamp: '10:05', open: 41445, high: 41450, low: 41100, close: 41120 },
  ];
  const breakRes = evaluateSetupAgainstMarket({ setup: bullSetup, candles: bodyBreakCandles, precision: 2 });
  assert.equal(breakRes.outcomeStatus, 'SL_HIT');
  assert.equal(breakRes.slMechanism, 'BODY_CLOSE_INVALIDATION');
  assert.equal(breakRes.stillInLineWithAnalysis, 'STRUCTURALLY_INVALIDATED');

  // Case 4: Pre-entry candle breached SL before minEpochMs -> must stay ACTIVE_MONITORING
  const setupWithTime = { ...bullSetup, minEpochMs: 1_700_000_600_000 };
  const mixedCandles: Candle[] = [
    { timestamp: '09:50', epochMs: 1_700_000_000_000, open: 41450, high: 41460, low: 41000, close: 41050 },
    { timestamp: '10:00', epochMs: 1_700_000_600_000, open: 41450, high: 41520, low: 41430, close: 41500 },
  ];
  const guardedRes = evaluateSetupAgainstMarket({ setup: setupWithTime, candles: mixedCandles, precision: 2 });
  assert.equal(guardedRes.outcomeStatus, 'ACTIVE_MONITORING');
  assert.equal(guardedRes.stillInLineWithAnalysis, 'IN_LINE_WITH_ANALYSIS');
});

test('parseMasterAnalysisLevels extracts inline Execution Parameters, Take Profit Targets, and stops Section 9 before 9.5', () => {
  const inlineReport = `
**MASTER STANDARD ANALYSIS**
**Active Scenario: #1 – Bearish Trend Continuation**
- **Confluence Score:** 9/10

### **9. Higher-Timeframe Context Summary and Forward Outlook**
Macro bearish order flow expects a retracement into 86,650.00 before dropping toward 85,500.00 SSL [cite: 4].

### **9.5 LTF Live Monitoring & Micro-Structure Status**
- Continuity State: Ascending micro-channel remains active.

### **10. Precision Trade Execution Protocols**
- Current Operational Status: [STANDBY – TARGET REACHED / AWAITING RE-ENTRY TRIGGERS]
- Execution Parameters: Sell Limit at 86,650.00 with Stop Loss at 86,820.00.
- Take Profit Targets: 86,350.00 (TP1), 86,000.00 (TP2), and 85,500.00 (TP3).
`;

  const parsed = parseMasterAnalysisLevels(inlineReport);
  assert.equal(parsed.bias, 'BEARISH');
  assert.equal(parsed.entryPrice, 86650);
  assert.equal(parsed.stopLoss, 86820);
  assert.equal(parsed.tp1, 86350);
  assert.equal(parsed.tp2, 86000);
  assert.equal(parsed.tp3, 85500);
  assert.equal(parsed.confluenceScore, 9);
  assert.ok(!parsed.narrativeSummary.includes('Ascending micro-channel'));
  assert.ok(!parsed.narrativeSummary.includes('[cite:'));
});

