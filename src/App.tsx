import { useCallback, useEffect, useRef, useState } from 'react';
import type { User } from 'firebase/auth';
import { AutomationMemoryView } from './components/AutomationMemoryView';
import { BacktestTrainingView } from './components/BacktestTrainingView';
import { CoreCommandView } from './components/CoreCommandView';
import { HomeLandingView } from './components/HomeLandingView';
import { IctDexterView, type IctDeskTelemetrySummary } from './components/IctDexterView';
import { LearningJournalView } from './components/LearningJournalView';
import { MobileBottomDock } from './components/MobileBottomDock';
import { ReLabView } from './components/ReLabView';
import { ScannerDeskView } from './components/ScannerDeskView';
import { Sidebar } from './components/Sidebar';
import { TopBar } from './components/TopBar';
import { VoiceConsole } from './components/VoiceConsole';
import { WeltradeSyntxView } from './components/WeltradeSyntxView';
import { useDeviceCompat } from './hooks/useDeviceCompat';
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
import {
  IctVoiceDirective,
  type UiActionExecutionCallbackResult,
  useJarvisVoice,
  type VisionCompositeResult,
} from './hooks/useJarvisVoice';
import {
  buildFullAppUiContext,
  captureFullAppLiveScreenshot,
  collectVisibleDomSnapshot,
  computeUiContextFingerprint,
  formatAppContextForPrompt,
  type FullAppUiContext,
} from './lib/appVisionBridge';
import { executeUiTarsAction, type UiTarsActionRequest } from './lib/uiTarsExecutor';
import { BacktestResult } from './lib/backtestEngine';
import { useHudLiveStream } from './hooks/useHudLiveStream';
import {
  consumeCloudVaultRedirectResult,
  FIRESTORE_QUOTA_NOTICE,
  FIRESTORE_UPGRADE_CONSOLE_URL,
  isFirestoreNetworkPaused,
  isFirestoreQuotaPaused,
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
  computeCloudVaultFingerprints,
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

  const [ictTelemetry, setIctTelemetry] = useState<IctDeskTelemetrySummary | null>(null);
  const ictTelemetryRef = useRef<IctDeskTelemetrySummary | null>(null);
  ictTelemetryRef.current = ictTelemetry;

  const [visionInspectorState, setVisionInspectorState] = useState<{
    previewUrl: string | null;
    mode: string;
    capturedAt: string | null;
    controlsCount: number;
    realChartReady: boolean;
    capturing: boolean;
  }>({
    previewUrl: null,
    mode: 'standby',
    capturedAt: null,
    controlsCount: 0,
    realChartReady: false,
    capturing: false,
  });

  const realChartCacheRef = useRef<{
    key: string;
    previewUrl: string;
    fetchedAt: number;
  } | null>(null);
  const realChartInFlightRef = useRef<string | null>(null);

  const vaultUserRef = useRef<User | null>(null);
  vaultUserRef.current = vaultUser;
  const lastMirroredHashRef = useRef<string | null>(null);
  const lastCloudHashRef = useRef<string | null>(null);
  const lastCloudAttemptAtMsRef = useRef<number>(0);
  const vaultSyncInFlightRef = useRef<boolean>(false);
  const lastSentUiFpRef = useRef<string>('');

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

  const handleAppNavigate = useCallback((section: NavSection) => {
    setActiveSection(section);
  }, []);

  const handleIctTelemetryChange = useCallback((summary: IctDeskTelemetrySummary) => {
    setIctTelemetry(summary);
    ictTelemetryRef.current = summary;
  }, []);

  const buildCurrentAppContext = useCallback((): FullAppUiContext => {
    const t = ictTelemetryRef.current;
    const openPos = (activeWorkspace?.paperPositions ?? [])
      .filter((p) => p.status === 'OPEN')
      .map((p) => ({
        symbol: p.symbol,
        direction: (p.side === 'LONG' ? 'BULLISH' : 'BEARISH') as 'BULLISH' | 'BEARISH',
        entryPrice: p.entryPrice,
        stopLoss: p.stopLoss,
        tp1: p.tp1,
        tp2: p.tp2,
        unrealizedR: p.unrealizedR,
      }));
    const backtestSummary = latestBacktest
      ? `${latestBacktest.metrics.winRatePct.toFixed(1)}% WR | PF ${latestBacktest.metrics.profitFactor.toFixed(2)} | Net ${latestBacktest.metrics.netReturnPct >= 0 ? '+' : ''}${latestBacktest.metrics.netReturnPct.toFixed(1)}% (${latestBacktest.metrics.totalTrades} trades)`
      : null;

    const domSnap = collectVisibleDomSnapshot();
    const tKey = t ? `${t.symbol}|${t.timeframe}|${themeMode}` : '';
    const hasFreshRealChart = Boolean(
      tKey &&
        realChartCacheRef.current?.key === tKey &&
        Date.now() - realChartCacheRef.current.fetchedAt < 30_000,
    );

    return buildFullAppUiContext({
      activeSection,
      activeMode: workspaceState.activeMode,
      nyTime: nyClock.nyTime,
      killzone: nyClock.killzone,
      sandboxVerified: workspaceState.sandboxVerified,
      maxRiskPct: activeWorkspace?.maxRiskPct ?? workspaceState.maxRiskPct,
      workspaceName: activeWorkspace?.name ?? '$100k Prop Eval',
      equityUsd: capitalMetrics?.currentEquityUsd ?? null,
      availableCapitalUsd: capitalMetrics?.availableCapitalUsd ?? null,
      openPositions: openPos,
      journalTradesCount: journalStats.totalTrades,
      journalWinRatePct: journalStats.winRatePct,
      journalExpectancyR: journalStats.expectancyR,
      artifactsCount: artifacts.length,
      reportsCount: reports.length,
      autonomousCycles: vaultStatus.autonomousCycles,
      latestBacktestSummary: backtestSummary,
      ictDesk: t
        ? {
            symbol: t.symbol,
            correlatedSymbol: t.correlatedSymbol,
            timeframe: t.timeframe,
            lastPrice: t.lastPrice,
            liveQuoteMid: t.liveQuoteMid,
            chartLoaded: t.chartLoaded,
            framesCaptured: t.framesCaptured,
            fiveMinCandlesCount: t.fiveMinCandlesCount,
            fiveMinSource: t.fiveMinSource,
            quantBias: t.quantBias,
            quantScore: t.quantScore,
            fvgSummary: t.fvgSummary,
            sdLevels: t.sdLevels,
            reportExcerpt: t.reportExcerpt ?? null,
          }
        : null,
      domSnapshot: domSnap,
      uiTree: domSnap.uiTree,
      visibleTables: domSnap.visibleTables,
      realChartPixelsReady: hasFreshRealChart,
    });
  }, [
    activeSection,
    workspaceState.activeMode,
    workspaceState.sandboxVerified,
    workspaceState.maxRiskPct,
    nyClock.nyTime,
    nyClock.killzone,
    activeWorkspace,
    capitalMetrics?.currentEquityUsd,
    capitalMetrics?.availableCapitalUsd,
    journalStats.totalTrades,
    journalStats.winRatePct,
    journalStats.expectancyR,
    artifacts.length,
    reports.length,
    vaultStatus.autonomousCycles,
    latestBacktest,
    themeMode,
  ]);

  const buildCurrentAppContextRef = useRef(buildCurrentAppContext);
  buildCurrentAppContextRef.current = buildCurrentAppContext;

  const ensureRealChartPreview = useCallback(async (forceRefresh = false): Promise<string | null> => {
    const t = ictTelemetryRef.current;
    if (!t?.symbol) return null;
    const key = `${t.symbol}|${t.timeframe}|${themeMode}`;
    const cached = realChartCacheRef.current;
    if (!forceRefresh && cached && cached.key === key && Date.now() - cached.fetchedAt < 22_000) {
      return cached.previewUrl;
    }
    if (realChartInFlightRef.current === key && !forceRefresh) {
      return cached?.key === key ? cached.previewUrl : null;
    }
    realChartInFlightRef.current = key;
    try {
      const qs = new URLSearchParams({
        symbol: t.symbol,
        tf: t.timeframe,
        theme: themeMode,
        ...(forceRefresh ? { force: '1' } : {}),
      });
      const resp = await fetch(`/api/vision/chart-capture?${qs.toString()}`);
      if (!resp.ok) return null;
      const data = (await resp.json()) as { ok?: boolean; previewUrl?: string };
      if (data.ok && data.previewUrl) {
        realChartCacheRef.current = {
          key,
          previewUrl: data.previewUrl,
          fetchedAt: Date.now(),
        };
        return data.previewUrl;
      }
      return null;
    } catch {
      return null;
    } finally {
      if (realChartInFlightRef.current === key) {
        realChartInFlightRef.current = null;
      }
    }
  }, [themeMode]);

  const handleRequestVisionComposite = useCallback(
    async (opts?: { forceChartRefresh?: boolean }): Promise<VisionCompositeResult | null> => {
      setVisionInspectorState((prev) => ({ ...prev, capturing: true }));
      try {
        const chartPixelDataUrl =
          activeSection === 'ict' ? await ensureRealChartPreview(Boolean(opts?.forceChartRefresh)) : null;
        const ctx = buildCurrentAppContextRef.current();
        const t = ictTelemetryRef.current;
        const composite = await captureFullAppLiveScreenshot({
          ctx,
          candles: t?.candles ?? [],
          dossier: t?.dossier ?? null,
          analysis: t?.analysis ?? null,
          liveQuote: t?.liveQuote ?? null,
          chartPixelDataUrl,
        });
        if (!composite) return null;
        setVisionInspectorState({
          previewUrl: composite.previewUrl,
          mode: composite.mode,
          capturedAt: new Date().toLocaleTimeString(),
          controlsCount: ctx.uiTree?.length ?? 0,
          realChartReady: Boolean(chartPixelDataUrl),
          capturing: false,
        });
        return {
          mimeType: composite.mimeType,
          dataBase64: composite.dataBase64,
          previewUrl: composite.previewUrl,
          mode: composite.mode,
          summary: formatAppContextForPrompt(ctx),
        };
      } finally {
        setVisionInspectorState((prev) => (prev.capturing ? { ...prev, capturing: false } : prev));
      }
    },
    [activeSection, ensureRealChartPreview],
  );

  const handleExecuteUiAction = useCallback(
    async (actionReq: UiTarsActionRequest): Promise<UiActionExecutionCallbackResult> => {
      const outcome = await executeUiTarsAction(actionReq);
      const updatedCtx = buildCurrentAppContextRef.current();
      return {
        outcome,
        context: updatedCtx,
        updatedSummary: formatAppContextForPrompt(updatedCtx),
      };
    },
    [],
  );

  const voice = useJarvisVoice(
    handleVoiceStateSync,
    handleRebuiltSync,
    handleIctDirective,
    handleAppNavigate,
    handleRequestVisionComposite,
    handleExecuteUiAction,
  );

  useEffect(() => {
    const timer = window.setInterval(() => {
      if (typeof document !== 'undefined' && document.visibilityState !== 'visible') return;
      setNyClock(getNyKillzoneStatus());
    }, 30_000);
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
      if (typeof document !== 'undefined' && document.visibilityState !== 'visible') return;
      void refreshTelemetry();
    }, 10_000);
    return () => window.clearInterval(id);
  }, [refreshTelemetry]);

  // Continuous Full-App Context + <=1 FPS HUD/Chart Vision Streaming while Live Voice Link is active
  useEffect(() => {
    if (voice.voiceStatus !== 'live') {
      lastSentUiFpRef.current = '';
      return;
    }

    const pushUiSnapshotIfChanged = () => {
      const ctx = buildCurrentAppContextRef.current();
      const fp = computeUiContextFingerprint(ctx);
      if (fp !== lastSentUiFpRef.current) {
        lastSentUiFpRef.current = fp;
        voice.sendUiContextSnapshot(ctx);
      }
    };

    pushUiSnapshotIfChanged();

    const uiTimer = window.setInterval(pushUiSnapshotIfChanged, 1800);
    let visionTimer: number | null = null;
    let frameBusy = false;
    if (voice.visionStreamingEnabled) {
      visionTimer = window.setInterval(() => {
        if (typeof document !== 'undefined' && document.visibilityState !== 'visible') return;
        if (frameBusy) return;
        frameBusy = true;
        void handleRequestVisionComposite()
          .then((composite) => {
            if (composite) {
              voice.sendLiveVisionFrame(composite.dataBase64, composite.mimeType, {
                announce: false,
              });
            }
          })
          .finally(() => {
            frameBusy = false;
          });
      }, 1500);
    }

    return () => {
      window.clearInterval(uiTimer);
      if (visionTimer !== null) window.clearInterval(visionTimer);
    };
  }, [
    voice.voiceStatus,
    voice.visionStreamingEnabled,
    voice.sendUiContextSnapshot,
    voice.sendLiveVisionFrame,
    handleRequestVisionComposite,
    activeSection,
    ictTelemetry,
  ]);

  const refreshWorkspaceState = useCallback(async () => {
    try {
      const [wsResp, btResp, journalResp] = await Promise.all([
        fetch('/api/workspaces').catch(() => null),
        fetch('/api/backtest/state').catch(() => null),
        fetch('/api/journal').catch(() => null),
      ]);
      if (wsResp?.ok) {
        const wsData = await wsResp.json();
        if (wsData.activeWorkspace) setActiveWorkspace(wsData.activeWorkspace);
        if (wsData.workspaces) setWorkspaces(wsData.workspaces);
        if (wsData.capitalMetrics) setCapitalMetrics(wsData.capitalMetrics);
        if (wsData.brokerEnvStatus) setBrokerEnvStatus(wsData.brokerEnvStatus);
      }
      if (btResp?.ok) {
        const btData = await btResp.json();
        if (btData.latestBacktest !== undefined) {
          setLatestBacktest(btData.latestBacktest);
        }
        if (btData.ruleWeights) {
          setRuleWeights(btData.ruleWeights);
        }
      }
      if (journalResp?.ok) {
        const jData = (await journalResp.json()) as JournalPayload;
        setTrades(jData.trades);
        setRuleWeights(jData.ruleWeights);
        setJournalStats(jData.stats);
      }
    } catch {
      // Ignore transient network interruption during container wake/restart
    }
  }, []);

  const loadAll = useCallback(async () => {
    try {
      const [stateResp, wsResp, btResp, logsResp, journalResp] = await Promise.all([
        fetch('/api/state').catch(() => null),
        fetch('/api/workspaces').catch(() => null),
        fetch('/api/backtest/state').catch(() => null),
        fetch('/api/rea/logs').catch(() => null),
        fetch('/api/journal').catch(() => null),
      ]);
      if (stateResp?.ok) {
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
      if (wsResp?.ok) {
        const wsData = await wsResp.json();
        if (wsData.activeWorkspace) setActiveWorkspace(wsData.activeWorkspace);
        if (wsData.workspaces) setWorkspaces(wsData.workspaces);
        if (wsData.capitalMetrics) setCapitalMetrics(wsData.capitalMetrics);
        if (wsData.brokerEnvStatus) setBrokerEnvStatus(wsData.brokerEnvStatus);
      }
      if (btResp?.ok) {
        const btData = await btResp.json();
        if (btData.latestBacktest) setLatestBacktest(btData.latestBacktest);
      }
      if (logsResp?.ok) {
        const logData = await logsResp.json();
        setReports(logData.reports ?? []);
      }
      if (journalResp?.ok) {
        const jData = (await journalResp.json()) as JournalPayload;
        setTrades(jData.trades);
        setRuleWeights(jData.ruleWeights);
        setJournalStats(jData.stats);
      }
    } catch {
      // Ignore transient network interruption during container wake/restart
    }
  }, []);

  const syncVaultNow = useCallback(
    async (opts?: { userOverride?: User | null; forceCloud?: boolean; bypassThrottle?: boolean }) => {
      if (typeof navigator !== 'undefined' && !navigator.onLine) return;
      if (vaultSyncInFlightRef.current && !opts?.forceCloud) return;
      const targetUser = opts?.userOverride !== undefined ? opts.userOverride : vaultUserRef.current;

      vaultSyncInFlightRef.current = true;
      setVaultStatus((prev) => ({
        ...prev,
        syncing: true,
        error: opts?.forceCloud ? null : prev.error,
      }));
      try {
        const resp = await fetch('/api/vault/snapshot').catch(() => null);
        if (!resp || !resp.ok) {
          setVaultStatus((prev) => ({ ...prev, syncing: false }));
          return;
        }
        const data = (await resp.json()) as {
          ok: boolean;
          snapshot?: JarvisVaultSnapshot;
        };
        if (!data.ok || !data.snapshot) {
          setVaultStatus((prev) => ({ ...prev, syncing: false }));
          return;
        }

        const snap = data.snapshot;
        const fp = computeVaultFingerprint(snap);
        const cloudFp = computeCloudVaultFingerprints(snap).global;
        const openPos = snap.workspaces.reduce(
          (acc, ws) => acc + ws.paperPositions.filter((p) => p.status === 'OPEN').length,
          0,
        );
        const dossiersCount = Object.keys(snap.assetDossiers).length;

        if (fp !== lastMirroredHashRef.current) {
          await saveLocalVaultSnapshot(snap);
          lastMirroredHashRef.current = fp;
        }

        const CLOUD_AUTOSYNC_MIN_INTERVAL_MS = 180_000;
        const tabVisible =
          typeof document === 'undefined' || document.visibilityState !== 'hidden';
        const now = Date.now();
        const dueForCloudSync =
          lastCloudAttemptAtMsRef.current === 0 ||
          now - lastCloudAttemptAtMsRef.current >= CLOUD_AUTOSYNC_MIN_INTERVAL_MS;

        let cloudOk = Boolean(targetUser && lastCloudHashRef.current === cloudFp);
        let quotaExceeded = isFirestoreQuotaPaused();
        let quotaErrorMsg: string | null = quotaExceeded ? FIRESTORE_QUOTA_NOTICE : null;
        let upgradeUrl: string | null = quotaExceeded ? FIRESTORE_UPGRADE_CONSOLE_URL : null;

        if (
          targetUser &&
          (opts?.forceCloud ||
            (!quotaExceeded &&
              !isFirestoreNetworkPaused() &&
              tabVisible &&
              cloudFp !== lastCloudHashRef.current &&
              (dueForCloudSync || opts?.bypassThrottle)))
        ) {
          lastCloudAttemptAtMsRef.current = now;
          const saveRes = await saveSnapshotToFirestoreVault(targetUser, snap, {
            forceRetry: Boolean(opts?.forceCloud),
          });
          if (!saveRes.offline && saveRes.synced) {
            lastCloudHashRef.current = cloudFp;
            cloudOk = true;
            quotaExceeded = false;
            quotaErrorMsg = null;
            upgradeUrl = null;
          } else {
            cloudOk = false;
            if (saveRes.quotaExceeded) {
              quotaExceeded = true;
              quotaErrorMsg = saveRes.quotaMessage ?? FIRESTORE_QUOTA_NOTICE;
              upgradeUrl = saveRes.upgradeUrl ?? FIRESTORE_UPGRADE_CONSOLE_URL;
            }
          }
        }

        setVaultStatus((prev) => ({
          ...prev,
          signedIn: Boolean(targetUser),
          userEmail: targetUser?.email ?? null,
          userDisplayName: targetUser?.displayName ?? null,
          syncing: false,
          localSaved: true,
          cloudSaved: cloudOk,
          quotaExceeded,
          upgradeUrl,
          lastSyncedUtc: new Date().toISOString(),
          lastHash: fp,
          autonomousCycles: snap.autonomousHub.cycleCount,
          lastAutonomousCycleUtc: snap.autonomousHub.lastCycleUtc,
          openPositionsCount: openPos,
          dossiersCount,
          error: quotaErrorMsg,
        }));
      } catch (err) {
        setVaultStatus((prev) => ({
          ...prev,
          syncing: false,
          error: err instanceof Error ? err.message : 'Vault sync error',
        }));
      } finally {
        vaultSyncInFlightRef.current = false;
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

  const hudStream = useHudLiveStream({
    onWorkspacePulse: useCallback(
      (pulse) => {
        if (pulse.activeWorkspace) {
          setActiveWorkspace(pulse.activeWorkspace);
        } else if (Array.isArray(pulse.openPositions)) {
          setActiveWorkspace((prev) => {
            if (!prev || (pulse.workspaceId && prev.id !== pulse.workspaceId)) {
              return prev;
            }
            const byId = new Map(pulse.openPositions!.map((p) => [p.id, p]));
            return {
              ...prev,
              paperPositions: prev.paperPositions.map((p) => byId.get(p.id) ?? p),
            };
          });
        }
        if (pulse.capitalMetrics) {
          setCapitalMetrics(pulse.capitalMetrics);
        }
        if (pulse.shouldRefreshJournal) {
          void refreshWorkspaceState();
        }
      },
      [refreshWorkspaceState],
    ),
  });

  // Subscribe to Firebase Auth, consume redirect login (PWA / Smart TV), & pull/merge Cloud Vault
  useEffect(() => {
    void consumeCloudVaultRedirectResult();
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
          const cloudUnavailable = isFirestoreQuotaPaused() || isFirestoreNetworkPaused();
          await syncVaultNow({
            userOverride: user,
            forceCloud: false,
            bypassThrottle: !cloudSnap && !cloudUnavailable,
          });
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

  // Periodic background auto-mirror (local IDB fast, cloud sync quota-throttled to >= 3m)
  useEffect(() => {
    const id = window.setInterval(() => {
      void syncVaultNow();
    }, 45_000);
    return () => window.clearInterval(id);
  }, [syncVaultNow]);

  async function handleSignInCloudVault() {
    try {
      const user = await signInCloudVaultGoogle();
      if (user) {
        await syncVaultNow({ userOverride: user, forceCloud: true });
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

    const appContextSummary = formatAppContextForPrompt(buildCurrentAppContext());
    const resp = await fetch('/api/command', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ command, appContextSummary }),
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
  const currentAppContextSummary = formatAppContextForPrompt(buildCurrentAppContext());
  const deviceCompat = useDeviceCompat({
    keepAwake: voice.voiceStatus === 'live',
  });
  const isMobileLayout = deviceCompat.profile.effectiveLayout === 'mobile';

  return (
    <div className="min-h-[100dvh] w-full overflow-x-clip bg-[#F7F8F7] dark:bg-[#0E1310] text-[#161B18] dark:text-[#E8ECE9] flex flex-col lg:flex-row transition-colors duration-200">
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
        isMobileLayout={isMobileLayout}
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
          deviceProfile={deviceCompat.profile}
          displayMode={deviceCompat.displayMode}
          onCycleDeviceMode={deviceCompat.cycleDisplayMode}
          sseConnected={hudStream.sseConnected}
        />

        <main
          className={`flex-1 px-3 py-4 sm:p-5 md:p-6 max-w-[1440px] w-full mx-auto ${
            isMobileLayout ? 'pb-24' : 'pb-24 md:pb-6'
          }`}
        >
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
              visionStreamingEnabled={voice.visionStreamingEnabled}
              onToggleVisionStreaming={() => voice.setVisionStreamingEnabled((v) => !v)}
              micLevel={voice.micLevel}
              speakerLevel={voice.speakerLevel}
              liveInputTranscript={voice.liveInputTranscript}
              liveOutputTranscript={voice.liveOutputTranscript}
              voiceError={voice.voiceError}
              onStartVoice={() => void voice.startVoiceSession()}
              onStopVoice={voice.stopVoiceSession}
              visionInspector={visionInspectorState}
              onVerifyVisionCapture={() => void handleRequestVisionComposite({ forceChartRefresh: true })}
            />
          )}

          {activeSection === 'scanner' && (
            <ScannerDeskView
              activeWorkspace={activeWorkspace}
              capitalMetrics={capitalMetrics}
              brokerEnvStatus={brokerEnvStatus}
              sseConnected={hudStream.sseConnected}
              liveTicksBySymbol={hudStream.liveTicksBySymbol}
              latestSweepAlert={hudStream.latestSweepAlert}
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
              activeWorkspace={activeWorkspace}
              onRefreshWorkspaceState={refreshWorkspaceState}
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
              appContextSummary={currentAppContextSummary}
              onIctTelemetryChange={handleIctTelemetryChange}
              onJournalSynced={({ trades: t, ruleWeights: rw, stats: s }) => {
                setTrades(t);
                setRuleWeights(rw);
                setJournalStats(s);
              }}
            />
          )}

          {activeSection === 'weltrade' && (
            <WeltradeSyntxView
              activeWorkspace={activeWorkspace}
              onRefreshWorkspaceState={refreshWorkspaceState}
              onOpenAssetInIctDesk={handleOpenAssetInIctDesk}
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
                  visionStreamingEnabled={voice.visionStreamingEnabled}
                  onToggleVisionStreaming={() => voice.setVisionStreamingEnabled((v) => !v)}
                  proactiveVideoEnabled={voice.proactiveVideoEnabled}
                  onToggleProactiveVideo={() => voice.setProactiveVideoEnabled((v) => !v)}
                  visionInspector={visionInspectorState}
                  lastUiActionNote={voice.lastUiActionNote}
                  onVerifyVisionCapture={() => void handleRequestVisionComposite({ forceChartRefresh: true })}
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
              onSignInRedirect={() => signInCloudVaultGoogle('redirect').then(() => undefined)}
              onSignOutCloudVault={handleSignOutCloudVault}
              onSyncVaultNow={() => syncVaultNow({ forceCloud: true })}
              onExportVaultJson={handleExportVaultJson}
              onImportVaultJson={handleImportVaultJson}
              onHandoffClaimed={() => {
                void loadAll();
                void syncVaultNow();
              }}
            />
          )}
        </main>
      </div>

      <MobileBottomDock
        activeSection={activeSection}
        onSelectSection={setActiveSection}
        forceShow={isMobileLayout}
      />
    </div>
  );
}
