import { FormEvent, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Camera,
  ClipboardPaste,
  Columns2,
  ExternalLink,
  Eye,
  EyeOff,
  Radio,
  RefreshCw,
} from 'lucide-react';
import { VoiceStatus } from '../hooks/useJarvisVoice';
import {
  buildTradingViewEmbedUrl,
  getCorrelatedSmtSymbol,
  normalizeTradingViewSymbol,
  TV_SYMBOL_PRESETS,
  TV_TIMEFRAMES,
  TvTimeframeOption,
} from '../lib/ictDexter';
import { LiveMtfPairResponse, renderLiveFeedChartImage } from '../lib/liveChartRenderer';

export interface CapturedChartFrame {
  timeframe: string;
  mimeType: string;
  dataBase64: string;
  previewUrl: string;
  capturedAtNy?: string;
  source?: 'live_feed' | 'screen_capture' | 'clipboard' | 'upload';
}

interface TradingViewChartPanelProps {
  symbol: string;
  onSymbolChange: (nextSymbol: string) => void;
  correlatedSymbol: string;
  onCorrelatedSymbolChange: (nextSymbol: string) => void;
  activeTf: TvTimeframeOption;
  onTimeframeChange: (nextTf: TvTimeframeOption) => void;
  showSmtChart: boolean;
  onToggleSmtChart: (next: boolean) => void;
  nyTime: string;
  liveFeedVisionEnabled: boolean;
  onToggleLiveFeedVision: (next: boolean) => void;
  onFrameCaptured: (frame: CapturedChartFrame) => void;
  onFeedSnapshotUpdated?: (snapshot: LiveMtfPairResponse) => void;
  voiceStatus: VoiceStatus;
  onSendLiveVisionFrame?: (
    dataBase64: string,
    mimeType: string,
    options?: { contextNote?: string; announce?: boolean },
  ) => boolean;
}

function checkDisplayCaptureAllowed(): boolean {
  if (typeof navigator === 'undefined' || !navigator.mediaDevices?.getDisplayMedia) {
    return false;
  }
  const docWithPolicy = document as Document & {
    permissionsPolicy?: { allowsFeature?: (feature: string) => boolean };
    featurePolicy?: { allowsFeature?: (feature: string) => boolean };
  };
  const policy = docWithPolicy.permissionsPolicy ?? docWithPolicy.featurePolicy;
  if (policy?.allowsFeature) {
    return Boolean(policy.allowsFeature('display-capture'));
  }
  return window.self === window.top;
}

export function TradingViewChartPanel({
  symbol,
  onSymbolChange,
  correlatedSymbol,
  onCorrelatedSymbolChange,
  activeTf,
  onTimeframeChange,
  showSmtChart,
  onToggleSmtChart,
  nyTime,
  liveFeedVisionEnabled,
  onToggleLiveFeedVision,
  onFrameCaptured,
  onFeedSnapshotUpdated,
  voiceStatus,
  onSendLiveVisionFrame,
}: TradingViewChartPanelProps) {
  const [tickerInput, setTickerInput] = useState(symbol);
  const [smtInput, setSmtInput] = useState(correlatedSymbol);
  const [reloadNonce, setReloadNonce] = useState(0);

  // Feed-based vision state (works inside any iframe, zero permissions-policy restrictions)
  const [feedCapturing, setFeedCapturing] = useState(false);
  const [lastSnapshot, setLastSnapshot] = useState<LiveMtfPairResponse | null>(null);

  // Optional raw screen/tab capture state (only enabled when browser permissions policy permits)
  const [displayCaptureSupported] = useState(() => checkDisplayCaptureAllowed());
  const [screenVisionActive, setScreenVisionActive] = useState(false);
  const [visionStatusNote, setVisionStatusNote] = useState<string | null>(null);
  const [visionWarning, setVisionWarning] = useState<string | null>(null);

  const chartAreaRef = useRef<HTMLDivElement | null>(null);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);

  useEffect(() => {
    setTickerInput(symbol);
  }, [symbol]);

  useEffect(() => {
    setSmtInput(correlatedSymbol);
  }, [correlatedSymbol]);

  const stopScreenVisionStream = useCallback(() => {
    if (streamRef.current) {
      for (const track of streamRef.current.getTracks()) {
        track.stop();
      }
      streamRef.current = null;
    }
    if (videoRef.current) {
      videoRef.current.srcObject = null;
    }
    setScreenVisionActive(false);
  }, []);

  useEffect(() => {
    return () => {
      stopScreenVisionStream();
    };
  }, [stopScreenVisionStream]);

  const primaryEmbedUrl = useMemo(() => {
    const base = buildTradingViewEmbedUrl({
      symbol,
      interval: activeTf.tvInterval,
      theme: 'dark',
      timezone: 'America/New_York',
      hideSideToolbar: false,
    });
    return reloadNonce > 0 ? `${base}&_r=${reloadNonce}` : base;
  }, [symbol, activeTf.tvInterval, reloadNonce]);

  const smtEmbedUrl = useMemo(() => {
    const base = buildTradingViewEmbedUrl({
      symbol: correlatedSymbol,
      interval: activeTf.tvInterval,
      theme: 'dark',
      timezone: 'America/New_York',
      hideSideToolbar: true,
    });
    return reloadNonce > 0 ? `${base}&_r=${reloadNonce}` : base;
  }, [correlatedSymbol, activeTf.tvInterval, reloadNonce]);

  const captureViaLiveFeed = useCallback(
    async (targetTfSlot: string, announceToVoice = false) => {
      setFeedCapturing(true);
      setVisionWarning(null);
      try {
        const qs = new URLSearchParams({
          symbol: normalizeTradingViewSymbol(symbol),
          tf: targetTfSlot,
          correlated: normalizeTradingViewSymbol(correlatedSymbol),
        });
        const resp = await fetch(`/api/ict/live-candles?${qs.toString()}`);
        const snap = (await resp.json()) as LiveMtfPairResponse;
        setLastSnapshot(snap);
        onFeedSnapshotUpdated?.(snap);

        if (!snap.primary?.ok || snap.primary.candles.length === 0) {
          setVisionWarning(
            snap.primary?.error ??
              `Live candle feed unavailable for ${symbol} (${targetTfSlot}). Paste a TradingView snapshot (Ctrl+V) or attach an image.`,
          );
          return false;
        }

        const rendered = renderLiveFeedChartImage(snap, showSmtChart || Boolean(snap.correlated?.ok));
        if (!rendered) return false;

        onFrameCaptured({
          timeframe: targetTfSlot,
          mimeType: rendered.mimeType,
          dataBase64: rendered.dataBase64,
          previewUrl: rendered.previewUrl,
          capturedAtNy: snap.nyTime || nyTime,
          source: 'live_feed',
        });

        const metrics = snap.primary.metrics;
        const metricLine = metrics
          ? `Close=${metrics.lastClose} | Range=[${metrics.rangeLow}..${metrics.rangeHigh}] | EQ=${metrics.equilibrium50} (${metrics.zoneLabel})`
          : '';
        const sweepLine = snap.primary.latestSweep
          ? `Sweep=${snap.primary.latestSweep.kind}@${snap.primary.latestSweep.sweptLevel}`
          : '';
        const fvgLine = snap.primary.latestFvg
          ? `FVG=${snap.primary.latestFvg.direction}[${snap.primary.latestFvg.low}-${snap.primary.latestFvg.high}]`
          : '';

        if (voiceStatus === 'live' && onSendLiveVisionFrame) {
          onSendLiveVisionFrame(rendered.dataBase64, rendered.mimeType, {
            contextNote: `[Live Chart Vision | ${snap.primary.tvSymbol} | TF=${targetTfSlot} | NY=${snap.nyTime} (${snap.killzone}) | ${metricLine} ${sweepLine} ${fvgLine} | ${snap.smtComparisonSummary}]${
              announceToVoice
                ? ' Analyze this timeframe for our top-down walkthrough. Only finalize entry execution once we reach 1M.'
                : ''
            }`,
            announce: announceToVoice,
          });
        }

        setVisionStatusNote(
          `JARVIS read ${snap.primary.tvSymbol} (${targetTfSlot}) via live ${snap.primary.source.toUpperCase()} feed${
            metrics ? ` · Last ${metrics.lastClose} (${metrics.zoneLabel})` : ''
          }${voiceStatus === 'live' ? ' & streamed to Voice' : ''}.`,
        );
        return true;
      } catch (err) {
        setVisionWarning(
          err instanceof Error ? err.message : 'Unable to capture live OHLC feed snapshot.',
        );
        return false;
      } finally {
        setFeedCapturing(false);
      }
    },
    [
      correlatedSymbol,
      nyTime,
      onFeedSnapshotUpdated,
      onFrameCaptured,
      onSendLiveVisionFrame,
      showSmtChart,
      symbol,
      voiceStatus,
    ],
  );

  // Capture raw pixel frame when optional screen-vision is active
  const captureFromVideoStream = useCallback(
    (tfSlot: string, announceToVoice = false) => {
      const video = videoRef.current;
      if (!video || !streamRef.current || video.videoWidth === 0 || video.videoHeight === 0) {
        return false;
      }

      const canvas = document.createElement('canvas');
      const vW = video.videoWidth;
      const vH = video.videoHeight;

      let sx = 0;
      let sy = 0;
      let sw = vW;
      let sh = vH;
      const rect = chartAreaRef.current?.getBoundingClientRect();
      if (rect && window.innerWidth > 0 && window.innerHeight > 0) {
        const scaleX = vW / window.innerWidth;
        const scaleY = vH / window.innerHeight;
        const candX = Math.max(0, Math.floor(rect.left * scaleX));
        const candY = Math.max(0, Math.floor(rect.top * scaleY));
        const candW = Math.min(vW - candX, Math.floor(rect.width * scaleX));
        const candH = Math.min(vH - candY, Math.floor(rect.height * scaleY));
        if (candW >= 320 && candH >= 200) {
          sx = candX;
          sy = candY;
          sw = candW;
          sh = candH;
        }
      }

      const maxWidth = 1366;
      const scaleOut = sw > maxWidth ? maxWidth / sw : 1;
      canvas.width = Math.round(sw * scaleOut);
      canvas.height = Math.round(sh * scaleOut);
      const ctx = canvas.getContext('2d');
      if (!ctx) return false;
      ctx.drawImage(video, sx, sy, sw, sh, 0, 0, canvas.width, canvas.height);

      const dataUrl = canvas.toDataURL('image/jpeg', 0.88);
      const commaIdx = dataUrl.indexOf(',');
      const dataBase64 = commaIdx >= 0 ? dataUrl.slice(commaIdx + 1) : dataUrl;

      onFrameCaptured({
        timeframe: tfSlot,
        mimeType: 'image/jpeg',
        dataBase64,
        previewUrl: dataUrl,
        capturedAtNy: nyTime,
        source: 'screen_capture',
      });

      if (voiceStatus === 'live' && onSendLiveVisionFrame) {
        onSendLiveVisionFrame(dataBase64, 'image/jpeg', {
          contextNote: `[Screen Capture Frame | Primary=${symbol}${
            showSmtChart ? ` | Correlated SMT=${correlatedSymbol}` : ''
          } | Timeframe=${tfSlot} | NY=${nyTime}]`,
          announce: announceToVoice,
        });
      }
      setVisionStatusNote(`Captured screen pixel frame for ${symbol} (${tfSlot}).`);
      return true;
    },
    [
      correlatedSymbol,
      nyTime,
      onFrameCaptured,
      onSendLiveVisionFrame,
      showSmtChart,
      symbol,
      voiceStatus,
    ],
  );

  async function handleStartScreenVision() {
    setVisionWarning(null);
    if (!displayCaptureSupported) {
      onToggleLiveFeedVision(true);
      await captureViaLiveFeed(activeTf.slotName, false);
      return;
    }

    try {
      const displayConstraints = {
        video: { frameRate: { ideal: 5, max: 15 } },
        audio: false,
        preferCurrentTab: true,
      } as MediaStreamConstraints & { preferCurrentTab?: boolean };
      const stream = await navigator.mediaDevices.getDisplayMedia(displayConstraints);
      streamRef.current = stream;
      const [track] = stream.getVideoTracks();
      if (track) {
        track.onended = () => stopScreenVisionStream();
      }
      if (videoRef.current) {
        videoRef.current.srcObject = stream;
        await videoRef.current.play();
      }
      setScreenVisionActive(true);
      setVisionStatusNote('Tab pixel vision linked alongside In-App Live Feed Vision.');
    } catch {
      stopScreenVisionStream();
      onToggleLiveFeedVision(true);
      await captureViaLiveFeed(activeTf.slotName, false);
    }
  }

  // Global Ctrl+V / paste handler for TradingView snapshots (Alt+S -> Copy Image)
  useEffect(() => {
    function handleWindowPaste(ev: ClipboardEvent) {
      const items = ev.clipboardData?.items;
      if (!items) return;
      for (let i = 0; i < items.length; i++) {
        const item = items[i];
        if (item.type.startsWith('image/')) {
          const blob = item.getAsFile();
          if (!blob) continue;
          const reader = new FileReader();
          reader.onload = () => {
            const dataUrl = String(reader.result ?? '');
            const commaIdx = dataUrl.indexOf(',');
            const dataBase64 = commaIdx >= 0 ? dataUrl.slice(commaIdx + 1) : dataUrl;
            const mimeType = item.type || 'image/png';
            onFrameCaptured({
              timeframe: activeTf.slotName,
              mimeType,
              dataBase64,
              previewUrl: dataUrl,
              capturedAtNy: nyTime,
              source: 'clipboard',
            });
            if (voiceStatus === 'live' && onSendLiveVisionFrame) {
              onSendLiveVisionFrame(dataBase64, mimeType, {
                contextNote: `[Pasted TradingView Snapshot | Primary=${symbol} | Timeframe=${activeTf.slotName} | NY=${nyTime}]`,
                announce: false,
              });
            }
            setVisionStatusNote(`Pasted ${activeTf.slotName} snapshot into JARVIS chart stack.`);
          };
          reader.readAsDataURL(blob);
          break;
        }
      }
    }

    window.addEventListener('paste', handleWindowPaste);
    return () => window.removeEventListener('paste', handleWindowPaste);
  }, [activeTf.slotName, nyTime, onFrameCaptured, onSendLiveVisionFrame, symbol, voiceStatus]);

  async function handleClipboardButtonPaste() {
    setVisionWarning(null);
    if (!navigator.clipboard?.read) {
      setVisionStatusNote('Press Ctrl+V / Cmd+V directly after copying a TradingView snapshot.');
      return;
    }
    try {
      const items = await navigator.clipboard.read();
      for (const item of items) {
        const imgType = item.types.find((t) => t.startsWith('image/'));
        if (imgType) {
          const blob = await item.getType(imgType);
          const reader = new FileReader();
          reader.onload = () => {
            const dataUrl = String(reader.result ?? '');
            const commaIdx = dataUrl.indexOf(',');
            const dataBase64 = commaIdx >= 0 ? dataUrl.slice(commaIdx + 1) : dataUrl;
            onFrameCaptured({
              timeframe: activeTf.slotName,
              mimeType: imgType,
              dataBase64,
              previewUrl: dataUrl,
              capturedAtNy: nyTime,
              source: 'clipboard',
            });
            setVisionStatusNote(`Imported clipboard chart into ${activeTf.slotName} slot.`);
          };
          reader.readAsDataURL(blob);
          return;
        }
      }
      setVisionWarning('Clipboard does not contain an image yet.');
    } catch {
      setVisionStatusNote('Press Ctrl+V / Cmd+V after copying a TradingView snapshot (Alt+S -> Copy Image).');
    }
  }

  function handleApplySymbol(e: FormEvent) {
    e.preventDefault();
    const norm = normalizeTradingViewSymbol(tickerInput);
    onSymbolChange(norm);
    onCorrelatedSymbolChange(getCorrelatedSmtSymbol(norm));
  }

  function handleSelectPreset(nextSym: string) {
    const norm = normalizeTradingViewSymbol(nextSym);
    onSymbolChange(norm);
    onCorrelatedSymbolChange(getCorrelatedSmtSymbol(norm));
  }

  function handleTimeframeClick(tf: TvTimeframeOption) {
    onTimeframeChange(tf);
    if (screenVisionActive) {
      window.setTimeout(() => {
        captureFromVideoStream(tf.slotName, false);
      }, 1150);
    }
  }

  function handleApplySmtSymbol(e: FormEvent) {
    e.preventDefault();
    onCorrelatedSymbolChange(normalizeTradingViewSymbol(smtInput));
  }

  return (
    <section className="rounded-lg bg-[#0d1421] border border-cyan-500/25 overflow-hidden">
      {/* Top Toolbar: TradingView Ticker + Quick Presets + SMT Toggle */}
      <div className="px-4 py-3 border-b border-slate-800/90 flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-xs font-semibold uppercase tracking-wider text-cyan-300 font-mono">
            TradingView Live Desk
          </span>

          <form onSubmit={handleApplySymbol} className="flex items-center gap-1.5">
            <label htmlFor="tv-symbol-input" className="sr-only">
              TradingView Symbol
            </label>
            <input
              id="tv-symbol-input"
              type="text"
              value={tickerInput}
              onChange={(e) => setTickerInput(e.target.value)}
              placeholder="CAPITALCOM:US100 or FX:EURUSD"
              className="w-44 bg-[#070b12] border border-slate-700 rounded-md px-2.5 py-1 text-xs font-mono text-slate-100 focus:outline-none focus:border-cyan-400"
            />
            <button
              type="submit"
              className="px-2.5 py-1 rounded-md text-xs font-medium bg-cyan-500/15 text-cyan-200 border border-cyan-500/40 hover:bg-cyan-500/25 cursor-pointer"
            >
              Load Chart
            </button>
          </form>

          <div className="flex flex-wrap items-center gap-1">
            {TV_SYMBOL_PRESETS.map((preset) => {
              const active = normalizeTradingViewSymbol(symbol) === preset.symbol;
              return (
                <button
                  key={preset.symbol}
                  type="button"
                  onClick={() => handleSelectPreset(preset.symbol)}
                  className={`px-2 py-1 rounded text-[11px] font-mono border cursor-pointer transition-colors ${
                    active
                      ? 'bg-cyan-500/20 text-cyan-200 border-cyan-400/50'
                      : 'bg-[#070b12] text-slate-400 border-slate-800 hover:text-slate-200 hover:border-slate-700'
                  }`}
                >
                  {preset.label}
                </button>
              );
            })}
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => onToggleSmtChart(!showSmtChart)}
            className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md text-xs font-medium border cursor-pointer ${
              showSmtChart
                ? 'bg-amber-500/15 text-amber-200 border-amber-500/45'
                : 'bg-[#070b12] text-slate-300 border-slate-700 hover:border-slate-600'
            }`}
          >
            <Columns2 className="w-3.5 h-3.5" aria-hidden="true" />
            {showSmtChart ? 'Hide SMT Pair' : 'SMT Split View'}
          </button>

          <button
            type="button"
            aria-label="Reload TradingView chart"
            onClick={() => setReloadNonce((n) => n + 1)}
            className="p-1.5 rounded-md bg-[#070b12] border border-slate-700 text-slate-300 hover:text-cyan-200 hover:border-slate-600 cursor-pointer"
          >
            <RefreshCw className="w-3.5 h-3.5" aria-hidden="true" />
          </button>

          <a
            href={`https://www.tradingview.com/chart/?symbol=${encodeURIComponent(
              normalizeTradingViewSymbol(symbol),
            )}`}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md text-xs font-mono bg-[#070b12] border border-slate-700 text-slate-300 hover:text-cyan-200 hover:border-cyan-500/40"
          >
            TV Full
            <ExternalLink className="w-3 h-3" aria-hidden="true" />
          </a>
        </div>
      </div>

      {/* Timeframe Strip + Zero-Permission In-App Live Feed Vision Controls */}
      <div className="px-4 py-2.5 bg-[#0a101b] border-b border-slate-800/80 flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-1" role="group" aria-label="Chart Timeframes">
          <span className="text-[11px] font-mono text-slate-400 mr-1.5">TF:</span>
          {TV_TIMEFRAMES.map((tf) => {
            const isCurrent = activeTf.tvInterval === tf.tvInterval;
            return (
              <button
                key={tf.tvInterval}
                type="button"
                aria-pressed={isCurrent}
                onClick={() => handleTimeframeClick(tf)}
                className={`px-2.5 py-1 rounded text-xs font-mono border cursor-pointer transition-colors ${
                  isCurrent
                    ? 'bg-sky-500/20 text-sky-200 border-sky-400/55 font-semibold'
                    : 'bg-[#070b12] text-slate-300 border-slate-800 hover:border-slate-600'
                }`}
              >
                {tf.slotName}
              </button>
            );
          })}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => onToggleLiveFeedVision(!liveFeedVisionEnabled)}
            className={`inline-flex items-center gap-1.5 px-3 py-1 rounded-md text-xs font-medium border cursor-pointer ${
              liveFeedVisionEnabled
                ? 'bg-emerald-500/20 text-emerald-200 border-emerald-500/50'
                : 'bg-[#070b12] text-slate-300 border-slate-700 hover:border-slate-600'
            }`}
          >
            {liveFeedVisionEnabled ? (
              <Eye className="w-3.5 h-3.5 text-emerald-300" aria-hidden="true" />
            ) : (
              <EyeOff className="w-3.5 h-3.5" aria-hidden="true" />
            )}
            {liveFeedVisionEnabled ? 'Live Feed Vision: ON' : 'Enable Live Chart Vision'}
          </button>

          <button
            type="button"
            disabled={feedCapturing}
            onClick={() =>
              void (screenVisionActive
                ? captureFromVideoStream(activeTf.slotName, false)
                : captureViaLiveFeed(activeTf.slotName, false))
            }
            className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md text-xs font-medium bg-cyan-500/15 text-cyan-200 border border-cyan-500/40 hover:bg-cyan-500/25 disabled:opacity-50 cursor-pointer"
          >
            <Camera className="w-3.5 h-3.5" aria-hidden="true" />
            {feedCapturing ? 'Capturing...' : `Capture ${activeTf.slotName} Frame`}
          </button>

          {voiceStatus === 'live' && (
            <button
              type="button"
              disabled={feedCapturing}
              onClick={() =>
                void (screenVisionActive
                  ? captureFromVideoStream(activeTf.slotName, true)
                  : captureViaLiveFeed(activeTf.slotName, true))
              }
              className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md text-xs font-medium bg-sky-500/20 text-sky-200 border border-sky-400/45 hover:bg-sky-500/30 cursor-pointer"
            >
              <Radio className="w-3.5 h-3.5 animate-pulse" aria-hidden="true" />
              Ask JARVIS About {activeTf.slotName}
            </button>
          )}

          {displayCaptureSupported ? (
            !screenVisionActive ? (
              <button
                type="button"
                onClick={() => void handleStartScreenVision()}
                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md text-xs font-mono bg-[#070b12] text-slate-300 border border-slate-700 hover:border-cyan-500/40 cursor-pointer"
              >
                Tab Pixel Capture
              </button>
            ) : (
              <button
                type="button"
                onClick={stopScreenVisionStream}
                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md text-xs font-mono bg-rose-500/15 text-rose-200 border border-rose-500/40 cursor-pointer"
              >
                Stop Pixel Capture
              </button>
            )
          ) : (
            typeof window !== 'undefined' &&
            window.self !== window.top && (
              <a
                href={window.location.href}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md text-[11px] font-mono bg-[#070b12] text-slate-300 border border-slate-700 hover:text-cyan-200 hover:border-cyan-500/40"
                title="Preview iframe blocks raw browser screen/mic APIs; Live Feed Vision works automatically, or open in a standalone tab for mic & screen pixel capture."
              >
                <ExternalLink className="w-3 h-3" aria-hidden="true" />
                New Tab (Mic/Screen)
              </a>
            )
          )}

          <button
            type="button"
            onClick={() => void handleClipboardButtonPaste()}
            className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md text-xs font-medium bg-[#070b12] text-slate-200 border border-slate-700 hover:border-slate-500 cursor-pointer"
          >
            <ClipboardPaste className="w-3.5 h-3.5 text-cyan-300" aria-hidden="true" />
            Paste
          </button>
        </div>
      </div>

      {/* SMT Correlated Asset Input Bar when split view is active */}
      {showSmtChart && (
        <div className="px-4 py-2 bg-[#070b12] border-b border-slate-800 flex flex-wrap items-center justify-between gap-2 text-xs font-mono">
          <span className="text-amber-300">
            DexterLab SMT Pair: {normalizeTradingViewSymbol(symbol)} vs{' '}
            {normalizeTradingViewSymbol(correlatedSymbol)} ({activeTf.slotName})
          </span>
          <form onSubmit={handleApplySmtSymbol} className="flex items-center gap-1.5">
            <label htmlFor="smt-symbol-input" className="text-slate-400">
              Correlated Ticker:
            </label>
            <input
              id="smt-symbol-input"
              type="text"
              value={smtInput}
              onChange={(e) => setSmtInput(e.target.value)}
              className="w-36 bg-[#0d1421] border border-slate-700 rounded px-2 py-1 text-xs text-slate-100"
            />
            <button
              type="submit"
              className="px-2.5 py-1 rounded bg-amber-500/15 text-amber-200 border border-amber-500/40 hover:bg-amber-500/25 cursor-pointer"
            >
              Pair
            </button>
          </form>
        </div>
      )}

      <video ref={videoRef} muted playsInline className="hidden" aria-hidden="true" />

      {/* Embedded TradingView Charts */}
      <div
        ref={chartAreaRef}
        data-testid="tradingview-chart-container"
        className={`grid gap-px bg-slate-800 ${showSmtChart ? 'grid-cols-1 lg:grid-cols-2' : 'grid-cols-1'}`}
      >
        <div className="relative bg-[#070b12] h-[440px] lg:h-[490px]">
          <iframe
            title={`TradingView Chart — ${normalizeTradingViewSymbol(symbol)} (${activeTf.slotName})`}
            data-testid="tradingview-primary-iframe"
            src={primaryEmbedUrl}
            className="w-full h-full border-0"
            allow="clipboard-write; fullscreen"
          />
        </div>

        {showSmtChart && (
          <div className="relative bg-[#070b12] h-[440px] lg:h-[490px]">
            <iframe
              title={`TradingView SMT Chart — ${normalizeTradingViewSymbol(correlatedSymbol)} (${activeTf.slotName})`}
              data-testid="tradingview-smt-iframe"
              src={smtEmbedUrl}
              className="w-full h-full border-0"
              allow="clipboard-write; fullscreen"
            />
          </div>
        )}
      </div>

      {/* Live Feed Telemetry & Vision Status Strip */}
      {(visionStatusNote || visionWarning || lastSnapshot?.primary?.metrics) && (
        <div className="px-4 py-2 bg-[#070b12] border-t border-slate-800/80 text-xs font-mono flex flex-wrap items-center justify-between gap-2">
          <div className="space-y-0.5">
            {visionWarning && <div className="text-amber-300">{visionWarning}</div>}
            {visionStatusNote && <div className="text-emerald-300">{visionStatusNote}</div>}
          </div>
          {lastSnapshot?.primary?.metrics && (
            <div className="text-slate-400">
              EQ50: <span className="text-cyan-300">{lastSnapshot.primary.metrics.equilibrium50}</span> · High:{' '}
              <span className="text-slate-200">{lastSnapshot.primary.metrics.rangeHigh}</span> · Low:{' '}
              <span className="text-slate-200">{lastSnapshot.primary.metrics.rangeLow}</span>
            </div>
          )}
        </div>
      )}
    </section>
  );
}
