import { useCallback, useEffect, useRef, useState } from 'react';
import { computeRmsLevel, float32ToPcm16Base64, pcm16Base64ToFloat32 } from '../lib/audioPcm';
import { WorkspaceState } from '../components/types';

export type VoiceStatus = 'idle' | 'connecting' | 'live' | 'error';
export type JarvisVoiceName = 'Charon' | 'Fenrir' | 'Zephyr' | 'Puck' | 'Kore';

export const VOICE_PROFILES: { id: JarvisVoiceName; label: string }[] = [
  { id: 'Charon', label: 'Charon — Composed British' },
  { id: 'Fenrir', label: 'Fenrir — Tactical Deep' },
  { id: 'Zephyr', label: 'Zephyr — Crisp Analytical' },
  { id: 'Kore', label: 'Kore — Clear Executive' },
  { id: 'Puck', label: 'Puck — Energetic Fast' },
];

export function useJarvisVoice(onStateSync: (state: WorkspaceState) => void) {
  const [voiceStatus, setVoiceStatus] = useState<VoiceStatus>('idle');
  const [voiceName, setVoiceName] = useState<JarvisVoiceName>('Charon');
  const [muted, setMuted] = useState(false);
  const [micLevel, setMicLevel] = useState(0);
  const [speakerLevel, setSpeakerLevel] = useState(0);
  const [liveInputTranscript, setLiveInputTranscript] = useState('');
  const [liveOutputTranscript, setLiveOutputTranscript] = useState('');
  const [voiceError, setVoiceError] = useState<string | null>(null);

  const wsRef = useRef<WebSocket | null>(null);
  const inputCtxRef = useRef<AudioContext | null>(null);
  const outputCtxRef = useRef<AudioContext | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const processorRef = useRef<ScriptProcessorNode | null>(null);
  const nextStartTimeRef = useRef<number>(0);
  const activeSourcesRef = useRef<Set<AudioBufferSourceNode>>(new Set());
  const mutedRef = useRef(false);
  const onStateSyncRef = useRef(onStateSync);

  useEffect(() => {
    onStateSyncRef.current = onStateSync;
  }, [onStateSync]);

  useEffect(() => {
    mutedRef.current = muted;
  }, [muted]);

  const stopPlaybackQueue = useCallback(() => {
    for (const src of activeSourcesRef.current) {
      try {
        src.stop();
      } catch {
        // Ignore already-stopped nodes
      }
    }
    activeSourcesRef.current.clear();
    nextStartTimeRef.current = 0;
    setSpeakerLevel(0);
  }, []);

  const stopVoiceSession = useCallback(() => {
    stopPlaybackQueue();
    if (processorRef.current) {
      processorRef.current.disconnect();
      processorRef.current.onaudioprocess = null;
      processorRef.current = null;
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
    setSpeakerLevel(0);
    setVoiceStatus((prev) => (prev === 'error' ? 'error' : 'idle'));
  }, [stopPlaybackQueue]);

  useEffect(() => {
    return () => {
      stopVoiceSession();
    };
  }, [stopVoiceSession]);

  const schedulePcmPlayback = useCallback((base64Pcm: string) => {
    const ctx = outputCtxRef.current;
    if (!ctx) return;

    const float32 = pcm16Base64ToFloat32(base64Pcm);
    if (float32.length === 0) return;

    const buffer = ctx.createBuffer(1, float32.length, 24000);
    buffer.getChannelData(0).set(float32);

    const source = ctx.createBufferSource();
    source.buffer = buffer;
    source.connect(ctx.destination);

    const now = ctx.currentTime;
    const startAt = Math.max(now + 0.01, nextStartTimeRef.current);
    nextStartTimeRef.current = startAt + buffer.duration;

    setSpeakerLevel(Math.max(0.25, computeRmsLevel(float32)));
    activeSourcesRef.current.add(source);
    source.onended = () => {
      activeSourcesRef.current.delete(source);
      if (activeSourcesRef.current.size === 0) {
        setSpeakerLevel(0);
      }
    };
    source.start(startAt);
  }, []);

  const startVoiceSession = useCallback(async () => {
    if (voiceStatus === 'connecting' || voiceStatus === 'live') return;
    setVoiceError(null);
    setLiveInputTranscript('');
    setLiveOutputTranscript('');
    setVoiceStatus('connecting');

    if (!navigator.mediaDevices?.getUserMedia) {
      setVoiceStatus('error');
      setVoiceError('Microphone capture is unavailable in this browser context.');
      return;
    }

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
          setVoiceStatus('error');
          setVoiceError(
            fallbackErr instanceof Error
              ? `Microphone unavailable: ${fallbackErr.message}`
              : 'Microphone access failed.',
          );
          return;
        }
      } else {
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
              'Microphone permission is denied in browser settings. Click the tune/lock icon in your address bar, allow Microphone, and reload (or open in a new tab).',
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
    const inputCtx = new AudioContext({ sampleRate: 16000 });
    const outputCtx = new AudioContext({ sampleRate: 24000 });
    inputCtxRef.current = inputCtx;
    outputCtxRef.current = outputCtx;

    try {
      await inputCtx.resume();
      await outputCtx.resume();
    } catch {
      // Browser may already be resumed
    }

    const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
    const ws = new WebSocket(`${proto}//${window.location.host}/ws/voice?voice=${encodeURIComponent(voiceName)}`);
    wsRef.current = ws;

    ws.onmessage = (event) => {
      try {
        const msg = JSON.parse(event.data) as {
          type?: string;
          audio?: string;
          text?: string;
          error?: string;
          state?: WorkspaceState;
        };

        if (msg.type === 'ready') {
          setVoiceStatus('live');
          const source = inputCtx.createMediaStreamSource(micStream);
          const processor = inputCtx.createScriptProcessor(4096, 1, 1);
          processorRef.current = processor;

          processor.onaudioprocess = (e) => {
            if (ws.readyState !== WebSocket.OPEN) return;
            const channel = e.inputBuffer.getChannelData(0);
            if (mutedRef.current) {
              setMicLevel(0);
              return;
            }
            setMicLevel(computeRmsLevel(channel));
            const audioB64 = float32ToPcm16Base64(channel);
            ws.send(JSON.stringify({ type: 'audio', audio: audioB64 }));
          };

          source.connect(processor);
          processor.connect(inputCtx.destination);
        } else if (msg.type === 'audio' && msg.audio) {
          schedulePcmPlayback(msg.audio);
        } else if (msg.type === 'input_transcript' && msg.text) {
          setLiveInputTranscript((prev) => (prev + ' ' + msg.text).trim().slice(-240));
        } else if (msg.type === 'output_transcript' && msg.text) {
          setLiveOutputTranscript((prev) => (prev + msg.text).slice(-320));
        } else if (msg.type === 'turn_complete') {
          setTimeout(() => {
            setLiveInputTranscript('');
          }, 1500);
        } else if (msg.type === 'interrupted') {
          stopPlaybackQueue();
        } else if (msg.type === 'state_sync' && msg.state) {
          onStateSyncRef.current(msg.state);
        } else if (msg.type === 'error') {
          setVoiceError(msg.error ?? 'Voice session error.');
          setVoiceStatus('error');
          stopVoiceSession();
        }
      } catch {
        // Ignore malformed server frame
      }
    };

    ws.onerror = () => {
      setVoiceError('WebSocket voice connection failed.');
      setVoiceStatus('error');
      stopVoiceSession();
    };

    ws.onclose = () => {
      setVoiceStatus((prev) => (prev === 'error' ? 'error' : 'idle'));
      stopPlaybackQueue();
    };
  }, [schedulePcmPlayback, stopPlaybackQueue, stopVoiceSession, voiceName, voiceStatus]);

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
        setSpeakerLevel(0.75);
        audio.onended = () => setSpeakerLevel(0);
        audio.onerror = () => setSpeakerLevel(0);
        await audio.play();
      } catch (err) {
        setVoiceError(err instanceof Error ? err.message : 'Unable to play voice reply.');
        setSpeakerLevel(0);
      }
    },
    [voiceName],
  );

  const sendLiveVoiceText = useCallback((text: string) => {
    const clean = text.trim();
    if (!clean || wsRef.current?.readyState !== WebSocket.OPEN) return false;
    setLiveOutputTranscript('');
    wsRef.current.send(JSON.stringify({ type: 'text', text: clean }));
    return true;
  }, []);

  return {
    voiceStatus,
    voiceName,
    setVoiceName,
    muted,
    setMuted,
    micLevel,
    speakerLevel,
    liveInputTranscript,
    liveOutputTranscript,
    voiceError,
    startVoiceSession,
    stopVoiceSession,
    speakTextReply,
    sendLiveVoiceText,
  };
}
