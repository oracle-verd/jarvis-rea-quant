import { initializeApp } from 'firebase/app';
import {
  getAuth,
  getRedirectResult,
  GoogleAuthProvider,
  onAuthStateChanged,
  signInWithPopup,
  signInWithRedirect,
  signOut,
  type User,
} from 'firebase/auth';
import {
  collection,
  disableNetwork,
  doc,
  enableNetwork,
  getDoc,
  getDocFromServer,
  getDocs,
  getFirestore,
  initializeFirestore,
  limit,
  query,
  serverTimestamp,
  updateDoc,
  where,
  writeBatch,
} from 'firebase/firestore';
import firebaseConfig from '../../firebase-applet-config.json';
import {
  buildSubcollectionVaultPayloads,
  classifyFirestoreConnectivityError,
  computeCloudVaultFingerprints,
  computeVaultFingerprint,
  detectVaultAuthEnvironment,
  type JarvisVaultSnapshot,
  mergeSubcollectionDocsIntoSnapshot,
  sanitizeFirestoreKey,
} from './vaultMerge';

const app = initializeApp(firebaseConfig);

function createFirestoreInstance() {
  try {
    return initializeFirestore(
      app,
      {
        experimentalAutoDetectLongPolling: true,
        ignoreUndefinedProperties: true,
      },
      firebaseConfig.firestoreDatabaseId,
    );
  } catch {
    return getFirestore(app, firebaseConfig.firestoreDatabaseId);
  }
}

export const db = createFirestoreInstance();
export const auth = getAuth(app);

export enum OperationType {
  CREATE = 'create',
  UPDATE = 'update',
  DELETE = 'delete',
  LIST = 'list',
  GET = 'get',
  WRITE = 'write',
}

export interface FirestoreErrorInfo {
  error: string;
  operationType: OperationType;
  path: string | null;
  authInfo: {
    userId?: string | null;
    email?: string | null;
    emailVerified?: boolean | null;
    isAnonymous?: boolean | null;
    tenantId?: string | null;
    providerInfo?: {
      providerId?: string | null;
      email?: string | null;
    }[];
  };
}

export function handleFirestoreError(
  error: unknown,
  operationType: OperationType,
  path: string | null,
): never {
  const errInfo: FirestoreErrorInfo = {
    error: error instanceof Error ? error.message : String(error),
    authInfo: {
      userId: auth.currentUser?.uid,
      email: auth.currentUser?.email,
      emailVerified: auth.currentUser?.emailVerified,
      isAnonymous: auth.currentUser?.isAnonymous,
      tenantId: auth.currentUser?.tenantId,
      providerInfo:
        auth.currentUser?.providerData?.map((provider) => ({
          providerId: provider.providerId,
          email: provider.email,
        })) || [],
    },
    operationType,
    path,
  };
  console.error('Firestore Error: ', JSON.stringify(errInfo));
  throw new Error(JSON.stringify(errInfo));
}

const FIRESTORE_PROBE_TIMEOUT_MS = 5500;
const FIRESTORE_CALL_DEADLINE_MS = 7500;
const FIRESTORE_OFFLINE_COOLDOWN_MS = 60_000;
const FIRESTORE_QUOTA_COOLDOWN_MS = 30 * 60_000;
const QUOTA_STORAGE_KEY = 'jarvis_firestore_quota_paused_until_ms';

export const FIRESTORE_UPGRADE_CONSOLE_URL = `https://console.firebase.google.com/project/${firebaseConfig.projectId}/firestore/databases/${firebaseConfig.firestoreDatabaseId}/data?openUpgradeDialog=true`;
export const FIRESTORE_QUOTA_NOTICE =
  'Firestore daily free-tier write quota exceeded (resets midnight Pacific). Local IndexedDB & server vault remain active.';

let firestoreNetworkPaused = false;
let firestorePausedUntilMs = 0;
let firestoreQuotaPausedUntilMs = readQuotaPausedUntilFromStorage();
let firestoreCheckPromise: Promise<boolean> | null = null;

function readQuotaPausedUntilFromStorage(): number {
  try {
    if (typeof window === 'undefined' || !window.localStorage) return 0;
    const raw = window.localStorage.getItem(QUOTA_STORAGE_KEY);
    const parsed = raw ? Number(raw) : 0;
    return Number.isFinite(parsed) && parsed > Date.now() ? parsed : 0;
  } catch {
    return 0;
  }
}

function writeQuotaPausedUntilToStorage(untilMs: number): void {
  try {
    if (typeof window === 'undefined' || !window.localStorage) return;
    if (untilMs <= 0) {
      window.localStorage.removeItem(QUOTA_STORAGE_KEY);
    } else {
      window.localStorage.setItem(QUOTA_STORAGE_KEY, String(untilMs));
    }
  } catch {
    // Ignore private-mode storage restrictions
  }
}

export function isFirestoreQuotaError(error: unknown): boolean {
  return classifyFirestoreConnectivityError(error) === 'quota';
}

export function isFirestoreQuotaPaused(): boolean {
  if (firestoreQuotaPausedUntilMs <= 0) {
    firestoreQuotaPausedUntilMs = readQuotaPausedUntilFromStorage();
  }
  return Date.now() < firestoreQuotaPausedUntilMs;
}

export function isFirestoreNetworkPaused(): boolean {
  return firestoreNetworkPaused && Date.now() < firestorePausedUntilMs;
}

async function pauseFirestoreQuota(reason?: string): Promise<void> {
  const wasPaused = isFirestoreQuotaPaused();
  firestoreQuotaPausedUntilMs = Date.now() + FIRESTORE_QUOTA_COOLDOWN_MS;
  writeQuotaPausedUntilToStorage(firestoreQuotaPausedUntilMs);
  firestoreNetworkPaused = true;
  firestorePausedUntilMs = firestoreQuotaPausedUntilMs;
  await disableNetwork(db).catch(() => undefined);
  if (!wasPaused) {
    console.warn(reason || FIRESTORE_QUOTA_NOTICE);
  }
}

async function pauseFirestoreNetwork(reason?: string): Promise<void> {
  const wasPaused = firestoreNetworkPaused;
  firestoreNetworkPaused = true;
  firestorePausedUntilMs = Date.now() + FIRESTORE_OFFLINE_COOLDOWN_MS;
  await disableNetwork(db).catch(() => undefined);
  if (!wasPaused && reason) {
    console.warn(reason);
  }
}

async function runWithFirestoreDeadline<T>(
  operation: () => Promise<T>,
  deadlineMs: number = FIRESTORE_CALL_DEADLINE_MS,
): Promise<{ timedOut: false; value: T } | { timedOut: true }> {
  let timerId: ReturnType<typeof setTimeout> | null = null;
  const opPromise = operation().then(
    (value) => ({ status: 'resolved' as const, value }),
    (error: unknown) => ({ status: 'rejected' as const, error }),
  );
  const timeoutPromise = new Promise<{ status: 'timeout' }>((resolve) => {
    timerId = setTimeout(() => resolve({ status: 'timeout' }), deadlineMs);
  });

  const outcome = await Promise.race([opPromise, timeoutPromise]);
  if (timerId !== null) {
    clearTimeout(timerId);
    timerId = null;
  }

  if (outcome.status === 'timeout') {
    await pauseFirestoreNetwork(
      'Firestore cloud vault request timed out; continuing in local vault mode.',
    );
    return { timedOut: true };
  }
  if (outcome.status === 'rejected') {
    throw outcome.error;
  }
  return { timedOut: false, value: outcome.value };
}

async function ensureFirestoreNetworkOnline(options?: { forceRetry?: boolean }): Promise<boolean> {
  if (typeof navigator !== 'undefined' && !navigator.onLine) {
    return false;
  }
  if (isFirestoreQuotaPaused() && !options?.forceRetry) {
    return false;
  }
  if (firestoreCheckPromise) {
    return firestoreCheckPromise;
  }
  if (firestoreNetworkPaused) {
    if (!options?.forceRetry && Date.now() < firestorePausedUntilMs) {
      return false;
    }
    return testConnection({ forceRetry: true });
  }
  return true;
}

async function ensureAuthTokenReachable(user: User | null): Promise<boolean> {
  if (!user) return true;
  if (typeof navigator !== 'undefined' && !navigator.onLine) {
    await pauseFirestoreNetwork();
    return false;
  }
  try {
    const res = await runWithFirestoreDeadline(
      () => user.getIdToken(false),
      FIRESTORE_PROBE_TIMEOUT_MS,
    );
    if (res.timedOut) {
      return false;
    }
    return true;
  } catch (error) {
    if (isFirestoreQuotaError(error)) {
      await pauseFirestoreQuota();
      return false;
    }
    if (isFirestoreOfflineError(error)) {
      await pauseFirestoreNetwork(
        'Cloud auth token refresh temporarily unreachable; continuing in local vault mode.',
      );
      return false;
    }
    return true;
  }
}

async function testConnection(options?: { forceRetry?: boolean }): Promise<boolean> {
  if (typeof navigator !== 'undefined' && !navigator.onLine) {
    if (typeof window !== 'undefined') {
      window.addEventListener(
        'online',
        () => {
          firestorePausedUntilMs = 0;
          if (!isFirestoreQuotaPaused()) {
            void testConnection({ forceRetry: true });
          }
        },
        { once: true },
      );
    }
    return false;
  }
  if (isFirestoreQuotaPaused() && !options?.forceRetry) {
    firestoreNetworkPaused = true;
    await disableNetwork(db).catch(() => undefined);
    return false;
  }
  if (firestoreCheckPromise) return firestoreCheckPromise;
  if (firestoreNetworkPaused && !options?.forceRetry && Date.now() < firestorePausedUntilMs) {
    return false;
  }

  firestoreCheckPromise = (async () => {
    if (options?.forceRetry && isFirestoreQuotaPaused()) {
      firestoreQuotaPausedUntilMs = 0;
      writeQuotaPausedUntilToStorage(0);
    }
    if (firestoreNetworkPaused) {
      try {
        await enableNetwork(db);
        firestoreNetworkPaused = false;
        firestorePausedUntilMs = 0;
      } catch {
        firestoreNetworkPaused = true;
        firestorePausedUntilMs = Date.now() + FIRESTORE_OFFLINE_COOLDOWN_MS;
        return false;
      }
    }

    // Wait briefly for Firebase Auth state restoration so an expired cached token
    // can be checked cleanly before Firestore initiates a stream.
    if (typeof auth.authStateReady === 'function') {
      await Promise.race([
        auth.authStateReady().catch(() => undefined),
        new Promise<void>((resolve) => setTimeout(resolve, 1500)),
      ]);
    }
    if (auth.currentUser) {
      const tokenReady = await ensureAuthTokenReachable(auth.currentUser);
      if (!tokenReady) {
        return false;
      }
    }

    let timeoutId: ReturnType<typeof setTimeout> | null = null;
    try {
      let quotaHit = false;
      const probePromise = getDocFromServer(doc(db, 'test', 'connection'))
        .then(() => true)
        .catch((error: unknown) => {
          if (isFirestoreQuotaError(error)) {
            quotaHit = true;
            return false;
          }
          if (isFirestoreOfflineError(error)) {
            return false;
          }
          // Any server-originated response (e.g. permission-denied on test/connection)
          // confirms Cloud Firestore backend reachability.
          return true;
        });

      const watchdogPromise = new Promise<'timeout'>((resolve) => {
        timeoutId = setTimeout(() => resolve('timeout'), FIRESTORE_PROBE_TIMEOUT_MS);
      });

      const outcome = await Promise.race([probePromise, watchdogPromise]);
      if (timeoutId !== null) {
        clearTimeout(timeoutId);
        timeoutId = null;
      }

      if (quotaHit) {
        await pauseFirestoreQuota();
        return false;
      }
      if (outcome === 'timeout' || outcome === false) {
        await pauseFirestoreNetwork(
          'Firestore cloud vault unreachable right now; continuing in local vault mode.',
        );
        return false;
      }
      firestoreNetworkPaused = false;
      firestorePausedUntilMs = 0;
      return true;
    } catch (error) {
      if (timeoutId !== null) clearTimeout(timeoutId);
      if (isFirestoreQuotaError(error)) {
        await pauseFirestoreQuota();
      } else if (isFirestoreOfflineError(error)) {
        await pauseFirestoreNetwork(
          'Firestore cloud vault unreachable right now; continuing in local vault mode.',
        );
      }
      return false;
    } finally {
      firestoreCheckPromise = null;
    }
  })();

  return firestoreCheckPromise;
}

if (typeof window !== 'undefined') {
  window.addEventListener('online', () => {
    firestorePausedUntilMs = 0;
    if (firestoreNetworkPaused && !isFirestoreQuotaPaused()) {
      void testConnection({ forceRetry: true });
    }
  });
}
void testConnection();

export function subscribeVaultAuth(cb: (user: User | null) => void): () => void {
  return onAuthStateChanged(auth, cb);
}

export function getVaultAuthEnvironment() {
  return detectVaultAuthEnvironment();
}

export async function consumeCloudVaultRedirectResult(): Promise<User | null> {
  try {
    const res = await getRedirectResult(auth);
    return res?.user ?? null;
  } catch (error) {
    const code =
      typeof error === 'object' && error !== null && 'code' in error
        ? String((error as { code?: unknown }).code ?? '')
        : '';
    if (code === 'auth/no-auth-event' || isFirestoreOfflineError(error)) {
      return null;
    }
    console.warn('Google Redirect auth completion warning:', error);
    return null;
  }
}

export async function signInCloudVaultGoogle(
  mode: 'auto' | 'popup' | 'redirect' = 'auto',
): Promise<User | null> {
  const provider = new GoogleAuthProvider();
  provider.setCustomParameters({ prompt: 'select_account' });
  const env = detectVaultAuthEnvironment();
  const useRedirect =
    mode === 'redirect' || (mode === 'auto' && env.recommendedMethod === 'redirect');

  if (useRedirect) {
    await signInWithRedirect(auth, provider);
    return null;
  }

  try {
    const cred = await signInWithPopup(auth, provider);
    return cred.user;
  } catch (error) {
    const code =
      typeof error === 'object' && error !== null && 'code' in error
        ? String((error as { code?: unknown }).code ?? '')
        : '';
    if (
      !env.isIframe &&
      (code === 'auth/popup-blocked' || code === 'auth/operation-not-supported-in-this-environment')
    ) {
      await signInWithRedirect(auth, provider);
      return null;
    }
    throw error;
  }
}

export async function signOutCloudVault(): Promise<void> {
  await signOut(auth);
}

function stripUndefinedDeep<T>(value: T): T {
  if (Array.isArray(value)) {
    return value.map((item) => stripUndefinedDeep(item)) as T;
  }
  if (value && typeof value === 'object') {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      if (v !== undefined) {
        out[k] = stripUndefinedDeep(v);
      }
    }
    return out as T;
  }
  return value;
}

export function isFirestoreOfflineError(error: unknown): boolean {
  return classifyFirestoreConnectivityError(error) === 'offline';
}

const knownSubcollectionDocsByUid = new Map<
  string,
  { trades: Set<string>; paperPositions: Set<string>; dossiers: Set<string> }
>();
const syncedSubcollectionSigByKey = new Map<string, string>();
const syncedShardHashByKey = new Map<string, string>();
const syncedProfileWorkspaceByUid = new Map<string, string>();

async function ensureKnownSubcollectionIds(uid: string): Promise<
  | { ok: true; entry: { trades: Set<string>; paperPositions: Set<string>; dossiers: Set<string> } }
  | { ok: false; quotaExceeded?: boolean }
> {
  const cached = knownSubcollectionDocsByUid.get(uid);
  if (cached) return { ok: true, entry: cached };

  const basePath = `users/${uid}`;
  let offlineHit = false;
  let quotaHit = false;
  const res = await runWithFirestoreDeadline(() =>
    Promise.all([
      getDocs(query(collection(db, 'users', uid, 'trades'), where('ownerId', '==', uid), limit(250))).catch(
        (err) => {
          if (isFirestoreQuotaError(err)) {
            quotaHit = true;
            return null;
          }
          if (isFirestoreOfflineError(err)) {
            offlineHit = true;
            return null;
          }
          return handleFirestoreError(err, OperationType.LIST, `${basePath}/trades`);
        },
      ),
      getDocs(
        query(collection(db, 'users', uid, 'paperPositions'), where('ownerId', '==', uid), limit(250)),
      ).catch((err) => {
        if (isFirestoreQuotaError(err)) {
          quotaHit = true;
          return null;
        }
        if (isFirestoreOfflineError(err)) {
          offlineHit = true;
          return null;
        }
        return handleFirestoreError(err, OperationType.LIST, `${basePath}/paperPositions`);
      }),
      getDocs(query(collection(db, 'users', uid, 'dossiers'), where('ownerId', '==', uid), limit(250))).catch(
        (err) => {
          if (isFirestoreQuotaError(err)) {
            quotaHit = true;
            return null;
          }
          if (isFirestoreOfflineError(err)) {
            offlineHit = true;
            return null;
          }
          return handleFirestoreError(err, OperationType.LIST, `${basePath}/dossiers`);
        },
      ),
    ]),
  );

  if (res.timedOut) {
    return { ok: false };
  }
  const [trSnap, posSnap, dosSnap] = res.value;
  if (quotaHit) {
    await pauseFirestoreQuota();
    return { ok: false, quotaExceeded: true };
  }
  if (offlineHit || !trSnap || !posSnap || !dosSnap) {
    await pauseFirestoreNetwork();
    return { ok: false };
  }

  const entry = {
    trades: new Set<string>(trSnap.docs.map((d) => d.id)),
    paperPositions: new Set<string>(posSnap.docs.map((d) => d.id)),
    dossiers: new Set<string>(dosSnap.docs.map((d) => d.id)),
  };
  knownSubcollectionDocsByUid.set(uid, entry);
  return { ok: true, entry };
}

export interface SaveFirestoreVaultResult {
  synced: boolean;
  offline?: boolean;
  quotaExceeded?: boolean;
  quotaMessage?: string;
  upgradeUrl?: string;
  hash: string;
}

export async function saveSnapshotToFirestoreVault(
  user: User,
  snapshot: JarvisVaultSnapshot,
  options?: { forceRetry?: boolean },
): Promise<SaveFirestoreVaultResult> {
  const uid = user.uid;
  const cloudHashes = computeCloudVaultFingerprints(snapshot);
  const safeHash = cloudHashes.global;
  const localFp = computeVaultFingerprint(snapshot);

  if (isFirestoreQuotaPaused() && !options?.forceRetry) {
    return {
      synced: false,
      offline: true,
      quotaExceeded: true,
      quotaMessage: FIRESTORE_QUOTA_NOTICE,
      upgradeUrl: FIRESTORE_UPGRADE_CONSOLE_URL,
      hash: safeHash,
    };
  }

  const onlineReady = await ensureFirestoreNetworkOnline({ forceRetry: options?.forceRetry });
  if (!onlineReady) {
    const quotaPaused = isFirestoreQuotaPaused();
    return {
      synced: false,
      offline: true,
      quotaExceeded: quotaPaused,
      quotaMessage: quotaPaused ? FIRESTORE_QUOTA_NOTICE : undefined,
      upgradeUrl: quotaPaused ? FIRESTORE_UPGRADE_CONSOLE_URL : undefined,
      hash: safeHash,
    };
  }
  const tokenReady = await ensureAuthTokenReachable(user);
  if (!tokenReady) {
    return {
      synced: false,
      offline: true,
      hash: safeHash,
    };
  }

  const profilePath = `users/${uid}`;
  const profileRef = doc(db, 'users', uid);
  const snapshotIso = (snapshot.savedAtUtc && snapshot.savedAtUtc.length >= 10
    ? snapshot.savedAtUtc
    : new Date().toISOString()
  ).slice(0, 40);
  const safeWorkspaceId = sanitizeFirestoreKey(snapshot.activeWorkspaceId || 'prop-100k');
  const displayLabel = (user.displayName || 'JARVIS Operator').trim().slice(0, 80) || 'JARVIS Operator';
  const payloadVersion = Math.max(1, Math.floor(Date.now() / 1000));

  // Keep shard documents compact (< 10 KiB total) by storing growing trades, positions,
  // and full asset dossiers exclusively in their dedicated Firestore subcollections.
  const shardPayloads: Array<{
    shardId: 'workspaces' | 'dossiers' | 'hub';
    shardType: 'WORKSPACES' | 'DOSSIERS' | 'HUB_AND_MEMORY';
    shardHash: string;
    dataMap: Record<string, unknown>;
  }> = [
    {
      shardId: 'workspaces',
      shardType: 'WORKSPACES',
      shardHash: cloudHashes.workspaces,
      dataMap: stripUndefinedDeep({
        activeWorkspaceId: snapshot.activeWorkspaceId,
        workspaces: snapshot.workspaces.slice(0, 12).map((ws) => ({
          ...ws,
          paperPositions: [],
          trades: [],
          ruleWeights: ws.ruleWeights.slice(0, 40),
        })),
      }),
    },
    {
      shardId: 'dossiers',
      shardType: 'DOSSIERS',
      shardHash: cloudHashes.dossiers,
      dataMap: stripUndefinedDeep({
        assetDossiers: {},
        subcollectionManaged: true,
        assetSymbols: Object.keys(snapshot.assetDossiers).sort().slice(0, 60),
      }),
    },
    {
      shardId: 'hub',
      shardType: 'HUB_AND_MEMORY',
      shardHash: cloudHashes.hub,
      dataMap: stripUndefinedDeep({
        autonomousHub: {
          ...snapshot.autonomousHub,
          lastScannerResult: snapshot.autonomousHub.lastScannerResult
            ? {
                ...snapshot.autonomousHub.lastScannerResult,
                assets: snapshot.autonomousHub.lastScannerResult.assets.slice(0, 8),
              }
            : null,
          latestBacktest: snapshot.autonomousHub.latestBacktest
            ? {
                ...snapshot.autonomousHub.latestBacktest,
                trades: snapshot.autonomousHub.latestBacktest.trades.slice(0, 15),
                equityCurve: snapshot.autonomousHub.latestBacktest.equityCurve.slice(-30),
              }
            : null,
          epochHistory: snapshot.autonomousHub.epochHistory.slice(0, 8),
          autonomousFeedLog: snapshot.autonomousHub.autonomousFeedLog.slice(0, 10),
        },
        memoryEntries: snapshot.memoryEntries.slice(0, 60),
        routines: snapshot.routines.slice(0, 25),
      }),
    },
  ];

  const quotaResult = (): SaveFirestoreVaultResult => ({
    synced: false,
    offline: true,
    quotaExceeded: true,
    quotaMessage: FIRESTORE_QUOTA_NOTICE,
    upgradeUrl: FIRESTORE_UPGRADE_CONSOLE_URL,
    hash: safeHash,
  });

  const changedShards = shardPayloads.filter(
    (s) => syncedShardHashByKey.get(`${uid}:${s.shardId}`) !== s.shardHash,
  );
  const profileNeedsCheck =
    !syncedProfileWorkspaceByUid.has(uid) ||
    syncedProfileWorkspaceByUid.get(uid) !== safeWorkspaceId;

  // Ensure the root /users/{uid} profile exists before listing or writing subcollections
  if (profileNeedsCheck) {
    let profileSnap;
    try {
      const res = await runWithFirestoreDeadline(() => getDoc(profileRef));
      if (res.timedOut) {
        return { synced: false, offline: true, hash: safeHash };
      }
      profileSnap = res.value;
    } catch (error) {
      if (isFirestoreQuotaError(error)) {
        await pauseFirestoreQuota();
        return quotaResult();
      }
      if (isFirestoreOfflineError(error)) {
        await pauseFirestoreNetwork();
        return { synced: false, offline: true, hash: safeHash };
      }
      handleFirestoreError(error, OperationType.GET, profilePath);
    }

    if (!profileSnap.exists()) {
      const batch = writeBatch(db);
      batch.set(profileRef, {
        ownerId: uid,
        displayLabel,
        activeWorkspaceId: safeWorkspaceId,
        vaultStatus: 'ACTIVE',
        schemaVersion: 2,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      for (const s of shardPayloads) {
        const shardRef = doc(db, 'users', uid, 'vaultShards', s.shardId);
        batch.set(shardRef, {
          ownerId: uid,
          shardType: s.shardType,
          payloadVersion,
          snapshotIso,
          contentHash: s.shardHash,
          dataMap: s.dataMap,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      }
      try {
        const commitRes = await runWithFirestoreDeadline(() => batch.commit());
        if (commitRes.timedOut) {
          return { synced: false, offline: true, hash: safeHash };
        }
        syncedProfileWorkspaceByUid.set(uid, safeWorkspaceId);
        for (const s of shardPayloads) {
          syncedShardHashByKey.set(`${uid}:${s.shardId}`, s.shardHash);
        }
      } catch (error) {
        if (isFirestoreQuotaError(error)) {
          await pauseFirestoreQuota();
          return quotaResult();
        }
        if (isFirestoreOfflineError(error)) {
          await pauseFirestoreNetwork();
          return { synced: false, offline: true, hash: safeHash };
        }
        handleFirestoreError(error, OperationType.WRITE, `${profilePath}/vaultShards`);
      }
    } else {
      const remoteWsId = String(profileSnap.data()?.activeWorkspaceId ?? '');
      if (remoteWsId !== safeWorkspaceId) {
        try {
          const updateRes = await runWithFirestoreDeadline(() =>
            updateDoc(profileRef, {
              activeWorkspaceId: safeWorkspaceId,
              updatedAt: serverTimestamp(),
            }),
          );
          if (updateRes.timedOut) {
            return { synced: false, offline: true, hash: safeHash };
          }
          syncedProfileWorkspaceByUid.set(uid, safeWorkspaceId);
        } catch (error) {
          if (isFirestoreQuotaError(error)) {
            await pauseFirestoreQuota();
            return quotaResult();
          }
          if (isFirestoreOfflineError(error)) {
            await pauseFirestoreNetwork();
            return { synced: false, offline: true, hash: safeHash };
          }
          handleFirestoreError(error, OperationType.UPDATE, profilePath);
        }
      } else {
        syncedProfileWorkspaceByUid.set(uid, safeWorkspaceId);
      }
    }
  }

  // Fast in-memory delta check: avoid subcollection list queries once IDs are cached & nothing changed
  const knownResult = await ensureKnownSubcollectionIds(uid);
  if (!knownResult.ok) {
    if (knownResult.quotaExceeded) {
      return quotaResult();
    }
    return { synced: false, offline: true, hash: safeHash };
  }
  const knownIds = knownResult.entry;
  const subPayloads = buildSubcollectionVaultPayloads(snapshot);
  const createQueue: Array<{ ref: ReturnType<typeof doc>; data: Record<string, unknown>; path: string; setKey: () => void }> = [];
  const updateQueue: Array<{ ref: ReturnType<typeof doc>; data: Record<string, unknown>; path: string; setKey: () => void }> = [];

  for (const tr of subPayloads.trades) {
    const cacheKey = `${uid}:trades:${tr.docId}`;
    const docRef = doc(db, 'users', uid, 'trades', tr.docId);
    const cleanPayload = stripUndefinedDeep(tr.payloadMap);
    if (!knownIds.trades.has(tr.docId)) {
      createQueue.push({
        ref: docRef,
        path: `${profilePath}/trades/${tr.docId}`,
        data: {
          ownerId: uid,
          workspaceId: tr.workspaceId,
          symbol: tr.symbol,
          createdAtUtc: tr.createdAtUtc,
          rMultiple: tr.rMultiple,
          payloadMap: cleanPayload,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        },
        setKey: () => {
          knownIds.trades.add(tr.docId);
          syncedSubcollectionSigByKey.set(cacheKey, tr.signature);
        },
      });
    } else if (syncedSubcollectionSigByKey.get(cacheKey) !== tr.signature) {
      updateQueue.push({
        ref: docRef,
        path: `${profilePath}/trades/${tr.docId}`,
        data: {
          rMultiple: tr.rMultiple,
          payloadMap: cleanPayload,
          updatedAt: serverTimestamp(),
        },
        setKey: () => syncedSubcollectionSigByKey.set(cacheKey, tr.signature),
      });
    }
  }

  for (const pos of subPayloads.paperPositions) {
    const cacheKey = `${uid}:paperPositions:${pos.docId}`;
    const docRef = doc(db, 'users', uid, 'paperPositions', pos.docId);
    const cleanPayload = stripUndefinedDeep(pos.payloadMap);
    if (!knownIds.paperPositions.has(pos.docId)) {
      createQueue.push({
        ref: docRef,
        path: `${profilePath}/paperPositions/${pos.docId}`,
        data: {
          ownerId: uid,
          workspaceId: pos.workspaceId,
          symbol: pos.symbol,
          status: pos.status,
          openedAtUtc: pos.openedAtUtc,
          payloadMap: cleanPayload,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        },
        setKey: () => {
          knownIds.paperPositions.add(pos.docId);
          syncedSubcollectionSigByKey.set(cacheKey, pos.signature);
        },
      });
    } else if (syncedSubcollectionSigByKey.get(cacheKey) !== pos.signature) {
      updateQueue.push({
        ref: docRef,
        path: `${profilePath}/paperPositions/${pos.docId}`,
        data: {
          status: pos.status,
          payloadMap: cleanPayload,
          updatedAt: serverTimestamp(),
        },
        setKey: () => syncedSubcollectionSigByKey.set(cacheKey, pos.signature),
      });
    }
  }

  for (const dos of subPayloads.dossiers) {
    const cacheKey = `${uid}:dossiers:${dos.docId}`;
    const docRef = doc(db, 'users', uid, 'dossiers', dos.docId);
    const cleanPayload = stripUndefinedDeep(dos.payloadMap);
    if (!knownIds.dossiers.has(dos.docId)) {
      createQueue.push({
        ref: docRef,
        path: `${profilePath}/dossiers/${dos.docId}`,
        data: {
          ownerId: uid,
          symbol: dos.symbol,
          updatedAtUtc: dos.updatedAtUtc,
          payloadMap: cleanPayload,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        },
        setKey: () => {
          knownIds.dossiers.add(dos.docId);
          syncedSubcollectionSigByKey.set(cacheKey, dos.signature);
        },
      });
    } else if (syncedSubcollectionSigByKey.get(cacheKey) !== dos.signature) {
      updateQueue.push({
        ref: docRef,
        path: `${profilePath}/dossiers/${dos.docId}`,
        data: {
          updatedAtUtc: dos.updatedAtUtc,
          payloadMap: cleanPayload,
          updatedAt: serverTimestamp(),
        },
        setKey: () => syncedSubcollectionSigByKey.set(cacheKey, dos.signature),
      });
    }
  }

  const remainingChangedShards = shardPayloads.filter(
    (s) => syncedShardHashByKey.get(`${uid}:${s.shardId}`) !== s.shardHash,
  );

  if (
    remainingChangedShards.length === 0 &&
    createQueue.length === 0 &&
    updateQueue.length === 0
  ) {
    return { synced: true, hash: safeHash || localFp };
  }

  for (const s of changedShards) {
    if (syncedShardHashByKey.get(`${uid}:${s.shardId}`) === s.shardHash) continue;
    const shardPath = `${profilePath}/vaultShards/${s.shardId}`;
    const shardRef = doc(db, 'users', uid, 'vaultShards', s.shardId);
    let existingShard;
    try {
      const shardRes = await runWithFirestoreDeadline(() => getDoc(shardRef));
      if (shardRes.timedOut) {
        return { synced: false, offline: true, hash: safeHash };
      }
      existingShard = shardRes.value;
    } catch (error) {
      if (isFirestoreQuotaError(error)) {
        await pauseFirestoreQuota();
        return quotaResult();
      }
      if (isFirestoreOfflineError(error)) {
        await pauseFirestoreNetwork();
        return { synced: false, offline: true, hash: safeHash };
      }
      handleFirestoreError(error, OperationType.GET, shardPath);
    }

    if (!existingShard.exists()) {
      const batch = writeBatch(db);
      batch.set(shardRef, {
        ownerId: uid,
        shardType: s.shardType,
        payloadVersion,
        snapshotIso,
        contentHash: s.shardHash,
        dataMap: s.dataMap,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      try {
        const createRes = await runWithFirestoreDeadline(() => batch.commit());
        if (createRes.timedOut) {
          return { synced: false, offline: true, hash: safeHash };
        }
        syncedShardHashByKey.set(`${uid}:${s.shardId}`, s.shardHash);
      } catch (error) {
        if (isFirestoreQuotaError(error)) {
          await pauseFirestoreQuota();
          return quotaResult();
        }
        if (isFirestoreOfflineError(error)) {
          await pauseFirestoreNetwork();
          return { synced: false, offline: true, hash: safeHash };
        }
        handleFirestoreError(error, OperationType.CREATE, shardPath);
      }
    } else if (existingShard.data()?.contentHash !== s.shardHash) {
      try {
        const patchRes = await runWithFirestoreDeadline(() =>
          updateDoc(shardRef, {
            payloadVersion,
            snapshotIso,
            contentHash: s.shardHash,
            dataMap: s.dataMap,
            updatedAt: serverTimestamp(),
          }),
        );
        if (patchRes.timedOut) {
          return { synced: false, offline: true, hash: safeHash };
        }
        syncedShardHashByKey.set(`${uid}:${s.shardId}`, s.shardHash);
      } catch (error) {
        if (isFirestoreQuotaError(error)) {
          await pauseFirestoreQuota();
          return quotaResult();
        }
        if (isFirestoreOfflineError(error)) {
          await pauseFirestoreNetwork();
          return { synced: false, offline: true, hash: safeHash };
        }
        handleFirestoreError(error, OperationType.UPDATE, shardPath);
      }
    } else {
      syncedShardHashByKey.set(`${uid}:${s.shardId}`, s.shardHash);
    }
  }

  for (let i = 0; i < createQueue.length; i += 350) {
    const chunk = createQueue.slice(i, i + 350);
    const batch = writeBatch(db);
    for (const item of chunk) {
      batch.set(item.ref, item.data);
    }
    try {
      const batchRes = await runWithFirestoreDeadline(() => batch.commit());
      if (batchRes.timedOut) {
        return { synced: false, offline: true, hash: safeHash };
      }
      for (const item of chunk) item.setKey();
    } catch (error) {
      if (isFirestoreQuotaError(error)) {
        await pauseFirestoreQuota();
        return quotaResult();
      }
      if (isFirestoreOfflineError(error)) {
        await pauseFirestoreNetwork();
        return { synced: false, offline: true, hash: safeHash };
      }
      handleFirestoreError(error, OperationType.CREATE, chunk[0]?.path ?? `${profilePath}/trades`);
    }
  }

  for (const item of updateQueue) {
    try {
      const updRes = await runWithFirestoreDeadline(() => updateDoc(item.ref, item.data));
      if (updRes.timedOut) {
        return { synced: false, offline: true, hash: safeHash };
      }
      item.setKey();
    } catch (error) {
      if (isFirestoreQuotaError(error)) {
        await pauseFirestoreQuota();
        return quotaResult();
      }
      if (isFirestoreOfflineError(error)) {
        await pauseFirestoreNetwork();
        return { synced: false, offline: true, hash: safeHash };
      }
      handleFirestoreError(error, OperationType.UPDATE, item.path);
    }
  }

  return { synced: true, hash: safeHash };
}

export async function loadSnapshotFromFirestoreVault(
  user: User,
  options?: { forceRetry?: boolean },
): Promise<Partial<JarvisVaultSnapshot> | null> {
  const uid = user.uid;
  const onlineReady = await ensureFirestoreNetworkOnline({ forceRetry: options?.forceRetry });
  if (!onlineReady) {
    return null;
  }
  const tokenReady = await ensureAuthTokenReachable(user);
  if (!tokenReady) {
    return null;
  }
  const profilePath = `users/${uid}`;
  let profileSnap;
  try {
    const res = await runWithFirestoreDeadline(() => getDoc(doc(db, 'users', uid)));
    if (res.timedOut) {
      return null;
    }
    profileSnap = res.value;
  } catch (error) {
    if (isFirestoreQuotaError(error)) {
      await pauseFirestoreQuota();
      return null;
    }
    if (isFirestoreOfflineError(error)) {
      await pauseFirestoreNetwork();
      return null;
    }
    handleFirestoreError(error, OperationType.GET, profilePath);
  }
  if (!profileSnap.exists()) return null;

  const remoteWsId = String(profileSnap.data()?.activeWorkspaceId ?? '');
  if (remoteWsId) {
    syncedProfileWorkspaceByUid.set(uid, remoteWsId);
  }

  let quotaHit = false;
  const batchReadRes = await runWithFirestoreDeadline(() =>
    Promise.all([
      getDoc(doc(db, 'users', uid, 'vaultShards', 'workspaces')).catch((err) => {
        if (isFirestoreQuotaError(err)) {
          quotaHit = true;
          return null;
        }
        if (isFirestoreOfflineError(err)) return null;
        return handleFirestoreError(err, OperationType.GET, `${profilePath}/vaultShards/workspaces`);
      }),
      getDoc(doc(db, 'users', uid, 'vaultShards', 'dossiers')).catch((err) => {
        if (isFirestoreQuotaError(err)) {
          quotaHit = true;
          return null;
        }
        if (isFirestoreOfflineError(err)) return null;
        return handleFirestoreError(err, OperationType.GET, `${profilePath}/vaultShards/dossiers`);
      }),
      getDoc(doc(db, 'users', uid, 'vaultShards', 'hub')).catch((err) => {
        if (isFirestoreQuotaError(err)) {
          quotaHit = true;
          return null;
        }
        if (isFirestoreOfflineError(err)) return null;
        return handleFirestoreError(err, OperationType.GET, `${profilePath}/vaultShards/hub`);
      }),
      getDocs(query(collection(db, 'users', uid, 'trades'), where('ownerId', '==', uid), limit(250))).catch(
        (err) => {
          if (isFirestoreQuotaError(err)) {
            quotaHit = true;
            return null;
          }
          if (isFirestoreOfflineError(err)) return null;
          return handleFirestoreError(err, OperationType.LIST, `${profilePath}/trades`);
        },
      ),
      getDocs(
        query(collection(db, 'users', uid, 'paperPositions'), where('ownerId', '==', uid), limit(250)),
      ).catch((err) => {
        if (isFirestoreQuotaError(err)) {
          quotaHit = true;
          return null;
        }
        if (isFirestoreOfflineError(err)) return null;
        return handleFirestoreError(err, OperationType.LIST, `${profilePath}/paperPositions`);
      }),
      getDocs(query(collection(db, 'users', uid, 'dossiers'), where('ownerId', '==', uid), limit(250))).catch(
        (err) => {
          if (isFirestoreQuotaError(err)) {
            quotaHit = true;
            return null;
          }
          if (isFirestoreOfflineError(err)) return null;
          return handleFirestoreError(err, OperationType.LIST, `${profilePath}/dossiers`);
        },
      ),
    ]),
  );

  if (quotaHit) {
    await pauseFirestoreQuota();
    return null;
  }

  if (batchReadRes.timedOut) {
    return null;
  }

  const [wsRes, dossierRes, hubRes, trSnap, posSnap, dosSnap] = batchReadRes.value;

  if (wsRes?.exists() && wsRes.data()?.contentHash) {
    syncedShardHashByKey.set(`${uid}:workspaces`, String(wsRes.data()!.contentHash));
  }
  if (dossierRes?.exists() && dossierRes.data()?.contentHash) {
    syncedShardHashByKey.set(`${uid}:dossiers`, String(dossierRes.data()!.contentHash));
  }
  if (hubRes?.exists() && hubRes.data()?.contentHash) {
    syncedShardHashByKey.set(`${uid}:hub`, String(hubRes.data()!.contentHash));
  }

  if (trSnap && posSnap && dosSnap) {
    // Populate known subcollection doc IDs for fast diff writes
    knownSubcollectionDocsByUid.set(uid, {
      trades: new Set<string>(trSnap.docs.map((d) => d.id)),
      paperPositions: new Set<string>(posSnap.docs.map((d) => d.id)),
      dossiers: new Set<string>(dosSnap.docs.map((d) => d.id)),
    });
  }

  const wsMap = (wsRes?.exists() ? wsRes.data()?.dataMap : null) as
    | { activeWorkspaceId?: string; workspaces?: JarvisVaultSnapshot['workspaces'] }
    | null;
  const dossierMap = (dossierRes?.exists() ? dossierRes.data()?.dataMap : null) as
    | { assetDossiers?: JarvisVaultSnapshot['assetDossiers'] }
    | null;
  const hubMap = (hubRes?.exists() ? hubRes.data()?.dataMap : null) as
    | {
        autonomousHub?: JarvisVaultSnapshot['autonomousHub'];
        memoryEntries?: JarvisVaultSnapshot['memoryEntries'];
        routines?: JarvisVaultSnapshot['routines'];
      }
    | null;

  if (!wsMap && !dossierMap && !hubMap && !trSnap?.size && !posSnap?.size && !dosSnap?.size) {
    return null;
  }

  const baseSnapshot: Partial<JarvisVaultSnapshot> = {
    schemaVersion: 2,
    activeWorkspaceId: wsMap?.activeWorkspaceId,
    workspaces: wsMap?.workspaces ?? [],
    assetDossiers: dossierMap?.assetDossiers ?? {},
    autonomousHub: hubMap?.autonomousHub,
    memoryEntries: hubMap?.memoryEntries ?? [],
    routines: hubMap?.routines ?? [],
  };

  const merged = mergeSubcollectionDocsIntoSnapshot(baseSnapshot, {
    trades: trSnap?.docs.map((d) => d.data() as { workspaceId?: string; payloadMap?: Record<string, unknown> }) ?? [],
    paperPositions:
      posSnap?.docs.map((d) => d.data() as { workspaceId?: string; payloadMap?: Record<string, unknown> }) ?? [],
    dossiers:
      dosSnap?.docs.map((d) => d.data() as { symbol?: string; payloadMap?: Record<string, unknown> }) ?? [],
  });

  // Seed subcollection signature cache from loaded cloud records to avoid redundant re-writes
  if (merged.workspaces && merged.autonomousHub) {
    const seededSub = buildSubcollectionVaultPayloads({
      schemaVersion: 2,
      savedAtUtc: new Date().toISOString(),
      activeWorkspaceId: merged.activeWorkspaceId ?? 'prop-100k',
      workspaces: merged.workspaces,
      assetDossiers: merged.assetDossiers ?? {},
      autonomousHub: merged.autonomousHub,
      memoryEntries: merged.memoryEntries ?? [],
      routines: merged.routines ?? [],
    });
    for (const tr of seededSub.trades) {
      syncedSubcollectionSigByKey.set(`${uid}:trades:${tr.docId}`, tr.signature);
    }
    for (const pos of seededSub.paperPositions) {
      syncedSubcollectionSigByKey.set(`${uid}:paperPositions:${pos.docId}`, pos.signature);
    }
    for (const dos of seededSub.dossiers) {
      syncedSubcollectionSigByKey.set(`${uid}:dossiers:${dos.docId}`, dos.signature);
    }
  }

  return merged;
}
