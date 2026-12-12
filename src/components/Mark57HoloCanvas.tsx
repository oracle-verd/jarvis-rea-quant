import { useEffect, useRef } from 'react';
import { Mark57AccentTheme, sampleTranscriptViseme } from '../lib/mark57Protocol';
import { VoiceStatus } from '../hooks/useJarvisVoice';

export type HoloVisualMode = 'merged' | 'reactor' | 'avatar';

interface Mark57HoloCanvasProps {
  mode: HoloVisualMode;
  size?: 'compact' | 'hero';
  accent: Mark57AccentTheme;
  voiceStatus: VoiceStatus;
  micLevel: number;
  speakerLevel: number;
  liveOutputTranscript: string;
}

interface Mote {
  radius: number;
  angle: number;
  speed: number;
  tilt: number;
  size: number;
}

function createMotes(): Mote[] {
  const out: Mote[] = [];
  for (let i = 0; i < 28; i++) {
    out.push({
      radius: 0.62 + ((i * 7) % 11) * 0.032,
      angle: (i / 28) * Math.PI * 2,
      speed: (i % 2 === 0 ? 1 : -1) * (0.34 + (i % 5) * 0.11),
      tilt: ((i % 7) - 3) * 0.15,
      size: i % 3 === 0 ? 2.2 : 1.4,
    });
  }
  return out;
}

const MOTES = createMotes();

function hexToRgb(hex: string): string {
  const clean = hex.replace('#', '');
  const num = parseInt(clean, 16);
  const r = (num >> 16) & 255;
  const g = (num >> 8) & 255;
  const b = num & 255;
  return `${r}, ${g}, ${b}`;
}

export function Mark57HoloCanvas({
  mode,
  size = 'compact',
  accent,
  voiceStatus,
  micLevel,
  speakerLevel,
  liveOutputTranscript,
}: Mark57HoloCanvasProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const propsRef = useRef({ mode, size, accent, voiceStatus, micLevel, speakerLevel, liveOutputTranscript });

  useEffect(() => {
    propsRef.current = { mode, size, accent, voiceStatus, micLevel, speakerLevel, liveOutputTranscript };
  }, [mode, size, accent, voiceStatus, micLevel, speakerLevel, liveOutputTranscript]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const reducedMotion = window.matchMedia?.('(prefers-reduced-motion: reduce)')?.matches ?? false;
    let rafId = 0;
    const startMs = performance.now();
    let lastDrawMs = 0;
    let disposed = false;

    function getTier(): 'lite' | 'balanced' | 'full' {
      const t = document.documentElement.dataset.perfTier;
      if (t === 'lite' || t === 'balanced') return t;
      return 'full';
    }

    function drawReactorLayers(
      c: CanvasRenderingContext2D,
      cx: number,
      cy: number,
      baseR: number,
      t: number,
      amp: number,
      isLive: boolean,
      rgb: string,
      secRgb: string,
      primaryHex: string,
      secondaryHex: string,
      withCoreNucleus: boolean,
    ) {
      // Outer segmented orbital collar
      c.strokeStyle = `rgba(${rgb}, ${isLive ? 0.58 : 0.34})`;
      c.lineWidth = 1.4;
      c.setLineDash([12, 6, 3, 6]);
      c.beginPath();
      c.arc(cx, cy, baseR, t * 0.28, t * 0.28 + Math.PI * 2);
      c.stroke();

      // Secondary counter-rotating precision ring
      c.strokeStyle = `rgba(${secRgb}, ${0.35 + amp * 0.45})`;
      c.lineWidth = 1.15;
      c.setLineDash([4, 5]);
      c.beginPath();
      c.arc(cx, cy, baseR * 0.88, -t * 0.42, -t * 0.42 + Math.PI * 2);
      c.stroke();
      c.setLineDash([]);

      // 4 cardinal tactical HUD brackets
      for (let q = 0; q < 4; q++) {
        const a0 = (q * Math.PI) / 2 - 0.16 + t * 0.12;
        const a1 = (q * Math.PI) / 2 + 0.16 + t * 0.12;
        c.strokeStyle = `rgba(${secRgb}, ${0.5 + amp * 0.35})`;
        c.lineWidth = 2.0;
        c.beginPath();
        c.arc(cx, cy, baseR * 0.96, a0, a1);
        c.stroke();
      }

      // Tilted 3D orbital latitude/longitude rings
      for (let i = 0; i < 3; i++) {
        const rot = t * 0.36 + (i * Math.PI) / 3;
        const rx = baseR * 0.78;
        const ry = baseR * (0.22 + 0.12 * Math.sin(t * 0.9 + i));
        c.strokeStyle = `rgba(${rgb}, ${withCoreNucleus ? 0.28 + amp * 0.28 : 0.18 + amp * 0.22})`;
        c.lineWidth = 1;
        c.beginPath();
        c.ellipse(cx, cy, rx, Math.abs(ry) + 5, rot * 0.55, 0, Math.PI * 2);
        c.stroke();
      }

      // Perimeter radial acoustic spectrum ticks
      const tickCount = 36;
      for (let i = 0; i < tickCount; i++) {
        const a = (i / tickCount) * Math.PI * 2 + t * 0.18;
        const wave = Math.sin(t * 6 + i * 0.75) * 0.5 + 0.5;
        const len = 3 + (isLive ? amp * 13 * wave : 2 * wave);
        const r1 = baseR * (withCoreNucleus ? 0.48 : 0.74);
        const r2 = r1 + len;
        c.strokeStyle = `rgba(${secRgb}, ${0.38 + amp * 0.55})`;
        c.lineWidth = 1.4;
        c.beginPath();
        c.moveTo(cx + Math.cos(a) * r1, cy + Math.sin(a) * r1);
        c.lineTo(cx + Math.cos(a) * r2, cy + Math.sin(a) * r2);
        c.stroke();
      }

      // 28 Orbital motes
      for (const m of MOTES) {
        const angle = m.angle + t * m.speed * (1 + amp * 0.7);
        const mx = cx + Math.cos(angle) * baseR * m.radius;
        const my = cy + Math.sin(angle) * baseR * m.radius * Math.cos(m.tilt);
        c.fillStyle = `rgba(${secRgb}, ${0.42 + amp * 0.45})`;
        c.beginPath();
        c.arc(mx, my, m.size, 0, Math.PI * 2);
        c.fill();
      }

      if (withCoreNucleus) {
        // Arc Reactor triangular / radial core ring
        const coreR = baseR * (0.24 + amp * 0.08);
        c.fillStyle = `rgba(${secRgb}, ${0.26 + amp * 0.48})`;
        c.beginPath();
        c.arc(cx, cy, coreR, 0, Math.PI * 2);
        c.fill();

        c.strokeStyle = secondaryHex;
        c.lineWidth = 1.8;
        c.beginPath();
        c.arc(cx, cy, coreR + 3, 0, Math.PI * 2);
        c.stroke();

        // 10 Arc Reactor coil segments
        for (let k = 0; k < 10; k++) {
          const sa = (k / 10) * Math.PI * 2 + t * 0.3;
          c.strokeStyle = primaryHex;
          c.lineWidth = 2.4;
          c.beginPath();
          c.arc(cx, cy, coreR + 8, sa, sa + 0.35);
          c.stroke();
        }
      }
    }

    function drawHoloFace(
      c: CanvasRenderingContext2D,
      cx: number,
      cy: number,
      scale: number,
      t: number,
      mic: number,
      spk: number,
      isLive: boolean,
      transcript: string,
      rgb: string,
      secRgb: string,
      secondaryHex: string,
      withCollarReactor: boolean,
    ) {
      c.save();
      c.translate(cx, cy);
      c.scale(scale, scale);

      const listening = isLive && spk <= 0.05;
      const browLift = listening ? -2.4 : 0;
      const blinkCycle = t % 3.8;
      const blinkOpen = blinkCycle > 3.62 ? 0.14 : 1.0;

      const viseme =
        spk > 0.04
          ? sampleTranscriptViseme(transcript, t, spk)
          : { openness: mic * 0.25, width: 0, closure: 0 };

      const amp = Math.max(mic, spk);

      // Cranium & futuristic angular faceplate
      c.strokeStyle = `rgba(${secRgb}, ${0.78 + amp * 0.22})`;
      c.fillStyle = `rgba(${rgb}, 0.05)`;
      c.lineWidth = 1.5;
      c.beginPath();
      c.moveTo(0, -52);
      c.bezierCurveTo(36, -50, 44, -14, 36, 17);
      c.lineTo(23, 42);
      c.lineTo(0, 53);
      c.lineTo(-23, 42);
      c.lineTo(-36, 17);
      c.bezierCurveTo(-44, -14, -36, -50, 0, -52);
      c.fill();
      c.stroke();

      // Crown & forehead neural grid lines
      c.strokeStyle = `rgba(${rgb}, 0.34)`;
      c.lineWidth = 0.95;
      c.beginPath();
      c.moveTo(0, -52);
      c.lineTo(0, -24);
      c.moveTo(-24, -36);
      c.lineTo(0, -28);
      c.lineTo(24, -36);
      c.moveTo(-36, -6);
      c.lineTo(-19, 13);
      c.lineTo(0, 19);
      c.lineTo(19, 13);
      c.lineTo(36, -6);
      c.moveTo(-29, 24);
      c.lineTo(-14, 31);
      c.moveTo(29, 24);
      c.lineTo(14, 31);
      c.stroke();

      // Temple telemetry brackets
      c.strokeStyle = `rgba(${secRgb}, 0.55)`;
      c.lineWidth = 1.2;
      for (const side of [-1, 1]) {
        c.beginPath();
        c.moveTo(side * 41, -14);
        c.lineTo(side * 46, -14);
        c.lineTo(side * 46, 8);
        c.lineTo(side * 41, 8);
        c.stroke();
      }

      // Eyebrows
      c.strokeStyle = `rgba(${secRgb}, 0.88)`;
      c.lineWidth = 1.55;
      for (const side of [-1, 1]) {
        c.beginPath();
        c.moveTo(side * 8, -18 + browLift);
        c.quadraticCurveTo(side * 18, -24 + browLift, side * 28, -17 + browLift);
        c.stroke();
      }

      // Eyes + holographic iris reticle
      const eyeH = 4.6 * blinkOpen;
      for (const side of [-1, 1]) {
        const ex = side * 16.5;
        const ey = -9;
        c.strokeStyle = secondaryHex;
        c.lineWidth = 1.35;
        c.beginPath();
        c.ellipse(ex, ey, 7.4, Math.max(0.9, eyeH), 0, 0, Math.PI * 2);
        c.stroke();
        if (blinkOpen > 0.4) {
          c.fillStyle = `rgba(${secRgb}, 0.9)`;
          c.beginPath();
          c.arc(ex, ey, 2.0, 0, Math.PI * 2);
          c.fill();
          c.strokeStyle = `rgba(${rgb}, 0.5)`;
          c.lineWidth = 0.8;
          c.beginPath();
          c.arc(ex, ey, 3.6, 0, Math.PI * 2);
          c.stroke();
        }
      }

      // Nose bridge
      c.strokeStyle = `rgba(${rgb}, 0.62)`;
      c.lineWidth = 1.1;
      c.beginPath();
      c.moveTo(0, -12);
      c.lineTo(-4, 9);
      c.lineTo(0, 11.5);
      c.lineTo(4, 9);
      c.stroke();

      // Viseme-driven articulated mouth + jaw
      const mouthY = 26 + viseme.openness * 2.5;
      const mouthW = 14.5 + viseme.width * 4.8;
      const mouthH = Math.max(1.1, viseme.openness * 10.5 * (1 - viseme.closure * 0.82));
      c.strokeStyle = secondaryHex;
      c.fillStyle = `rgba(${rgb}, ${0.22 + viseme.openness * 0.48})`;
      c.lineWidth = viseme.closure > 0.6 ? 2.0 : 1.45;
      c.beginPath();
      c.ellipse(0, mouthY, Math.max(7, mouthW), mouthH, 0, 0, Math.PI * 2);
      c.fill();
      c.stroke();

      // Embedded miniature Arc Reactor core medallion beneath jawline when merged
      if (withCollarReactor) {
        const ry = 67;
        const rr = 11.5 + amp * 3.2;
        c.fillStyle = `rgba(${secRgb}, ${0.28 + amp * 0.45})`;
        c.beginPath();
        c.arc(0, ry, rr * 0.62, 0, Math.PI * 2);
        c.fill();

        c.strokeStyle = secondaryHex;
        c.lineWidth = 1.4;
        c.beginPath();
        c.arc(0, ry, rr, 0, Math.PI * 2);
        c.stroke();

        for (let k = 0; k < 8; k++) {
          const sa = (k / 8) * Math.PI * 2 + t * 0.7;
          c.strokeStyle = `rgba(${secRgb}, 0.85)`;
          c.lineWidth = 1.8;
          c.beginPath();
          c.arc(0, ry, rr + 3.5, sa, sa + 0.42);
          c.stroke();
        }
      }

      // Holographic sweep scanline
      c.fillStyle = `rgba(${rgb}, 0.1)`;
      for (let y = -50; y <= 55; y += 7) {
        c.fillRect(-38, y + ((t * 14) % 7), 76, 0.75);
      }

      c.restore();
    }

    function drawFrame(nowMs: number) {
      if (disposed || !canvas || !ctx) return;

      if (typeof document !== 'undefined' && document.visibilityState === 'hidden') {
        rafId = window.requestAnimationFrame(drawFrame);
        return;
      }

      const tier = getTier();
      const targetIntervalMs = tier === 'lite' ? 42 : tier === 'balanced' ? 24 : 16;
      if (!reducedMotion && lastDrawMs > 0 && nowMs - lastDrawMs < targetIntervalMs) {
        rafId = window.requestAnimationFrame(drawFrame);
        return;
      }
      lastDrawMs = nowMs;

      const {
        mode: activeMode,
        size: activeSize,
        accent: activeAccent,
        voiceStatus: vStatus,
        micLevel: mic,
        speakerLevel: spk,
        liveOutputTranscript: transcript,
      } = propsRef.current;

      const maxDpr = tier === 'lite' ? 1.25 : 2;
      const dpr = Math.min(maxDpr, window.devicePixelRatio || 1);
      const cssSize = activeSize === 'hero' ? 348 : 152;
      const targetW = Math.round(cssSize * dpr);
      const targetH = Math.round(cssSize * dpr);
      if (canvas.width !== targetW || canvas.height !== targetH) {
        canvas.width = targetW;
        canvas.height = targetH;
      }

      ctx.save();
      ctx.scale(dpr, dpr);
      ctx.clearRect(0, 0, cssSize, cssSize);

      const cx = cssSize / 2;
      const cy = cssSize / 2;
      const t = reducedMotion ? 0 : (nowMs - startMs) / 1000;
      const rgb = hexToRgb(activeAccent.primaryHex);
      const secRgb = hexToRgb(activeAccent.secondaryHex);
      const amp = Math.max(mic, spk);
      const isLive = vStatus === 'live';

      // Atmospheric radial energy field
      const halo = ctx.createRadialGradient(cx, cy, 8, cx, cy, cssSize * 0.48);
      halo.addColorStop(0, `rgba(${rgb}, ${0.16 + amp * 0.24})`);
      halo.addColorStop(0.65, `rgba(${rgb}, 0.04)`);
      halo.addColorStop(1, 'rgba(7, 11, 18, 0)');
      ctx.fillStyle = halo;
      ctx.beginPath();
      ctx.arc(cx, cy, cssSize * 0.48, 0, Math.PI * 2);
      ctx.fill();

      const scaleFactor = activeSize === 'hero' ? 1.85 : 0.94;
      const reactorR = activeSize === 'hero' ? 148 : 56;

      if (activeMode === 'merged') {
        drawReactorLayers(
          ctx,
          cx,
          cy,
          reactorR,
          t,
          amp,
          isLive,
          rgb,
          secRgb,
          activeAccent.primaryHex,
          activeAccent.secondaryHex,
          false,
        );
        drawHoloFace(
          ctx,
          cx,
          cy - (activeSize === 'hero' ? 14 : 6),
          scaleFactor * 0.88,
          t,
          mic,
          spk,
          isLive,
          transcript,
          rgb,
          secRgb,
          activeAccent.secondaryHex,
          true,
        );
      } else if (activeMode === 'reactor') {
        drawReactorLayers(
          ctx,
          cx,
          cy,
          reactorR,
          t,
          amp,
          isLive,
          rgb,
          secRgb,
          activeAccent.primaryHex,
          activeAccent.secondaryHex,
          true,
        );
      } else {
        ctx.strokeStyle = `rgba(${rgb}, 0.28)`;
        ctx.lineWidth = 1.1;
        ctx.beginPath();
        ctx.arc(cx, cy, reactorR * 0.92, 0, Math.PI * 2);
        ctx.stroke();

        drawHoloFace(
          ctx,
          cx,
          cy,
          scaleFactor,
          t,
          mic,
          spk,
          isLive,
          transcript,
          rgb,
          secRgb,
          activeAccent.secondaryHex,
          false,
        );
      }

      ctx.restore();
      if (!reducedMotion) {
        rafId = window.requestAnimationFrame(drawFrame);
      }
    }

    rafId = window.requestAnimationFrame(drawFrame);
    return () => {
      disposed = true;
      if (rafId) window.cancelAnimationFrame(rafId);
    };
  }, []);

  const sizeClasses =
    size === 'hero'
      ? 'w-[250px] h-[250px] sm:w-[310px] sm:h-[310px] lg:w-[348px] lg:h-[348px]'
      : 'w-[116px] h-[116px] sm:w-[132px] sm:h-[132px]';

  const label =
    mode === 'merged'
      ? 'JARVIS Merged Holographic Avatar and Arc Reactor Core'
      : mode === 'reactor'
        ? 'JARVIS Arc Reactor Core telemetry visualizer'
        : 'JARVIS Holographic Viseme Avatar';

  return (
    <canvas
      ref={canvasRef}
      width={size === 'hero' ? 348 : 152}
      height={size === 'hero' ? 348 : 152}
      data-testid={size === 'hero' ? 'mark57-hero-holo-canvas' : 'mark57-holo-canvas'}
      aria-label={label}
      className={`${sizeClasses} rounded-xl border border-slate-800/90 bg-[#070b12] shrink-0`}
    />
  );
}
