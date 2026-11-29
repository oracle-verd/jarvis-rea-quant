import { ChangeEvent, FormEvent, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowRight,
  Calculator,
  Check,
  CheckCircle2,
  Copy,
  ExternalLink,
  ImagePlus,
  Layers,
  Mic,
  MicOff,
  PhoneOff,
  Play,
  Send,
  Sparkles,
  Trash2,
  TrendingDown,
  TrendingUp,
  Volume2,
} from 'lucide-react';
import { IctVoiceDirective, VoiceLinkMode, VoiceStatus } from '../hooks/useJarvisVoice';
import {
  Bias,
  Candle,
  getCorrelatedSmtSymbol,
  getNextTopDownTimeframe,
  IctSetupAnalysis,
  isTopDownExecutionReady,
  normalizeTradingViewSymbol,
  SAMPLE_EURUSD_BULLISH_CANDLES,
  SAMPLE_NQ_BEARISH_CANDLES,
  TOP_DOWN_SEQUENCE,
  TV_TIMEFRAMES,
  TvTimeframeOption,
} from '../lib/ictDexter';
import { LiveMtfPairResponse, renderLiveFeedChartImage } from '../lib/liveChartRenderer';
import { CapturedChartFrame, TradingViewChartPanel } from './TradingViewChartPanel';

interface UploadedFrame {
  id: string;
  timeframe: string;
  mimeType: string;
  dataBase64: string;
  previewUrl: string;
  capturedAtNy?: string;
}

interface CopilotMessage {
  id: string;
  role: 'user' | 'jarvis';
  timeframe: string;
  text: string;
}

interface IctDexterViewProps {
  nyTime?: string;
  voiceStatus?: VoiceStatus;
  voiceLinkMode?: VoiceLinkMode;
  muted?: boolean;
  onToggleMute?: () => void;
  liveInputTranscript?: string;
  liveOutputTranscript?: string;
  voiceError?: string | null;
  onStartMicVoice?: () => void;
  onStartAudioCoPilot?: () => void;
  onStopVoice?: () => void;
  onSendLiveVoiceText?: (text: string) => boolean;
  onSpeakTextReply?: (text: string) => Promise<void>;
  onSendLiveVisionFrame?: (
    dataBase64: string,
    mimeType: string,
    options?: { contextNote?: string; announce?: boolean },
  ) => boolean;
  ictDirective?: { nonce: number; directive: IctVoiceDirective } | null;
}

const TIMEFRAME_OPTIONS = ['Monthly', 'Weekly', 'Daily', '4H', '1H', '15M', '5M', '1M', '30S'];

export function IctDexterView({
  nyTime = '',
  voiceStatus = 'idle',
  voiceLinkMode = 'off',
  muted = false,
  onToggleMute,
  liveInputTranscript = '',
  liveOutputTranscript = '',
  voiceError = null,
  onStartMicVoice,
  onStartAudioCoPilot,
  onStopVoice,
  onSendLiveVoiceText,
  onSpeakTextReply,
  onSendLiveVisionFrame,
  ictDirective = null,
}: IctDexterViewProps) {
  // TradingView interactive chart + SMT + Live Vision state
  const [tvSymbol, setTvSymbol] = useState('CAPITALCOM:US100');
  const [correlatedSmtSymbol, setCorrelatedSmtSymbol] = useState('CAPITALCOM:US500');
  const [activeTvTf, setActiveTvTf] = useState<TvTimeframeOption>(
    TV_TIMEFRAMES.find((t) => t.slotName === '5M') ?? TV_TIMEFRAMES[6],
  );
  const [showSmtChart, setShowSmtChart] = useState(false);
  const [liveFeedVisionEnabled, setLiveFeedVisionEnabled] = useState(true);
  const [autoNarrateTf, setAutoNarrateTf] = useState(true);
  const [autoScanLoading, setAutoScanLoading] = useState(false);
  const [latestLiveSnap, setLatestLiveSnap] = useState<LiveMtfPairResponse | null>(null);

  // Co-Pilot conversation inside ICT module
  const [copilotInput, setCopilotInput] = useState('');
  const [copilotLoading, setCopilotLoading] = useState(false);
  const [speakCopilotReplies, setSpeakCopilotReplies] = useState(true);
  const [copilotMessages, setCopilotMessages] = useState<CopilotMessage[]>([]);

  // Quantitative OHLC + DexterLab engine state
  const [symbol, setSymbol] = useState('NQ1!');
  const [timeframe, setTimeframe] = useState('5M');
  const [htfBias, setHtfBias] = useState<Bias>('BEARISH');
  const [candles, setCandles] = useState<Candle[]>(SAMPLE_NQ_BEARISH_CANDLES);
  const [anchorHighInput, setAnchorHighInput] = useState('21456.5');
  const [anchorLowInput, setAnchorLowInput] = useState('21380.0');
  const [slBufferInput, setSlBufferInput] = useState('0.5');

  const [analysis, setAnalysis] = useState<IctSetupAnalysis | null>(null);
  const [engineLoading, setEngineLoading] = useState(false);
  const [engineError, setEngineError] = useState<string | null>(null);

  // Multimodal 10-section Master Standard Analysis chart stack state
  const [selectedSlotTf, setSelectedSlotTf] = useState('5M');
  const [frames, setFrames] = useState<UploadedFrame[]>([]);
  const [aiNotes, setAiNotes] = useState('');
  const [aiReport, setAiReport] = useState<string | null>(null);
  const [aiLoading, setAiLoading] = useState(false);
  const [aiError, setAiError] = useState<string | null>(null);
  const [copiedReport, setCopiedReport] = useState(false);

  const framesRef = useRef<UploadedFrame[]>(frames);
  framesRef.current = frames;

  const isM1Ready = useMemo(
    () => isTopDownExecutionReady(frames.map((f) => f.timeframe)),
    [frames],
  );
  const nextTopDownTf = useMemo(
    () => getNextTopDownTimeframe(activeTvTf.slotName),
    [activeTvTf.slotName],
  );

  async function runQuantitativeEngine(
    customCandles = candles,
    customBias = htfBias,
    customHigh = anchorHighInput,
    customLow = anchorLowInput,
    customSymbol = symbol,
    customSlBuffer = slBufferInput,
    customTf = timeframe,
  ) {
    setEngineLoading(true);
    setEngineError(null);
    try {
      const resp = await fetch('/api/ict/analyze-candles', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          candles: customCandles,
          symbol: customSymbol,
          timeframe: customTf,
          htfBias: customBias,
          anchorHigh: customHigh.trim() ? Number(customHigh) : undefined,
          anchorLow: customLow.trim() ? Number(customLow) : undefined,
          slBuffer: Number(customSlBuffer || 0),
          precision: customSymbol.includes('EURUSD') ? 4 : 2,
        }),
      });
      const data = await resp.json();
      if (!resp.ok || !data.ok) {
        setEngineError(data.error ?? 'Failed to run ICT/DexterLab engine.');
        return;
      }
      setAnalysis(data as IctSetupAnalysis);
    } catch (err) {
      setEngineError(err instanceof Error ? err.message : 'Engine request failed.');
    } finally {
      setEngineLoading(false);
    }
  }

  useEffect(() => {
    void runQuantitativeEngine(
      SAMPLE_NQ_BEARISH_CANDLES,
      'BEARISH',
      '21456.5',
      '21380.0',
      'NQ1!',
      '0.5',
      '5M',
    );
    if (liveFeedVisionEnabled) {
      void fetchAndCaptureTf(tvSymbol, correlatedSmtSymbol, activeTvTf.slotName, false);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  function loadPreset(preset: 'NQ' | 'EURUSD') {
    if (preset === 'NQ') {
      setTvSymbol('CAPITALCOM:US100');
      setCorrelatedSmtSymbol('CAPITALCOM:US500');
      setSymbol('NQ1!');
      setTimeframe('5M');
      setHtfBias('BEARISH');
      setCandles(SAMPLE_NQ_BEARISH_CANDLES);
      setAnchorHighInput('21456.5');
      setAnchorLowInput('21380.0');
      setSlBufferInput('0.5');
      void runQuantitativeEngine(
        SAMPLE_NQ_BEARISH_CANDLES,
        'BEARISH',
        '21456.5',
        '21380.0',
        'NQ1!',
        '0.5',
        '5M',
      );
    } else {
      setTvSymbol('FX:EURUSD');
      setCorrelatedSmtSymbol('CAPITALCOM:DXY');
      setSymbol('EURUSD');
      setTimeframe('5M');
      setHtfBias('BULLISH');
      setCandles(SAMPLE_EURUSD_BULLISH_CANDLES);
      setAnchorHighInput('1.0562');
      setAnchorLowInput('1.0512');
      setSlBufferInput('0.0002');
      void runQuantitativeEngine(
        SAMPLE_EURUSD_BULLISH_CANDLES,
        'BULLISH',
        '1.0562',
        '1.0512',
        'EURUSD',
        '0.0002',
        '5M',
      );
    }
  }

  const handleFrameCaptured = useCallback((captured: CapturedChartFrame) => {
    const newFrame: UploadedFrame = {
      id: `${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      timeframe: captured.timeframe,
      mimeType: captured.mimeType,
      dataBase64: captured.dataBase64,
      previewUrl: captured.previewUrl,
      capturedAtNy: captured.capturedAtNy,
    };
    setFrames((prev) => {
      const withoutSameTf = prev.filter((f) => f.timeframe !== captured.timeframe);
      return [...withoutSameTf, newFrame].sort(
        (a, b) => TIMEFRAME_OPTIONS.indexOf(a.timeframe) - TIMEFRAME_OPTIONS.indexOf(b.timeframe),
      );
    });
  }, []);

  const fetchAndCaptureTf = useCallback(
    async (
      targetSym: string,
      targetCorrSym: string,
      tfSlot: string,
      announceVoice: boolean,
    ): Promise<UploadedFrame | null> => {
      try {
        const qs = new URLSearchParams({
          symbol: normalizeTradingViewSymbol(targetSym),
          tf: tfSlot,
          correlated: normalizeTradingViewSymbol(targetCorrSym),
        });
        const resp = await fetch(`/api/ict/live-candles?${qs.toString()}`);
        const snap = (await resp.json()) as LiveMtfPairResponse;
        setLatestLiveSnap(snap);

        if (!snap.primary?.ok || snap.primary.candles.length === 0) {
          return null;
        }

        const rendered = renderLiveFeedChartImage(snap, showSmtChart || Boolean(snap.correlated?.ok));
        if (!rendered) return null;

        const captured: UploadedFrame = {
          id: `${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
          timeframe: tfSlot,
          mimeType: rendered.mimeType,
          dataBase64: rendered.dataBase64,
          previewUrl: rendered.previewUrl,
          capturedAtNy: snap.nyTime || nyTime,
        };
        handleFrameCaptured(captured);

        if (voiceStatus === 'live' && onSendLiveVisionFrame) {
          const m = snap.primary.metrics;
          const isFinalM1 = tfSlot.toUpperCase() === '1M';
          onSendLiveVisionFrame(rendered.dataBase64, rendered.mimeType, {
            contextNote: `[Top-Down Step: ${tfSlot} | ${snap.primary.tvSymbol} | NY=${snap.nyTime} (${snap.killzone}) | Close=${m?.lastClose ?? 'n/a'} | EQ50=${m?.equilibrium50 ?? 'n/a'} (${m?.zoneLabel ?? 'n/a'}) | ${snap.smtComparisonSummary}] ${
              isFinalM1
                ? 'We have reached 1M. Summarize what to do now: POI, Entry, Hard Stop Loss, TP1/TP2/TP3, R:R, or NO_TRADE_WAIT.'
                : `Briefly read ${tfSlot} structure, liquidity, PD arrays, and what to watch as we drop to the next lower timeframe.`
            }`,
            announce: announceVoice,
          });
        }
        return captured;
      } catch {
        return null;
      }
    },
    [handleFrameCaptured, nyTime, onSendLiveVisionFrame, showSmtChart, voiceStatus],
  );

  const handleTvSymbolChange = useCallback(
    (nextSym: string) => {
      const normalized = normalizeTradingViewSymbol(nextSym);
      const nextCorr = getCorrelatedSmtSymbol(normalized);
      setTvSymbol(normalized);
      setCorrelatedSmtSymbol(nextCorr);
      const shortName = normalized.split(':')[1] ?? normalized;
      setSymbol(shortName);
      if (liveFeedVisionEnabled) {
        void fetchAndCaptureTf(normalized, nextCorr, activeTvTf.slotName, false);
      }
    },
    [activeTvTf.slotName, fetchAndCaptureTf, liveFeedVisionEnabled],
  );

  const handleTvTimeframeChange = useCallback(
    (nextTf: TvTimeframeOption, announceOverride?: boolean) => {
      setActiveTvTf(nextTf);
      setSelectedSlotTf(nextTf.slotName);
      if (liveFeedVisionEnabled) {
        const shouldAnnounce =
          typeof announceOverride === 'boolean' ? announceOverride : autoNarrateTf && voiceStatus === 'live';
        void fetchAndCaptureTf(tvSymbol, correlatedSmtSymbol, nextTf.slotName, shouldAnnounce);
      }
    },
    [autoNarrateTf, correlatedSmtSymbol, fetchAndCaptureTf, liveFeedVisionEnabled, tvSymbol, voiceStatus],
  );

  async function handleAddChartImage(e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      const result = String(reader.result ?? '');
      const commaIdx = result.indexOf(',');
      const dataBase64 = commaIdx >= 0 ? result.slice(commaIdx + 1) : result;
      handleFrameCaptured({
        timeframe: selectedSlotTf,
        mimeType: file.type || 'image/png',
        dataBase64,
        previewUrl: result,
        capturedAtNy: nyTime || undefined,
      });
    };
    reader.readAsDataURL(file);
    e.target.value = '';
  }

  const handleAnalyzeChartStack = useCallback(
    async (explicitFrames?: UploadedFrame[]) => {
      const sourceFrames = explicitFrames ?? framesRef.current;
      if (sourceFrames.length === 0 || aiLoading) return;
      setAiLoading(true);
      setAiError(null);
      setCopiedReport(false);
      try {
        const ordered = [...sourceFrames].sort(
          (a, b) => TIMEFRAME_OPTIONS.indexOf(a.timeframe) - TIMEFRAME_OPTIONS.indexOf(b.timeframe),
        );

        const chartStateSummary = [
          analysis?.dexterlabSd
            ? `Quantitative Reference: Bias=${analysis.verdict}, Confluence=${analysis.confluenceScore}/10, SD[-1.0=${analysis.dexterlabSd.sdNeg1_0}, -2.0=${analysis.dexterlabSd.sdNeg2_0}, -2.5=${analysis.dexterlabSd.sdNeg2_5}, -4.0=${analysis.dexterlabSd.sdNeg4_0}]`
            : '',
          latestLiveSnap?.primary?.metrics
            ? `Live Feed Snapshot (${latestLiveSnap.primary.tvSymbol}): Last=${latestLiveSnap.primary.metrics.lastClose}, EQ50=${latestLiveSnap.primary.metrics.equilibrium50} (${latestLiveSnap.primary.metrics.zoneLabel}), ${latestLiveSnap.smtComparisonSummary}`
            : '',
        ]
          .filter(Boolean)
          .join(' | ');

        const resp = await fetch('/api/ict/analyze-charts', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            symbol: tvSymbol,
            correlatedSymbol: correlatedSmtSymbol,
            tradingViewInterval: activeTvTf.slotName,
            frames: ordered.map((f) => ({
              timeframe: f.timeframe,
              mimeType: f.mimeType,
              dataBase64: f.dataBase64,
              capturedAtNy: f.capturedAtNy,
            })),
            anchorHigh: anchorHighInput.trim() ? Number(anchorHighInput) : undefined,
            anchorLow: anchorLowInput.trim() ? Number(anchorLowInput) : undefined,
            notes: aiNotes,
            chartStateSummary: chartStateSummary || undefined,
          }),
        });
        const data = await resp.json();
        if (!resp.ok || !data.ok) {
          setAiError(data.error ?? 'Multimodal chart analysis failed.');
          return;
        }
        setAiReport(data.analysis);
        setCopilotMessages((prev) => [
          ...prev,
          {
            id: `${Date.now()}-master`,
            role: 'jarvis',
            timeframe: activeTvTf.slotName,
            text: 'Completed full 10-Section MASTER STANDARD ANALYSIS across your captured top-down stack. Inspect the report below or ask me about entry, SL, and targets.',
          },
        ]);
      } catch (err) {
        setAiError(err instanceof Error ? err.message : 'Request failed.');
      } finally {
        setAiLoading(false);
      }
    },
    [
      activeTvTf.slotName,
      aiLoading,
      aiNotes,
      analysis,
      anchorHighInput,
      anchorLowInput,
      correlatedSmtSymbol,
      latestLiveSnap,
      tvSymbol,
    ],
  );

  // React to voice directives from JARVIS (navigate_ict_chart / run_ict_topdown_analysis)
  useEffect(() => {
    if (!ictDirective) return;
    const { directive } = ictDirective;
    if (directive.type === 'ict_navigate') {
      const nextSym = directive.symbol ? normalizeTradingViewSymbol(directive.symbol) : tvSymbol;
      const nextCorr = directive.symbol ? getCorrelatedSmtSymbol(nextSym) : correlatedSmtSymbol;
      if (directive.symbol) {
        setTvSymbol(nextSym);
        setCorrelatedSmtSymbol(nextCorr);
        setSymbol(nextSym.split(':')[1] ?? nextSym);
      }
      if (typeof directive.smtSplit === 'boolean') {
        setShowSmtChart(directive.smtSplit);
      }
      const matchedTf = directive.timeframe
        ? TV_TIMEFRAMES.find(
            (t) =>
              t.slotName.toUpperCase() === directive.timeframe?.trim().toUpperCase() ||
              t.label.toUpperCase() === directive.timeframe?.trim().toUpperCase(),
          ) ?? activeTvTf
        : activeTvTf;
      setActiveTvTf(matchedTf);
      setSelectedSlotTf(matchedTf.slotName);
      if (liveFeedVisionEnabled) {
        void fetchAndCaptureTf(nextSym, nextCorr, matchedTf.slotName, false);
      }
    } else if (directive.type === 'ict_run_master_analysis') {
      void handleAnalyzeChartStack();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ictDirective?.nonce]);

  function handleStartTopDown() {
    const monthlyTf = TV_TIMEFRAMES[0];
    setFrames([]);
    setAiReport(null);
    handleTvTimeframeChange(monthlyTf, true);
  }

  function handleStepNextTf() {
    const nextSlot = getNextTopDownTimeframe(activeTvTf.slotName);
    if (!nextSlot) return;
    const tfObj = TV_TIMEFRAMES.find((t) => t.slotName === nextSlot);
    if (!tfObj) return;
    handleTvTimeframeChange(tfObj, true);
  }

  async function handleAutoScanAll8Tfs() {
    if (autoScanLoading) return;
    setAutoScanLoading(true);
    setAiError(null);
    const collected: UploadedFrame[] = [];
    try {
      for (const tfSlot of TOP_DOWN_SEQUENCE) {
        const tfObj = TV_TIMEFRAMES.find((t) => t.slotName === tfSlot);
        if (tfObj) {
          setActiveTvTf(tfObj);
          setSelectedSlotTf(tfObj.slotName);
        }
        const frame = await fetchAndCaptureTf(tvSymbol, correlatedSmtSymbol, tfSlot, false);
        if (frame) {
          collected.push(frame);
        }
      }
      if (collected.length > 0) {
        await handleAnalyzeChartStack(collected);
      } else {
        setAiError(
          'Live candle feeds could not be reached for Auto-Scan. Paste screenshots (Ctrl+V) or attach images to run the 10-Section analysis.',
        );
      }
    } finally {
      setAutoScanLoading(false);
    }
  }

  async function submitCopilotMessage(rawText: string) {
    const message = rawText.trim();
    if (!message || copilotLoading) return;
    setCopilotInput('');

    setCopilotMessages((prev) => [
      ...prev,
      { id: `${Date.now()}-u`, role: 'user', timeframe: activeTvTf.slotName, text: message },
    ]);

    // Ensure current TF has a fresh frame if live vision is enabled
    let activeFrame = framesRef.current.find((f) => f.timeframe === activeTvTf.slotName);
    if (!activeFrame && liveFeedVisionEnabled) {
      activeFrame = (await fetchAndCaptureTf(tvSymbol, correlatedSmtSymbol, activeTvTf.slotName, false)) ?? undefined;
    }

    // If WebSocket Live Voice / Audio Co-Pilot is connected, stream active frame + spoken prompt directly!
    if (voiceStatus === 'live' && onSendLiveVoiceText) {
      if (activeFrame && onSendLiveVisionFrame) {
        onSendLiveVisionFrame(activeFrame.dataBase64, activeFrame.mimeType, {
          contextNote: `[Active Chart | ${tvSymbol} @ ${activeTvTf.slotName} | Top-Down Stack: ${framesRef.current
            .map((f) => f.timeframe)
            .join(' -> ')}]`,
          announce: false,
        });
      }
      const sent = onSendLiveVoiceText(
        `[Chart: ${tvSymbol} | Active TF: ${activeTvTf.slotName} | Captured Stack: ${
          framesRef.current.map((f) => f.timeframe).join(' -> ') || 'None'
        }] ${message}`,
      );
      if (sent) return;
    }

    // Fallback: stateless HTTP Co-Pilot turn with Gemini Vision + optional TTS
    setCopilotLoading(true);
    try {
      const metricSummary = latestLiveSnap?.primary?.metrics
        ? `Primary ${latestLiveSnap.primary.tvSymbol} (${latestLiveSnap.primary.timeframe}): Close=${latestLiveSnap.primary.metrics.lastClose}, High=${latestLiveSnap.primary.metrics.rangeHigh}, Low=${latestLiveSnap.primary.metrics.rangeLow}, EQ50=${latestLiveSnap.primary.metrics.equilibrium50} (${latestLiveSnap.primary.metrics.zoneLabel}). ${latestLiveSnap.smtComparisonSummary}`
        : undefined;

      const resp = await fetch('/api/ict/copilot-turn', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          symbol: tvSymbol,
          correlatedSymbol: correlatedSmtSymbol,
          activeTimeframe: activeTvTf.slotName,
          capturedTimeframes: framesRef.current.map((f) => f.timeframe),
          userMessage: message,
          history: copilotMessages.slice(-8).map((m) => ({ role: m.role, text: m.text })),
          activeFrame: activeFrame
            ? { mimeType: activeFrame.mimeType, dataBase64: activeFrame.dataBase64 }
            : undefined,
          liveMetricsSummary: metricSummary,
        }),
      });
      const data = await resp.json();
      if (!resp.ok || !data.ok) {
        setCopilotMessages((prev) => [
          ...prev,
          {
            id: `${Date.now()}-err`,
            role: 'jarvis',
            timeframe: activeTvTf.slotName,
            text: data.error ?? 'Co-Pilot request failed.',
          },
        ]);
        return;
      }

      setCopilotMessages((prev) => [
        ...prev,
        {
          id: `${Date.now()}-j`,
          role: 'jarvis',
          timeframe: activeTvTf.slotName,
          text: String(data.reply),
        },
      ]);

      if (speakCopilotReplies && onSpeakTextReply) {
        void onSpeakTextReply(String(data.reply));
      }
    } finally {
      setCopilotLoading(false);
    }
  }

  function handleCopilotSubmit(e: FormEvent) {
    e.preventDefault();
    void submitCopilotMessage(copilotInput);
  }

  async function handleCopyReport() {
    if (!aiReport || !navigator.clipboard?.writeText) return;
    await navigator.clipboard.writeText(aiReport);
    setCopiedReport(true);
    window.setTimeout(() => setCopiedReport(false), 2000);
  }

  // SVG Candlestick + SD Overlay Geometry
  const chartGeometry = useMemo(() => {
    const prices = candles.flatMap((c) => [c.high, c.low]);
    if (analysis?.dexterlabSd) {
      prices.push(analysis.dexterlabSd.sdNeg1_0, analysis.dexterlabSd.sdNeg2_0);
    }
    const minP = Math.min(...prices);
    const maxP = Math.max(...prices);
    const pad = (maxP - minP) * 0.08 || 1;
    const lowBound = minP - pad;
    const highBound = maxP + pad;
    const span = highBound - lowBound || 1;

    const width = 760;
    const height = 270;
    const plotRight = 620;
    const yOf = (price: number) =>
      Math.round(height - 20 - ((price - lowBound) / span) * (height - 40));

    return { width, height, plotRight, yOf };
  }, [candles, analysis]);

  const capturedSet = useMemo(() => new Set(frames.map((f) => f.timeframe.toUpperCase())), [frames]);

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h2 className="text-base font-semibold text-slate-100">
            ICT 2022 + DexterLab Quantitative Market Desk
          </h2>
          <p className="text-xs text-slate-400 mt-0.5">
            Live TradingView desk, guided Monthly -&gt; 1M top-down Co-Pilot voice/vision walkthrough, and 10-Section Master Standard Analysis.
          </p>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => loadPreset('NQ')}
            className="px-3 py-1.5 rounded-md text-xs font-medium bg-[#0d1421] border border-slate-700 text-slate-200 hover:bg-slate-800 cursor-pointer whitespace-nowrap"
          >
            Load NQ1! Bearish Sample
          </button>
          <button
            type="button"
            onClick={() => loadPreset('EURUSD')}
            className="px-3 py-1.5 rounded-md text-xs font-medium bg-[#0d1421] border border-slate-700 text-slate-200 hover:bg-slate-800 cursor-pointer whitespace-nowrap"
          >
            Load EURUSD Bullish Sample
          </button>
        </div>
      </div>

      {/* Guided 8-Step Top-Down Progression Stepper (Monthly -> 1M) */}
      <section className="p-4 rounded-lg bg-[#0d1421] border border-sky-500/30 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <Layers className="w-4 h-4 text-cyan-300" aria-hidden="true" />
            <div>
              <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-100 font-mono">
                Top-Down Walkthrough (Monthly -&gt; 1M Execution Gate)
              </h3>
              <p className="text-[11px] text-slate-400 font-mono">
                {isM1Ready
                  ? '1M REACHED — Ready for final 10-Section execution verdict & live trade discussion.'
                  : `HTF/MTF Gathering (${frames.length}/8 captured) — Step down from Monthly to 1M with JARVIS before calling entry.`}
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={handleStartTopDown}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-medium bg-sky-500/15 text-sky-200 border border-sky-500/40 hover:bg-sky-500/25 cursor-pointer"
            >
              <Play className="w-3.5 h-3.5" aria-hidden="true" />
              Start Top-Down (Monthly)
            </button>

            {nextTopDownTf && (
              <button
                type="button"
                onClick={handleStepNextTf}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-medium bg-cyan-500/20 text-cyan-200 border border-cyan-400/50 hover:bg-cyan-500/30 cursor-pointer"
              >
                Next TF -&gt; {nextTopDownTf}
                <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
              </button>
            )}

            {isM1Ready && frames.length > 0 && (
              <button
                type="button"
                disabled={aiLoading}
                onClick={() => void handleAnalyzeChartStack()}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-medium bg-amber-500/20 text-amber-200 border border-amber-400/55 hover:bg-amber-500/30 disabled:opacity-50 cursor-pointer"
              >
                <Sparkles className="w-3.5 h-3.5" aria-hidden="true" />
                {aiLoading ? 'Analyzing...' : '1M Verdict: Run 10-Section'}
              </button>
            )}

            <button
              type="button"
              disabled={autoScanLoading || aiLoading}
              onClick={() => void handleAutoScanAll8Tfs()}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-medium bg-emerald-500/15 text-emerald-200 border border-emerald-500/45 hover:bg-emerald-500/25 disabled:opacity-50 cursor-pointer"
            >
              <Sparkles className="w-3.5 h-3.5" aria-hidden="true" />
              {autoScanLoading ? 'Scanning M -> 1M...' : 'Auto-Scan All 8 TFs (M -> 1M)'}
            </button>
          </div>
        </div>

        <div className="grid grid-cols-4 sm:grid-cols-8 gap-1.5">
          {TOP_DOWN_SEQUENCE.map((slot, idx) => {
            const tfObj = TV_TIMEFRAMES.find((t) => t.slotName === slot)!;
            const isCurrent = activeTvTf.slotName === slot;
            const isCaptured = capturedSet.has(slot.toUpperCase());
            return (
              <button
                key={slot}
                type="button"
                onClick={() => handleTvTimeframeChange(tfObj)}
                className={`px-2 py-1.5 rounded border text-xs font-mono flex items-center justify-between cursor-pointer transition-colors ${
                  isCurrent
                    ? 'bg-cyan-500/20 border-cyan-400 text-cyan-100 font-semibold'
                    : isCaptured
                      ? 'bg-emerald-500/10 border-emerald-500/35 text-emerald-200'
                      : 'bg-[#070b12] border-slate-800 text-slate-400 hover:border-slate-600 hover:text-slate-200'
                }`}
              >
                <span>
                  {idx + 1}. {slot}
                </span>
                {isCaptured && <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400 shrink-0" aria-hidden="true" />}
              </button>
            );
          })}
        </div>
      </section>

      {/* Interactive TradingView Workspace + In-App Live Feed Vision */}
      <TradingViewChartPanel
        symbol={tvSymbol}
        onSymbolChange={handleTvSymbolChange}
        correlatedSymbol={correlatedSmtSymbol}
        onCorrelatedSymbolChange={setCorrelatedSmtSymbol}
        activeTf={activeTvTf}
        onTimeframeChange={(tf) => handleTvTimeframeChange(tf)}
        showSmtChart={showSmtChart}
        onToggleSmtChart={setShowSmtChart}
        nyTime={nyTime}
        liveFeedVisionEnabled={liveFeedVisionEnabled}
        onToggleLiveFeedVision={setLiveFeedVisionEnabled}
        onFrameCaptured={handleFrameCaptured}
        onFeedSnapshotUpdated={setLatestLiveSnap}
        voiceStatus={voiceStatus}
        onSendLiveVisionFrame={onSendLiveVisionFrame}
      />

      {/* Dedicated In-Module Talk with JARVIS — Live Top-Down Co-Pilot Dock */}
      <section
        data-testid="ict-jarvis-copilot"
        className="p-4 rounded-lg bg-[#0d1421] border border-cyan-500/25 space-y-3"
      >
        <div className="flex flex-wrap items-center justify-between gap-3 pb-2.5 border-b border-slate-800/80">
          <div>
            <h3 className="text-sm font-semibold text-slate-100">
              Talk with JARVIS — Live ICT Co-Pilot ({tvSymbol} · {activeTvTf.slotName})
            </h3>
            <p className="text-[11px] font-mono text-slate-400 mt-0.5">
              {voiceStatus === 'live'
                ? voiceLinkMode === 'duplex_mic'
                  ? 'LIVE MIC + VISION: Speak naturally as we navigate timeframes together.'
                  : 'LIVE AUDIO CO-PILOT + VISION: JARVIS responds aloud while reading each timeframe.'
                : 'Use Live Audio Co-Pilot, Engage Mic Voice, or type below — JARVIS sees your active chart timeframe.'}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <label className="inline-flex items-center gap-1.5 text-[11px] font-mono text-slate-300 cursor-pointer select-none">
              <input
                type="checkbox"
                checked={autoNarrateTf}
                onChange={(e) => setAutoNarrateTf(e.target.checked)}
                className="accent-cyan-400"
              />
              Narrate on TF Switch
            </label>

            <label className="inline-flex items-center gap-1.5 text-[11px] font-mono text-slate-300 cursor-pointer select-none">
              <input
                type="checkbox"
                checked={speakCopilotReplies}
                onChange={(e) => setSpeakCopilotReplies(e.target.checked)}
                className="accent-cyan-400"
              />
              Speak Replies
            </label>

            {voiceStatus === 'live' ? (
              <>
                {voiceLinkMode === 'duplex_mic' && onToggleMute && (
                  <button
                    type="button"
                    onClick={onToggleMute}
                    className={`inline-flex items-center gap-1 px-2.5 py-1.5 rounded-md text-xs font-medium border cursor-pointer ${
                      muted
                        ? 'bg-amber-500/15 text-amber-200 border-amber-500/40'
                        : 'bg-[#070b12] text-slate-200 border-slate-700'
                    }`}
                  >
                    {muted ? <MicOff className="w-3.5 h-3.5" aria-hidden="true" /> : <Mic className="w-3.5 h-3.5" aria-hidden="true" />}
                    {muted ? 'Unmute Mic' : 'Mute Mic'}
                  </button>
                )}
                {onStopVoice && (
                  <button
                    type="button"
                    onClick={onStopVoice}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-medium bg-rose-500/15 text-rose-200 border border-rose-500/40 hover:bg-rose-500/25 cursor-pointer"
                  >
                    <PhoneOff className="w-3.5 h-3.5" aria-hidden="true" />
                    End Co-Pilot Link
                  </button>
                )}
              </>
            ) : (
              <>
                {onStartAudioCoPilot && (
                  <button
                    type="button"
                    onClick={onStartAudioCoPilot}
                    disabled={voiceStatus === 'connecting'}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-medium bg-emerald-500/15 text-emerald-200 border border-emerald-500/40 hover:bg-emerald-500/25 disabled:opacity-50 cursor-pointer"
                  >
                    <Volume2 className="w-3.5 h-3.5" aria-hidden="true" />
                    {voiceStatus === 'connecting' ? 'Connecting...' : 'Connect Audio + Chat Co-Pilot'}
                  </button>
                )}
                {onStartMicVoice && (
                  <button
                    type="button"
                    onClick={onStartMicVoice}
                    disabled={voiceStatus === 'connecting'}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-medium bg-cyan-500/15 text-cyan-200 border border-cyan-500/40 hover:bg-cyan-500/25 disabled:opacity-50 cursor-pointer"
                  >
                    <Mic className="w-3.5 h-3.5" aria-hidden="true" />
                    Engage Mic Voice
                  </button>
                )}
              </>
            )}
          </div>
        </div>

        {voiceError && (
          <div
            role="alert"
            className="p-2.5 rounded bg-amber-500/10 border border-amber-500/35 text-xs font-mono text-amber-200 flex flex-wrap items-center justify-between gap-2"
          >
            <span>
              {voiceError} (You can still use <strong>Connect Audio + Chat Co-Pilot</strong> or type right below.)
            </span>
            {typeof window !== 'undefined' && (
              <a
                href={window.location.href}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1 px-2.5 py-1 rounded bg-cyan-500/15 border border-cyan-500/40 text-cyan-200 hover:bg-cyan-500/25"
              >
                <ExternalLink className="w-3 h-3" aria-hidden="true" />
                Open Standalone Tab
              </a>
            )}
          </div>
        )}

        {(liveInputTranscript || liveOutputTranscript || copilotMessages.length > 0) && (
          <div className="p-3 rounded bg-[#070b12] border border-slate-800/80 space-y-2 max-h-56 overflow-y-auto text-xs font-mono">
            {copilotMessages.map((msg) => (
              <div
                key={msg.id}
                className={msg.role === 'user' ? 'text-sky-300' : 'text-cyan-100 whitespace-pre-wrap leading-relaxed'}
              >
                <span className="text-slate-500 mr-2">
                  [{msg.timeframe}] {msg.role === 'user' ? 'YOU:' : 'JARVIS:'}
                </span>
                {msg.text}
              </div>
            ))}
            {liveInputTranscript && (
              <div className="text-sky-300">
                <span className="text-slate-500 mr-2">YOU (MIC):</span>
                {liveInputTranscript}
              </div>
            )}
            {liveOutputTranscript && (
              <div className="text-emerald-200">
                <span className="text-slate-500 mr-2">JARVIS (LIVE):</span>
                {liveOutputTranscript}
              </div>
            )}
          </div>
        )}

        <div className="flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            onClick={() =>
              void submitCopilotMessage(
                `Read ${tvSymbol} on ${activeTvTf.slotName}: what bias, liquidity pools, PD arrays, and Obsidian C.E. levels do you see?`,
              )
            }
            className="px-2.5 py-1 rounded text-[11px] font-mono bg-[#070b12] border border-slate-700 text-slate-300 hover:text-cyan-200 hover:border-cyan-500/40 cursor-pointer"
          >
            Read {activeTvTf.slotName} Chart
          </button>
          <button
            type="button"
            onClick={() =>
              void submitCopilotMessage(
                `Compare ${tvSymbol} vs ${correlatedSmtSymbol} on ${activeTvTf.slotName} for DexterLab SMT divergence.`,
              )
            }
            className="px-2.5 py-1 rounded text-[11px] font-mono bg-[#070b12] border border-slate-700 text-slate-300 hover:text-amber-200 hover:border-amber-500/40 cursor-pointer"
          >
            Check SMT Pair
          </button>
          <button
            type="button"
            onClick={() =>
              void submitCopilotMessage(
                `We have stepped down to ${activeTvTf.slotName} across [${
                  frames.map((f) => f.timeframe).join(' -> ') || activeTvTf.slotName
                }]. What is the exact execution call (POI, Entry, SL, TP1/TP2/TP3, R:R) or should we wait?`,
              )
            }
            className="px-2.5 py-1 rounded text-[11px] font-mono bg-[#070b12] border border-slate-700 text-emerald-300 hover:border-emerald-500/45 cursor-pointer"
          >
            {isM1Ready ? '1M Verdict: What Do We Do?' : 'Ask Action Plan'}
          </button>
        </div>

        <form onSubmit={handleCopilotSubmit} className="flex gap-2">
          <label htmlFor="ict-copilot-input" className="sr-only">
            Talk to JARVIS in ICT Co-Pilot
          </label>
          <input
            id="ict-copilot-input"
            type="text"
            value={copilotInput}
            onChange={(e) => setCopilotInput(e.target.value)}
            placeholder={`Talk to JARVIS about ${tvSymbol} on ${activeTvTf.slotName} (e.g. "Step down to 15M" or "We're at 1M, what do we execute?")...`}
            className="flex-1 bg-[#070b12] border border-slate-700 rounded-md px-3 py-2 text-xs font-mono text-slate-100 focus:outline-none focus:border-cyan-400"
          />
          <button
            type="submit"
            disabled={copilotLoading || !copilotInput.trim()}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-md text-xs font-medium bg-cyan-500/15 text-cyan-200 border border-cyan-500/40 hover:bg-cyan-500/25 disabled:opacity-45 cursor-pointer whitespace-nowrap"
          >
            <Send className="w-3.5 h-3.5" aria-hidden="true" />
            {copilotLoading ? 'Analyzing...' : 'Send'}
          </button>
        </form>
      </section>

      {/* Multimodal Chart Stack Analyst (Monthly -> 1M / 30S) */}
      <section className="p-5 rounded-lg bg-[#0d1421] border border-slate-800/90 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3 pb-3 border-b border-slate-800/80">
          <div>
            <h3 className="text-sm font-semibold text-slate-100">
              Multi-Timeframe Chart Stack Analyst (10-Section Master Standard Analysis)
            </h3>
            <p className="text-xs text-slate-400 mt-0.5">
              Captured top-down stack ({frames.length} timeframes). Click &ldquo;Auto-Scan All 8 TFs&rdquo; or step through Monthly -&gt; 1M above, then run the 10-Section report.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <label htmlFor="chart-slot-tf" className="sr-only">
              Timeframe slot
            </label>
            <select
              id="chart-slot-tf"
              value={selectedSlotTf}
              onChange={(e) => setSelectedSlotTf(e.target.value)}
              className="bg-[#070b12] border border-slate-700 rounded-md px-2.5 py-1.5 text-xs font-mono text-slate-100"
            >
              {TIMEFRAME_OPTIONS.map((tf) => (
                <option key={tf} value={tf}>
                  {tf}
                </option>
              ))}
            </select>
            <label className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-medium bg-slate-800 border border-slate-700 text-slate-200 hover:bg-slate-700 cursor-pointer whitespace-nowrap">
              <ImagePlus className="w-3.5 h-3.5 text-cyan-300" aria-hidden="true" />
              Attach Chart
              <input type="file" accept="image/*" onChange={handleAddChartImage} className="sr-only" />
            </label>
            {frames.length > 0 && (
              <button
                type="button"
                onClick={() => setFrames([])}
                className="px-2.5 py-1.5 rounded-md text-xs font-medium bg-[#070b12] border border-slate-700 text-slate-300 hover:text-rose-300 hover:border-rose-500/40 cursor-pointer whitespace-nowrap"
              >
                Clear Stack
              </button>
            )}
            <button
              type="button"
              disabled={frames.length === 0 || aiLoading}
              onClick={() => void handleAnalyzeChartStack()}
              className="px-4 py-1.5 rounded-md text-xs font-medium bg-cyan-500/15 text-cyan-200 border border-cyan-500/40 hover:bg-cyan-500/25 disabled:opacity-45 cursor-pointer whitespace-nowrap"
            >
              {aiLoading ? 'Running Master Analysis...' : 'Run 10-Section Analysis'}
            </button>
          </div>
        </div>

        <div className="flex flex-wrap gap-3">
          {frames.length === 0 ? (
            <div className="text-xs text-slate-400 font-mono">
              NO_TRADE_WAIT: Use &ldquo;Start Top-Down (Monthly)&rdquo;, &ldquo;Auto-Scan All 8 TFs&rdquo;, Ctrl+V paste, or Attach Chart to build your HTF-&gt;LTF stack.
            </div>
          ) : (
            frames.map((frame) => (
              <div
                key={frame.id}
                className="w-44 rounded-md bg-[#070b12] border border-slate-800 overflow-hidden"
              >
                <img
                  src={frame.previewUrl}
                  alt={`${frame.timeframe} chart screenshot`}
                  className="w-full h-24 object-cover"
                />
                <div className="px-2.5 py-1.5 flex items-center justify-between text-xs font-mono">
                  <span className="text-cyan-300">
                    {frame.timeframe}
                    {frame.capturedAtNy ? ` · ${frame.capturedAtNy}` : ''}
                  </span>
                  <button
                    type="button"
                    aria-label={`Remove ${frame.timeframe} chart`}
                    onClick={() => setFrames((prev) => prev.filter((f) => f.id !== frame.id))}
                    className="text-slate-400 hover:text-rose-400 cursor-pointer"
                  >
                    <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                  </button>
                </div>
              </div>
            ))
          )}
        </div>

        <div>
          <label htmlFor="ict-ai-notes" className="block text-xs text-slate-400 mb-1">
            Session / SMT Divergence / Scenario Context Notes (optional)
          </label>
          <input
            id="ict-ai-notes"
            type="text"
            value={aiNotes}
            onChange={(e) => setAiNotes(e.target.value)}
            placeholder="e.g., NY AM open extended 2.0-2.5 STDV, Class A ES SMT divergence at 09:35..."
            className="w-full bg-[#070b12] border border-slate-700/80 rounded-md px-3 py-2 text-xs font-mono text-slate-100"
          />
        </div>

        {aiError && (
          <div
            role="alert"
            className="p-3 rounded bg-rose-500/10 border border-rose-500/35 text-xs text-rose-200 font-mono"
          >
            {aiError}
          </div>
        )}

        {aiReport && (
          <div className="space-y-2">
            <div className="flex items-center justify-between text-xs font-mono">
              <span className="text-cyan-300 uppercase tracking-wider">
                Master Standard Analysis Output ({tvSymbol})
              </span>
              <button
                type="button"
                onClick={() => void handleCopyReport()}
                className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded bg-[#070b12] border border-slate-700 text-slate-300 hover:text-cyan-200 cursor-pointer"
              >
                {copiedReport ? (
                  <>
                    <Check className="w-3.5 h-3.5 text-emerald-400" aria-hidden="true" />
                    Copied
                  </>
                ) : (
                  <>
                    <Copy className="w-3.5 h-3.5" aria-hidden="true" />
                    Copy Report
                  </>
                )}
              </button>
            </div>
            <pre
              data-testid="ict-master-analysis-output"
              className="p-4 rounded-md bg-[#070b12] border border-slate-800 text-xs font-mono text-slate-200 whitespace-pre-wrap leading-relaxed max-h-[540px] overflow-y-auto"
            >
              {aiReport}
            </pre>
          </div>
        )}
      </section>

      {/* Deterministic Quantitative Inputs & Run Engine */}
      <section className="p-4 rounded-lg bg-[#0d1421] border border-sky-500/25 space-y-4">
        <div className="grid grid-cols-2 md:grid-cols-7 gap-3 items-end">
          <div>
            <label htmlFor="ict-symbol" className="block text-xs text-slate-400 mb-1">
              Quant Symbol
            </label>
            <input
              id="ict-symbol"
              type="text"
              value={symbol}
              onChange={(e) => setSymbol(e.target.value)}
              className="w-full bg-[#070b12] border border-slate-700 rounded-md px-2.5 py-1.5 text-xs font-mono text-slate-100"
            />
          </div>
          <div>
            <label htmlFor="ict-timeframe" className="block text-xs text-slate-400 mb-1">
              Quant TF
            </label>
            <select
              id="ict-timeframe"
              value={timeframe}
              onChange={(e) => setTimeframe(e.target.value)}
              className="w-full bg-[#070b12] border border-slate-700 rounded-md px-2.5 py-1.5 text-xs font-mono text-slate-100"
            >
              {['1M', '5M', '15M', '1H', '4H', 'Daily'].map((tf) => (
                <option key={tf} value={tf}>
                  {tf}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label htmlFor="ict-bias" className="block text-xs text-slate-400 mb-1">
              HTF Bias
            </label>
            <select
              id="ict-bias"
              value={htfBias}
              onChange={(e) => setHtfBias(e.target.value as Bias)}
              className="w-full bg-[#070b12] border border-slate-700 rounded-md px-2.5 py-1.5 text-xs font-mono text-slate-100"
            >
              <option value="BEARISH">BEARISH</option>
              <option value="BULLISH">BULLISH</option>
            </select>
          </div>
          <div>
            <label htmlFor="ict-anchor-high" className="block text-xs text-slate-400 mb-1">
              Anchor High
            </label>
            <input
              id="ict-anchor-high"
              type="number"
              step="any"
              value={anchorHighInput}
              onChange={(e) => setAnchorHighInput(e.target.value)}
              className="w-full bg-[#070b12] border border-slate-700 rounded-md px-2.5 py-1.5 text-xs font-mono tabular-nums text-slate-100"
            />
          </div>
          <div>
            <label htmlFor="ict-anchor-low" className="block text-xs text-slate-400 mb-1">
              Anchor Low
            </label>
            <input
              id="ict-anchor-low"
              type="number"
              step="any"
              value={anchorLowInput}
              onChange={(e) => setAnchorLowInput(e.target.value)}
              className="w-full bg-[#070b12] border border-slate-700 rounded-md px-2.5 py-1.5 text-xs font-mono tabular-nums text-slate-100"
            />
          </div>
          <div>
            <label htmlFor="ict-sl-buffer" className="block text-xs text-slate-400 mb-1">
              SL Buffer
            </label>
            <input
              id="ict-sl-buffer"
              type="number"
              step="any"
              value={slBufferInput}
              onChange={(e) => setSlBufferInput(e.target.value)}
              className="w-full bg-[#070b12] border border-slate-700 rounded-md px-2.5 py-1.5 text-xs font-mono tabular-nums text-slate-100"
            />
          </div>
          <div>
            <button
              type="button"
              disabled={engineLoading}
              onClick={() => void runQuantitativeEngine()}
              className="w-full inline-flex items-center justify-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-medium bg-sky-500/15 text-sky-200 border border-sky-500/45 hover:bg-sky-500/25 cursor-pointer whitespace-nowrap"
            >
              <Calculator className="w-3.5 h-3.5" aria-hidden="true" />
              {engineLoading ? 'Computing...' : 'Calculate Levels'}
            </button>
          </div>
        </div>

        {engineError && (
          <div
            role="alert"
            className="p-2.5 rounded bg-rose-500/10 border border-rose-500/35 text-xs text-rose-200 font-mono"
          >
            {engineError}
          </div>
        )}
      </section>

      {/* Candlestick + DexterLab SD Chart & Execution Plan */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-5 items-start">
        <section className="xl:col-span-7 p-4 rounded-lg bg-[#0d1421] border border-slate-800/90 space-y-3">
          <div className="flex items-center justify-between text-xs">
            <h3 className="font-semibold text-slate-200">
              {symbol} ({timeframe}) Price Delivery &amp; SD Projection Overlay
            </h3>
            {analysis && (
              <span className="inline-flex items-center gap-1.5 font-mono text-cyan-300">
                {analysis.verdict === 'BULLISH' ? (
                  <TrendingUp className="w-3.5 h-3.5 text-emerald-400" aria-hidden="true" />
                ) : (
                  <TrendingDown className="w-3.5 h-3.5 text-rose-400" aria-hidden="true" />
                )}
                Verdict: {analysis.verdict} · Confluence {analysis.confluenceScore}/10
              </span>
            )}
          </div>

          <div className="rounded bg-[#070b12] border border-slate-800/80 p-2 overflow-x-auto">
            <svg
              data-testid="ict-sd-chart"
              viewBox={`0 0 ${chartGeometry.width} ${chartGeometry.height}`}
              className="w-full h-64 min-w-[540px]"
              role="img"
              aria-label="Candlestick and DexterLab Standard Deviation levels chart"
            >
              {analysis?.activeFvg && (
                <rect
                  x={20}
                  y={chartGeometry.yOf(analysis.activeFvg.high)}
                  width={chartGeometry.plotRight - 20}
                  height={Math.max(
                    4,
                    chartGeometry.yOf(analysis.activeFvg.low) -
                      chartGeometry.yOf(analysis.activeFvg.high),
                  )}
                  fill="rgba(0, 229, 255, 0.12)"
                  stroke="rgba(0, 229, 255, 0.35)"
                  strokeDasharray="3 3"
                />
              )}

              {analysis?.sweep && (
                <g>
                  <line
                    x1={20}
                    x2={chartGeometry.plotRight}
                    y1={chartGeometry.yOf(analysis.sweep.sweptLevel)}
                    y2={chartGeometry.yOf(analysis.sweep.sweptLevel)}
                    stroke="#f59e0b"
                    strokeDasharray="4 4"
                    strokeWidth={1.2}
                  />
                  <text
                    x={chartGeometry.plotRight + 6}
                    y={chartGeometry.yOf(analysis.sweep.sweptLevel) + 3}
                    fill="#f59e0b"
                    fontSize="10"
                    fontFamily="JetBrains Mono, monospace"
                  >
                    SWEPT {analysis.sweep.sweptLevel}
                  </text>
                </g>
              )}

              {analysis?.dexterlabSd && (
                <>
                  <line
                    x1={20}
                    x2={chartGeometry.plotRight}
                    y1={chartGeometry.yOf(analysis.dexterlabSd.sdNeg1_0)}
                    y2={chartGeometry.yOf(analysis.dexterlabSd.sdNeg1_0)}
                    stroke="#38bdf8"
                    strokeDasharray="2 3"
                    strokeWidth={1}
                  />
                  <text
                    x={chartGeometry.plotRight + 6}
                    y={chartGeometry.yOf(analysis.dexterlabSd.sdNeg1_0) + 3}
                    fill="#38bdf8"
                    fontSize="10"
                    fontFamily="JetBrains Mono, monospace"
                  >
                    -1.0 SD {analysis.dexterlabSd.sdNeg1_0}
                  </text>

                  <line
                    x1={20}
                    x2={chartGeometry.plotRight}
                    y1={chartGeometry.yOf(analysis.dexterlabSd.sdNeg2_0)}
                    y2={chartGeometry.yOf(analysis.dexterlabSd.sdNeg2_0)}
                    stroke="#10b981"
                    strokeDasharray="5 3"
                    strokeWidth={1.2}
                  />
                  <text
                    x={chartGeometry.plotRight + 6}
                    y={chartGeometry.yOf(analysis.dexterlabSd.sdNeg2_0) + 3}
                    fill="#10b981"
                    fontSize="10"
                    fontFamily="JetBrains Mono, monospace"
                  >
                    -2.0 SD {analysis.dexterlabSd.sdNeg2_0}
                  </text>
                </>
              )}

              {candles.map((c, idx) => {
                const slotW = (chartGeometry.plotRight - 40) / Math.max(candles.length, 1);
                const cx = 30 + idx * slotW + slotW / 2;
                const yHigh = chartGeometry.yOf(c.high);
                const yLow = chartGeometry.yOf(c.low);
                const yOpen = chartGeometry.yOf(c.open);
                const yClose = chartGeometry.yOf(c.close);
                const bullish = c.close >= c.open;
                const color = bullish ? '#10b981' : '#ef4444';
                const bodyTop = Math.min(yOpen, yClose);
                const bodyH = Math.max(2, Math.abs(yClose - yOpen));
                return (
                  <g key={`${c.timestamp}-${idx}`}>
                    <line x1={cx} x2={cx} y1={yHigh} y2={yLow} stroke={color} strokeWidth={1.3} />
                    <rect
                      x={cx - Math.max(4, slotW * 0.28)}
                      y={bodyTop}
                      width={Math.max(8, slotW * 0.56)}
                      height={bodyH}
                      fill={color}
                      rx={1}
                    />
                  </g>
                );
              })}
            </svg>
          </div>
        </section>

        <section className="xl:col-span-5 p-4 rounded-lg bg-[#0d1421] border border-slate-800/90 space-y-4">
          <h3 className="text-sm font-semibold text-slate-200 pb-2 border-b border-slate-800/80">
            ICT 2022 Execution &amp; DexterLab Targets
          </h3>

          {!analysis ? (
            <div className="py-8 text-xs text-slate-400">
              Click &ldquo;Calculate Levels&rdquo; or load a sample dataset to inspect ICT stages, SD levels, and R:R targets.
            </div>
          ) : (
            <div className="space-y-4 text-xs">
              <div className="grid grid-cols-2 gap-2 font-mono">
                <div className="p-2 rounded bg-[#070b12] border border-slate-800 flex justify-between">
                  <span className="text-slate-400">1. Sweep</span>
                  <span
                    className={
                      analysis.ictStages.liquiditySweep ? 'text-emerald-400' : 'text-slate-500'
                    }
                  >
                    {analysis.ictStages.liquiditySweep ? 'CONFIRMED' : 'PENDING'}
                  </span>
                </div>
                <div className="p-2 rounded bg-[#070b12] border border-slate-800 flex justify-between">
                  <span className="text-slate-400">2. Displacement</span>
                  <span
                    className={
                      analysis.ictStages.displacement ? 'text-emerald-400' : 'text-slate-500'
                    }
                  >
                    {analysis.ictStages.displacement ? 'CONFIRMED' : 'PENDING'}
                  </span>
                </div>
                <div className="p-2 rounded bg-[#070b12] border border-slate-800 flex justify-between">
                  <span className="text-slate-400">3. MSS</span>
                  <span className={analysis.ictStages.mss ? 'text-emerald-400' : 'text-slate-500'}>
                    {analysis.ictStages.mss ? 'CONFIRMED' : 'PENDING'}
                  </span>
                </div>
                <div className="p-2 rounded bg-[#070b12] border border-slate-800 flex justify-between">
                  <span className="text-slate-400">4. FVG / OTE</span>
                  <span
                    className={analysis.ictStages.fvgOte ? 'text-emerald-400' : 'text-slate-500'}
                  >
                    {analysis.ictStages.fvgOte ? 'CONFIRMED' : 'PENDING'}
                  </span>
                </div>
              </div>

              {analysis.executionPlan && analysis.dexterlabSd && (
                <table className="w-full font-mono tabular-nums text-xs">
                  <thead>
                    <tr className="text-slate-400 border-b border-slate-800">
                      <th className="py-1.5 text-left font-medium">Level</th>
                      <th className="py-1.5 text-right font-medium">Price</th>
                      <th className="py-1.5 text-right font-medium">Context / R:R</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-800/60">
                    <tr>
                      <td className="py-1.5 text-slate-300">Entry (FVG CE / OTE)</td>
                      <td className="py-1.5 text-right text-cyan-300">
                        {analysis.executionPlan.entry}
                      </td>
                      <td className="py-1.5 text-right text-slate-400">
                        OTE {analysis.dexterlabSd.ote705}
                      </td>
                    </tr>
                    <tr>
                      <td className="py-1.5 text-slate-300">Hard Stop Loss</td>
                      <td className="py-1.5 text-right text-rose-400">
                        {analysis.executionPlan.stopLoss}
                      </td>
                      <td className="py-1.5 text-right text-slate-400">Invalidation</td>
                    </tr>
                    <tr>
                      <td className="py-1.5 text-slate-300">TP1 (-1.0 SD)</td>
                      <td className="py-1.5 text-right text-slate-100">
                        {analysis.executionPlan.tp1Neg1_0Sd}
                      </td>
                      <td className="py-1.5 text-right text-emerald-400">
                        {analysis.executionPlan.rrTp1}R
                      </td>
                    </tr>
                    <tr>
                      <td className="py-1.5 text-slate-300">TP2 (-2.0 SD)</td>
                      <td className="py-1.5 text-right text-slate-100">
                        {analysis.executionPlan.tp2Neg2_0Sd}
                      </td>
                      <td className="py-1.5 text-right text-emerald-400">
                        {analysis.executionPlan.rrTp2}R
                      </td>
                    </tr>
                    <tr>
                      <td className="py-1.5 text-slate-300">Extended (-2.5 SD)</td>
                      <td className="py-1.5 text-right text-slate-100">
                        {analysis.executionPlan.tp2ExtNeg2_5Sd}
                      </td>
                      <td className="py-1.5 text-right text-slate-400">Terminus</td>
                    </tr>
                    <tr>
                      <td className="py-1.5 text-slate-300">Runner (-4.0 SD)</td>
                      <td className="py-1.5 text-right text-slate-100">
                        {analysis.executionPlan.runnerNeg4_0Sd}
                      </td>
                      <td className="py-1.5 text-right text-emerald-400">
                        {analysis.executionPlan.rrRunner}R
                      </td>
                    </tr>
                  </tbody>
                </table>
              )}

              <div className="pt-2 border-t border-slate-800/70 text-slate-300">
                <span className="text-slate-400">Invalidation: </span>
                <span className="font-mono text-rose-300">{analysis.invalidation}</span>
              </div>
            </div>
          )}
        </section>
      </div>
    </div>
  );
}
