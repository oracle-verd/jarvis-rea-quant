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
import {
  evaluateAllWorkspacesPaperPositions,
  getActiveWorkspace,
  mergeEpochRuleWeightsIntoActiveWorkspace,
  openPaperPositionInWorkspace,
} from './autonomousWorkspaceStore.ts';
import { synthesizeAutonomousEpochWithGemini } from './geminiService.ts';
import { rememberMemoryFact } from './mark57Memory.ts';
import {
  fetchExtendedHistoricalCandles,
  scanMultiAssetWatchlist,
} from './marketDataService.ts';
import { appendCommand, getDataRoot } from './store.ts';
import { sendTelegramAlert } from './telegramNotifier.ts';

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
  const scan = await scanMultiAssetWatchlist(timeframeSlot, activeWs.ruleWeights);
  const hub = readAutonomousHubState();
  hub.lastScannerResult = scan;
  appendAutonomousLog(
    hub,
    'SCAN',
    scan.topSetup
      ? `Scanned 8 assets (${timeframeSlot}) -> Top setup: ${scan.topSetup.label} ${scan.topSetup.score}/10 (${scan.topSetup.bias})`
      : `Scanned 8 assets (${timeframeSlot}).`,
  );
  writeAutonomousHubState(hub);

  if (scan.topSetup && scan.topSetup.score >= 8 && scan.topSetup.sweepStatus !== 'NONE') {
    void sendTelegramAlert({
      category: 'killzoneSweeps',
      title: `Killzone Sweep: ${scan.topSetup.label}`,
      lines: [
        `Score: ${scan.topSetup.score}/10 | Bias: ${scan.topSetup.bias} | Sweep: ${scan.topSetup.sweepStatus} @ ${scan.topSetup.sweptLevel ?? 'n/a'}`,
        `POI: ${scan.topSetup.poiZone}`,
        `SMT: ${scan.topSetup.smtDetail}`,
      ],
    });
  }

  return scan;
}

export async function runHistoricalBacktestRequest(params: {
  symbol: string;
  timeframe: string;
  barsCount: number;
  minConfluence: number;
  moveSlToBeAtTp1: boolean;
  killzoneFilter: 'ALL' | 'KILLZONES_ONLY';
  sdTargetLevel: '-1.0' | '-2.0' | '-2.5';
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
  const targetSymbols =
    params?.symbols?.length
      ? params.symbols
      : [
          'CAPITALCOM:US100',
          'FX:EURUSD',
          'OANDA:XAUUSD',
          'BINANCE:BTCUSDT',
          'DERIV:VOLATILITY_75_INDEX',
        ];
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

  return report;
}

export async function runAutonomousCycleNow(): Promise<{
  hub: AutonomousHubState;
  autoOpenedSymbol: string | null;
  closedCount: number;
}> {
  const scan = await runLiveWatchlistScan('15M');
  const pricesBySymbol: Record<string, number> = {};
  for (const a of scan.assets) {
    if (a.lastPrice !== null) {
      pricesBySymbol[a.symbol] = a.lastPrice;
    }
  }

  const evalRes = evaluateAllWorkspacesPaperPositions(pricesBySymbol);
  const hub = readAutonomousHubState();
  hub.cycleCount += 1;
  hub.lastCycleUtc = new Date().toISOString();

  for (const be of evalRes.beEvents) {
    appendAutonomousLog(
      hub,
      'PAPER_OPEN',
      `[${be.workspaceName}] ${be.position.symbol} reached TP1 (-1.0 SD). Stop moved to Breakeven (${be.position.entryPrice}).`,
    );
  }
  for (const cl of evalRes.closedEvents) {
    appendAutonomousLog(
      hub,
      'PAPER_CLOSE',
      `[${cl.workspaceName}] Closed ${cl.position.symbol} (${cl.trade.rMultiple >= 0 ? '+' : ''}${cl.trade.rMultiple}R): ${cl.position.closeReason}`,
    );
    void sendTelegramAlert({
      category: 'tpSlHits',
      title: `Paper Trade Closed: ${cl.position.symbol} (${cl.trade.rMultiple >= 0 ? '+' : ''}${cl.trade.rMultiple}R)`,
      lines: [
        `Workspace: ${cl.workspaceName}`,
        `Reason: ${cl.position.closeReason}`,
        `Entry ${cl.position.entryPrice} -> Exit ${cl.trade.actualExit}`,
      ],
    });
  }
  for (const cd of evalRes.cooldownEvents) {
    appendAutonomousLog(hub, 'COOLDOWN', `[${cd.workspaceName}] COOLDOWN ENGAGED: ${cd.reason}`);
    void sendTelegramAlert({
      category: 'tpSlHits',
      title: `Cooldown Lockout: ${cd.workspaceName}`,
      lines: [cd.reason, 'Autonomous order routing paused until operator unlocks cooldown.'],
    });
  }

  // Autonomous paper position staging when agent is armed & setup is elite
  let autoOpenedSymbol: string | null = null;
  const activeWs = getActiveWorkspace();
  const openCount = activeWs.paperPositions.filter((p) => p.status === 'OPEN').length;
  const top = scan.topSetup;

  if (
    activeWs.agentArmed &&
    !activeWs.cooldownLocked &&
    openCount < 3 &&
    top &&
    top.setupReady &&
    top.score >= 7.5 &&
    top.entry !== null &&
    top.stopLoss !== null &&
    top.tp1 !== null &&
    top.tp2 !== null &&
    !activeWs.paperPositions.some((p) => p.status === 'OPEN' && p.symbol === top.symbol)
  ) {
    const side = top.bias === 'BULLISH' ? 'LONG' : 'SHORT';
    const { position } = openPaperPositionInWorkspace({
      symbol: top.symbol,
      side,
      entryPrice: top.entry,
      stopLoss: top.stopLoss,
      tp1: top.tp1,
      tp2: top.tp2,
      riskPct: activeWs.maxRiskPct,
      confluenceScore: top.score,
      source: 'AUTONOMOUS_BOSS',
      killzone: top.killzone,
      rationale: `Autonomous Boss detected ${top.score}/10 ${side} setup (${top.poiZone}; ${top.smtDetail})`,
    });
    autoOpenedSymbol = position.symbol;
    appendAutonomousLog(
      hub,
      'PAPER_OPEN',
      `[${activeWs.name}] Autonomous Boss opened ${side} ${position.symbol} @ ${position.entryPrice} (SL ${position.stopLoss} | TP2 ${position.tp2})`,
    );
    void sendTelegramAlert({
      category: 'entryTriggers',
      title: `Autonomous Paper Entry: ${side} ${position.symbol}`,
      lines: [
        `Score: ${position.confluenceScore}/10 | Risk: ${position.riskPct.toFixed(2)}% ($${position.riskUsd})`,
        `Entry: ${position.entryPrice} | SL: ${position.stopLoss} | TP1: ${position.tp1} | TP2: ${position.tp2}`,
      ],
    });
  }

  writeAutonomousHubState(hub);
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
let cycleCounter = 0;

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
