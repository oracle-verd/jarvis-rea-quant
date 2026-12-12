import assert from 'node:assert/strict';
import test from 'node:test';
import { buildSmartMoneyRadarAsset, classifyIpdaDealingZone } from './smartMoneyRadar.ts';

test('classifyIpdaDealingZone identifies DEEP_DISCOUNT, EQUILIBRIUM, and DEEP_PREMIUM accurately', () => {
  assert.equal(classifyIpdaDealingZone({ price: 85100, rangeLow: 85000, rangeHigh: 86000 }), 'DEEP_DISCOUNT');
  assert.equal(classifyIpdaDealingZone({ price: 85500, rangeLow: 85000, rangeHigh: 86000 }), 'EQUILIBRIUM');
  assert.equal(classifyIpdaDealingZone({ price: 85900, rangeLow: 85000, rangeHigh: 86000 }), 'DEEP_PREMIUM');
  assert.equal(classifyIpdaDealingZone({ price: null, rangeLow: 85000, rangeHigh: 86000 }), 'UNRESOLVED');
});

test('buildSmartMoneyRadarAsset synthesizes Past, Present, and Future Smart Money narrative for Weltrade custom asset', () => {
  const radar = buildSmartMoneyRadarAsset({
    symbol: 'WELTRADE:PlusX-1',
    label: 'PlusX-1',
    assetClass: 'CUSTOM',
    correlatedSymbol: 'CAPITALCOM:US100',
    isCustomTracked: true,
    precision: 2,
    liveLastPrice: 86104.5,
    liveChangePct: -0.42,
    liveSource: 'weltrade',
    liveMetrics: {
      rangeHigh: 86392.4,
      rangeLow: 85105.0,
      equilibrium50: 85748.7,
      latestPo3Phase: 'Distribution (Bearish Expansion)',
      activeFvgZone: 'Bearish FVG CE 86104.5',
    },
    liveSweep: {
      kind: 'BSL',
      sweptLevel: 86350.0,
      timestamp: '2026-12-08T14:00:00Z',
    },
    dossier: {
      symbol: 'WELTRADE:PlusX-1',
      createdAtUtc: '2026-12-08T01:00:00Z',
      updatedAtUtc: '2026-12-08T14:05:00Z',
      dominantSmartMoneyThesis: 'Bearish IPDA delivery after BSL sweep above 86350',
      currentIpdaAlignment: 'IN_LINE_WITH_ANALYSIS',
      lastKnownPrice: 86104.5,
      lastTimeframeChecked: '5M',
      analyses: [
        {
          id: 'a1',
          timestampUtc: '2026-12-08T13:55:00Z',
          nyTime: '13:55 NY',
          killzone: 'NY PM',
          symbol: 'WELTRADE:PlusX-1',
          timeframesCaptured: ['1H', '15M', '5M', '1M'],
          sourceKind: '10_SECTION_MASTER',
          scenario: 'Scenario #1 Bearish Distribution',
          bias: 'BEARISH',
          ipdaPhase: 'Distribution',
          poiZone: '5M FVG CE 86104.5',
          entryPrice: 86104.5,
          stopLoss: 86392.4,
          tp1: 85532,
          tp2: 85105,
          tp3: 84891.5,
          confluenceScore: 8,
          invalidationRule: 'Body close above 86392.4',
          narrativeSummary: 'Swept BSL then displaced lower.',
          rawAnalysis: '**MASTER STANDARD ANALYSIS** Sample thesis text',
          outcomeStatus: 'ACTIVE_MONITORING',
          stillInLineWithAnalysis: 'IN_LINE_WITH_ANALYSIS',
          slMechanism: 'NONE',
          lastCheckedPrice: 86104.5,
          realizedR: 0,
          maxFavorableR: 0.4,
          lastEvaluatedAtUtc: '2026-12-08T14:05:00Z',
          learningReflection: null,
          journalTradeId: null,
        },
      ],
      lessonsLearned: ['Wait for 1M bearish MSS inside 5M Premium OTE.'],
      timeline: [],
    },
  });

  assert.equal(radar.symbol, 'WELTRADE:PlusX-1');
  assert.equal(radar.ipdaZone, 'DEEP_PREMIUM');
  assert.ok(radar.whatSmDid.latestSweepSummary.includes('BSL'));
  assert.ok(radar.whatSmDid.latestSweepSummary.includes('86350.00'));
  assert.equal(radar.whatSmIsDoing.po3Phase, 'Distribution (Bearish Expansion)');
  assert.equal(radar.whatSmIsDoing.activePoi, 'Bearish FVG CE 86104.5');
  assert.equal(radar.whatSmAboutToDo.projectedTargetPrice, 85105);
  assert.equal(radar.whatSmAboutToDo.invalidationLevel, 86392.4);
});
