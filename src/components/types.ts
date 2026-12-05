import { EvidenceLedgerReport } from '../lib/reaProtocol';
import { RuleWeightRecord, TradeQuadrant, TradeRecord, FailureTag } from '../lib/learningJournal';
import { RoutineRule } from '../lib/mark57Protocol';
import { TargetKind } from '../lib/targetSecurity';
import { BacktestResult, ScannerAssetSnapshot, SelfTrainingEpochReport } from '../lib/backtestEngine';

export type NavSection =
  | 'home'
  | 'scanner'
  | 'ict'
  | 'backtest'
  | 'journal'
  | 'core'
  | 'rea'
  | 'automation';

export type JarvisMode = 'CORE' | 'RE-LAB' | 'ICT-DEXTER' | 'LEARNING';
export type ThemeMode = 'dark' | 'light';

export interface CommandEntry {
  id: string;
  timestampUtc: string;
  role: 'USER' | 'JARVIS' | 'SYSTEM';
  mode: JarvisMode;
  text: string;
}

export interface WorkspaceState {
  activeMode: JarvisMode;
  sandboxVerified: boolean;
  maxRiskPct: number;
  commandHistory: CommandEntry[];
}

export type BrokerAdapterId = 'PAPER_ONLY' | 'DERIV_WS' | 'METAAPI_MT5' | 'TRADOVATE';

export interface BrokerPermissionGuard {
  adapter: BrokerAdapterId;
  orderRoutingEnabled: boolean;
  withdrawalsBlocked: true;
  maxRiskPct: number;
  lockedToPaperOnly: boolean;
  lastRevokedAtUtc: string | null;
}

export interface BrokerAdapterEnvStatus {
  adapter: BrokerAdapterId;
  label: string;
  configuredOnServer: boolean;
  detail: string;
}

export interface ReadinessStepState {
  id: '01_HTF_BIAS' | '02_NEWS_CATALYST' | '03_SMT_LIQUIDITY' | '04_RISK_FIREWALL';
  stepNumber: '01' | '02' | '03' | '04';
  title: string;
  description: string;
  checked: boolean;
  checkedAtUtc: string | null;
}

export interface PaperPosition {
  id: string;
  symbol: string;
  side: 'LONG' | 'SHORT';
  entryPrice: number;
  stopLoss: number;
  initialStopLoss: number;
  tp1: number;
  tp2: number;
  tp3: number;
  riskPct: number;
  riskUsd: number;
  units: number;
  status: 'OPEN' | 'CLOSED';
  beMoved: boolean;
  markPrice: number;
  unrealizedR: number;
  unrealizedUsd: number;
  realizedR: number | null;
  realizedUsd: number | null;
  closeReason: string | null;
  confluenceScore: number;
  source: 'AUTONOMOUS_BOSS' | 'SCANNER_SIGNAL' | 'ICT_10_SECTION' | 'MANUAL';
  killzone: string;
  rationale: string;
  openedAtUtc: string;
  closedAtUtc: string | null;
}

export interface TradingWorkspace {
  id: string;
  name: string;
  accountLabel: string;
  focusAsset: string;
  startingCapitalUsd: number;
  maxRiskPct: number;
  dailyLossLockR: number;
  cooldownLocked: boolean;
  cooldownReason: string | null;
  agentArmed: boolean;
  brokerGuard: BrokerPermissionGuard;
  readinessChecklist: ReadinessStepState[];
  paperPositions: PaperPosition[];
  trades: TradeRecord[];
  ruleWeights: RuleWeightRecord[];
  createdAtUtc: string;
}

export interface WorkspaceSummaryItem {
  id: string;
  name: string;
  accountLabel: string;
  focusAsset: string;
  startingCapitalUsd: number;
  currentEquityUsd: number;
  maxRiskPct: number;
  cooldownLocked: boolean;
  agentArmed: boolean;
  openPositionsCount: number;
  tradesCount: number;
}

export interface WorkspaceCapitalMetrics {
  startingCapitalUsd: number;
  realizedUsd: number;
  unrealizedUsd: number;
  currentEquityUsd: number;
  openRiskUsd: number;
  openRiskPct: number;
  availableCapitalUsd: number;
  todayRealizedR: number;
}

export interface TelegramConfigStatus {
  configured: boolean;
  source: 'env' | 'stored' | 'none';
  maskedToken: string;
  chatId: string;
  enabled: boolean;
  toggles: {
    killzoneSweeps: boolean;
    entryTriggers: boolean;
    tpSlHits: boolean;
    trainingEpochs: boolean;
    routineAlerts: boolean;
  };
  recentDeliveries: Array<{
    id: string;
    timestampUtc: string;
    category: string;
    title: string;
    ok: boolean;
    statusText: string;
  }>;
}

export interface AutonomousHubStateView {
  latestBacktest: BacktestResult | null;
  epochHistory: SelfTrainingEpochReport[];
  continuousLoopEnabled: boolean;
  cycleCount: number;
  lastCycleUtc: string | null;
  autonomousFeedLog: Array<{
    id: string;
    timestampUtc: string;
    kind: 'SCAN' | 'PAPER_OPEN' | 'PAPER_CLOSE' | 'COOLDOWN' | 'EPOCH';
    summary: string;
  }>;
  ruleWeights: RuleWeightRecord[];
}

export interface WatchlistScanResponse {
  ok: boolean;
  scannedAtUtc: string;
  nyTime: string;
  killzone: string;
  timeframe: string;
  topSetup: ScannerAssetSnapshot | null;
  assets: ScannerAssetSnapshot[];
}

export interface ArtifactSummary {
  name: string;
  sizeBytes: number;
}

export interface RebuiltAppSummary {
  appId: string;
  title: string;
  targetInput: string;
  targetKind: TargetKind;
  artifactName: string;
  reportId: string;
  summary: string;
  createdAtUtc: string;
  url: string;
}

export interface JournalStats {
  totalTrades: number;
  winRatePct: number;
  processAdherencePct: number;
  expectancyR: number;
  quadrants: Record<TradeQuadrant, number>;
  failureTagCounts: Partial<Record<FailureTag, number>>;
}

export interface HostTelemetrySnapshot {
  platform: string;
  arch: string;
  cpuCount: number;
  cpuLoadPct: number;
  memUsedPct: number;
  memUsedGb: number;
  memTotalGb: number;
  uptimeSec: number;
  activeTasksCount: number;
  activeRoutinesCount: number;
  sampledAtUtc: string;
}

export type MemoryCategory =
  | 'identity'
  | 'preferences'
  | 'projects'
  | 'relationships'
  | 'wishes'
  | 'notes';

export interface MemoryEntryItem {
  category: MemoryCategory;
  key: string;
  value: string;
  updatedUtc: string;
}

export type BackgroundTaskStatus = 'queued' | 'running' | 'done' | 'failed' | 'cancelled';

export interface BackgroundTaskStep {
  round: number;
  note: string;
  timestampUtc: string;
}

export interface BackgroundTaskRecord {
  id: string;
  title: string;
  prompt: string;
  kind: 'research' | 'rea' | 'general';
  status: BackgroundTaskStatus;
  rounds: number;
  maxRounds: number;
  sourcesChecked: string[];
  steeringNotes: string[];
  steps: BackgroundTaskStep[];
  resultSummary: string | null;
  error: string | null;
  createdAtUtc: string;
  updatedAtUtc: string;
}

export interface JarvisRoutine {
  id: string;
  name: string;
  instruction: string;
  rule: RoutineRule;
  ruleSummary: string;
  enabled: boolean;
  nextFireUtc: string | null;
  lastFiredUtc: string | null;
  fireCount: number;
  createdAtUtc: string;
}

export interface AppBootstrapPayload {
  ok: boolean;
  state: WorkspaceState;
  ny: {
    nyTime: string;
    killzone: string;
    isActiveWindow: boolean;
  };
  artifacts: ArtifactSummary[];
  logsCount: number;
  journalStats: JournalStats;
  rebuiltApps?: RebuiltAppSummary[];
  telemetry?: HostTelemetrySnapshot;
  activeWorkspace?: TradingWorkspace;
  workspaces?: WorkspaceSummaryItem[];
  capitalMetrics?: WorkspaceCapitalMetrics;
}

export interface JournalPayload {
  ok: boolean;
  trades: TradeRecord[];
  ruleWeights: RuleWeightRecord[];
  stats: JournalStats;
}

export interface VaultSyncStatus {
  userEmail: string | null;
  userDisplayName: string | null;
  signedIn: boolean;
  syncing: boolean;
  localSaved: boolean;
  cloudSaved: boolean;
  lastSyncedUtc: string | null;
  lastHash: string | null;
  autonomousCycles: number;
  lastAutonomousCycleUtc: string | null;
  openPositionsCount: number;
  dossiersCount: number;
  error: string | null;
}

export type EvidenceReportItem = EvidenceLedgerReport;
