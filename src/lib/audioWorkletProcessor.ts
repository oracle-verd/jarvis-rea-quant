import { computeRmsLevel, float32ToPcm16Base64, shouldSuppressEcho } from './audioPcm';

const AUDIO_WORKLET_SOURCE = `
class JarvisPcmCaptureProcessor extends AudioWorkletProcessor {
  constructor() {
    super();
    this.bufferSize = 2048;
    this.buffer = new Float32Array(this.bufferSize);
    this.writeIndex = 0;
  }

  process(inputs) {
    const input = inputs && inputs[0];
    if (!input || input.length === 0) return true;
    const channel = input[0];
    if (!channel) return true;

    for (let i = 0; i < channel.length; i++) {
      this.buffer[this.writeIndex++] = channel[i];
      if (this.writeIndex >= this.bufferSize) {
        const chunk = this.buffer.slice(0, this.bufferSize);
        this.port.postMessage(chunk, [chunk.buffer]);
        this.writeIndex = 0;
      }
    }
    return true;
  }
}
registerProcessor('jarvis-pcm-capture', JarvisPcmCaptureProcessor);
`;

export interface MicCaptureController {
  mode: 'audioworklet' | 'scriptprocessor';
  disconnect: () => void;
}

export async function createMicWorkletCapture(params: {
  inputCtx: AudioContext;
  micStream: MediaStream;
  isMuted: () => boolean;
  isEchoGuardEnabled: () => boolean;
  getSpeakerLevel: () => number;
  getMsSinceSpeakerOutput: () => number;
  onMicLevel: (rms: number) => void;
  onPcmChunk: (base64Pcm16: string, rms: number) => void;
}): Promise<MicCaptureController> {
  const source = params.inputCtx.createMediaStreamSource(params.micStream);

  const handleFloatChunk = (channel: Float32Array) => {
    if (params.isMuted()) {
      params.onMicLevel(0);
      return;
    }
    const rms = computeRmsLevel(channel);
    const suppressed = shouldSuppressEcho({
      echoGuardEnabled: params.isEchoGuardEnabled(),
      micLevel: rms,
      speakerLevel: params.getSpeakerLevel(),
      msSinceSpeakerOutput: params.getMsSinceSpeakerOutput(),
    });
    if (suppressed) {
      params.onMicLevel(0);
      return;
    }
    params.onMicLevel(rms);
    const audioB64 = float32ToPcm16Base64(channel);
    params.onPcmChunk(audioB64, rms);
  };

  if (typeof AudioWorkletNode !== 'undefined' && params.inputCtx.audioWorklet) {
    try {
      const blob = new Blob([AUDIO_WORKLET_SOURCE], { type: 'application/javascript' });
      const moduleUrl = URL.createObjectURL(blob);
      try {
        await params.inputCtx.audioWorklet.addModule(moduleUrl);
      } finally {
        URL.revokeObjectURL(moduleUrl);
      }

      const workletNode = new AudioWorkletNode(params.inputCtx, 'jarvis-pcm-capture', {
        numberOfInputs: 1,
        numberOfOutputs: 0,
        channelCount: 1,
      });

      workletNode.port.onmessage = (event: MessageEvent<Float32Array>) => {
        if (event.data instanceof Float32Array) {
          handleFloatChunk(event.data);
        }
      };

      source.connect(workletNode);
      return {
        mode: 'audioworklet',
        disconnect: () => {
          try {
            workletNode.port.onmessage = null;
            workletNode.disconnect();
            source.disconnect();
          } catch {
            // Ignore cleanup errors
          }
        },
      };
    } catch {
      // Fall back cleanly to ScriptProcessorNode if worklet loading is blocked
    }
  }

  const processor = params.inputCtx.createScriptProcessor(4096, 1, 1);
  processor.onaudioprocess = (ev) => {
    handleFloatChunk(ev.inputBuffer.getChannelData(0));
  };
  source.connect(processor);
  processor.connect(params.inputCtx.destination);

  return {
    mode: 'scriptprocessor',
    disconnect: () => {
      try {
        processor.onaudioprocess = null;
        processor.disconnect();
        source.disconnect();
      } catch {
        // Ignore cleanup errors
      }
    },
  };
}
