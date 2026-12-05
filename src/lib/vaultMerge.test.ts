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
