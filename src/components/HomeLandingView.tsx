import { FormEvent, useState } from 'react';
import {
  Activity,
  ArrowRight,
  BookOpen,
  BrainCircuit,
  Ear,
  ExternalLink,
  Mic,
  MicOff,
  Palette,
  PhoneOff,
  Send,
  ShieldAlert,
  ShieldCheck,
  Terminal,
  Volume2,
} from 'lucide-react';
import { JarvisVoiceName, VOICE_PROFILES, VoiceStatus, WakeWordStatus } from '../hooks/useJarvisVoice';
import { MARK57_ACCENTS, Mark57AccentId, Mark57AccentTheme } from '../lib/mark57Protocol';
import { HoloVisualMode, Mark57HoloCanvas } from './Mark57HoloCanvas';
import {
  ArtifactSummary,
  CommandEntry,
  HostTelemetrySnapshot,
  JarvisMode,
  JournalStats,
  NavSection,
  RebuiltAppSummary,
} from './types';

interface HomeLandingViewProps {
  activeMode: JarvisMode;
  sandboxVerified: boolean;
  maxRiskPct: number;
  nyClock: { nyTime: string; killzone: string; isActiveWindow: boolean };
  artifacts: ArtifactSummary[];
  logsCount: number;
  rebuiltApps: RebuiltAppSummary[];
  journalStats: JournalStats;
  telemetry: HostTelemetrySnapshot | null;
  commandHistory: CommandEntry[];
  accentId: Mark57AccentId;
  accent: Mark57AccentTheme;
  onSelectAccent: (id: Mark57AccentId) => void;
  onNavigate: (section: NavSection) => void;
  onSwitchMode: (mode: JarvisMode) => Promise<void>;
  onSendCommand: (command: string) => Promise<void>;
  voiceStatus: VoiceStatus;
  voiceName: JarvisVoiceName;
  onVoiceNameChange: (voice: JarvisVoiceName) => void;
  muted: boolean;
  onToggleMute: () => void;
  echoGuard: boolean;
  onToggleEchoGuard: () => void;
  wakeWordEnabled: boolean;
  wakeStatus: WakeWordStatus;
  onToggleWakeWord: () => void;
  autoSpeakReplies: boolean;
  onToggleAutoSpeak: () => void;
  micLevel: number;
  speakerLevel: number;
  liveInputTranscript: string;
  liveOutputTranscript: string;
  voiceError: string | null;
  onStartVoice: () => void;
  onStopVoice: () => void;
}

function formatUptime(sec: number): string {
  const h = Math.floor(sec / 3600);
  const m = Math.floor((sec % 3600) / 60);
  const s = sec % 60;
  return h > 0 ? `${h}h ${m}m` : `${m}m ${s}s`;
}

const MODES: JarvisMode[] = ['CORE', 'RE-LAB', 'ICT-DEXTER', 'LEARNING'];

export function HomeLandingView({
  activeMode,
  sandboxVerified,
  maxRiskPct,
  nyClock,
  artifacts,
  logsCount,
  rebuiltApps,
  journalStats,
  telemetry,
  commandHistory,
  accentId,
  accent,
  onSelectAccent,
  onNavigate,
  onSwitchMode,
  onSendCommand,
  voiceStatus,
  voiceName,
  onVoiceNameChange,
  muted,
  onToggleMute,
  echoGuard,
  onToggleEchoGuard,
  wakeWordEnabled,
  wakeStatus,
  onToggleWakeWord,
  autoSpeakReplies,
  onToggleAutoSpeak,
  micLevel,
  speakerLevel,
  liveInputTranscript,
  liveOutputTranscript,
  voiceError,
  onStartVoice,
  onStopVoice,
}: HomeLandingViewProps) {
  const [holoMode, setHoloMode] = useState<HoloVisualMode>('merged');
  const [quickInput, setQuickInput] = useState('');
  const [sending, setSending] = useState(false);

  const isLive = voiceStatus === 'live';
  const isConnecting = voiceStatus === 'connecting';
  const latestResponses = commandHistory.slice(-3);

  async function handleQuickSubmit(e: FormEvent) {
    e.preventDefault();
    const cmd = quickInput.trim();
    if (!cmd || sending) return;
    setSending(true);
    setQuickInput('');
    try {
      await onSendCommand(cmd);
    } finally {
      setSending(false);
    }
  }

  async function runPreset(cmd: string) {
    if (sending) return;
    setSending(true);
    try {
      await onSendCommand(cmd);
    } finally {
      setSending(false);
    }
  }

  return (
    <div className="space-y-6" data-testid="home-landing-view">
      {/* Futuristic Hero Stage: Merged Big Holo Face Avatar + Arc Reactor Core */}
      <section
        className="relative p-5 md:p-6 rounded-xl bg-[#0b121e] border border-slate-800/90 overflow-hidden"
        style={{ boxShadow: `inset 0 1px 0 rgba(255,255,255,0.03), 0 0 42px -18px ${accent.glowRgba}` }}
      >
        <div className="flex flex-wrap items-center justify-between gap-3 pb-4 border-b border-slate-800/80">
          <div>
            <div className="text-[11px] font-mono tracking-wider uppercase text-cyan-300">
              JARVIS Mark-LVII · Autonomous Holographic Interface
            </div>
            <h1 className="text-lg md:text-xl font-semibold text-slate-100 mt-0.5">
              Integrated Command, Reverse-Engineering &amp; Quantitative Trading Core
            </h1>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-[#070b12] border border-slate-800">
              <Palette className="w-3.5 h-3.5 text-slate-400" aria-hidden="true" />
              <label htmlFor="home-accent-select" className="sr-only">
                HUD Accent Theme
              </label>
              <select
                id="home-accent-select"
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

            <div
              role="group"
              aria-label="Home Hologram Display Mode"
              className="inline-flex rounded-lg border border-slate-800 bg-[#070b12] p-0.5"
            >
              {(
                [
                  { id: 'merged', label: 'Merged Core' },
                  { id: 'avatar', label: 'Holo Face' },
                  { id: 'reactor', label: 'Reactor Core' },
                ] as { id: HoloVisualMode; label: string }[]
              ).map((item) => (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setHoloMode(item.id)}
                  className={`px-2.5 py-1 text-xs font-mono rounded-md cursor-pointer whitespace-nowrap transition-colors ${
                    holoMode === item.id
                      ? 'bg-cyan-500/15 text-cyan-200 border border-cyan-500/40'
                      : 'text-slate-400 hover:text-slate-200 border border-transparent'
                  }`}
                >
                  {item.label}
                </button>
              ))}
            </div>
          </div>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 pt-5 items-center">
          {/* Centerpiece Merged Holo Face + Arc Reactor Canvas */}
          <div className="lg:col-span-5 flex flex-col items-center gap-3">
            <div className="relative p-2 rounded-2xl bg-[#070b12] border border-slate-800/90">
              <Mark57HoloCanvas
                mode={holoMode}
                size="hero"
                accent={accent}
                voiceStatus={voiceStatus}
                micLevel={micLevel}
                speakerLevel={speakerLevel}
                liveOutputTranscript={liveOutputTranscript}
              />
            </div>

            <div className="w-full max-w-[348px] grid grid-cols-2 gap-3 text-xs font-mono">
              <div className="p-2 rounded bg-[#070b12] border border-slate-800/80">
                <div className="flex justify-between text-slate-400">
                  <span>MIC IN</span>
                  <span className="tabular-nums text-emerald-300">{(micLevel * 100).toFixed(0)}%</span>
                </div>
                <div className="mt-1.5 h-1 rounded-full bg-slate-800 overflow-hidden">
                  <div
                    className="h-full bg-emerald-400 transition-all duration-75"
                    style={{ width: `${Math.min(100, Math.round(micLevel * 100))}%` }}
                  />
                </div>
              </div>
              <div className="p-2 rounded bg-[#070b12] border border-slate-800/80">
                <div className="flex justify-between text-slate-400">
                  <span>HOLO VOICE</span>
                  <span className="tabular-nums text-cyan-300">{(speakerLevel * 100).toFixed(0)}%</span>
                </div>
                <div className="mt-1.5 h-1 rounded-full bg-slate-800 overflow-hidden">
                  <div
                    className="h-full bg-cyan-400 transition-all duration-75"
                    style={{ width: `${Math.min(100, Math.round(speakerLevel * 100))}%` }}
                  />
                </div>
              </div>
            </div>
          </div>

          {/* Right Tactical Interface: Voice Controls, Quick Command, Live Stream */}
          <div className="lg:col-span-7 space-y-4">
            <div className="p-4 rounded-lg bg-[#070b12] border border-slate-800/90 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="text-xs font-mono text-slate-300">
                  {isLive
                    ? speakerLevel > 0.05
                      ? 'STATUS: JARVIS SPEAKING · VISEME SYNC ACTIVE'
                      : muted
                        ? 'STATUS: CONNECTED · MICROPHONE MUTED'
                        : 'STATUS: LISTENING · 16KHZ DUPLEX LINK'
                    : isConnecting
                      ? 'STATUS: ESTABLISHING LIVE VOICE BRIDGE...'
                      : wakeStatus === 'listening'
                        ? 'STATUS: WAKE LISTENER ARMED ("HEY JARVIS")'
                        : 'STATUS: STANDBY · READY FOR VOICE OR COMMAND'}
                </div>

                {isLive || isConnecting ? (
                  <button
                    type="button"
                    onClick={onStopVoice}
                    className="inline-flex items-center gap-1.5 px-4 py-2 rounded-md text-xs font-medium bg-rose-500/15 text-rose-200 border border-rose-500/45 hover:bg-rose-500/25 cursor-pointer whitespace-nowrap"
                  >
                    <PhoneOff className="w-3.5 h-3.5" aria-hidden="true" />
                    End Voice Link
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={onStartVoice}
                    className="inline-flex items-center gap-1.5 px-4 py-2 rounded-md text-xs font-medium bg-cyan-500/20 text-cyan-200 border border-cyan-500/50 hover:bg-cyan-500/30 cursor-pointer whitespace-nowrap"
                  >
                    <Mic className="w-3.5 h-3.5" aria-hidden="true" />
                    Engage Voice Link
                  </button>
                )}
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <label htmlFor="home-voice-profile" className="sr-only">
                  Voice Profile
                </label>
                <select
                  id="home-voice-profile"
                  value={voiceName}
                  disabled={isLive || isConnecting}
                  onChange={(e) => onVoiceNameChange(e.target.value as JarvisVoiceName)}
                  className="bg-[#0d1421] border border-slate-700 rounded-md px-2.5 py-1.5 text-xs font-mono text-slate-100 disabled:opacity-50"
                >
                  {VOICE_PROFILES.map((v) => (
                    <option key={v.id} value={v.id}>
                      {v.label}
                    </option>
                  ))}
                </select>

                <label className="inline-flex items-center gap-1.5 text-xs text-slate-300 px-2.5 py-1.5 rounded-md border border-slate-800 bg-[#0d1421] cursor-pointer whitespace-nowrap">
                  <input type="checkbox" checked={echoGuard} onChange={onToggleEchoGuard} />
                  <ShieldCheck className="w-3.5 h-3.5 text-emerald-400" aria-hidden="true" />
                  Echo Guard
                </label>

                <label className="inline-flex items-center gap-1.5 text-xs text-slate-300 px-2.5 py-1.5 rounded-md border border-slate-800 bg-[#0d1421] cursor-pointer whitespace-nowrap">
                  <input type="checkbox" checked={wakeWordEnabled} onChange={onToggleWakeWord} />
                  <Ear className={`w-3.5 h-3.5 ${wakeStatus === 'listening' ? 'text-cyan-300' : 'text-slate-400'}`} aria-hidden="true" />
                  Hey JARVIS
                </label>

                <label className="inline-flex items-center gap-1.5 text-xs text-slate-300 px-2.5 py-1.5 rounded-md border border-slate-800 bg-[#0d1421] cursor-pointer whitespace-nowrap">
                  <input type="checkbox" checked={autoSpeakReplies} onChange={onToggleAutoSpeak} />
                  <Volume2 className="w-3.5 h-3.5 text-cyan-300" aria-hidden="true" />
                  Auto-Speak
                </label>

                {isLive && (
                  <button
                    type="button"
                    onClick={onToggleMute}
                    className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-md text-xs font-medium border cursor-pointer whitespace-nowrap ${
                      muted
                        ? 'bg-amber-500/15 border-amber-500/45 text-amber-200'
                        : 'bg-slate-800 border-slate-700 text-slate-200'
                    }`}
                  >
                    {muted ? <MicOff className="w-3.5 h-3.5" aria-hidden="true" /> : <Mic className="w-3.5 h-3.5" aria-hidden="true" />}
                    {muted ? 'Unmute' : 'Mute'}
                  </button>
                )}
              </div>

              {(liveInputTranscript || liveOutputTranscript) && (
                <div className="p-2.5 rounded bg-[#0d1421] border border-slate-800 text-xs font-mono space-y-1">
                  {liveInputTranscript && (
                    <div className="text-sky-300">
                      <span className="text-slate-500 mr-2">YOU:</span>
                      {liveInputTranscript}
                    </div>
                  )}
                  {liveOutputTranscript && (
                    <div className="text-cyan-200">
                      <span className="text-slate-500 mr-2">JARVIS:</span>
                      {liveOutputTranscript}
                    </div>
                  )}
                </div>
              )}

              {voiceError && (
                <div
                  role="alert"
                  className="p-2.5 rounded bg-rose-500/10 border border-rose-500/35 text-xs font-mono text-rose-200 flex flex-wrap items-center justify-between gap-2"
                >
                  <span>{voiceError}</span>
                  {typeof window !== 'undefined' && (
                    <a
                      href={window.location.href}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1 px-2.5 py-1 rounded bg-cyan-500/15 border border-cyan-500/40 text-cyan-200 whitespace-nowrap"
                    >
                      <ExternalLink className="w-3 h-3" aria-hidden="true" />
                      Open in New Tab
                    </a>
                  )}
                </div>
              )}
            </div>

            {/* Direct Command Interface on Home */}
            <div className="p-4 rounded-lg bg-[#070b12] border border-slate-800/90 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-xs font-semibold text-slate-200">Direct Command Relay</span>
                <div className="flex flex-wrap items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => void runPreset('status')}
                    className="px-2 py-1 text-[11px] font-mono rounded border border-slate-800 text-slate-300 hover:bg-slate-800 cursor-pointer"
                  >
                    Status
                  </button>
                  <button
                    type="button"
                    onClick={() => void runPreset('list artifacts')}
                    className="px-2 py-1 text-[11px] font-mono rounded border border-slate-800 text-slate-300 hover:bg-slate-800 cursor-pointer"
                  >
                    Artifacts
                  </button>
                  <button
                    type="button"
                    onClick={() => void runPreset('memory brief')}
                    className="px-2 py-1 text-[11px] font-mono rounded border border-slate-800 text-slate-300 hover:bg-slate-800 cursor-pointer"
                  >
                    Memory
                  </button>
                </div>
              </div>

              <div className="space-y-1.5 max-h-28 overflow-y-auto font-mono text-xs">
                {latestResponses.length === 0 ? (
                  <div className="text-slate-500">Ready for Mark-LVII command or REA acquisition...</div>
                ) : (
                  latestResponses.map((entry) => (
                    <div key={entry.id} className="truncate">
                      <span
                        className={`font-semibold mr-2 ${
                          entry.role === 'USER'
                            ? 'text-sky-300'
                            : entry.role === 'JARVIS'
                              ? 'text-cyan-300'
                              : 'text-amber-300'
                        }`}
                      >
                        {entry.role}:
                      </span>
                      <span className="text-slate-300">{entry.text}</span>
                    </div>
                  ))
                )}
              </div>

              <form onSubmit={handleQuickSubmit} className="flex gap-2">
                <label htmlFor="home-command-input" className="sr-only">
                  Quick command input
                </label>
                <input
                  id="home-command-input"
                  type="text"
                  value={quickInput}
                  onChange={(e) => setQuickInput(e.target.value)}
                  placeholder="Command JARVIS or RE any app (e.g. rea Netflix, status, memory)..."
                  className="flex-1 bg-[#0d1421] border border-slate-700/80 rounded-md px-3 py-2 text-xs font-mono text-slate-100 placeholder:text-slate-500 focus:outline-none focus:border-cyan-400"
                />
                <button
                  type="submit"
                  disabled={sending || !quickInput.trim()}
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-md text-xs font-medium bg-cyan-500/20 text-cyan-200 border border-cyan-500/45 hover:bg-cyan-500/30 disabled:opacity-45 cursor-pointer whitespace-nowrap"
                >
                  <Send className="w-3.5 h-3.5" aria-hidden="true" />
                  {sending ? 'Running...' : 'Execute'}
                </button>
              </form>
            </div>
          </div>
        </div>
      </section>

      {/* Live Host & Risk Telemetry Ribbon */}
      <section className="px-4 py-2.5 rounded-lg bg-[#0d1421] border border-slate-800/90 flex flex-wrap items-center justify-between gap-3 text-xs font-mono tabular-nums">
        <div className="flex flex-wrap items-center gap-4 text-slate-300">
          <span>
            <span className="text-slate-500 mr-1.5">CPU</span>
            <span className="text-cyan-300">{telemetry ? `${telemetry.cpuLoadPct.toFixed(1)}%` : '—'}</span>
          </span>
          <span>
            <span className="text-slate-500 mr-1.5">RAM</span>
            <span className="text-cyan-300">
              {telemetry ? `${telemetry.memUsedGb.toFixed(1)}/${telemetry.memTotalGb.toFixed(1)} GB (${telemetry.memUsedPct.toFixed(0)}%)` : '—'}
            </span>
          </span>
          <span>
            <span className="text-slate-500 mr-1.5">UPTIME</span>
            {telemetry ? formatUptime(telemetry.uptimeSec) : '—'}
          </span>
          <span>
            <span className="text-slate-500 mr-1.5">NY WINDOW</span>
            <span className={nyClock.isActiveWindow ? 'text-emerald-400' : 'text-amber-300'}>
              {nyClock.nyTime} ({nyClock.killzone})
            </span>
          </span>
          <span>
            <span className="text-slate-500 mr-1.5">RISK CAP</span>
            <span className="text-emerald-400">{maxRiskPct.toFixed(2)}%</span>
          </span>
        </div>

        <button
          type="button"
          onClick={() => onNavigate('automation')}
          className="inline-flex items-center gap-1.5 text-cyan-300 hover:text-cyan-200 cursor-pointer whitespace-nowrap"
        >
          <BrainCircuit className="w-3.5 h-3.5" aria-hidden="true" />
          Workers: {telemetry?.activeTasksCount ?? 0} · Routines: {telemetry?.activeRoutinesCount ?? 0} →
        </button>
      </section>

      {/* 4 Interactive Domain Launchpad Cards */}
      <section className="grid grid-cols-1 md:grid-cols-2 gap-4">
        {/* Core Command Module Card */}
        <div className="p-4 rounded-xl bg-[#0d1421] border border-cyan-500/30 flex flex-col justify-between gap-4">
          <div className="space-y-2.5">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Terminal className="w-4 h-4 text-cyan-300" aria-hidden="true" />
                <h2 className="text-sm font-semibold text-slate-100">Core Command &amp; Orchestration</h2>
              </div>
              <span className="text-xs font-mono text-cyan-300">{activeMode}</span>
            </div>
            <p className="text-xs text-slate-400">
              Full reasoning console, domain routing, memory injection, and voice session stream.
            </p>
            <div className="flex flex-wrap gap-1.5 pt-1">
              {MODES.map((m) => (
                <button
                  key={m}
                  type="button"
                  onClick={() => void onSwitchMode(m)}
                  className={`px-2 py-1 text-[11px] font-mono rounded border cursor-pointer ${
                    activeMode === m
                      ? 'bg-cyan-500/15 border-cyan-500/45 text-cyan-200'
                      : 'bg-[#070b12] border-slate-800 text-slate-400 hover:text-slate-200'
                  }`}
                >
                  {m}
                </button>
              ))}
            </div>
          </div>

          <button
            type="button"
            onClick={() => onNavigate('core')}
            className="inline-flex items-center justify-between px-3 py-2 rounded-md text-xs font-medium bg-cyan-500/12 text-cyan-200 border border-cyan-500/35 hover:bg-cyan-500/20 cursor-pointer"
          >
            <span>Open Core Command Console</span>
            <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
          </button>
        </div>

        {/* RE-Lab Inspector Card */}
        <div className="p-4 rounded-xl bg-[#0d1421] border border-emerald-500/30 flex flex-col justify-between gap-4">
          <div className="space-y-2.5">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                {sandboxVerified ? (
                  <ShieldCheck className="w-4 h-4 text-emerald-400" aria-hidden="true" />
                ) : (
                  <ShieldAlert className="w-4 h-4 text-amber-400" aria-hidden="true" />
                )}
                <h2 className="text-sm font-semibold text-slate-100">RE-Lab Inspector (morluto/rea)</h2>
              </div>
              <span className="text-xs font-mono text-emerald-300">263 MCP Tools</span>
            </div>
            <p className="text-xs text-slate-400">
              Binary, APK, JS, WASM, PCAP &amp; EVM forensic workbench with interactive clean-room app rebuilding.
            </p>
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs font-mono text-slate-300 bg-[#070b12] px-3 py-2 rounded border border-slate-800">
              <span>{artifacts.length} artifacts · {logsCount} reports</span>
              {rebuiltApps[0] && (
                <a
                  href={rebuiltApps[0].url}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1 text-emerald-300 hover:text-emerald-200"
                >
                  <ExternalLink className="w-3 h-3" aria-hidden="true" />
                  Launch {rebuiltApps[0].title.slice(0, 18)}
                </a>
              )}
            </div>
          </div>

          <button
            type="button"
            onClick={() => onNavigate('rea')}
            className="inline-flex items-center justify-between px-3 py-2 rounded-md text-xs font-medium bg-emerald-500/12 text-emerald-200 border border-emerald-500/35 hover:bg-emerald-500/20 cursor-pointer"
          >
            <span>Open RE-Lab Forensic Workbench</span>
            <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
          </button>
        </div>

        {/* ICT 2022 + DexterLab SD Card */}
        <div className="p-4 rounded-xl bg-[#0d1421] border border-sky-500/30 flex flex-col justify-between gap-4">
          <div className="space-y-2.5">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Activity className="w-4 h-4 text-sky-300" aria-hidden="true" />
                <h2 className="text-sm font-semibold text-slate-100">ICT 2022 + DexterLab SD Engine</h2>
              </div>
              <span className="text-xs font-mono text-sky-300">{nyClock.nyTime} NY</span>
            </div>
            <p className="text-xs text-slate-400">
              Liquidity Sweep → Displacement → MSS → FVG OTE detection paired with exact -1.0 to -4.0 SD math &amp; multimodal chart stack analysis.
            </p>
            <div className="text-xs font-mono text-slate-300 bg-[#070b12] px-3 py-2 rounded border border-slate-800">
              Session: {nyClock.killzone}
            </div>
          </div>

          <button
            type="button"
            onClick={() => onNavigate('ict')}
            className="inline-flex items-center justify-between px-3 py-2 rounded-md text-xs font-medium bg-sky-500/12 text-sky-200 border border-sky-500/35 hover:bg-sky-500/20 cursor-pointer"
          >
            <span>Open ICT + DexterLab Desk</span>
            <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
          </button>
        </div>

        {/* Learning Journal Card */}
        <div className="p-4 rounded-xl bg-[#0d1421] border border-amber-500/30 flex flex-col justify-between gap-4">
          <div className="space-y-2.5">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <BookOpen className="w-4 h-4 text-amber-300" aria-hidden="true" />
                <h2 className="text-sm font-semibold text-slate-100">Continuous Learning Journal</h2>
              </div>
              <span className={`text-xs font-mono ${journalStats.expectancyR >= 0 ? 'text-emerald-400' : 'text-rose-400'}`}>
                {journalStats.expectancyR >= 0 ? '+' : ''}{journalStats.expectancyR.toFixed(2)}R
              </span>
            </div>
            <p className="text-xs text-slate-400">
              4-quadrant process vs. outcome attribution, root-cause failure tags, and out-of-sample weight gating.
            </p>
            <div className="text-xs font-mono tabular-nums text-slate-300 bg-[#070b12] px-3 py-2 rounded border border-slate-800">
              {journalStats.totalTrades} trades · {journalStats.winRatePct}% win · {journalStats.processAdherencePct}% process adherence
            </div>
          </div>

          <button
            type="button"
            onClick={() => onNavigate('journal')}
            className="inline-flex items-center justify-between px-3 py-2 rounded-md text-xs font-medium bg-amber-500/12 text-amber-200 border border-amber-500/35 hover:bg-amber-500/20 cursor-pointer"
          >
            <span>Open Learning Attribution Ledger</span>
            <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
          </button>
        </div>
      </section>
    </div>
  );
}
