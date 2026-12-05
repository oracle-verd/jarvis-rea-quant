import { useCallback, useEffect, useRef, useState } from 'react';
import type { User } from 'firebase/auth';
import { AutomationMemoryView } from './components/AutomationMemoryView';
import { BacktestTrainingView } from './components/BacktestTrainingView';
import { CoreCommandView } from './components/CoreCommandView';
import { HomeLandingView } from './components/HomeLandingView';
import { IctDexterView } from './components/IctDexterView';
import { LearningJournalView } from './components/LearningJournalView';
import { ReLabView } from './components/ReLabView';
import { ScannerDeskView } from './components/ScannerDeskView';
import { Sidebar } from './components/Sidebar';
import { TopBar } from './components/TopBar';
import { VoiceConsole } from './components/VoiceConsole';
import {
  AppBootstrapPayload,
  ArtifactSummary,
  BrokerAdapterEnvStatus,
  BrokerAdapterId,
  EvidenceReportItem,
  HostTelemetrySnapshot,
  JarvisMode,
  JournalPayload,
  JournalStats,
  NavSection,
  ReadinessStepState,
  RebuiltAppSummary,
  ThemeMode,
  TradingWorkspace,
  VaultSyncStatus,
  WorkspaceCapitalMetrics,
  WorkspaceState,
  WorkspaceSummaryItem,
} from './components/types';
import { IctVoiceDirective, useJarvisVoice } from './hooks/useJarvisVoice';
import { BacktestResult } from './lib/backtestEngine';
import {
  loadSnapshotFromFirestoreVault,
  saveSnapshotToFirestoreVault,
  signInCloudVaultGoogle,
  signOutCloudVault,
  subscribeVaultAuth,
} from './lib/firebase';
import { getNyKillzoneStatus } from './lib/ictDexter';
import { loadLocalVaultSnapshot, saveLocalVaultSnapshot } from './lib/idbVault';
import { RuleWeightRecord, TradeRecord } from './lib/learningJournal';
import { MARK57_ACCENTS, Mark57AccentId } from './lib/mark57Protocol';
import {
  computeVaultFingerprint,
  type JarvisVaultSnapshot,
  snapshotHasMeaningfulActivity,
} from './lib/vaultMerge';

const EMPTY_STATS: JournalStats = {
  totalTrades: 0,
  winRatePct: 0,
  processAdherencePct: 0,
  expectancyR: 0,
  quadrants: {
    GOOD_PROCESS_WIN: 0,
    GOOD_PROCESS_LOSS: 0,
    BAD_PROCESS_WIN: 0,
    BAD_PROCESS_LOSS: 0,
  },
  failureTagCounts: {},
};

export default function App() {
  const [activeSection, setActiveSection] = useState<NavSection>('home');
  const [themeMode, setThemeMode] = useState<ThemeMode>('dark');
  const [accentId, setAccentId] = useState<Mark57AccentId>('cyan');
  const [workspaceState, setWorkspaceState] = useState<WorkspaceState>({
    activeMode: 'CORE',
    sandboxVerified: false,
    maxRiskPct: 1.0,
    commandHistory: [],
  });
  const [activeWorkspace, setActiveWorkspace] = useState<TradingWorkspace | null>(null);
  const [workspaces, setWorkspaces] = useState<WorkspaceSummaryItem[]>([]);
  const [capitalMetrics, setCapitalMetrics] = useState<WorkspaceCapitalMetrics | null>(null);
  const [brokerEnvStatus, setBrokerEnvStatus] = useState<BrokerAdapterEnvStatus[]>([]);
  const [latestBacktest, setLatestBacktest] = useState<(BacktestResult & { dataSource?: string }) | null>(null);
  const [artifacts, setArtifacts] = useState<ArtifactSummary[]>([]);
  const [reports, setReports] = useState<EvidenceReportItem[]>([]);
  const [rebuiltApps, setRebuiltApps] = useState<RebuiltAppSummary[]>([]);
  const [trades, setTrades] = useState<TradeRecord[]>([]);
  const [ruleWeights, setRuleWeights] = useState<RuleWeightRecord[]>([]);
  const [journalStats, setJournalStats] = useState<JournalStats>(EMPTY_STATS);
  const [telemetry, setTelemetry] = useState<HostTelemetrySnapshot | null>(null);
  const [nyClock, setNyClock] = useState(() => getNyKillzoneStatus());
  const [togglingSandbox, setTogglingSandbox] = useState(false);
  const [autoSpeakReplies, setAutoSpeakReplies] = useState(false);
  const [ictDirective, setIctDirective] = useState<{ nonce: number; directive: IctVoiceDirective } | null>(null);
  const [vaultUser, setVaultUser] = useState<User | null>(null);
  const [vaultStatus, setVaultStatus] = useState<VaultSyncStatus>({
    userEmail: null,
    userDisplayName: null,
    signedIn: false,
    syncing: false,
    localSaved: false,
    cloudSaved: false,
    lastSyncedUtc: null,
    lastHash: null,
    autonomousCycles: 0,
    lastAutonomousCycleUtc: null,
    openPositionsCount: 0,
    dossiersCount: 0,
    error: null,
  });

  const vaultUserRef = useRef<User | null>(null);
  vaultUserRef.current = vaultUser;
  const lastMirroredHashRef = useRef<string | null>(null);
  const lastCloudHashRef = useRef<string | null>(null);

  const activeAccent = MARK57_ACCENTS.find((a) => a.id === accentId) ?? MARK57_ACCENTS[0];

  useEffect(() => {
    document.documentElement.classList.toggle('dark', themeMode === 'dark');
  }, [themeMode]);

  const handleVoiceStateSync = useCallback((state: WorkspaceState) => {
    setWorkspaceState(state);
  }, []);

  const handleRebuiltSync = useCallback(
    (payload: {
      rebuiltApp?: RebuiltAppSummary | null;
      artifacts?: ArtifactSummary[];
      reports?: EvidenceReportItem[];
      rebuiltApps?: RebuiltAppSummary[];
      state?: WorkspaceState;
    }) => {
      if (payload.state) setWorkspaceState(payload.state);
      if (payload.artifacts) setArtifacts(payload.artifacts);
      if (payload.reports) setReports(payload.reports);
      if (payload.rebuiltApps) {
        setRebuiltApps(payload.rebuiltApps);
      } else if (payload.rebuiltApp) {
        const app = payload.rebuiltApp;
        setRebuiltApps((prev) => [app, ...prev.filter((a) => a.appId !== app.appId)]);
      }
    },
    [],
  );

  const handleIctDirective = useCallback((directive: IctVoiceDirective) => {
    setActiveSection('ict');
    setIctDirective({ nonce: Date.now(), directive });
  }, []);

  const voice = useJarvisVoice(handleVoiceStateSync, handleRebuiltSync, handleIctDirective);

  useEffect(() => {
    const timer = window.setInterval(() => {
      setNyClock(getNyKillzoneStatus());
    }, 1000);
    return () => window.clearInterval(timer);
  }, []);

  const refreshTelemetry = useCallback(async () => {
    try {
      const resp = await fetch('/api/telemetry');
      if (resp.ok) {
        const data = await resp.json();
        if (data.telemetry) setTelemetry(data.telemetry);
      }
    } catch {
      // Ignore transient telemetry polling error
    }
  }, []);

  useEffect(() => {
    const id = window.setInterval(() => {
      void refreshTelemetry();
    }, 4000);
    return () => window.clearInterval(id);
  }, [refreshTelemetry]);

  const refreshWorkspaceState = useCallback(async () => {
    const [wsResp, btResp, journalResp] = await Promise.all([
      fetch('/api/workspaces'),
      fetch('/api/backtest/state'),
      fetch('/api/journal'),
    ]);
    if (wsResp.ok) {
      const wsData = await wsResp.json();
      if (wsData.activeWorkspace) setActiveWorkspace(wsData.activeWorkspace);
      if (wsData.workspaces) setWorkspaces(wsData.workspaces);
      if (wsData.capitalMetrics) setCapitalMetrics(wsData.capitalMetrics);
      if (wsData.brokerEnvStatus) setBrokerEnvStatus(wsData.brokerEnvStatus);
    }
    if (btResp.ok) {
      const btData = await btResp.json();
      if (btData.latestBacktest !== undefined) {
        setLatestBacktest(btData.latestBacktest);
      }
      if (btData.ruleWeights) {
        setRuleWeights(btData.ruleWeights);
      }
    }
    if (journalResp.ok) {
      const jData = (await journalResp.json()) as JournalPayload;
      setTrades(jData.trades);
      setRuleWeights(jData.ruleWeights);
      setJournalStats(jData.stats);
    }
  }, []);

  const loadAll = useCallback(async () => {
    const [stateResp, wsResp, btResp, logsResp, journalResp] = await Promise.all([
      fetch('/api/state'),
      fetch('/api/workspaces'),
      fetch('/api/backtest/state'),
      fetch('/api/rea/logs'),
      fetch('/api/journal'),
    ]);
    if (stateResp.ok) {
      const boot = (await stateResp.json()) as AppBootstrapPayload & {
        autonomousHub?: { continuousLoopEnabled?: boolean; cycleCount?: number; lastCycleUtc?: string | null };
      };
      setWorkspaceState(boot.state);
      setArtifacts(boot.artifacts);
      setJournalStats(boot.journalStats);
      if (boot.rebuiltApps) setRebuiltApps(boot.rebuiltApps);
      if (boot.telemetry) setTelemetry(boot.telemetry);
      if (boot.activeWorkspace) setActiveWorkspace(boot.activeWorkspace);
      if (boot.workspaces) setWorkspaces(boot.workspaces);
      if (boot.capitalMetrics) setCapitalMetrics(boot.capitalMetrics);
      if (boot.autonomousHub) {
        setVaultStatus((prev) => ({
          ...prev,
          autonomousCycles: boot.autonomousHub?.cycleCount ?? prev.autonomousCycles,
          lastAutonomousCycleUtc: boot.autonomousHub?.lastCycleUtc ?? prev.lastAutonomousCycleUtc,
        }));
      }
    }
    if (wsResp.ok) {
      const wsData = await wsResp.json();
      if (wsData.activeWorkspace) setActiveWorkspace(wsData.activeWorkspace);
      if (wsData.workspaces) setWorkspaces(wsData.workspaces);
      if (wsData.capitalMetrics) setCapitalMetrics(wsData.capitalMetrics);
      if (wsData.brokerEnvStatus) setBrokerEnvStatus(wsData.brokerEnvStatus);
    }
    if (btResp.ok) {
      const btData = await btResp.json();
      if (btData.latestBacktest) setLatestBacktest(btData.latestBacktest);
    }
    if (logsResp.ok) {
      const logData = await logsResp.json();
      setReports(logData.reports ?? []);
    }
    if (journalResp.ok) {
      const jData = (await journalResp.json()) as JournalPayload;
      setTrades(jData.trades);
      setRuleWeights(jData.ruleWeights);
      setJournalStats(jData.stats);
    }
  }, []);

  const syncVaultNow = useCallback(
    async (opts?: { userOverride?: User | null; forceCloud?: boolean }) => {
      if (typeof navigator !== 'undefined' && !navigator.onLine) return;
      const targetUser = opts?.userOverride !== undefined ? opts.userOverride : vaultUserRef.current;

      setVaultStatus((prev) => ({ ...prev, syncing: true, error: null }));
      try {
        const resp = await fetch('/api/vault/snapshot');
        if (!resp.ok) throw new Error('Failed to fetch vault snapshot from server.');
        const data = (await resp.json()) as {
          ok: boolean;
          snapshot?: JarvisVaultSnapshot;
        };
        if (!data.ok || !data.snapshot) return;

        const snap = data.snapshot;
        const fp = computeVaultFingerprint(snap);
        const openPos = snap.workspaces.reduce(
          (acc, ws) => acc + ws.paperPositions.filter((p) => p.status === 'OPEN').length,
          0,
        );
        const dossiersCount = Object.keys(snap.assetDossiers).length;

        if (fp !== lastMirroredHashRef.current) {
          await saveLocalVaultSnapshot(snap);
          lastMirroredHashRef.current = fp;
        }

        let cloudOk = Boolean(targetUser && lastCloudHashRef.current === fp);
        if (targetUser && (opts?.forceCloud || fp !== lastCloudHashRef.current)) {
          await saveSnapshotToFirestoreVault(targetUser, snap);
          lastCloudHashRef.current = fp;
          cloudOk = true;
        }

        setVaultStatus((prev) => ({
          ...prev,
          signedIn: Boolean(targetUser),
          userEmail: targetUser?.email ?? null,
          userDisplayName: targetUser?.displayName ?? null,
          syncing: false,
          localSaved: true,
          cloudSaved: cloudOk,
          lastSyncedUtc: new Date().toISOString(),
          lastHash: fp,
          autonomousCycles: snap.autonomousHub.cycleCount,
          lastAutonomousCycleUtc: snap.autonomousHub.lastCycleUtc,
          openPositionsCount: openPos,
          dossiersCount,
          error: null,
        }));
      } catch (err) {
        setVaultStatus((prev) => ({
          ...prev,
          syncing: false,
          error: err instanceof Error ? err.message : 'Vault sync error',
        }));
      }
    },
    [],
  );

  // Initial Zero-Reset Boot Sequence:
  // 1. Check IndexedDB local vault vs fresh server snapshot and restore missing state
  // 2. Load UI state
  // 3. Mirror updated snapshot cleanly
  useEffect(() => {
    let active = true;
    async function bootVaultAndState() {
      try {
        const [localSnap, serverResp] = await Promise.all([
          loadLocalVaultSnapshot(),
          fetch('/api/vault/snapshot').catch(() => null),
        ]);
        if (localSnap && serverResp && serverResp.ok) {
          const serverData = (await serverResp.json()) as {
            ok: boolean;
            snapshot?: JarvisVaultSnapshot;
          };
          if (
            serverData.ok &&
            serverData.snapshot &&
            snapshotHasMeaningfulActivity(localSnap) &&
            computeVaultFingerprint(localSnap) !== computeVaultFingerprint(serverData.snapshot)
          ) {
            await fetch('/api/vault/restore', {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({ snapshot: localSnap }),
            });
          }
        }
      } catch {
        // Proceed with server state if IndexedDB restore encounters a transient error
      }

      if (!active) return;
      await loadAll();
      if (!active) return;
      await syncVaultNow();
    }
    void bootVaultAndState();
    return () => {
      active = false;
    };
  }, [loadAll, syncVaultNow]);

  // Subscribe to Firebase Auth & pull/merge Cloud Vault on sign-in
  useEffect(() => {
    const unsub = subscribeVaultAuth((user) => {
      setVaultUser(user);
      setVaultStatus((prev) => ({
        ...prev,
        signedIn: Boolean(user),
        userEmail: user?.email ?? null,
        userDisplayName: user?.displayName ?? null,
        cloudSaved: user ? prev.cloudSaved : false,
      }));
      if (!user) return;

      void (async () => {
        setVaultStatus((prev) => ({ ...prev, syncing: true, error: null }));
        try {
          const cloudSnap = await loadSnapshotFromFirestoreVault(user);
          if (cloudSnap) {
            await fetch('/api/vault/restore', {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({ snapshot: cloudSnap }),
            });
            await loadAll();
          }
          await syncVaultNow({ userOverride: user, forceCloud: !cloudSnap });
        } catch (err) {
          setVaultStatus((prev) => ({
            ...prev,
            syncing: false,
            error: err instanceof Error ? err.message : 'Cloud Vault restore error',
          }));
        }
      })();
    });
    return () => unsub();
  }, [loadAll, syncVaultNow]);

  // Periodic background auto-mirror (no-op when fingerprint unchanged)
  useEffect(() => {
    const id = window.setInterval(() => {
      void syncVaultNow();
    }, 15_000);
    return () => window.clearInterval(id);
  }, [syncVaultNow]);

  async function handleSignInCloudVault() {
    try {
      const user = await signInCloudVaultGoogle();
      if (user) {
        await syncVaultNow({ userOverride: user });
      }
    } catch (err) {
      setVaultStatus((prev) => ({
        ...prev,
        error: err instanceof Error ? err.message : 'Google Cloud sign-in canceled or failed.',
      }));
    }
  }

  async function handleSignOutCloudVault() {
    await signOutCloudVault();
    lastCloudHashRef.current = null;
  }

  async function handleExportVaultJson() {
    const resp = await fetch('/api/vault/snapshot');
    if (!resp.ok) return;
    const data = (await resp.json()) as { snapshot?: JarvisVaultSnapshot };
    if (!data.snapshot) return;
    const blob = new Blob([JSON.stringify(data.snapshot, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `jarvis-vault-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    URL.revokeObjectURL(url);
  }

  async function handleImportVaultJson(rawJson: string): Promise<{ ok: boolean; message: string }> {
    try {
      const parsed = JSON.parse(rawJson) as Partial<JarvisVaultSnapshot>;
      const resp = await fetch('/api/vault/restore', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ snapshot: parsed }),
      });
      const data = await resp.json();
      if (!resp.ok || !data.ok) {
        return { ok: false, message: data.error ?? 'Vault restore rejected payload.' };
      }
      await loadAll();
      await syncVaultNow({ forceCloud: true });
      return {
        ok: true,
        message: `Restored vault snapshot (${data.openPositionsCount ?? 0} open positions, ${data.dossiersCount ?? 0} asset dossiers).`,
      };
    } catch (err) {
      return {
        ok: false,
        message: err instanceof Error ? err.message : 'Invalid JSON backup file.',
      };
    }
  }

  async function handleSwitchWorkspace(workspaceId: string) {
    const resp = await fetch('/api/workspaces/switch', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ workspaceId }),
    });
    if (resp.ok) {
      const data = await resp.json();
      if (data.activeWorkspace) setActiveWorkspace(data.activeWorkspace);
      if (data.workspaces) setWorkspaces(data.workspaces);
      if (data.capitalMetrics) setCapitalMetrics(data.capitalMetrics);
      if (data.trades) setTrades(data.trades);
      if (data.ruleWeights) setRuleWeights(data.ruleWeights);
      if (data.stats) setJournalStats(data.stats);
    }
  }

  async function handleCreateWorkspace(payload: {
    name: string;
    startingCapitalUsd: number;
    maxRiskPct: number;
  }) {
    const resp = await fetch('/api/workspaces/create', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    if (resp.ok) {
      const data = await resp.json();
      if (data.activeWorkspace) setActiveWorkspace(data.activeWorkspace);
      if (data.workspaces) setWorkspaces(data.workspaces);
      if (data.capitalMetrics) setCapitalMetrics(data.capitalMetrics);
      if (data.trades) setTrades(data.trades);
      if (data.ruleWeights) setRuleWeights(data.ruleWeights);
      if (data.stats) setJournalStats(data.stats);
    }
  }

  async function handleToggleReadinessStep(stepId: ReadinessStepState['id']) {
    const resp = await fetch('/api/readiness', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ stepId }),
    });
    if (resp.ok) {
      const data = await resp.json();
      if (data.activeWorkspace) setActiveWorkspace(data.activeWorkspace);
    }
  }

  async function handleAutoVerifyAllReadiness() {
    const resp = await fetch('/api/readiness', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ autoVerifyAll: true }),
    });
    if (resp.ok) {
      const data = await resp.json();
      if (data.activeWorkspace) setActiveWorkspace(data.activeWorkspace);
    }
  }

  async function handleUpdateBrokerGuard(payload: {
    adapter?: BrokerAdapterId;
    orderRoutingEnabled?: boolean;
    lockToPaperOnly?: boolean;
  }) {
    const resp = await fetch('/api/broker-guard', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    if (resp.ok) {
      const data = await resp.json();
      if (data.activeWorkspace) setActiveWorkspace(data.activeWorkspace);
      if (data.brokerEnvStatus) setBrokerEnvStatus(data.brokerEnvStatus);
    }
  }

  function handleOpenAssetInIctDesk(symbol: string) {
    setActiveSection('ict');
    setIctDirective({
      nonce: Date.now(),
      directive: {
        type: 'ict_navigate',
        symbol,
      },
    });
  }

  async function handleSwitchMode(mode: JarvisMode) {
    const resp = await fetch('/api/mode', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ mode }),
    });
    if (resp.ok) {
      const data = await resp.json();
      setWorkspaceState(data.state);
    }
  }

  async function handleToggleSandbox() {
    setTogglingSandbox(true);
    try {
      const resp = await fetch('/api/sandbox', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ sandboxVerified: !workspaceState.sandboxVerified }),
      });
      if (resp.ok) {
        const data = await resp.json();
        setWorkspaceState(data.state);
      }
    } finally {
      setTogglingSandbox(false);
    }
  }

  async function handleSendCommand(command: string) {
    if (voice.voiceStatus === 'live' && voice.sendLiveVoiceText(command)) {
      return;
    }

    const resp = await fetch('/api/command', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ command }),
    });
    const data = await resp.json();
    if (data.state || data.rebuiltApps || data.rebuiltApp || data.artifacts || data.reports) {
      handleRebuiltSync({
        state: data.state,
        rebuiltApp: data.rebuiltApp,
        rebuiltApps: data.rebuiltApps,
        artifacts: data.artifacts,
        reports: data.reports,
      });
    }
    if (autoSpeakReplies && data.ok && data.reply) {
      void voice.speakTextReply(String(data.reply));
    }
  }

  function handleToggleTopBarVoice() {
    if (voice.voiceStatus === 'live' || voice.voiceStatus === 'connecting') {
      voice.stopVoiceSession();
    } else {
      void voice.startVoiceSession();
    }
  }

  const effectiveMaxRiskPct = activeWorkspace?.maxRiskPct ?? workspaceState.maxRiskPct;

  return (
    <div className="min-h-screen bg-[#F7F8F7] dark:bg-[#0E1310] text-[#161B18] dark:text-[#E8ECE9] flex flex-col lg:flex-row transition-colors duration-200">
      <Sidebar
        activeSection={activeSection}
        onSelectSection={setActiveSection}
        activeWorkspace={activeWorkspace}
        workspaces={workspaces}
        onSwitchWorkspace={handleSwitchWorkspace}
        onCreateWorkspace={handleCreateWorkspace}
        artifactsCount={artifacts.length}
        logsCount={reports.length}
        totalTrades={journalStats.totalTrades}
        expectancyR={journalStats.expectancyR}
        activeTasksCount={telemetry?.activeTasksCount ?? 0}
        activeRoutinesCount={telemetry?.activeRoutinesCount ?? 0}
      />

      <div className="flex-1 min-w-0 flex flex-col">
        <TopBar
          activeSection={activeSection}
          activeMode={workspaceState.activeMode}
          workspaceName={activeWorkspace?.name ?? '$100k Prop Eval'}
          themeMode={themeMode}
          onChangeTheme={setThemeMode}
          sandboxVerified={workspaceState.sandboxVerified}
          maxRiskPct={effectiveMaxRiskPct}
          nyTime={nyClock.nyTime}
          killzone={nyClock.killzone}
          onToggleSandbox={handleToggleSandbox}
          togglingSandbox={togglingSandbox}
          voiceStatus={voice.voiceStatus}
          onToggleVoice={handleToggleTopBarVoice}
          vaultStatus={vaultStatus}
          onVaultAction={() => {
            if (vaultStatus.signedIn) {
              setActiveSection('automation');
            } else {
              void handleSignInCloudVault();
            }
          }}
          onReconnectResync={() => {
            void loadAll();
            void syncVaultNow();
          }}
        />

        <main className="flex-1 p-4 sm:p-5 md:p-6 max-w-[1440px] w-full mx-auto">
          {activeSection === 'home' && (
            <HomeLandingView
              activeMode={workspaceState.activeMode}
              sandboxVerified={workspaceState.sandboxVerified}
              maxRiskPct={effectiveMaxRiskPct}
              nyClock={nyClock}
              artifacts={artifacts}
              logsCount={reports.length}
              rebuiltApps={rebuiltApps}
              journalStats={journalStats}
              trades={trades}
              activeWorkspace={activeWorkspace}
              capitalMetrics={capitalMetrics}
              brokerEnvStatus={brokerEnvStatus}
              latestBacktest={latestBacktest}
              telemetry={telemetry}
              commandHistory={workspaceState.commandHistory}
              accentId={accentId}
              accent={activeAccent}
              onSelectAccent={setAccentId}
              onNavigate={setActiveSection}
              onSwitchMode={handleSwitchMode}
              onSendCommand={handleSendCommand}
              onToggleReadinessStep={handleToggleReadinessStep}
              onAutoVerifyAllReadiness={handleAutoVerifyAllReadiness}
              onUpdateBrokerGuard={handleUpdateBrokerGuard}
              voiceStatus={voice.voiceStatus}
              voiceName={voice.voiceName}
              onVoiceNameChange={voice.setVoiceName}
              muted={voice.muted}
              onToggleMute={() => voice.setMuted((m) => !m)}
              echoGuard={voice.echoGuard}
              onToggleEchoGuard={() => voice.setEchoGuard((g) => !g)}
              wakeWordEnabled={voice.wakeWordEnabled}
              wakeStatus={voice.wakeStatus}
              onToggleWakeWord={() => voice.setWakeWordEnabled((w) => !w)}
              autoSpeakReplies={autoSpeakReplies}
              onToggleAutoSpeak={() => setAutoSpeakReplies((v) => !v)}
              micLevel={voice.micLevel}
              speakerLevel={voice.speakerLevel}
              liveInputTranscript={voice.liveInputTranscript}
              liveOutputTranscript={voice.liveOutputTranscript}
              voiceError={voice.voiceError}
              onStartVoice={() => void voice.startVoiceSession()}
              onStopVoice={voice.stopVoiceSession}
            />
          )}

          {activeSection === 'scanner' && (
            <ScannerDeskView
              activeWorkspace={activeWorkspace}
              capitalMetrics={capitalMetrics}
              brokerEnvStatus={brokerEnvStatus}
              onRefreshWorkspaceState={refreshWorkspaceState}
              onOpenAssetInIctDesk={handleOpenAssetInIctDesk}
              onToggleReadinessStep={handleToggleReadinessStep}
              onAutoVerifyAllReadiness={handleAutoVerifyAllReadiness}
              onUpdateBrokerGuard={handleUpdateBrokerGuard}
            />
          )}

          {activeSection === 'ict' && (
            <IctDexterView
              nyTime={nyClock.nyTime}
              themeMode={themeMode}
              voiceStatus={voice.voiceStatus}
              voiceLinkMode={voice.voiceLinkMode}
              muted={voice.muted}
              onToggleMute={() => voice.setMuted((m) => !m)}
              liveInputTranscript={voice.liveInputTranscript}
              liveOutputTranscript={voice.liveOutputTranscript}
              voiceError={voice.voiceError}
              onStartMicVoice={() => void voice.startVoiceSession()}
              onStartAudioCoPilot={() => void voice.startAudioCoPilotSession()}
              onStopVoice={voice.stopVoiceSession}
              onSendLiveVoiceText={voice.sendLiveVoiceText}
              onSpeakTextReply={voice.speakTextReply}
              onSendLiveVisionFrame={voice.sendLiveVisionFrame}
              ictDirective={ictDirective}
              onJournalSynced={({ trades: t, ruleWeights: rw, stats: s }) => {
                setTrades(t);
                setRuleWeights(rw);
                setJournalStats(s);
              }}
            />
          )}

          {activeSection === 'backtest' && (
            <BacktestTrainingView onRefreshWorkspaceState={refreshWorkspaceState} />
          )}

          {activeSection === 'journal' && (
            <LearningJournalView
              trades={trades}
              ruleWeights={ruleWeights}
              stats={journalStats}
              startingCapitalUsd={activeWorkspace?.startingCapitalUsd ?? 100_000}
              readinessChecklist={activeWorkspace?.readinessChecklist ?? []}
              onAutoVerifyAllReadiness={handleAutoVerifyAllReadiness}
              onJournalUpdated={({ trades: t, ruleWeights: rw, stats: s }) => {
                setTrades(t);
                setRuleWeights(rw);
                setJournalStats(s);
              }}
              onWeightsUpdated={setRuleWeights}
            />
          )}

          {activeSection === 'core' && (
            <CoreCommandView
              activeMode={workspaceState.activeMode}
              sandboxVerified={workspaceState.sandboxVerified}
              maxRiskPct={effectiveMaxRiskPct}
              artifacts={artifacts}
              logsCount={reports.length}
              journalStats={journalStats}
              commandHistory={workspaceState.commandHistory}
              rebuiltApps={rebuiltApps}
              telemetry={telemetry}
              accentId={accentId}
              onSelectAccent={setAccentId}
              onSwitchMode={handleSwitchMode}
              onSendCommand={handleSendCommand}
              onOpenAutomation={() => setActiveSection('automation')}
              voicePanel={
                <VoiceConsole
                  voiceStatus={voice.voiceStatus}
                  voiceName={voice.voiceName}
                  onVoiceNameChange={voice.setVoiceName}
                  muted={voice.muted}
                  onToggleMute={() => voice.setMuted((m) => !m)}
                  echoGuard={voice.echoGuard}
                  onToggleEchoGuard={() => voice.setEchoGuard((g) => !g)}
                  wakeWordEnabled={voice.wakeWordEnabled}
                  wakeStatus={voice.wakeStatus}
                  onToggleWakeWord={() => voice.setWakeWordEnabled((w) => !w)}
                  micLevel={voice.micLevel}
                  speakerLevel={voice.speakerLevel}
                  liveInputTranscript={voice.liveInputTranscript}
                  liveOutputTranscript={voice.liveOutputTranscript}
                  voiceError={voice.voiceError}
                  autoSpeakReplies={autoSpeakReplies}
                  onToggleAutoSpeak={() => setAutoSpeakReplies((v) => !v)}
                  onStartVoice={() => void voice.startVoiceSession()}
                  onStopVoice={voice.stopVoiceSession}
                  accent={activeAccent}
                />
              }
            />
          )}

          {activeSection === 'rea' && (
            <ReLabView
              artifacts={artifacts}
              reports={reports}
              rebuiltApps={rebuiltApps}
              sandboxVerified={workspaceState.sandboxVerified}
              onArtifactUploaded={setArtifacts}
              onReportCreated={setReports}
              onRebuiltAppCreated={handleRebuiltSync}
            />
          )}

          {activeSection === 'automation' && (
            <AutomationMemoryView
              onStateNote={() => {
                void refreshTelemetry();
                void syncVaultNow();
              }}
              vaultStatus={vaultStatus}
              onSignInCloudVault={handleSignInCloudVault}
              onSignOutCloudVault={handleSignOutCloudVault}
              onSyncVaultNow={() => syncVaultNow({ forceCloud: true })}
              onExportVaultJson={handleExportVaultJson}
              onImportVaultJson={handleImportVaultJson}
            />
          )}
        </main>
      </div>
    </div>
  );
}
