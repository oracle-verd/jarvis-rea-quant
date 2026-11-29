import { EvidenceLedgerReport } from '../lib/reaProtocol';
import { RuleWeightRecord, TradeQuadrant, TradeRecord, FailureTag } from '../lib/learningJournal';
import { RoutineRule } from '../lib/mark57Protocol';
import { TargetKind } from '../lib/targetSecurity';

export type NavSection = 'home' | 'core' | 'rea' | 'ict' | 'journal' | 'automation';
export type JarvisMode = 'CORE' | 'RE-LAB' | 'ICT-DEXTER' | 'LEARNING';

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
}

export interface JournalPayload {
  ok: boolean;
  trades: TradeRecord[];
  ruleWeights: RuleWeightRecord[];
  stats: JournalStats;
}

export type EvidenceReportItem = EvidenceLedgerReport;
