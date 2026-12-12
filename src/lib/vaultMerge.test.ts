import assert from 'node:assert/strict';
import test from 'node:test';
import {
  computeVaultFingerprint,
  mergeVaultSnapshots,
  snapshotHasMeaningfulActivity,
  type JarvisVaultSnapshot,
} from './vaultMerge.ts';

function makeEmptySnapshot(): JarvisVaultSnapshot {
  return {
    schemaVersion: 1,
    savedAtUtc: '2026-12-05T00:00:00.000Z',
    activeWorkspaceId: 'prop-100k',
    workspaces: [
      {
        id: 'prop-100k',
        name: '$100k Prop Eval',
        accountLabel: 'Prop',
        focusAsset: 'CAPITALCOM:US100',
        startingCapitalUsd: 100000,
        maxRiskPct: 1.0,
        dailyLossLockR: -2.0,
        cooldownLocked: false,
        cooldownReason: null,
        agentArmed: true,
        brokerGuard: {
          adapter: 'PAPER_ONLY',
          orderRoutingEnabled: true,
          withdrawalsBlocked: true,
          maxRiskPct: 1.0,
          lockedToPaperOnly: true,
          lastRevokedAtUtc: null,
        },
        readinessChecklist: [],
        paperPositions: [],
        trades: [],
        ruleWeights: [],
        createdAtUtc: '2026-12-05T00:00:00.000Z',
      },
    ],
    assetDossiers: {},
    autonomousHub: {
      continuousLoopEnabled: true,
      cycleCount: 0,
      lastCycleUtc: null,
      lastScannerResult: null,
      latestBacktest: null,
      epochHistory: [],
      autonomousFeedLog: [],
    },
    memoryEntries: [],
    routines: [],
  };
}

test('mergeVaultSnapshots preserves running paper trades across a fresh container restart', () => {
  const freshServer = makeEmptySnapshot();
  const savedBackup = makeEmptySnapshot();
  savedBackup.workspaces[0].paperPositions.push({
    id: 'pos-live-1',
    symbol: 'WELTRADE:PainX-400',
    side: 'LONG',
    entryPrice: 4210.5,
    stopLoss: 4190.0,
    initialStopLoss: 4190.0,
    tp1: 4231.0,
    tp2: 4251.5,
    tp3: 4292.5,
    riskPct: 1.0,
    riskUsd: 1000,
    units: 48.78,
    status: 'OPEN',
    beMoved: false,
    markPrice: 4220.0,
    unrealizedR: 0.46,
    unrealizedUsd: 460,
    realizedR: null,
    realizedUsd: null,
    closeReason: null,
    confluenceScore: 8.5,
    source: 'ICT_10_SECTION',
    killzone: 'NY AM',
    rationale: 'PainX 400 SSL sweep + 5M FVG CE',
    openedAtUtc: '2026-12-05T01:00:00.000Z',
    closedAtUtc: null,
  });

  assert.equal(snapshotHasMeaningfulActivity(freshServer), false);
  assert.equal(snapshotHasMeaningfulActivity(savedBackup), true);

  const restored = mergeVaultSnapshots(freshServer, savedBackup);
  assert.equal(restored.workspaces[0].paperPositions.length, 1);
  assert.equal(restored.workspaces[0].paperPositions[0].id, 'pos-live-1');
  assert.equal(restored.workspaces[0].paperPositions[0].symbol, 'WELTRADE:PainX-400');
});

test('mergeVaultSnapshots retains closed trade state when merging OPEN vs CLOSED copies', () => {
  const current = makeEmptySnapshot();
  const openPos = {
    id: 'pos-1',
    symbol: 'CAPITALCOM:US100',
    side: 'SHORT' as const,
    entryPrice: 21420,
    stopLoss: 21455,
    initialStopLoss: 21455,
    tp1: 21385,
    tp2: 21350,
    tp3: 21280,
    riskPct: 1.0,
    riskUsd: 1000,
    units: 28.57,
    status: 'OPEN' as const,
    beMoved: false,
    markPrice: 21400,
    unrealizedR: 0.57,
    unrealizedUsd: 570,
    realizedR: null,
    realizedUsd: null,
    closeReason: null,
    confluenceScore: 8,
    source: 'AUTONOMOUS_BOSS' as const,
    killzone: 'NY AM',
    rationale: 'Bearish sweep',
    openedAtUtc: '2026-12-05T01:00:00.000Z',
    closedAtUtc: null,
  };
  current.workspaces[0].paperPositions.push({ ...openPos, status: 'CLOSED', closedAtUtc: '2026-12-05T01:15:00.000Z', realizedR: 2.0 });

  const staleBackup = makeEmptySnapshot();
  staleBackup.workspaces[0].paperPositions.push(openPos);

  const merged = mergeVaultSnapshots(current, staleBackup);
  assert.equal(merged.workspaces[0].paperPositions[0].status, 'CLOSED');
  assert.equal(merged.workspaces[0].paperPositions[0].realizedR, 2.0);
});

test('computeVaultFingerprint matches Firestore id pattern and changes on mutation', () => {
  const s1 = makeEmptySnapshot();
  const s2 = makeEmptySnapshot();
  const h1 = computeVaultFingerprint(s1);
  const h2 = computeVaultFingerprint(s2);
  assert.equal(h1, h2);
  assert.match(h1, /^[a-zA-Z0-9_-]{8,128}$/);

  s2.autonomousHub.cycleCount = 3;
  assert.notEqual(computeVaultFingerprint(s2), h1);
});

import {
  buildSubcollectionVaultPayloads,
  detectVaultAuthEnvironment,
  mergeSubcollectionDocsIntoSnapshot,
} from './vaultMerge.ts';

test('detectVaultAuthEnvironment selects redirect for standalone PWA or Smart TV outside iframe and popup inside iframe', () => {
  const iframePwa = detectVaultAuthEnvironment({
    isIframe: true,
    isStandalonePwa: true,
    userAgent: 'Mozilla/5.0',
  });
  assert.equal(iframePwa.recommendedMethod, 'popup');

  const standaloneIos = detectVaultAuthEnvironment({
    isIframe: false,
    isStandalonePwa: true,
    userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X)',
  });
  assert.equal(standaloneIos.recommendedMethod, 'redirect');

  const smartTv = detectVaultAuthEnvironment({
    isIframe: false,
    isStandalonePwa: false,
    userAgent: 'Mozilla/5.0 (Linux; Android 12; BRAVIA Android TV)',
  });
  assert.equal(smartTv.isSmartTv, true);
  assert.equal(smartTv.recommendedMethod, 'redirect');
});

test('buildSubcollectionVaultPayloads & mergeSubcollectionDocsIntoSnapshot preserve unbounded trades, positions, and dossiers', () => {
  const snap = makeEmptySnapshot();
  for (let i = 0; i < 110; i++) {
    snap.workspaces[0].trades.push({
      id: `trd-${i}`,
      createdAtUtc: `2026-12-05T00:${String(i % 60).padStart(2, '0')}:00.000Z`,
      symbol: 'CAPITALCOM:US100',
      sessionKillzone: 'NY AM',
      htfBias: 'BULLISH',
      ictStages: { sweep: true, displacement: true, mss: true, fvgOte: true },
      sdAnchorHigh: 21500,
      sdAnchorLow: 21400,
      sdTargetLevel: '-2.0 SD',
      entryPrice: 21430,
      stopLoss: 21395,
      takeProfit: 21500,
      actualExit: 21500,
      rMultiple: 2.0,
      processFollowed: true,
      quadrant: 'GOOD_PROCESS_WIN',
      failureTags: [],
      notes: 'Test trade',
    });
  }

  const payloads = buildSubcollectionVaultPayloads(snap);
  assert.equal(payloads.trades.length, 110);

  const shardBase = makeEmptySnapshot();
  shardBase.workspaces[0].trades = shardBase.workspaces[0].trades.slice(0, 5);
  const rehydrated = mergeSubcollectionDocsIntoSnapshot(shardBase, {
    trades: payloads.trades,
    paperPositions: payloads.paperPositions,
    dossiers: payloads.dossiers,
  });

  assert.equal(rehydrated.workspaces?.[0]?.trades.length, 110);
});

import { computeCloudVaultFingerprints } from './vaultMerge.ts';

test('computeCloudVaultFingerprints ignores volatile markPrice ticks and cycleCount heartbeats while isolating shard mutations', () => {
  const s1 = makeEmptySnapshot();
  s1.workspaces[0].paperPositions.push({
    id: 'pos-tick-test',
    symbol: 'CAPITALCOM:US100',
    side: 'LONG',
    entryPrice: 21400,
    stopLoss: 21350,
    initialStopLoss: 21350,
    tp1: 21450,
    tp2: 21500,
    tp3: 21600,
    riskPct: 1,
    riskUsd: 1000,
    units: 20,
    status: 'OPEN',
    beMoved: false,
    markPrice: 21410,
    unrealizedR: 0.2,
    unrealizedUsd: 200,
    realizedR: null,
    realizedUsd: null,
    closeReason: null,
    confluenceScore: 8,
    source: 'SCANNER_SIGNAL',
    killzone: 'NY AM',
    rationale: 'Test',
    openedAtUtc: '2026-12-05T01:00:00.000Z',
    closedAtUtc: null,
  });

  const baseHashes = computeCloudVaultFingerprints(s1);
  const s2 = structuredClone(s1);
  // Simulate live price tick & autonomous loop heartbeat
  s2.workspaces[0].paperPositions[0].markPrice = 21432.5;
  s2.workspaces[0].paperPositions[0].unrealizedR = 0.65;
  s2.autonomousHub.cycleCount = 42;
  s2.autonomousHub.lastCycleUtc = '2026-12-05T02:00:00.000Z';

  const tickHashes = computeCloudVaultFingerprints(s2);
  assert.equal(tickHashes.global, baseHashes.global);
  assert.equal(tickHashes.workspaces, baseHashes.workspaces);
  assert.equal(tickHashes.dossiers, baseHashes.dossiers);
  assert.equal(tickHashes.hub, baseHashes.hub);

  // Real mutation: break-even move updates global hash without rewriting dossiers or hub shards
  s2.workspaces[0].paperPositions[0].beMoved = true;
  s2.workspaces[0].paperPositions[0].stopLoss = 21400;
  const beHashes = computeCloudVaultFingerprints(s2);
  assert.notEqual(beHashes.global, baseHashes.global);
  assert.equal(beHashes.dossiers, baseHashes.dossiers);
  assert.equal(beHashes.hub, baseHashes.hub);
});

import { classifyFirestoreConnectivityError } from './vaultMerge.ts';

test('classifyFirestoreConnectivityError treats auth/network-request-failed and Fetching auth token failed as offline', () => {
  assert.equal(
    classifyFirestoreConnectivityError(
      new Error(
        'FirebaseError: [code=unknown]: Fetching auth token failed: Firebase: Error (auth/network-request-failed).',
      ),
    ),
    'offline',
  );
  assert.equal(
    classifyFirestoreConnectivityError({ code: 'auth/network-request-failed', message: 'Network error' }),
    'offline',
  );
  assert.equal(
    classifyFirestoreConnectivityError({ code: 'unavailable', message: 'The client is offline.' }),
    'offline',
  );
  assert.equal(
    classifyFirestoreConnectivityError({
      code: 'resource-exhausted',
      message: "Quota exceeded for quota metric 'Free daily write units per project'",
    }),
    'quota',
  );
  assert.equal(
    classifyFirestoreConnectivityError({ code: 'permission-denied', message: 'Missing or insufficient permissions.' }),
    'other',
  );
});



