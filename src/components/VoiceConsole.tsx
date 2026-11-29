import { ExternalLink, Mic, MicOff, PhoneOff, Volume2 } from 'lucide-react';
import { JarvisVoiceName, VOICE_PROFILES, VoiceStatus } from '../hooks/useJarvisVoice';

interface VoiceConsoleProps {
  voiceStatus: VoiceStatus;
  voiceName: JarvisVoiceName;
  onVoiceNameChange: (voice: JarvisVoiceName) => void;
  muted: boolean;
  onToggleMute: () => void;
  micLevel: number;
  speakerLevel: number;
  liveInputTranscript: string;
  liveOutputTranscript: string;
  voiceError: string | null;
  autoSpeakReplies: boolean;
  onToggleAutoSpeak: () => void;
  onStartVoice: () => void;
  onStopVoice: () => void;
}

const BAR_FACTORS = [0.42, 0.72, 0.95, 0.65, 1.0, 0.78, 0.52, 0.88, 0.6, 0.92, 0.7, 0.45];

export function VoiceConsole({
  voiceStatus,
  voiceName,
  onVoiceNameChange,
  muted,
  onToggleMute,
  micLevel,
  speakerLevel,
  liveInputTranscript,
  liveOutputTranscript,
  voiceError,
  autoSpeakReplies,
  onToggleAutoSpeak,
  onStartVoice,
  onStopVoice,
}: VoiceConsoleProps) {
  const isLive = voiceStatus === 'live';
  const isConnecting = voiceStatus === 'connecting';
  const activeAmplitude = Math.max(micLevel, speakerLevel);

  return (
    <section
      data-testid="voice-console"
      className="p-4 rounded-lg bg-[#0d1421] border border-slate-800/90 space-y-4"
    >
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div className="flex items-center gap-4">
          {/* Tactical Arc Reactor / Voice Amplitude Meter */}
          <div
            className="w-12 h-12 rounded-full border border-cyan-500/35 bg-[#070b12] flex items-center justify-center shrink-0"
            aria-hidden="true"
          >
            <div className="flex items-center gap-0.5 h-6">
              {BAR_FACTORS.slice(0, 6).map((factor, idx) => {
                const heightPct = isLive
                  ? Math.max(18, Math.min(100, Math.round(18 + activeAmplitude * 82 * factor)))
                  : 18;
                return (
                  <span
                    key={idx}
                    style={{ height: `${heightPct}%` }}
                    className={`w-1 rounded-full transition-all duration-75 ${
                      speakerLevel > 0.05
                        ? 'bg-cyan-300'
                        : isLive
                          ? 'bg-emerald-400'
                          : 'bg-slate-600'
                    }`}
                  />
                );
              })}
            </div>
          </div>

          <div>
            <h3 className="text-sm font-semibold text-slate-100">
              JARVIS Live Voice Link
            </h3>
            <p className="text-xs text-slate-400 mt-0.5 font-mono">
              {isLive
                ? speakerLevel > 0.05
                  ? 'JARVIS speaking · Speak anytime to interrupt'
                  : muted
                    ? 'Connected · Microphone muted'
                    : 'Listening · Real-time 16kHz PCM duplex stream'
                : isConnecting
                  ? 'Establishing live voice bridge...'
                  : 'Click "Start Voice Link" for full two-way spoken conversation'}
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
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
              checked={autoSpeakReplies}
              onChange={onToggleAutoSpeak}
            />
            <Volume2 className="w-3.5 h-3.5 text-cyan-300" aria-hidden="true" />
            Auto-Speak Replies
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
