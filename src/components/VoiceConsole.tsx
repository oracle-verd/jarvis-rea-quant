import { useState } from 'react';
import { Ear, ExternalLink, Mic, MicOff, PhoneOff, ShieldCheck, Volume2 } from 'lucide-react';
import { JarvisVoiceName, VOICE_PROFILES, VoiceStatus, WakeWordStatus } from '../hooks/useJarvisVoice';
import { Mark57AccentTheme } from '../lib/mark57Protocol';
import { HoloVisualMode, Mark57HoloCanvas } from './Mark57HoloCanvas';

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
  onStartVoice,
  onStopVoice,
  accent,
}: VoiceConsoleProps) {
  const [holoMode, setHoloMode] = useState<HoloVisualMode>('merged');
  const isLive = voiceStatus === 'live';
  const isConnecting = voiceStatus === 'connecting';

  return (
    <section
      data-testid="voice-console"
      className="p-4 rounded-lg bg-[#0d1421] border border-slate-800/90 space-y-4"
    >
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div className="flex items-center gap-4">
          <Mark57HoloCanvas
            mode={holoMode}
            accent={accent}
            voiceStatus={voiceStatus}
            micLevel={micLevel}
            speakerLevel={speakerLevel}
            liveOutputTranscript={liveOutputTranscript}
          />

          <div className="space-y-2">
            <div>
              <h3 className="text-sm font-semibold text-slate-100">
                JARVIS Mark-LVII Live Voice &amp; Holo Core
              </h3>
              <p className="text-xs text-slate-400 mt-0.5 font-mono">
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

            <div className="flex flex-wrap items-center gap-1.5">
              <div
                role="group"
                aria-label="Hologram visual mode"
                className="inline-flex rounded-md border border-slate-800 bg-[#070b12] p-0.5"
              >
                <button
                  type="button"
                  onClick={() => setHoloMode('merged')}
                  className={`px-2.5 py-1 text-[11px] font-mono rounded cursor-pointer whitespace-nowrap transition-colors ${
                    holoMode === 'merged'
                      ? 'bg-slate-800 text-cyan-200'
                      : 'text-slate-400 hover:text-slate-200'
                  }`}
                >
                  Merged Core
                </button>
                <button
                  type="button"
                  onClick={() => setHoloMode('reactor')}
                  className={`px-2.5 py-1 text-[11px] font-mono rounded cursor-pointer whitespace-nowrap transition-colors ${
                    holoMode === 'reactor'
                      ? 'bg-slate-800 text-cyan-200'
                      : 'text-slate-400 hover:text-slate-200'
                  }`}
                >
                  Reactor Core
                </button>
                <button
                  type="button"
                  onClick={() => setHoloMode('avatar')}
                  className={`px-2.5 py-1 text-[11px] font-mono rounded cursor-pointer whitespace-nowrap transition-colors ${
                    holoMode === 'avatar'
                      ? 'bg-slate-800 text-cyan-200'
                      : 'text-slate-400 hover:text-slate-200'
                  }`}
                >
                  Holo Avatar
                </button>
              </div>

              <span className="text-[11px] font-mono text-slate-500 tabular-nums pl-1">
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
              className="bg-[#070b12] border border-slate-700 rounded-md px-2.5 py-2 text-xs font-mono text-slate-100 disabled:opacity-50"
            >
              {VOICE_PROFILES.map((v) => (
                <option key={v.id} value={v.id}>
                  {v.label}
                </option>
              ))}
            </select>
          </div>

          <label className="inline-flex items-center gap-1.5 text-xs text-slate-300 px-2.5 py-2 rounded-md border border-slate-800 bg-[#070b12] cursor-pointer whitespace-nowrap">
            <input
              type="checkbox"
              checked={echoGuard}
              onChange={onToggleEchoGuard}
            />
            <ShieldCheck className="w-3.5 h-3.5 text-emerald-400" aria-hidden="true" />
            Echo Guard
          </label>

          <label className="inline-flex items-center gap-1.5 text-xs text-slate-300 px-2.5 py-2 rounded-md border border-slate-800 bg-[#070b12] cursor-pointer whitespace-nowrap">
            <input
              type="checkbox"
              checked={wakeWordEnabled}
              onChange={onToggleWakeWord}
            />
            <Ear className={`w-3.5 h-3.5 ${wakeStatus === 'listening' ? 'text-cyan-300' : 'text-slate-400'}`} aria-hidden="true" />
            Hey JARVIS
          </label>

          <label className="inline-flex items-center gap-1.5 text-xs text-slate-300 px-2.5 py-2 rounded-md border border-slate-800 bg-[#070b12] cursor-pointer whitespace-nowrap">
            <input
              type="checkbox"
              checked={autoSpeakReplies}
              onChange={onToggleAutoSpeak}
            />
            <Volume2 className="w-3.5 h-3.5 text-cyan-300" aria-hidden="true" />
            Auto-Speak
          </label>

          {isLive && (
            <button
              type="button"
              onClick={onToggleMute}
              className={`inline-flex items-center gap-1.5 px-3 py-2 rounded-md text-xs font-medium border cursor-pointer whitespace-nowrap ${
                muted
                  ? 'bg-amber-500/15 border-amber-500/45 text-amber-200'
                  : 'bg-slate-800 border-slate-700 text-slate-200 hover:bg-slate-700'
              }`}
            >
              {muted ? <MicOff className="w-3.5 h-3.5" aria-hidden="true" /> : <Mic className="w-3.5 h-3.5" aria-hidden="true" />}
              {muted ? 'Unmute Mic' : 'Mute Mic'}
            </button>
          )}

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
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-md text-xs font-medium bg-cyan-500/15 text-cyan-200 border border-cyan-500/45 hover:bg-cyan-500/25 cursor-pointer whitespace-nowrap"
            >
              <Mic className="w-3.5 h-3.5" aria-hidden="true" />
              Start Voice Link
            </button>
          )}
        </div>
      </div>

      {(liveInputTranscript || liveOutputTranscript) && (
        <div className="p-3 rounded bg-[#070b12] border border-slate-800/80 space-y-1.5 text-xs font-mono">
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
          className="p-3 rounded bg-rose-500/10 border border-rose-500/35 text-xs font-mono text-rose-200 flex flex-wrap items-center justify-between gap-3"
        >
          <span>{voiceError}</span>
          {typeof window !== 'undefined' && (
            <a
              href={window.location.href}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded bg-cyan-500/15 border border-cyan-500/45 text-cyan-200 hover:bg-cyan-500/25 whitespace-nowrap shrink-0"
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
