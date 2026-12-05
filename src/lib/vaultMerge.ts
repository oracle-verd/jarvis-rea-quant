import type { AutonomousHubState } from '../../server/autonomousOrchestrator';
import type { TradingWorkspace } from '../../server/autonomousWorkspaceStore';
import type { JarvisRoutine, MemoryEntryItem } from '../components/types';
import type { AssetDossier } from './ipdaEngine';

export interface JarvisVaultSnapshot {
  schemaVersion: number;
  savedAtUtc: string;
  activeWorkspaceId: string;
  workspaces: TradingWorkspace[];
  assetDossiers: Record<string, AssetDossier>;
  autonomousHub: AutonomousHubState;
  memoryEntries: MemoryEntryItem[];
  routines: JarvisRoutine[];
}

export function sanitizeFirestoreKey(input: string): string {
  const cleaned = input.trim().replace(/[^a-zA-Z0-9_-]/g, '_');
  return cleaned.slice(0, 64) || 'vault_item';
}

export function computeVaultFingerprint(snapshot: JarvisVaultSnapshot): string {
  const payload = JSON.stringify({
    activeWorkspaceId: snapshot.activeWorkspaceId,
    wsCount: snapshot.workspaces.length,
    wsSig: snapshot.workspaces.map((w) => ({
      id: w.id,
      agentArmed: w.agentArmed,
      cooldownLocked: w.cooldownLocked,
      pos: w.paperPositions.map((p) => `${p.id}:${p.status}:${p.beMoved}:${p.markPrice}`),
      trades: w.trades.map((t) => t.id),
      weights: w.ruleWeights.map((r) => `${r.ruleKey}:${r.weight}:${r.sampleCount}`),
      checks: w.readinessChecklist.map((c) => `${c.id}:${c.checked}`),
    })),
    dossierKeys: Object.entries(snapshot.assetDossiers).map(
      ([k, d]) => `${k}:${d.analyses.length}:${d.updatedAtUtc}:${d.currentIpdaAlignment}`,
    ),
    hubSig: {
      c: snapshot.autonomousHub.cycleCount,
      e: snapshot.autonomousHub.epochHistory.length,
      b: snapshot.autonomousHub.latestBacktest
        ? `${snapshot.autonomousHub.latestBacktest.config.symbol}:${snapshot.autonomousHub.latestBacktest.lastBarTimestamp}:${snapshot.autonomousHub.latestBacktest.metrics.totalTrades}`
        : null,
      loop: snapshot.autonomousHub.continuousLoopEnabled,
    },
    memCount: snapshot.memoryEntries.length,
    memSig: snapshot.memoryEntries.map((m) => `${m.category}:${m.key}:${m.updatedUtc}`),
    routineSig: snapshot.routines.map((r) => `${r.id}:${r.enabled}:${r.fireCount}`),
  });

  // Deterministic 64-bit FNV-1a digest matching Firestore contentHash regex ^[a-zA-Z0-9_\-]+$
  let h1 = 0x811c9dc5;
  let h2 = 0x9e3779b9;
  for (let i = 0; i < payload.length; i++) {
    const ch = payload.charCodeAt(i);
    h1 ^= ch;
    h1 = Math.imul(h1, 0x01000193);
    h2 ^= ch + (i & 0xff);
    h2 = Math.imul(h2, 0x85ebca6b);
  }
  const hex1 = (h1 >>> 0).toString(16).padStart(8, '0');
  const hex2 = (h2 >>> 0).toString(16).padStart(8, '0');
  return `vh_${hex1}${hex2}`;
}

export function snapshotHasMeaningfulActivity(snapshot: JarvisVaultSnapshot): boolean {
  if (snapshot.workspaces.length > 3) return true;
  for (const ws of snapshot.workspaces) {
    if (ws.paperPositions.length > 0) return true;
    const isDefaultPropTrades = ws.id === 'prop-100k' && ws.trades.length <= 2;
    const isDefaultV75Trades = ws.id === 'deriv-v75' && ws.trades.length <= 1;
    const isDefaultNyTrades = ws.id === 'ny-am-index' && ws.trades.length === 0;
    if (!(isDefaultPropTrades || isDefaultV75Trades || isDefaultNyTrades)) return true;
    if (ws.readinessChecklist.some((s) => s.checked)) return true;
  }
  if (Object.keys(snapshot.assetDossiers).length > 0) return true;
  if (snapshot.autonomousHub.epochHistory.length > 0 || snapshot.autonomousHub.latestBacktest) return true;
  if (snapshot.memoryEntries.some((m) => m.key !== 'jarvis_core' && m.key !== 'risk_discipline')) return true;
  if (snapshot.routines.some((r) => r.id !== 'rtn-ny-am-killzone' || r.fireCount > 0)) return true;
  return false;
}

function mergeByIdNewest<T extends { id: string }>(
  primary: T[],
  incoming: T[],
  pickBetter: (a: T, b: T) => T,
  maxItems: number,
): T[] {
  const map = new Map<string, T>();
  for (const item of primary) {
    if (item && item.id) map.set(item.id, item);
  }
  for (const item of incoming) {
    if (!item || !item.id) continue;
    const prev = map.get(item.id);
    map.set(item.id, prev ? pickBetter(prev, item) : item);
  }
  return Array.from(map.values()).slice(0, maxItems);
}

export function mergeVaultSnapshots(
  current: JarvisVaultSnapshot,
  incoming: Partial<JarvisVaultSnapshot>,
): JarvisVaultSnapshot {
  const incomingWs = Array.isArray(incoming.workspaces) ? incoming.workspaces : [];
  const wsMap = new Map<string, TradingWorkspace>();
  for (const ws of current.workspaces) {
    wsMap.set(ws.id, structuredClone(ws));
  }

  for (const inc of incomingWs) {
    if (!inc || !inc.id) continue;
    const cur = wsMap.get(inc.id);
    if (!cur) {
      wsMap.set(inc.id, structuredClone(inc));
      continue;
    }

    const mergedPositions = mergeByIdNewest(
      cur.paperPositions,
      Array.isArray(inc.paperPositions) ? inc.paperPositions : [],
      (a, b) => {
        if (a.status === 'CLOSED' && b.status !== 'CLOSED') return a;
        if (b.status === 'CLOSED' && a.status !== 'CLOSED') return b;
        return (b.closedAtUtc ?? b.openedAtUtc) > (a.closedAtUtc ?? a.openedAtUtc) ? b : a;
      },
      60,
    );

    const mergedTrades = mergeByIdNewest(
      cur.trades,
      Array.isArray(inc.trades) ? inc.trades : [],
      (a, b) => (b.createdAtUtc > a.createdAtUtc ? b : a),
      200,
    ).sort((a, b) => b.createdAtUtc.localeCompare(a.createdAtUtc));

    const ruleMap = new Map(cur.ruleWeights.map((r) => [r.ruleKey, r]));
    for (const rw of Array.isArray(inc.ruleWeights) ? inc.ruleWeights : []) {
      const prev = ruleMap.get(rw.ruleKey);
      if (!prev) {
        ruleMap.set(rw.ruleKey, rw);
      } else if (rw.sampleCount > prev.sampleCount || rw.lastUpdatedUtc > prev.lastUpdatedUtc) {
        ruleMap.set(rw.ruleKey, rw);
      }
    }

    const checklistMap = new Map(cur.readinessChecklist.map((s) => [s.id, s]));
    for (const step of Array.isArray(inc.readinessChecklist) ? inc.readinessChecklist : []) {
      const prev = checklistMap.get(step.id);
      if (!prev || (step.checked && !prev.checked)) {
        checklistMap.set(step.id, step);
      }
    }

    wsMap.set(cur.id, {
      ...cur,
      focusAsset: inc.focusAsset || cur.focusAsset,
      agentArmed: typeof inc.agentArmed === 'boolean' ? inc.agentArmed : cur.agentArmed,
      cooldownLocked: cur.cooldownLocked || Boolean(inc.cooldownLocked),
      cooldownReason: cur.cooldownReason ?? inc.cooldownReason ?? null,
      paperPositions: mergedPositions,
      trades: mergedTrades,
      ruleWeights: Array.from(ruleMap.values()),
      readinessChecklist: Array.from(checklistMap.values()),
    });
  }

  // Merge IPDA Asset Dossiers
  const dossierMap: Record<string, AssetDossier> = {};
  for (const [sym, d] of Object.entries(current.assetDossiers)) {
    dossierMap[sym] = structuredClone(d);
  }
  for (const [sym, incD] of Object.entries(incoming.assetDossiers ?? {})) {
    const curD = dossierMap[sym];
    if (!curD) {
      dossierMap[sym] = structuredClone(incD);
      continue;
    }
    const mergedAnalyses = mergeByIdNewest(
      curD.analyses,
      incD.analyses ?? [],
      (a, b) => {
        if (a.outcomeStatus !== 'ACTIVE_MONITORING' && b.outcomeStatus === 'ACTIVE_MONITORING') return a;
        if (b.outcomeStatus !== 'ACTIVE_MONITORING' && a.outcomeStatus === 'ACTIVE_MONITORING') return b;
        return (b.lastEvaluatedAtUtc ?? b.timestampUtc) > (a.lastEvaluatedAtUtc ?? a.timestampUtc) ? b : a;
      },
      40,
    ).sort((a, b) => b.timestampUtc.localeCompare(a.timestampUtc));

    const mergedLessons = Array.from(new Set([...curD.lessonsLearned, ...(incD.lessonsLearned ?? [])])).slice(0, 25);
    const mergedTimeline = mergeByIdNewest(
      curD.timeline,
      incD.timeline ?? [],
      (a, b) => (b.timestampUtc > a.timestampUtc ? b : a),
      80,
    ).sort((a, b) => b.timestampUtc.localeCompare(a.timestampUtc));

    const useIncMeta = incD.updatedAtUtc > curD.updatedAtUtc;
    dossierMap[sym] = {
      ...curD,
      updatedAtUtc: useIncMeta ? incD.updatedAtUtc : curD.updatedAtUtc,
      dominantSmartMoneyThesis: useIncMeta ? incD.dominantSmartMoneyThesis : curD.dominantSmartMoneyThesis,
      currentIpdaAlignment: useIncMeta ? incD.currentIpdaAlignment : curD.currentIpdaAlignment,
      lastKnownPrice: useIncMeta ? (incD.lastKnownPrice ?? curD.lastKnownPrice) : (curD.lastKnownPrice ?? incD.lastKnownPrice),
      lastTimeframeChecked: useIncMeta ? incD.lastTimeframeChecked : curD.lastTimeframeChecked,
      analyses: mergedAnalyses,
      lessonsLearned: mergedLessons,
      timeline: mergedTimeline,
    };
  }

  // Merge Autonomous Hub
  const incHub = incoming.autonomousHub;
  const epochMap = new Map(current.autonomousHub.epochHistory.map((e) => [e.epochId, e]));
  for (const ep of incHub?.epochHistory ?? []) {
    if (!epochMap.has(ep.epochId)) epochMap.set(ep.epochId, ep);
  }
  const feedLog = mergeByIdNewest(
    current.autonomousHub.autonomousFeedLog,
    incHub?.autonomousFeedLog ?? [],
    (a, b) => (b.timestampUtc > a.timestampUtc ? b : a),
    40,
  ).sort((a, b) => b.timestampUtc.localeCompare(a.timestampUtc));

  const latestBacktest =
    current.autonomousHub.latestBacktest && incHub?.latestBacktest
      ? incHub.latestBacktest.lastBarTimestamp >= current.autonomousHub.latestBacktest.lastBarTimestamp
        ? incHub.latestBacktest
        : current.autonomousHub.latestBacktest
      : current.autonomousHub.latestBacktest ?? incHub?.latestBacktest ?? null;

  // Merge Memory & Routines
  const memMap = new Map(current.memoryEntries.map((m) => [`${m.category}:${m.key}`, m]));
  for (const m of incoming.memoryEntries ?? []) {
    const key = `${m.category}:${m.key}`;
    const prev = memMap.get(key);
    if (!prev || m.updatedUtc > prev.updatedUtc) {
      memMap.set(key, m);
    }
  }
  const routines = mergeByIdNewest(
    current.routines,
    incoming.routines ?? [],
    (a, b) => (b.fireCount > a.fireCount ? b : a),
    50,
  );

  const mergedWorkspaces = Array.from(wsMap.values());
  const activeWorkspaceId =
    incoming.activeWorkspaceId && wsMap.has(incoming.activeWorkspaceId)
      ? incoming.activeWorkspaceId
      : wsMap.has(current.activeWorkspaceId)
        ? current.activeWorkspaceId
        : mergedWorkspaces[0]?.id ?? 'prop-100k';

  return {
    schemaVersion: 1,
    savedAtUtc: new Date().toISOString(),
    activeWorkspaceId,
    workspaces: mergedWorkspaces,
    assetDossiers: dossierMap,
    autonomousHub: {
      continuousLoopEnabled:
        typeof incHub?.continuousLoopEnabled === 'boolean'
          ? incHub.continuousLoopEnabled
          : current.autonomousHub.continuousLoopEnabled,
      cycleCount: Math.max(current.autonomousHub.cycleCount, incHub?.cycleCount ?? 0),
      lastCycleUtc:
        (incHub?.lastCycleUtc ?? '') > (current.autonomousHub.lastCycleUtc ?? '')
          ? (incHub?.lastCycleUtc ?? null)
          : current.autonomousHub.lastCycleUtc,
      lastScannerResult: current.autonomousHub.lastScannerResult ?? incHub?.lastScannerResult ?? null,
      latestBacktest,
      epochHistory: Array.from(epochMap.values()).slice(0, 15),
      autonomousFeedLog: feedLog,
    },
    memoryEntries: Array.from(memMap.values()),
    routines,
  };
}
