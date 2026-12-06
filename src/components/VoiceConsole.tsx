import { useState } from 'react';
import {
  Camera,
  ChevronDown,
  ChevronUp,
  Ear,
  ExternalLink,
  Eye,
  Mic,
  MicOff,
  PhoneOff,
  ShieldCheck,
  Volume2,
} from 'lucide-react';
import { JarvisVoiceName, VOICE_PROFILES, VoiceStatus, WakeWordStatus } from '../hooks/useJarvisVoice';
import { Mark57AccentTheme } from '../lib/mark57Protocol';
import { HoloVisualMode, Mark57HoloCanvas } from './Mark57HoloCanvas';

export interface VisionInspectorSnapshot {
  previewUrl: string | null;
  mode: string;
  capturedAt: string | null;
  controlsCount: number;
  realChartReady: boolean;
  capturing: boolean;
}

interface VoiceConsoleProps {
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
  micLevel: number;
  speakerLevel: number;
  liveInputTranscript: string;
  liveOutputTranscript: string;
  voiceError: string | null;
  autoSpeakReplies: boolean;
  onToggleAutoSpeak: () => void;
  visionStreamingEnabled?: boolean;
  onToggleVisionStreaming?: () => void;
  proactiveVideoEnabled?: boolean;
  onToggleProactiveVideo?: () => void;
  visionInspector?: VisionInspectorSnapshot;
  lastUiActionNote?: string | null;
  onVerifyVisionCapture?: () => void;
  onStartVoice: () => void;
  onStopVoice: () => void;
  accent: Mark57AccentTheme;
}

export function VoiceConsole({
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
  micLevel,
  speakerLevel,
  liveInputTranscript,
  liveOutputTranscript,
  voiceError,
  autoSpeakReplies,
  onToggleAutoSpeak,
  visionStreamingEnabled = true,
  onToggleVisionStreaming,
  proactiveVideoEnabled = false,
  onToggleProactiveVideo,
  visionInspector,
  lastUiActionNote,
  onVerifyVisionCapture,
  onStartVoice,
  onStopVoice,
  accent,
}: VoiceConsoleProps) {
  const [holoMode, setHoloMode] = useState<HoloVisualMode>('merged');
  const [inspectorOpen, setInspectorOpen] = useState(false);
  const isLive = voiceStatus === 'live';
  const isConnecting = voiceStatus === 'connecting';

  return (
    <section
      data-testid="voice-console"
      className="ac-surface rounded-2xl p-4 sm:p-5 space-y-4"
    >
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 min-w-0">
        <div className="flex flex-col sm:flex-row sm:items-center gap-4 min-w-0">
          <div className="rounded-xl bg-[#0B100E] p-1 border border-white/[0.10] shrink-0 self-start sm:self-auto">
            <Mark57HoloCanvas
              mode={holoMode}
              accent={accent}
              voiceStatus={voiceStatus}
              micLevel={micLevel}
              speakerLevel={speakerLevel}
              liveOutputTranscript={liveOutputTranscript}
            />
          </div>

          <div className="space-y-2 min-w-0">
            <div>
              <h3 className="text-sm font-semibold text-[#161B18] dark:text-[#E8ECE9]">
                JARVIS Mark-LVII Live Voice &amp; Holo Core
              </h3>
              <p className="text-xs text-[#646D67] dark:text-[#8E9892] mt-0.5 font-mono">
                {isLive
                  ? speakerLevel > 0.05
                    ? 'JARVIS speaking · Viseme lip-sync active'
                    : muted
                      ? 'Connected · Microphone muted'
                      : 'Listening · 16kHz PCM duplex stream'
                  : isConnecting
                    ? 'Establishing live voice bridge...'
                    : wakeStatus === 'listening'
                      ? 'Wake listener armed · Say "Hey JARVIS" or start link'
                      : 'Start Voice Link for two-way spoken control'}
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2 min-w-0">
              <div
                role="group"
                aria-label="Hologram visual mode"
                className="ac-segmented inline-flex flex-wrap items-center gap-0.5 max-w-full"
              >
                {(['merged', 'reactor', 'avatar'] as const).map((modeOpt) => (
                  <button
                    key={modeOpt}
                    type="button"
                    onClick={() => setHoloMode(modeOpt)}
                    className={`ac-segmented-item px-2.5 py-1 text-[11px] font-mono cursor-pointer whitespace-nowrap ${
                      holoMode === modeOpt
                        ? 'ac-segmented-item-active font-medium'
                        : 'text-[#646D67] dark:text-[#8E9892]'
                    }`}
                  >
                    {modeOpt === 'merged'
                      ? 'Merged Core'
                      : modeOpt === 'reactor'
                        ? 'Reactor Core'
                        : 'Holo Avatar'}
                  </button>
                ))}
              </div>

              <span className="text-[11px] font-mono text-[#646D67] dark:text-[#8E9892] tabular-nums pl-1">
                MIC {(micLevel * 100).toFixed(0)}% · SPK {(speakerLevel * 100).toFixed(0)}%
              </span>
            </div>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div>
            <label htmlFor="jarvis-voice-select" className="sr-only">
              JARVIS Voice Profile
            </label>
            <select
              id="jarvis-voice-select"
              value={voiceName}
              disabled={isLive || isConnecting}
              onChange={(e) => onVoiceNameChange(e.target.value as JarvisVoiceName)}
              className="ac-surface-muted rounded-lg px-2.5 py-2 text-xs font-mono text-[#161B18] dark:text-[#E8ECE9] disabled:opacity-50"
            >
              {VOICE_PROFILES.map((v) => (
                <option key={v.id} value={v.id}>
                  {v.label}
                </option>
              ))}
            </select>
          </div>

          <label className="inline-flex items-center gap-1.5 text-xs text-[#161B18] dark:text-[#E8ECE9] px-2.5 py-2 rounded-lg ac-surface-muted cursor-pointer whitespace-nowrap">
            <input type="checkbox" checked={echoGuard} onChange={onToggleEchoGuard} />
            <ShieldCheck className="w-3.5 h-3.5 text-[#5DBE8A]" aria-hidden="true" />
            Echo Guard
          </label>

          <label className="inline-flex items-center gap-1.5 text-xs text-[#161B18] dark:text-[#E8ECE9] px-2.5 py-2 rounded-lg ac-surface-muted cursor-pointer whitespace-nowrap">
            <input type="checkbox" checked={wakeWordEnabled} onChange={onToggleWakeWord} />
            <Ear className={`w-3.5 h-3.5 ${wakeStatus === 'listening' ? 'text-[#5DBE8A]' : 'text-[#646D67]'}`} aria-hidden="true" />
            Hey JARVIS
          </label>

          <label className="inline-flex items-center gap-1.5 text-xs text-[#161B18] dark:text-[#E8ECE9] px-2.5 py-2 rounded-lg ac-surface-muted cursor-pointer whitespace-nowrap">
            <input type="checkbox" checked={autoSpeakReplies} onChange={onToggleAutoSpeak} />
            <Volume2 className="w-3.5 h-3.5 text-[#5DBE8A]" aria-hidden="true" />
            Auto-Speak
          </label>

          {onToggleVisionStreaming && (
            <label className="inline-flex items-center gap-1.5 text-xs text-[#161B18] dark:text-[#E8ECE9] px-2.5 py-2 rounded-lg ac-surface-muted cursor-pointer whitespace-nowrap">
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

          {onToggleProactiveVideo && (
            <label className="inline-flex items-center gap-1.5 text-xs text-[#161B18] dark:text-[#E8ECE9] px-2.5 py-2 rounded-lg ac-surface-muted cursor-pointer whitespace-nowrap">
              <input
                type="checkbox"
                checked={proactiveVideoEnabled}
                disabled={isLive || isConnecting}
                onChange={onToggleProactiveVideo}
              />
              Proactive Vision
            </label>
          )}

          {onVerifyVisionCapture && (
            <button
              type="button"
              data-testid="toggle-vision-inspector-btn"
              onClick={() => setInspectorOpen((v) => !v)}
              className="ac-glass-btn inline-flex items-center gap-1.5 px-3 py-2 rounded-full text-xs font-medium cursor-pointer whitespace-nowrap"
            >
              <Eye className="w-3.5 h-3.5 text-[#2A8556] dark:text-[#5DBE8A]" aria-hidden="true" />
              Vision Inspector
              {inspectorOpen ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
            </button>
          )}

          {isLive && (
            <button
              type="button"
              onClick={onToggleMute}
              className="ac-glass-btn inline-flex items-center gap-1.5 px-3 py-2 rounded-full text-xs font-medium cursor-pointer whitespace-nowrap"
            >
              {muted ? <MicOff className="w-3.5 h-3.5 text-amber-500" aria-hidden="true" /> : <Mic className="w-3.5 h-3.5" aria-hidden="true" />}
              {muted ? 'Unmute Mic' : 'Mute Mic'}
            </button>
          )}

          {isLive || isConnecting ? (
            <button
              type="button"
              onClick={onStopVoice}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-full text-xs font-medium bg-rose-500/15 text-rose-500 dark:text-rose-200 border border-rose-500/40 hover:bg-rose-500/25 cursor-pointer whitespace-nowrap"
            >
              <PhoneOff className="w-3.5 h-3.5" aria-hidden="true" />
              End Voice Link
            </button>
          ) : (
            <button
              type="button"
              onClick={onStartVoice}
              className="ac-primary-btn inline-flex items-center gap-1.5 px-4 py-2 rounded-full text-xs font-medium cursor-pointer whitespace-nowrap"
            >
              <Mic className="w-3.5 h-3.5" aria-hidden="true" />
              Start Voice Link
            </button>
          )}
        </div>
      </div>

      {inspectorOpen && onVerifyVisionCapture && (
        <div
          data-testid="vision-grounding-inspector"
          data-vision-ignore="true"
          className="p-3.5 rounded-xl ac-surface-muted border border-black/[0.08] dark:border-white/[0.08] space-y-3"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="text-xs font-mono text-[#646D67] dark:text-[#8E9892]">
              Mode:{' '}
              <span className="text-[#161B18] dark:text-[#E8ECE9] font-semibold">
                {visionInspector?.mode ?? 'standby'}
              </span>{' '}
              · Controls indexed:{' '}
              <span className="text-[#161B18] dark:text-[#E8ECE9] tabular-nums">
                {visionInspector?.controlsCount ?? 0}
              </span>
              {visionInspector?.capturedAt ? ` · Captured ${visionInspector.capturedAt}` : ''}
            </div>
            <button
              type="button"
              data-testid="verify-vision-capture-btn"
              disabled={visionInspector?.capturing}
              onClick={onVerifyVisionCapture}
              className="ac-primary-btn inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium disabled:opacity-50 cursor-pointer whitespace-nowrap"
            >
              <Camera className="w-3.5 h-3.5" aria-hidden="true" />
              {visionInspector?.capturing ? 'Capturing Live DOM...' : 'Capture Live DOM Frame'}
            </button>
          </div>

          {lastUiActionNote && (
            <div className="text-xs font-mono text-[#2A8556] dark:text-[#5DBE8A]">
              Last UI Action: {lastUiActionNote}
            </div>
          )}

          {visionInspector?.previewUrl ? (
            <div className="rounded-lg overflow-hidden border border-black/10 dark:border-white/10 bg-[#070b12]">
              <img
                src={visionInspector.previewUrl}
                alt="Live HUD screenshot composite streamed to JARVIS"
                referrerPolicy="no-referrer"
                className="w-full max-h-64 object-contain mx-auto"
              />
            </div>
          ) : (
            <div className="text-xs font-mono text-[#646D67] dark:text-[#8E9892] py-4 text-center">
              Click Capture Live DOM Frame to preview the exact image stream JARVIS receives.
            </div>
          )}
        </div>
      )}

      {(liveInputTranscript || liveOutputTranscript) && (
        <div className="p-3 rounded-xl ac-surface-muted space-y-1.5 text-xs font-mono">
          {liveInputTranscript && (
            <div className="text-sky-600 dark:text-sky-300">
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
          className="p-3 rounded-xl bg-rose-500/10 border border-rose-500/35 text-xs font-mono text-rose-500 dark:text-rose-200 flex flex-wrap items-center justify-between gap-3"
        >
          <span>{voiceError}</span>
          {typeof window !== 'undefined' && (
            <a
              href={window.location.href}
              target="_blank"
              rel="noopener noreferrer"
              className="ac-glass-btn inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full whitespace-nowrap shrink-0"
            >
              <ExternalLink className="w-3.5 h-3.5" aria-hidden="true" />
              Open in New Tab
            </a>
          )}
        </div>
      )}
    </section>
  );
}
