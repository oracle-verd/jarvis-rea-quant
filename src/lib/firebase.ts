import { initializeApp } from 'firebase/app';
import {
  getAuth,
  GoogleAuthProvider,
  onAuthStateChanged,
  signInWithPopup,
  signOut,
  type User,
} from 'firebase/auth';
import {
  doc,
  getDoc,
  getDocFromServer,
  getFirestore,
  initializeFirestore,
  serverTimestamp,
  updateDoc,
  writeBatch,
} from 'firebase/firestore';
import firebaseConfig from '../../firebase-applet-config.json';
import {
  computeVaultFingerprint,
  type JarvisVaultSnapshot,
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

async function testConnection(): Promise<void> {
  if (typeof navigator !== 'undefined' && !navigator.onLine) {
    if (typeof window !== 'undefined') {
      window.addEventListener(
        'online',
        () => {
          void testConnection();
        },
        { once: true },
      );
    }
    return;
  }
  try {
    await getDocFromServer(doc(db, 'test', 'connection'));
  } catch (error) {
    if (error instanceof Error && error.message.includes('the client is offline')) {
      console.warn('Firestore cloud vault unreachable right now; continuing in local vault mode.');
    }
  }
}
void testConnection();

export function subscribeVaultAuth(cb: (user: User | null) => void): () => void {
  return onAuthStateChanged(auth, cb);
}

export async function signInCloudVaultGoogle(): Promise<User | null> {
  const provider = new GoogleAuthProvider();
  provider.setCustomParameters({ prompt: 'select_account' });
  const cred = await signInWithPopup(auth, provider);
  return cred.user;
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

export async function saveSnapshotToFirestoreVault(
  user: User,
  snapshot: JarvisVaultSnapshot,
): Promise<{ synced: boolean; hash: string }> {
  const uid = user.uid;
  const safeHash = computeVaultFingerprint(snapshot);
  const profilePath = `users/${uid}`;
  const profileRef = doc(db, 'users', uid);

  const shardPayloads: Array<{
    shardId: 'workspaces' | 'dossiers' | 'hub';
    shardType: 'WORKSPACES' | 'DOSSIERS' | 'HUB_AND_MEMORY';
    dataMap: Record<string, unknown>;
  }> = [
    {
      shardId: 'workspaces',
      shardType: 'WORKSPACES',
      dataMap: stripUndefinedDeep({
        activeWorkspaceId: snapshot.activeWorkspaceId,
        workspaces: snapshot.workspaces.slice(0, 12).map((ws) => ({
          ...ws,
          paperPositions: ws.paperPositions.slice(0, 45),
          trades: ws.trades.slice(0, 80),
          ruleWeights: ws.ruleWeights.slice(0, 40),
        })),
      }),
    },
    {
      shardId: 'dossiers',
      shardType: 'DOSSIERS',
      dataMap: stripUndefinedDeep({
        assetDossiers: Object.fromEntries(
          Object.entries(snapshot.assetDossiers)
            .slice(0, 18)
            .map(([sym, dossier]) => [
              sym,
              {
                ...dossier,
                analyses: dossier.analyses.slice(0, 8).map((a) => ({
                  ...a,
                  rawAnalysis: a.rawAnalysis.slice(0, 2200),
                })),
                timeline: dossier.timeline.slice(0, 20),
                lessonsLearned: dossier.lessonsLearned.slice(0, 15),
              },
            ]),
        ),
      }),
    },
    {
      shardId: 'hub',
      shardType: 'HUB_AND_MEMORY',
      dataMap: stripUndefinedDeep({
        autonomousHub: {
          ...snapshot.autonomousHub,
          lastScannerResult: snapshot.autonomousHub.lastScannerResult
            ? {
                ...snapshot.autonomousHub.lastScannerResult,
                assets: snapshot.autonomousHub.lastScannerResult.assets.slice(0, 12),
              }
            : null,
          latestBacktest: snapshot.autonomousHub.latestBacktest
            ? {
                ...snapshot.autonomousHub.latestBacktest,
                trades: snapshot.autonomousHub.latestBacktest.trades.slice(0, 40),
                equityCurve: snapshot.autonomousHub.latestBacktest.equityCurve.slice(-80),
              }
            : null,
          epochHistory: snapshot.autonomousHub.epochHistory.slice(0, 10),
          autonomousFeedLog: snapshot.autonomousHub.autonomousFeedLog.slice(0, 30),
        },
        memoryEntries: snapshot.memoryEntries.slice(0, 60),
        routines: snapshot.routines.slice(0, 25),
      }),
    },
  ];

  let profileSnap;
  try {
    profileSnap = await getDoc(profileRef);
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, profilePath);
  }

  const safeWorkspaceId = sanitizeFirestoreKey(snapshot.activeWorkspaceId || 'prop-100k');
  const displayLabel = (user.displayName || 'JARVIS Operator').trim().slice(0, 80) || 'JARVIS Operator';
  const payloadVersion = Math.max(1, Math.floor(Date.now() / 1000));

  if (!profileSnap.exists()) {
    const batch = writeBatch(db);
    batch.set(profileRef, {
      ownerId: uid,
      displayLabel,
      activeWorkspaceId: safeWorkspaceId,
      vaultStatus: 'ACTIVE',
      schemaVersion: 1,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    for (const s of shardPayloads) {
      const shardRef = doc(db, 'users', uid, 'vaultShards', s.shardId);
      batch.set(shardRef, {
        ownerId: uid,
        shardType: s.shardType,
        payloadVersion,
        snapshotIso: snapshot.savedAtUtc.slice(0, 40),
        contentHash: safeHash,
        dataMap: s.dataMap,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }
    try {
      await batch.commit();
      return { synced: true, hash: safeHash };
    } catch (error) {
      handleFirestoreError(error, OperationType.WRITE, `${profilePath}/vaultShards`);
    }
  }

  // Update existing profile & shards only if contentHash changed
  try {
    await updateDoc(profileRef, {
      activeWorkspaceId: safeWorkspaceId,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, profilePath);
  }

  let anyUpdated = false;
  for (const s of shardPayloads) {
    const shardPath = `${profilePath}/vaultShards/${s.shardId}`;
    const shardRef = doc(db, 'users', uid, 'vaultShards', s.shardId);
    let existingShard;
    try {
      existingShard = await getDoc(shardRef);
    } catch (error) {
      handleFirestoreError(error, OperationType.GET, shardPath);
    }

    if (!existingShard.exists()) {
      const batch = writeBatch(db);
      batch.set(shardRef, {
        ownerId: uid,
        shardType: s.shardType,
        payloadVersion,
        snapshotIso: snapshot.savedAtUtc.slice(0, 40),
        contentHash: safeHash,
        dataMap: s.dataMap,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      try {
        await batch.commit();
        anyUpdated = true;
      } catch (error) {
        handleFirestoreError(error, OperationType.CREATE, shardPath);
      }
    } else if (existingShard.data()?.contentHash !== safeHash) {
      try {
        await updateDoc(shardRef, {
          payloadVersion,
          snapshotIso: snapshot.savedAtUtc.slice(0, 40),
          contentHash: safeHash,
          dataMap: s.dataMap,
          updatedAt: serverTimestamp(),
        });
        anyUpdated = true;
      } catch (error) {
        handleFirestoreError(error, OperationType.UPDATE, shardPath);
      }
    }
  }

  return { synced: anyUpdated, hash: safeHash };
}

export async function loadSnapshotFromFirestoreVault(
  user: User,
): Promise<Partial<JarvisVaultSnapshot> | null> {
  const uid = user.uid;
  const profilePath = `users/${uid}`;
  let profileSnap;
  try {
    profileSnap = await getDoc(doc(db, 'users', uid));
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, profilePath);
  }
  if (!profileSnap.exists()) return null;

  const [wsRes, dossierRes, hubRes] = await Promise.all([
    getDoc(doc(db, 'users', uid, 'vaultShards', 'workspaces')).catch((err) =>
      handleFirestoreError(err, OperationType.GET, `${profilePath}/vaultShards/workspaces`),
    ),
    getDoc(doc(db, 'users', uid, 'vaultShards', 'dossiers')).catch((err) =>
      handleFirestoreError(err, OperationType.GET, `${profilePath}/vaultShards/dossiers`),
    ),
    getDoc(doc(db, 'users', uid, 'vaultShards', 'hub')).catch((err) =>
      handleFirestoreError(err, OperationType.GET, `${profilePath}/vaultShards/hub`),
    ),
  ]);

  const wsMap = (wsRes.exists() ? wsRes.data()?.dataMap : null) as
    | { activeWorkspaceId?: string; workspaces?: JarvisVaultSnapshot['workspaces'] }
    | null;
  const dossierMap = (dossierRes.exists() ? dossierRes.data()?.dataMap : null) as
    | { assetDossiers?: JarvisVaultSnapshot['assetDossiers'] }
    | null;
  const hubMap = (hubRes.exists() ? hubRes.data()?.dataMap : null) as
    | {
        autonomousHub?: JarvisVaultSnapshot['autonomousHub'];
        memoryEntries?: JarvisVaultSnapshot['memoryEntries'];
        routines?: JarvisVaultSnapshot['routines'];
      }
    | null;

  if (!wsMap && !dossierMap && !hubMap) return null;

  return {
    schemaVersion: 1,
    activeWorkspaceId: wsMap?.activeWorkspaceId,
    workspaces: wsMap?.workspaces ?? [],
    assetDossiers: dossierMap?.assetDossiers ?? {},
    autonomousHub: hubMap?.autonomousHub,
    memoryEntries: hubMap?.memoryEntries ?? [],
    routines: hubMap?.routines ?? [],
  };
}
