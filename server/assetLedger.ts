import fs from 'node:fs';
import path from 'node:path';
import {
  analyzeIct2022Setup,
  getCorrelatedSmtSymbol,
  getNyKillzoneStatus,
  isDerivSyntheticSymbol,
  isWeltradeSymbol,
  normalizeTradingViewSymbol,
  type Candle,
} from '../src/lib/ictDexter.ts';
import {
  SCANNER_WATCHLIST,
  type ScannerAssetSnapshot,
  type WatchlistAssetSpec,
} from '../src/lib/backtestEngine.ts';
import {
  type AssetAnalysisRecord,
  type AssetDossier,
  type AssetDossierSummary,
  type AssetTimelineEvent,
  evaluateSetupAgainstMarket,
  type IpdaLookbackMatrix,
  type IpdaTimeEngineState,
  parseMasterAnalysisLevels,
} from '../src/lib/ipdaEngine.ts';
import { type FailureTag, computeJournalStats } from '../src/lib/learningJournal.ts';
import { buildSmartMoneyRadarAsset, type SmartMoneyRadarAsset } from '../src/lib/smartMoneyRadar.ts';
import { runIpdaOutcomeAuditWithGemini } from './geminiService.ts';
import { fetchLiveMtfPairSnapshot, fetchLiveOhlcvCandles } from './marketDataService.ts';
import { addTradeRecord, appendCommand, getDataRoot, readJournal, type JournalStore } from './store.ts';

interface AssetLedgerFile {
  dossiers: Record<string, AssetDossier>;
}

const TRACKER_INTERVAL_MS = 5 * 60 * 1000;
let trackerTimer: NodeJS.Timeout | null = null;
let trackerBusy = false;

function getLedgerPath(): string {
  return path.resolve(getDataRoot(), 'asset-ledger.json');
}

function readLedgerFile(): AssetLedgerFile {
  const filePath = getLedgerPath();
  if (!fs.existsSync(filePath)) {
    const empty: AssetLedgerFile = { dossiers: {} };
    fs.writeFileSync(filePath, JSON.stringify(empty, null, 2), 'utf8');
    return empty;
  }
  try {
    const parsed = JSON.parse(fs.readFileSync(filePath, 'utf8')) as AssetLedgerFile;
    if (!parsed || typeof parsed !== 'object' || !parsed.dossiers) {
      return { dossiers: {} };
    }
    return parsed;
  } catch {
    return { dossiers: {} };
  }
}

function writeLedgerFile(ledger: AssetLedgerFile): void {
  fs.writeFileSync(getLedgerPath(), JSON.stringify(ledger, null, 2), 'utf8');
}

function getOrInitDossier(ledger: AssetLedgerFile, rawSymbol: string): AssetDossier {
  const symbol = normalizeTradingViewSymbol(rawSymbol);
  const existing = ledger.dossiers[symbol];
  if (existing) return existing;

  const now = new Date().toISOString();
  const created: AssetDossier = {
    symbol,
    createdAtUtc: now,
    updatedAtUtc: now,
    dominantSmartMoneyThesis: `Initialized IPDA tracking dossier for ${symbol}. Awaiting first HTF->LTF analysis.`,
    currentIpdaAlignment: 'IN_LINE_WITH_ANALYSIS',
    lastKnownPrice: null,
    lastTimeframeChecked: null,
    analyses: [],
    lessonsLearned: [],
    timeline: [],
  };
  ledger.dossiers[symbol] = created;
  return created;
}

export function getAssetDossier(rawSymbol: string): AssetDossier | null {
  const symbol = normalizeTradingViewSymbol(rawSymbol);
  const ledger = readLedgerFile();
  return ledger.dossiers[symbol] ?? null;
}

export function listAssetDossiers(): AssetDossier[] {
  const ledger = readLedgerFile();
  return Object.values(ledger.dossiers).sort((a, b) => b.updatedAtUtc.localeCompare(a.updatedAtUtc));
}

export function exportAssetDossiersMap(): Record<string, AssetDossier> {
  return readLedgerFile().dossiers;
}

export function replaceAssetDossiersMap(dossiers: Record<string, AssetDossier>): void {
  writeLedgerFile({ dossiers });
}

export function listAssetDossierSummaries(): AssetDossierSummary[] {
  return listAssetDossiers().map((d) => {
    const activeCount = d.analyses.filter((a) => a.outcomeStatus === 'ACTIVE_MONITORING').length;
    const winsCount = d.analyses.filter(
      (a) =>
        a.outcomeStatus === 'TP1_HIT' ||
        a.outcomeStatus === 'TP2_HIT' ||
        a.outcomeStatus === 'TP3_RUNNER_HIT',
    ).length;
    const lossesCount = d.analyses.filter((a) => a.outcomeStatus === 'SL_HIT').length;
    const latest = d.analyses[0] ?? null;
    return {
      symbol: d.symbol,
      updatedAtUtc: d.updatedAtUtc,
      analysesCount: d.analyses.length,
      activeCount,
      winsCount,
      lossesCount,
      lastKnownPrice: d.lastKnownPrice,
      currentIpdaAlignment: d.currentIpdaAlignment,
      dominantSmartMoneyThesis: d.dominantSmartMoneyThesis,
      latestOutcomeStatus: latest ? latest.outcomeStatus : null,
      lessonsCount: d.lessonsLearned.length,
    };
  });
}

export function recordAssetAnalysis(params: {
  symbol: string;
  sourceKind: AssetAnalysisRecord['sourceKind'];
  timeframesCaptured: string[];
  rawAnalysis: string;
  scenario?: string;
  bias?: 'BULLISH' | 'BEARISH' | 'NEUTRAL';
  ipdaPhase?: string;
  poiZone?: string;
  entryPrice?: number | null;
  stopLoss?: number | null;
  tp1?: number | null;
  tp2?: number | null;
  tp3?: number | null;
  confluenceScore?: number | null;
  invalidationRule?: string;
  narrativeSummary?: string;
  lastKnownPrice?: number | null;
  fallbackEquilibrium?: number;
}): { record: AssetAnalysisRecord; dossier: AssetDossier } {
  const ledger = readLedgerFile();
  const dossier = getOrInitDossier(ledger, params.symbol);
  const ny = getNyKillzoneStatus();
  const now = new Date().toISOString();

  const parsed = parseMasterAnalysisLevels(params.rawAnalysis, {
    lastClose: params.lastKnownPrice ?? undefined,
    equilibrium50: params.fallbackEquilibrium,
  });

  const entryPrice = params.entryPrice !== undefined ? params.entryPrice : parsed.entryPrice;
  const stopLoss = params.stopLoss !== undefined ? params.stopLoss : parsed.stopLoss;
  const tp1 = params.tp1 !== undefined ? params.tp1 : parsed.tp1;
  const tp2 = params.tp2 !== undefined ? params.tp2 : parsed.tp2;
  const tp3 = params.tp3 !== undefined ? params.tp3 : parsed.tp3;
  const bias = params.bias ?? parsed.bias;
  const scenario = params.scenario?.trim() || parsed.scenario;
  const ipdaPhase = params.ipdaPhase?.trim() || parsed.ipdaPhase;
  const poiZone = params.poiZone?.trim() || parsed.poiZone;
  const invalidationRule = params.invalidationRule?.trim() || parsed.invalidationRule;
  const narrativeSummary = params.narrativeSummary?.trim() || parsed.narrativeSummary;

  const record: AssetAnalysisRecord = {
    id: `ipda-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    timestampUtc: now,
    nyTime: ny.nyTime,
    killzone: ny.killzone,
    symbol: dossier.symbol,
    timeframesCaptured: params.timeframesCaptured,
    sourceKind: params.sourceKind,
    scenario,
    bias,
    ipdaPhase,
    poiZone,
    entryPrice: entryPrice !== null && Number.isFinite(entryPrice) ? entryPrice : null,
    stopLoss: stopLoss !== null && Number.isFinite(stopLoss) ? stopLoss : null,
    tp1: tp1 !== null && Number.isFinite(tp1) ? tp1 : null,
    tp2: tp2 !== null && Number.isFinite(tp2) ? tp2 : null,
    tp3: tp3 !== null && Number.isFinite(tp3) ? tp3 : null,
    confluenceScore: params.confluenceScore ?? parsed.confluenceScore,
    invalidationRule,
    narrativeSummary,
    rawAnalysis: params.rawAnalysis.slice(0, 14_000),
    outcomeStatus: 'ACTIVE_MONITORING',
    stillInLineWithAnalysis: 'IN_LINE_WITH_ANALYSIS',
    slMechanism: 'NONE',
    lastCheckedPrice: params.lastKnownPrice ?? entryPrice ?? null,
    realizedR: null,
    maxFavorableR: null,
    lastEvaluatedAtUtc: null,
    learningReflection: null,
    journalTradeId: null,
  };

  dossier.analyses.unshift(record);
  if (dossier.analyses.length > 40) {
    dossier.analyses = dossier.analyses.slice(0, 40);
  }

  if (params.lastKnownPrice !== undefined && params.lastKnownPrice !== null) {
    dossier.lastKnownPrice = params.lastKnownPrice;
  }
  dossier.lastTimeframeChecked = params.timeframesCaptured[params.timeframesCaptured.length - 1] ?? '5M';
  dossier.updatedAtUtc = now;
  dossier.currentIpdaAlignment = 'IN_LINE_WITH_ANALYSIS';
  dossier.dominantSmartMoneyThesis = `${bias} (${scenario}) — POI: ${poiZone} | Entry: ${record.entryPrice ?? 'pending'} | SL: ${record.stopLoss ?? 'n/a'} | TP1/TP2: ${record.tp1 ?? 'n/a'}/${record.tp2 ?? 'n/a'}`;

  const evt: AssetTimelineEvent = {
    id: `evt-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    timestampUtc: now,
    eventType: 'ANALYSIS_RECORDED',
    summary: `Recorded ${params.sourceKind} (${bias}) across [${params.timeframesCaptured.join(' -> ') || 'chart'}] | Entry ${record.entryPrice ?? 'n/a'}, SL ${record.stopLoss ?? 'n/a'}, TP1 ${record.tp1 ?? 'n/a'}, TP2 ${record.tp2 ?? 'n/a'}`,
    price: record.lastCheckedPrice,
  };
  dossier.timeline.unshift(evt);
  if (dossier.timeline.length > 80) {
    dossier.timeline = dossier.timeline.slice(0, 80);
  }

  writeLedgerFile(ledger);
  return { record, dossier };
}

export function deleteAssetAnalysis(rawSymbol: string, analysisId: string): AssetDossier | null {
  const symbol = normalizeTradingViewSymbol(rawSymbol);
  const ledger = readLedgerFile();
  const dossier = ledger.dossiers[symbol];
  if (!dossier) return null;
  dossier.analyses = dossier.analyses.filter((a) => a.id !== analysisId);
  dossier.updatedAtUtc = new Date().toISOString();
  writeLedgerFile(ledger);
  return dossier;
}

export function formatIpdaTimeSummary(state: IpdaTimeEngineState): string {
  return [
    `NY Time: ${state.nyTime} (${state.nyHourMinute})`,
    `Quarterly Theory: ${state.macroQuarter} -> ${state.quarterlyPhase} [${state.ninetyMinBlock}]`,
    `Macro Window: ${state.activeMacroWindow ?? 'Between Macro Windows'}`,
    `True Day Open Anchor: ${state.trueDayOpenAnchor}`,
    `Delivery Profile: ${state.sessionProfileMode}`,
    state.cautionFlags.length ? `Cautions: ${state.cautionFlags.join(' | ')}` : '',
  ]
    .filter(Boolean)
    .join('\n');
}

export function formatIpdaLookbackSummary(matrix: IpdaLookbackMatrix | null | undefined): string {
  if (!matrix) return 'IPDA 20/40/60-Day Matrix: Daily bars unavailable for symbol.';
  const lines = matrix.windows.map(
    (w) =>
      `- ${w.lookbackDays}D Range (${w.barsUsed}d): Low=${w.low} | EQ50=${w.equilibrium50} | High=${w.high} | Position=${w.positionPct}% (${w.zone}) | Bullish OTE=[${w.oteZoneLow}..${w.oteZoneHigh}]`,
  );
  lines.push(
    `Active 20D IPDA Draw: ${matrix.dominantDrawNote} (Unmitigated Daily FVGs: ${matrix.openDailyFvgCount})`,
  );
  return lines.join('\n');
}

export function formatAssetDossierForPrompt(rawSymbol: string): string {
  const dossier = getAssetDossier(rawSymbol);
  if (!dossier || dossier.analyses.length === 0) {
    return `No prior analyses logged yet for ${normalizeTradingViewSymbol(rawSymbol)}. This will establish Analysis #1 in its permanent Smart Money Asset Dossier.`;
  }

  const lines: string[] = [
    `ASSET: ${dossier.symbol} | Total Tracked Analyses: ${dossier.analyses.length} | Current IPDA Alignment: ${dossier.currentIpdaAlignment} | Last Known Price: ${dossier.lastKnownPrice ?? 'n/a'}`,
    `Running Smart Money Thesis: ${dossier.dominantSmartMoneyThesis}`,
    '',
    'Chronological Thesis History (Newest First, connecting beginning -> current delivery):',
  ];

  for (const rec of dossier.analyses.slice(0, 5)) {
    lines.push(
      `- [${rec.timestampUtc.slice(0, 16)} UTC | NY ${rec.nyTime}] ${rec.bias} | Scenario: ${rec.scenario} | Entry=${rec.entryPrice ?? 'n/a'} SL=${rec.stopLoss ?? 'n/a'} TP1=${rec.tp1 ?? 'n/a'} TP2=${rec.tp2 ?? 'n/a'} | Outcome=${rec.outcomeStatus} (${rec.stillInLineWithAnalysis}) | R=${rec.realizedR ?? 'open'}`,
    );
    if (rec.learningReflection) {
      lines.push(`  Audit Verdict: ${rec.learningReflection}`);
    }
  }

  if (dossier.lessonsLearned.length > 0) {
    lines.push('');
    lines.push(`Distilled IPDA Lessons Learned on ${dossier.symbol}:`);
    for (const lesson of dossier.lessonsLearned.slice(0, 6)) {
      lines.push(`- ${lesson}`);
    }
  }

  return lines.join('\n');
}

export async function verifyAssetWithLiveMarket(
  rawSymbol: string,
  options?: { auditLatestWithGemini?: boolean },
): Promise<{
  ok: boolean;
  dossier: AssetDossier;
  evaluatedCount: number;
  journalSyncedCount: number;
  journal: JournalStore;
  journalStats: ReturnType<typeof computeJournalStats>;
  liveSnapshotSummary: string;
}> {
  const symbol = normalizeTradingViewSymbol(rawSymbol);
  const ledger = readLedgerFile();
  const dossier = getOrInitDossier(ledger, symbol);
  const now = new Date().toISOString();

  const [pair5m, feed1m] = await Promise.all([
    fetchLiveMtfPairSnapshot(symbol, '5M'),
    fetchLiveOhlcvCandles(symbol, '1M'),
  ]);

  const evalFeed = feed1m.ok && feed1m.candles.length >= 5 ? feed1m : pair5m.primary;
  const candles: Candle[] = evalFeed.ok ? evalFeed.candles : [];
  const precision = evalFeed.precision ?? (isDerivSyntheticSymbol(symbol) || isWeltradeSymbol(symbol) ? 2 : 4);
  const lastPrice = candles.length > 0 ? candles[candles.length - 1].close : dossier.lastKnownPrice;

  if (lastPrice !== null && Number.isFinite(lastPrice)) {
    dossier.lastKnownPrice = lastPrice;
  }
  dossier.lastTimeframeChecked = evalFeed.timeframe || '5M';

  let evaluatedCount = 0;
  let journalSyncedCount = 0;

  if (candles.length >= 5) {
    const recentCandlesSummary = candles
      .slice(-10)
      .map((c) => `${c.timestamp}: O=${c.open} H=${c.high} L=${c.low} C=${c.close}`)
      .join('\n');
    const lookbackSummary = formatIpdaLookbackSummary(pair5m.ipdaLookback);

    for (let i = 0; i < dossier.analyses.length; i++) {
      const rec = dossier.analyses[i];
      // Continuously check ACTIVE_MONITORING, or advance TP1_HIT/TP2_HIT toward TP3/SL, and audit up to 5 latest entries
      const shouldEvaluate =
        rec.outcomeStatus === 'ACTIVE_MONITORING' ||
        rec.outcomeStatus === 'TP1_HIT' ||
        rec.outcomeStatus === 'TP2_HIT' ||
        (i === 0 && rec.learningReflection === null);

      if (!shouldEvaluate) continue;

      const prevOutcome = rec.outcomeStatus;
      const parsedCreatedMs = Date.parse(rec.timestampUtc);
      const evalResult = evaluateSetupAgainstMarket({
        setup: {
          symbol: rec.symbol,
          bias: rec.bias,
          entryPrice: rec.entryPrice,
          stopLoss: rec.stopLoss,
          tp1: rec.tp1,
          tp2: rec.tp2,
          tp3: rec.tp3,
          invalidationRule: rec.invalidationRule,
          minEpochMs: Number.isFinite(parsedCreatedMs) ? parsedCreatedMs : undefined,
        },
        candles,
        precision,
      });

      rec.outcomeStatus = evalResult.outcomeStatus;
      rec.stillInLineWithAnalysis = evalResult.stillInLineWithAnalysis;
      rec.slMechanism = evalResult.slMechanism;
      rec.lastCheckedPrice = evalResult.lastCheckedPrice;
      rec.realizedR = evalResult.realizedR;
      rec.maxFavorableR = evalResult.maxFavorableR;
      rec.lastEvaluatedAtUtc = now;
      evaluatedCount++;

      const outcomeChanged = evalResult.outcomeStatus !== prevOutcome;
      const resolvedOutcome =
        evalResult.outcomeStatus === 'TP1_HIT' ||
        evalResult.outcomeStatus === 'TP2_HIT' ||
        evalResult.outcomeStatus === 'TP3_RUNNER_HIT' ||
        evalResult.outcomeStatus === 'SL_HIT';

      const shouldRunAudit =
        options?.auditLatestWithGemini !== false &&
        i === 0 &&
        (outcomeChanged || resolvedOutcome || !rec.learningReflection);

      if (shouldRunAudit) {
        const audit = await runIpdaOutcomeAuditWithGemini({
          record: rec,
          evaluation: evalResult,
          recentCandlesSummary,
          ipdaLookbackSummary: lookbackSummary,
          priorLessons: dossier.lessonsLearned,
        });
        rec.learningReflection = audit.learningReflection;
        if (
          audit.distilledLesson &&
          !dossier.lessonsLearned.some((l) => l.toLowerCase() === audit.distilledLesson.toLowerCase())
        ) {
          dossier.lessonsLearned.unshift(audit.distilledLesson);
          if (dossier.lessonsLearned.length > 25) {
            dossier.lessonsLearned = dossier.lessonsLearned.slice(0, 25);
          }
          dossier.timeline.unshift({
            id: `evt-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
            timestampUtc: now,
            eventType: 'LESSON_LEARNED',
            summary: audit.distilledLesson,
            price: evalResult.lastCheckedPrice,
          });
        }
        dossier.dominantSmartMoneyThesis = audit.dominantThesisUpdate;
      } else if (!rec.learningReflection) {
        rec.learningReflection = evalResult.diagnosticNote;
      }

      if (outcomeChanged) {
        const evtType: AssetTimelineEvent['eventType'] =
          evalResult.outcomeStatus === 'SL_HIT'
            ? evalResult.slMechanism === 'WICK_STOP_RUN_BIAS_INTACT'
              ? 'SL_WICK_STOP_RUN'
              : 'SL_BODY_INVALIDATION'
            : evalResult.outcomeStatus === 'TP3_RUNNER_HIT'
              ? 'TP3_RUNNER_HIT'
              : evalResult.outcomeStatus === 'TP2_HIT'
                ? 'TP2_HIT'
                : evalResult.outcomeStatus === 'TP1_HIT'
                  ? 'TP1_HIT'
                  : 'MONITORING_CHECK';
        dossier.timeline.unshift({
          id: `evt-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
          timestampUtc: now,
          eventType: evtType,
          summary: evalResult.diagnosticNote,
          price: evalResult.lastCheckedPrice,
        });
      }

      // Auto-sync resolved TP/SL outcome into Learning Journal once
      if (
        resolvedOutcome &&
        !rec.journalTradeId &&
        rec.entryPrice !== null &&
        rec.stopLoss !== null &&
        (rec.bias === 'BULLISH' || rec.bias === 'BEARISH')
      ) {
        const failureTags: FailureTag[] = [];
        if (evalResult.outcomeStatus === 'SL_HIT') {
          if (evalResult.slMechanism === 'WICK_STOP_RUN_BIAS_INTACT') {
            failureTags.push('CHASING_OUTSIDE_OTE');
          } else {
            failureTags.push('NO_MSS_CONFIRMATION');
          }
        }
        const exitPrice =
          evalResult.outcomeStatus === 'SL_HIT'
            ? rec.stopLoss
            : evalResult.outcomeStatus === 'TP3_RUNNER_HIT'
              ? (rec.tp3 ?? evalResult.lastCheckedPrice)
              : evalResult.outcomeStatus === 'TP2_HIT'
                ? (rec.tp2 ?? evalResult.lastCheckedPrice)
                : (rec.tp1 ?? evalResult.lastCheckedPrice);

        const { trade } = addTradeRecord({
          symbol: rec.symbol,
          sessionKillzone: rec.killzone,
          htfBias: rec.bias,
          ictStages: {
            sweep: true,
            displacement: true,
            mss: evalResult.slMechanism !== 'BODY_CLOSE_INVALIDATION',
            fvgOte: Boolean(rec.poiZone && rec.poiZone !== 'Unresolved POI'),
          },
          sdAnchorHigh: Math.max(rec.entryPrice, rec.stopLoss, exitPrice),
          sdAnchorLow: Math.min(rec.entryPrice, rec.stopLoss, exitPrice),
          sdTargetLevel:
            evalResult.outcomeStatus === 'SL_HIT'
              ? 'SL Hit'
              : evalResult.outcomeStatus === 'TP3_RUNNER_HIT'
                ? '-4.0 SD Runner'
                : evalResult.outcomeStatus === 'TP2_HIT'
                  ? '-2.0 SD Primary DOL'
                  : '-1.0 SD Internal DOL',
          entryPrice: rec.entryPrice,
          stopLoss: rec.stopLoss,
          takeProfit: rec.tp2 ?? rec.tp1 ?? exitPrice,
          actualExit: exitPrice,
          rMultiple: evalResult.realizedR ?? (evalResult.outcomeStatus === 'SL_HIT' ? -1.0 : 1.0),
          processFollowed: (rec.confluenceScore ?? 7) >= 6,
          failureTags,
          notes: `[Auto IPDA Audit | ${evalResult.stillInLineWithAnalysis}] ${rec.learningReflection ?? evalResult.diagnosticNote}`.slice(0, 320),
        });
        rec.journalTradeId = trade.id;
        journalSyncedCount++;
        appendCommand(
          'JARVIS',
          `IPDA Verification logged ${rec.symbol} ${evalResult.outcomeStatus} (${evalResult.realizedR ?? 0}R, ${evalResult.stillInLineWithAnalysis}) -> Journal ${trade.id}`,
        );
      }
    }

    if (dossier.analyses[0]) {
      dossier.currentIpdaAlignment = dossier.analyses[0].stillInLineWithAnalysis;
    }
  }

  dossier.updatedAtUtc = now;
  if (dossier.timeline.length > 80) {
    dossier.timeline = dossier.timeline.slice(0, 80);
  }
  writeLedgerFile(ledger);

  const journal = readJournal();
  return {
    ok: evalFeed.ok,
    dossier,
    evaluatedCount,
    journalSyncedCount,
    journal,
    journalStats: computeJournalStats(journal.trades),
    liveSnapshotSummary: evalFeed.ok
      ? `${symbol} @ ${lastPrice} (${evalFeed.timeframe} via ${evalFeed.source.toUpperCase()})`
      : evalFeed.error ?? `Feed unavailable for ${symbol}`,
  };
}

const DEFAULT_RADAR_CUSTOM_SYMBOLS: Array<{ symbol: string; label: string }> = [
  { symbol: 'WELTRADE:PlusX-1', label: 'Weltrade PlusX-1' },
];

export function trackCustomAssetSymbol(rawSymbol: string): AssetDossier {
  const symbol = normalizeTradingViewSymbol(rawSymbol);
  const ledger = readLedgerFile();
  const dossier = getOrInitDossier(ledger, symbol);
  dossier.updatedAtUtc = new Date().toISOString();
  writeLedgerFile(ledger);
  return dossier;
}

function getAllTrackedAssetSpecs(): Array<{
  symbol: string;
  label: string;
  assetClass: SmartMoneyRadarAsset['assetClass'];
  correlatedSymbol: string;
  isCustomTracked: boolean;
}> {
  const dossiers = listAssetDossiers();
  const specs = SCANNER_WATCHLIST.map((w) => ({
    symbol: normalizeTradingViewSymbol(w.symbol),
    label: w.label,
    assetClass: w.assetClass as SmartMoneyRadarAsset['assetClass'],
    correlatedSymbol: normalizeTradingViewSymbol(w.correlatedSymbol),
    isCustomTracked: false,
  }));
  const seen = new Set(specs.map((s) => s.symbol));

  for (const extra of DEFAULT_RADAR_CUSTOM_SYMBOLS) {
    const sym = normalizeTradingViewSymbol(extra.symbol);
    if (!seen.has(sym)) {
      seen.add(sym);
      specs.push({
        symbol: sym,
        label: extra.label,
        assetClass: 'CUSTOM',
        correlatedSymbol: getCorrelatedSmtSymbol(sym),
        isCustomTracked: true,
      });
    }
  }

  for (const d of dossiers) {
    const sym = normalizeTradingViewSymbol(d.symbol);
    if (!seen.has(sym)) {
      seen.add(sym);
      specs.push({
        symbol: sym,
        label: sym.split(':')[1] ?? sym,
        assetClass: 'CUSTOM',
        correlatedSymbol: getCorrelatedSmtSymbol(sym),
        isCustomTracked: true,
      });
    }
  }

  return specs;
}

export function getAllTrackedWatchlistSpecs(): WatchlistAssetSpec[] {
  return getAllTrackedAssetSpecs().map((spec) => {
    const mappedClass: WatchlistAssetSpec['assetClass'] =
      spec.assetClass === 'CUSTOM'
        ? isDerivSyntheticSymbol(spec.symbol)
          ? 'DERIV_SYNTHETIC'
          : isWeltradeSymbol(spec.symbol)
            ? 'WELTRADE_SYNTHETIC'
            : 'CUSTOM'
        : (spec.assetClass as WatchlistAssetSpec['assetClass']);

    return {
      symbol: spec.symbol,
      label: spec.label,
      correlatedSymbol: spec.correlatedSymbol,
      assetClass: mappedClass,
      isCustomTracked: spec.isCustomTracked,
    };
  });
}

export function getSmartMoneyAssetRadar(
  scannerAssets: ScannerAssetSnapshot[] = [],
  liveSnapshotsMap?: Map<string, Awaited<ReturnType<typeof fetchLiveMtfPairSnapshot>> | null>,
): SmartMoneyRadarAsset[] {
  const ledger = readLedgerFile();
  const scannerBySymbol = new Map<string, ScannerAssetSnapshot>();
  for (const s of scannerAssets) {
    scannerBySymbol.set(normalizeTradingViewSymbol(s.symbol), s);
  }

  const specs = getAllTrackedAssetSpecs();
  return specs
    .map((spec) => {
      const dossier = ledger.dossiers[spec.symbol] ?? null;
      const snap = scannerBySymbol.get(spec.symbol) ?? null;
      const pair = liveSnapshotsMap?.get(spec.symbol) ?? null;
      const candles = pair?.primary?.ok ? pair.primary.candles : [];
      const latest5mAnalysis =
        candles.length >= 12
          ? analyzeIct2022Setup({
              symbol: spec.symbol,
              timeframe: '5M',
              sessionKillzone: pair?.killzone || getNyKillzoneStatus().killzone,
              candles: candles.slice(-45),
              htfBias:
                pair?.primary?.latestSweep?.expectedDirection === 'BEARISH'
                  ? 'BEARISH'
                  : pair?.primary?.latestSweep?.expectedDirection === 'BULLISH'
                    ? 'BULLISH'
                    : pair?.primary?.metrics?.zoneLabel === 'PREMIUM'
                      ? 'BEARISH'
                      : 'BULLISH',
            })
          : null;

      const changePct =
        candles.length >= 2 && candles[candles.length - 2].close > 0
          ? ((candles[candles.length - 1].close - candles[candles.length - 2].close) /
              candles[candles.length - 2].close) *
            100
          : null;

      return buildSmartMoneyRadarAsset({
        symbol: spec.symbol,
        label: spec.label,
        assetClass: spec.assetClass,
        correlatedSymbol: spec.correlatedSymbol,
        isCustomTracked: spec.isCustomTracked,
        precision: pair?.primary?.precision ?? snap?.precision,
        scannerSnapshot: snap,
        dossier,
        ipdaLookback: pair?.ipdaLookback ?? null,
        latest5mAnalysis,
        liveLastPrice:
          pair?.primary?.liveQuote?.mid ??
          pair?.primary?.metrics?.lastClose ??
          null,
        liveChangePct: changePct,
        liveSource: pair?.primary?.source,
        liveMetrics: pair?.primary?.metrics
          ? {
              rangeHigh: pair.primary.metrics.rangeHigh,
              rangeLow: pair.primary.metrics.rangeLow,
              equilibrium50: pair.primary.metrics.equilibrium50,
              latestPo3Phase: pair.primary.ictDossier?.po3Phase,
              activeFvgZone:
                pair.primary.ictDossier?.bearishFvgs?.slice(-1)[0]
                  ? `Bearish FVG CE ${pair.primary.ictDossier.bearishFvgs.slice(-1)[0].consequentEncroachment}`
                  : pair.primary.ictDossier?.bullishFvgs?.slice(-1)[0]
                    ? `Bullish FVG CE ${pair.primary.ictDossier.bullishFvgs.slice(-1)[0].consequentEncroachment}`
                    : undefined,
            }
          : null,
        liveSweep: pair?.primary?.latestSweep
          ? {
              kind: pair.primary.latestSweep.kind,
              sweptLevel: pair.primary.latestSweep.sweptLevel,
              timestamp: pair.primary.ictDossier?.sweep?.timestamp ?? new Date().toISOString(),
            }
          : null,
      });
    })
    .sort((a, b) => {
      if (a.activeCount !== b.activeCount) return b.activeCount - a.activeCount;
      if (a.whatSmIsDoing.setupScore !== b.whatSmIsDoing.setupScore) {
        return b.whatSmIsDoing.setupScore - a.whatSmIsDoing.setupScore;
      }
      return b.analysesCount - a.analysesCount;
    });
}

export async function syncSmartMoneyWatchlistRadar(
  options?: { symbol?: string; addSymbol?: string; scannerAssets?: ScannerAssetSnapshot[] },
): Promise<SmartMoneyRadarAsset[]> {
  if (options?.addSymbol?.trim()) {
    trackCustomAssetSymbol(options.addSymbol.trim());
  }

  const targetList = options?.symbol?.trim()
    ? [normalizeTradingViewSymbol(options.symbol.trim())]
    : getAllTrackedAssetSpecs().map((s) => s.symbol);

  const ledger = readLedgerFile();
  const liveMap = new Map<string, Awaited<ReturnType<typeof fetchLiveMtfPairSnapshot>> | null>();

  await Promise.all(
    targetList.map(async (sym) => {
      try {
        const pair = await fetchLiveMtfPairSnapshot(sym, '5M');
        liveMap.set(sym, pair);

        const dossier = getOrInitDossier(ledger, sym);
        const lastPrice =
          pair.primary?.liveQuote?.mid ??
          pair.primary?.metrics?.lastClose ??
          dossier.lastKnownPrice;
        if (lastPrice !== null && Number.isFinite(lastPrice)) {
          dossier.lastKnownPrice = lastPrice;
        }
        dossier.lastTimeframeChecked = '5M';
        dossier.updatedAtUtc = new Date().toISOString();

        if (
          dossier.analyses.length === 0 &&
          pair.primary?.ok &&
          pair.primary.metrics
        ) {
          const sweepText = pair.primary.latestSweep
            ? `Swept ${pair.primary.latestSweep.kind} @ ${pair.primary.latestSweep.sweptLevel}`
            : `Monitoring ${pair.primary.metrics.zoneLabel} (${pair.primary.metrics.lastClose})`;
          dossier.dominantSmartMoneyThesis = `${sweepText} · EQ50 ${pair.primary.metrics.equilibrium50}`;
        }
      } catch {
        liveMap.set(sym, null);
      }
    }),
  );

  writeLedgerFile(ledger);

  // Also verify any active open theses quietly without incurring Gemini API calls
  for (const sym of targetList.slice(0, 6)) {
    const existing = ledger.dossiers[sym];
    if (existing?.analyses.some((a) => a.outcomeStatus === 'ACTIVE_MONITORING')) {
      await verifyAssetWithLiveMarket(sym, { auditLatestWithGemini: false }).catch(() => null);
    }
  }

  return getSmartMoneyAssetRadar(options?.scannerAssets ?? [], liveMap);
}

export async function verifyAllActiveAssetsTick(): Promise<void> {
  if (trackerBusy) return;
  trackerBusy = true;
  try {
    const dossiers = listAssetDossiers();
    const activeSymbols = dossiers
      .filter((d) =>
        d.analyses.some(
          (a) =>
            a.outcomeStatus === 'ACTIVE_MONITORING' ||
            a.outcomeStatus === 'TP1_HIT' ||
            a.outcomeStatus === 'TP2_HIT',
        ),
      )
      .slice(0, 5)
      .map((d) => d.symbol);

    for (const sym of activeSymbols) {
      await verifyAssetWithLiveMarket(sym, { auditLatestWithGemini: true });
    }
    await syncSmartMoneyWatchlistRadar();
  } catch {
    // Non-fatal background ticker error
  } finally {
    trackerBusy = false;
  }
}

export function startAssetTrackerLoop(): void {
  if (trackerTimer) return;
  trackerTimer = setInterval(() => {
    void verifyAllActiveAssetsTick();
  }, TRACKER_INTERVAL_MS);
  if (typeof trackerTimer.unref === 'function') {
    trackerTimer.unref();
  }
}
