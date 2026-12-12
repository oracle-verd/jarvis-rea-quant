import fs from 'node:fs';
import path from 'node:path';
import {
  type BacktestConfig,
  type BacktestResult,
  runSelfTrainingEpoch,
  runWalkForwardBacktest,
  type ScannerAssetSnapshot,
  type SelfTrainingEpochReport,
} from '../src/lib/backtestEngine.ts';
import { analyzeIct2022Setup, normalizeTradingViewSymbol } from '../src/lib/ictDexter.ts';
import {
  evaluateMacroBlackout,
  type MacroBlackoutAssessment,
  type MacroCalendarEvent,
} from '../src/lib/macroCalendar.ts';
import { reconcileSection10AndDexterLab } from '../src/lib/modelReconciler.ts';
import { evaluateAutonomousCandidateGate } from '../src/lib/quantGuards.ts';
import { getAllTrackedWatchlistSpecs, getAssetDossier } from './assetLedger.ts';
import {
  computeWorkspaceCapitalMetrics,
  evaluateAllWorkspacesPaperPositions,
  evaluateWorkspacePropEntryGate,
  getActiveWorkspace,
  type LiveSymbolEvaluationInput,
  mergeEpochRuleWeightsIntoActiveWorkspace,
  openPaperPositionInWorkspace,
  readWorkspacesRoot,
} from './autonomousWorkspaceStore.ts';
import { synthesizeAutonomousEpochWithGemini } from './geminiService.ts';
import {
  broadcastHudEvent,
  getLiveStreamClientCount,
  type HudPriceTickItem,
} from './liveStreamBus.ts';
import { fetchMacroCalendarSnapshot } from './macroCalendarService.ts';
import { rememberMemoryFact } from './mark57Memory.ts';
import {
  fetchExtendedHistoricalCandles,
  fetchLiveOhlcvCandles,
  scanMultiAssetWatchlist,
} from './marketDataService.ts';
import { appendCommand, getDataRoot } from './store.ts';
import { sendTelegramAlert } from './telegramNotifier.ts';
import { sendWebPushAlert } from './webPushNotifier.ts';

export interface ScannerMacroCalendarSummary {
  ok: boolean;
  source: 'forexfactory_live' | 'unavailable';
  fetchedAtUtc: string;
  upcomingHighImpact: MacroCalendarEvent[];
  assessmentsBySymbol: Record<string, MacroBlackoutAssessment>;
  error?: string;
}

export interface AutonomousHubState {
  continuousLoopEnabled: boolean;
  cycleCount: number;
  lastCycleUtc: string | null;
  lastScannerResult: {
    scannedAtUtc: string;
    nyTime: string;
    killzone: string;
    timeframe: string;
    topSetup: ScannerAssetSnapshot | null;
    assets: ScannerAssetSnapshot[];
    macroCalendar?: ScannerMacroCalendarSummary;
  } | null;
  latestBacktest: BacktestResult | null;
  epochHistory: SelfTrainingEpochReport[];
  autonomousFeedLog: Array<{
    id: string;
    timestampUtc: string;
    kind: 'SCAN' | 'PAPER_OPEN' | 'PAPER_CLOSE' | 'COOLDOWN' | 'EPOCH';
    summary: string;
  }>;
}

function getAutonomousHubPath(): string {
  return path.resolve(getDataRoot(), 'autonomous-hub.json');
}

function defaultAutonomousHubState(): AutonomousHubState {
  return {
    continuousLoopEnabled: true,
    cycleCount: 0,
    lastCycleUtc: null,
    lastScannerResult: null,
    latestBacktest: null,
    epochHistory: [],
    autonomousFeedLog: [],
  };
}

export function readAutonomousHubState(): AutonomousHubState {
  const filePath = getAutonomousHubPath();
  if (!fs.existsSync(filePath)) {
    const initial = defaultAutonomousHubState();
    fs.writeFileSync(filePath, JSON.stringify(initial, null, 2), 'utf8');
    return initial;
  }
  try {
    const parsed = JSON.parse(fs.readFileSync(filePath, 'utf8')) as Partial<AutonomousHubState>;
    return {
      continuousLoopEnabled: parsed.continuousLoopEnabled !== false,
      cycleCount: Number(parsed.cycleCount ?? 0),
      lastCycleUtc: parsed.lastCycleUtc ?? null,
      lastScannerResult: parsed.lastScannerResult ?? null,
      latestBacktest: parsed.latestBacktest ?? null,
      epochHistory: Array.isArray(parsed.epochHistory) ? parsed.epochHistory.slice(0, 15) : [],
      autonomousFeedLog: Array.isArray(parsed.autonomousFeedLog) ? parsed.autonomousFeedLog.slice(0, 40) : [],
    };
  } catch {
    return defaultAutonomousHubState();
  }
}

export function writeAutonomousHubState(state: AutonomousHubState): AutonomousHubState {
  fs.writeFileSync(getAutonomousHubPath(), JSON.stringify(state, null, 2), 'utf8');
  return state;
}

function appendAutonomousLog(
  state: AutonomousHubState,
  kind: AutonomousHubState['autonomousFeedLog'][number]['kind'],
  summary: string,
): void {
  state.autonomousFeedLog.unshift({
    id: `aut-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 5)}`,
    timestampUtc: new Date().toISOString(),
    kind,
    summary,
  });
  state.autonomousFeedLog = state.autonomousFeedLog.slice(0, 40);
}

export async function runLiveWatchlistScan(timeframeSlot = '15M') {
  const activeWs = getActiveWorkspace();
  const extraSpecs = getAllTrackedWatchlistSpecs().filter((s) => s.isCustomTracked);
  const [scan, macroFeed] = await Promise.all([
    scanMultiAssetWatchlist(timeframeSlot, activeWs.ruleWeights, extraSpecs, activeWs.trades),
    fetchMacroCalendarSnapshot(),
  ]);

  const assessmentsBySymbol: Record<string, MacroBlackoutAssessment> = {};
  for (const asset of scan.assets) {
    assessmentsBySymbol[asset.symbol] = evaluateMacroBlackout({
      events: macroFeed.events,
      symbol: asset.symbol,
    });
  }

  const macroCalendar: ScannerMacroCalendarSummary = {
    ok: macroFeed.ok,
    source: macroFeed.source,
    fetchedAtUtc: macroFeed.fetchedAtUtc,
    upcomingHighImpact: macroFeed.upcomingHighImpact,
    assessmentsBySymbol,
    error: macroFeed.error,
  };

  const enrichedScan = {
    ...scan,
    macroCalendar,
  };

  const hub = readAutonomousHubState();
  hub.lastScannerResult = enrichedScan;
  appendAutonomousLog(
    hub,
    'SCAN',
    enrichedScan.topSetup
      ? `Scanned ${enrichedScan.assets.length} assets (${timeframeSlot}) -> Top setup: ${enrichedScan.topSetup.label} ${enrichedScan.topSetup.score}/10 (${enrichedScan.topSetup.bias})`
      : `Scanned ${enrichedScan.assets.length} assets (${timeframeSlot}).`,
  );
  writeAutonomousHubState(hub);

  if (
    enrichedScan.topSetup &&
    enrichedScan.topSetup.score >= 8 &&
    enrichedScan.topSetup.sweepStatus !== 'NONE'
  ) {
    broadcastHudEvent('radar:sweep', {
      symbol: enrichedScan.topSetup.symbol,
      label: enrichedScan.topSetup.label,
      score: enrichedScan.topSetup.score,
      bias: enrichedScan.topSetup.bias,
      sweepStatus: enrichedScan.topSetup.sweepStatus,
      sweptLevel: enrichedScan.topSetup.sweptLevel,
      poiZone: enrichedScan.topSetup.poiZone,
      timestampUtc: enrichedScan.scannedAtUtc,
    });
    void sendTelegramAlert({
      category: 'killzoneSweeps',
      title: `Killzone Sweep: ${enrichedScan.topSetup.label}`,
      lines: [
        `Score: ${enrichedScan.topSetup.score}/10 | Bias: ${enrichedScan.topSetup.bias} | Sweep: ${enrichedScan.topSetup.sweepStatus} @ ${enrichedScan.topSetup.sweptLevel ?? 'n/a'}`,
        `POI: ${enrichedScan.topSetup.poiZone}`,
        `SMT: ${enrichedScan.topSetup.smtDetail}`,
      ],
    });
    void sendWebPushAlert({
      category: 'killzoneSweeps',
      title: `Killzone Sweep: ${enrichedScan.topSetup.label} (${enrichedScan.topSetup.score}/10)`,
      body: `${enrichedScan.topSetup.bias} ${enrichedScan.topSetup.sweepStatus} @ ${enrichedScan.topSetup.sweptLevel ?? 'POI'} · ${enrichedScan.topSetup.poiZone}`,
      tag: `sweep-${enrichedScan.topSetup.symbol}`,
      url: '/',
    });
  }

  return enrichedScan;
}

export async function runHistoricalBacktestRequest(params: {
  symbol: string;
  timeframe: string;
  barsCount: number;
  minConfluence: number;
  moveSlToBeAtTp1: boolean;
  killzoneFilter: 'ALL' | 'KILLZONES_ONLY';
  sdTargetLevel: '-1.0' | '-2.0' | '-2.5';
  spreadBps?: number;
  slippageBps?: number;
  partialExitAtTp1Pct?: number;
}) {
  const activeWs = getActiveWorkspace();
  const history = await fetchExtendedHistoricalCandles(
    params.symbol,
    params.timeframe,
    params.barsCount,
  );
  if (!history.ok || history.candles.length < 30) {
    throw new Error(`Real historical OHLCV feed unavailable for ${params.symbol} (${params.timeframe}).`);
  }

  const config: BacktestConfig = {
    symbol: history.symbol,
    timeframe: params.timeframe,
    accountCapital: activeWs.startingCapitalUsd,
    riskPct: activeWs.maxRiskPct,
    minConfluence: Math.max(5, Math.min(9, params.minConfluence)),
    moveSlToBeAtTp1: params.moveSlToBeAtTp1,
    killzoneFilter: params.killzoneFilter,
    sdTargetLevel: params.sdTargetLevel,
    spreadBps: params.spreadBps,
    slippageBps: params.slippageBps,
    partialExitAtTp1Pct: params.partialExitAtTp1Pct,
    ruleWeights: activeWs.ruleWeights,
  };

  const result = runWalkForwardBacktest(config, history.candles);
  const hub = readAutonomousHubState();
  hub.latestBacktest = result;
  writeAutonomousHubState(hub);

  appendCommand(
    'JARVIS',
    `Backtest ${history.symbol} (${params.timeframe}, ${history.candles.length} real bars from ${history.source}): ${result.metrics.totalTrades} trades, ${result.metrics.winRatePct}% WR, ${result.metrics.expectancyR}R exp, ${result.metrics.netReturnPct}% net.`,
  );

  return {
    ...result,
    dataSource: history.source,
    cached: history.cached,
  };
}

export async function runAutonomousTrainingEpochNow(params?: {
  symbols?: string[];
  timeframe?: string;
  barsPerAsset?: number;
}): Promise<SelfTrainingEpochReport> {
  const activeWs = getActiveWorkspace();
  const trackedSymbols = getAllTrackedWatchlistSpecs().map((s) => s.symbol);
  const defaultTargets = Array.from(
    new Set([
      'CAPITALCOM:US100',
      'FX:EURUSD',
      'OANDA:XAUUSD',
      'BINANCE:BTCUSDT',
      'DERIV:VOLATILITY_75_INDEX',
      ...trackedSymbols,
    ]),
  ).slice(0, 12);

  const targetSymbols = params?.symbols?.length ? params.symbols : defaultTargets;
  const timeframe = params?.timeframe ?? '15M';
  const barsPerAsset = Math.max(120, Math.min(1200, params?.barsPerAsset ?? 500));

  const fetchedAll = await Promise.all(
    targetSymbols.map((sym) =>
      fetchExtendedHistoricalCandles(sym, timeframe, barsPerAsset).catch(() => null),
    ),
  );

  const validDatasets = fetchedAll
    .filter((f): f is NonNullable<typeof f> => Boolean(f && f.ok && f.candles.length >= 60))
    .map((f) => ({
      symbol: f.symbol,
      timeframe: f.timeframe,
      candles: f.candles,
    }));

  if (validDatasets.length === 0) {
    throw new Error('No historical market feeds returned sufficient bars for training epoch.');
  }

  const report = runSelfTrainingEpoch({
    datasets: validDatasets,
    currentWeights: activeWs.ruleWeights,
    accountCapital: activeWs.startingCapitalUsd,
    riskPct: activeWs.maxRiskPct,
  });

  report.bossSummary = await synthesizeAutonomousEpochWithGemini({
    epochSummary: report.bossSummary,
    failureInsights: report.failureInsights,
    assetsEvaluated: report.assetsEvaluated,
  });

  mergeEpochRuleWeightsIntoActiveWorkspace(report.proposedRuleUpdates);

  rememberMemoryFact({
    category: 'notes',
    key: 'latest_training_epoch',
    value: report.bossSummary,
    source: 'autonomous_training',
  });

  const hub = readAutonomousHubState();
  hub.epochHistory.unshift(report);
  hub.epochHistory = hub.epochHistory.slice(0, 15);
  appendAutonomousLog(
    hub,
    'EPOCH',
    `Training Epoch ${report.epochId}: ${report.totalBarsProcessed} real bars | OOS ${report.bestPolicy.oosWinRatePct}% WR / ${report.bestPolicy.oosExpectancyR}R exp`,
  );
  writeAutonomousHubState(hub);

  appendCommand('JARVIS', `Self-Training Epoch completed: ${report.bossSummary}`);
  void sendTelegramAlert({
    category: 'trainingEpochs',
    title: `AI Self-Training Epoch (${report.epochId})`,
    lines: [
      report.bossSummary,
      `Best Policy: Confluence >= ${report.bestPolicy.minConfluence}/10 | Target ${report.bestPolicy.sdTargetLevel} SD | BE@TP1=${report.bestPolicy.moveSlToBeAtTp1}`,
    ],
  });
  void sendWebPushAlert({
    category: 'trainingEpochs',
    title: `AI Self-Training Epoch (${report.epochId})`,
    body: report.bossSummary,
    tag: `epoch-${report.epochId}`,
    url: '/',
  });

  return report;
}

export async function runAutonomousCycleNow(): Promise<{
  hub: AutonomousHubState;
  autoOpenedSymbol: string | null;
  closedCount: number;
}> {
  const scan = await runLiveWatchlistScan('15M');
  const feedBySymbol: Record<string, LiveSymbolEvaluationInput> = {};
  for (const a of scan.assets) {
    if (a.lastPrice !== null) {
      feedBySymbol[a.symbol] = { markPrice: a.lastPrice };
    }
  }

  // Fetch recent 1M (or 5M) OHLCV candles for every OPEN paper position across workspaces for intrabar wick detection
  const wsRoot = readWorkspacesRoot();
  const openSymbols = Array.from(
    new Set(
      wsRoot.workspaces.flatMap((w) =>
        w.paperPositions.filter((p) => p.status === 'OPEN').map((p) => p.symbol),
      ),
    ),
  );

  if (openSymbols.length > 0) {
    await Promise.all(
      openSymbols.map(async (sym) => {
        const feed1m = await fetchLiveOhlcvCandles(sym, '1M').catch(() => null);
        const usable =
          feed1m && feed1m.ok && feed1m.candles.length > 0
            ? feed1m
            : await fetchLiveOhlcvCandles(sym, '5M').catch(() => null);
        if (usable && usable.ok && usable.metrics) {
          feedBySymbol[sym] = {
            markPrice: usable.metrics.lastClose,
            recentCandles: usable.candles.slice(-24),
          };
        }
      }),
    );
  }

  const evalRes = evaluateAllWorkspacesPaperPositions(feedBySymbol);
  const hub = readAutonomousHubState();
  hub.cycleCount += 1;
  hub.lastCycleUtc = new Date().toISOString();

  const latestWs = getActiveWorkspace();
  const latestMetrics = computeWorkspaceCapitalMetrics(latestWs);

  for (const be of evalRes.beEvents) {
    const msg = `[${be.workspaceName}] ${be.position.symbol} reached TP1 (-1.0 SD). Stop moved to Breakeven (${be.position.entryPrice}).`;
    appendAutonomousLog(hub, 'PAPER_OPEN', msg);
    broadcastHudEvent('paper:event', {
      eventType: 'BE',
      workspaceId: latestWs.id,
      workspaceName: be.workspaceName,
      position: be.position,
      summary: msg,
      activeWorkspace: latestWs,
      capitalMetrics: latestMetrics,
      timestampUtc: new Date().toISOString(),
    });
  }
  for (const cl of evalRes.closedEvents) {
    const msg = `[${cl.workspaceName}] Closed ${cl.position.symbol} (${cl.trade.rMultiple >= 0 ? '+' : ''}${cl.trade.rMultiple}R): ${cl.position.closeReason}`;
    appendAutonomousLog(hub, 'PAPER_CLOSE', msg);
    broadcastHudEvent('paper:event', {
      eventType: 'CLOSE',
      workspaceId: latestWs.id,
      workspaceName: cl.workspaceName,
      position: cl.position,
      trade: cl.trade,
      reason: cl.position.closeReason ?? undefined,
      summary: msg,
      activeWorkspace: latestWs,
      capitalMetrics: latestMetrics,
      timestampUtc: new Date().toISOString(),
    });
    void sendTelegramAlert({
      category: 'tpSlHits',
      title: `Paper Trade Closed: ${cl.position.symbol} (${cl.trade.rMultiple >= 0 ? '+' : ''}${cl.trade.rMultiple}R)`,
      lines: [
        `Workspace: ${cl.workspaceName}`,
        `Reason: ${cl.position.closeReason}`,
        `Entry ${cl.position.entryPrice} -> Exit ${cl.trade.actualExit}`,
      ],
    });
    void sendWebPushAlert({
      category: 'tpSlHits',
      title: `Trade Closed: ${cl.position.symbol} (${cl.trade.rMultiple >= 0 ? '+' : ''}${cl.trade.rMultiple}R)`,
      body: `${cl.position.closeReason ?? 'Closed'} · Entry ${cl.position.entryPrice} -> ${cl.trade.actualExit}`,
      tag: `close-${cl.position.id}`,
      url: '/',
    });
  }
  for (const cd of evalRes.cooldownEvents) {
    appendAutonomousLog(hub, 'COOLDOWN', `[${cd.workspaceName}] COOLDOWN ENGAGED: ${cd.reason}`);
    broadcastHudEvent('paper:event', {
      eventType: 'COOLDOWN',
      workspaceId: latestWs.id,
      workspaceName: cd.workspaceName,
      reason: cd.reason,
      summary: `[${cd.workspaceName}] COOLDOWN ENGAGED: ${cd.reason}`,
      activeWorkspace: latestWs,
      capitalMetrics: latestMetrics,
      timestampUtc: new Date().toISOString(),
    });
    void sendTelegramAlert({
      category: 'tpSlHits',
      title: `Cooldown Lockout: ${cd.workspaceName}`,
      lines: [cd.reason, 'Autonomous order routing paused until operator unlocks cooldown.'],
    });
    void sendWebPushAlert({
      category: 'cooldownLocks',
      title: `Cooldown Lock Engaged: ${cd.workspaceName}`,
      body: cd.reason,
      tag: `cooldown-${latestWs.id}`,
      url: '/',
    });
  }

  // Autonomous paper position staging gated by Correlation Cluster Guard, Macro Blackout Feed & Model Reconciler
  let autoOpenedSymbol: string | null = null;
  const activeWs = getActiveWorkspace();
  const openPositions = activeWs.paperPositions.filter((p) => p.status === 'OPEN');

  if (activeWs.agentArmed && !activeWs.cooldownLocked && openPositions.length < 3) {
    const candidates = scan.assets
      .filter(
        (a) =>
          a.setupReady &&
          a.score >= 7.5 &&
          (a.bias === 'BULLISH' || a.bias === 'BEARISH') &&
          a.entry !== null &&
          a.stopLoss !== null &&
          a.tp1 !== null &&
          a.tp2 !== null,
      )
      .sort((a, b) => b.score - a.score);

    for (const cand of candidates) {
      const side = cand.bias === 'BULLISH' ? 'LONG' : 'SHORT';

      // Verify 5M DexterLab + latest asset dossier alignment before staging
      const feed5m = await fetchLiveOhlcvCandles(cand.symbol, '5M').catch(() => null);
      const dexterAnalysis =
        feed5m && feed5m.ok && feed5m.candles.length >= 12
          ? analyzeIct2022Setup({
              symbol: cand.symbol,
              timeframe: '5M',
              candles: feed5m.candles,
              sessionKillzone: cand.killzone,
              htfBias: cand.bias,
            })
          : null;

      // Also check if 5M DexterLab directly opposes the 15M Scanner direction
      if (
        dexterAnalysis &&
        dexterAnalysis.ok &&
        dexterAnalysis.verdict !== 'NO_TRADE_WAIT' &&
        dexterAnalysis.verdict !== cand.bias
      ) {
        appendAutonomousLog(
          hub,
          'SCAN',
          `[SKIP ${cand.symbol}] 15M Scanner (${cand.bias}) opposes 5M DexterLab (${dexterAnalysis.verdict}) -> TIMEFRAME_CONFLICT_STANDBY.`,
        );
        continue;
      }

      const dossier = getAssetDossier(cand.symbol);
      const latestRecord = dossier?.analyses[0] ?? null;
      const reconciliation = latestRecord
        ? reconcileSection10AndDexterLab({
            symbol: normalizeTradingViewSymbol(cand.symbol),
            section10: {
              operationalStatus: latestRecord.scenario,
              parsedLevels: {
                scenario: latestRecord.scenario,
                bias: latestRecord.bias,
                ipdaPhase: latestRecord.ipdaPhase,
                poiZone: latestRecord.poiZone,
                entryPrice: latestRecord.entryPrice,
                stopLoss: latestRecord.stopLoss,
                tp1: latestRecord.tp1,
                tp2: latestRecord.tp2,
                tp3: latestRecord.tp3,
                confluenceScore: latestRecord.confluenceScore,
                invalidationRule: latestRecord.invalidationRule,
                narrativeSummary: latestRecord.narrativeSummary,
              },
            },
            dexterAnalysis,
          })
        : null;

      const macroBlackout = scan.macroCalendar?.assessmentsBySymbol?.[cand.symbol] ?? null;
      const gate = evaluateAutonomousCandidateGate({
        candidateSymbol: cand.symbol,
        candidateSide: side,
        openPositions: openPositions.map((p) => ({
          id: p.id,
          symbol: p.symbol,
          side: p.side,
          riskPct: p.riskPct,
          beMoved: p.beMoved,
        })),
        maxRiskPct: activeWs.maxRiskPct,
        correlationMode: activeWs.correlationGuardMode ?? 'SINGLE_PER_CLUSTER',
        macroBlackout,
        macroPauseEnabled: activeWs.macroBlackoutPauseEnabled !== false,
        reconciliation,
      });

      if (!gate.allowed) {
        if (!gate.blockedBy.includes('DUPLICATE_SYMBOL')) {
          appendAutonomousLog(hub, 'SCAN', `[GUARD ${cand.symbol}] ${gate.summary}`);
        }
        continue;
      }

      const propGate = evaluateWorkspacePropEntryGate({
        ws: activeWs,
        symbol: cand.symbol,
        inNewsBlackout: macroBlackout?.inBlackout,
        newsReason: macroBlackout?.reason,
      });
      if (!propGate.allowed) {
        appendAutonomousLog(
          hub,
          'SCAN',
          `[PROP GUARD ${cand.symbol}] ${propGate.reasons.join(' | ')}`,
        );
        continue;
      }

      const { position } = openPaperPositionInWorkspace({
        symbol: cand.symbol,
        side,
        entryPrice: cand.entry!,
        stopLoss: cand.stopLoss!,
        tp1: cand.tp1!,
        tp2: cand.tp2!,
        riskPct: gate.adjustedRiskPct,
        partialTp1Pct: 50,
        confluenceScore: cand.score,
        source: 'AUTONOMOUS_BOSS',
        killzone: cand.killzone,
        rationale: `Autonomous Boss detected ${cand.score}/10 ${side} setup (${cand.poiZone}; ${cand.smtDetail}; ${gate.summary})`,
      });
      autoOpenedSymbol = position.symbol;
      const openSummary = `[${activeWs.name}] Autonomous Boss opened ${side} ${position.symbol} @ ${position.entryPrice} (SL ${position.stopLoss} | TP2 ${position.tp2} | ${gate.clusterCheck.cluster} @ ${position.riskPct.toFixed(2)}%)`;
      appendAutonomousLog(hub, 'PAPER_OPEN', openSummary);
      const afterOpenWs = getActiveWorkspace();
      broadcastHudEvent('paper:event', {
        eventType: 'OPEN',
        workspaceId: afterOpenWs.id,
        workspaceName: afterOpenWs.name,
        position,
        summary: openSummary,
        activeWorkspace: afterOpenWs,
        capitalMetrics: computeWorkspaceCapitalMetrics(afterOpenWs),
        timestampUtc: new Date().toISOString(),
      });
      void sendTelegramAlert({
        category: 'entryTriggers',
        title: `Autonomous Paper Entry: ${side} ${position.symbol}`,
        lines: [
          `Score: ${position.confluenceScore}/10 | Risk: ${position.riskPct.toFixed(2)}% ($${position.riskUsd})`,
          `Entry: ${position.entryPrice} | SL: ${position.stopLoss} | TP1: ${position.tp1} | TP2: ${position.tp2}`,
        ],
      });
      void sendWebPushAlert({
        category: 'entryTriggers',
        title: `Entry Trigger: ${side} ${position.symbol}`,
        body: `Entry ${position.entryPrice} | SL ${position.stopLoss} | TP2 ${position.tp2} (${position.riskPct.toFixed(2)}% risk)`,
        tag: `open-${position.id}`,
        url: '/',
      });
      break;
    }
  }

  writeAutonomousHubState(hub);
  const refreshedWs = getActiveWorkspace();
  broadcastHudEvent('price:tick', {
    ticks: scan.assets
      .filter((a) => a.lastPrice !== null)
      .map((a) => ({
        symbol: a.symbol,
        price: a.lastPrice!,
        changePct: a.changePct,
        source: 'scanner',
        timestampUtc: scan.scannedAtUtc,
      })),
    workspaceId: refreshedWs.id,
    openPositions: refreshedWs.paperPositions.filter((p) => p.status === 'OPEN'),
    capitalMetrics: computeWorkspaceCapitalMetrics(refreshedWs),
    cycleCount: hub.cycleCount,
    timestampUtc: new Date().toISOString(),
  });

  return {
    hub,
    autoOpenedSymbol,
    closedCount: evalRes.closedEvents.length,
  };
}

export function setContinuousLoopEnabled(enabled: boolean): AutonomousHubState {
  const hub = readAutonomousHubState();
  hub.continuousLoopEnabled = enabled;
  writeAutonomousHubState(hub);
  return hub;
}

let autonomousTimer: NodeJS.Timeout | null = null;
let liveTickTimer: NodeJS.Timeout | null = null;
let liveTickBusy = false;
let cycleCounter = 0;

export function startLiveTickStreamLoop(): void {
  if (liveTickTimer) return;

  const runLiveTick = async () => {
    if (liveTickBusy) return;
    const sseClients = getLiveStreamClientCount();
    const wsRoot = readWorkspacesRoot();
    const openSymbols = Array.from(
      new Set(
        wsRoot.workspaces.flatMap((w) =>
          w.paperPositions.filter((p) => p.status === 'OPEN').map((p) => p.symbol),
        ),
      ),
    );
    if (sseClients === 0 && openSymbols.length === 0) return;

    liveTickBusy = true;
    try {
      const activeWs = getActiveWorkspace();
      const targetSymbols = Array.from(new Set([...openSymbols, activeWs.focusAsset])).slice(0, 6);
      const feedBySymbol: Record<string, LiveSymbolEvaluationInput> = {};
      const ticks: HudPriceTickItem[] = [];
      const nowUtc = new Date().toISOString();

      await Promise.all(
        targetSymbols.map(async (sym) => {
          const feed1m = await fetchLiveOhlcvCandles(sym, '1M').catch(() => null);
          const feed =
            feed1m && feed1m.ok && feed1m.candles.length > 0
              ? feed1m
              : await fetchLiveOhlcvCandles(sym, '5M').catch(() => null);
          if (feed?.ok && feed.metrics) {
            feedBySymbol[sym] = {
              markPrice: feed.metrics.lastClose,
              recentCandles: feed.candles.slice(-16),
            };
            ticks.push({
              symbol: feed.tvSymbol,
              price: feed.metrics.lastClose,
              changePct: feed.metrics.changePct,
              source: feed.source,
              timestampUtc: nowUtc,
            });
          }
        }),
      );

      if (openSymbols.length > 0 && Object.keys(feedBySymbol).length > 0) {
        const evalRes = evaluateAllWorkspacesPaperPositions(feedBySymbol);
        const refreshed = getActiveWorkspace();
        const metrics = computeWorkspaceCapitalMetrics(refreshed);
        for (const be of evalRes.beEvents) {
          broadcastHudEvent('paper:event', {
            eventType: 'BE',
            workspaceId: refreshed.id,
            workspaceName: be.workspaceName,
            position: be.position,
            summary: `[${be.workspaceName}] ${be.position.symbol} BE Shield moved to ${be.position.entryPrice}.`,
            activeWorkspace: refreshed,
            capitalMetrics: metrics,
            timestampUtc: nowUtc,
          });
        }
        for (const cl of evalRes.closedEvents) {
          broadcastHudEvent('paper:event', {
            eventType: 'CLOSE',
            workspaceId: refreshed.id,
            workspaceName: cl.workspaceName,
            position: cl.position,
            trade: cl.trade,
            reason: cl.position.closeReason ?? undefined,
            summary: `[${cl.workspaceName}] Closed ${cl.position.symbol} (${cl.trade.rMultiple}R): ${cl.position.closeReason}`,
            activeWorkspace: refreshed,
            capitalMetrics: metrics,
            timestampUtc: nowUtc,
          });
          void sendWebPushAlert({
            category: 'tpSlHits',
            title: `Trade Closed: ${cl.position.symbol} (${cl.trade.rMultiple}R)`,
            body: `${cl.position.closeReason ?? 'Closed'} · Exit ${cl.trade.actualExit}`,
            tag: `close-${cl.position.id}`,
            url: '/',
          });
        }
      }

      const finalWs = getActiveWorkspace();
      broadcastHudEvent('price:tick', {
        ticks,
        workspaceId: finalWs.id,
        openPositions: finalWs.paperPositions.filter((p) => p.status === 'OPEN'),
        capitalMetrics: computeWorkspaceCapitalMetrics(finalWs),
        timestampUtc: nowUtc,
      });
    } catch {
      // Keep live tick loop resilient
    } finally {
      liveTickBusy = false;
    }
  };

  liveTickTimer = setInterval(() => {
    void runLiveTick();
  }, 12_000);
  if (typeof liveTickTimer.unref === 'function') {
    liveTickTimer.unref();
  }
}

export function startAutonomousBrainLoop(): void {
  if (autonomousTimer) return;
  const runTick = () => {
    const hub = readAutonomousHubState();
    if (!hub.continuousLoopEnabled) return;
    cycleCounter += 1;
    void runAutonomousCycleNow()
      .then(async () => {
        // Run periodic OOS training epoch every 15 cycles (~30 min) or on first startup if never trained
        const latestHub = readAutonomousHubState();
        if (latestHub.epochHistory.length === 0 || cycleCounter % 15 === 0) {
          await runAutonomousTrainingEpochNow().catch(() => null);
        }
      })
      .catch(() => {
        // Keep background loop resilient
      });
  };

  // Warm initial autonomous scan shortly after server start (45s) without blocking startup
  const warmup = setTimeout(runTick, 45_000);
  warmup.unref();

  autonomousTimer = setInterval(runTick, 120_000);
  autonomousTimer.unref();
}
