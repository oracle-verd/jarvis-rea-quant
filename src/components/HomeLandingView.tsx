import { FormEvent, useEffect, useState } from 'react';
import {
  Activity,
  ArrowRight,
  BookOpen,
  BrainCircuit,
  Ear,
  ExternalLink,
  Eye,
  FlaskConical,
  Mic,
  MicOff,
  Palette,
  PhoneOff,
  Radar,
  Send,
  ShieldAlert,
  ShieldCheck,
  Terminal,
  Volume2,
  Zap,
} from 'lucide-react';
import alpineBackdrop from '../assets/images/alphachaser_alpine_mist_1796455334853.jpg';
import { JarvisVoiceName, VOICE_PROFILES, VoiceStatus, WakeWordStatus } from '../hooks/useJarvisVoice';
import { getNyKillzoneStatus } from '../lib/ictDexter';
import {
  BacktestResult,
  buildJournalRCurve,
  EquityPeriodFilter,
  sliceEquityByPeriod,
} from '../lib/backtestEngine';
import { TradeRecord } from '../lib/learningJournal';
import { MARK57_ACCENTS, Mark57AccentId, Mark57AccentTheme } from '../lib/mark57Protocol';
import { HoloVisualMode, Mark57HoloCanvas } from './Mark57HoloCanvas';
import { NonCustodialReadinessSection } from './NonCustodialReadinessSection';
import { EquityCurveChart, RiskAllocationDonut } from './OverviewPulseCharts';
import { SectionGuidePanel } from './SectionGuidePanel';
import {
  ArtifactSummary,
  BrokerAdapterEnvStatus,
  BrokerAdapterId,
  CommandEntry,
  HostTelemetrySnapshot,
  JarvisMode,
  JournalStats,
  NavSection,
  ReadinessStepState,
  RebuiltAppSummary,
  TradingWorkspace,
  WorkspaceCapitalMetrics,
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
  trades: TradeRecord[];
  activeWorkspace: TradingWorkspace | null;
  capitalMetrics: WorkspaceCapitalMetrics | null;
  brokerEnvStatus: BrokerAdapterEnvStatus[];
  latestBacktest: (BacktestResult & { dataSource?: string }) | null;
  telemetry: HostTelemetrySnapshot | null;
  commandHistory: CommandEntry[];
  accentId: Mark57AccentId;
  accent: Mark57AccentTheme;
  onSelectAccent: (id: Mark57AccentId) => void;
  onNavigate: (section: NavSection) => void;
  onSwitchMode: (mode: JarvisMode) => Promise<void>;
  onSendCommand: (command: string) => Promise<void>;
  onToggleReadinessStep: (stepId: ReadinessStepState['id']) => Promise<void>;
  onAutoVerifyAllReadiness: () => Promise<void>;
  onUpdateBrokerGuard: (payload: {
    adapter?: BrokerAdapterId;
    orderRoutingEnabled?: boolean;
    lockToPaperOnly?: boolean;
  }) => Promise<void>;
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
  visionStreamingEnabled?: boolean;
  onToggleVisionStreaming?: () => void;
  micLevel: number;
  speakerLevel: number;
  liveInputTranscript: string;
  liveOutputTranscript: string;
  voiceError: string | null;
  onStartVoice: () => void;
  onStopVoice: () => void;
  visionInspector?: {
    previewUrl: string | null;
    mode: string;
    capturedAt: string | null;
    controlsCount: number;
    realChartReady: boolean;
    capturing: boolean;
  };
  onVerifyVisionCapture?: () => void;
}

function formatUptime(sec: number): string {
  const h = Math.floor(sec / 3600);
  const m = Math.floor((sec % 3600) / 60);
  const s = sec % 60;
  return h > 0 ? `${h}h ${m}m` : `${m}m ${s}s`;
}

function LocalNySessionCard({
  initialClock,
  telemetry,
}: {
  initialClock: { nyTime: string; killzone: string; isActiveWindow: boolean };
  telemetry: HostTelemetrySnapshot | null;
}) {
  const [clock, setClock] = useState(initialClock);

  useEffect(() => {
    const id = window.setInterval(() => {
      if (typeof document !== 'undefined' && document.visibilityState !== 'visible') return;
      setClock(getNyKillzoneStatus());
    }, 1000);
    return () => window.clearInterval(id);
  }, []);

  return (
    <div className="ac-surface rounded-2xl p-4">
      <div className="text-[11px] font-mono uppercase tracking-wider text-[#646D67] dark:text-[#8E9892]">
        NY Session &amp; Host
      </div>
      <div className={`font-display text-xl font-semibold tabular-nums mt-1 ${clock.isActiveWindow ? 'text-[#2A8556] dark:text-[#5DBE8A]' : 'text-amber-500'}`}>
        {clock.nyTime} NY
      </div>
      <div className="text-xs font-mono text-[#646D67] dark:text-[#8E9892] mt-0.5 truncate">
        {clock.killzone} · {telemetry ? `${telemetry.cpuLoadPct.toFixed(0)}% CPU · ${formatUptime(telemetry.uptimeSec)}` : 'Host ready'}
      </div>
    </div>
  );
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
  trades,
  activeWorkspace,
  capitalMetrics,
  brokerEnvStatus,
  latestBacktest,
  telemetry,
  commandHistory,
  accentId,
  accent,
  onSelectAccent,
  onNavigate,
  onSwitchMode,
  onSendCommand,
  onToggleReadinessStep,
  onAutoVerifyAllReadiness,
  onUpdateBrokerGuard,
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
  visionStreamingEnabled = true,
  onToggleVisionStreaming,
  micLevel,
  speakerLevel,
  liveInputTranscript,
  liveOutputTranscript,
  voiceError,
  onStartVoice,
  onStopVoice,
  visionInspector,
  onVerifyVisionCapture,
}: HomeLandingViewProps) {
  const [holoMode, setHoloMode] = useState<HoloVisualMode>('merged');
  const [quickInput, setQuickInput] = useState('');
  const [sending, setSending] = useState(false);
  const [pulsePeriod, setPulsePeriod] = useState<EquityPeriodFilter>('ALL');
  const [visionPreviewOpen, setVisionPreviewOpen] = useState(false);

  const isLive = voiceStatus === 'live';
  const isConnecting = voiceStatus === 'connecting';
  const latestResponses = commandHistory.slice(-3);

  const startingCapital = activeWorkspace?.startingCapitalUsd ?? 100_000;
  const openPositionsCount = (activeWorkspace?.paperPositions ?? []).filter(
    (p) => p.status === 'OPEN',
  ).length;
  const equityPoints =
    latestBacktest && latestBacktest.equityCurve.length > 1
      ? sliceEquityByPeriod(latestBacktest.equityCurve, pulsePeriod)
      : buildJournalRCurve(trades, pulsePeriod, startingCapital);

  const equityTitle =
    latestBacktest && latestBacktest.equityCurve.length > 1
      ? `Walk-Forward Pulse · ${latestBacktest.config.symbol}`
      : `${activeWorkspace?.name ?? 'Workspace'} Journal Equity`;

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
      <SectionGuidePanel sectionId="home" />

      {/* AlphaChaser Editorial Hero Stage + Merged Holo Avatar / Reactor */}
      <section className="relative rounded-2xl overflow-hidden border border-black/[0.10] dark:border-white/[0.12] ac-surface">
        <div className="absolute inset-0 pointer-events-none select-none overflow-hidden">
          <img
            src={alpineBackdrop}
            alt="Obsidian alpine mist background"
            referrerPolicy="no-referrer"
            className="w-full h-full object-cover object-center opacity-15 dark:opacity-28"
          />
          <div className="absolute inset-0 bg-gradient-to-b from-[#F7F8F7]/85 via-[#F7F8F7]/92 to-[#F7F8F7] dark:from-[#0E1310]/80 dark:via-[#141917]/90 dark:to-[#141917]" />
        </div>

        <div className="relative z-10 p-5 md:p-6 space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-3 pb-4 border-b border-black/[0.08] dark:border-white/[0.08]">
            <div>
              <div className="text-[11px] font-mono tracking-wider uppercase text-[#2A8556] dark:text-[#5DBE8A]">
                JARVIS Mark-LVII · Autonomous Quant &amp; Forensics Command
              </div>
              <h1 className="font-display text-xl md:text-2xl font-semibold text-[#161B18] dark:text-[#E8ECE9] mt-0.5 tracking-tight">
                Institutional Price Delivery, Live Execution &amp; Reverse Engineering
              </h1>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <div className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-full ac-surface-muted">
                <Palette className="w-3.5 h-3.5 text-[#646D67] dark:text-[#8E9892]" aria-hidden="true" />
                <label htmlFor="home-accent-select" className="sr-only">
                  HUD Accent Theme
                </label>
                <select
                  id="home-accent-select"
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

              <div
                role="group"
                aria-label="Home Hologram Display Mode"
                className="ac-segmented inline-flex items-center gap-0.5"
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
                    className={`ac-segmented-item px-2.5 py-1 text-xs font-mono cursor-pointer whitespace-nowrap ${
                      holoMode === item.id
                        ? 'ac-segmented-item-active font-medium'
                        : 'text-[#646D67] dark:text-[#8E9892] hover:text-[#161B18] dark:hover:text-[#E8ECE9]'
                    }`}
                  >
                    {item.label}
                  </button>
                ))}
              </div>
            </div>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-center">
            {/* Left: Merged Holo Face + Arc Reactor Stage */}
            <div className="lg:col-span-5 flex flex-col items-center gap-3">
              <div
                className="relative p-2 rounded-2xl bg-[#0B100E] border border-white/[0.12] shadow-lg"
                style={{ boxShadow: `0 0 38px -18px ${accent.glowRgba}` }}
              >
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
                <div className="p-2.5 rounded-xl ac-surface-muted">
                  <div className="flex justify-between text-[#646D67] dark:text-[#8E9892]">
                    <span>MIC IN</span>
                    <span className="tabular-nums text-[#2A8556] dark:text-[#5DBE8A]">
                      {(micLevel * 100).toFixed(0)}%
                    </span>
                  </div>
                  <div className="mt-1.5 h-1 rounded-full bg-black/10 dark:bg-white/10 overflow-hidden">
                    <div
                      className="h-full bg-[#5DBE8A] transition-all duration-75"
                      style={{ width: `${Math.min(100, Math.round(micLevel * 100))}%` }}
                    />
                  </div>
                </div>
                <div className="p-2.5 rounded-xl ac-surface-muted">
                  <div className="flex justify-between text-[#646D67] dark:text-[#8E9892]">
                    <span>HOLO VOICE</span>
                    <span className="tabular-nums text-[#161B18] dark:text-[#E8ECE9]">
                      {(speakerLevel * 100).toFixed(0)}%
                    </span>
                  </div>
                  <div className="mt-1.5 h-1 rounded-full bg-black/10 dark:bg-white/10 overflow-hidden">
                    <div
                      className="h-full bg-cyan-400 transition-all duration-75"
                      style={{ width: `${Math.min(100, Math.round(speakerLevel * 100))}%` }}
                    />
                  </div>
                </div>
              </div>
            </div>

            {/* Right: Voice Controls + Direct Command Relay */}
            <div className="lg:col-span-7 space-y-4">
              <div className="p-4 rounded-xl ac-surface-muted space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="text-xs font-mono text-[#646D67] dark:text-[#8E9892]">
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
                      className="inline-flex items-center gap-1.5 px-4 py-1.5 rounded-full text-xs font-medium bg-rose-500/15 text-rose-500 dark:text-rose-200 border border-rose-500/40 hover:bg-rose-500/25 cursor-pointer whitespace-nowrap"
                    >
                      <PhoneOff className="w-3.5 h-3.5" aria-hidden="true" />
                      End Voice Link
                    </button>
                  ) : (
                    <button
                      type="button"
                      onClick={onStartVoice}
                      className="ac-primary-btn inline-flex items-center gap-1.5 px-4 py-1.5 rounded-full text-xs font-medium cursor-pointer whitespace-nowrap"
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
                    className="ac-surface rounded-lg px-2.5 py-1.5 text-xs font-mono text-[#161B18] dark:text-[#E8ECE9] disabled:opacity-50"
                  >
                    {VOICE_PROFILES.map((v) => (
                      <option key={v.id} value={v.id}>
                        {v.label}
                      </option>
                    ))}
                  </select>

                  <label className="inline-flex items-center gap-1.5 text-xs text-[#161B18] dark:text-[#E8ECE9] px-2.5 py-1.5 rounded-lg ac-surface cursor-pointer whitespace-nowrap">
                    <input type="checkbox" checked={echoGuard} onChange={onToggleEchoGuard} />
                    <ShieldCheck className="w-3.5 h-3.5 text-[#5DBE8A]" aria-hidden="true" />
                    Echo Guard
                  </label>

                  <label className="inline-flex items-center gap-1.5 text-xs text-[#161B18] dark:text-[#E8ECE9] px-2.5 py-1.5 rounded-lg ac-surface cursor-pointer whitespace-nowrap">
                    <input type="checkbox" checked={wakeWordEnabled} onChange={onToggleWakeWord} />
                    <Ear className={`w-3.5 h-3.5 ${wakeStatus === 'listening' ? 'text-[#5DBE8A]' : 'text-[#646D67]'}`} aria-hidden="true" />
                    Hey JARVIS
                  </label>

                  <label className="inline-flex items-center gap-1.5 text-xs text-[#161B18] dark:text-[#E8ECE9] px-2.5 py-1.5 rounded-lg ac-surface cursor-pointer whitespace-nowrap">
                    <input type="checkbox" checked={autoSpeakReplies} onChange={onToggleAutoSpeak} />
                    <Volume2 className="w-3.5 h-3.5 text-[#5DBE8A]" aria-hidden="true" />
                    Auto-Speak
                  </label>

                  {onToggleVisionStreaming && (
                    <label className="inline-flex items-center gap-1.5 text-xs text-[#161B18] dark:text-[#E8ECE9] px-2.5 py-1.5 rounded-lg ac-surface cursor-pointer whitespace-nowrap">
                      <input
                        type="checkbox"
                        checked={visionStreamingEnabled}
                        onChange={onToggleVisionStreaming}
                      />
                      <Eye
                        className={`w-3.5 h-3.5 ${visionStreamingEnabled ? 'text-[#5DBE8A]' : 'text-[#646D67]'}`}
                        aria-hidden="true"
                      />
                      HUD Vision
                    </label>
                  )}

                  {isLive && (
                    <button
                      type="button"
                      onClick={onToggleMute}
                      className="ac-glass-btn inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-medium cursor-pointer whitespace-nowrap"
                    >
                      {muted ? <MicOff className="w-3.5 h-3.5 text-amber-500" aria-hidden="true" /> : <Mic className="w-3.5 h-3.5" aria-hidden="true" />}
                      {muted ? 'Unmute' : 'Mute'}
                    </button>
                  )}

                  {onVerifyVisionCapture && (
                    <button
                      type="button"
                      data-testid="home-vision-inspector-btn"
                      onClick={() => setVisionPreviewOpen((v) => !v)}
                      className="ac-glass-btn inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-medium cursor-pointer whitespace-nowrap"
                    >
                      <Eye className="w-3.5 h-3.5 text-[#5DBE8A]" aria-hidden="true" />
                      Vision Preview
                    </button>
                  )}
                </div>

                {visionPreviewOpen && onVerifyVisionCapture && (
                  <div
                    data-vision-ignore="true"
                    className="p-3 rounded-lg ac-surface border border-black/[0.08] dark:border-white/[0.08] space-y-2"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2 text-xs font-mono">
                      <span className="text-[#646D67] dark:text-[#8E9892]">
                        {visionInspector?.mode ?? 'standby'} · {visionInspector?.controlsCount ?? 0} controls
                      </span>
                      <button
                        type="button"
                        data-testid="home-capture-vision-btn"
                        disabled={visionInspector?.capturing}
                        onClick={onVerifyVisionCapture}
                        className="ac-primary-btn px-2.5 py-1 rounded-lg text-xs font-medium disabled:opacity-50 cursor-pointer whitespace-nowrap"
                      >
                        {visionInspector?.capturing ? 'Capturing...' : 'Capture Live DOM Frame'}
                      </button>
                    </div>
                    {visionInspector?.previewUrl && (
                      <img
                        src={visionInspector.previewUrl}
                        alt="Live JARVIS full-app vision frame preview"
                        referrerPolicy="no-referrer"
                        className="w-full max-h-48 object-contain rounded border border-white/10 bg-[#070b12]"
                      />
                    )}
                  </div>
                )}

                {(liveInputTranscript || liveOutputTranscript) && (
                  <div className="p-2.5 rounded-lg ac-surface text-xs font-mono space-y-1">
                    {liveInputTranscript && (
                      <div className="text-[#161B18] dark:text-sky-300">
                        <span className="text-[#646D67] dark:text-[#8E9892] mr-2">YOU:</span>
                        {liveInputTranscript}
                      </div>
                    )}
                    {liveOutputTranscript && (
                      <div className="text-[#2A8556] dark:text-[#5DBE8A]">
                        <span className="text-[#646D67] dark:text-[#8E9892] mr-2">JARVIS:</span>
                        {liveOutputTranscript}
                      </div>
                    )}
                  </div>
                )}

                {voiceError && (
                  <div
                    role="alert"
                    className="p-2.5 rounded-lg bg-rose-500/10 border border-rose-500/35 text-xs font-mono text-rose-500 dark:text-rose-200 flex flex-wrap items-center justify-between gap-2"
                  >
                    <span>{voiceError}</span>
                    {typeof window !== 'undefined' && (
                      <a
                        href={window.location.href}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full ac-glass-btn whitespace-nowrap"
                      >
                        <ExternalLink className="w-3 h-3" aria-hidden="true" />
                        Open in New Tab
                      </a>
                    )}
                  </div>
                )}
              </div>

              {/* Direct Command Relay */}
              <div className="p-4 rounded-xl ac-surface-muted space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-xs font-semibold text-[#161B18] dark:text-[#E8ECE9]">
                    Direct Command Relay
                  </span>
                  <div className="flex flex-wrap items-center gap-1.5">
                    {(['status', 'list artifacts', 'memory brief'] as const).map((preset) => (
                      <button
                        key={preset}
                        type="button"
                        onClick={() => void runPreset(preset)}
                        className="ac-glass-btn px-2.5 py-1 text-[11px] font-mono rounded-full cursor-pointer capitalize"
                      >
                        {preset.replace('list ', '').replace(' brief', '')}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="space-y-1.5 max-h-24 overflow-y-auto font-mono text-xs">
                  {latestResponses.length === 0 ? (
                    <div className="text-[#646D67] dark:text-[#8E9892]">
                      Ready for Mark-LVII command, Killzone scan, or REA acquisition...
                    </div>
                  ) : (
                    latestResponses.map((entry) => (
                      <div key={entry.id} className="truncate">
                        <span
                          className={`font-semibold mr-2 ${
                            entry.role === 'USER'
                              ? 'text-sky-600 dark:text-sky-300'
                              : entry.role === 'JARVIS'
                                ? 'text-[#2A8556] dark:text-[#5DBE8A]'
                                : 'text-amber-600 dark:text-amber-300'
                          }`}
                        >
                          {entry.role}:
                        </span>
                        <span className="text-[#161B18] dark:text-[#E8ECE9]">{entry.text}</span>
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
                    className="flex-1 ac-surface rounded-full px-3.5 py-2 text-xs font-mono text-[#161B18] dark:text-[#E8ECE9] placeholder:text-[#646D67] dark:placeholder:text-[#8E9892] focus:outline-none"
                  />
                  <button
                    type="submit"
                    disabled={sending || !quickInput.trim()}
                    className="ac-primary-btn inline-flex items-center gap-1.5 px-4 py-2 rounded-full text-xs font-medium disabled:opacity-45 cursor-pointer whitespace-nowrap"
                  >
                    <Send className="w-3.5 h-3.5" aria-hidden="true" />
                    {sending ? 'Running...' : 'Execute'}
                  </button>
                </form>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* Workspace KPI Summary Strip */}
      <section className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="ac-surface rounded-2xl p-4">
          <div className="text-[11px] font-mono uppercase tracking-wider text-[#646D67] dark:text-[#8E9892]">
            Workspace Equity
          </div>
          <div className="font-display text-xl font-semibold tabular-nums text-[#161B18] dark:text-[#E8ECE9] mt-1">
            ${(capitalMetrics?.currentEquityUsd ?? 100_000).toLocaleString(undefined, { maximumFractionDigits: 2 })}
          </div>
          <div className="text-xs font-mono text-[#646D67] dark:text-[#8E9892] mt-0.5">
            {activeWorkspace?.name ?? '$100k Prop Eval'}
          </div>
        </div>

        <div className="ac-surface rounded-2xl p-4">
          <div className="text-[11px] font-mono uppercase tracking-wider text-[#646D67] dark:text-[#8E9892]">
            Journal Expectancy
          </div>
          <div
            className={`font-display text-xl font-semibold tabular-nums mt-1 ${
              journalStats.expectancyR >= 0 ? 'text-[#2A8556] dark:text-[#5DBE8A]' : 'text-rose-500'
            }`}
          >
            {journalStats.expectancyR >= 0 ? '+' : ''}
            {journalStats.expectancyR.toFixed(2)}R
          </div>
          <div className="text-xs font-mono text-[#646D67] dark:text-[#8E9892] mt-0.5">
            {journalStats.winRatePct}% WR · {journalStats.totalTrades} trades
          </div>
        </div>

        <div className="ac-surface rounded-2xl p-4">
          <div className="text-[11px] font-mono uppercase tracking-wider text-[#646D67] dark:text-[#8E9892]">
            Active Risk / Cap
          </div>
          <div className="font-display text-xl font-semibold tabular-nums text-[#161B18] dark:text-[#E8ECE9] mt-1">
            {(capitalMetrics?.openRiskPct ?? 0).toFixed(2)}% / {maxRiskPct.toFixed(2)}%
          </div>
          <div className="text-xs font-mono text-[#646D67] dark:text-[#8E9892] mt-0.5">
            {openPositionsCount} open · Daily lock {activeWorkspace?.dailyLossLockR ?? -2}R
          </div>
        </div>

        <LocalNySessionCard initialClock={nyClock} telemetry={telemetry} />
      </section>

      {/* Equity Pulse + Risk Allocation Donut */}
      <section className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-stretch">
        <div className="lg:col-span-8">
          <EquityCurveChart
            title={equityTitle}
            subtitle={
              latestBacktest
                ? `${latestBacktest.barsAnalyzed} real historical bars (${latestBacktest.dataSource?.toUpperCase() ?? 'FEED'})`
                : 'Synced directly from workspace execution & journal ledger'
            }
            points={equityPoints}
            period={pulsePeriod}
            onChangePeriod={setPulsePeriod}
            periodOptions={['SESSION', '7D', '30D', '90D', 'ALL']}
          />
        </div>
        <div className="lg:col-span-4 flex">
          <div className="w-full flex flex-col">
            <RiskAllocationDonut
              startingCapitalUsd={capitalMetrics?.startingCapitalUsd ?? 100_000}
              currentEquityUsd={capitalMetrics?.currentEquityUsd ?? 100_000}
              openRiskUsd={capitalMetrics?.openRiskUsd ?? 0}
              openRiskPct={capitalMetrics?.openRiskPct ?? 0}
              availableCapitalUsd={capitalMetrics?.availableCapitalUsd ?? 100_000}
              openPositionsCount={openPositionsCount}
              todayRealizedR={capitalMetrics?.todayRealizedR ?? 0}
              dailyLossLockR={activeWorkspace?.dailyLossLockR ?? -2.0}
            />
          </div>
        </div>
      </section>

      {/* How JARVIS Thinks: 01 / SCAN, 02 / SCORE, 03 / ROTATE, 04 / TRAIN */}
      <section className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <div className="text-[11px] font-mono uppercase tracking-wider text-[#646D67] dark:text-[#8E9892]">
              Autonomous Pipeline Architecture
            </div>
            <h2 className="font-display text-lg font-semibold text-[#161B18] dark:text-[#E8ECE9]">
              How JARVIS Operates
            </h2>
          </div>
          <div className="flex flex-wrap items-center gap-1.5">
            {MODES.map((m) => (
              <button
                key={m}
                type="button"
                onClick={() => void onSwitchMode(m)}
                className={`px-2.5 py-1 text-[11px] font-mono rounded-full cursor-pointer transition-colors ${
                  activeMode === m
                    ? 'bg-[#5DBE8A]/18 text-[#2A8556] dark:text-[#5DBE8A] border border-[#5DBE8A]/45 font-semibold'
                    : 'ac-glass-btn text-[#646D67] dark:text-[#8E9892]'
                }`}
              >
                {m}
              </button>
            ))}
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4">
          <button
            type="button"
            onClick={() => onNavigate('scanner')}
            className="ac-surface rounded-2xl p-4 text-left flex flex-col justify-between gap-4 hover:border-[#5DBE8A]/45 transition-colors cursor-pointer group"
          >
            <div className="space-y-2">
              <div className="flex items-center justify-between text-xs font-mono text-[#2A8556] dark:text-[#5DBE8A]">
                <span>01 / SCAN</span>
                <Radar className="w-4 h-4" aria-hidden="true" />
              </div>
              <h3 className="text-sm font-semibold text-[#161B18] dark:text-[#E8ECE9]">
                Killzone Watchlist Pulse
              </h3>
              <p className="text-xs text-[#646D67] dark:text-[#8E9892] leading-relaxed">
                Continuously scores US100, US500, EURUSD, GBPUSD, XAUUSD, BTC, DXY &amp; V75 on sweeps, FVGs, and SMT.
              </p>
            </div>
            <span className="inline-flex items-center gap-1 text-xs font-medium text-[#161B18] dark:text-[#E8ECE9] group-hover:text-[#2A8556] dark:group-hover:text-[#5DBE8A]">
              Open Scanner &amp; Paper Desk <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
            </span>
          </button>

          <button
            type="button"
            onClick={() => onNavigate('ict')}
            className="ac-surface rounded-2xl p-4 text-left flex flex-col justify-between gap-4 hover:border-[#5DBE8A]/45 transition-colors cursor-pointer group"
          >
            <div className="space-y-2">
              <div className="flex items-center justify-between text-xs font-mono text-[#2A8556] dark:text-[#5DBE8A]">
                <span>02 / SCORE</span>
                <Activity className="w-4 h-4" aria-hidden="true" />
              </div>
              <h3 className="text-sm font-semibold text-[#161B18] dark:text-[#E8ECE9]">
                ICT + DexterLab Desk
              </h3>
              <p className="text-xs text-[#646D67] dark:text-[#8E9892] leading-relaxed">
                Live TradingView charts, M→1M top-down Co-Pilot, 10-Section + 9.5 IPDA report, and -1.0 to -4.0 SD levels.
              </p>
            </div>
            <span className="inline-flex items-center gap-1 text-xs font-medium text-[#161B18] dark:text-[#E8ECE9] group-hover:text-[#2A8556] dark:group-hover:text-[#5DBE8A]">
              Open ICT Terminal <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
            </span>
          </button>

          <button
            type="button"
            onClick={() => onNavigate('backtest')}
            className="ac-surface rounded-2xl p-4 text-left flex flex-col justify-between gap-4 hover:border-[#5DBE8A]/45 transition-colors cursor-pointer group"
          >
            <div className="space-y-2">
              <div className="flex items-center justify-between text-xs font-mono text-[#2A8556] dark:text-[#5DBE8A]">
                <span>03 / TRAIN</span>
                <FlaskConical className="w-4 h-4" aria-hidden="true" />
              </div>
              <h3 className="text-sm font-semibold text-[#161B18] dark:text-[#E8ECE9]">
                Backtesting &amp; AI Lab
              </h3>
              <p className="text-xs text-[#646D67] dark:text-[#8E9892] leading-relaxed">
                Causal walk-forward replay over real historical OHLCV data plus 65/35 OOS self-training epochs.
              </p>
            </div>
            <span className="inline-flex items-center gap-1 text-xs font-medium text-[#161B18] dark:text-[#E8ECE9] group-hover:text-[#2A8556] dark:group-hover:text-[#5DBE8A]">
              Open Backtest Lab <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
            </span>
          </button>

          <button
            type="button"
            onClick={() => onNavigate('rea')}
            className="ac-surface rounded-2xl p-4 text-left flex flex-col justify-between gap-4 hover:border-[#5DBE8A]/45 transition-colors cursor-pointer group"
          >
            <div className="space-y-2">
              <div className="flex items-center justify-between text-xs font-mono text-[#2A8556] dark:text-[#5DBE8A]">
                <span>04 / INSPECT</span>
                {sandboxVerified ? (
                  <ShieldCheck className="w-4 h-4" aria-hidden="true" />
                ) : (
                  <ShieldAlert className="w-4 h-4 text-amber-500" aria-hidden="true" />
                )}
              </div>
              <h3 className="text-sm font-semibold text-[#161B18] dark:text-[#E8ECE9]">
                RE-Lab Forensic Engine
              </h3>
              <p className="text-xs text-[#646D67] dark:text-[#8E9892] leading-relaxed">
                {artifacts.length} artifacts · {logsCount} evidence logs · 263 morluto/rea MCP tools &amp; app synthesis.
              </p>
            </div>
            <span className="inline-flex items-center gap-1 text-xs font-medium text-[#161B18] dark:text-[#E8ECE9] group-hover:text-[#2A8556] dark:group-hover:text-[#5DBE8A]">
              Open RE-Lab ({rebuiltApps.length} apps) <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
            </span>
          </button>
        </div>

        {/* Secondary Module Shortcuts Row */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          <button
            type="button"
            onClick={() => onNavigate('weltrade')}
            className="ac-surface-muted rounded-xl px-4 py-3 flex items-center justify-between text-left hover:border-[#5DBE8A]/45 cursor-pointer"
          >
            <div className="flex items-center gap-2.5">
              <Zap className="w-4 h-4 text-[#2A8556] dark:text-[#5DBE8A]" aria-hidden="true" />
              <div>
                <div className="text-xs font-semibold text-[#161B18] dark:text-[#E8ECE9]">
                  Weltrade SyntX Fleet
                </div>
                <div className="text-[11px] font-mono text-[#646D67] dark:text-[#8E9892]">
                  All 41 SyntX 24/7 Guides
                </div>
              </div>
            </div>
            <ArrowRight className="w-3.5 h-3.5 text-[#646D67]" aria-hidden="true" />
          </button>

          <button
            type="button"
            onClick={() => onNavigate('journal')}
            className="ac-surface-muted rounded-xl px-4 py-3 flex items-center justify-between text-left hover:border-black/20 dark:hover:border-white/20 cursor-pointer"
          >
            <div className="flex items-center gap-2.5">
              <BookOpen className="w-4 h-4 text-[#2A8556] dark:text-[#5DBE8A]" aria-hidden="true" />
              <div>
                <div className="text-xs font-semibold text-[#161B18] dark:text-[#E8ECE9]">
                  Continuous Learning Journal
                </div>
                <div className="text-[11px] font-mono text-[#646D67] dark:text-[#8E9892]">
                  {journalStats.processAdherencePct}% adherence · R-curve
                </div>
              </div>
            </div>
            <ArrowRight className="w-3.5 h-3.5 text-[#646D67]" aria-hidden="true" />
          </button>

          <button
            type="button"
            onClick={() => onNavigate('core')}
            className="ac-surface-muted rounded-xl px-4 py-3 flex items-center justify-between text-left hover:border-black/20 dark:hover:border-white/20 cursor-pointer"
          >
            <div className="flex items-center gap-2.5">
              <Terminal className="w-4 h-4 text-[#2A8556] dark:text-[#5DBE8A]" aria-hidden="true" />
              <div>
                <div className="text-xs font-semibold text-[#161B18] dark:text-[#E8ECE9]">
                  Core Command Console
                </div>
                <div className="text-[11px] font-mono text-[#646D67] dark:text-[#8E9892]">
                  Reasoning stream &amp; orchestrator
                </div>
              </div>
            </div>
            <ArrowRight className="w-3.5 h-3.5 text-[#646D67]" aria-hidden="true" />
          </button>

          <button
            type="button"
            onClick={() => onNavigate('automation')}
            className="ac-surface-muted rounded-xl px-4 py-3 flex items-center justify-between text-left hover:border-black/20 dark:hover:border-white/20 cursor-pointer"
          >
            <div className="flex items-center gap-2.5">
              <BrainCircuit className="w-4 h-4 text-[#2A8556] dark:text-[#5DBE8A]" aria-hidden="true" />
              <div>
                <div className="text-xs font-semibold text-[#161B18] dark:text-[#E8ECE9]">
                  Memory, Workers &amp; Alerts
                </div>
                <div className="text-[11px] font-mono text-[#646D67] dark:text-[#8E9892]">
                  {telemetry?.activeTasksCount ?? 0} workers · {telemetry?.activeRoutinesCount ?? 0} routines
                </div>
              </div>
            </div>
            <ArrowRight className="w-3.5 h-3.5 text-[#646D67]" aria-hidden="true" />
          </button>
        </div>
      </section>

      {/* Guided 4-Step Pre-Killzone Accordion & Non-Custodial Guard */}
      {activeWorkspace && (
        <NonCustodialReadinessSection
          workspaceName={activeWorkspace.name}
          readinessChecklist={activeWorkspace.readinessChecklist}
          brokerGuard={activeWorkspace.brokerGuard}
          brokerEnvStatus={brokerEnvStatus}
          onToggleReadinessStep={onToggleReadinessStep}
          onAutoVerifyAllReadiness={onAutoVerifyAllReadiness}
          onUpdateBrokerGuard={onUpdateBrokerGuard}
        />
      )}
    </div>
  );
}
