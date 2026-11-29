import { FormEvent, ReactNode, useState } from 'react';
import { ExternalLink, Palette, Send } from 'lucide-react';
import { MARK57_ACCENTS, Mark57AccentId } from '../lib/mark57Protocol';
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
    <div className="space-y-5">
      {/* Mode Switcher & Accent Theme Selector */}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h2 className="text-base font-semibold text-slate-100">JARVIS Mark-LVII Neural Orchestrator</h2>
          <p className="text-xs text-slate-400 mt-0.5">
            Real-time voice, holo viseme link, persistent 6-category memory, morluto/rea MCP, and ICT + DexterLab orchestration.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <div className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-[#0d1421] border border-slate-800">
            <Palette className="w-3.5 h-3.5 text-slate-400" aria-hidden="true" />
            <label htmlFor="mark57-accent-select" className="sr-only">
              HUD Accent Theme
            </label>
            <select
              id="mark57-accent-select"
              value={accentId}
              onChange={(e) => onSelectAccent(e.target.value as Mark57AccentId)}
              className="bg-transparent text-xs font-mono text-slate-200 focus:outline-none cursor-pointer"
            >
              {MARK57_ACCENTS.map((a) => (
                <option key={a.id} value={a.id} className="bg-[#0d1421] text-slate-100">
                  {a.label}
                </option>
              ))}
            </select>
          </div>

          <div className="flex items-center gap-1 p-1 rounded-lg bg-[#0d1421] border border-slate-800" role="group" aria-label="Operating Mode">
            {MODES.map((mode) => (
              <button
                key={mode}
                type="button"
                onClick={() => onSwitchMode(mode)}
                className={`px-3 py-1.5 text-xs font-mono font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  activeMode === mode
                    ? 'bg-cyan-500/15 text-cyan-200 border border-cyan-500/40'
                    : 'text-slate-400 hover:text-slate-200 border border-transparent'
                }`}
              >
                {mode}
              </button>
            ))}
          </div>
        </div>
      </div>

      {/* Conversational Voice + Holo Canvas Panel */}
      {voicePanel}

      {/* Real Host System Telemetry Strip (Mark-LVII/gui/metrics.py) */}
      <section
        data-testid="host-telemetry-strip"
        className="px-4 py-2.5 rounded-lg bg-[#0d1421] border border-slate-800/90 flex flex-wrap items-center justify-between gap-3 text-xs font-mono tabular-nums"
      >
        <div className="flex flex-wrap items-center gap-4 text-slate-300">
          <span>
            <span className="text-slate-500 mr-1.5">HOST:</span>
            {telemetry ? `${telemetry.platform} (${telemetry.cpuCount}c)` : 'Sampling host...'}
          </span>
          <span>
            <span className="text-slate-500 mr-1.5">CPU:</span>
            <span className="text-cyan-300">{telemetry ? `${telemetry.cpuLoadPct.toFixed(1)}%` : '—'}</span>
          </span>
          <span>
            <span className="text-slate-500 mr-1.5">RAM:</span>
            <span className="text-cyan-300">
              {telemetry ? `${telemetry.memUsedGb.toFixed(1)}/${telemetry.memTotalGb.toFixed(1)} GB (${telemetry.memUsedPct.toFixed(0)}%)` : '—'}
            </span>
          </span>
          <span>
            <span className="text-slate-500 mr-1.5">UPTIME:</span>
            {telemetry ? formatUptime(telemetry.uptimeSec) : '—'}
          </span>
        </div>

        <button
          type="button"
          onClick={onOpenAutomation}
          className="text-cyan-300 hover:text-cyan-200 cursor-pointer whitespace-nowrap"
        >
          Workers: {telemetry?.activeTasksCount ?? 0} · Routines: {telemetry?.activeRoutinesCount ?? 0} →
        </button>
      </section>

      {/* 4-Column KPI Grid */}
      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
        <div className="p-4 rounded-lg bg-[#0d1421] border border-slate-800/90">
          <div className="text-xs text-slate-400">Active Mode</div>
          <div className="text-lg font-semibold font-mono text-cyan-300 mt-1">{activeMode}</div>
          <div className="text-xs text-slate-500 mt-1">Mark-LVII memory + JSON bus</div>
        </div>
        <div className="p-4 rounded-lg bg-[#0d1421] border border-slate-800/90">
          <div className="text-xs text-slate-400">RE Sandbox Gate</div>
          <div className={`text-lg font-semibold font-mono mt-1 ${sandboxVerified ? 'text-emerald-400' : 'text-amber-300'}`}>
            {sandboxVerified ? 'VM VERIFIED' : 'STATIC-ONLY'}
          </div>
          <div className="text-xs text-slate-500 mt-1">
            {artifacts.length} artifacts · {logsCount} ledger reports
          </div>
        </div>
        <div className="p-4 rounded-lg bg-[#0d1421] border border-slate-800/90">
          <div className="text-xs text-slate-400">Hard Risk Limit</div>
          <div className="text-lg font-semibold font-mono tabular-nums text-emerald-400 mt-1">
            {maxRiskPct.toFixed(2)}% / trade
          </div>
          <div className="text-xs text-slate-500 mt-1">SL + DOL + R:R enforced</div>
        </div>
        <div className="p-4 rounded-lg bg-[#0d1421] border border-slate-800/90">
          <div className="text-xs text-slate-400">Trading Expectancy</div>
          <div className={`text-lg font-semibold font-mono tabular-nums mt-1 ${journalStats.expectancyR >= 0 ? 'text-cyan-300' : 'text-rose-400'}`}>
            {journalStats.expectancyR >= 0 ? '+' : ''}{journalStats.expectancyR.toFixed(2)}R
          </div>
          <div className="text-xs text-slate-500 mt-1">
            {journalStats.processAdherencePct}% process adherence ({journalStats.totalTrades} trades)
          </div>
        </div>
      </div>

      {/* Latest Rebuilt Interactive App Strip */}
      {rebuiltApps.length > 0 && (
        <section
          data-testid="core-latest-rebuilt-app"
          className="px-4 py-3 rounded-lg bg-[#0d1421] border border-emerald-500/35 flex flex-wrap items-center justify-between gap-3"
        >
          <div className="min-w-0 space-y-0.5">
            <div className="text-xs font-semibold text-emerald-300">
              Latest Rebuilt Interactive App · {rebuiltApps[0].title}
            </div>
            <div className="text-[11px] font-mono text-slate-400 truncate">
              {rebuiltApps[0].targetInput} — {rebuiltApps[0].summary}
            </div>
          </div>
          <a
            href={rebuiltApps[0].url}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-medium bg-emerald-500/15 text-emerald-200 border border-emerald-500/45 hover:bg-emerald-500/25 whitespace-nowrap shrink-0"
          >
            <ExternalLink className="w-3.5 h-3.5" aria-hidden="true" />
            Open Rebuilt App in New Tab
          </a>
        </section>
      )}

      {/* Command Stream */}
      <section className="rounded-lg bg-[#0d1421] border border-slate-800/90 overflow-hidden">
        <div className="px-4 py-3 border-b border-slate-800/80 flex flex-wrap items-center justify-between gap-3">
          <h3 className="text-sm font-medium text-slate-200">Command &amp; Reasoning Stream</h3>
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
              className="bg-[#070b12] border border-slate-700/80 rounded px-2.5 py-1 text-xs font-mono text-slate-100 placeholder:text-slate-500 w-32 sm:w-40"
            />
            <button
              type="button"
              onClick={() => runQuick('status')}
              className="px-2.5 py-1 text-xs rounded border border-slate-700 text-slate-300 hover:bg-slate-800 transition-colors cursor-pointer whitespace-nowrap"
            >
              System Status
            </button>
            <button
              type="button"
              onClick={() => runQuick('list artifacts')}
              className="px-2.5 py-1 text-xs rounded border border-slate-700 text-slate-300 hover:bg-slate-800 transition-colors cursor-pointer whitespace-nowrap"
            >
              List Artifacts
            </button>
            <button
              type="button"
              onClick={() => runQuick('risk guardrails')}
              className="px-2.5 py-1 text-xs rounded border border-slate-700 text-slate-300 hover:bg-slate-800 transition-colors cursor-pointer whitespace-nowrap"
            >
              Risk Guardrails
            </button>
            <button
              type="button"
              onClick={() => runQuick('memory brief')}
              className="px-2.5 py-1 text-xs rounded border border-slate-700 text-slate-300 hover:bg-slate-800 transition-colors cursor-pointer whitespace-nowrap"
            >
              Memory Brief
            </button>
          </div>
        </div>

        <div
          data-testid="command-stream"
          className="p-4 h-80 overflow-y-auto space-y-3 bg-[#070b12] font-mono text-xs"
        >
          {visibleHistory.map((entry) => {
            const roleColor =
              entry.role === 'USER'
                ? 'text-sky-300'
                : entry.role === 'JARVIS'
                  ? 'text-cyan-300'
                  : 'text-amber-300';
            const timeLabel = new Date(entry.timestampUtc).toLocaleTimeString('en-US', { hour12: false });
            return (
              <div key={entry.id} className="leading-relaxed whitespace-pre-wrap break-words">
                <span className="text-slate-500 mr-2 tabular-nums">[{timeLabel}]</span>
                <span className={`font-semibold mr-2 ${roleColor}`}>{entry.role}:</span>
                <span className="text-slate-200">{entry.text}</span>
              </div>
            );
          })}
          {sending && (
            <div className="text-cyan-400">Processing command through Mark-LVII Core...</div>
          )}
        </div>

        <form onSubmit={handleSubmit} className="p-3 border-t border-slate-800/80 flex gap-2.5 bg-[#090f1a]">
          <label htmlFor="jarvis-command-input" className="sr-only">
            Command input
          </label>
          <input
            id="jarvis-command-input"
            type="text"
            value={input}
            onChange={(e) => setInput(e.target.value)}
            placeholder="Ask JARVIS Mark-LVII or RE any app (e.g. rea Netflix, rea https://example.com, status)..."
            className="flex-1 bg-[#070b12] border border-slate-700/80 rounded-md px-3 py-2 text-xs font-mono text-slate-100 placeholder:text-slate-500 focus:outline-none focus:border-cyan-400"
          />
          <button
            type="submit"
            disabled={sending || !input.trim()}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-md text-xs font-medium bg-cyan-500/15 text-cyan-200 border border-cyan-500/40 hover:bg-cyan-500/25 disabled:opacity-45 cursor-pointer whitespace-nowrap shrink-0"
          >
            <Send className="w-3.5 h-3.5" aria-hidden="true" />
            Send Command
          </button>
        </form>
      </section>
    </div>
  );
}
