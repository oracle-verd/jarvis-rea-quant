import { computeRmsLevel, pcm16Base64ToFloat32 } from './audioPcm';

/**
 * AudioStreamer modeled on google-gemini/multimodal-live-api-web-console:
 * Schedules gapless 24kHz PCM16 audio chunks on a shared AudioContext,
 * runs an AnalyserNode for accurate speaker RMS level metering, and
 * supports instant barge-in queue flush on server interruption.
 */
export class AudioStreamer {
  private ctx: AudioContext;
  private gainNode: GainNode;
  private analyser: AnalyserNode;
  private analyserBins: Uint8Array<ArrayBuffer>;
  private activeSources = new Set<AudioBufferSourceNode>();
  private nextStartTime = 0;
  private levelTimer: number | null = null;
  private onLevel: ((rms: number) => void) | undefined;

  constructor(
    ctx: AudioContext,
    options?: {
      volume?: number;
      onLevel?: (rms: number) => void;
    },
  ) {
    this.ctx = ctx;
    this.onLevel = options?.onLevel;
    this.gainNode = ctx.createGain();
    this.gainNode.gain.value = options?.volume ?? 1;

    this.analyser = ctx.createAnalyser();
    this.analyser.fftSize = 256;
    this.analyserBins = new Uint8Array(new ArrayBuffer(this.analyser.frequencyBinCount));

    this.gainNode.connect(this.analyser);
    this.analyser.connect(ctx.destination);
  }

  public addPcm16Base64(base64Pcm: string, sampleRate = 24000): number {
    const float32 = pcm16Base64ToFloat32(base64Pcm);
    if (float32.length === 0) return 0;

    const buffer = this.ctx.createBuffer(1, float32.length, sampleRate);
    buffer.getChannelData(0).set(float32);

    const source = this.ctx.createBufferSource();
    source.buffer = buffer;
    source.connect(this.gainNode);

    const now = this.ctx.currentTime;
    const startAt = Math.max(now + 0.012, this.nextStartTime);
    this.nextStartTime = startAt + buffer.duration;

    this.activeSources.add(source);
    source.onended = () => {
      this.activeSources.delete(source);
      if (this.activeSources.size === 0) {
        this.stopLevelLoop();
        this.onLevel?.(0);
      }
    };

    const chunkRms = computeRmsLevel(float32);
    this.onLevel?.(Math.max(0.18, chunkRms));
    this.ensureLevelLoop();
    source.start(startAt);
    return chunkRms;
  }

  public getLiveSpeakerRms(): number {
    if (this.activeSources.size === 0) return 0;
    this.analyser.getByteTimeDomainData(this.analyserBins);
    let sumSq = 0;
    for (let i = 0; i < this.analyserBins.length; i++) {
      const normalized = (this.analyserBins[i] - 128) / 128;
      sumSq += normalized * normalized;
    }
    return Math.min(1, Math.sqrt(sumSq / Math.max(1, this.analyserBins.length)) * 2.2);
  }

  private ensureLevelLoop(): void {
    if (this.levelTimer !== null || typeof window === 'undefined') return;
    this.levelTimer = window.setInterval(() => {
      if (this.activeSources.size === 0) {
        this.stopLevelLoop();
        this.onLevel?.(0);
        return;
      }
      this.onLevel?.(this.getLiveSpeakerRms());
    }, 60);
  }

  private stopLevelLoop(): void {
    if (this.levelTimer !== null && typeof window !== 'undefined') {
      window.clearInterval(this.levelTimer);
      this.levelTimer = null;
    }
  }

  public stop(): void {
    this.stopLevelLoop();
    for (const src of this.activeSources) {
      try {
        src.stop();
      } catch {
        // Ignore already-stopped AudioBufferSourceNode
      }
    }
    this.activeSources.clear();
    this.nextStartTime = 0;
    this.onLevel?.(0);
  }

  public dispose(): void {
    this.stop();
    try {
      this.gainNode.disconnect();
      this.analyser.disconnect();
    } catch {
      // Ignore disconnect errors
    }
  }
}
