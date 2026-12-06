import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildFullAppUiContext,
  computeUiContextFingerprint,
  formatAppContextForPrompt,
} from './appVisionBridge';

test('buildFullAppUiContext and formatAppContextForPrompt include accessibility tree and table digests', () => {
  const ctx = buildFullAppUiContext({
    activeSection: 'ict',
    activeMode: 'ICT-DEXTER',
    nyTime: '09:35 NY',
    killzone: 'NY AM Killzone',
    sandboxVerified: true,
    maxRiskPct: 1.0,
    workspaceName: '$100k Prop Eval',
    equityUsd: 100450,
    availableCapitalUsd: 98000,
    journalTradesCount: 12,
    journalWinRatePct: 66.7,
    journalExpectancyR: 1.4,
    artifactsCount: 3,
    reportsCount: 4,
    realChartPixelsReady: true,
    ictDesk: {
      symbol: 'WELTRADE:PlusX-1',
      correlatedSymbol: 'WELTRADE:GainX-400',
      timeframe: '5M',
      lastPrice: 85920.5,
      liveQuoteMid: 85922.0,
      chartLoaded: true,
      framesCaptured: ['Monthly', 'Daily', '5M'],
      fiveMinCandlesCount: 45,
      fiveMinSource: 'weltrade',
      quantBias: 'BULLISH',
      quantScore: 8,
      fvgSummary: 'Bullish FVG 85880-85910',
      sdLevels: { sd1: 86120, sd2: 86350, sd4: 86810 },
      reportExcerpt: null,
    },
    uiTree: [
      {
        ref: 'e1',
        role: 'button',
        label: 'Analyze Chart Stack',
        bboxNorm: [120, 300, 280, 340],
      },
    ],
    visibleTables: [
      {
        caption: 'Killzone Scanner',
        headers: ['Symbol', 'Score'],
        rows: [['WELTRADE:PlusX-1', '8/10']],
      },
    ],
  });

  const prompt = formatAppContextForPrompt(ctx);
  assert.ok(prompt.includes('WELTRADE:PlusX-1'));
  assert.ok(prompt.includes('RealChartPixels=STREAMED'));
  assert.ok(prompt.includes('[e1] button "Analyze Chart Stack" @(120,300,280,340)'));
  assert.ok(prompt.includes('[TABLE Killzone Scanner]'));

  const fp1 = computeUiContextFingerprint(ctx);
  const fp2 = computeUiContextFingerprint({ ...ctx, realChartPixelsReady: false });
  assert.notEqual(fp1, fp2);
});
