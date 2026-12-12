import { useCallback, useEffect, useRef, useState } from 'react';
import { AudioStreamer } from '../lib/audioStreamer';
import {
  createMicWorkletCapture,
  type MicCaptureController,
} from '../lib/audioWorkletProcessor';
import {
  computeUiContextFingerprint,
  type FullAppUiContext,
} from '../lib/appVisionBridge';
import { getAudioContextConstructor } from '../lib/deviceCompat';
import type { UiTarsActionOutcome, UiTarsActionRequest } from '../lib/uiTarsExecutor';
import {
  ArtifactSummary,
  EvidenceReportItem,
  NavSection,
  RebuiltAppSummary,
  WorkspaceState,
} from '../components/types';

export interface RebuiltAppVoicePayload {
  rebuiltApp: RebuiltAppSummary;
  report?: EvidenceReportItem;
  artifacts?: ArtifactSummary[];
  reports?: EvidenceReportItem[];
  rebuiltApps?: RebuiltAppSummary[];
}

export interface IctVoiceDirective {
  type: 'ict_navigate' | 'ict_run_master_analysis';
  symbol?: string;
  timeframe?: string;
  smtSplit?: boolean;
}

export type VoiceStatus = 'idle' | 'connecting' | 'live' | 'error';
export type VoiceLinkMode = 'off' | 'duplex_mic' | 'audio_copilot';
export type WakeWordStatus = 'off' | 'listening' | 'unsupported';
export type JarvisVoiceName = 'Charon' | 'Fenrir' | 'Zephyr' | 'Puck' | 'Kore';

export const VOICE_PROFILES: { id: JarvisVoiceName; label: string }[] = [
  { id: 'Charon', label: 'Charon — Composed British' },
  { id: 'Fenrir', label: 'Fenrir — Tactical Deep' },
  { id: 'Zephyr', label: 'Zephyr — Crisp Analytical' },
  { id: 'Kore', label: 'Kore — Clear Executive' },
  { id: 'Puck', label: 'Puck — Energetic Fast' },
];

interface BrowserSpeechRecognition {
  continuous: boolean;
  interimResults: boolean;
  lang: string;
  onresult: ((ev: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void) | null;
  onerror: ((ev: { error?: string }) => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
}

type SpeechRecognitionCtor = new () => BrowserSpeechRecognition;

export interface VisionCompositeResult {
  mimeType: string;
  dataBase64: string;
  previewUrl?: string;
  mode?: string;
  summary?: string;
}

export interface UiActionExecutionCallbackResult {
  outcome: UiTarsActionOutcome;
  updatedSummary?: string;
  context?: FullAppUiContext;
}

export function useJarvisVoice(
  onStateSync: (state: WorkspaceState) => void,
  onRebuiltApp?: (payload: RebuiltAppVoicePayload) => void,
  onIctDirective?: (directive: IctVoiceDirective) => void,
  onAppNavigate?: (section: NavSection) => void,
  onRequestVisionComposite?: () => Promise<VisionCompositeResult | null> | VisionCompositeResult | null,
  onExecuteUiAction?: (
    action: UiTarsActionRequest,
  ) => Promise<UiActionExecutionCallbackResult>,
) {
  const [voiceStatus, setVoiceStatus] = useState<VoiceStatus>('idle');
  const [voiceLinkMode, setVoiceLinkMode] = useState<VoiceLinkMode>('off');
  const [voiceName, setVoiceName] = useState<JarvisVoiceName>('Charon');
  const [muted, setMuted] = useState(false);
  const [echoGuard, setEchoGuard] = useState(true);
  const [visionStreamingEnabled, setVisionStreamingEnabled] = useState(true);
  const [proactiveVideoEnabled, setProactiveVideoEnabled] = useState(false);
  const [wakeWordEnabled, setWakeWordEnabled] = useState(false);
  const [wakeStatus, setWakeStatus] = useState<WakeWordStatus>('off');
  const [micLevel, setMicLevel] = useState(0);
  const [speakerLevel, setSpeakerLevel] = useState(0);
  const [liveInputTranscript, setLiveInputTranscript] = useState('');
  const [liveOutputTranscript, setLiveOutputTranscript] = useState('');
  const [voiceError, setVoiceError] = useState<string | null>(null);
  const [lastUiActionNote, setLastUiActionNote] = useState<string | null>(null);

  const wsRef = useRef<WebSocket | null>(null);
  const inputCtxRef = useRef<AudioContext | null>(null);
  const outputCtxRef = useRef<AudioContext | null>(null);
  const audioStreamerRef = useRef<AudioStreamer | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const micCaptureRef = useRef<MicCaptureController | null>(null);
  const recognitionRef = useRef<BrowserSpeechRecognition | null>(null);

  const mutedRef = useRef(false);
  const echoGuardRef = useRef(true);
  const speakerLevelRef = useRef(0);
  const lastSpeakerOutputAtRef = useRef(0);
  const onStateSyncRef = useRef(onStateSync);
  const onRebuiltAppRef = useRef(onRebuiltApp);
  const onIctDirectiveRef = useRef(onIctDirective);
  const onAppNavigateRef = useRef(onAppNavigate);
  const onRequestVisionCompositeRef = useRef(onRequestVisionComposite);
  const onExecuteUiActionRef = useRef(onExecuteUiAction);

  useEffect(() => {
    onStateSyncRef.current = onStateSync;
  }, [onStateSync]);

  useEffect(() => {
    onRebuiltAppRef.current = onRebuiltApp;
  }, [onRebuiltApp]);

  useEffect(() => {
    onIctDirectiveRef.current = onIctDirective;
  }, [onIctDirective]);

  useEffect(() => {
    onAppNavigateRef.current = onAppNavigate;
  }, [onAppNavigate]);

  useEffect(() => {
    onRequestVisionCompositeRef.current = onRequestVisionComposite;
  }, [onRequestVisionComposite]);

  useEffect(() => {
    onExecuteUiActionRef.current = onExecuteUiAction;
  }, [onExecuteUiAction]);

  useEffect(() => {
    mutedRef.current = muted;
  }, [muted]);

  useEffect(() => {
    echoGuardRef.current = echoGuard;
  }, [echoGuard]);

  const updateSpeakerLevel = useCallback((level: number) => {
    speakerLevelRef.current = level;
    if (level > 0.05) {
      lastSpeakerOutputAtRef.current = Date.now();
    }
    setSpeakerLevel(level);
  }, []);

  const stopPlaybackQueue = useCallback(() => {
    audioStreamerRef.current?.stop();
    updateSpeakerLevel(0);
  }, [updateSpeakerLevel]);

  const stopVoiceSession = useCallback(() => {
    if (audioStreamerRef.current) {
      audioStreamerRef.current.dispose();
      audioStreamerRef.current = null;
    }
    if (micCaptureRef.current) {
      micCaptureRef.current.disconnect();
      micCaptureRef.current = null;
    }
    if (streamRef.current) {
      for (const track of streamRef.current.getTracks()) {
        track.stop();
      }
      streamRef.current = null;
    }
    if (inputCtxRef.current) {
      void inputCtxRef.current.close();
      inputCtxRef.current = null;
    }
    if (outputCtxRef.current) {
      void outputCtxRef.current.close();
      outputCtxRef.current = null;
    }
    if (wsRef.current) {
      try {
        wsRef.current.close();
      } catch {
        // Ignore close errors
      }
      wsRef.current = null;
    }
    setMicLevel(0);
    updateSpeakerLevel(0);
    setVoiceLinkMode('off');
    setVoiceStatus((prev) => (prev === 'error' ? 'error' : 'idle'));
  }, [updateSpeakerLevel]);

  useEffect(() => {
    return () => {
      stopVoiceSession();
    };
  }, [stopVoiceSession]);

  const handleServerWsMessage = useCallback(
    async (
      ws: WebSocket,
      rawEventData: string,
      micAttach?: { inputCtx: AudioContext; micStream: MediaStream },
      mode: VoiceLinkMode = 'duplex_mic',
    ) => {
      try {
        const msg = JSON.parse(rawEventData) as {
          type?: string;
          audio?: string;
          text?: string;
          error?: string;
          symbol?: string;
          timeframe?: string;
          smtSplit?: boolean;
          section?: NavSection;
          requestId?: string;
          action?: UiTarsActionRequest;
          state?: WorkspaceState;
          rebuiltApp?: RebuiltAppSummary;
          report?: EvidenceReportItem;
          artifacts?: ArtifactSummary[];
          reports?: EvidenceReportItem[];
          rebuiltApps?: RebuiltAppSummary[];
        };

        if (msg.type === 'ready') {
          setVoiceStatus('live');
          setVoiceLinkMode(mode);
          if (micAttach) {
            const ctrl = await createMicWorkletCapture({
              inputCtx: micAttach.inputCtx,
              micStream: micAttach.micStream,
              isMuted: () => mutedRef.current,
              isEchoGuardEnabled: () => echoGuardRef.current,
              getSpeakerLevel: () => speakerLevelRef.current,
              getMsSinceSpeakerOutput: () => Date.now() - lastSpeakerOutputAtRef.current,
              onMicLevel: setMicLevel,
              onPcmChunk: (audioB64) => {
                if (ws.readyState === WebSocket.OPEN) {
                  ws.send(JSON.stringify({ type: 'audio', audio: audioB64 }));
                }
              },
            });
            micCaptureRef.current = ctrl;
          }
        } else if (msg.type === 'audio' && msg.audio) {
          audioStreamerRef.current?.addPcm16Base64(msg.audio, 24000);
        } else if (msg.type === 'input_transcript' && msg.text) {
          setLiveInputTranscript((prev) => (prev + ' ' + msg.text).trim().slice(-240));
        } else if (msg.type === 'output_transcript' && msg.text) {
          setLiveOutputTranscript((prev) => (prev + msg.text).slice(-1200));
        } else if (msg.type === 'turn_complete') {
          setTimeout(() => {
            setLiveInputTranscript('');
          }, 1500);
        } else if (msg.type === 'interrupted') {
          stopPlaybackQueue();
        } else if (msg.type === 'state_sync' && msg.state) {
          onStateSyncRef.current(msg.state);
        } else if (msg.type === 'app_navigate' && msg.section) {
          onAppNavigateRef.current?.(msg.section);
        } else if (msg.type === 'request_vision_capture' && msg.requestId) {
          const captured = (await onRequestVisionCompositeRef.current?.()) ?? null;
          if (ws.readyState === WebSocket.OPEN) {
            ws.send(
              JSON.stringify({
                type: 'vision_capture_result',
                requestId: msg.requestId,
                data: captured?.dataBase64 ?? '',
                mimeType: captured?.mimeType ?? 'image/jpeg',
                summary: captured?.summary ?? 'Composite captured',
              }),
            );
          }
        } else if (msg.type === 'execute_ui_action' && msg.action) {
          const reqAction = msg.action;
          const res = onExecuteUiActionRef.current
            ? await onExecuteUiActionRef.current(reqAction)
            : {
                outcome: {
                  ok: false,
                  action: reqAction.action,
                  detail: 'UI executor unavailable.',
                },
              };
          setLastUiActionNote(`${res.outcome.action.toUpperCase()}: ${res.outcome.detail}`);
          if (ws.readyState === WebSocket.OPEN && reqAction.requestId) {
            ws.send(
              JSON.stringify({
                type: 'ui_action_result',
                requestId: reqAction.requestId,
                outcome: res.outcome,
                updatedSummary: res.updatedSummary,
                context: res.context,
              }),
            );
          }
        } else if (msg.type === 'ict_navigate' || msg.type === 'ict_run_master_analysis') {
          onIctDirectiveRef.current?.({
            type: msg.type,
            symbol: msg.symbol,
            timeframe: msg.timeframe,
            smtSplit: msg.smtSplit,
          });
        } else if (msg.type === 'rebuilt_app' && msg.rebuiltApp) {
          onRebuiltAppRef.current?.({
            rebuiltApp: msg.rebuiltApp,
            report: msg.report,
            artifacts: msg.artifacts,
            reports: msg.reports,
            rebuiltApps: msg.rebuiltApps,
          });
        } else if (msg.type === 'error') {
          setVoiceError(msg.error ?? 'Voice session error.');
          setVoiceStatus('error');
          stopVoiceSession();
        }
      } catch {
        // Ignore malformed server frame
      }
    },
    [stopPlaybackQueue, stopVoiceSession],
  );

  const startVoiceSession = useCallback(async () => {
    if (voiceStatus === 'connecting' || voiceStatus === 'live') return;
    setVoiceError(null);
    setLiveInputTranscript('');
    setLiveOutputTranscript('');
    setVoiceStatus('connecting');

    if (!navigator.mediaDevices?.getUserMedia) {
      setVoiceStatus('error');
      setVoiceError(
        typeof window !== 'undefined' && !window.isSecureContext
          ? 'Microphone capture requires HTTPS (or localhost) on iOS, Android, and desktop browsers.'
          : 'Microphone capture is unavailable in this browser context. Try Audio Co-Pilot or Chrome/Safari.',
      );
      return;
    }

    const AudioCtx = getAudioContextConstructor();
    if (!AudioCtx) {
      setVoiceStatus('error');
      setVoiceError('WebAudio API is not supported in this browser.');
      return;
    }

    const createCtx = (sampleRate: number) => {
      try {
        return new AudioCtx({ sampleRate });
      } catch {
        return new AudioCtx();
      }
    };

    // Pre-create and resume playback AudioContext synchronously within the tap gesture for iOS Safari
    const preUnlockedOutputCtx = createCtx(24000);
    void preUnlockedOutputCtx.resume().catch(() => {});

    let micStream: MediaStream;
    try {
      micStream = await navigator.mediaDevices.getUserMedia({
        audio: {
          echoCancellation: true,
          noiseSuppression: true,
          autoGainControl: true,
        },
      });
    } catch (firstErr) {
      if (firstErr instanceof DOMException && firstErr.name === 'OverconstrainedError') {
        try {
          micStream = await navigator.mediaDevices.getUserMedia({ audio: true });
        } catch (fallbackErr) {
          void preUnlockedOutputCtx.close().catch(() => {});
          setVoiceStatus('error');
          setVoiceError(
            fallbackErr instanceof Error
              ? `Microphone unavailable: ${fallbackErr.message}`
              : 'Microphone access failed.',
          );
          return;
        }
      } else {
        void preUnlockedOutputCtx.close().catch(() => {});
        setVoiceStatus('error');
        const isDenied =
          firstErr instanceof DOMException &&
          (firstErr.name === 'NotAllowedError' || firstErr.name === 'PermissionDeniedError');
        if (isDenied) {
          const docWithPolicy = document as Document & {
            featurePolicy?: { allowsFeature?: (feature: string) => boolean };
            permissionsPolicy?: { allowsFeature?: (feature: string) => boolean };
          };
          const policyChecker = docWithPolicy.permissionsPolicy ?? docWithPolicy.featurePolicy;
          const policyAllowsMic = policyChecker?.allowsFeature
            ? policyChecker.allowsFeature('microphone')
            : true;
          const inIframe = window.self !== window.top;

          let permState: PermissionState | 'unknown' = 'unknown';
          try {
            if (navigator.permissions?.query) {
              const status = await navigator.permissions.query({
                name: 'microphone' as PermissionName,
              });
              permState = status.state;
            }
          } catch {
            // Some browsers reject querying microphone permission name
          }

          if (!policyAllowsMic || (inIframe && permState !== 'denied')) {
            setVoiceError(
              'The embedded preview frame is blocking microphone prompts. Click "Open in New Tab" to use your microphone directly, or enable Auto-Speak Replies for spoken responses.',
            );
          } else {
            setVoiceError(
              'Microphone permission is denied in browser settings. Allow Microphone access in Safari/Chrome site settings and reload.',
            );
          }
        } else {
          setVoiceError(
            firstErr instanceof Error
              ? `Microphone permission denied or unavailable: ${firstErr.message}`
              : 'Microphone access failed.',
          );
        }
        return;
      }
    }

    streamRef.current = micStream;
    const inputCtx = createCtx(16000);
    const outputCtx = preUnlockedOutputCtx;
    inputCtxRef.current = inputCtx;
    outputCtxRef.current = outputCtx;
    audioStreamerRef.current = new AudioStreamer(outputCtx, {
      onLevel: updateSpeakerLevel,
    });

    try {
      await inputCtx.resume();
      await outputCtx.resume();
    } catch {
      // Browser may already be resumed
    }

    const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
    const ws = new WebSocket(
      `${proto}//${window.location.host}/ws/voice?voice=${encodeURIComponent(voiceName)}&proactiveVideo=${proactiveVideoEnabled}`,
    );
    wsRef.current = ws;

    ws.onmessage = (event) => {
      void handleServerWsMessage(ws, String(event.data), { inputCtx, micStream }, 'duplex_mic');
    };

    ws.onerror = () => {
      setVoiceError('WebSocket voice connection failed.');
      setVoiceStatus('error');
      stopVoiceSession();
    };

    ws.onclose = () => {
      stopVoiceSession();
    };
  }, [
    handleServerWsMessage,
    proactiveVideoEnabled,
    stopVoiceSession,
    updateSpeakerLevel,
    voiceName,
    voiceStatus,
  ]);

  // Text + Live Chart Vision -> Spoken Audio Co-Pilot session (works even when iframe blocks microphone)
  const startAudioCoPilotSession = useCallback(async () => {
    if (voiceStatus === 'connecting' || voiceStatus === 'live') return;
    setVoiceError(null);
    setLiveInputTranscript('');
    setLiveOutputTranscript('');
    setVoiceStatus('connecting');

    const AudioCtx = getAudioContextConstructor();
    if (!AudioCtx) {
      setVoiceStatus('error');
      setVoiceError('WebAudio API is not supported in this browser.');
      return;
    }
    let outputCtx: AudioContext;
    try {
      outputCtx = new AudioCtx({ sampleRate: 24000 });
    } catch {
      outputCtx = new AudioCtx();
    }
    outputCtxRef.current = outputCtx;
    audioStreamerRef.current = new AudioStreamer(outputCtx, {
      onLevel: updateSpeakerLevel,
    });
    try {
      await outputCtx.resume();
    } catch {
      // AudioContext may already be active
    }

    const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
    const ws = new WebSocket(
      `${proto}//${window.location.host}/ws/voice?voice=${encodeURIComponent(voiceName)}&proactiveVideo=${proactiveVideoEnabled}`,
    );
    wsRef.current = ws;

    ws.onmessage = (event) => {
      void handleServerWsMessage(ws, String(event.data), undefined, 'audio_copilot');
    };

    ws.onerror = () => {
      setVoiceError('WebSocket Co-Pilot connection failed.');
      setVoiceStatus('error');
      stopVoiceSession();
    };

    ws.onclose = () => {
      stopVoiceSession();
    };
  }, [
    handleServerWsMessage,
    proactiveVideoEnabled,
    stopVoiceSession,
    updateSpeakerLevel,
    voiceName,
    voiceStatus,
  ]);

  // Mark-LVII "Hey JARVIS" hands-free wake-word listener (browser SpeechRecognition when idle)
  useEffect(() => {
    if (!wakeWordEnabled || voiceStatus !== 'idle') {
      if (recognitionRef.current) {
        try {
          recognitionRef.current.onend = null;
          recognitionRef.current.stop();
        } catch {
          // Ignore stop errors
        }
        recognitionRef.current = null;
      }
      if (!wakeWordEnabled) setWakeStatus('off');
      return;
    }

    const win = window as unknown as {
      SpeechRecognition?: SpeechRecognitionCtor;
      webkitSpeechRecognition?: SpeechRecognitionCtor;
    };
    const Ctor = win.SpeechRecognition ?? win.webkitSpeechRecognition;
    if (!Ctor) {
      setWakeStatus('unsupported');
      setWakeWordEnabled(false);
      setVoiceError('Wake-word listener requires browser SpeechRecognition (Chromium/Edge/Safari).');
      return;
    }

    let cancelled = false;
    const rec = new Ctor();
    rec.continuous = true;
    rec.interimResults = true;
    rec.lang = 'en-US';
    recognitionRef.current = rec;

    rec.onresult = (ev) => {
      let heard = '';
      for (let i = 0; i < ev.results.length; i++) {
        const res = ev.results[i];
        if (res?.[0]?.transcript) {
          heard += ' ' + res[0].transcript;
        }
      }
      const lower = heard.toLowerCase();
      if (lower.includes('hey jarvis') || /\bjarvis\b/.test(lower)) {
        cancelled = true;
        try {
          rec.onend = null;
          rec.stop();
        } catch {
          // Ignore stop error
        }
        void startVoiceSession();
      }
    };

    rec.onerror = (ev) => {
      if (ev.error === 'not-allowed' || ev.error === 'service-not-allowed') {
        cancelled = true;
        setWakeWordEnabled(false);
        setWakeStatus('off');
      }
    };

    rec.onend = () => {
      if (!cancelled) {
        try {
          rec.start();
        } catch {
          // Ignore restart race
        }
      }
    };

    try {
      rec.start();
      setWakeStatus('listening');
    } catch {
      setWakeStatus('off');
    }

    return () => {
      cancelled = true;
      try {
        rec.onend = null;
        rec.stop();
      } catch {
        // Ignore cleanup stop errors
      }
      recognitionRef.current = null;
    };
  }, [wakeWordEnabled, voiceStatus, startVoiceSession]);

  const speakTextReply = useCallback(
    async (text: string) => {
      try {
        const resp = await fetch('/api/voice/tts', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ text, voiceName }),
        });
        const data = await resp.json();
        if (!resp.ok || !data.ok || !data.audioBase64) {
          setVoiceError(data.error ?? 'TTS playback failed.');
          return;
        }
        const audio = new Audio(`data:audio/wav;base64,${data.audioBase64}`);
        updateSpeakerLevel(0.75);
        audio.onended = () => updateSpeakerLevel(0);
        audio.onerror = () => updateSpeakerLevel(0);
        await audio.play();
      } catch (err) {
        setVoiceError(err instanceof Error ? err.message : 'Unable to play voice reply.');
        updateSpeakerLevel(0);
      }
    },
    [voiceName, updateSpeakerLevel],
  );

  const sendLiveVoiceText = useCallback((text: string) => {
    const clean = text.trim();
    if (!clean || wsRef.current?.readyState !== WebSocket.OPEN) return false;
    setLiveOutputTranscript('');
    wsRef.current.send(JSON.stringify({ type: 'text', text: clean }));
    return true;
  }, []);

  const sendLiveVisionFrame = useCallback(
    (
      dataBase64: string,
      mimeType = 'image/jpeg',
      options?: { contextNote?: string; announce?: boolean },
    ) => {
      if (!dataBase64 || wsRef.current?.readyState !== WebSocket.OPEN) return false;
      wsRef.current.send(
        JSON.stringify({
          type: 'image',
          data: dataBase64,
          mimeType,
          contextNote: options?.contextNote,
          announce: Boolean(options?.announce),
        }),
      );
      return true;
    },
    [],
  );

  const sendUiContextSnapshot = useCallback((ctx: FullAppUiContext) => {
    if (wsRef.current?.readyState !== WebSocket.OPEN) return false;
    const fingerprint = computeUiContextFingerprint(ctx);
    wsRef.current.send(
      JSON.stringify({
        type: 'client_ui_snapshot',
        fingerprint,
        context: ctx,
      }),
    );
    return true;
  }, []);

  return {
    voiceStatus,
    voiceLinkMode,
    voiceName,
    setVoiceName,
    muted,
    setMuted,
    echoGuard,
    setEchoGuard,
    visionStreamingEnabled,
    setVisionStreamingEnabled,
    proactiveVideoEnabled,
    setProactiveVideoEnabled,
    wakeWordEnabled,
    setWakeWordEnabled,
    wakeStatus,
    micLevel,
    speakerLevel,
    liveInputTranscript,
    liveOutputTranscript,
    voiceError,
    lastUiActionNote,
    startVoiceSession,
    startAudioCoPilotSession,
    stopVoiceSession,
    speakTextReply,
    sendLiveVoiceText,
    sendLiveVisionFrame,
    sendUiContextSnapshot,
  };
}
