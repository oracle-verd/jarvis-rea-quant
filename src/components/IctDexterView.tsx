import { ChangeEvent, FormEvent, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Activity,
  ArrowRight,
  BookmarkPlus,
  Calculator,
  CheckCircle2,
  ExternalLink,
  History,
  ImagePlus,
  Layers,
  Loader2,
  Mic,
  MicOff,
  PhoneOff,
  Play,
  RefreshCw,
  Send,
  ShieldCheck,
  Sparkles,
  Square,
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
  isDerivSyntheticSymbol,
  isTopDownExecutionReady,
  normalizeTradingViewSymbol,
  SAMPLE_EURUSD_BULLISH_CANDLES,
  SAMPLE_NQ_BEARISH_CANDLES,
  TOP_DOWN_SEQUENCE,
  TV_TIMEFRAMES,
  TvTimeframeOption,
} from '../lib/ictDexter';
import {
  type AssetDossier,
  type AssetDossierSummary,
  getIpdaTimeEngineState,
} from '../lib/ipdaEngine';
import { type RuleWeightRecord, type TradeRecord } from '../lib/learningJournal';
import { LiveMtfPairResponse, renderLiveFeedChartImage } from '../lib/liveChartRenderer';
import {
  type DayTraderBudgetAndRiskResult,
  deriveQuantBracketFromSetup,
  type TimeMachineResult,
} from '../lib/dayTraderQuant';
import { MasterStandardReport } from './MasterStandardReport';
import { CapturedChartFrame, TradingViewChartPanel } from './TradingViewChartPanel';
import { type JournalStats, type ThemeMode } from './types';

interface DayTraderSkillStatusView {
  installed: boolean;
  pythonAvailable: boolean;
  pythonVersion: string | null;
  skillsCount: number;
  secConfigured: boolean;
}

interface DayTraderValidationSuite {
  timeMachine: TimeMachineResult;
  riskGate: DayTraderBudgetAndRiskResult;
  promptDigest: string;
  bracketLabel?: string;
}

interface AutoScanProgress {
  step: number;
  total: number;
  timeframe: string;
  phase: 'WAITING_TV_LOAD' | 'CAPTURING_CHART' | 'RUNNING_REPORT';
  statusText: string;
}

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
  themeMode?: ThemeMode;
  ictDirective?: { nonce: number; directive: IctVoiceDirective } | null;
  onJournalSynced?: (payload: {
    trades: TradeRecord[];
    ruleWeights: RuleWeightRecord[];
    stats: JournalStats;
  }) => void;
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
  themeMode = 'dark',
  ictDirective = null,
  onJournalSynced,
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
  const [scanProgress, setScanProgress] = useState<AutoScanProgress | null>(null);

  // Persistent Per-Asset IPDA Dossier & TP/SL Outcome Learning state
  const [dossier, setDossier] = useState<AssetDossier | null>(null);
  const [allSummaries, setAllSummaries] = useState<AssetDossierSummary[]>([]);
  const [verifyingOutcomes, setVerifyingOutcomes] = useState(false);
  const [verifyFeedback, setVerifyFeedback] = useState<string | null>(null);
  const [showLogThesisForm, setShowLogThesisForm] = useState(false);
  const [thesisBias, setThesisBias] = useState<'BULLISH' | 'BEARISH'>('BULLISH');
  const [thesisEntry, setThesisEntry] = useState('');
  const [thesisSl, setThesisSl] = useState('');
  const [thesisTp1, setThesisTp1] = useState('');
  const [thesisTp2, setThesisTp2] = useState('');
  const [thesisNotes, setThesisNotes] = useState('');
  const [savingThesis, setSavingThesis] = useState(false);

  // jakeschincariol/day-trader-skill Quant Gate, Time Machine & Catalyst Research state
  const [skillStatus, setSkillStatus] = useState<DayTraderSkillStatusView | null>(null);
  const [accountBudgetInput, setAccountBudgetInput] = useState('5000');
  const [dayTraderSuite, setDayTraderSuite] = useState<DayTraderValidationSuite | null>(null);
  const [simLoading, setSimLoading] = useState(false);
  const [simError, setSimError] = useState<string | null>(null);
  const [researchTicker, setResearchTicker] = useState('NVDA');
  const [researchLoading, setResearchLoading] = useState(false);
  const [researchResult, setResearchResult] = useState<string | null>(null);

  const framesRef = useRef<UploadedFrame[]>(frames);
  framesRef.current = frames;
  const accountBudgetRef = useRef<string>(accountBudgetInput);
  accountBudgetRef.current = accountBudgetInput;
  const simSeqRef = useRef(0);
  const cancelAutoScanRef = useRef(false);
  const pixelCapturerRef = useRef<((tfSlot: string) => boolean) | null>(null);
  const lastLoadedTvKeyRef = useRef<string | null>(null);
  const tvLoadWaiterRef = useRef<{
    expectedInterval: string;
    resolve: () => void;
  } | null>(null);

  const ipdaTimeLive = useMemo(() => {
    if (latestLiveSnap?.ipdaTime) return latestLiveSnap.ipdaTime;
    return getIpdaTimeEngineState(new Date(), isDerivSyntheticSymbol(tvSymbol));
  }, [latestLiveSnap?.ipdaTime, tvSymbol]);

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
    customPrecision?: number,
  ) {
    setEngineLoading(true);
    setEngineError(null);
    const derivedPrecision =
      typeof customPrecision === 'number'
        ? customPrecision
        : customSymbol.includes('EUR') || customSymbol.includes('GBP') || customSymbol.includes('AUD')
          ? 4
          : 2;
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
          precision: derivedPrecision,
        }),
      });
      const data = await resp.json();
      if (!resp.ok || !data.ok) {
        setEngineError(data.error ?? 'Failed to run ICT/DexterLab engine.');
        return;
      }
      const computed = data as IctSetupAnalysis;
      setAnalysis(computed);
      const bracket = deriveQuantBracketFromSetup({
        candles: customCandles,
        analysis: computed,
        precision: derivedPrecision,
      });
      if (bracket) {
        void runDayTraderSimulation({
          targetSym: customSymbol,
          targetTf: customTf,
          targetCandles: customCandles,
          direction: bracket.direction,
          entry: bracket.entry,
          stopLoss: bracket.stopLoss,
          takeProfit: bracket.takeProfit,
          precision: derivedPrecision,
          bracketLabel: bracket.label,
        });
      }
    } catch (err) {
      setEngineError(err instanceof Error ? err.message : 'Engine request failed.');
    } finally {
      setEngineLoading(false);
    }
  }

  async function runDayTraderSimulation(opts?: {
    targetSym?: string;
    targetTf?: string;
    targetCandles?: Candle[];
    direction?: 'BULLISH' | 'BEARISH';
    entry?: number;
    stopLoss?: number;
    takeProfit?: number;
    precision?: number;
    bracketLabel?: string;
  }) {
    const activeCandles = opts?.targetCandles ?? candles;
    const derivedPrec =
      opts?.precision ??
      (symbol.includes('EUR') || symbol.includes('GBP') || symbol.includes('AUD') ? 4 : 2);
    const fallbackBracket =
      opts?.entry !== undefined && opts?.stopLoss !== undefined && opts?.takeProfit !== undefined
        ? null
        : deriveQuantBracketFromSetup({
            candles: activeCandles,
            analysis,
            precision: derivedPrec,
          });

    const entry = opts?.entry ?? fallbackBracket?.entry;
    const stopLoss = opts?.stopLoss ?? fallbackBracket?.stopLoss;
    const takeProfit = opts?.takeProfit ?? fallbackBracket?.takeProfit;
    const direction = opts?.direction ?? fallbackBracket?.direction;
    const bracketLabel = opts?.bracketLabel ?? fallbackBracket?.label;
    if (entry === undefined || stopLoss === undefined || takeProfit === undefined || !direction) return;

    const simSeq = ++simSeqRef.current;
    setSimLoading(true);
    setSimError(null);
    try {
      const resp = await fetch('/api/ict/day-trader-skill/simulate', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          symbol: opts?.targetSym ?? analysis?.symbol ?? tvSymbol,
          timeframe: opts?.targetTf ?? timeframe,
          candles: activeCandles,
          direction,
          entry,
          stopLoss,
          takeProfit,
          accountBudgetUsd: Number(accountBudgetRef.current) || 5000,
          replays: 2500,
          precision: derivedPrec,
        }),
      });
      const data = await resp.json();
      if (simSeq !== simSeqRef.current) return;
      if (!resp.ok || !data.ok) {
        setSimError(data.error ?? 'Monte Carlo simulation failed.');
        return;
      }
      setDayTraderSuite({
        timeMachine: data.timeMachine,
        riskGate: data.riskGate,
        promptDigest: data.promptDigest,
        bracketLabel,
      });
    } catch (err) {
      if (simSeq === simSeqRef.current) {
        setSimError(err instanceof Error ? err.message : 'Simulation request failed.');
      }
    } finally {
      if (simSeq === simSeqRef.current) {
        setSimLoading(false);
      }
    }
  }

  async function runEquityResearch(action: 'news' | 'facts' | 'ptr') {
    setResearchLoading(true);
    setResearchResult(null);
    try {
      const resp = await fetch('/api/ict/day-trader-skill/research', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action,
          ticker: researchTicker.trim() || 'NVDA',
          member: 'pelosi',
        }),
      });
      const data = await resp.json();
      if (data.error && !data.payload) {
        setResearchResult(`ERROR: ${data.error}`);
      } else {
        setResearchResult(JSON.stringify(data.payload ?? data, null, 2).slice(0, 2600));
      }
    } catch (err) {
      setResearchResult(err instanceof Error ? err.message : 'Research lookup failed.');
    } finally {
      setResearchLoading(false);
    }
  }

  const refreshAssetLedger = useCallback(async (targetSym: string) => {
    try {
      const qs = new URLSearchParams({ symbol: normalizeTradingViewSymbol(targetSym) });
      const resp = await fetch(`/api/ict/asset-ledger?${qs.toString()}`);
      if (!resp.ok) return;
      const data = await resp.json();
      if (data.ok) {
        setDossier(data.dossier ?? null);
        setAllSummaries(data.summaries ?? []);
      }
    } catch {
      // Ignore transient network errors
    }
  }, []);

  useEffect(() => {
    void refreshAssetLedger(tvSymbol);
  }, [tvSymbol, refreshAssetLedger]);

  async function handleVerifyAssetOutcomes(targetSym = tvSymbol) {
    if (verifyingOutcomes) return;
    setVerifyingOutcomes(true);
    setVerifyFeedback(null);
    try {
      const resp = await fetch('/api/ict/asset-ledger/verify', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ symbol: targetSym, auditLatestWithGemini: true }),
      });
      const data = await resp.json();
      if (resp.ok) {
        setDossier(data.dossier ?? null);
        setAllSummaries(data.summaries ?? []);
        if (data.journal && data.journalStats && onJournalSynced) {
          onJournalSynced({
            trades: data.journal.trades,
            ruleWeights: data.journal.ruleWeights,
            stats: data.journalStats,
          });
        }
        setVerifyFeedback(
          `${data.liveSnapshotSummary} · Checked ${data.evaluatedCount ?? 0} setup(s) · Synced ${data.journalSyncedCount ?? 0} outcome(s) to Learning Journal.`,
        );
      } else {
        setVerifyFeedback(data.error ?? 'Verification failed.');
      }
    } catch (err) {
      setVerifyFeedback(err instanceof Error ? err.message : 'Verification request failed.');
    } finally {
      setVerifyingOutcomes(false);
    }
  }

  function openPrefilledThesisForm() {
    const liveClose = latestLiveSnap?.primary?.metrics?.lastClose;
    const prec = latestLiveSnap?.primary?.precision ?? 2;
    const plan = analysis?.executionPlan;
    const tvShort = (tvSymbol.split(':')[1] ?? tvSymbol).toUpperCase();
    const planMatchesActiveSymbol =
      Boolean(plan) &&
      Boolean(analysis?.symbol) &&
      (analysis!.symbol.toUpperCase() === tvShort || analysis!.symbol.toUpperCase() === tvSymbol.toUpperCase());

    if (plan && planMatchesActiveSymbol) {
      setThesisBias(analysis?.verdict === 'BEARISH' ? 'BEARISH' : 'BULLISH');
      setThesisEntry(String(plan.entry));
      setThesisSl(String(plan.stopLoss));
      setThesisTp1(String(plan.tp1Neg1_0Sd));
      setThesisTp2(String(plan.tp2Neg2_0Sd));
    } else if (liveClose !== undefined) {
      const step = liveClose * 0.004;
      const defaultBias = latestLiveSnap?.primary?.latestSweep?.expectedDirection === 'BEARISH' ? 'BEARISH' : 'BULLISH';
      setThesisBias(defaultBias);
      setThesisEntry(String(liveClose));
      if (defaultBias === 'BEARISH') {
        setThesisSl(String(Number((liveClose + step).toFixed(prec))));
        setThesisTp1(String(Number((liveClose - step * 1.5).toFixed(prec))));
        setThesisTp2(String(Number((liveClose - step * 2.5).toFixed(prec))));
      } else {
        setThesisSl(String(Number((liveClose - step).toFixed(prec))));
        setThesisTp1(String(Number((liveClose + step * 1.5).toFixed(prec))));
        setThesisTp2(String(Number((liveClose + step * 2.5).toFixed(prec))));
      }
    }
    setShowLogThesisForm((prev) => !prev);
  }

  async function handleSaveThesisToMemory(e: FormEvent) {
    e.preventDefault();
    if (savingThesis) return;
    setSavingThesis(true);
    setVerifyFeedback(null);
    try {
      const resp = await fetch('/api/ict/asset-ledger/log-thesis', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          symbol: tvSymbol,
          sourceKind: 'MANUAL_THESIS',
          timeframesCaptured: frames.length > 0 ? frames.map((f) => f.timeframe) : [activeTvTf.slotName],
          bias: thesisBias,
          scenario: `Tracked IPDA ${thesisBias} Setup (${activeTvTf.slotName})`,
          poiZone: latestLiveSnap?.primary?.latestFvg
            ? `${latestLiveSnap.primary.latestFvg.direction} FVG [${latestLiveSnap.primary.latestFvg.low}-${latestLiveSnap.primary.latestFvg.high}]`
            : `${activeTvTf.slotName} Liquidity POI`,
          entryPrice: thesisEntry.trim() ? Number(thesisEntry) : undefined,
          stopLoss: thesisSl.trim() ? Number(thesisSl) : undefined,
          tp1: thesisTp1.trim() ? Number(thesisTp1) : undefined,
          tp2: thesisTp2.trim() ? Number(thesisTp2) : undefined,
          confluenceScore: analysis?.confluenceScore ?? 8,
          narrativeSummary:
            thesisNotes.trim() ||
            `Tracked ${tvSymbol} ${thesisBias} IPDA setup from ${activeTvTf.slotName} walkthrough.`,
          lastKnownPrice: latestLiveSnap?.primary?.metrics?.lastClose ?? undefined,
        }),
      });
      const data = await resp.json();
      if (resp.ok && data.ok) {
        setDossier(data.dossier);
        setAllSummaries(data.summaries ?? []);
        setThesisNotes('');
        setShowLogThesisForm(false);
        setVerifyFeedback(`Saved ${data.dossier.symbol} thesis to persistent IPDA Asset Memory.`);
      } else {
        setVerifyFeedback(data.error ?? 'Failed to save thesis.');
      }
    } finally {
      setSavingThesis(false);
    }
  }

  async function handleDeleteAnalysisRecord(analysisId: string) {
    const encodedSym = encodeURIComponent(tvSymbol);
    const resp = await fetch(`/api/ict/asset-ledger/${encodedSym}/${analysisId}`, { method: 'DELETE' });
    if (resp.ok) {
      const data = await resp.json();
      setDossier(data.dossier ?? null);
      setAllSummaries(data.summaries ?? []);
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
    void fetch('/api/ict/day-trader-skill/status')
      .then((r) => r.json())
      .then((d) => {
        if (d.ok && d.status) setSkillStatus(d.status as DayTraderSkillStatusView);
      })
      .catch(() => {});
    if (liveFeedVisionEnabled) {
      void fetchAndCaptureTf(tvSymbol, correlatedSmtSymbol, activeTvTf.slotName, false, true);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  function loadPreset(preset: 'NQ' | 'EURUSD' | 'V75') {
    if (preset === 'V75') {
      setTvSymbol('DERIV:VOLATILITY_75_INDEX');
      setCorrelatedSmtSymbol('DERIV:VOLATILITY_100_INDEX');
      setSymbol('VOLATILITY_75_INDEX');
      setTimeframe('5M');
      void fetchAndCaptureTf('DERIV:VOLATILITY_75_INDEX', 'DERIV:VOLATILITY_100_INDEX', activeTvTf.slotName, false, true);
      return;
    }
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
      void fetchAndCaptureTf('CAPITALCOM:US100', 'CAPITALCOM:US500', activeTvTf.slotName, false, false);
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
      void fetchAndCaptureTf('FX:EURUSD', 'CAPITALCOM:DXY', activeTvTf.slotName, false, false);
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
      syncQuantPanel = false,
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

        if (syncQuantPanel && snap.primary.candles.length >= 10 && snap.primary.metrics) {
          const recentCandles = snap.primary.candles.slice(-24);
          const m = snap.primary.metrics;
          const prec = snap.primary.precision ?? 2;
          const derivedBias: Bias =
            snap.primary.latestSweep?.expectedDirection === 'BEARISH'
              ? 'BEARISH'
              : snap.primary.latestSweep?.expectedDirection === 'BULLISH'
                ? 'BULLISH'
                : m.zoneLabel === 'PREMIUM'
                  ? 'BEARISH'
                  : 'BULLISH';
          const shortSym = (snap.primary.tvSymbol.split(':')[1] ?? snap.primary.tvSymbol).toUpperCase();
          const highStr = m.rangeHigh.toFixed(prec);
          const lowStr = m.rangeLow.toFixed(prec);
          const slBuf = Number(((m.rangeHigh - m.rangeLow) * 0.015).toFixed(prec));
          const slBufStr = String(slBuf > 0 ? slBuf : prec >= 4 ? 0.0002 : 0.5);
          const mappedTf = ['1M', '5M', '15M', '1H', '4H', 'Daily'].includes(tfSlot) ? tfSlot : '5M';

          setSymbol(shortSym);
          setTimeframe(mappedTf);
          setHtfBias(derivedBias);
          setCandles(recentCandles);
          setAnchorHighInput(highStr);
          setAnchorLowInput(lowStr);
          setSlBufferInput(slBufStr);
          void runQuantitativeEngine(
            recentCandles,
            derivedBias,
            highStr,
            lowStr,
            shortSym,
            slBufStr,
            mappedTf,
            prec,
          );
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
    // eslint-disable-next-line react-hooks/exhaustive-deps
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
      void fetchAndCaptureTf(normalized, nextCorr, activeTvTf.slotName, false, true);
    },
    [activeTvTf.slotName, fetchAndCaptureTf],
  );

  const handleCorrelatedSmtChange = useCallback(
    (nextCorrSym: string) => {
      const normalizedCorr = normalizeTradingViewSymbol(nextCorrSym);
      setCorrelatedSmtSymbol(normalizedCorr);
      if (liveFeedVisionEnabled) {
        void fetchAndCaptureTf(tvSymbol, normalizedCorr, activeTvTf.slotName, false, false);
      }
    },
    [activeTvTf.slotName, fetchAndCaptureTf, liveFeedVisionEnabled, tvSymbol],
  );

  const handleTvTimeframeChange = useCallback(
    (nextTf: TvTimeframeOption, announceOverride?: boolean) => {
      setActiveTvTf(nextTf);
      setSelectedSlotTf(nextTf.slotName);
      if (liveFeedVisionEnabled) {
        const shouldAnnounce =
          typeof announceOverride === 'boolean' ? announceOverride : autoNarrateTf && voiceStatus === 'live';
        const shouldSyncQuant = symbol !== 'NQ1!' && symbol !== 'EURUSD';
        void fetchAndCaptureTf(tvSymbol, correlatedSmtSymbol, nextTf.slotName, shouldAnnounce, shouldSyncQuant);
      }
    },
    [autoNarrateTf, correlatedSmtSymbol, fetchAndCaptureTf, liveFeedVisionEnabled, symbol, tvSymbol, voiceStatus],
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
            accountBudgetUsd: Number(accountBudgetRef.current) || 5000,
          }),
        });
        const data = await resp.json();
        if (!resp.ok || !data.ok) {
          setAiError(data.error ?? 'Multimodal chart analysis failed.');
          return;
        }
        setAiReport(data.analysis);
        if (data.dayTraderValidation) {
          setDayTraderSuite(data.dayTraderValidation);
        }
        if (data.dossier) {
          setDossier(data.dossier);
          void refreshAssetLedger(tvSymbol);
        }
        setCopilotMessages((prev) => [
          ...prev,
          {
            id: `${Date.now()}-master`,
            role: 'jarvis',
            timeframe: activeTvTf.slotName,
            text: `Completed full 10-Section + 9.5 MASTER STANDARD ANALYSIS for ${tvSymbol} and archived it to persistent IPDA Asset Memory.`,
          },
        ]);
      } catch (err) {
        setAiError(err instanceof Error ? err.message : 'Request failed.');
      } finally {
        setAiLoading(false);
      }
    },
    [
      accountBudgetInput,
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
        void fetchAndCaptureTf(nextSym, nextCorr, matchedTf.slotName, false, Boolean(directive.symbol));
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

  const handleChartIframeLoaded = useCallback(
    (info: { symbol: string; tvInterval: string; slotName: string; embedUrl: string }) => {
      lastLoadedTvKeyRef.current = `${info.symbol}|${info.tvInterval}`;
      if (tvLoadWaiterRef.current && tvLoadWaiterRef.current.expectedInterval === info.tvInterval) {
        const resolve = tvLoadWaiterRef.current.resolve;
        tvLoadWaiterRef.current = null;
        resolve();
      }
    },
    [],
  );

  function waitForTvChartToLoad(targetSym: string, targetTvInterval: string, timeoutMs = 6000): Promise<void> {
    const normalizedSym = normalizeTradingViewSymbol(targetSym);
    const key = `${normalizedSym}|${targetTvInterval}`;
    if (lastLoadedTvKeyRef.current === key) {
      return Promise.resolve();
    }
    return new Promise((resolve) => {
      const timer = window.setTimeout(() => {
        if (tvLoadWaiterRef.current?.expectedInterval === targetTvInterval) {
          tvLoadWaiterRef.current = null;
        }
        resolve();
      }, timeoutMs);
      tvLoadWaiterRef.current = {
        expectedInterval: targetTvInterval,
        resolve: () => {
          window.clearTimeout(timer);
          resolve();
        },
      };
    });
  }

  function handleStopAutoScan() {
    cancelAutoScanRef.current = true;
    if (tvLoadWaiterRef.current) {
      const resolve = tvLoadWaiterRef.current.resolve;
      tvLoadWaiterRef.current = null;
      resolve();
    }
  }

  async function handleAutoScanAll8Tfs() {
    if (autoScanLoading || aiLoading) return;
    cancelAutoScanRef.current = false;
    setAutoScanLoading(true);
    setAiError(null);
    setAiReport(null);
    setFrames([]);

    const sleep = (ms: number) => new Promise((resolve) => window.setTimeout(resolve, ms));
    const collected: UploadedFrame[] = [];

    try {
      for (let idx = 0; idx < TOP_DOWN_SEQUENCE.length; idx++) {
        if (cancelAutoScanRef.current) break;

        const tfSlot = TOP_DOWN_SEQUENCE[idx];
        const tfObj = TV_TIMEFRAMES.find((t) => t.slotName === tfSlot);
        const tvInterval = tfObj?.tvInterval ?? '5';

        if (tfObj) {
          setActiveTvTf(tfObj);
          setSelectedSlotTf(tfObj.slotName);
        }

        setScanProgress({
          step: idx + 1,
          total: TOP_DOWN_SEQUENCE.length,
          timeframe: tfSlot,
          phase: 'WAITING_TV_LOAD',
          statusText: `Step ${idx + 1}/8 (${tfSlot}): Loading TradingView chart & waiting for candles to render...`,
        });

        // Wait for the TradingView iframe to fire onLoad for this interval, then allow chart canvas settle
        await waitForTvChartToLoad(tvSymbol, tvInterval, 6500);
        if (cancelAutoScanRef.current) break;
        await sleep(850);
        if (cancelAutoScanRef.current) break;

        setScanProgress({
          step: idx + 1,
          total: TOP_DOWN_SEQUENCE.length,
          timeframe: tfSlot,
          phase: 'CAPTURING_CHART',
          statusText: `Step ${idx + 1}/8 (${tfSlot}): Chart loaded — capturing OHLC structure, PD arrays & SMT state...`,
        });

        if (pixelCapturerRef.current) {
          pixelCapturerRef.current(tfSlot);
        }

        const shouldSyncQuant = tfSlot === '5M' || tfSlot === '1M';
        let frame = await fetchAndCaptureTf(tvSymbol, correlatedSmtSymbol, tfSlot, false, shouldSyncQuant);
        if (!frame && !cancelAutoScanRef.current) {
          await sleep(450);
          frame = await fetchAndCaptureTf(tvSymbol, correlatedSmtSymbol, tfSlot, false, shouldSyncQuant);
        }
        if (frame) {
          collected.push(frame);
        }
        await sleep(250);
      }

      if (cancelAutoScanRef.current) {
        setAiError(
          `Auto-Scan paused by operator. Captured ${collected.length} chart frame(s) — you can resume or run the 10-Section analysis with the captured stack.`,
        );
        return;
      }

      if (collected.length > 0) {
        setScanProgress({
          step: TOP_DOWN_SEQUENCE.length,
          total: TOP_DOWN_SEQUENCE.length,
          timeframe: '1M',
          phase: 'RUNNING_REPORT',
          statusText: `All ${collected.length} charts loaded & scanned (Monthly -> 1M). Synthesizing 10-Section Master Standard Analysis...`,
        });
        await handleAnalyzeChartStack(collected);
      } else {
        setAiError(
          'Live candle feeds could not be reached for Auto-Scan. Paste screenshots (Ctrl+V) or attach images to run the 10-Section analysis.',
        );
      }
    } finally {
      setAutoScanLoading(false);
      setScanProgress(null);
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
          <h2 className="text-lg font-display font-semibold tracking-tight text-[#161B18] dark:text-[#E8ECE9]">
            ICT 2022 + DexterLab Quantitative Market Desk
          </h2>
          <p className="text-xs text-[#646D67] dark:text-[#8E9892] mt-0.5">
            Live TradingView desk, guided Monthly -&gt; 1M top-down Co-Pilot voice/vision walkthrough, and 10-Section + 9.5 Master Standard Analysis.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => loadPreset('V75')}
            className="ac-primary-btn px-3 py-1.5 rounded-xl text-xs font-medium cursor-pointer whitespace-nowrap"
          >
            Focus V75 (Deriv)
          </button>
          <button
            type="button"
            onClick={() => loadPreset('NQ')}
            className="ac-glass-btn px-3 py-1.5 rounded-xl text-xs font-medium cursor-pointer whitespace-nowrap"
          >
            Load NQ1! Bearish Sample
          </button>
          <button
            type="button"
            onClick={() => loadPreset('EURUSD')}
            className="ac-glass-btn px-3 py-1.5 rounded-xl text-xs font-medium cursor-pointer whitespace-nowrap"
          >
            Load EURUSD Bullish Sample
          </button>
        </div>
      </div>

      {/* Guided 8-Step Top-Down Progression Stepper (Monthly -> 1M) */}
      <section className="ac-surface rounded-2xl p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <Layers className="w-4 h-4 text-[#2A8556] dark:text-[#5DBE8A]" aria-hidden="true" />
            <div>
              <h3 className="text-xs font-semibold uppercase tracking-wider text-[#161B18] dark:text-[#E8ECE9] font-mono">
                Top-Down Walkthrough (Monthly -&gt; 1M Execution Gate)
              </h3>
              <p className="text-[11px] text-[#646D67] dark:text-[#8E9892] font-mono">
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
              className="ac-glass-btn inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-medium cursor-pointer"
            >
              <Play className="w-3.5 h-3.5 text-[#2A8556] dark:text-[#5DBE8A]" aria-hidden="true" />
              Start Top-Down (Monthly)
            </button>

            {nextTopDownTf && (
              <button
                type="button"
                onClick={handleStepNextTf}
                className="ac-glass-btn inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-medium cursor-pointer"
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
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-medium bg-amber-500/15 text-amber-700 dark:text-amber-200 border border-amber-500/45 hover:bg-amber-500/25 disabled:opacity-50 cursor-pointer"
              >
                <Sparkles className="w-3.5 h-3.5" aria-hidden="true" />
                {aiLoading ? 'Analyzing...' : '1M Verdict: Run 10-Section'}
              </button>
            )}

            {autoScanLoading ? (
              <button
                type="button"
                onClick={handleStopAutoScan}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-medium bg-rose-500/15 text-rose-700 dark:text-rose-200 border border-rose-500/45 hover:bg-rose-500/25 cursor-pointer"
              >
                <Square className="w-3 h-3" aria-hidden="true" />
                Stop Scan ({scanProgress?.step ?? 0}/8)
              </button>
            ) : (
              <button
                type="button"
                disabled={aiLoading}
                onClick={() => void handleAutoScanAll8Tfs()}
                className="ac-primary-btn inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-medium disabled:opacity-50 cursor-pointer"
              >
                <Sparkles className="w-3.5 h-3.5" aria-hidden="true" />
                Auto-Scan All 8 TFs (M -&gt; 1M)
              </button>
            )}
          </div>
        </div>

        {scanProgress && (
          <div
            data-testid="ict-autoscan-progress"
            className="ac-surface-muted p-2.5 rounded-xl space-y-1.5 text-xs font-mono"
          >
            <div className="flex items-center justify-between gap-2 text-[#161B18] dark:text-[#E8ECE9]">
              <span className="inline-flex items-center gap-2">
                <Loader2 className="w-3.5 h-3.5 animate-spin text-[#2A8556] dark:text-[#5DBE8A]" aria-hidden="true" />
                {scanProgress.statusText}
              </span>
              <span className="tabular-nums text-[#2A8556] dark:text-[#5DBE8A]">
                {scanProgress.step} / {scanProgress.total}
              </span>
            </div>
            <div className="h-1.5 rounded-full bg-black/10 dark:bg-white/10 overflow-hidden">
              <div
                className="h-full bg-[#2A8556] dark:bg-[#5DBE8A] transition-all duration-300"
                style={{ width: `${Math.round((scanProgress.step / scanProgress.total) * 100)}%` }}
              />
            </div>
          </div>
        )}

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
                className={`px-2 py-1.5 rounded-lg border text-xs font-mono flex items-center justify-between cursor-pointer transition-colors ${
                  isCurrent
                    ? 'bg-[#1C211E] text-white border-[#1C211E] dark:bg-[#2C322E] dark:border-[#5DBE8A]/50 dark:text-[#E8ECE9] font-semibold'
                    : isCaptured
                      ? 'bg-emerald-500/10 border-emerald-500/35 text-[#2A8556] dark:text-emerald-200'
                      : 'ac-surface-muted text-[#646D67] dark:text-[#8E9892] hover:text-[#161B18] dark:hover:text-[#E8ECE9]'
                }`}
              >
                <span>
                  {idx + 1}. {slot}
                </span>
                {isCaptured && <CheckCircle2 className="w-3.5 h-3.5 text-[#2A8556] dark:text-[#5DBE8A] shrink-0" aria-hidden="true" />}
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
        onCorrelatedSymbolChange={handleCorrelatedSmtChange}
        activeTf={activeTvTf}
        onTimeframeChange={(tf) => handleTvTimeframeChange(tf)}
        showSmtChart={showSmtChart}
        onToggleSmtChart={setShowSmtChart}
        nyTime={nyTime}
        liveFeedVisionEnabled={liveFeedVisionEnabled}
        onToggleLiveFeedVision={setLiveFeedVisionEnabled}
        onFrameCaptured={handleFrameCaptured}
        onFeedSnapshotUpdated={setLatestLiveSnap}
        externalSnapshot={latestLiveSnap}
        onChartIframeLoaded={handleChartIframeLoaded}
        onRegisterPixelCapturer={(fn) => {
          pixelCapturerRef.current = fn;
        }}
        themeMode={themeMode}
        voiceStatus={voiceStatus}
        onSendLiveVisionFrame={onSendLiveVisionFrame}
      />

      {/* Dedicated In-Module Talk with JARVIS — Live Top-Down Co-Pilot Dock */}
      <section
        data-testid="ict-jarvis-copilot"
        className="ac-surface rounded-2xl p-4 space-y-3"
      >
        <div className="flex flex-wrap items-center justify-between gap-3 pb-2.5 border-b border-black/[0.08] dark:border-white/[0.08]">
          <div>
            <h3 className="text-sm font-display font-semibold text-[#161B18] dark:text-[#E8ECE9]">
              Talk with JARVIS — Live ICT Co-Pilot ({tvSymbol} · {activeTvTf.slotName})
            </h3>
            <p className="text-[11px] font-mono text-[#646D67] dark:text-[#8E9892] mt-0.5">
              {voiceStatus === 'live'
                ? voiceLinkMode === 'duplex_mic'
                  ? 'LIVE MIC + VISION: Speak naturally as we navigate timeframes together.'
                  : 'LIVE AUDIO CO-PILOT + VISION: JARVIS responds aloud while reading each timeframe.'
                : 'Use Live Audio Co-Pilot, Engage Mic Voice, or type below — JARVIS sees your active chart timeframe.'}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <label className="inline-flex items-center gap-1.5 text-[11px] font-mono text-[#646D67] dark:text-[#CBD3CE] cursor-pointer select-none">
              <input
                type="checkbox"
                checked={autoNarrateTf}
                onChange={(e) => setAutoNarrateTf(e.target.checked)}
                className="accent-[#2A8556] dark:accent-[#5DBE8A]"
              />
              Narrate on TF Switch
            </label>

            <label className="inline-flex items-center gap-1.5 text-[11px] font-mono text-[#646D67] dark:text-[#CBD3CE] cursor-pointer select-none">
              <input
                type="checkbox"
                checked={speakCopilotReplies}
                onChange={(e) => setSpeakCopilotReplies(e.target.checked)}
                className="accent-[#2A8556] dark:accent-[#5DBE8A]"
              />
              Speak Replies
            </label>

            {voiceStatus === 'live' ? (
              <>
                {voiceLinkMode === 'duplex_mic' && onToggleMute && (
                  <button
                    type="button"
                    onClick={onToggleMute}
                    className={`inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl text-xs font-medium border cursor-pointer ${
                      muted
                        ? 'bg-amber-500/15 text-amber-700 dark:text-amber-200 border-amber-500/40'
                        : 'ac-glass-btn'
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
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-medium bg-rose-500/15 text-rose-700 dark:text-rose-200 border border-rose-500/40 hover:bg-rose-500/25 cursor-pointer"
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
                    className="ac-primary-btn inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-medium disabled:opacity-50 cursor-pointer"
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
                    className="ac-glass-btn inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-medium disabled:opacity-50 cursor-pointer"
                  >
                    <Mic className="w-3.5 h-3.5 text-[#2A8556] dark:text-[#5DBE8A]" aria-hidden="true" />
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
            className="p-2.5 rounded-xl bg-amber-500/10 border border-amber-500/35 text-xs font-mono text-amber-800 dark:text-amber-200 flex flex-wrap items-center justify-between gap-2"
          >
            <span>
              {voiceError} (You can still use <strong>Connect Audio + Chat Co-Pilot</strong> or type right below.)
            </span>
            {typeof window !== 'undefined' && (
              <a
                href={window.location.href}
                target="_blank"
                rel="noopener noreferrer"
                className="ac-glass-btn inline-flex items-center gap-1 px-2.5 py-1 rounded-lg"
              >
                <ExternalLink className="w-3 h-3" aria-hidden="true" />
                Open Standalone Tab
              </a>
            )}
          </div>
        )}

        {(liveInputTranscript || liveOutputTranscript || copilotMessages.length > 0) && (
          <div className="ac-surface-muted p-3 rounded-xl space-y-2 max-h-56 overflow-y-auto text-xs font-mono">
            {copilotMessages.map((msg) => (
              <div
                key={msg.id}
                className={
                  msg.role === 'user'
                    ? 'text-sky-700 dark:text-sky-300'
                    : 'text-[#161B18] dark:text-[#E8ECE9] whitespace-pre-wrap leading-relaxed'
                }
              >
                <span className="text-[#646D67] dark:text-[#8E9892] mr-2">
                  [{msg.timeframe}] {msg.role === 'user' ? 'YOU:' : 'JARVIS:'}
                </span>
                {msg.text}
              </div>
            ))}
            {liveInputTranscript && (
              <div className="text-sky-700 dark:text-sky-300">
                <span className="text-[#646D67] dark:text-[#8E9892] mr-2">YOU (MIC):</span>
                {liveInputTranscript}
              </div>
            )}
            {liveOutputTranscript && (
              <div className="text-[#2A8556] dark:text-[#5DBE8A]">
                <span className="text-[#646D67] dark:text-[#8E9892] mr-2">JARVIS (LIVE):</span>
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
            className="ac-glass-btn px-2.5 py-1 rounded-lg text-[11px] font-mono cursor-pointer"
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
            className="ac-glass-btn px-2.5 py-1 rounded-lg text-[11px] font-mono text-amber-700 dark:text-amber-300 cursor-pointer"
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
            className="ac-glass-btn px-2.5 py-1 rounded-lg text-[11px] font-mono text-[#2A8556] dark:text-[#5DBE8A] cursor-pointer"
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
            className="flex-1 bg-white dark:bg-[#0B100E] border border-black/15 dark:border-white/15 rounded-xl px-3 py-2 text-xs font-mono text-[#161B18] dark:text-[#E8ECE9] focus:outline-none focus:border-[#2A8556] dark:focus:border-[#5DBE8A]"
          />
          <button
            type="submit"
            disabled={copilotLoading || !copilotInput.trim()}
            className="ac-primary-btn inline-flex items-center gap-1.5 px-4 py-2 rounded-xl text-xs font-medium disabled:opacity-45 cursor-pointer whitespace-nowrap"
          >
            <Send className="w-3.5 h-3.5" aria-hidden="true" />
            {copilotLoading ? 'Analyzing...' : 'Send'}
          </button>
        </form>
      </section>

      {/* IPDA Algorithmic Engine & Persistent Per-Asset Dossier */}
      <section
        data-testid="ipda-asset-dossier-panel"
        className="ac-surface rounded-2xl p-4 space-y-4"
      >
        <div className="flex flex-wrap items-center justify-between gap-3 pb-3 border-b border-black/[0.08] dark:border-white/[0.08]">
          <div className="flex items-center gap-2.5">
            <History className="w-4 h-4 text-[#2A8556] dark:text-[#5DBE8A]" aria-hidden="true" />
            <div>
              <h3 className="text-sm font-display font-semibold text-[#161B18] dark:text-[#E8ECE9]">
                IPDA Engine &amp; Persistent Asset Memory ({normalizeTradingViewSymbol(tvSymbol)})
              </h3>
              <p className="text-[11px] font-mono text-[#646D67] dark:text-[#8E9892] mt-0.5">
                Tracks Smart Money intent from Analysis #1 upward, evaluates TP1/TP2/TP3 vs SL outcomes, and learns whether delivery remains in line with analysis.
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={openPrefilledThesisForm}
              className="ac-glass-btn inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-medium cursor-pointer"
            >
              <BookmarkPlus className="w-3.5 h-3.5 text-[#2A8556] dark:text-[#5DBE8A]" aria-hidden="true" />
              Save Thesis to Memory
            </button>
            <button
              type="button"
              disabled={verifyingOutcomes}
              onClick={() => void handleVerifyAssetOutcomes(tvSymbol)}
              className="ac-primary-btn inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-medium disabled:opacity-50 cursor-pointer"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${verifyingOutcomes ? 'animate-spin' : ''}`} aria-hidden="true" />
              {verifyingOutcomes ? 'Auditing Live Delivery...' : 'Verify Outcomes & Learn Now'}
            </button>
          </div>
        </div>

        {/* IPDA Time Engine + 20/40/60-Day Dealing Matrix */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
          <div className="lg:col-span-5 ac-surface-muted p-3 rounded-xl space-y-2 text-xs font-mono">
            <div className="flex items-center justify-between">
              <span className="text-[#2A8556] dark:text-[#5DBE8A] uppercase tracking-wider font-semibold flex items-center gap-1.5">
                <Activity className="w-3.5 h-3.5" aria-hidden="true" />
                IPDA Time &amp; Quarterly Engine
              </span>
              <span className="text-[11px] text-[#646D67] dark:text-[#8E9892]">{ipdaTimeLive.nyHourMinute}</span>
            </div>
            <div className="grid grid-cols-2 gap-2 pt-1">
              <div>
                <div className="text-[11px] text-[#646D67] dark:text-[#8E9892]">Macro Quarter</div>
                <div className="text-[#161B18] dark:text-[#E8ECE9]">{ipdaTimeLive.macroQuarter}</div>
              </div>
              <div>
                <div className="text-[11px] text-[#646D67] dark:text-[#8E9892]">AMDX Phase / Block</div>
                <div className="text-amber-700 dark:text-amber-300">{ipdaTimeLive.quarterlyPhase} · {ipdaTimeLive.ninetyMinBlock}</div>
              </div>
              <div>
                <div className="text-[11px] text-[#646D67] dark:text-[#8E9892]">Macro Window</div>
                <div className="text-[#2A8556] dark:text-[#5DBE8A]">{ipdaTimeLive.activeMacroWindow ?? 'Inter-Macro Transition'}</div>
              </div>
              <div>
                <div className="text-[11px] text-[#646D67] dark:text-[#8E9892]">Delivery Mode</div>
                <div className="text-teal-700 dark:text-cyan-200">{ipdaTimeLive.sessionProfileMode}</div>
              </div>
            </div>
            {ipdaTimeLive.cautionFlags.length > 0 && (
              <div className="text-[11px] text-amber-700 dark:text-amber-300 pt-1 border-t border-black/[0.08] dark:border-white/[0.08]">
                {ipdaTimeLive.cautionFlags.join(' ')}
              </div>
            )}
          </div>

          <div className="lg:col-span-7 ac-surface-muted p-3 rounded-xl space-y-2 text-xs font-mono">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-[#2A8556] dark:text-[#5DBE8A] uppercase tracking-wider font-semibold">
                IPDA 20 / 40 / 60-Day Dealing Ranges
              </span>
              {latestLiveSnap?.ipdaLookback && (
                <span className="text-[11px] text-[#646D67] dark:text-[#8E9892]">
                  Daily FVGs Open: <span className="text-[#2A8556] dark:text-[#5DBE8A]">{latestLiveSnap.ipdaLookback.openDailyFvgCount}</span>
                </span>
              )}
            </div>
            {!latestLiveSnap?.ipdaLookback ? (
              <div className="text-[#646D67] dark:text-[#8E9892] py-2">
                Capture or load live candles to compute 20/40/60-day IPDA dealing ranges for {tvSymbol}.
              </div>
            ) : (
              <>
                <div className="overflow-x-auto">
                  <table className="w-full text-[11px] tabular-nums">
                    <thead>
                      <tr className="text-[#646D67] dark:text-[#8E9892] border-b border-black/[0.08] dark:border-white/[0.08]">
                        <th className="py-1 text-left font-medium">Window</th>
                        <th className="py-1 text-right font-medium">Low (SSL)</th>
                        <th className="py-1 text-right font-medium">50% EQ</th>
                        <th className="py-1 text-right font-medium">High (BSL)</th>
                        <th className="py-1 text-right font-medium">Zone</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-black/[0.06] dark:divide-white/[0.06]">
                      {latestLiveSnap.ipdaLookback.windows.map((w) => (
                        <tr key={w.lookbackDays}>
                          <td className="py-1 text-[#161B18] dark:text-[#E8ECE9]">{w.lookbackDays}D Range</td>
                          <td className="py-1 text-right text-[#646D67] dark:text-[#CBD3CE]">{w.low}</td>
                          <td className="py-1 text-right text-teal-700 dark:text-cyan-300">{w.equilibrium50}</td>
                          <td className="py-1 text-right text-[#646D67] dark:text-[#CBD3CE]">{w.high}</td>
                          <td
                            className={`py-1 text-right font-semibold ${
                              w.zone === 'DISCOUNT'
                                ? 'text-[#2A8556] dark:text-emerald-400'
                                : w.zone === 'PREMIUM'
                                  ? 'text-rose-600 dark:text-rose-400'
                                  : 'text-amber-700 dark:text-amber-300'
                            }`}
                          >
                            {w.zone} ({w.positionPct}%)
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
                <div className="text-[11px] text-[#353C38] dark:text-[#CBD3CE] pt-1 border-t border-black/[0.08] dark:border-white/[0.08]">
                  {latestLiveSnap.ipdaLookback.dominantDrawNote}
                </div>
              </>
            )}
          </div>
        </div>

        {/* Inline Manual / Quant Thesis Logger */}
        {showLogThesisForm && (
          <form
            onSubmit={handleSaveThesisToMemory}
            className="ac-surface-muted p-3 rounded-xl space-y-3 text-xs font-mono"
          >
            <div className="text-[#161B18] dark:text-[#E8ECE9] font-semibold">
              Save Tracked IPDA Thesis for {normalizeTradingViewSymbol(tvSymbol)}
            </div>
            <div className="grid grid-cols-2 sm:grid-cols-5 gap-2.5">
              <div>
                <label htmlFor="thesis-bias" className="block text-[11px] text-[#646D67] dark:text-[#8E9892] mb-1">
                  Bias
                </label>
                <select
                  id="thesis-bias"
                  value={thesisBias}
                  onChange={(e) => setThesisBias(e.target.value as 'BULLISH' | 'BEARISH')}
                  className="w-full bg-white dark:bg-[#0B100E] border border-black/15 dark:border-white/15 rounded-lg px-2 py-1 text-[#161B18] dark:text-[#E8ECE9]"
                >
                  <option value="BULLISH">BULLISH</option>
                  <option value="BEARISH">BEARISH</option>
                </select>
              </div>
              <div>
                <label htmlFor="thesis-entry" className="block text-[11px] text-[#646D67] dark:text-[#8E9892] mb-1">
                  Entry
                </label>
                <input
                  id="thesis-entry"
                  type="number"
                  step="any"
                  required
                  value={thesisEntry}
                  onChange={(e) => setThesisEntry(e.target.value)}
                  className="w-full bg-white dark:bg-[#0B100E] border border-black/15 dark:border-white/15 rounded-lg px-2 py-1 text-[#161B18] dark:text-[#E8ECE9] tabular-nums"
                />
              </div>
              <div>
                <label htmlFor="thesis-sl" className="block text-[11px] text-[#646D67] dark:text-[#8E9892] mb-1">
                  Hard SL
                </label>
                <input
                  id="thesis-sl"
                  type="number"
                  step="any"
                  required
                  value={thesisSl}
                  onChange={(e) => setThesisSl(e.target.value)}
                  className="w-full bg-white dark:bg-[#0B100E] border border-black/15 dark:border-white/15 rounded-lg px-2 py-1 text-[#161B18] dark:text-[#E8ECE9] tabular-nums"
                />
              </div>
              <div>
                <label htmlFor="thesis-tp1" className="block text-[11px] text-[#646D67] dark:text-[#8E9892] mb-1">
                  TP1 (-1.0 SD)
                </label>
                <input
                  id="thesis-tp1"
                  type="number"
                  step="any"
                  value={thesisTp1}
                  onChange={(e) => setThesisTp1(e.target.value)}
                  className="w-full bg-white dark:bg-[#0B100E] border border-black/15 dark:border-white/15 rounded-lg px-2 py-1 text-[#161B18] dark:text-[#E8ECE9] tabular-nums"
                />
              </div>
              <div>
                <label htmlFor="thesis-tp2" className="block text-[11px] text-[#646D67] dark:text-[#8E9892] mb-1">
                  TP2 (-2.0 SD)
                </label>
                <input
                  id="thesis-tp2"
                  type="number"
                  step="any"
                  value={thesisTp2}
                  onChange={(e) => setThesisTp2(e.target.value)}
                  className="w-full bg-white dark:bg-[#0B100E] border border-black/15 dark:border-white/15 rounded-lg px-2 py-1 text-[#161B18] dark:text-[#E8ECE9] tabular-nums"
                />
              </div>
            </div>
            <div className="flex flex-wrap gap-2">
              <input
                type="text"
                value={thesisNotes}
                onChange={(e) => setThesisNotes(e.target.value)}
                placeholder="Smart Money narrative / POI / liquidity context..."
                className="flex-1 min-w-[220px] bg-white dark:bg-[#0B100E] border border-black/15 dark:border-white/15 rounded-lg px-2.5 py-1.5 text-[#161B18] dark:text-[#E8ECE9]"
              />
              <button
                type="submit"
                disabled={savingThesis}
                className="ac-primary-btn px-3 py-1.5 rounded-lg cursor-pointer"
              >
                {savingThesis ? 'Saving...' : 'Record to Asset Memory'}
              </button>
            </div>
          </form>
        )}

        {verifyFeedback && (
          <div role="status" className="p-2.5 rounded-xl bg-emerald-500/10 border border-emerald-500/35 text-xs font-mono text-[#2A8556] dark:text-[#5DBE8A]">
            {verifyFeedback}
          </div>
        )}

        {/* Tracked Assets Selector */}
        {allSummaries.length > 0 && (
          <div className="flex flex-wrap items-center gap-1.5 text-xs font-mono">
            <span className="text-[#646D67] dark:text-[#8E9892] mr-1">Tracked Assets:</span>
            {allSummaries.map((s) => (
              <button
                key={s.symbol}
                type="button"
                onClick={() => handleTvSymbolChange(s.symbol)}
                className={`px-2.5 py-1 rounded-lg border cursor-pointer ${
                  normalizeTradingViewSymbol(tvSymbol) === s.symbol
                    ? 'bg-[#1C211E] text-white border-[#1C211E] dark:bg-[#2C322E] dark:border-[#5DBE8A]/45 dark:text-[#E8ECE9]'
                    : 'ac-glass-btn'
                }`}
              >
                {s.symbol} ({s.analysesCount})
              </button>
            ))}
          </div>
        )}

        {/* Dossier Content */}
        {!dossier || dossier.analyses.length === 0 ? (
          <div className="ac-surface-muted p-3 rounded-xl text-xs font-mono text-[#646D67] dark:text-[#8E9892]">
            No historical analyses stored yet for {normalizeTradingViewSymbol(tvSymbol)}. Run the 10-Section Analysis or click &ldquo;Save Thesis to Memory&rdquo; to start tracking Smart Money continuity for this asset.
          </div>
        ) : (
          <div className="space-y-3">
            <div className="ac-surface-muted p-3 rounded-xl flex flex-wrap items-center justify-between gap-2 text-xs font-mono">
              <div className="space-y-0.5">
                <div className="text-[#646D67] dark:text-[#8E9892]">
                  Running Smart Money Thesis ({dossier.analyses.length} analyses tracked · Last Price:{' '}
                  <span className="text-[#161B18] dark:text-[#E8ECE9]">{dossier.lastKnownPrice ?? 'n/a'}</span>):
                </div>
                <div className="text-teal-700 dark:text-cyan-200">{dossier.dominantSmartMoneyThesis}</div>
              </div>
              <span
                className={`px-2.5 py-1 rounded-lg border text-[11px] font-semibold ${
                  dossier.currentIpdaAlignment === 'IN_LINE_WITH_ANALYSIS'
                    ? 'bg-emerald-500/15 text-[#2A8556] dark:text-emerald-300 border-emerald-500/40'
                    : dossier.currentIpdaAlignment === 'PARTIAL_RETRACTION'
                      ? 'bg-amber-500/15 text-amber-700 dark:text-amber-300 border-amber-500/40'
                      : 'bg-rose-500/15 text-rose-700 dark:text-rose-300 border-rose-500/40'
                }`}
              >
                {dossier.currentIpdaAlignment}
              </span>
            </div>

            {dossier.lessonsLearned.length > 0 && (
              <div className="ac-surface-muted p-3 rounded-xl space-y-1 text-xs font-mono">
                <div className="text-[#2A8556] dark:text-[#5DBE8A] text-[11px] uppercase tracking-wider font-semibold">
                  Learned Algorithmic Lessons ({dossier.symbol})
                </div>
                {dossier.lessonsLearned.slice(0, 4).map((lesson, idx) => (
                  <div key={idx} className="text-[#161B18] dark:text-[#E8ECE9]">
                    • {lesson}
                  </div>
                ))}
              </div>
            )}

            <div className="space-y-2 max-h-72 overflow-y-auto pr-1">
              {dossier.analyses.map((rec) => (
                <div
                  key={rec.id}
                  className="ac-surface-muted p-3 rounded-xl space-y-1.5 text-xs font-mono"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-2">
                      <span
                        className={`px-1.5 py-0.5 rounded text-[11px] ${
                          rec.bias === 'BULLISH'
                            ? 'bg-emerald-500/15 text-[#2A8556] dark:text-emerald-300'
                            : rec.bias === 'BEARISH'
                              ? 'bg-rose-500/15 text-rose-700 dark:text-rose-300'
                              : 'bg-black/5 dark:bg-white/5 text-[#646D67] dark:text-[#8E9892]'
                        }`}
                      >
                        {rec.bias}
                      </span>
                      <span className="text-[#161B18] dark:text-[#E8ECE9]">{rec.scenario}</span>
                      <span className="text-[#646D67] dark:text-[#8E9892]">
                        [{rec.timeframesCaptured.join('->')}] · NY {rec.nyTime}
                      </span>
                    </div>

                    <div className="flex items-center gap-2">
                      <span
                        className={`px-2 py-0.5 rounded-lg border text-[11px] ${
                          rec.outcomeStatus === 'SL_HIT'
                            ? 'bg-rose-500/15 text-rose-700 dark:text-rose-300 border-rose-500/40'
                            : rec.outcomeStatus === 'ACTIVE_MONITORING'
                              ? 'bg-sky-500/15 text-sky-700 dark:text-sky-200 border-sky-500/40'
                              : 'bg-emerald-500/15 text-[#2A8556] dark:text-emerald-300 border-emerald-500/40'
                        }`}
                      >
                        {rec.outcomeStatus}
                        {rec.realizedR !== null ? ` (${rec.realizedR >= 0 ? '+' : ''}${rec.realizedR}R)` : ''}
                      </span>
                      <button
                        type="button"
                        aria-label={`Delete analysis ${rec.id}`}
                        onClick={() => void handleDeleteAnalysisRecord(rec.id)}
                        className="text-[#646D67] dark:text-[#8E9892] hover:text-rose-500 cursor-pointer"
                      >
                        <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                      </button>
                    </div>
                  </div>

                  <div className="text-[#353C38] dark:text-[#CBD3CE] tabular-nums">
                    Entry: <span className="text-teal-700 dark:text-cyan-300">{rec.entryPrice ?? 'n/a'}</span> · SL:{' '}
                    <span className="text-rose-600 dark:text-rose-300">{rec.stopLoss ?? 'n/a'}</span> · TP1:{' '}
                    <span className="text-[#2A8556] dark:text-emerald-300">{rec.tp1 ?? 'n/a'}</span> · TP2:{' '}
                    <span className="text-[#2A8556] dark:text-emerald-300">{rec.tp2 ?? 'n/a'}</span> · Alignment:{' '}
                    <span className="text-amber-700 dark:text-amber-300">{rec.stillInLineWithAnalysis}</span>
                    {rec.slMechanism !== 'NONE' ? ` (${rec.slMechanism})` : ''}
                  </div>

                  {rec.learningReflection && (
                    <div className="text-[#646D67] dark:text-[#8E9892] leading-relaxed pt-1 border-t border-black/[0.06] dark:border-white/[0.06]">
                      IPDA Audit: {rec.learningReflection}
                    </div>
                  )}
                </div>
              ))}
            </div>
          </div>
        )}
      </section>

      {/* Multimodal Chart Stack Analyst (Monthly -> 1M / 30S) */}
      <section className="ac-surface rounded-2xl p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3 pb-3 border-b border-black/[0.08] dark:border-white/[0.08]">
          <div>
            <h3 className="text-sm font-display font-semibold text-[#161B18] dark:text-[#E8ECE9]">
              Multi-Timeframe Chart Stack Analyst (10-Section + 9.5 Master Standard Analysis)
            </h3>
            <p className="text-xs text-[#646D67] dark:text-[#8E9892] mt-0.5">
              Captured top-down stack ({frames.length} timeframes). Click &ldquo;Auto-Scan All 8 TFs&rdquo; or step through Monthly -&gt; 1M above, then run the 10-Section + 9.5 report.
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
              className="bg-white dark:bg-[#0B100E] border border-black/15 dark:border-white/15 rounded-xl px-2.5 py-1.5 text-xs font-mono text-[#161B18] dark:text-[#E8ECE9]"
            >
              {TIMEFRAME_OPTIONS.map((tf) => (
                <option key={tf} value={tf}>
                  {tf}
                </option>
              ))}
            </select>
            <label className="ac-glass-btn inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-medium cursor-pointer whitespace-nowrap">
              <ImagePlus className="w-3.5 h-3.5 text-[#2A8556] dark:text-[#5DBE8A]" aria-hidden="true" />
              Attach Chart
              <input type="file" accept="image/*" onChange={handleAddChartImage} className="sr-only" />
            </label>
            {frames.length > 0 && (
              <button
                type="button"
                onClick={() => setFrames([])}
                className="ac-glass-btn px-2.5 py-1.5 rounded-xl text-xs font-medium hover:text-rose-500 cursor-pointer whitespace-nowrap"
              >
                Clear Stack
              </button>
            )}
            <button
              type="button"
              disabled={frames.length === 0 || aiLoading}
              onClick={() => void handleAnalyzeChartStack()}
              className="ac-primary-btn px-4 py-1.5 rounded-xl text-xs font-medium disabled:opacity-45 cursor-pointer whitespace-nowrap"
            >
              {aiLoading ? 'Running Master Analysis...' : 'Run 10-Section Analysis'}
            </button>
          </div>
        </div>

        <div className="flex flex-wrap gap-3">
          {frames.length === 0 ? (
            <div className="text-xs text-[#646D67] dark:text-[#8E9892] font-mono">
              NO_TRADE_WAIT: Use &ldquo;Start Top-Down (Monthly)&rdquo;, &ldquo;Auto-Scan All 8 TFs&rdquo;, Ctrl+V paste, or Attach Chart to build your HTF-&gt;LTF stack.
            </div>
          ) : (
            frames.map((frame) => (
              <div
                key={frame.id}
                className="w-44 rounded-xl bg-[#0B100E] border border-black/15 dark:border-white/15 overflow-hidden"
              >
                <img
                  src={frame.previewUrl}
                  alt={`${frame.timeframe} chart screenshot`}
                  className="w-full h-24 object-cover"
                />
                <div className="px-2.5 py-1.5 flex items-center justify-between text-xs font-mono">
                  <span className="text-[#5DBE8A]">
                    {frame.timeframe}
                    {frame.capturedAtNy ? ` · ${frame.capturedAtNy}` : ''}
                  </span>
                  <button
                    type="button"
                    aria-label={`Remove ${frame.timeframe} chart`}
                    onClick={() => setFrames((prev) => prev.filter((f) => f.id !== frame.id))}
                    className="text-[#8E9892] hover:text-rose-400 cursor-pointer"
                  >
                    <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                  </button>
                </div>
              </div>
            ))
          )}
        </div>

        <div>
          <label htmlFor="ict-ai-notes" className="block text-xs text-[#646D67] dark:text-[#8E9892] mb-1">
            Session / SMT Divergence / Scenario Context Notes (optional)
          </label>
          <input
            id="ict-ai-notes"
            type="text"
            value={aiNotes}
            onChange={(e) => setAiNotes(e.target.value)}
            placeholder="e.g., NY AM open extended 2.0-2.5 STDV, Class A ES SMT divergence at 09:35..."
            className="w-full bg-white dark:bg-[#0B100E] border border-black/15 dark:border-white/15 rounded-xl px-3 py-2 text-xs font-mono text-[#161B18] dark:text-[#E8ECE9]"
          />
        </div>

        {aiError && (
          <div
            role="alert"
            className="p-3 rounded-xl bg-rose-500/10 border border-rose-500/35 text-xs text-rose-700 dark:text-rose-200 font-mono"
          >
            {aiError}
          </div>
        )}

        {aiReport && (
          <MasterStandardReport
            rawMarkdown={aiReport}
            symbol={tvSymbol}
            timeframesCaptured={frames.map((f) => f.timeframe)}
          />
        )}
      </section>

      {/* Deterministic Quantitative Inputs & Run Engine */}
      <section className="ac-surface rounded-2xl p-4 space-y-4">
        <div className="grid grid-cols-2 md:grid-cols-7 gap-3 items-end">
          <div>
            <label htmlFor="ict-symbol" className="block text-xs text-[#646D67] dark:text-[#8E9892] mb-1">
              Quant Symbol
            </label>
            <input
              id="ict-symbol"
              type="text"
              value={symbol}
              onChange={(e) => setSymbol(e.target.value)}
              className="w-full bg-white dark:bg-[#0B100E] border border-black/15 dark:border-white/15 rounded-xl px-2.5 py-1.5 text-xs font-mono text-[#161B18] dark:text-[#E8ECE9]"
            />
          </div>
          <div>
            <label htmlFor="ict-timeframe" className="block text-xs text-[#646D67] dark:text-[#8E9892] mb-1">
              Quant TF
            </label>
            <select
              id="ict-timeframe"
              value={timeframe}
              onChange={(e) => setTimeframe(e.target.value)}
              className="w-full bg-white dark:bg-[#0B100E] border border-black/15 dark:border-white/15 rounded-xl px-2.5 py-1.5 text-xs font-mono text-[#161B18] dark:text-[#E8ECE9]"
            >
              {['1M', '5M', '15M', '1H', '4H', 'Daily'].map((tf) => (
                <option key={tf} value={tf}>
                  {tf}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label htmlFor="ict-bias" className="block text-xs text-[#646D67] dark:text-[#8E9892] mb-1">
              HTF Bias
            </label>
            <select
              id="ict-bias"
              value={htfBias}
              onChange={(e) => setHtfBias(e.target.value as Bias)}
              className="w-full bg-white dark:bg-[#0B100E] border border-black/15 dark:border-white/15 rounded-xl px-2.5 py-1.5 text-xs font-mono text-[#161B18] dark:text-[#E8ECE9]"
            >
              <option value="BEARISH">BEARISH</option>
              <option value="BULLISH">BULLISH</option>
            </select>
          </div>
          <div>
            <label htmlFor="ict-anchor-high" className="block text-xs text-[#646D67] dark:text-[#8E9892] mb-1">
              Anchor High
            </label>
            <input
              id="ict-anchor-high"
              type="number"
              step="any"
              value={anchorHighInput}
              onChange={(e) => setAnchorHighInput(e.target.value)}
              className="w-full bg-white dark:bg-[#0B100E] border border-black/15 dark:border-white/15 rounded-xl px-2.5 py-1.5 text-xs font-mono tabular-nums text-[#161B18] dark:text-[#E8ECE9]"
            />
          </div>
          <div>
            <label htmlFor="ict-anchor-low" className="block text-xs text-[#646D67] dark:text-[#8E9892] mb-1">
              Anchor Low
            </label>
            <input
              id="ict-anchor-low"
              type="number"
              step="any"
              value={anchorLowInput}
              onChange={(e) => setAnchorLowInput(e.target.value)}
              className="w-full bg-white dark:bg-[#0B100E] border border-black/15 dark:border-white/15 rounded-xl px-2.5 py-1.5 text-xs font-mono tabular-nums text-[#161B18] dark:text-[#E8ECE9]"
            />
          </div>
          <div>
            <label htmlFor="ict-sl-buffer" className="block text-xs text-[#646D67] dark:text-[#8E9892] mb-1">
              SL Buffer
            </label>
            <input
              id="ict-sl-buffer"
              type="number"
              step="any"
              value={slBufferInput}
              onChange={(e) => setSlBufferInput(e.target.value)}
              className="w-full bg-white dark:bg-[#0B100E] border border-black/15 dark:border-white/15 rounded-xl px-2.5 py-1.5 text-xs font-mono tabular-nums text-[#161B18] dark:text-[#E8ECE9]"
            />
          </div>
          <div>
            <button
              type="button"
              disabled={engineLoading}
              onClick={() => void runQuantitativeEngine()}
              className="w-full ac-primary-btn inline-flex items-center justify-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-medium cursor-pointer whitespace-nowrap"
            >
              <Calculator className="w-3.5 h-3.5" aria-hidden="true" />
              {engineLoading ? 'Computing...' : 'Calculate Levels'}
            </button>
          </div>
        </div>

        {engineError && (
          <div
            role="alert"
            className="p-2.5 rounded-xl bg-rose-500/10 border border-rose-500/35 text-xs text-rose-700 dark:text-rose-200 font-mono"
          >
            {engineError}
          </div>
        )}
      </section>

      {/* Candlestick + DexterLab SD Chart & Execution Plan */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-5 items-start">
        <section className="xl:col-span-7 ac-surface rounded-2xl p-4 space-y-3">
          <div className="flex items-center justify-between text-xs">
            <h3 className="font-display font-semibold text-[#161B18] dark:text-[#E8ECE9]">
              {symbol} ({timeframe}) Price Delivery &amp; SD Projection Overlay
            </h3>
            {analysis && (
              <span className="inline-flex items-center gap-1.5 font-mono text-[#2A8556] dark:text-[#5DBE8A]">
                {analysis.verdict === 'BULLISH' ? (
                  <TrendingUp className="w-3.5 h-3.5 text-emerald-500" aria-hidden="true" />
                ) : (
                  <TrendingDown className="w-3.5 h-3.5 text-rose-500" aria-hidden="true" />
                )}
                Verdict: {analysis.verdict} · Confluence {analysis.confluenceScore}/10
              </span>
            )}
          </div>

          <div className="rounded-xl bg-[#0B100E] border border-black/15 dark:border-white/10 p-2 overflow-x-auto">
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

        <section className="xl:col-span-5 ac-surface rounded-2xl p-4 space-y-4">
          <h3 className="text-sm font-display font-semibold text-[#161B18] dark:text-[#E8ECE9] pb-2 border-b border-black/[0.08] dark:border-white/[0.08]">
            ICT 2022 Execution &amp; DexterLab Targets
          </h3>

          {!analysis ? (
            <div className="py-8 text-xs text-[#646D67] dark:text-[#8E9892]">
              Click &ldquo;Calculate Levels&rdquo; or load a sample dataset to inspect ICT stages, SD levels, and R:R targets.
            </div>
          ) : (
            <div className="space-y-4 text-xs">
              <div className="grid grid-cols-2 gap-2 font-mono">
                <div className="ac-surface-muted p-2.5 rounded-xl flex justify-between">
                  <span className="text-[#646D67] dark:text-[#8E9892]">1. Sweep</span>
                  <span
                    className={
                      analysis.ictStages.liquiditySweep ? 'text-[#2A8556] dark:text-[#5DBE8A]' : 'text-[#646D67] dark:text-[#8E9892]'
                    }
                  >
                    {analysis.ictStages.liquiditySweep ? 'CONFIRMED' : 'PENDING'}
                  </span>
                </div>
                <div className="ac-surface-muted p-2.5 rounded-xl flex justify-between">
                  <span className="text-[#646D67] dark:text-[#8E9892]">2. Displacement</span>
                  <span
                    className={
                      analysis.ictStages.displacement ? 'text-[#2A8556] dark:text-[#5DBE8A]' : 'text-[#646D67] dark:text-[#8E9892]'
                    }
                  >
                    {analysis.ictStages.displacement ? 'CONFIRMED' : 'PENDING'}
                  </span>
                </div>
                <div className="ac-surface-muted p-2.5 rounded-xl flex justify-between">
                  <span className="text-[#646D67] dark:text-[#8E9892]">3. MSS</span>
                  <span className={analysis.ictStages.mss ? 'text-[#2A8556] dark:text-[#5DBE8A]' : 'text-[#646D67] dark:text-[#8E9892]'}>
                    {analysis.ictStages.mss ? 'CONFIRMED' : 'PENDING'}
                  </span>
                </div>
                <div className="ac-surface-muted p-2.5 rounded-xl flex justify-between">
                  <span className="text-[#646D67] dark:text-[#8E9892]">4. FVG / OTE</span>
                  <span
                    className={analysis.ictStages.fvgOte ? 'text-[#2A8556] dark:text-[#5DBE8A]' : 'text-[#646D67] dark:text-[#8E9892]'}
                  >
                    {analysis.ictStages.fvgOte ? 'CONFIRMED' : 'PENDING'}
                  </span>
                </div>
              </div>

              {analysis.executionPlan && analysis.dexterlabSd && (
                <table className="w-full font-mono tabular-nums text-xs">
                  <thead>
                    <tr className="text-[#646D67] dark:text-[#8E9892] border-b border-black/[0.08] dark:border-white/[0.08]">
                      <th className="py-1.5 text-left font-medium">Level</th>
                      <th className="py-1.5 text-right font-medium">Price</th>
                      <th className="py-1.5 text-right font-medium">Context / R:R</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-black/[0.06] dark:divide-white/[0.06]">
                    <tr>
                      <td className="py-1.5 text-[#353C38] dark:text-[#CBD3CE]">Entry (FVG CE / OTE)</td>
                      <td className="py-1.5 text-right text-teal-700 dark:text-cyan-300">
                        {analysis.executionPlan.entry}
                      </td>
                      <td className="py-1.5 text-right text-[#646D67] dark:text-[#8E9892]">
                        OTE {analysis.dexterlabSd.ote705}
                      </td>
                    </tr>
                    <tr>
                      <td className="py-1.5 text-[#353C38] dark:text-[#CBD3CE]">Hard Stop Loss</td>
                      <td className="py-1.5 text-right text-rose-600 dark:text-rose-400">
                        {analysis.executionPlan.stopLoss}
                      </td>
                      <td className="py-1.5 text-right text-[#646D67] dark:text-[#8E9892]">Invalidation</td>
                    </tr>
                    <tr>
                      <td className="py-1.5 text-[#353C38] dark:text-[#CBD3CE]">TP1 (-1.0 SD)</td>
                      <td className="py-1.5 text-right text-[#161B18] dark:text-[#E8ECE9]">
                        {analysis.executionPlan.tp1Neg1_0Sd}
                      </td>
                      <td className="py-1.5 text-right text-[#2A8556] dark:text-emerald-400">
                        {analysis.executionPlan.rrTp1}R
                      </td>
                    </tr>
                    <tr>
                      <td className="py-1.5 text-[#353C38] dark:text-[#CBD3CE]">TP2 (-2.0 SD)</td>
                      <td className="py-1.5 text-right text-[#161B18] dark:text-[#E8ECE9]">
                        {analysis.executionPlan.tp2Neg2_0Sd}
                      </td>
                      <td className="py-1.5 text-right text-[#2A8556] dark:text-emerald-400">
                        {analysis.executionPlan.rrTp2}R
                      </td>
                    </tr>
                    <tr>
                      <td className="py-1.5 text-[#353C38] dark:text-[#CBD3CE]">Extended (-2.5 SD)</td>
                      <td className="py-1.5 text-right text-[#161B18] dark:text-[#E8ECE9]">
                        {analysis.executionPlan.tp2ExtNeg2_5Sd}
                      </td>
                      <td className="py-1.5 text-right text-[#646D67] dark:text-[#8E9892]">Terminus</td>
                    </tr>
                    <tr>
                      <td className="py-1.5 text-[#353C38] dark:text-[#CBD3CE]">Runner (-4.0 SD)</td>
                      <td className="py-1.5 text-right text-[#161B18] dark:text-[#E8ECE9]">
                        {analysis.executionPlan.runnerNeg4_0Sd}
                      </td>
                      <td className="py-1.5 text-right text-[#2A8556] dark:text-emerald-400">
                        {analysis.executionPlan.rrRunner}R
                      </td>
                    </tr>
                  </tbody>
                </table>
              )}

              <div className="pt-2 border-t border-black/[0.08] dark:border-white/[0.08] text-[#353C38] dark:text-[#CBD3CE]">
                <span className="text-[#646D67] dark:text-[#8E9892]">Invalidation: </span>
                <span className="font-mono text-rose-600 dark:text-rose-300">{analysis.invalidation}</span>
              </div>
            </div>
          )}
        </section>
      </div>

      {/* Synced Day-Trader-Skill Quant Gate, 10,000-Path Time Machine & Algorithmic ICT Telemetry */}
      <section
        data-testid="day-trader-skill-panel"
        className="ac-surface rounded-2xl p-4 space-y-4"
      >
        <div className="flex flex-wrap items-center justify-between gap-3 pb-3 border-b border-black/[0.08] dark:border-white/[0.08]">
          <div className="flex items-center gap-2.5">
            <ShieldCheck className="w-4 h-4 text-[#2A8556] dark:text-[#5DBE8A]" aria-hidden="true" />
            <div>
              <h3 className="text-sm font-display font-semibold text-[#161B18] dark:text-[#E8ECE9]">
                Day-Trader-Skill Quant Gate &amp; Monte Carlo Time Machine
              </h3>
              <p className="text-[11px] font-mono text-[#646D67] dark:text-[#8E9892] mt-0.5">
                {skillStatus?.installed
                  ? `Synced (${skillStatus.skillsCount}/11 skills · ${skillStatus.pythonVersion ?? 'Python 3'}) — Seeded bar-ratio simulation, ≤ 1.00% Risk Firewall & Catalyst CLI.`
                  : 'Seeded bar-ratio simulation & ≤ 1.00% Risk Firewall.'}
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <label htmlFor="dts-budget" className="text-[11px] font-mono text-[#646D67] dark:text-[#8E9892]">
              Budget ($)
            </label>
            <input
              id="dts-budget"
              type="number"
              min={100}
              step={100}
              value={accountBudgetInput}
              onChange={(e) => setAccountBudgetInput(e.target.value)}
              className="w-24 bg-white dark:bg-[#0B100E] border border-black/15 dark:border-white/15 rounded-lg px-2 py-1 text-xs font-mono tabular-nums text-[#161B18] dark:text-[#E8ECE9]"
            />
            <button
              type="button"
              disabled={simLoading || candles.length < 10}
              onClick={() => void runDayTraderSimulation()}
              className="ac-primary-btn inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-medium disabled:opacity-45 cursor-pointer"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${simLoading ? 'animate-spin' : ''}`} aria-hidden="true" />
              {simLoading ? 'Simulating...' : 'Run Time Machine & Risk Gate'}
            </button>
          </div>
        </div>

        {/* Algorithmic ICT Detections from Active Live Feed */}
        {latestLiveSnap?.primary?.ictDossier && (
          <div className="ac-surface-muted p-3 rounded-xl text-xs font-mono space-y-1">
            <div className="text-[#2A8556] dark:text-[#5DBE8A] text-[11px] uppercase tracking-wider font-semibold">
              Algorithmic Structural Telemetry ({tvSymbol} · {latestLiveSnap.primary.ictDossier.timeframe})
            </div>
            <div className="text-[#161B18] dark:text-[#E8ECE9] leading-relaxed break-words">
              {latestLiveSnap.primary.ictDossier.summaryLine}
            </div>
          </div>
        )}

        {simError && (
          <div role="alert" className="p-2.5 rounded-xl bg-rose-500/10 border border-rose-500/35 text-xs font-mono text-rose-700 dark:text-rose-200">
            {simError}
          </div>
        )}

        {dayTraderSuite && (
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 text-xs font-mono">
            <div className="lg:col-span-5 ac-surface-muted p-3 rounded-xl space-y-2.5">
              <div className="flex items-center justify-between gap-2">
                <div>
                  <span className="text-[#161B18] dark:text-[#E8ECE9] uppercase tracking-wider font-semibold">
                    Pre-Trade Risk Firewall
                  </span>
                  {dayTraderSuite.bracketLabel && (
                    <div className="text-[10px] text-[#646D67] dark:text-[#8E9892] mt-0.5">{dayTraderSuite.bracketLabel}</div>
                  )}
                </div>
                <span
                  className={`px-2 py-0.5 rounded-lg border font-semibold shrink-0 ${
                    dayTraderSuite.riskGate.verdict === 'PASS'
                      ? 'bg-emerald-500/15 text-[#2A8556] dark:text-emerald-300 border-emerald-500/45'
                      : 'bg-rose-500/15 text-rose-700 dark:text-rose-300 border-rose-500/45'
                  }`}
                >
                  {dayTraderSuite.riskGate.verdict}
                </span>
              </div>
              <div className="grid grid-cols-2 gap-2 tabular-nums">
                <div>
                  <div className="text-[11px] text-[#646D67] dark:text-[#8E9892]">Recommended Size</div>
                  <div className="text-teal-700 dark:text-cyan-200 font-semibold">
                    {dayTraderSuite.riskGate.recommendedUnits} units
                  </div>
                </div>
                <div>
                  <div className="text-[11px] text-[#646D67] dark:text-[#8E9892]">Notional / Cap</div>
                  <div className="text-[#161B18] dark:text-[#E8ECE9]">
                    ${dayTraderSuite.riskGate.notionalUsd} ({dayTraderSuite.riskGate.limitingFactor})
                  </div>
                </div>
                <div>
                  <div className="text-[11px] text-[#646D67] dark:text-[#8E9892]">Worst-Case Loss</div>
                  <div className="text-rose-600 dark:text-rose-300">
                    -${dayTraderSuite.riskGate.worstCaseLossUsd} ({dayTraderSuite.riskGate.maxRiskPct}%)
                  </div>
                </div>
                <div>
                  <div className="text-[11px] text-[#646D67] dark:text-[#8E9892]">Target R:R</div>
                  <div className="text-[#2A8556] dark:text-emerald-300">{dayTraderSuite.riskGate.rewardToRisk}:1</div>
                </div>
              </div>
              <div className="text-[11px] text-[#646D67] dark:text-[#8E9892] pt-1 border-t border-black/[0.08] dark:border-white/[0.08]">
                {dayTraderSuite.riskGate.reasons.join(' ')}
              </div>
            </div>

            <div className="lg:col-span-7 ac-surface-muted p-3 rounded-xl space-y-2.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-[#161B18] dark:text-[#E8ECE9] uppercase tracking-wider font-semibold">
                  Monte Carlo Time Machine ({dayTraderSuite.timeMachine.replays} paths · Seed {dayTraderSuite.timeMachine.seed})
                </span>
                <span className="text-[11px] text-teal-700 dark:text-cyan-300 tabular-nums">
                  Avg R: {dayTraderSuite.timeMachine.averageR >= 0 ? '+' : ''}
                  {dayTraderSuite.timeMachine.averageR}R · Break-even {dayTraderSuite.timeMachine.breakEvenNeedPct}%
                </span>
              </div>

              {dayTraderSuite.timeMachine.ok ? (
                <>
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 tabular-nums">
                    <div>
                      <div className="text-[11px] text-[#646D67] dark:text-[#8E9892]">Target First</div>
                      <div className="text-[#2A8556] dark:text-emerald-300 font-semibold">
                        {dayTraderSuite.timeMachine.targetFirstPct}%
                      </div>
                    </div>
                    <div>
                      <div className="text-[11px] text-[#646D67] dark:text-[#8E9892]">Stop First</div>
                      <div className="text-rose-600 dark:text-rose-300 font-semibold">
                        {dayTraderSuite.timeMachine.stopFirstPct}%
                      </div>
                    </div>
                    <div>
                      <div className="text-[11px] text-[#646D67] dark:text-[#8E9892]">Unresolved</div>
                      <div className="text-amber-700 dark:text-amber-300">{dayTraderSuite.timeMachine.neitherPct}%</div>
                    </div>
                    <div>
                      <div className="text-[11px] text-[#646D67] dark:text-[#8E9892]">P05 / P95 Close</div>
                      <div className="text-[#161B18] dark:text-[#E8ECE9]">
                        {dayTraderSuite.timeMachine.p05Close} / {dayTraderSuite.timeMachine.p95Close}
                      </div>
                    </div>
                  </div>
                  <div className="text-[11px] text-[#161B18] dark:text-[#E8ECE9]">{dayTraderSuite.timeMachine.verdict}</div>
                </>
              ) : (
                <div className="text-amber-700 dark:text-amber-200">{dayTraderSuite.timeMachine.verdict}</div>
              )}
            </div>
          </div>
        )}

        {/* Equity News / SEC Filings / Congress PTR CLI Bridge */}
        <div className="pt-2 border-t border-black/[0.08] dark:border-white/[0.08] flex flex-wrap items-center justify-between gap-2 text-xs font-mono">
          <div className="flex flex-wrap items-center gap-2">
            <label htmlFor="dts-research-ticker" className="text-[#646D67] dark:text-[#8E9892]">
              US Equity Catalyst CLI:
            </label>
            <input
              id="dts-research-ticker"
              type="text"
              value={researchTicker}
              onChange={(e) => setResearchTicker(e.target.value.toUpperCase())}
              placeholder="NVDA, AAPL"
              className="w-28 bg-white dark:bg-[#0B100E] border border-black/15 dark:border-white/15 rounded-lg px-2 py-1 text-[#161B18] dark:text-[#E8ECE9]"
            />
            <button
              type="button"
              disabled={researchLoading}
              onClick={() => void runEquityResearch('news')}
              className="ac-glass-btn px-2.5 py-1 rounded-lg cursor-pointer"
            >
              Yahoo News CLI
            </button>
            <button
              type="button"
              disabled={researchLoading}
              onClick={() => void runEquityResearch('facts')}
              className="ac-glass-btn px-2.5 py-1 rounded-lg cursor-pointer"
            >
              SEC XBRL Facts
            </button>
            <button
              type="button"
              disabled={researchLoading}
              onClick={() => void runEquityResearch('ptr')}
              className="ac-glass-btn px-2.5 py-1 rounded-lg cursor-pointer"
            >
              House PTR Disclosure
            </button>
          </div>
          {researchLoading && <span className="text-[#2A8556] dark:text-[#5DBE8A]">Running Python CLI...</span>}
        </div>

        {researchResult && (
          <pre className="ac-surface-muted p-2.5 rounded-xl text-[11px] font-mono text-[#161B18] dark:text-[#E8ECE9] max-h-44 overflow-auto whitespace-pre-wrap">
            {researchResult}
          </pre>
        )}
      </section>
    </div>
  );
}
