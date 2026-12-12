import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { detectDeviceProfile } from './deviceCompat.ts';
import {
  analyzeFullTimeframeStructure,
  analyzeIct2022Setup,
  type Candle,
  SAMPLE_NQ_BEARISH_CANDLES,
} from './ictDexter.ts';
import { computeIpdaLookbackMatrix } from './ipdaEngine.ts';
import { parseMasterStandardReport } from './masterReportParser.ts';
import { reconcileSection10AndDexterLab } from './modelReconciler.ts';
import { buildUnifiedIctSynthesis } from './unifiedIctSynthesis.ts';

describe('Unified ICT + DexterLab Synthesis & Multi-Model Detectors', () => {
  it('triggers CISD + Order Block setup even without a prior deep classic swing sweep', () => {
    const cisdOnlyCandles: Candle[] = [
      { timestamp: '09:00', open: 100, high: 101, low: 98, close: 99 },
      { timestamp: '09:05', open: 99, high: 100, low: 97, close: 97.5 },
      { timestamp: '09:10', open: 97.5, high: 98, low: 95, close: 95.5 },
      { timestamp: '09:15', open: 95.5, high: 96, low: 93.5, close: 94.0 },
      { timestamp: '09:20', open: 94.0, high: 99.5, low: 93.8, close: 99.2 }, // Strong bullish CISD reclaiming series opens
      { timestamp: '09:25', open: 99.2, high: 103.0, low: 99.0, close: 102.5 }, // Bullish FVG [96..99]
      { timestamp: '09:30', open: 102.5, high: 104.0, low: 101.5, close: 103.5 },
    ];

    const setup = analyzeIct2022Setup({
      candles: cisdOnlyCandles,
      symbol: 'CAPITALCOM:US100',
      timeframe: '5M',
      sessionKillzone: 'NY AM',
      htfBias: 'BULLISH',
      precision: 2,
    });

    assert.equal(setup.ok, true);
    assert.equal(setup.verdict, 'BULLISH');
    assert.ok(setup.actionState === 'LIMIT_AT_POI' || setup.actionState === 'EXECUTE_NOW');
    assert.ok(setup.executionPlan !== null);
    assert.ok(setup.executionPlan!.stopLoss < setup.executionPlan!.entry);
    assert.ok(setup.executionPlan!.tp2Neg2_0Sd > setup.executionPlan!.entry);
  });

  it('preserves pending limit setups in MasterStandardReport & Cross-Model Reconciler', () => {
    const sampleReport = `
### **MASTER STANDARD ANALYSIS**
Active Scenario: Scenario #2 (Bullish Liquidity Sweep & Reversal)

### **1. MTF Bias & PD Array Stack**
- **Daily / 4H:** Bullish Displacement into Premium Draw

### **10. Trade Execution Plan**
- **Current Operational Status:** BUY LIMIT PENDING
- **Entry Zone / Model:** 5M Bullish FVG C.E. (50%)
- **Entry:** 21395.00
- **Stop Loss:** 21365.00
- **TP1 (-1.0 SD):** 21445.00
- **TP2 (-2.0 SD):** 21495.00
- **TP3 (-4.0 SD):** 21580.00
- **Confluence Score:** 8/10
- **Invalidation Rule:** 5M candle body close below 21365.00
`;
    const parsed = parseMasterStandardReport(sampleReport);
    assert.equal(parsed.operationalStatus, 'BUY LIMIT PENDING');
    assert.equal(parsed.biasDirection, 'BULLISH');
    assert.equal(parsed.confluenceScore, 8);

    const recon = reconcileSection10AndDexterLab({
      symbol: 'CAPITALCOM:US100',
      section10: {
        operationalStatus: parsed.operationalStatus,
        parsedLevels: {
          scenario: 'Scenario #2',
          bias: 'BULLISH',
          ipdaPhase: 'Accumulation',
          poiZone: '5M FVG C.E.',
          entryPrice: 21395,
          stopLoss: 21365,
          tp1: 21445,
          tp2: 21495,
          tp3: 21580,
          confluenceScore: 8,
          invalidationRule: '5M close below 21365.00',
          narrativeSummary: 'Bullish reversal',
        },
      },
      dexterAnalysis: null,
    });

    assert.equal(recon.section10Direction, 'BUY');
    assert.equal(recon.status, 'ONE_SIDED_PENDING');
  });

  it('builds a full aligned FinalUnifiedTradeReport fusing MTF, DexterLab, Section 10, IPDA & Risk Firewall', () => {
    const dexterBear = analyzeIct2022Setup({
      candles: SAMPLE_NQ_BEARISH_CANDLES,
      symbol: 'CAPITALCOM:US100',
      timeframe: '5M',
      sessionKillzone: 'NY AM Killzone (08:30–11:00 NY)',
      htfBias: 'BEARISH',
      precision: 2,
    });
    const dossier5m = analyzeFullTimeframeStructure(SAMPLE_NQ_BEARISH_CANDLES, '5M', 2);
    const ipda = computeIpdaLookbackMatrix(SAMPLE_NQ_BEARISH_CANDLES, 2);

    const alignedReportMarkdown = `
### **10. Trade Execution Plan**
- **Current Operational Status:** SELL LIMIT PENDING
- **Entry Zone / Model:** 5M Bearish FVG C.E. (50%)
- **Entry:** ${dexterBear.executionPlan!.entry}
- **Stop Loss:** ${dexterBear.executionPlan!.stopLoss}
- **TP1:** ${dexterBear.executionPlan!.tp1Neg1_0Sd}
- **TP2:** ${dexterBear.executionPlan!.tp2Neg2_0Sd}
- **TP3:** ${dexterBear.executionPlan!.runnerNeg4_0Sd}
- **Confluence Score:** 9/10
- **Invalidation Rule:** 5M close above ${dexterBear.executionPlan!.stopLoss}
`;

    const unified = buildUnifiedIctSynthesis({
      symbol: 'CAPITALCOM:US100',
      correlatedSymbol: 'CAPITALCOM:US500',
      livePrice: 21384.5,
      precision: 2,
      dossiersByTf: {
        Daily: dossier5m!,
        '4H': dossier5m!,
        '5M': dossier5m!,
      },
      dexterAnalysis: dexterBear,
      masterReportMarkdown: alignedReportMarkdown,
      ipdaLookback: ipda,
      ipdaTime: {
        nyTime: '09:35:00',
        nyHourMinute: '09:35',
        macroQuarter: 'Q3_NY_AM (06:00-12:00 NY)',
        quarterlyPhase: 'DISTRIBUTION (D)',
        ninetyMinBlock: 'NY AM 09:00-10:30',
        activeMacroWindow: '09:50-10:10 Macro',
        trueDayOpenAnchor: '00:00 NY',
        sessionProfileMode: 'INSTITUTIONAL_FX_INDEX',
        cautionFlags: [],
      },
      macroAssessment: {
        symbol: 'CAPITALCOM:US100',
        inBlackout: false,
        phase: 'CLEAR',
        preWindowMinutes: 15,
        postWindowMinutes: 15,
        affectedCurrencies: ['USD'],
        activeEvents: [],
        nextHighImpactEvent: null,
        minutesUntilNext: null,
        countdownText: 'Clear',
        reason: 'No red-folder event within window.',
      },
      dayTraderSuite: {
        riskGate: {
          ok: true,
          verdict: 'PASS',
          symbol: 'CAPITALCOM:US100',
          direction: 'BEARISH',
          accountBudgetUsd: 10000,
          maxLossPerTradeUsd: 100,
          maxRiskPct: 1,
          entry: dexterBear.executionPlan!.entry,
          stopLoss: dexterBear.executionPlan!.stopLoss,
          takeProfit: dexterBear.executionPlan!.tp2Neg2_0Sd,
          riskPerUnit: 33.5,
          rewardToRisk: 2.5,
          recommendedUnits: 2.98,
          notionalUsd: 63700,
          worstCaseLossUsd: 99.83,
          limitingFactor: 'MAX_LOSS',
          reasons: ['Passes 1% risk limit'],
        },
      },
      smtComparisonSummary: 'Active SMT Divergence: US100 swept high while US500 failed to break.',
      maxWorkspaceRiskPct: 1.0,
    });

    assert.equal(unified.side, 'SHORT');
    assert.equal(unified.bias, 'BEARISH');
    assert.ok(unified.actionVerdict === 'SELL LIMIT AT POI' || unified.actionVerdict === 'EXECUTE SELL');
    assert.equal(unified.canStagePaper, true);
    assert.ok(unified.confidenceScore >= 7);
    assert.ok(unified.rrTp2 !== null && unified.rrTp2 >= 2.0);
    assert.ok(unified.mtfBiasStack.length === 3);
    assert.ok(unified.engineVotes.length >= 6);
    assert.ok(unified.executionSteps.length >= 3);
  });

  it('forces STAND ASIDE and blocks trade staging during red-folder macro blackout', () => {
    const dexterBear = analyzeIct2022Setup({
      candles: SAMPLE_NQ_BEARISH_CANDLES,
      symbol: 'CAPITALCOM:US100',
      timeframe: '5M',
      sessionKillzone: 'NY AM',
      htfBias: 'BEARISH',
      precision: 2,
    });

    const unified = buildUnifiedIctSynthesis({
      symbol: 'CAPITALCOM:US100',
      livePrice: 21384.5,
      precision: 2,
      dexterAnalysis: dexterBear,
      macroAssessment: {
        symbol: 'CAPITALCOM:US100',
        inBlackout: true,
        phase: 'ACTIVE_BLACKOUT',
        preWindowMinutes: 15,
        postWindowMinutes: 15,
        affectedCurrencies: ['USD'],
        activeEvents: [
          {
            id: 'cpi-usd',
            title: 'US CPI m/m',
            currency: 'USD',
            impact: 'HIGH',
            dateIso: new Date().toISOString(),
            epochMs: Date.now() + 180_000,
            forecast: '0.3%',
            previous: '0.2%',
          },
        ],
        nextHighImpactEvent: null,
        minutesUntilNext: 3,
        countdownText: '3m',
        reason: 'US CPI release inside 15m blackout window',
      },
    });

    assert.equal(unified.actionVerdict, 'STAND ASIDE');
    assert.equal(unified.canStagePaper, false);
    assert.equal(unified.suggestedRiskPct, 0);
  });
});

describe('Hardware Performance Tier Classification', () => {
  it('assigns lite tier to low-end PC, Android TV, and mobile phones', () => {
    const lowEndPc = detectDeviceProfile({
      userAgent: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/126.0.0.0',
      width: 1366,
      height: 768,
      coarsePointer: false,
      anyHover: true,
      maxTouchPoints: 0,
      hardwareConcurrency: 2,
      deviceMemoryGb: 4,
    });
    assert.equal(lowEndPc.perfTier, 'lite');

    const tablet = detectDeviceProfile({
      userAgent: 'Mozilla/5.0 (Linux; Android 14; Tab) Chrome/126.0.0.0',
      width: 900,
      height: 1200,
      coarsePointer: true,
      anyHover: false,
      maxTouchPoints: 5,
      hardwareConcurrency: 8,
      deviceMemoryGb: 8,
    });
    assert.equal(tablet.perfTier, 'balanced');

    const workstation = detectDeviceProfile({
      userAgent: 'Mozilla/5.0 (X11; Linux x86_64) Chrome/126.0.0.0',
      width: 1920,
      height: 1080,
      coarsePointer: false,
      anyHover: true,
      maxTouchPoints: 0,
      hardwareConcurrency: 12,
      deviceMemoryGb: 16,
    });
    assert.equal(workstation.perfTier, 'full');
  });
});
