import { ChangeEvent, FormEvent, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Activity,
  AlertTriangle,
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
  isWeltradeSymbol,
  normalizeTradingViewSymbol,
  SAMPLE_EURUSD_BULLISH_CANDLES,
  SAMPLE_NQ_BEARISH_CANDLES,
  TimeframeIctDossier,
  TOP_DOWN_SEQUENCE,
  TV_TIMEFRAMES,
  TvTimeframeOption,
} from '../lib/ictDexter';
import { compactFramesPayload, parseJsonResponseSafe } from '../lib/httpUtils';
import {
  type AssetDossier,
  type AssetDossierSummary,
  getIpdaTimeEngineState,
  parseMasterAnalysisLevels,
} from '../lib/ipdaEngine';
import { type RuleWeightRecord, type TradeRecord } from '../lib/learningJournal';
import { LiveMtfPairResponse, renderLiveFeedChartImage } from '../lib/liveChartRenderer';
import { type MacroBlackoutAssessment } from '../lib/macroCalendar';
import {
  type DayTraderBudgetAndRiskResult,
  deriveQuantBracketFromSetup,
  type TimeMachineResult,
} from '../lib/dayTraderQuant';
import { parseMasterStandardReport } from '../lib/masterReportParser';
import {
  analyzeCoupled15m5m1m,
  analyzeFourHourPo3,
  buildSampleCoupledStack,
  type Coupled15m5m1mAnalysis,
  type FourHourPo3Analysis,
} from '../lib/ictPo3MtfEngine';
import {
  formatCoupledMtfAndPo3ForPrompt,
  formatDexterLabContextForPrompt,
  reconcileSection10AndDexterLab,
} from '../lib/modelReconciler';
import { filterFramesForSymbol, verifyChartLoadReadiness } from '../lib/priceIntegrity';
import {
  buildUnifiedIctSynthesis,
  type FinalUnifiedTradeReport,
} from '../lib/unifiedIctSynthesis';
import { FinalUnifiedReportCard } from './FinalUnifiedReportCard';
import { FiveMinSdOverlayChart } from './FiveMinSdOverlayChart';
import { MasterStandardReport } from './MasterStandardReport';
import { ReconciliationCard, type ReconciliationStagingGateProps } from './ReconciliationCard';
import { SectionGuidePanel } from './SectionGuidePanel';
import { CapturedChartFrame, TradingViewChartPanel } from './TradingViewChartPanel';
import { type JournalStats, type ThemeMode, type TradingWorkspace } from './types';

const INITIAL_NQ_COUPLED = buildSampleCoupledStack('NQ');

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
  symbol?: string;
  source?: CapturedChartFrame['source'];
  mimeType: string;
  dataBase64: string;
  previewUrl: string;
  capturedAtNy?: string;
}

export interface IctDeskTelemetrySummary {
  symbol: string;
  correlatedSymbol: string;
  timeframe: string;
  lastPrice: number | null;
  liveQuoteMid: number | null;
  chartLoaded: boolean;
  framesCaptured: string[];
  fiveMinCandlesCount: number;
  fiveMinSource: string;
  quantBias: string | null;
  quantScore: number | null;
  fvgSummary: string | null;
  sdLevels: { sd1?: number; sd2?: number; sd4?: number } | null;
  candles: Candle[];
  dossier: TimeframeIctDossier | null;
  analysis: IctSetupAnalysis | null;
  liveQuote?: { ok?: boolean; mid?: number; bid?: number; ask?: number } | null;
  reportExcerpt?: string | null;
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
  activeWorkspace?: TradingWorkspace | null;
  onRefreshWorkspaceState?: () => Promise<void>;
  ictDirective?: { nonce: number; directive: IctVoiceDirective } | null;
  appContextSummary?: string;
  onIctTelemetryChange?: (telemetry: IctDeskTelemetrySummary) => void;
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
  activeWorkspace = null,
  onRefreshWorkspaceState,
  ictDirective = null,
  appContextSummary = '',
  onIctTelemetryChange,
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

  // Quantitative OHLC + DexterLab engine state + Dedicated Coupled Multi-TF (4H/15M/5M/1M) Overlay state
  const [symbol, setSymbol] = useState('US100');
  const [timeframe, setTimeframe] = useState('5M');
  const [htfBias, setHtfBias] = useState<Bias>('BEARISH');
  const [candles, setCandles] = useState<Candle[]>(SAMPLE_NQ_BEARISH_CANDLES);
  const [real5mCandles, setReal5mCandles] = useState<Candle[]>(SAMPLE_NQ_BEARISH_CANDLES);
  const [candles4h, setCandles4h] = useState<Candle[]>(INITIAL_NQ_COUPLED.candles4h);
  const [candles15m, setCandles15m] = useState<Candle[]>(INITIAL_NQ_COUPLED.candles15m);
  const [candles1m, setCandles1m] = useState<Candle[]>(INITIAL_NQ_COUPLED.candles1m);
  const [fourHourPo3, setFourHourPo3] = useState<FourHourPo3Analysis | null>(null);
  const [coupledMtf, setCoupledMtf] = useState<Coupled15m5m1mAnalysis | null>(null);
  const [fiveMinSource, setFiveMinSource] = useState<string>('sample');
  const [fiveMinPrecision, setFiveMinPrecision] = useState<number>(2);
  const [fiveMinDossier, setFiveMinDossier] = useState<TimeframeIctDossier | null>(null);
  const [fiveMinSyncLoading, setFiveMinSyncLoading] = useState<boolean>(false);
  const [fiveMinFeedError, setFiveMinFeedError] = useState<string | null>(null);
  const [chartIframeLoadedInfo, setChartIframeLoadedInfo] = useState<{
    symbol: string;
    tvInterval: string;
    slotName: string;
  } | null>(null);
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
  const [macroAssessment, setMacroAssessment] = useState<MacroBlackoutAssessment | null>(null);
  const [stagingPaper, setStagingPaper] = useState(false);
  const [stageFeedback, setStageFeedback] = useState<string | null>(null);
  const [dossiersByTf, setDossiersByTf] = useState<Partial<Record<string, TimeframeIctDossier>>>({});
  const [serverUnifiedSynthesis, setServerUnifiedSynthesis] = useState<FinalUnifiedTradeReport | null>(null);
  const [htfBiasUserLocked, setHtfBiasUserLocked] = useState(false);

  const framesRef = useRef<UploadedFrame[]>(frames);
  framesRef.current = frames;
  const activeTvSymbolRef = useRef<string>(tvSymbol);
  activeTvSymbolRef.current = tvSymbol;
  const accountBudgetRef = useRef<string>(accountBudgetInput);
  accountBudgetRef.current = accountBudgetInput;
  const simSeqRef = useRef(0);
  const overlaySyncSeqRef = useRef(0);
  const cancelAutoScanRef = useRef(false);
  const pixelCapturerRef = useRef<((tfSlot: string) => boolean) | null>(null);
  const lastLoadedTvKeyRef = useRef<string | null>(null);
  const tvLoadWaiterRef = useRef<{
    expectedSymbol: string;
    expectedInterval: string;
    resolve: () => void;
  } | null>(null);

  const resetAssetScopedState = useCallback((canonicalSym: string, clearMarketCandles = true) => {
    const normalized = normalizeTradingViewSymbol(canonicalSym);
    activeTvSymbolRef.current = normalized;
    simSeqRef.current += 1;
    overlaySyncSeqRef.current += 1;
    lastLoadedTvKeyRef.current = null;
    if (tvLoadWaiterRef.current) {
      const resolve = tvLoadWaiterRef.current.resolve;
      tvLoadWaiterRef.current = null;
      resolve();
    }
    setChartIframeLoadedInfo(null);
    setFrames([]);
    setAiReport(null);
    setAiError(null);
    setAnalysis(null);
    setDayTraderSuite(null);
    setSimError(null);
    setLatestLiveSnap(null);
    setFiveMinDossier(null);
    setFiveMinFeedError(null);
    setVerifyFeedback(null);
    setStageFeedback(null);
    setDossiersByTf({});
    setServerUnifiedSynthesis(null);
    setHtfBiasUserLocked(false);
    setFourHourPo3(null);
    setCoupledMtf(null);
    if (clearMarketCandles) {
      setCandles([]);
      setReal5mCandles([]);
      setCandles4h([]);
      setCandles15m([]);
      setCandles1m([]);
      setFiveMinSource('pending');
      setFiveMinPrecision(inferPrecisionForSym(normalized, 2));
      setAnchorHighInput('');
      setAnchorLowInput('');
      setEngineError(null);
    }
  }, []);

  useEffect(() => {
    let active = true;
    fetch(`/api/macro-calendar?symbol=${encodeURIComponent(tvSymbol)}`)
      .then((r) => (r.ok ? r.json() : null))
      .then((data: { ok?: boolean; assessment?: MacroBlackoutAssessment | null } | null) => {
        if (active && data?.ok) {
          setMacroAssessment(data.assessment ?? null);
        }
      })
      .catch(() => {
        // Keep UI resilient if calendar network is offline
      });
    return () => {
      active = false;
    };
  }, [tvSymbol]);

  const ipdaTimeLive = useMemo(() => {
    if (latestLiveSnap?.ipdaTime) return latestLiveSnap.ipdaTime;
    return getIpdaTimeEngineState(
      new Date(),
      isDerivSyntheticSymbol(tvSymbol) || isWeltradeSymbol(tvSymbol),
    );
  }, [latestLiveSnap?.ipdaTime, tvSymbol]);

  const activeReconciliation = useMemo(() => {
    const parsedLevels = aiReport ? parseMasterAnalysisLevels(aiReport) : null;
    const parsedReport = aiReport ? parseMasterStandardReport(aiReport) : null;
    return reconcileSection10AndDexterLab({
      symbol: tvSymbol,
      section10: parsedReport
        ? {
            operationalStatus: parsedReport.operationalStatus,
            parsedLevels,
          }
        : null,
      dexterAnalysis: analysis,
    });
  }, [aiReport, analysis, tvSymbol]);

  const handleStageReconciledToPaperDesk = useCallback(
    async (opts?: { overrideMacroBlackout?: boolean }) => {
      if (stagingPaper) return;
      const parsedLevels = aiReport ? parseMasterAnalysisLevels(aiReport) : null;
      const useDexter =
        activeReconciliation.dexterDirection !== 'WAIT' && Boolean(analysis?.executionPlan);
      const useSec10 =
        !useDexter &&
        activeReconciliation.section10Direction !== 'WAIT' &&
        parsedLevels?.entryPrice !== null &&
        parsedLevels?.stopLoss !== null;

      let side: 'LONG' | 'SHORT' | null = null;
      let entryPrice: number | null = null;
      let stopLoss: number | null = null;
      let tp1: number | null = null;
      let tp2: number | null = null;
      let tp3: number | undefined;
      let confluenceScore = 7;

      if (useDexter && analysis?.executionPlan) {
        side = activeReconciliation.dexterDirection === 'BUY' ? 'LONG' : 'SHORT';
        entryPrice = analysis.executionPlan.entry;
        stopLoss = analysis.executionPlan.stopLoss;
        tp1 = analysis.executionPlan.tp1Neg1_0Sd;
        tp2 = analysis.executionPlan.tp2Neg2_0Sd;
        tp3 = analysis.executionPlan.runnerNeg4_0Sd;
        confluenceScore = analysis.confluenceScore;
      } else if (useSec10 && parsedLevels) {
        side = activeReconciliation.section10Direction === 'BUY' ? 'LONG' : 'SHORT';
        entryPrice = parsedLevels.entryPrice;
        stopLoss = parsedLevels.stopLoss;
        const dist = Math.abs((entryPrice ?? 0) - (stopLoss ?? 0));
        tp1 = parsedLevels.tp1 ?? (side === 'LONG' ? (entryPrice ?? 0) + dist : (entryPrice ?? 0) - dist);
        tp2 = parsedLevels.tp2 ?? (side === 'LONG' ? (entryPrice ?? 0) + dist * 2 : (entryPrice ?? 0) - dist * 2);
        tp3 = parsedLevels.tp3 ?? undefined;
        confluenceScore = parsedLevels.confluenceScore ?? 7;
      }

      if (!side || entryPrice === null || stopLoss === null || tp1 === null || tp2 === null) {
        setStageFeedback('Missing valid Entry / Stop Loss levels to stage.');
        return;
      }

      const maxRisk = activeWorkspace?.maxRiskPct ?? 1.0;
      const riskPct =
        activeReconciliation.status === 'ONE_SIDED_PENDING'
          ? Math.max(0.25, Math.round((maxRisk / 2) * 100) / 100)
          : maxRisk;

      setStagingPaper(true);
      setStageFeedback(null);
      try {
        const resp = await fetch('/api/paper-desk/open', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            symbol: tvSymbol,
            side,
            entryPrice,
            stopLoss,
            tp1,
            tp2,
            tp3,
            riskPct,
            partialTp1Pct: 50,
            confluenceScore,
            source: 'ICT_10_SECTION',
            killzone: ipdaTimeLive.activeMacroWindow ?? ipdaTimeLive.macroQuarter,
            rationale: `${activeReconciliation.badgeLabel}: ${activeReconciliation.headline}`,
            overrideMacroBlackout: Boolean(opts?.overrideMacroBlackout),
          }),
        });
        const data = await parseJsonResponseSafe<{ ok?: boolean; error?: string }>(
          resp,
          'Paper Desk staging',
        );
        if (resp.ok && data.ok) {
          setStageFeedback(
            `Staged ${side} ${tvSymbol} @ ${entryPrice} (${riskPct.toFixed(2)}% risk, 50% TP1 partial) to Paper Desk.`,
          );
          await onRefreshWorkspaceState?.();
        } else {
          setStageFeedback(data.error ?? 'Paper Desk staging blocked by risk/correlation guard.');
        }
      } finally {
        setStagingPaper(false);
      }
    },
    [
      activeReconciliation,
      activeWorkspace?.maxRiskPct,
      aiReport,
      analysis,
      ipdaTimeLive.activeMacroWindow,
      ipdaTimeLive.macroQuarter,
      onRefreshWorkspaceState,
      stagingPaper,
      tvSymbol,
    ],
  );

  const handleStageUnifiedTrade = useCallback(
    async (report: FinalUnifiedTradeReport, opts?: { overrideMacroBlackout?: boolean }) => {
      if (stagingPaper) return;
      if (
        !report.side ||
        report.entryPrice === null ||
        report.stopLoss === null ||
        report.tp1 === null ||
        report.tp2 === null
      ) {
        setStageFeedback('Missing valid Entry / Stop Loss levels to stage unified setup.');
        return;
      }
      setStagingPaper(true);
      setStageFeedback(null);
      try {
        const resp = await fetch('/api/paper-desk/open', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            symbol: report.symbol,
            side: report.side,
            entryPrice: report.entryPrice,
            stopLoss: report.stopLoss,
            tp1: report.tp1,
            tp2: report.tp2,
            tp3: report.tp3 ?? undefined,
            riskPct: Math.min(activeWorkspace?.maxRiskPct ?? 1.0, Math.max(0.25, report.suggestedRiskPct || 0.5)),
            partialTp1Pct: 50,
            confluenceScore: report.confidenceScore,
            source: aiReport ? 'ICT_10_SECTION' : 'SCANNER_SIGNAL',
            killzone: ipdaTimeLive.activeMacroWindow ?? ipdaTimeLive.macroQuarter,
            rationale: report.executiveVerdictLine,
            overrideMacroBlackout: Boolean(opts?.overrideMacroBlackout),
          }),
        });
        const data = await parseJsonResponseSafe<{ ok?: boolean; error?: string }>(
          resp,
          'Unified Paper Desk staging',
        );
        if (resp.ok && data.ok) {
          setStageFeedback(
            `Staged ${report.side} ${report.symbol} @ ${report.entryPrice} (${report.suggestedRiskPct.toFixed(2)}% risk) to Paper Desk.`,
          );
          await onRefreshWorkspaceState?.();
        } else {
          setStageFeedback(data.error ?? 'Paper Desk staging blocked by risk/correlation guard.');
        }
      } finally {
        setStagingPaper(false);
      }
    },
    [
      activeWorkspace?.maxRiskPct,
      aiReport,
      ipdaTimeLive.activeMacroWindow,
      ipdaTimeLive.macroQuarter,
      onRefreshWorkspaceState,
      stagingPaper,
    ],
  );

  const liveUnifiedSynthesis = useMemo(() => {
    const canonical = normalizeTradingViewSymbol(tvSymbol);
    if (
      serverUnifiedSynthesis &&
      aiReport &&
      normalizeTradingViewSymbol(serverUnifiedSynthesis.symbol) === canonical
    ) {
      return serverUnifiedSynthesis;
    }
    const livePrice =
      real5mCandles[real5mCandles.length - 1]?.close ??
      latestLiveSnap?.primary?.metrics?.lastClose ??
      latestLiveSnap?.primary?.liveQuote?.mid ??
      null;
    return buildUnifiedIctSynthesis({
      symbol: canonical,
      correlatedSymbol: correlatedSmtSymbol,
      timeframe: activeTvTf.slotName,
      livePrice,
      precision: fiveMinPrecision,
      dossiersByTf,
      dexterAnalysis: analysis,
      fourHourPo3,
      coupledMtf,
      masterReportMarkdown: aiReport,
      ipdaLookback: latestLiveSnap?.ipdaLookback ?? null,
      ipdaTime: ipdaTimeLive,
      macroAssessment,
      dayTraderSuite,
      assetDossier: dossier,
      smtComparisonSummary: latestLiveSnap?.smtComparisonSummary ?? null,
      maxWorkspaceRiskPct: activeWorkspace?.maxRiskPct ?? 1.0,
    });
  }, [
    activeTvTf.slotName,
    activeWorkspace?.maxRiskPct,
    aiReport,
    analysis,
    correlatedSmtSymbol,
    coupledMtf,
    dayTraderSuite,
    dossier,
    dossiersByTf,
    fiveMinPrecision,
    fourHourPo3,
    ipdaTimeLive,
    latestLiveSnap?.ipdaLookback,
    latestLiveSnap?.primary?.liveQuote?.mid,
    latestLiveSnap?.primary?.metrics?.lastClose,
    latestLiveSnap?.smtComparisonSummary,
    macroAssessment,
    real5mCandles,
    serverUnifiedSynthesis,
    tvSymbol,
  ]);

  const stagingGate: ReconciliationStagingGateProps = useMemo(() => {
    const parsedLevels = aiReport ? parseMasterAnalysisLevels(aiReport) : null;
    const useDexter =
      activeReconciliation.dexterDirection !== 'WAIT' && Boolean(analysis?.executionPlan);
    const useSec10 =
      !useDexter &&
      activeReconciliation.section10Direction !== 'WAIT' &&
      parsedLevels?.entryPrice !== null &&
      parsedLevels?.stopLoss !== null;

    let side: 'LONG' | 'SHORT' | null = null;
    let entry: number | null = null;
    let stopLoss: number | null = null;
    let tp1: number | null = null;
    let tp2: number | null = null;

    if (useDexter && analysis?.executionPlan) {
      side = activeReconciliation.dexterDirection === 'BUY' ? 'LONG' : 'SHORT';
      entry = analysis.executionPlan.entry;
      stopLoss = analysis.executionPlan.stopLoss;
      tp1 = analysis.executionPlan.tp1Neg1_0Sd;
      tp2 = analysis.executionPlan.tp2Neg2_0Sd;
    } else if (useSec10 && parsedLevels) {
      side = activeReconciliation.section10Direction === 'BUY' ? 'LONG' : 'SHORT';
      entry = parsedLevels.entryPrice;
      stopLoss = parsedLevels.stopLoss;
      const dist = Math.abs((entry ?? 0) - (stopLoss ?? 0));
      tp1 = parsedLevels.tp1 ?? (side === 'LONG' ? (entry ?? 0) + dist : (entry ?? 0) - dist);
      tp2 = parsedLevels.tp2 ?? (side === 'LONG' ? (entry ?? 0) + dist * 2 : (entry ?? 0) - dist * 2);
    }

    const maxRisk = activeWorkspace?.maxRiskPct ?? 1.0;
    const halfRiskMode = activeReconciliation.status === 'ONE_SIDED_PENDING';
    const suggestedRiskPct = halfRiskMode
      ? Math.max(0.25, Math.round((maxRisk / 2) * 100) / 100)
      : maxRisk;
    const capital = activeWorkspace?.startingCapitalUsd ?? 100_000;
    const units =
      entry !== null && stopLoss !== null && Math.abs(entry - stopLoss) > 0
        ? Math.round(((capital * (suggestedRiskPct / 100)) / Math.abs(entry - stopLoss)) * 10000) / 10000
        : null;

    const lockedByConflict = activeReconciliation.status === 'TIMEFRAME_CONFLICT_STANDBY';
    const lockedByStandby = activeReconciliation.status === 'BOTH_STANDBY';
    const canStage =
      !lockedByConflict &&
      !lockedByStandby &&
      side !== null &&
      entry !== null &&
      stopLoss !== null;
    const macroInBlackout = Boolean(
      activeWorkspace?.macroBlackoutPauseEnabled !== false && macroAssessment?.inBlackout,
    );

    return {
      canStage,
      lockedByConflict,
      lockedByStandby,
      macroInBlackout,
      macroReason: macroAssessment?.reason ?? null,
      side,
      entry,
      stopLoss,
      tp1,
      tp2,
      units,
      suggestedRiskPct,
      halfRiskMode,
      staging: stagingPaper,
      feedback: stageFeedback,
      onStage: (opts) => void handleStageReconciledToPaperDesk(opts),
    };
  }, [
    activeReconciliation,
    activeWorkspace?.macroBlackoutPauseEnabled,
    activeWorkspace?.maxRiskPct,
    activeWorkspace?.startingCapitalUsd,
    aiReport,
    analysis,
    handleStageReconciledToPaperDesk,
    macroAssessment,
    stageFeedback,
    stagingPaper,
  ]);

  const isM1Ready = useMemo(
    () => isTopDownExecutionReady(frames.map((f) => f.timeframe)),
    [frames],
  );
  const nextTopDownTf = useMemo(
    () => getNextTopDownTimeframe(activeTvTf.slotName),
    [activeTvTf.slotName],
  );

  function inferPrecisionForSym(sym: string, fallback = 2): number {
    const u = sym.toUpperCase();
    if (u.includes('JPY')) return 3;
    if (u.includes('EUR') || u.includes('GBP') || u.includes('AUD') || u.includes('NZD') || u.includes('CAD') || u.includes('CHF')) {
      return 5;
    }
    return fallback;
  }

  async function runQuantitativeEngine(
    customCandles = candles,
    customBias = htfBias,
    customHigh = anchorHighInput,
    customLow = anchorLowInput,
    customSymbol = symbol,
    customSlBuffer = slBufferInput,
    customTf = timeframe,
    customPrecision?: number,
    customCoupled?: {
      candles4h?: Candle[];
      candles15m?: Candle[];
      candles5m?: Candle[];
      candles1m?: Candle[];
    },
  ) {
    // Prevent running calculations on stale US100/EURUSD bars if the user typed a different Quant Symbol
    const requestedCanonical = normalizeTradingViewSymbol(customSymbol);
    const activeCanonical = normalizeTradingViewSymbol(activeTvSymbolRef.current);
    if (customCandles === candles && requestedCanonical !== activeCanonical) {
      handleTvSymbolChange(customSymbol);
      return;
    }
    if (!Array.isArray(customCandles) || customCandles.length < 5) {
      setEngineError(
        `No verified ${customTf} OHLC candles loaded for ${customSymbol} yet. Click "Sync MTF" or inspect the Live Terminal chart first.`,
      );
      return;
    }

    setEngineLoading(true);
    setEngineError(null);
    const derivedPrecision =
      typeof customPrecision === 'number'
        ? customPrecision
        : inferPrecisionForSym(customSymbol, fiveMinPrecision);
    const c4h = customCoupled?.candles4h ?? candles4h;
    const c15m = customCoupled?.candles15m ?? candles15m;
    const c5m = customCoupled?.candles5m ?? (customTf.toUpperCase() === '5M' ? customCandles : real5mCandles);
    const c1m = customCoupled?.candles1m ?? candles1m;

    try {
      const resp = await fetch('/api/ict/analyze-candles', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          candles: customCandles,
          candles4h: c4h,
          candles15m: c15m,
          candles5m: c5m,
          candles1m: c1m,
          symbol: customSymbol,
          timeframe: customTf,
          htfBias: customBias,
          anchorHigh: customHigh.trim() ? Number(customHigh) : undefined,
          anchorLow: customLow.trim() ? Number(customLow) : undefined,
          slBuffer: Number(customSlBuffer || 0),
          precision: derivedPrecision,
        }),
      });
      const data = await parseJsonResponseSafe<
        IctSetupAnalysis & {
          error?: string;
          fourHourPo3?: FourHourPo3Analysis | null;
          coupledMtf?: Coupled15m5m1mAnalysis | null;
        }
      >(resp, 'ICT/DexterLab analysis');
      if (!resp.ok || !data.ok) {
        setEngineError(data.error ?? 'Failed to run ICT/DexterLab engine.');
        return;
      }
      const computed = data as IctSetupAnalysis;
      setAnalysis(computed);
      if (data.fourHourPo3) {
        setFourHourPo3(data.fourHourPo3);
      } else if (c4h.length >= 3) {
        setFourHourPo3(
          analyzeFourHourPo3({
            candles4h: c4h,
            livePrice: c1m.slice(-1)[0]?.close ?? customCandles.slice(-1)[0]?.close ?? null,
            precision: derivedPrecision,
          }),
        );
      }
      if (data.coupledMtf) {
        setCoupledMtf(data.coupledMtf);
      } else if (c15m.length >= 5 || c5m.length >= 5 || c1m.length >= 5) {
        setCoupledMtf(
          analyzeCoupled15m5m1m({
            symbol: customSymbol,
            candles15m: c15m,
            candles5m: c5m,
            candles1m: c1m,
            candles4h: c4h,
            htfDailyBias: customBias,
            slBuffer: Number(customSlBuffer || 0),
            precision: derivedPrecision,
          }),
        );
      }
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
      const data = await parseJsonResponseSafe<
        { ok?: boolean; error?: string } & Partial<DayTraderValidationSuite>
      >(resp, 'Monte Carlo simulation');
      if (simSeq !== simSeqRef.current) return;
      if (!resp.ok || !data.ok || !data.timeMachine || !data.riskGate) {
        setSimError(data.error ?? 'Monte Carlo simulation failed.');
        return;
      }
      setDayTraderSuite({
        timeMachine: data.timeMachine,
        riskGate: data.riskGate,
        promptDigest: data.promptDigest ?? '',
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
      const data = await parseJsonResponseSafe<{ error?: string; payload?: unknown }>(
        resp,
        'Equity catalyst lookup',
      );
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
      const data = await parseJsonResponseSafe<{
        ok?: boolean;
        dossier?: AssetDossier | null;
        summaries?: AssetDossierSummary[];
      }>(resp, 'Asset ledger load');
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
      const data = await parseJsonResponseSafe<{
        dossier?: AssetDossier | null;
        summaries?: AssetDossierSummary[];
        journal?: { trades: TradeRecord[]; ruleWeights: RuleWeightRecord[] };
        journalStats?: JournalStats;
        liveSnapshotSummary?: string;
        evaluatedCount?: number;
        journalSyncedCount?: number;
        error?: string;
      }>(resp, 'Verify asset outcomes');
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
      const data = await parseJsonResponseSafe<{
        ok?: boolean;
        error?: string;
        dossier?: AssetDossier;
        summaries?: AssetDossierSummary[];
      }>(resp, 'Save thesis');
      if (resp.ok && data.ok && data.dossier) {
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
      const data = await parseJsonResponseSafe<{
        dossier?: AssetDossier | null;
        summaries?: AssetDossierSummary[];
      }>(resp, 'Delete analysis record');
      setDossier(data.dossier ?? null);
      setAllSummaries(data.summaries ?? []);
    }
  }

  const syncReal5mOverlay = useCallback(
    async (targetSym: string, targetCorrSym: string, alsoUpdateQuant = true): Promise<LiveMtfPairResponse | null> => {
      const canonicalTarget = normalizeTradingViewSymbol(targetSym);
      const syncSeq = ++overlaySyncSeqRef.current;
      setFiveMinSyncLoading(true);
      setFiveMinFeedError(null);
      try {
        const qs = new URLSearchParams({
          symbol: canonicalTarget,
          tf: '5M',
          correlated: normalizeTradingViewSymbol(targetCorrSym),
          coupled: '1',
        });
        const resp = await fetch(`/api/ict/live-candles?${qs.toString()}`);
        if (!resp.ok) return null;
        const snap = await parseJsonResponseSafe<LiveMtfPairResponse>(resp, 'Coupled 4H/15M/5M/1M candles');
        if (
          overlaySyncSeqRef.current !== syncSeq ||
          normalizeTradingViewSymbol(activeTvSymbolRef.current) !== canonicalTarget
        ) {
          return null;
        }

        setLatestLiveSnap((prev) =>
          prev && normalizeTradingViewSymbol(prev.primary.tvSymbol) === canonicalTarget && !snap.primary?.ok && prev.primary?.ok
            ? {
                ...prev,
                primary: {
                  ...prev.primary,
                  liveQuote: snap.primary?.liveQuote ?? prev.primary.liveQuote,
                },
              }
            : snap,
        );

        const prec = snap.primary?.precision ?? inferPrecisionForSym(targetSym, 2);
        setFiveMinPrecision(prec);

        const f4h = snap.coupledFrames?.['4H'];
        const f15m = snap.coupledFrames?.['15M'];
        const f1m = snap.coupledFrames?.['1M'];
        const c4h = f4h?.ok ? f4h.candles.slice(-24) : [];
        const c15m = f15m?.ok ? f15m.candles.slice(-45) : [];
        const c1m = f1m?.ok ? f1m.candles.slice(-45) : [];
        setCandles4h(c4h);
        setCandles15m(c15m);
        setCandles1m(c1m);

        const extraDossiers: Partial<Record<string, TimeframeIctDossier>> = {};
        if (f4h?.ictDossier) extraDossiers['4H'] = f4h.ictDossier;
        if (f15m?.ictDossier) extraDossiers['15M'] = f15m.ictDossier;
        if (snap.primary?.ictDossier) extraDossiers['5M'] = snap.primary.ictDossier;
        if (f1m?.ictDossier) extraDossiers['1M'] = f1m.ictDossier;
        if (Object.keys(extraDossiers).length > 0) {
          setDossiersByTf((prev) => ({ ...prev, ...extraDossiers }));
        }

        if (snap.fourHourPo3 !== undefined) setFourHourPo3(snap.fourHourPo3 ?? null);
        if (snap.coupled15m5m1m !== undefined) setCoupledMtf(snap.coupled15m5m1m ?? null);

        if (!snap.primary?.ok || snap.primary.candles.length < 5) {
          setReal5mCandles([]);
          setFiveMinSource(snap.primary?.liveQuote?.ok ? 'live_ws_quote' : 'unavailable');
          setFiveMinDossier(null);
          setFiveMinFeedError(
            snap.primary?.error ??
              `Real 5M historical bars for ${canonicalTarget} are temporarily unavailable.`,
          );
          if (alsoUpdateQuant) {
            setCandles([]);
            setAnalysis(null);
            setDayTraderSuite(null);
            const mid = snap.primary?.liveQuote?.mid;
            if (typeof mid === 'number' && Number.isFinite(mid)) {
              setEngineError(
                `5M OHLC bars temporarily rate-limited for ${canonicalTarget}; verified Live WS Spot is ${mid.toFixed(prec)}. Retry Sync MTF shortly or view Live Terminal.`,
              );
            }
          }
          return snap;
        }

        const slice5m = snap.primary.candles.slice(-45);
        setReal5mCandles(slice5m);
        setFiveMinSource(snap.primary.source);
        setFiveMinDossier(snap.primary.ictDossier ?? null);
        setFiveMinFeedError(null);

        if (alsoUpdateQuant && snap.primary.metrics) {
          const m = snap.primary.metrics;
          const derivedBias: Bias =
            snap.coupled15m5m1m?.bias && snap.coupled15m5m1m.bias !== 'NO_TRADE_WAIT'
              ? snap.coupled15m5m1m.bias
              : snap.fourHourPo3?.ok && snap.fourHourPo3.bias !== 'NEUTRAL'
                ? snap.fourHourPo3.bias
                : snap.primary.latestSweep?.expectedDirection === 'BEARISH'
                  ? 'BEARISH'
                  : snap.primary.latestSweep?.expectedDirection === 'BULLISH'
                    ? 'BULLISH'
                    : m.zoneLabel === 'PREMIUM'
                      ? 'BEARISH'
                      : 'BULLISH';
          const shortSym = snap.primary.tvSymbol.split(':')[1] ?? snap.primary.tvSymbol;
          const highStr = m.rangeHigh.toFixed(prec);
          const lowStr = m.rangeLow.toFixed(prec);
          const slBuf = Number(((m.rangeHigh - m.rangeLow) * 0.015).toFixed(prec));
          const slBufStr = String(slBuf > 0 ? slBuf : prec >= 4 ? 0.0002 : 0.5);

          setSymbol(shortSym);
          setTimeframe('5M');
          setHtfBias(derivedBias);
          setCandles(slice5m);
          setAnchorHighInput(highStr);
          setAnchorLowInput(lowStr);
          setSlBufferInput(slBufStr);
          void runQuantitativeEngine(
            slice5m,
            derivedBias,
            highStr,
            lowStr,
            shortSym,
            slBufStr,
            '5M',
            prec,
            {
              candles4h: c4h,
              candles15m: c15m,
              candles5m: slice5m,
              candles1m: c1m,
            },
          );
        }
        return snap;
      } catch {
        return null;
      } finally {
        setFiveMinSyncLoading(false);
      }
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [],
  );

  useEffect(() => {
    void fetch('/api/ict/day-trader-skill/status')
      .then((r) => r.json())
      .then((d) => {
        if (d.ok && d.status) setSkillStatus(d.status as DayTraderSkillStatusView);
      })
      .catch(() => {});

    // Always hydrate real 5M candles + SD levels for the active asset on load
    void syncReal5mOverlay(tvSymbol, correlatedSmtSymbol, true);

    if (liveFeedVisionEnabled && activeTvTf.slotName !== '5M') {
      void fetchAndCaptureTf(tvSymbol, correlatedSmtSymbol, activeTvTf.slotName, false, false);
    } else if (liveFeedVisionEnabled) {
      void fetchAndCaptureTf(tvSymbol, correlatedSmtSymbol, '5M', false, false);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  function loadPreset(preset: 'NQ' | 'EURUSD' | 'V75' | 'PAINX400' | 'FXVOL40') {
    if (preset === 'V75') {
      resetAssetScopedState('DERIV:VOLATILITY_75_INDEX', true);
      setTvSymbol('DERIV:VOLATILITY_75_INDEX');
      setCorrelatedSmtSymbol('DERIV:VOLATILITY_100_INDEX');
      setSymbol('VOLATILITY_75_INDEX');
      setTimeframe('5M');
      void syncReal5mOverlay('DERIV:VOLATILITY_75_INDEX', 'DERIV:VOLATILITY_100_INDEX', true);
      void fetchAndCaptureTf('DERIV:VOLATILITY_75_INDEX', 'DERIV:VOLATILITY_100_INDEX', activeTvTf.slotName, false, false);
      return;
    }
    if (preset === 'PAINX400') {
      resetAssetScopedState('WELTRADE:PainX-400', true);
      setTvSymbol('WELTRADE:PainX-400');
      setCorrelatedSmtSymbol('WELTRADE:GainX-400');
      setSymbol('PainX-400');
      setTimeframe('5M');
      void syncReal5mOverlay('WELTRADE:PainX-400', 'WELTRADE:GainX-400', true);
      void fetchAndCaptureTf('WELTRADE:PainX-400', 'WELTRADE:GainX-400', activeTvTf.slotName, false, false);
      return;
    }
    if (preset === 'FXVOL40') {
      resetAssetScopedState('WELTRADE:FX-Vol-40', true);
      setTvSymbol('WELTRADE:FX-Vol-40');
      setCorrelatedSmtSymbol('WELTRADE:SFX-Vol-40');
      setSymbol('FX-Vol-40');
      setTimeframe('5M');
      void syncReal5mOverlay('WELTRADE:FX-Vol-40', 'WELTRADE:SFX-Vol-40', true);
      void fetchAndCaptureTf('WELTRADE:FX-Vol-40', 'WELTRADE:SFX-Vol-40', activeTvTf.slotName, false, false);
      return;
    }
    if (preset === 'NQ') {
      resetAssetScopedState('CAPITALCOM:US100', false);
      const stack = buildSampleCoupledStack('NQ');
      const po3Sample = analyzeFourHourPo3({
        candles4h: stack.candles4h,
        livePrice: stack.candles1m[stack.candles1m.length - 1]?.close ?? null,
        precision: 2,
      });
      const coupledSample = analyzeCoupled15m5m1m({
        symbol: 'NQ1!',
        candles15m: stack.candles15m,
        candles5m: stack.candles5m,
        candles1m: stack.candles1m,
        candles4h: stack.candles4h,
        fourHourPo3: po3Sample,
        htfDailyBias: 'BEARISH',
        slBuffer: 0.5,
        precision: 2,
      });
      setTvSymbol('CAPITALCOM:US100');
      setCorrelatedSmtSymbol('CAPITALCOM:US500');
      setSymbol('NQ1!');
      setTimeframe('5M');
      setHtfBias('BEARISH');
      setCandles(stack.candles5m);
      setReal5mCandles(stack.candles5m);
      setCandles4h(stack.candles4h);
      setCandles15m(stack.candles15m);
      setCandles1m(stack.candles1m);
      setFourHourPo3(po3Sample);
      setCoupledMtf(coupledSample);
      setFiveMinSource('sample');
      setFiveMinPrecision(2);
      setFiveMinDossier(null);
      setAnchorHighInput('21456.5');
      setAnchorLowInput('21380.0');
      setSlBufferInput('0.5');
      void runQuantitativeEngine(
        stack.candles5m,
        'BEARISH',
        '21456.5',
        '21380.0',
        'NQ1!',
        '0.5',
        '5M',
        2,
        stack,
      );
      void fetchAndCaptureTf('CAPITALCOM:US100', 'CAPITALCOM:US500', activeTvTf.slotName, false, false);
    } else {
      resetAssetScopedState('FX:EURUSD', false);
      const stack = buildSampleCoupledStack('EURUSD');
      const po3Sample = analyzeFourHourPo3({
        candles4h: stack.candles4h,
        livePrice: stack.candles1m[stack.candles1m.length - 1]?.close ?? null,
        precision: 4,
      });
      const coupledSample = analyzeCoupled15m5m1m({
        symbol: 'EURUSD',
        candles15m: stack.candles15m,
        candles5m: stack.candles5m,
        candles1m: stack.candles1m,
        candles4h: stack.candles4h,
        fourHourPo3: po3Sample,
        htfDailyBias: 'BULLISH',
        slBuffer: 0.0002,
        precision: 4,
      });
      setTvSymbol('FX:EURUSD');
      setCorrelatedSmtSymbol('CAPITALCOM:DXY');
      setSymbol('EURUSD');
      setTimeframe('5M');
      setHtfBias('BULLISH');
      setCandles(stack.candles5m);
      setReal5mCandles(stack.candles5m);
      setCandles4h(stack.candles4h);
      setCandles15m(stack.candles15m);
      setCandles1m(stack.candles1m);
      setFourHourPo3(po3Sample);
      setCoupledMtf(coupledSample);
      setFiveMinSource('sample');
      setFiveMinPrecision(4);
      setFiveMinDossier(null);
      setAnchorHighInput('1.0562');
      setAnchorLowInput('1.0512');
      setSlBufferInput('0.0002');
      void runQuantitativeEngine(
        stack.candles5m,
        'BULLISH',
        '1.0562',
        '1.0512',
        'EURUSD',
        '0.0002',
        '5M',
        4,
        stack,
      );
      void fetchAndCaptureTf('FX:EURUSD', 'CAPITALCOM:DXY', activeTvTf.slotName, false, false);
    }
  }

  const handleFrameCaptured = useCallback((captured: CapturedChartFrame) => {
    const newFrame: UploadedFrame = {
      id: `${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      timeframe: captured.timeframe,
      symbol: captured.symbol ?? normalizeTradingViewSymbol(activeTvSymbolRef.current),
      source: captured.source,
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
      const canonicalTarget = normalizeTradingViewSymbol(targetSym);
      try {
        const qs = new URLSearchParams({
          symbol: canonicalTarget,
          tf: tfSlot,
          correlated: normalizeTradingViewSymbol(targetCorrSym),
        });
        const resp = await fetch(`/api/ict/live-candles?${qs.toString()}`);
        const snap = await parseJsonResponseSafe<LiveMtfPairResponse>(resp, `Live ${tfSlot} candles`);
        if (normalizeTradingViewSymbol(activeTvSymbolRef.current) !== canonicalTarget) {
          return null;
        }
        setLatestLiveSnap(snap);

        if (!snap.primary?.ok || snap.primary.candles.length === 0) {
          return null;
        }

        if (snap.primary.ictDossier) {
          const d = snap.primary.ictDossier;
          setDossiersByTf((prev) => ({ ...prev, [tfSlot]: d }));
          if (!htfBiasUserLocked && (tfSlot === '4H' || tfSlot === 'Daily') && d.bias !== 'NEUTRAL') {
            setHtfBias(d.bias);
          }
        }

        if (tfSlot === '5M' && snap.primary.candles.length >= 5) {
          setReal5mCandles(snap.primary.candles.slice(-45));
          setFiveMinSource(snap.primary.source);
          setFiveMinPrecision(snap.primary.precision ?? 2);
          setFiveMinDossier(snap.primary.ictDossier ?? null);
          setFiveMinFeedError(null);
        }

        if (syncQuantPanel && snap.primary.candles.length >= 10 && snap.primary.metrics) {
          const recentCandles = snap.primary.candles.slice(-45);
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
          const shortSym = snap.primary.tvSymbol.split(':')[1] ?? snap.primary.tvSymbol;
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
          symbol: snap.primary.tvSymbol,
          source: 'live_feed',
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
      if (normalized !== normalizeTradingViewSymbol(activeTvSymbolRef.current)) {
        resetAssetScopedState(normalized, true);
      }
      setTvSymbol(normalized);
      setCorrelatedSmtSymbol(nextCorr);
      const shortName = normalized.split(':')[1] ?? normalized;
      setSymbol(shortName);
      void syncReal5mOverlay(normalized, nextCorr, true);
      if (activeTvTf.slotName !== '5M') {
        void fetchAndCaptureTf(normalized, nextCorr, activeTvTf.slotName, false, false);
      } else {
        void fetchAndCaptureTf(normalized, nextCorr, '5M', false, false);
      }
    },
    [activeTvTf.slotName, fetchAndCaptureTf, resetAssetScopedState, syncReal5mOverlay],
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
      const rawDataUrl = String(reader.result ?? '');
      const emitCaptured = (dataUrl: string, mimeType: string) => {
        const commaIdx = dataUrl.indexOf(',');
        const dataBase64 = commaIdx >= 0 ? dataUrl.slice(commaIdx + 1) : dataUrl;
        handleFrameCaptured({
          timeframe: selectedSlotTf,
          mimeType,
          dataBase64,
          previewUrl: dataUrl,
          capturedAtNy: nyTime || undefined,
        });
      };

      const rawCommaIdx = rawDataUrl.indexOf(',');
      const rawB64Len = rawCommaIdx >= 0 ? rawDataUrl.length - rawCommaIdx - 1 : rawDataUrl.length;
      if (rawB64Len <= 450_000) {
        emitCaptured(rawDataUrl, file.type || 'image/png');
        return;
      }

      const img = new Image();
      img.onload = () => {
        const maxWidth = 1280;
        const scale = img.width > maxWidth ? maxWidth / img.width : 1;
        const canvas = document.createElement('canvas');
        canvas.width = Math.max(1, Math.round(img.width * scale));
        canvas.height = Math.max(1, Math.round(img.height * scale));
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          emitCaptured(rawDataUrl, file.type || 'image/png');
          return;
        }
        ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
        const compressedUrl = canvas.toDataURL('image/jpeg', 0.82);
        emitCaptured(compressedUrl, 'image/jpeg');
      };
      img.onerror = () => emitCaptured(rawDataUrl, file.type || 'image/png');
      img.src = rawDataUrl;
    };
    reader.readAsDataURL(file);
    e.target.value = '';
  }

  const handleAnalyzeChartStack = useCallback(
    async (explicitFrames?: UploadedFrame[]) => {
      if (aiLoading) return;
      const canonicalTvSym = normalizeTradingViewSymbol(tvSymbol);
      const sourceFrames = explicitFrames ?? framesRef.current;
      const { matching: matchingFrames, rejectedCount } = filterFramesForSymbol(
        sourceFrames,
        canonicalTvSym,
      );

      if (matchingFrames.length === 0) {
        setAiError(
          rejectedCount > 0
            ? `Rejected ${rejectedCount} stale frame(s) belonging to another asset. Capture or attach chart frames for ${canonicalTvSym} before running 10-Section analysis.`
            : `No chart frames captured yet for ${canonicalTvSym}. Click "Auto-Scan All 8 TFs" or attach/paste a chart image first.`,
        );
        return;
      }

      const snapMatchesTarget =
        Boolean(latestLiveSnap?.primary?.tvSymbol) &&
        normalizeTradingViewSymbol(latestLiveSnap!.primary.tvSymbol) === canonicalTvSym;

      const readiness = verifyChartLoadReadiness({
        targetSymbol: canonicalTvSym,
        iframeLoaded: Boolean(chartIframeLoadedInfo),
        iframeLoadedSymbol: chartIframeLoadedInfo?.symbol ?? null,
        liveFeedSymbol: snapMatchesTarget ? latestLiveSnap?.primary?.tvSymbol : null,
        liveFeedOk: snapMatchesTarget ? Boolean(latestLiveSnap?.primary?.ok) : false,
        liveFeedCandlesCount: snapMatchesTarget ? latestLiveSnap?.primary?.candles?.length ?? 0 : 0,
        liveQuoteOk: snapMatchesTarget ? Boolean(latestLiveSnap?.primary?.liveQuote?.ok) : false,
        liveQuoteSymbol: snapMatchesTarget ? latestLiveSnap?.primary?.liveQuote?.tvSymbol : null,
        uploadedFramesCount: matchingFrames.length,
      });

      if (!readiness.ready) {
        setAiError(readiness.reason ?? `Chart is not verified loaded for ${canonicalTvSym} yet.`);
        return;
      }

      setAiLoading(true);
      setAiError(null);
      try {
        const ordered = [...matchingFrames].sort(
          (a, b) => TIMEFRAME_OPTIONS.indexOf(a.timeframe) - TIMEFRAME_OPTIONS.indexOf(b.timeframe),
        );

        const chartStateSummary = [
          analysis && normalizeTradingViewSymbol(analysis.symbol) === canonicalTvSym && analysis.dexterlabSd
            ? `Quantitative Reference (${canonicalTvSym}): Bias=${analysis.verdict}, Confluence=${analysis.confluenceScore}/10, SD[-1.0=${analysis.dexterlabSd.sdNeg1_0}, -2.0=${analysis.dexterlabSd.sdNeg2_0}, -2.5=${analysis.dexterlabSd.sdNeg2_5}, -4.0=${analysis.dexterlabSd.sdNeg4_0}]`
            : '',
          snapMatchesTarget && latestLiveSnap?.primary?.metrics
            ? `Live Feed Snapshot (${latestLiveSnap.primary.tvSymbol}): Last=${latestLiveSnap.primary.metrics.lastClose}, EQ50=${latestLiveSnap.primary.metrics.equilibrium50} (${latestLiveSnap.primary.metrics.zoneLabel}), ${latestLiveSnap.smtComparisonSummary}`
            : snapMatchesTarget && latestLiveSnap?.primary?.liveQuote?.ok
              ? `Live Quote Snapshot (${latestLiveSnap.primary.tvSymbol}): Bid=${latestLiveSnap.primary.liveQuote.bid}, Ask=${latestLiveSnap.primary.liveQuote.ask}, Mid=${latestLiveSnap.primary.liveQuote.mid}`
              : '',
        ]
          .filter(Boolean)
          .join(' | ');

        const quantModelSummary = [
          analysis && normalizeTradingViewSymbol(analysis.symbol) === canonicalTvSym
            ? formatDexterLabContextForPrompt(analysis, canonicalTvSym)
            : '',
          coupledMtf?.ok && normalizeTradingViewSymbol(coupledMtf.symbol) === canonicalTvSym
            ? formatCoupledMtfAndPo3ForPrompt(coupledMtf)
            : '',
        ]
          .filter(Boolean)
          .join('\n\n');

        const compactedFrames = compactFramesPayload(ordered, 8, 8_500_000);
        const resp = await fetch('/api/ict/analyze-charts', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            symbol: canonicalTvSym,
            correlatedSymbol: correlatedSmtSymbol,
            tradingViewInterval: activeTvTf.slotName,
            frames: compactedFrames.map((f) => ({
              timeframe: f.timeframe,
              symbol: f.symbol ?? canonicalTvSym,
              source: f.source,
              mimeType: f.mimeType,
              dataBase64: f.dataBase64,
              capturedAtNy: f.capturedAtNy,
            })),
            anchorHigh:
              anchorHighInput.trim() && real5mCandles.length > 0 ? Number(anchorHighInput) : undefined,
            anchorLow:
              anchorLowInput.trim() && real5mCandles.length > 0 ? Number(anchorLowInput) : undefined,
            notes: aiNotes,
            chartStateSummary: chartStateSummary || undefined,
            quantModelSummary: quantModelSummary || undefined,
            accountBudgetUsd: Number(accountBudgetRef.current) || 5000,
          }),
        });
        const data = await parseJsonResponseSafe<{
          ok?: boolean;
          error?: string;
          analysis?: string;
          dayTraderValidation?: DayTraderValidationSuite | null;
          dossier?: AssetDossier | null;
          unifiedSynthesis?: FinalUnifiedTradeReport | null;
          dossiersByTf?: Partial<Record<string, TimeframeIctDossier>> | null;
          fourHourPo3?: FourHourPo3Analysis | null;
          coupledMtf?: Coupled15m5m1mAnalysis | null;
        }>(resp, '10-Section Report');
        if (!resp.ok || !data.ok || !data.analysis) {
          setAiError(data.error ?? 'Multimodal chart analysis failed.');
          return;
        }
        setAiReport(data.analysis);
        if (data.dossiersByTf) {
          setDossiersByTf((prev) => ({ ...prev, ...data.dossiersByTf }));
        }
        if (data.fourHourPo3) setFourHourPo3(data.fourHourPo3);
        if (data.coupledMtf) setCoupledMtf(data.coupledMtf);
        if (data.unifiedSynthesis) {
          setServerUnifiedSynthesis(data.unifiedSynthesis);
        }
        if (data.dayTraderValidation) {
          setDayTraderSuite(data.dayTraderValidation);
        }
        if (data.dossier) {
          setDossier(data.dossier);
          void refreshAssetLedger(canonicalTvSym);
        }
        setCopilotMessages((prev) => [
          ...prev,
          {
            id: `${Date.now()}-master`,
            role: 'jarvis',
            timeframe: activeTvTf.slotName,
            text: `Completed full 10-Section + 9.5 MASTER STANDARD ANALYSIS for ${canonicalTvSym} and archived it to persistent IPDA Asset Memory.`,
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
      chartIframeLoadedInfo,
      correlatedSmtSymbol,
      latestLiveSnap,
      real5mCandles.length,
      refreshAssetLedger,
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
      const symbolChanged = Boolean(directive.symbol) && nextSym !== normalizeTradingViewSymbol(activeTvSymbolRef.current);
      if (symbolChanged) {
        resetAssetScopedState(nextSym, true);
      }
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
      if (symbolChanged) {
        void syncReal5mOverlay(nextSym, nextCorr, true);
      }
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
      const canonicalInfoSym = normalizeTradingViewSymbol(info.symbol);
      lastLoadedTvKeyRef.current = `${canonicalInfoSym}|${info.tvInterval}`;
      if (normalizeTradingViewSymbol(activeTvSymbolRef.current) === canonicalInfoSym) {
        setChartIframeLoadedInfo({
          symbol: canonicalInfoSym,
          tvInterval: info.tvInterval,
          slotName: info.slotName,
        });
      }
      if (
        tvLoadWaiterRef.current &&
        tvLoadWaiterRef.current.expectedSymbol === canonicalInfoSym &&
        tvLoadWaiterRef.current.expectedInterval === info.tvInterval
      ) {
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
        if (
          tvLoadWaiterRef.current?.expectedSymbol === normalizedSym &&
          tvLoadWaiterRef.current?.expectedInterval === targetTvInterval
        ) {
          tvLoadWaiterRef.current = null;
        }
        resolve();
      }, timeoutMs);
      tvLoadWaiterRef.current = {
        expectedSymbol: normalizedSym,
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
    const scanTargetSymbol = normalizeTradingViewSymbol(tvSymbol);
    const scanCorrSymbol = normalizeTradingViewSymbol(correlatedSmtSymbol);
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
        if (normalizeTradingViewSymbol(activeTvSymbolRef.current) !== scanTargetSymbol) break;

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
          statusText: `Step ${idx + 1}/8 (${tfSlot}): Loading ${scanTargetSymbol} chart & waiting for candles to render...`,
        });

        // Wait for the chart terminal iframe to fire onLoad for this EXACT symbol + interval
        await waitForTvChartToLoad(scanTargetSymbol, tvInterval, 6500);
        if (cancelAutoScanRef.current) break;
        await sleep(750);
        if (cancelAutoScanRef.current) break;

        setScanProgress({
          step: idx + 1,
          total: TOP_DOWN_SEQUENCE.length,
          timeframe: tfSlot,
          phase: 'CAPTURING_CHART',
          statusText: `Step ${idx + 1}/8 (${tfSlot}): ${scanTargetSymbol} loaded — capturing OHLC structure, PD arrays & SMT state...`,
        });

        if (pixelCapturerRef.current) {
          pixelCapturerRef.current(tfSlot);
        }

        const shouldSyncQuant = tfSlot === '5M' || tfSlot === '1M';
        let frame = await fetchAndCaptureTf(scanTargetSymbol, scanCorrSymbol, tfSlot, false, shouldSyncQuant);
        if (!frame && !cancelAutoScanRef.current) {
          await sleep(500);
          frame = await fetchAndCaptureTf(scanTargetSymbol, scanCorrSymbol, tfSlot, false, shouldSyncQuant);
        }
        if (frame) {
          collected.push(frame);
        }
        await sleep(300);
      }

      if (cancelAutoScanRef.current) {
        setAiError(
          `Auto-Scan paused by operator. Captured ${collected.length} chart frame(s) for ${scanTargetSymbol} — you can resume or run the 10-Section analysis with the captured stack.`,
        );
        return;
      }

      if (collected.length > 0) {
        setScanProgress({
          step: TOP_DOWN_SEQUENCE.length,
          total: TOP_DOWN_SEQUENCE.length,
          timeframe: '1M',
          phase: 'RUNNING_REPORT',
          statusText: `Verified ${scanTargetSymbol} chart & scanned ${collected.length} timeframes. Synthesizing 10-Section Master Standard Analysis...`,
        });
        await handleAnalyzeChartStack(collected);
      } else {
        setAiError(
          `Could not capture verified OHLC bars for ${scanTargetSymbol} during Auto-Scan (rate-limit cooldown or offline). Wait ~60s and retry Sync 5M, or paste screenshots (Ctrl+V) from the loaded chart terminal to run the 10-Section analysis.`,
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
        : latestLiveSnap?.primary?.liveQuote?.ok
          ? `Primary ${latestLiveSnap.primary.tvSymbol} Live Quote: Bid=${latestLiveSnap.primary.liveQuote.bid}, Ask=${latestLiveSnap.primary.liveQuote.ask}, Mid=${latestLiveSnap.primary.liveQuote.mid}`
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
          appContextSummary: appContextSummary || undefined,
        }),
      });
      const data = await parseJsonResponseSafe<{ ok?: boolean; reply?: string; error?: string }>(
        resp,
        'Co-Pilot turn',
      );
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
    } catch (err) {
      setCopilotMessages((prev) => [
        ...prev,
        {
          id: `${Date.now()}-err`,
          role: 'jarvis',
          timeframe: activeTvTf.slotName,
          text: err instanceof Error ? err.message : 'Co-Pilot request failed.',
        },
      ]);
    } finally {
      setCopilotLoading(false);
    }
  }

  function handleCopilotSubmit(e: FormEvent) {
    e.preventDefault();
    void submitCopilotMessage(copilotInput);
  }

  // Broadcast live ICT desk state & candles upward for Full-App & Chart Composite AI Visibility
  useEffect(() => {
    if (!onIctTelemetryChange) return;
    const snapMatches =
      Boolean(latestLiveSnap?.primary?.tvSymbol) &&
      normalizeTradingViewSymbol(latestLiveSnap!.primary.tvSymbol) === normalizeTradingViewSymbol(tvSymbol);
    const liveQuote = snapMatches ? latestLiveSnap?.primary?.liveQuote ?? null : null;
    const lastPrice =
      real5mCandles[real5mCandles.length - 1]?.close ??
      (snapMatches ? latestLiveSnap?.primary?.metrics?.lastClose : null) ??
      liveQuote?.mid ??
      null;
    const fvg =
      analysis?.activeFvg ??
      fiveMinDossier?.bullishFvgs?.slice(-1)[0] ??
      fiveMinDossier?.bearishFvgs?.slice(-1)[0] ??
      null;
    const sd = analysis?.dexterlabSd ?? null;
    onIctTelemetryChange({
      symbol: normalizeTradingViewSymbol(tvSymbol),
      correlatedSymbol: normalizeTradingViewSymbol(correlatedSmtSymbol),
      timeframe: activeTvTf.slotName,
      lastPrice,
      liveQuoteMid: liveQuote?.mid ?? null,
      chartLoaded:
        Boolean(chartIframeLoadedInfo?.symbol === normalizeTradingViewSymbol(tvSymbol)) ||
        (snapMatches && Boolean(latestLiveSnap?.primary?.ok)),
      framesCaptured: frames.map((f) => f.timeframe),
      fiveMinCandlesCount: real5mCandles.length,
      fiveMinSource,
      quantBias: analysis?.verdict ?? null,
      quantScore: analysis?.confluenceScore ?? null,
      fvgSummary: fvg ? `${fvg.direction} FVG [${fvg.low}..${fvg.high}] CE=${fvg.consequentEncroachment}` : null,
      sdLevels: sd
        ? { sd1: sd.sdNeg1_0, sd2: sd.sdNeg2_0, sd4: sd.sdNeg4_0 }
        : null,
      candles: real5mCandles,
      dossier: fiveMinDossier,
      analysis,
      liveQuote,
      reportExcerpt: aiReport ? aiReport.slice(0, 420) : null,
    });
  }, [
    activeTvTf.slotName,
    aiReport,
    analysis,
    chartIframeLoadedInfo,
    correlatedSmtSymbol,
    fiveMinDossier,
    fiveMinSource,
    frames,
    latestLiveSnap,
    onIctTelemetryChange,
    real5mCandles,
    tvSymbol,
  ]);

  const capturedSet = useMemo(() => new Set(frames.map((f) => f.timeframe.toUpperCase())), [frames]);

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h2 className="text-lg font-display font-semibold tracking-tight text-[#161B18] dark:text-[#E8ECE9]">
            ICT 2022 + DexterLab Quantitative Market Desk
          </h2>
          <p className="text-xs text-[#646D67] dark:text-[#8E9892] mt-0.5">
            Live TradingView &amp; Weltrade desk, guided Monthly -&gt; 1M top-down Co-Pilot voice/vision walkthrough, and 10-Section + 9.5 Master Standard Analysis.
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
            onClick={() => loadPreset('PAINX400')}
            className="ac-glass-btn px-3 py-1.5 rounded-xl text-xs font-medium text-[#2A8556] dark:text-[#5DBE8A] cursor-pointer whitespace-nowrap"
          >
            Weltrade PainX 400
          </button>
          <button
            type="button"
            onClick={() => loadPreset('FXVOL40')}
            className="ac-glass-btn px-3 py-1.5 rounded-xl text-xs font-medium cursor-pointer whitespace-nowrap"
          >
            Weltrade FX Vol 40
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

      <SectionGuidePanel sectionId="ict" />

      {macroAssessment && (
        <div
          data-testid="ict-macro-calendar-strip"
          className={`rounded-xl border px-3.5 py-2 flex flex-wrap items-center justify-between gap-2 text-xs font-mono ${
            macroAssessment.phase === 'ACTIVE_BLACKOUT'
              ? 'border-rose-500/45 bg-rose-500/10 text-rose-700 dark:text-rose-200'
              : macroAssessment.phase === 'APPROACHING'
                ? 'border-amber-500/45 bg-amber-500/10 text-amber-700 dark:text-amber-200'
                : 'ac-surface text-[#646D67] dark:text-[#8E9892]'
          }`}
        >
          <div className="flex items-center gap-2 min-w-0">
            <AlertTriangle className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
            <span className="truncate">
              <strong className="text-[#161B18] dark:text-[#E8ECE9]">{macroAssessment.symbol}</strong> · {macroAssessment.reason}
            </span>
          </div>
          <span className="tabular-nums font-semibold shrink-0">
            {macroAssessment.countdownText}
          </span>
        </div>
      )}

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
                  <table className="w-full min-w-[440px] text-[11px] tabular-nums">
                    <thead>
                      <tr className="text-[#646D67] dark:text-[#8E9892] border-b border-black/[0.08] dark:border-white/[0.08]">
                        <th className="py-1.5 pr-2 text-left font-medium whitespace-nowrap">Window</th>
                        <th className="py-1.5 px-2 text-right font-medium whitespace-nowrap">Low (SSL)</th>
                        <th className="py-1.5 px-2 text-right font-medium whitespace-nowrap">50% EQ</th>
                        <th className="py-1.5 px-2 text-right font-medium whitespace-nowrap">High (BSL)</th>
                        <th className="py-1.5 pl-2 text-right font-medium whitespace-nowrap">Zone</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-black/[0.06] dark:divide-white/[0.06]">
                      {latestLiveSnap.ipdaLookback.windows.map((w) => (
                        <tr key={w.lookbackDays}>
                          <td className="py-1.5 pr-2 text-[#161B18] dark:text-[#E8ECE9] whitespace-nowrap">{w.lookbackDays}D Range</td>
                          <td className="py-1.5 px-2 text-right text-[#646D67] dark:text-[#CBD3CE] whitespace-nowrap">{w.low}</td>
                          <td className="py-1.5 px-2 text-right text-teal-700 dark:text-cyan-300 whitespace-nowrap">{w.equilibrium50}</td>
                          <td className="py-1.5 px-2 text-right text-[#646D67] dark:text-[#CBD3CE] whitespace-nowrap">{w.high}</td>
                          <td
                            className={`py-1.5 pl-2 text-right font-semibold whitespace-nowrap ${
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
                className="w-full sm:w-auto sm:flex-1 sm:min-w-[220px] bg-white dark:bg-[#0B100E] border border-black/15 dark:border-white/15 rounded-lg px-2.5 py-1.5 text-[#161B18] dark:text-[#E8ECE9]"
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
            dexterAnalysis={analysis}
            stagingGate={stagingGate}
            unifiedSynthesis={liveUnifiedSynthesis}
            dossiersByTf={dossiersByTf}
            ipdaLookback={latestLiveSnap?.ipdaLookback ?? null}
            ipdaTime={ipdaTimeLive}
            macroAssessment={macroAssessment}
            dayTraderSuite={dayTraderSuite}
            assetDossier={dossier}
            livePrice={
              real5mCandles[real5mCandles.length - 1]?.close ??
              latestLiveSnap?.primary?.metrics?.lastClose ??
              latestLiveSnap?.primary?.liveQuote?.mid ??
              null
            }
            precision={fiveMinPrecision}
            correlatedSymbol={correlatedSmtSymbol}
            smtComparisonSummary={latestLiveSnap?.smtComparisonSummary ?? null}
            stagingUnified={stagingPaper}
            stageUnifiedFeedback={stageFeedback}
            onStageUnifiedTrade={(rep, opts) => void handleStageUnifiedTrade(rep, opts)}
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
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault();
                  handleTvSymbolChange(symbol);
                }
              }}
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
              onChange={(e) => {
                setHtfBiasUserLocked(true);
                setHtfBias(e.target.value as Bias);
              }}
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

      {/* Coupled 4H PO3 + 15M->5M->1M Candlestick & DexterLab SD Overlay + Cross-Model Gate */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-5 items-start">
        <FiveMinSdOverlayChart
          symbol={tvSymbol}
          shortSymbol={symbol}
          timeframe="5M"
          candles={real5mCandles}
          candlesByTf={{
            '4H': candles4h,
            '15M': candles15m,
            '5M': real5mCandles,
            '1M': candles1m,
          }}
          dossiersByTf={{
            '4H': dossiersByTf['4H'] ?? null,
            '15M': dossiersByTf['15M'] ?? null,
            '5M': dossiersByTf['5M'] ?? fiveMinDossier,
            '1M': dossiersByTf['1M'] ?? null,
          }}
          analysis={analysis}
          dossier={fiveMinDossier}
          fourHourPo3={fourHourPo3}
          coupledMtf={coupledMtf}
          source={fiveMinSource}
          precision={fiveMinPrecision}
          loading={fiveMinSyncLoading}
          themeMode={themeMode}
          liveQuote={
            latestLiveSnap?.primary?.tvSymbol &&
            normalizeTradingViewSymbol(latestLiveSnap.primary.tvSymbol) === normalizeTradingViewSymbol(tvSymbol)
              ? latestLiveSnap.primary.liveQuote ?? null
              : null
          }
          feedError={fiveMinFeedError}
          onSyncReal5m={() => void syncReal5mOverlay(tvSymbol, correlatedSmtSymbol, true)}
        />

        <section
          data-testid="cross-model-gate-panel"
          className="xl:col-span-5 ac-surface rounded-2xl p-4 space-y-4"
        >
          <div className="flex flex-wrap items-center justify-between gap-2 pb-2 border-b border-black/[0.08] dark:border-white/[0.08]">
            <h3 className="text-sm font-display font-semibold text-[#161B18] dark:text-[#E8ECE9]">
              ICT 2022 Execution &amp; DexterLab Cross-Model Gate
            </h3>
            {coupledMtf?.ok && (
              <span
                className={`px-2 py-0.5 rounded-lg border text-[10px] font-mono font-semibold ${
                  coupledMtf.alignmentState === 'FULL_TRIPLE_ALIGNMENT'
                    ? 'bg-emerald-500/15 text-[#2A8556] dark:text-emerald-300 border-emerald-500/40'
                    : coupledMtf.alignmentState === 'CONFLICT_NO_BLUFF'
                      ? 'bg-rose-500/15 text-rose-700 dark:text-rose-300 border-rose-500/40'
                      : 'bg-sky-500/15 text-sky-700 dark:text-sky-200 border-sky-500/40'
                }`}
              >
                15M→5M→1M: {coupledMtf.alignmentState.replace(/_/g, ' ')}
              </span>
            )}
          </div>

          {!analysis ? (
            <div className="py-8 text-xs text-[#646D67] dark:text-[#8E9892]">
              Click &ldquo;Calculate Levels&rdquo; or load a sample dataset to inspect coupled 4H PO3 + 15M/5M/1M ICT 2022 gates, SD levels, and R:R targets.
            </div>
          ) : (
            <div className="space-y-4 text-xs">
              <div className="grid grid-cols-2 gap-2 font-mono">
                <div className="ac-surface-muted p-2.5 rounded-xl flex justify-between">
                  <span className="text-[#646D67] dark:text-[#8E9892]">1. Sweep / POI</span>
                  <span
                    className={
                      (coupledMtf?.ict2022Checklist.liquiditySweepOrPoiTap ?? analysis.ictStages.liquiditySweep)
                        ? 'text-[#2A8556] dark:text-[#5DBE8A]'
                        : 'text-[#646D67] dark:text-[#8E9892]'
                    }
                  >
                    {(coupledMtf?.ict2022Checklist.liquiditySweepOrPoiTap ?? analysis.ictStages.liquiditySweep)
                      ? 'CONFIRMED'
                      : 'PENDING'}
                  </span>
                </div>
                <div className="ac-surface-muted p-2.5 rounded-xl flex justify-between">
                  <span className="text-[#646D67] dark:text-[#8E9892]">2. Displacement</span>
                  <span
                    className={
                      (coupledMtf?.ict2022Checklist.displacementLeavingFvg ?? analysis.ictStages.displacement)
                        ? 'text-[#2A8556] dark:text-[#5DBE8A]'
                        : 'text-[#646D67] dark:text-[#8E9892]'
                    }
                  >
                    {(coupledMtf?.ict2022Checklist.displacementLeavingFvg ?? analysis.ictStages.displacement)
                      ? 'CONFIRMED'
                      : 'PENDING'}
                  </span>
                </div>
                <div className="ac-surface-muted p-2.5 rounded-xl flex justify-between">
                  <span className="text-[#646D67] dark:text-[#8E9892]">3. 1M MSS / CISD</span>
                  <span
                    className={
                      (coupledMtf ? coupledMtf.ict2022Checklist.oneMinMssAndBodyCisd : analysis.ictStages.mss)
                        ? 'text-[#2A8556] dark:text-[#5DBE8A]'
                        : 'text-amber-600 dark:text-amber-300'
                    }
                  >
                    {coupledMtf
                      ? coupledMtf.ict2022Checklist.oneMinMssAndBodyCisd
                        ? 'CONFIRMED'
                        : 'WAIT 1M'
                      : analysis.ictStages.mss
                        ? 'CONFIRMED'
                        : 'PENDING'}
                  </span>
                </div>
                <div className="ac-surface-muted p-2.5 rounded-xl flex justify-between">
                  <span className="text-[#646D67] dark:text-[#8E9892]">4. FVG / OTE</span>
                  <span
                    className={
                      (coupledMtf?.ict2022Checklist.retracementIntoFvgOrOte ?? analysis.ictStages.fvgOte)
                        ? 'text-[#2A8556] dark:text-[#5DBE8A]'
                        : 'text-[#646D67] dark:text-[#8E9892]'
                    }
                  >
                    {(coupledMtf?.ict2022Checklist.retracementIntoFvgOrOte ?? analysis.ictStages.fvgOte)
                      ? 'CONFIRMED'
                      : 'PENDING'}
                  </span>
                </div>
                {fourHourPo3?.ok && (
                  <>
                    <div className="ac-surface-muted p-2.5 rounded-xl flex justify-between">
                      <span className="text-[#646D67] dark:text-[#8E9892]">5. 4H PO3 Bias</span>
                      <span
                        className={
                          coupledMtf?.ict2022Checklist.fourHourPo3Aligned
                            ? 'text-[#2A8556] dark:text-[#5DBE8A]'
                            : 'text-amber-600 dark:text-amber-300'
                        }
                      >
                        {fourHourPo3.bias} ({fourHourPo3.activeCandleRole.split('_')[0]})
                      </span>
                    </div>
                    <div className="ac-surface-muted p-2.5 rounded-xl flex justify-between">
                      <span className="text-[#646D67] dark:text-[#8E9892]">6. 15M Range P/D</span>
                      <span className="text-teal-700 dark:text-cyan-300">
                        {coupledMtf?.tf15m.available
                          ? `${coupledMtf.tf15m.zone} (${coupledMtf.tf15m.positionInRangePct}%)`
                          : '—'}
                      </span>
                    </div>
                  </>
                )}
              </div>

              {(coupledMtf?.executionPlan || (analysis.executionPlan && analysis.dexterlabSd)) && (
                <table className="w-full font-mono tabular-nums text-xs">
                  <thead>
                    <tr className="text-[#646D67] dark:text-[#8E9892] border-b border-black/[0.08] dark:border-white/[0.08]">
                      <th className="py-1.5 text-left font-medium">Level</th>
                      <th className="py-1.5 text-right font-medium">Price</th>
                      <th className="py-1.5 text-right font-medium">Context / R:R</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-black/[0.06] dark:divide-white/[0.06]">
                    {(() => {
                      const cep = coupledMtf?.executionPlan;
                      const dep = analysis.executionPlan;
                      const dsd = coupledMtf?.dexterSd5m ?? analysis.dexterlabSd;
                      const entry = cep?.entry ?? dep?.entry ?? 0;
                      const sl = cep?.stopLoss ?? dep?.stopLoss ?? 0;
                      const tp1 = cep?.tp1Neg1_0Sd ?? dep?.tp1Neg1_0Sd ?? 0;
                      const tp1b = cep?.tp1bNeg1_5Sd ?? dsd?.sdNeg1_5 ?? tp1;
                      const tp2 = cep?.tp2Neg2_0Sd ?? dep?.tp2Neg2_0Sd ?? 0;
                      const tp2e = cep?.tp2ExtNeg2_5Sd ?? dep?.tp2ExtNeg2_5Sd ?? 0;
                      const tp3 = cep?.runnerNeg4_0Sd ?? dep?.runnerNeg4_0Sd ?? 0;
                      const rr1 = cep?.rrTp1 ?? dep?.rrTp1 ?? 0;
                      const rr2 = cep?.rrTp2 ?? dep?.rrTp2 ?? 0;
                      const rr3 = cep?.rrRunner ?? dep?.rrRunner ?? 0;
                      const srcTf = cep?.entrySourceTf ?? analysis.timeframe;
                      return (
                        <>
                          <tr>
                            <td className="py-1.5 text-[#353C38] dark:text-[#CBD3CE]">
                              Entry ({srcTf} FVG CE / OTE)
                            </td>
                            <td className="py-1.5 text-right text-teal-700 dark:text-cyan-300">{entry}</td>
                            <td className="py-1.5 text-right text-[#646D67] dark:text-[#8E9892]">
                              {dsd ? `OTE ${dsd.ote705}` : srcTf}
                            </td>
                          </tr>
                          <tr>
                            <td className="py-1.5 text-[#353C38] dark:text-[#CBD3CE]">Hard Stop Loss</td>
                            <td className="py-1.5 text-right text-rose-600 dark:text-rose-400">{sl}</td>
                            <td className="py-1.5 text-right text-[#646D67] dark:text-[#8E9892]">Invalidation</td>
                          </tr>
                          <tr>
                            <td className="py-1.5 text-[#353C38] dark:text-[#CBD3CE]">TP1 (-1.0 SD)</td>
                            <td className="py-1.5 text-right text-[#161B18] dark:text-[#E8ECE9]">{tp1}</td>
                            <td className="py-1.5 text-right text-[#2A8556] dark:text-emerald-400">{rr1}R</td>
                          </tr>
                          <tr>
                            <td className="py-1.5 text-[#353C38] dark:text-[#CBD3CE]">Silver Bullet (-1.5 SD)</td>
                            <td className="py-1.5 text-right text-teal-700 dark:text-cyan-300">{tp1b}</td>
                            <td className="py-1.5 text-right text-[#646D67] dark:text-[#8E9892]">Move SL → BE</td>
                          </tr>
                          <tr>
                            <td className="py-1.5 text-[#353C38] dark:text-[#CBD3CE]">TP2 (-2.0 SD)</td>
                            <td className="py-1.5 text-right text-[#161B18] dark:text-[#E8ECE9]">{tp2}</td>
                            <td className="py-1.5 text-right text-[#2A8556] dark:text-emerald-400">{rr2}R</td>
                          </tr>
                          <tr>
                            <td className="py-1.5 text-[#353C38] dark:text-[#CBD3CE]">Extended (-2.5 SD)</td>
                            <td className="py-1.5 text-right text-[#161B18] dark:text-[#E8ECE9]">{tp2e}</td>
                            <td className="py-1.5 text-right text-[#646D67] dark:text-[#8E9892]">Terminus</td>
                          </tr>
                          <tr>
                            <td className="py-1.5 text-[#353C38] dark:text-[#CBD3CE]">Runner (-4.0 SD)</td>
                            <td className="py-1.5 text-right text-[#161B18] dark:text-[#E8ECE9]">{tp3}</td>
                            <td className="py-1.5 text-right text-[#2A8556] dark:text-emerald-400">{rr3}R</td>
                          </tr>
                        </>
                      );
                    })()}
                  </tbody>
                </table>
              )}

              <div className="pt-2 border-t border-black/[0.08] dark:border-white/[0.08] text-[#353C38] dark:text-[#CBD3CE]">
                <span className="text-[#646D67] dark:text-[#8E9892]">Invalidation: </span>
                <span className="font-mono text-rose-600 dark:text-rose-300">
                  {coupledMtf?.invalidation ?? analysis.invalidation}
                </span>
              </div>

              <ReconciliationCard
                compact
                reconciliation={activeReconciliation}
                stagingGate={stagingGate}
              />
            </div>
          )}
        </section>
      </div>

      {/* Live Unified Final Synthesis Playbook (Always synced across Quant, IPDA, SMT, Macro & 10-Section) */}
      {(analysis || Object.keys(dossiersByTf).length > 0 || latestLiveSnap?.ipdaLookback) && !aiReport && (
        <FinalUnifiedReportCard
          report={liveUnifiedSynthesis}
          macroInBlackout={Boolean(activeWorkspace?.macroBlackoutPauseEnabled !== false && macroAssessment?.inBlackout)}
          macroReason={macroAssessment?.reason ?? null}
          staging={stagingPaper}
          stageFeedback={stageFeedback}
          onStageTrade={(rep, opts) => void handleStageUnifiedTrade(rep, opts)}
        />
      )}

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
