import { EvidenceLedgerReport } from '../lib/reaProtocol';
import { RuleWeightRecord, TradeQuadrant, TradeRecord, FailureTag } from '../lib/learningJournal';

export type NavSection = 'core' | 'rea' | 'ict' | 'journal';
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

export interface JournalStats {
  totalTrades: number;
  winRatePct: number;
  processAdherencePct: number;
  expectancyR: number;
  quadrants: Record<TradeQuadrant, number>;
  failureTagCounts: Partial<Record<FailureTag, number>>;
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
}

export interface JournalPayload {
  ok: boolean;
  trades: TradeRecord[];
  ruleWeights: RuleWeightRecord[];
  stats: JournalStats;
}

export type EvidenceReportItem = EvidenceLedgerReport;
