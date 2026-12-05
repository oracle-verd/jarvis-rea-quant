import {
  computeVaultFingerprint,
  type JarvisVaultSnapshot,
  mergeVaultSnapshots,
  snapshotHasMeaningfulActivity,
} from '../src/lib/vaultMerge.ts';
import { exportAssetDossiersMap, replaceAssetDossiersMap, verifyAllActiveAssetsTick } from './assetLedger.ts';
import { readAutonomousHubState, writeAutonomousHubState } from './autonomousOrchestrator.ts';
import { readWorkspacesRoot, replaceWorkspacesRoot } from './autonomousWorkspaceStore.ts';
import {
  readLongTermMemory,
  searchLongTermMemory,
  writeLongTermMemory,
  type LongTermMemoryStore,
} from './mark57Memory.ts';
import { listRoutines, saveRoutines } from './mark57Routines.ts';

export function exportFullVaultSnapshot(): {
  snapshot: JarvisVaultSnapshot;
  fingerprint: string;
  hasUserActivity: boolean;
} {
  const wsRoot = readWorkspacesRoot();
  const assetDossiers = exportAssetDossiersMap();
  const autonomousHub = readAutonomousHubState();
  const memoryEntries = searchLongTermMemory('');
  const routines = listRoutines();

  const snapshot: JarvisVaultSnapshot = {
    schemaVersion: 1,
    savedAtUtc: new Date().toISOString(),
    activeWorkspaceId: wsRoot.activeWorkspaceId,
    workspaces: wsRoot.workspaces,
    assetDossiers,
    autonomousHub,
    memoryEntries,
    routines,
  };

  return {
    snapshot,
    fingerprint: computeVaultFingerprint(snapshot),
    hasUserActivity: snapshotHasMeaningfulActivity(snapshot),
  };
}

export function restoreVaultSnapshot(incoming: Partial<JarvisVaultSnapshot>): {
  snapshot: JarvisVaultSnapshot;
  fingerprint: string;
  mergedWorkspacesCount: number;
  mergedOpenPositionsCount: number;
  mergedDossiersCount: number;
} {
  const { snapshot: current } = exportFullVaultSnapshot();
  const merged = mergeVaultSnapshots(current, incoming);

  replaceWorkspacesRoot({
    activeWorkspaceId: merged.activeWorkspaceId,
    workspaces: merged.workspaces,
  });
  replaceAssetDossiersMap(merged.assetDossiers);
  writeAutonomousHubState(merged.autonomousHub);

  // Merge long-term memory entries back into category map
  const memStore: LongTermMemoryStore = readLongTermMemory();
  for (const item of merged.memoryEntries) {
    if (!memStore[item.category]) continue;
    const prev = memStore[item.category][item.key];
    if (!prev || item.updatedUtc > prev.updatedUtc) {
      memStore[item.category][item.key] = {
        value: item.value,
        updatedUtc: item.updatedUtc,
        source: 'vault_restore',
      };
    }
  }
  writeLongTermMemory(memStore);
  saveRoutines(merged.routines);

  // Trigger async non-blocking outcome catch-up on restored IPDA dossiers
  void verifyAllActiveAssetsTick().catch(() => null);

  const openPositionsCount = merged.workspaces.reduce(
    (acc, w) => acc + w.paperPositions.filter((p) => p.status === 'OPEN').length,
    0,
  );

  return {
    snapshot: merged,
    fingerprint: computeVaultFingerprint(merged),
    mergedWorkspacesCount: merged.workspaces.length,
    mergedOpenPositionsCount: openPositionsCount,
    mergedDossiersCount: Object.keys(merged.assetDossiers).length,
  };
}
