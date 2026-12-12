import { FormEvent, ReactNode, useState } from 'react';
import { ExternalLink, Palette, Send } from 'lucide-react';
import { MARK57_ACCENTS, Mark57AccentId } from '../lib/mark57Protocol';
import { SectionGuidePanel } from './SectionGuidePanel';
import {
  ArtifactSummary,
  CommandEntry,
  HostTelemetrySnapshot,
  JarvisMode,
  JournalStats,
  RebuiltAppSummary,
} from './types';

interface CoreCommandViewProps {
  activeMode: JarvisMode;
  sandboxVerified: boolean;
  maxRiskPct: number;
  artifacts: ArtifactSummary[];
  logsCount: number;
  journalStats: JournalStats;
  commandHistory: CommandEntry[];
  rebuiltApps: RebuiltAppSummary[];
  telemetry: HostTelemetrySnapshot | null;
  accentId: Mark57AccentId;
  onSelectAccent: (id: Mark57AccentId) => void;
  onSwitchMode: (mode: JarvisMode) => Promise<void>;
  onSendCommand: (command: string) => Promise<void>;
  onOpenAutomation: () => void;
  voicePanel: ReactNode;
}

const MODES: JarvisMode[] = ['CORE', 'RE-LAB', 'ICT-DEXTER', 'LEARNING'];

function formatUptime(sec: number): string {
  const h = Math.floor(sec / 3600);
  const m = Math.floor((sec % 3600) / 60);
  const s = sec % 60;
  return h > 0 ? `${h}h ${m}m` : `${m}m ${s}s`;
}

export function CoreCommandView({
  activeMode,
  sandboxVerified,
  maxRiskPct,
  artifacts,
  logsCount,
  journalStats,
  commandHistory,
  rebuiltApps,
  telemetry,
  accentId,
  onSelectAccent,
  onSwitchMode,
  onSendCommand,
  onOpenAutomation,
  voicePanel,
}: CoreCommandViewProps) {
  const [input, setInput] = useState('');
  const [streamFilter, setStreamFilter] = useState('');
  const [sending, setSending] = useState(false);

  const visibleHistory = streamFilter.trim()
    ? commandHistory.filter((entry) => {
        const q = streamFilter.trim().toLowerCase();
        return entry.text.toLowerCase().includes(q) || entry.role.toLowerCase().includes(q);
      })
    : commandHistory;

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    const cmd = input.trim();
    if (!cmd || sending) return;
    setSending(true);
    setInput('');
    try {
      await onSendCommand(cmd);
    } finally {
      setSending(false);
    }
  }

  async function runQuick(cmd: string) {
    if (sending) return;
    setSending(true);
    try {
      await onSendCommand(cmd);
    } finally {
      setSending(false);
    }
  }

  return (
    <div className="space-y-5" data-testid="core-command-view">
      {/* Mode Switcher & Accent Theme Selector */}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <div className="text-[11px] font-mono uppercase tracking-wider text-[#646D67] dark:text-[#8E9892]">
            Mark-LVII Neural Command
          </div>
          <h1 className="font-display text-xl sm:text-2xl font-semibold text-[#161B18] dark:text-[#E8ECE9] tracking-tight">
            JARVIS Mark-LVII Neural Orchestrator
          </h1>
          <p className="text-xs text-[#646D67] dark:text-[#8E9892] mt-0.5">
            Real-time voice, holo viseme link, persistent memory, morluto/rea MCP, and ICT + DexterLab orchestration.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <div className="flex items-center gap-1.5 px-3 py-1.5 rounded-full ac-surface-muted">
            <Palette className="w-3.5 h-3.5 text-[#646D67] dark:text-[#8E9892]" aria-hidden="true" />
            <label htmlFor="mark57-accent-select" className="sr-only">
              HUD Accent Theme
            </label>
            <select
              id="mark57-accent-select"
              value={accentId}
              onChange={(e) => onSelectAccent(e.target.value as Mark57AccentId)}
              className="bg-transparent text-xs font-mono text-[#161B18] dark:text-[#E8ECE9] focus:outline-none cursor-pointer"
            >
              {MARK57_ACCENTS.map((a) => (
                <option key={a.id} value={a.id} className="bg-[#141917] text-[#E8ECE9]">
                  {a.label}
                </option>
              ))}
            </select>
          </div>

          <div className="ac-segmented flex items-center gap-0.5" role="group" aria-label="Operating Mode">
            {MODES.map((mode) => (
              <button
                key={mode}
                type="button"
                onClick={() => onSwitchMode(mode)}
                className={`ac-segmented-item px-3 py-1 text-xs font-mono font-medium whitespace-nowrap shrink-0 cursor-pointer ${
                  activeMode === mode
                    ? 'ac-segmented-item-active'
                    : 'text-[#646D67] dark:text-[#8E9892] hover:text-[#161B18] dark:hover:text-[#E8ECE9]'
                }`}
              >
                {mode}
              </button>
            ))}
          </div>
        </div>
      </div>

      <SectionGuidePanel sectionId="core" />

      {/* Conversational Voice + Holo Canvas Panel */}
      {voicePanel}

      {/* Host System Telemetry Strip */}
      <section
        data-testid="host-telemetry-strip"
        className="ac-surface rounded-2xl px-4 py-2.5 flex flex-wrap items-center justify-between gap-3 text-xs font-mono tabular-nums"
      >
        <div className="flex flex-wrap items-center gap-4 text-[#161B18] dark:text-[#E8ECE9]">
          <span>
            <span className="text-[#646D67] dark:text-[#8E9892] mr-1.5">HOST:</span>
            {telemetry ? `${telemetry.platform} (${telemetry.cpuCount}c)` : 'Sampling host...'}
          </span>
          <span>
            <span className="text-[#646D67] dark:text-[#8E9892] mr-1.5">CPU:</span>
            <span className="text-[#2A8556] dark:text-[#5DBE8A]">{telemetry ? `${telemetry.cpuLoadPct.toFixed(1)}%` : '—'}</span>
          </span>
          <span>
            <span className="text-[#646D67] dark:text-[#8E9892] mr-1.5">RAM:</span>
            <span className="text-[#2A8556] dark:text-[#5DBE8A]">
              {telemetry ? `${telemetry.memUsedGb.toFixed(1)}/${telemetry.memTotalGb.toFixed(1)} GB (${telemetry.memUsedPct.toFixed(0)}%)` : '—'}
            </span>
          </span>
          <span>
            <span className="text-[#646D67] dark:text-[#8E9892] mr-1.5">UPTIME:</span>
            {telemetry ? formatUptime(telemetry.uptimeSec) : '—'}
          </span>
        </div>

        <button
          type="button"
          onClick={onOpenAutomation}
          className="text-[#2A8556] dark:text-[#5DBE8A] hover:underline cursor-pointer whitespace-nowrap"
        >
          Workers: {telemetry?.activeTasksCount ?? 0} · Routines: {telemetry?.activeRoutinesCount ?? 0} →
        </button>
      </section>

      {/* 4-Column KPI Grid */}
      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
        <div className="ac-surface rounded-2xl p-4">
          <div className="text-[11px] font-mono text-[#646D67] dark:text-[#8E9892]">Active Mode</div>
          <div className="text-lg font-display font-semibold text-[#2A8556] dark:text-[#5DBE8A] mt-1">{activeMode}</div>
          <div className="text-xs text-[#646D67] dark:text-[#8E9892] mt-1">Mark-LVII memory + JSON bus</div>
        </div>
        <div className="ac-surface rounded-2xl p-4">
          <div className="text-[11px] font-mono text-[#646D67] dark:text-[#8E9892]">RE Sandbox Gate</div>
          <div className={`text-lg font-display font-semibold mt-1 ${sandboxVerified ? 'text-[#2A8556] dark:text-[#5DBE8A]' : 'text-amber-500'}`}>
            {sandboxVerified ? 'VM VERIFIED' : 'STATIC-ONLY'}
          </div>
          <div className="text-xs text-[#646D67] dark:text-[#8E9892] mt-1">
            {artifacts.length} artifacts · {logsCount} ledger reports
          </div>
        </div>
        <div className="ac-surface rounded-2xl p-4">
          <div className="text-[11px] font-mono text-[#646D67] dark:text-[#8E9892]">Hard Risk Limit</div>
          <div className="text-lg font-display font-semibold tabular-nums text-[#2A8556] dark:text-[#5DBE8A] mt-1">
            {maxRiskPct.toFixed(2)}% / trade
          </div>
          <div className="text-xs text-[#646D67] dark:text-[#8E9892] mt-1">SL + DOL + R:R enforced</div>
        </div>
        <div className="ac-surface rounded-2xl p-4">
          <div className="text-[11px] font-mono text-[#646D67] dark:text-[#8E9892]">Trading Expectancy</div>
          <div className={`text-lg font-display font-semibold tabular-nums mt-1 ${journalStats.expectancyR >= 0 ? 'text-[#2A8556] dark:text-[#5DBE8A]' : 'text-rose-500'}`}>
            {journalStats.expectancyR >= 0 ? '+' : ''}{journalStats.expectancyR.toFixed(2)}R
          </div>
          <div className="text-xs text-[#646D67] dark:text-[#8E9892] mt-1">
            {journalStats.processAdherencePct}% adherence ({journalStats.totalTrades} trades)
          </div>
        </div>
      </div>

      {/* Latest Rebuilt Interactive App Strip */}
      {rebuiltApps.length > 0 && (
        <section
          data-testid="core-latest-rebuilt-app"
          className="ac-surface rounded-2xl px-4 py-3 flex flex-wrap items-center justify-between gap-3"
        >
          <div className="min-w-0 space-y-0.5">
            <div className="text-xs font-semibold text-[#2A8556] dark:text-[#5DBE8A]">
              Latest Rebuilt Interactive App · {rebuiltApps[0].title}
            </div>
            <div className="text-[11px] font-mono text-[#646D67] dark:text-[#8E9892] truncate">
              {rebuiltApps[0].targetInput} — {rebuiltApps[0].summary}
            </div>
          </div>
          <a
            href={rebuiltApps[0].url}
            target="_blank"
            rel="noopener noreferrer"
            className="ac-glass-btn inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs font-medium whitespace-nowrap shrink-0"
          >
            <ExternalLink className="w-3.5 h-3.5" aria-hidden="true" />
            Open Rebuilt App
          </a>
        </section>
      )}

      {/* Command Stream */}
      <section className="ac-surface rounded-2xl overflow-hidden">
        <div className="px-4 py-3 border-b border-black/[0.08] dark:border-white/[0.08] flex flex-wrap items-center justify-between gap-3">
          <h3 className="text-sm font-semibold text-[#161B18] dark:text-[#E8ECE9]">Command &amp; Reasoning Stream</h3>
          <div className="flex flex-wrap items-center gap-2">
            <label htmlFor="core-stream-filter" className="sr-only">
              Filter command stream
            </label>
            <input
              id="core-stream-filter"
              type="text"
              value={streamFilter}
              onChange={(e) => setStreamFilter(e.target.value)}
              placeholder="Filter log..."
              className="ac-surface-muted rounded-full px-3 py-1 text-xs font-mono text-[#161B18] dark:text-[#E8ECE9] w-32 sm:w-40 focus:outline-none"
            />
            {[
              { label: 'System Status', cmd: 'status' },
              { label: 'List Artifacts', cmd: 'list artifacts' },
              { label: 'Risk Guardrails', cmd: 'risk guardrails' },
              { label: 'Memory Brief', cmd: 'memory brief' },
            ].map((b) => (
              <button
                key={b.cmd}
                type="button"
                onClick={() => runQuick(b.cmd)}
                className="ac-glass-btn px-2.5 py-1 text-xs rounded-full cursor-pointer whitespace-nowrap"
              >
                {b.label}
              </button>
            ))}
          </div>
        </div>

        <div
          data-testid="command-stream"
          className="p-4 h-80 overflow-y-auto space-y-3 ac-surface-muted font-mono text-xs"
        >
          {visibleHistory.map((entry) => {
            const roleColor =
              entry.role === 'USER'
                ? 'text-sky-600 dark:text-sky-300'
                : entry.role === 'JARVIS'
                  ? 'text-[#2A8556] dark:text-[#5DBE8A]'
                  : 'text-amber-600 dark:text-amber-300';
            const timeLabel = new Date(entry.timestampUtc).toLocaleTimeString('en-US', { hour12: false });
            return (
              <div key={entry.id} className="leading-relaxed whitespace-pre-wrap break-words">
                <span className="text-[#646D67] dark:text-[#8E9892] mr-2 tabular-nums">[{timeLabel}]</span>
                <span className={`font-semibold mr-2 ${roleColor}`}>{entry.role}:</span>
                <span className="text-[#161B18] dark:text-[#E8ECE9]">{entry.text}</span>
              </div>
            );
          })}
          {sending && (
            <div className="text-[#2A8556] dark:text-[#5DBE8A]">Processing command through Mark-LVII Core...</div>
          )}
        </div>

        <form onSubmit={handleSubmit} className="p-3 border-t border-black/[0.08] dark:border-white/[0.08] flex gap-2.5">
          <label htmlFor="jarvis-command-input" className="sr-only">
            Command input
          </label>
          <input
            id="jarvis-command-input"
            type="text"
            value={input}
            onChange={(e) => setInput(e.target.value)}
            placeholder="Ask JARVIS Mark-LVII or RE any app (e.g. rea Netflix, rea https://example.com, status)..."
            className="flex-1 ac-surface-muted rounded-full px-3.5 py-2 text-xs font-mono text-[#161B18] dark:text-[#E8ECE9] focus:outline-none"
          />
          <button
            type="submit"
            disabled={sending || !input.trim()}
            className="ac-primary-btn inline-flex items-center gap-1.5 px-4 py-2 rounded-full text-xs font-medium disabled:opacity-45 cursor-pointer whitespace-nowrap shrink-0"
          >
            <Send className="w-3.5 h-3.5" aria-hidden="true" />
            Send Command
          </button>
        </form>
      </section>
    </div>
  );
}
