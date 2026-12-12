import fs from 'node:fs';
import path from 'node:path';
import { type Candle } from '../src/lib/ictDexter.ts';
import {
  classifyQuadrant,
  computeJournalStats,
  evaluateWeightUpdateGate,
  type FailureTag,
  type RuleWeightRecord,
  type TradeRecord,
} from '../src/lib/learningJournal.ts';
import { type CorrelationGuardMode } from '../src/lib/quantGuards.ts';
import {
  defaultPropRulesForWorkspace,
  evaluatePropCompliance,
  evaluatePropEntryGate,
  PROP_CHALLENGE_PRESETS,
  type PropChallengePresetId,
  type PropComplianceReport,
  type PropEvaluationRules,
  sanitizePropRules,
} from '../src/lib/propCompliance.ts';
import { getDataRoot, readJournal, writeJournal } from './store.ts';

export type BrokerAdapterId = 'PAPER_ONLY' | 'DERIV_WS' | 'METAAPI_MT5' | 'TRADOVATE';

export interface BrokerPermissionGuard {
  adapter: BrokerAdapterId;
  orderRoutingEnabled: boolean;
  withdrawalsBlocked: true;
  maxRiskPct: number;
  lockedToPaperOnly: boolean;
  lastRevokedAtUtc: string | null;
}

export interface ReadinessStepState {
  id: '01_HTF_BIAS' | '02_NEWS_CATALYST' | '03_SMT_LIQUIDITY' | '04_RISK_FIREWALL';
  stepNumber: '01' | '02' | '03' | '04';
  title: string;
  description: string;
  checked: boolean;
  checkedAtUtc: string | null;
}

export interface PaperPosition {
  id: string;
  symbol: string;
  side: 'LONG' | 'SHORT';
  entryPrice: number;
  stopLoss: number;
  initialStopLoss: number;
  tp1: number;
  tp2: number;
  tp3: number;
  riskPct: number;
  riskUsd: number;
  units: number;
  status: 'OPEN' | 'CLOSED';
  beMoved: boolean;
  partialTp1Taken?: boolean;
  partialTp1Pct?: number;
  lastEvaluatedEpochMs?: number;
  markPrice: number;
  unrealizedR: number;
  unrealizedUsd: number;
  realizedR: number | null;
  realizedUsd: number | null;
  closeReason: string | null;
  confluenceScore: number;
  source: 'AUTONOMOUS_BOSS' | 'SCANNER_SIGNAL' | 'ICT_10_SECTION' | 'MANUAL';
  killzone: string;
  rationale: string;
  openedAtUtc: string;
  closedAtUtc: string | null;
  brokerExecution?: {
    adapter: BrokerAdapterId;
    mode: 'LIVE' | 'PAPER';
    status: 'FILLED' | 'REJECTED' | 'PAPER_ONLY';
    externalOrderId?: string;
    mappedSymbol?: string;
    detail: string;
    executedAtUtc: string;
  };
}

export interface TradingWorkspace {
  id: string;
  name: string;
  accountLabel: string;
  focusAsset: string;
  startingCapitalUsd: number;
  maxRiskPct: number;
  dailyLossLockR: number;
  cooldownLocked: boolean;
  cooldownReason: string | null;
  agentArmed: boolean;
  correlationGuardMode?: CorrelationGuardMode;
  macroBlackoutPauseEnabled?: boolean;
  propRules?: PropEvaluationRules;
  peakEquityUsd?: number;
  brokerGuard: BrokerPermissionGuard;
  readinessChecklist: ReadinessStepState[];
  paperPositions: PaperPosition[];
  trades: TradeRecord[];
  ruleWeights: RuleWeightRecord[];
  createdAtUtc: string;
}

interface WorkspacesRootFile {
  activeWorkspaceId: string;
  workspaces: TradingWorkspace[];
}

function defaultReadinessChecklist(): ReadinessStepState[] {
  return [
    {
      id: '01_HTF_BIAS',
      stepNumber: '01',
      title: 'HTF Bias & IPDA Matrix',
      description: 'Confirm Monthly/Weekly/Daily PD array narrative & 20/40/60D dealing range.',
      checked: false,
      checkedAtUtc: null,
    },
    {
      id: '02_NEWS_CATALYST',
      stepNumber: '02',
      title: 'Red-Folder News & Catalyst Check',
      description: 'Audit NY Killzone macro calendar & high-impact news blackout windows.',
      checked: false,
      checkedAtUtc: null,
    },
    {
      id: '03_SMT_LIQUIDITY',
      stepNumber: '03',
      title: 'SMT Divergence & Liquidity Map',
      description: 'Verify BSL/SSL resting pools & intermarket SMT correlation before entry.',
      checked: false,
      checkedAtUtc: null,
    },
    {
      id: '04_RISK_FIREWALL',
      stepNumber: '04',
      title: 'Arm 1.00% Risk Firewall & Paper Gate',
      description: 'Enforce <= 1.00% max risk per setup, -2.0R daily cooldown & TP1 BE shield.',
      checked: false,
      checkedAtUtc: null,
    },
  ];
}

function getWorkspacesFilePath(): string {
  return path.resolve(getDataRoot(), 'workspaces.json');
}

function buildSeedWorkspaces(): WorkspacesRootFile {
  const existingGlobalJournal = readJournal();
  const now = new Date().toISOString();

  const prop100k: TradingWorkspace = {
    id: 'prop-100k',
    name: '$100k Prop Eval',
    accountLabel: 'Prop Firm Evaluation',
    focusAsset: 'CAPITALCOM:US100',
    startingCapitalUsd: 100_000,
    maxRiskPct: 1.0,
    dailyLossLockR: -2.0,
    cooldownLocked: false,
    cooldownReason: null,
    agentArmed: true,
    propRules: defaultPropRulesForWorkspace('prop-100k', 100_000),
    peakEquityUsd: 100_000,
    brokerGuard: {
      adapter: 'PAPER_ONLY',
      orderRoutingEnabled: true,
      withdrawalsBlocked: true,
      maxRiskPct: 1.0,
      lockedToPaperOnly: true,
      lastRevokedAtUtc: null,
    },
    readinessChecklist: defaultReadinessChecklist(),
    paperPositions: [],
    trades: existingGlobalJournal.trades,
    ruleWeights: existingGlobalJournal.ruleWeights,
    createdAtUtc: now,
  };

  const derivV75: TradingWorkspace = {
    id: 'deriv-v75',
    name: 'Deriv V75 Lab',
    accountLabel: '24/7 Synthetic Index Desk',
    focusAsset: 'DERIV:VOLATILITY_75_INDEX',
    startingCapitalUsd: 10_000,
    maxRiskPct: 1.0,
    dailyLossLockR: -2.0,
    cooldownLocked: false,
    cooldownReason: null,
    agentArmed: true,
    propRules: defaultPropRulesForWorkspace('deriv-v75', 10_000),
    peakEquityUsd: 10_000,
    brokerGuard: {
      adapter: 'PAPER_ONLY',
      orderRoutingEnabled: true,
      withdrawalsBlocked: true,
      maxRiskPct: 1.0,
      lockedToPaperOnly: true,
      lastRevokedAtUtc: null,
    },
    readinessChecklist: defaultReadinessChecklist(),
    paperPositions: [],
    trades: [
      {
        id: 'v75-101',
        createdAtUtc: '2026-11-28T11:20:00.000Z',
        symbol: 'DERIV:VOLATILITY_75_INDEX',
        sessionKillzone: '24/7 Synthetic Micro',
        htfBias: 'BEARISH',
        ictStages: { sweep: true, displacement: true, mss: true, fvgOte: true },
        sdAnchorHigh: 87560,
        sdAnchorLow: 87040,
        sdTargetLevel: '-2.0 SD (86000.00)',
        entryPrice: 87380,
        stopLoss: 87570,
        takeProfit: 86380,
        actualExit: 86380,
        rMultiple: 5.26,
        processFollowed: true,
        quadrant: 'GOOD_PROCESS_WIN',
        failureTags: [],
        notes: 'V75 BSL sweep at 87,560 followed by aggressive displacement and 1M FVG CE fill.',
      },
    ],
    ruleWeights: [
      {
        ruleKey: 'deriv_synthetic_24_7_cisd',
        weight: 1.15,
        pendingDelta: 0,
        sampleCount: 21,
        minSamplesRequired: 20,
        lastUpdatedUtc: '2026-11-28T11:20:00.000Z',
        status: 'APPLIED',
        rationale: 'Validated synthetic volatility sweep + 1M CISD rule over 21 V75 cycles.',
      },
    ],
    createdAtUtc: now,
  };

  const nyAmDesk: TradingWorkspace = {
    id: 'ny-am-index',
    name: 'NY AM Index Desk',
    accountLabel: 'NQ / ES / XAU Morning Session',
    focusAsset: 'OANDA:XAUUSD',
    startingCapitalUsd: 25_000,
    maxRiskPct: 0.75,
    dailyLossLockR: -2.0,
    cooldownLocked: false,
    cooldownReason: null,
    agentArmed: false,
    propRules: defaultPropRulesForWorkspace('ny-am-index', 25_000),
    peakEquityUsd: 25_000,
    brokerGuard: {
      adapter: 'PAPER_ONLY',
      orderRoutingEnabled: true,
      withdrawalsBlocked: true,
      maxRiskPct: 0.75,
      lockedToPaperOnly: true,
      lastRevokedAtUtc: null,
    },
    readinessChecklist: defaultReadinessChecklist(),
    paperPositions: [],
    trades: [],
    ruleWeights: [],
    createdAtUtc: now,
  };

  return {
    activeWorkspaceId: prop100k.id,
    workspaces: [prop100k, derivV75, nyAmDesk],
  };
}

export function readWorkspacesRoot(): WorkspacesRootFile {
  const filePath = getWorkspacesFilePath();
  if (!fs.existsSync(filePath)) {
    const seeded = buildSeedWorkspaces();
    fs.writeFileSync(filePath, JSON.stringify(seeded, null, 2), 'utf8');
    return seeded;
  }
  try {
    const parsed = JSON.parse(fs.readFileSync(filePath, 'utf8')) as WorkspacesRootFile;
    if (!Array.isArray(parsed.workspaces) || parsed.workspaces.length === 0) {
      const seeded = buildSeedWorkspaces();
      fs.writeFileSync(filePath, JSON.stringify(seeded, null, 2), 'utf8');
      return seeded;
    }
    parsed.workspaces = parsed.workspaces.map((ws) => {
      const defaultProp = defaultPropRulesForWorkspace(ws.id, ws.startingCapitalUsd);
      return {
        ...ws,
        correlationGuardMode:
          ws.correlationGuardMode === 'SPLIT_RISK' ? 'SPLIT_RISK' : 'SINGLE_PER_CLUSTER',
        macroBlackoutPauseEnabled: ws.macroBlackoutPauseEnabled !== false,
        propRules: sanitizePropRules(ws.propRules, defaultProp),
        peakEquityUsd:
          typeof ws.peakEquityUsd === 'number' && Number.isFinite(ws.peakEquityUsd)
            ? ws.peakEquityUsd
            : ws.startingCapitalUsd,
      };
    });
    return parsed;
  } catch {
    const seeded = buildSeedWorkspaces();
    fs.writeFileSync(filePath, JSON.stringify(seeded, null, 2), 'utf8');
    return seeded;
  }
}

export function writeWorkspacesRoot(root: WorkspacesRootFile): WorkspacesRootFile {
  fs.writeFileSync(getWorkspacesFilePath(), JSON.stringify(root, null, 2), 'utf8');
  return root;
}

export function replaceWorkspacesRoot(root: WorkspacesRootFile): WorkspacesRootFile {
  writeWorkspacesRoot(root);
  const active = root.workspaces.find((w) => w.id === root.activeWorkspaceId) ?? root.workspaces[0];
  if (active) syncActiveWorkspaceJournalToGlobalStore(active);
  return root;
}

function syncActiveWorkspaceJournalToGlobalStore(ws: TradingWorkspace): void {
  writeJournal({
    trades: ws.trades,
    ruleWeights: ws.ruleWeights,
  });
}

export function listWorkspacesSummary(): {
  activeWorkspaceId: string;
  activeWorkspace: TradingWorkspace;
  workspaces: Array<{
    id: string;
    name: string;
    accountLabel: string;
    focusAsset: string;
    startingCapitalUsd: number;
    currentEquityUsd: number;
    maxRiskPct: number;
    cooldownLocked: boolean;
    agentArmed: boolean;
    openPositionsCount: number;
    tradesCount: number;
  }>;
} {
  const root = readWorkspacesRoot();
  const active =
    root.workspaces.find((w) => w.id === root.activeWorkspaceId) ?? root.workspaces[0];

  const summaries = root.workspaces.map((w) => {
    const realizedUsd = w.trades.reduce(
      (sum, t) => sum + w.startingCapitalUsd * (w.maxRiskPct / 100) * t.rMultiple,
      0,
    );
    const openPos = w.paperPositions.filter((p) => p.status === 'OPEN');
    const unrealizedUsd = openPos.reduce((sum, p) => sum + p.unrealizedUsd, 0);
    return {
      id: w.id,
      name: w.name,
      accountLabel: w.accountLabel,
      focusAsset: w.focusAsset,
      startingCapitalUsd: w.startingCapitalUsd,
      currentEquityUsd: Math.round((w.startingCapitalUsd + realizedUsd + unrealizedUsd) * 100) / 100,
      maxRiskPct: w.maxRiskPct,
      cooldownLocked: w.cooldownLocked,
      agentArmed: w.agentArmed,
      openPositionsCount: openPos.length,
      tradesCount: w.trades.length,
    };
  });

  return {
    activeWorkspaceId: active.id,
    activeWorkspace: active,
    workspaces: summaries,
  };
}

export function getActiveWorkspace(): TradingWorkspace {
  const root = readWorkspacesRoot();
  return root.workspaces.find((w) => w.id === root.activeWorkspaceId) ?? root.workspaces[0];
}

export function switchActiveWorkspace(workspaceId: string): TradingWorkspace {
  const root = readWorkspacesRoot();
  const target = root.workspaces.find((w) => w.id === workspaceId);
  if (!target) {
    throw new Error(`Workspace '${workspaceId}' not found.`);
  }
  root.activeWorkspaceId = target.id;
  writeWorkspacesRoot(root);
  syncActiveWorkspaceJournalToGlobalStore(target);
  return target;
}

export function createWorkspaceAccount(params: {
  name: string;
  accountLabel?: string;
  focusAsset?: string;
  startingCapitalUsd: number;
  maxRiskPct: number;
}): TradingWorkspace {
  const name = params.name.trim();
  if (!name) throw new Error('Workspace name is required.');
  const safeCapital = Math.max(500, Math.min(50_000_000, Number(params.startingCapitalUsd) || 50_000));
  const safeRisk = Math.max(0.1, Math.min(1.0, Number(params.maxRiskPct) || 1.0));
  const slug =
    name
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 24) || 'desk';
  const id = `${slug}-${Date.now().toString(36).slice(-4)}`;

  const ws: TradingWorkspace = {
    id,
    name,
    accountLabel: params.accountLabel?.trim() || 'Isolated Desk Workspace',
    focusAsset: params.focusAsset?.trim() || 'CAPITALCOM:US100',
    startingCapitalUsd: safeCapital,
    maxRiskPct: safeRisk,
    dailyLossLockR: -2.0,
    cooldownLocked: false,
    cooldownReason: null,
    agentArmed: true,
    correlationGuardMode: 'SINGLE_PER_CLUSTER',
    macroBlackoutPauseEnabled: true,
    propRules: defaultPropRulesForWorkspace(id, safeCapital),
    peakEquityUsd: safeCapital,
    brokerGuard: {
      adapter: 'PAPER_ONLY',
      orderRoutingEnabled: true,
      withdrawalsBlocked: true,
      maxRiskPct: safeRisk,
      lockedToPaperOnly: true,
      lastRevokedAtUtc: null,
    },
    readinessChecklist: defaultReadinessChecklist(),
    paperPositions: [],
    trades: [],
    ruleWeights: [],
    createdAtUtc: new Date().toISOString(),
  };

  const root = readWorkspacesRoot();
  root.workspaces.push(ws);
  root.activeWorkspaceId = ws.id;
  writeWorkspacesRoot(root);
  syncActiveWorkspaceJournalToGlobalStore(ws);
  return ws;
}

export function computeWorkspaceCapitalMetrics(ws: TradingWorkspace): {
  startingCapitalUsd: number;
  realizedUsd: number;
  unrealizedUsd: number;
  currentEquityUsd: number;
  openRiskUsd: number;
  openRiskPct: number;
  availableCapitalUsd: number;
  todayRealizedR: number;
  propCompliance: PropComplianceReport;
} {
  const realizedUsd =
    Math.round(
      ws.trades.reduce((sum, t) => sum + ws.startingCapitalUsd * (ws.maxRiskPct / 100) * t.rMultiple, 0) * 100,
    ) / 100;
  const openPos = ws.paperPositions.filter((p) => p.status === 'OPEN');
  const unrealizedUsd = Math.round(openPos.reduce((sum, p) => sum + p.unrealizedUsd, 0) * 100) / 100;
  const currentEquityUsd = Math.round((ws.startingCapitalUsd + realizedUsd + unrealizedUsd) * 100) / 100;
  const openRiskUsd = Math.round(openPos.reduce((sum, p) => sum + (p.beMoved ? 0 : p.riskUsd), 0) * 100) / 100;
  const openRiskPct =
    currentEquityUsd > 0 ? Math.round((openRiskUsd / currentEquityUsd) * 10000) / 100 : 0;
  const availableCapitalUsd = Math.max(0, Math.round((currentEquityUsd - openRiskUsd) * 100) / 100);

  const todayPrefix = new Date().toISOString().slice(0, 10);
  const todayRealizedR =
    Math.round(
      ws.trades
        .filter((t) => t.createdAtUtc.startsWith(todayPrefix))
        .reduce((sum, t) => sum + t.rMultiple, 0) * 100,
    ) / 100;

  const rules = sanitizePropRules(
    ws.propRules,
    defaultPropRulesForWorkspace(ws.id, ws.startingCapitalUsd),
  );
  const propCompliance = evaluatePropCompliance({
    startingCapitalUsd: ws.startingCapitalUsd,
    maxRiskPct: ws.maxRiskPct,
    currentEquityUsd,
    peakEquityUsd: ws.peakEquityUsd,
    trades: ws.trades,
    rules,
  });

  return {
    startingCapitalUsd: ws.startingCapitalUsd,
    realizedUsd,
    unrealizedUsd,
    currentEquityUsd,
    openRiskUsd,
    openRiskPct,
    availableCapitalUsd,
    todayRealizedR,
    propCompliance,
  };
}

export function openPaperPositionInWorkspace(params: {
  workspaceId?: string;
  symbol: string;
  side: 'LONG' | 'SHORT';
  entryPrice: number;
  stopLoss: number;
  tp1: number;
  tp2: number;
  tp3?: number;
  riskPct?: number;
  partialTp1Pct?: number;
  confluenceScore?: number;
  source?: PaperPosition['source'];
  killzone?: string;
  rationale?: string;
}): { position: PaperPosition; workspace: TradingWorkspace } {
  const root = readWorkspacesRoot();
  const ws =
    root.workspaces.find((w) => w.id === (params.workspaceId ?? root.activeWorkspaceId)) ??
    root.workspaces[0];

  if (ws.cooldownLocked) {
    throw new Error(`Trading paused by Session Drawdown Cooldown Lock: ${ws.cooldownReason ?? '-2.0R hit'}`);
  }

  const entry = Number(params.entryPrice);
  const sl = Number(params.stopLoss);
  const tp1 = Number(params.tp1);
  const tp2 = Number(params.tp2);
  const tp3 = Number(params.tp3 ?? tp2);

  if (!Number.isFinite(entry) || !Number.isFinite(sl) || Math.abs(entry - sl) <= 0) {
    throw new Error('Entry price and distinct Stop Loss are required.');
  }

  const capital = computeWorkspaceCapitalMetrics(ws).currentEquityUsd;
  const safeRiskPct = Math.max(0.1, Math.min(ws.maxRiskPct, Number(params.riskPct ?? ws.maxRiskPct)));
  const riskUsd = Math.round(capital * (safeRiskPct / 100) * 100) / 100;
  const stopDist = Math.abs(entry - sl);
  const units = Math.round((riskUsd / stopDist) * 10000) / 10000;
  const safePartialPct =
    typeof params.partialTp1Pct === 'number' && Number.isFinite(params.partialTp1Pct)
      ? Math.max(0, Math.min(80, Math.round(params.partialTp1Pct)))
      : 0;

  const pos: PaperPosition = {
    id: `pos-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 5)}`,
    symbol: params.symbol,
    side: params.side,
    entryPrice: entry,
    stopLoss: sl,
    initialStopLoss: sl,
    tp1: Number.isFinite(tp1) ? tp1 : entry + (params.side === 'LONG' ? stopDist : -stopDist),
    tp2: Number.isFinite(tp2) ? tp2 : entry + (params.side === 'LONG' ? stopDist * 2 : -stopDist * 2),
    tp3: Number.isFinite(tp3) ? tp3 : entry + (params.side === 'LONG' ? stopDist * 3 : -stopDist * 3),
    riskPct: safeRiskPct,
    riskUsd,
    units,
    status: 'OPEN',
    beMoved: false,
    partialTp1Taken: false,
    partialTp1Pct: safePartialPct,
    markPrice: entry,
    unrealizedR: 0,
    unrealizedUsd: 0,
    realizedR: null,
    realizedUsd: null,
    closeReason: null,
    confluenceScore: Number(params.confluenceScore ?? 7),
    source: params.source ?? 'MANUAL',
    killzone: params.killzone ?? 'Active Session',
    rationale: params.rationale?.trim() || 'ICT 2022 + DexterLab paper trade.',
    openedAtUtc: new Date().toISOString(),
    closedAtUtc: null,
  };

  ws.paperPositions.unshift(pos);
  ws.paperPositions = ws.paperPositions.slice(0, 60);
  writeWorkspacesRoot(root);
  return { position: pos, workspace: ws };
}

function getCandleEpochMs(c: Candle): number | null {
  if (typeof c.epochMs === 'number' && Number.isFinite(c.epochMs)) return c.epochMs;
  const parsed = Date.parse(c.timestamp);
  return Number.isFinite(parsed) ? parsed : null;
}

function computeCompositeR(pos: PaperPosition, price: number): number {
  const initialDist = Math.max(Math.abs(pos.entryPrice - pos.initialStopLoss), 1e-9);
  const signed = pos.side === 'LONG' ? price - pos.entryPrice : pos.entryPrice - price;
  const rawR = signed / initialDist;
  const tp1Pct = pos.partialTp1Pct ?? 0;
  if (pos.partialTp1Taken && tp1Pct > 0 && tp1Pct < 100) {
    const f1 = tp1Pct / 100;
    const tp1Signed = pos.side === 'LONG' ? pos.tp1 - pos.entryPrice : pos.entryPrice - pos.tp1;
    const tp1R = tp1Signed / initialDist;
    return Math.round((tp1R * f1 + rawR * (1 - f1)) * 100) / 100;
  }
  return Math.round(rawR * 100) / 100;
}

function finalizePositionClose(
  ws: TradingWorkspace,
  pos: PaperPosition,
  exitPrice: number,
  reason: string,
): { closedTrade: TradeRecord; cooldownTriggered: boolean } {
  const rMultiple = computeCompositeR(pos, exitPrice);
  const realizedUsd = Math.round(pos.riskUsd * rMultiple * 100) / 100;

  pos.status = 'CLOSED';
  pos.markPrice = exitPrice;
  pos.realizedR = rMultiple;
  pos.realizedUsd = realizedUsd;
  pos.unrealizedR = rMultiple;
  pos.unrealizedUsd = realizedUsd;
  pos.closeReason = reason;
  pos.closedAtUtc = new Date().toISOString();

  const processFollowed = pos.confluenceScore >= 6;
  const failureTags: FailureTag[] = [];
  if (rMultiple < 0) {
    failureTags.push(pos.confluenceScore < 6 ? 'WEAK_DISPLACEMENT' : 'SD_PROJECTION_MISANCHORED');
  }

  const closedTrade: TradeRecord = {
    id: `trd-${Date.now().toString(36).slice(-5)}`,
    createdAtUtc: pos.closedAtUtc,
    symbol: pos.symbol,
    sessionKillzone: pos.killzone,
    htfBias: pos.side === 'LONG' ? 'BULLISH' : 'BEARISH',
    ictStages: {
      sweep: true,
      displacement: pos.confluenceScore >= 6,
      mss: pos.confluenceScore >= 6,
      fvgOte: true,
    },
    sdAnchorHigh: Math.max(pos.entryPrice, pos.initialStopLoss),
    sdAnchorLow: Math.min(pos.entryPrice, pos.initialStopLoss),
    sdTargetLevel: `-2.0 SD (${pos.tp2})`,
    entryPrice: pos.entryPrice,
    stopLoss: pos.initialStopLoss,
    takeProfit: pos.tp2,
    actualExit: exitPrice,
    rMultiple,
    processFollowed,
    quadrant: classifyQuadrant(processFollowed, rMultiple),
    failureTags,
    notes: `[Paper Desk Auto-Journal | ${reason}] ${pos.rationale}`,
  };

  ws.trades.unshift(closedTrade);
  const metrics = computeWorkspaceCapitalMetrics(ws);
  ws.peakEquityUsd = Math.max(ws.peakEquityUsd ?? ws.startingCapitalUsd, metrics.propCompliance.peakEquityUsd);

  let cooldownTriggered = false;
  if (metrics.todayRealizedR <= ws.dailyLossLockR && !ws.cooldownLocked) {
    ws.cooldownLocked = true;
    ws.agentArmed = false;
    ws.cooldownReason = `Daily realized drawdown (${metrics.todayRealizedR}R) breached ${ws.dailyLossLockR}R cap.`;
    cooldownTriggered = true;
  } else if (
    metrics.propCompliance.trailingBreached ||
    metrics.propCompliance.maxTotalBreached
  ) {
    ws.cooldownLocked = true;
    ws.agentArmed = false;
    ws.cooldownReason =
      metrics.propCompliance.activeWarnings[0] ?? 'Prop drawdown limit breached.';
    cooldownTriggered = true;
  }

  return { closedTrade, cooldownTriggered };
}

export function closePaperPositionManually(
  positionId: string,
  exitPrice?: number,
  reason = 'Manual Operator Close',
): { workspace: TradingWorkspace; closedPosition: PaperPosition; closedTrade: TradeRecord } {
  const root = readWorkspacesRoot();
  const ws = root.workspaces.find((w) => w.id === root.activeWorkspaceId) ?? root.workspaces[0];
  const pos = ws.paperPositions.find((p) => p.id === positionId && p.status === 'OPEN');
  if (!pos) {
    throw new Error(`Open paper position '${positionId}' not found.`);
  }
  const resolvedExit =
    typeof exitPrice === 'number' && Number.isFinite(exitPrice) && exitPrice > 0
      ? exitPrice
      : pos.markPrice;
  const { closedTrade } = finalizePositionClose(ws, pos, resolvedExit, reason);
  writeWorkspacesRoot(root);
  syncActiveWorkspaceJournalToGlobalStore(ws);
  return { workspace: ws, closedPosition: pos, closedTrade };
}

export type LiveSymbolEvaluationInput =
  | number
  | {
      markPrice: number;
      recentCandles?: Candle[];
    };

export function evaluateAllWorkspacesPaperPositions(
  liveFeedBySymbol: Record<string, LiveSymbolEvaluationInput>,
): {
  closedEvents: Array<{ workspaceName: string; position: PaperPosition; trade: TradeRecord }>;
  beEvents: Array<{ workspaceName: string; position: PaperPosition }>;
  cooldownEvents: Array<{ workspaceName: string; reason: string }>;
} {
  const root = readWorkspacesRoot();
  let dirty = false;
  const closedEvents: Array<{ workspaceName: string; position: PaperPosition; trade: TradeRecord }> = [];
  const beEvents: Array<{ workspaceName: string; position: PaperPosition }> = [];
  const cooldownEvents: Array<{ workspaceName: string; reason: string }> = [];

  for (const ws of root.workspaces) {
    for (const pos of ws.paperPositions) {
      if (pos.status !== 'OPEN') continue;
      const rawFeed = liveFeedBySymbol[pos.symbol];
      if (rawFeed === undefined) continue;

      const livePrice = typeof rawFeed === 'number' ? rawFeed : rawFeed.markPrice;
      const recentCandles = typeof rawFeed === 'number' ? [] : rawFeed.recentCandles ?? [];
      if (!Number.isFinite(livePrice) || livePrice <= 0) continue;

      dirty = true;
      const openedMs = Date.parse(pos.openedAtUtc) || 0;
      const minCandleMs = Math.max(openedMs, pos.lastEvaluatedEpochMs ?? 0);

      const relevantCandles = recentCandles
        .filter((c) => {
          const cMs = getCandleEpochMs(c);
          return cMs === null || cMs >= minCandleMs;
        })
        .sort((a, b) => (getCandleEpochMs(a) ?? 0) - (getCandleEpochMs(b) ?? 0));

      for (const candle of relevantCandles) {
        if (pos.status !== 'OPEN') break;
        const cMs = getCandleEpochMs(candle);
        if (candle.close > 0) {
          pos.markPrice = candle.close;
        }

        // Conservative stop-first intrabar wick check
        const slWicked =
          pos.side === 'LONG' ? candle.low <= pos.stopLoss : candle.high >= pos.stopLoss;
        if (slWicked) {
          const res = finalizePositionClose(
            ws,
            pos,
            pos.stopLoss,
            pos.beMoved
              ? 'Breakeven Shield Triggered (Intrabar Wick)'
              : 'Stop Loss Hit (Intrabar Wick)',
          );
          if (cMs !== null) pos.lastEvaluatedEpochMs = cMs;
          closedEvents.push({ workspaceName: ws.name, position: pos, trade: res.closedTrade });
          if (res.cooldownTriggered && ws.cooldownReason) {
            cooldownEvents.push({ workspaceName: ws.name, reason: ws.cooldownReason });
          }
          break;
        }

        let justMovedToBe = false;
        const tp1Wicked =
          pos.side === 'LONG' ? candle.high >= pos.tp1 : candle.low <= pos.tp1;
        if (tp1Wicked && !pos.beMoved) {
          pos.beMoved = true;
          pos.stopLoss = pos.entryPrice;
          if (pos.partialTp1Pct && pos.partialTp1Pct > 0) {
            pos.partialTp1Taken = true;
          }
          justMovedToBe = true;
          beEvents.push({ workspaceName: ws.name, position: pos });
        }

        const tp2Wicked =
          pos.side === 'LONG' ? candle.high >= pos.tp2 : candle.low <= pos.tp2;
        if (!justMovedToBe && tp2Wicked) {
          const res = finalizePositionClose(
            ws,
            pos,
            pos.tp2,
            'TP2 (-2.0 SD Target Hit · Intrabar Wick)',
          );
          if (cMs !== null) pos.lastEvaluatedEpochMs = cMs;
          closedEvents.push({ workspaceName: ws.name, position: pos, trade: res.closedTrade });
          break;
        }

        if (cMs !== null) {
          pos.lastEvaluatedEpochMs = cMs;
        }
      }

      if (pos.status !== 'OPEN') continue;

      pos.markPrice = livePrice;
      pos.unrealizedR = computeCompositeR(pos, livePrice);
      pos.unrealizedUsd = Math.round(pos.riskUsd * pos.unrealizedR * 100) / 100;

      // Conservative stop-first mark check
      const slHit = pos.side === 'LONG' ? livePrice <= pos.stopLoss : livePrice >= pos.stopLoss;
      if (slHit) {
        const res = finalizePositionClose(
          ws,
          pos,
          pos.stopLoss,
          pos.beMoved ? 'Breakeven Shield Triggered' : 'Stop Loss Hit',
        );
        closedEvents.push({ workspaceName: ws.name, position: pos, trade: res.closedTrade });
        if (res.cooldownTriggered && ws.cooldownReason) {
          cooldownEvents.push({ workspaceName: ws.name, reason: ws.cooldownReason });
        }
        continue;
      }

      let justMovedToBeMark = false;
      const tp1Hit = pos.side === 'LONG' ? livePrice >= pos.tp1 : livePrice <= pos.tp1;
      if (tp1Hit && !pos.beMoved) {
        pos.beMoved = true;
        pos.stopLoss = pos.entryPrice;
        if (pos.partialTp1Pct && pos.partialTp1Pct > 0) {
          pos.partialTp1Taken = true;
        }
        justMovedToBeMark = true;
        beEvents.push({ workspaceName: ws.name, position: pos });
      }

      const tp2Hit = pos.side === 'LONG' ? livePrice >= pos.tp2 : livePrice <= pos.tp2;
      if (!justMovedToBeMark && tp2Hit) {
        const res = finalizePositionClose(ws, pos, pos.tp2, 'TP2 (-2.0 SD Target Hit)');
        closedEvents.push({ workspaceName: ws.name, position: pos, trade: res.closedTrade });
      }
    }
  }

  if (dirty) {
    writeWorkspacesRoot(root);
    const active = root.workspaces.find((w) => w.id === root.activeWorkspaceId) ?? root.workspaces[0];
    syncActiveWorkspaceJournalToGlobalStore(active);
  }

  return { closedEvents, beEvents, cooldownEvents };
}

export function updateWorkspaceQuantGuardSettings(params: {
  correlationGuardMode?: CorrelationGuardMode;
  macroBlackoutPauseEnabled?: boolean;
}): TradingWorkspace {
  const root = readWorkspacesRoot();
  const ws = root.workspaces.find((w) => w.id === root.activeWorkspaceId) ?? root.workspaces[0];
  if (params.correlationGuardMode === 'SINGLE_PER_CLUSTER' || params.correlationGuardMode === 'SPLIT_RISK') {
    ws.correlationGuardMode = params.correlationGuardMode;
  }
  if (typeof params.macroBlackoutPauseEnabled === 'boolean') {
    ws.macroBlackoutPauseEnabled = params.macroBlackoutPauseEnabled;
  }
  writeWorkspacesRoot(root);
  return ws;
}

export function updateWorkspacePropRules(params: {
  presetId?: PropChallengePresetId;
  rules?: Partial<PropEvaluationRules>;
}): TradingWorkspace {
  const root = readWorkspacesRoot();
  const ws = root.workspaces.find((w) => w.id === root.activeWorkspaceId) ?? root.workspaces[0];
  const fallback = sanitizePropRules(
    ws.propRules,
    defaultPropRulesForWorkspace(ws.id, ws.startingCapitalUsd),
  );

  if (params.presetId && params.presetId !== 'CUSTOM') {
    const preset = PROP_CHALLENGE_PRESETS.find((p) => p.id === params.presetId);
    if (preset) {
      ws.propRules = sanitizePropRules(params.rules, preset.rules);
      writeWorkspacesRoot(root);
      return ws;
    }
  }

  ws.propRules = sanitizePropRules(params.rules, fallback);
  writeWorkspacesRoot(root);
  return ws;
}

export function evaluateWorkspacePropEntryGate(params: {
  ws: TradingWorkspace;
  symbol: string;
  inNewsBlackout?: boolean;
  newsReason?: string;
}): { allowed: boolean; reasons: string[]; warnings: string[]; report: PropComplianceReport } {
  const metrics = computeWorkspaceCapitalMetrics(params.ws);
  const rules = sanitizePropRules(
    params.ws.propRules,
    defaultPropRulesForWorkspace(params.ws.id, params.ws.startingCapitalUsd),
  );
  const gate = evaluatePropEntryGate({
    report: metrics.propCompliance,
    rules,
    symbol: params.symbol,
    inNewsBlackout: params.inNewsBlackout,
    newsReason: params.newsReason,
  });
  return { ...gate, report: metrics.propCompliance };
}

export function setWorkspaceAgentPauseOrCooldown(params: {
  agentArmed?: boolean;
  resetCooldown?: boolean;
}): TradingWorkspace {
  const root = readWorkspacesRoot();
  const ws = root.workspaces.find((w) => w.id === root.activeWorkspaceId) ?? root.workspaces[0];
  if (params.resetCooldown) {
    ws.cooldownLocked = false;
    ws.cooldownReason = null;
  }
  if (typeof params.agentArmed === 'boolean') {
    if (params.agentArmed && ws.cooldownLocked) {
      throw new Error('Cannot arm autonomous trading while Session Drawdown Cooldown Lock is engaged.');
    }
    ws.agentArmed = params.agentArmed;
  }
  writeWorkspacesRoot(root);
  return ws;
}

export function updateWorkspaceBrokerGuard(params: {
  adapter?: BrokerAdapterId;
  orderRoutingEnabled?: boolean;
  maxRiskPct?: number;
  lockToPaperOnly?: boolean;
}): TradingWorkspace {
  const root = readWorkspacesRoot();
  const ws = root.workspaces.find((w) => w.id === root.activeWorkspaceId) ?? root.workspaces[0];

  if (params.lockToPaperOnly) {
    ws.brokerGuard.adapter = 'PAPER_ONLY';
    ws.brokerGuard.lockedToPaperOnly = true;
    ws.brokerGuard.orderRoutingEnabled = false;
    ws.brokerGuard.lastRevokedAtUtc = new Date().toISOString();
    ws.agentArmed = false;
  } else {
    if (params.adapter) {
      ws.brokerGuard.adapter = params.adapter;
      ws.brokerGuard.lockedToPaperOnly = params.adapter === 'PAPER_ONLY';
    }
    if (typeof params.orderRoutingEnabled === 'boolean') {
      ws.brokerGuard.orderRoutingEnabled = params.orderRoutingEnabled;
    }
    if (typeof params.maxRiskPct === 'number' && Number.isFinite(params.maxRiskPct)) {
      const clamped = Math.max(0.1, Math.min(1.0, params.maxRiskPct));
      ws.maxRiskPct = clamped;
      ws.brokerGuard.maxRiskPct = clamped;
    }
  }
  ws.brokerGuard.withdrawalsBlocked = true; // Non-custodial hard invariant
  writeWorkspacesRoot(root);
  return ws;
}

export function attachBrokerExecutionToPosition(
  workspaceId: string,
  positionId: string,
  execution: NonNullable<PaperPosition['brokerExecution']>,
): TradingWorkspace {
  const root = readWorkspacesRoot();
  const ws = root.workspaces.find((w) => w.id === workspaceId) ?? root.workspaces[0];
  const pos = ws.paperPositions.find((p) => p.id === positionId);
  if (pos) {
    pos.brokerExecution = execution;
    writeWorkspacesRoot(root);
  }
  return ws;
}

export function getBrokerAdapterEnvStatus(): Array<{
  adapter: BrokerAdapterId;
  label: string;
  configuredOnServer: boolean;
  detail: string;
}> {
  const hasDeriv = Boolean(process.env.DERIV_API_TOKEN?.trim());
  const hasMetaApi = Boolean(process.env.METAAPI_TOKEN?.trim() && process.env.METAAPI_ACCOUNT_ID?.trim());
  return [
    {
      adapter: 'PAPER_ONLY',
      label: 'JARVIS Paper Execution Ledger',
      configuredOnServer: true,
      detail: 'Simulated zero-custody ledger running against real market OHLCV feeds.',
    },
    {
      adapter: 'DERIV_WS',
      label: 'Deriv WebSocket API (V75 / Synthetics)',
      configuredOnServer: hasDeriv,
      detail: hasDeriv
        ? 'DERIV_API_TOKEN detected server-side (trade-only scope & hard SL enforced).'
        : 'Server env DERIV_API_TOKEN not set — running Paper Ledger fallback.',
    },
    {
      adapter: 'METAAPI_MT5',
      label: 'MetaApi / MT5 Cloud Bridge',
      configuredOnServer: hasMetaApi,
      detail: hasMetaApi
        ? 'METAAPI_TOKEN & METAAPI_ACCOUNT_ID detected server-side.'
        : 'Server env METAAPI_TOKEN + METAAPI_ACCOUNT_ID required for live MT5 bridge — running Paper Ledger fallback.',
    },
    {
      adapter: 'TRADOVATE',
      label: 'Tradovate Futures Execution',
      configuredOnServer: Boolean(process.env.TRADOVATE_API_KEY?.trim()),
      detail: process.env.TRADOVATE_API_KEY?.trim()
        ? 'TRADOVATE_API_KEY detected server-side.'
        : 'Server env TRADOVATE_API_KEY not set — running Paper Ledger fallback.',
    },
  ];
}

export function updateWorkspaceReadinessStep(params: {
  stepId?: ReadinessStepState['id'];
  checked?: boolean;
  autoVerifyAll?: boolean;
}): TradingWorkspace {
  const root = readWorkspacesRoot();
  const ws = root.workspaces.find((w) => w.id === root.activeWorkspaceId) ?? root.workspaces[0];
  const now = new Date().toISOString();

  if (params.autoVerifyAll) {
    ws.readinessChecklist = ws.readinessChecklist.map((step) => ({
      ...step,
      checked: true,
      checkedAtUtc: now,
    }));
  } else if (params.stepId) {
    ws.readinessChecklist = ws.readinessChecklist.map((step) => {
      if (step.id !== params.stepId) return step;
      const nextChecked = typeof params.checked === 'boolean' ? params.checked : !step.checked;
      return {
        ...step,
        checked: nextChecked,
        checkedAtUtc: nextChecked ? now : null,
      };
    });
  }

  writeWorkspacesRoot(root);
  return ws;
}

export function addTradeToActiveWorkspace(input: {
  symbol: string;
  sessionKillzone: string;
  htfBias: 'BULLISH' | 'BEARISH';
  ictStages: { sweep: boolean; displacement: boolean; mss: boolean; fvgOte: boolean };
  sdAnchorHigh: number;
  sdAnchorLow: number;
  sdTargetLevel: string;
  entryPrice: number;
  stopLoss: number;
  takeProfit: number;
  actualExit: number;
  rMultiple: number;
  processFollowed: boolean;
  failureTags: FailureTag[];
  notes: string;
}) {
  const root = readWorkspacesRoot();
  const ws = root.workspaces.find((w) => w.id === root.activeWorkspaceId) ?? root.workspaces[0];
  const quadrant = classifyQuadrant(input.processFollowed, input.rMultiple);
  const trade: TradeRecord = {
    id: `trd-${Date.now().toString(36).slice(-5)}`,
    createdAtUtc: new Date().toISOString(),
    ...input,
    quadrant,
  };
  ws.trades.unshift(trade);
  writeWorkspacesRoot(root);
  syncActiveWorkspaceJournalToGlobalStore(ws);
  return {
    trade,
    trades: ws.trades,
    ruleWeights: ws.ruleWeights,
    stats: computeJournalStats(ws.trades),
  };
}

export function applyRuleWeightToActiveWorkspace(params: {
  ruleKey: string;
  proposedDelta: number;
  evidenceSampleCount: number;
  minSamplesRequired: number;
  rationale: string;
}) {
  const root = readWorkspacesRoot();
  const ws = root.workspaces.find((w) => w.id === root.activeWorkspaceId) ?? root.workspaces[0];
  const existing = ws.ruleWeights.find((r) => r.ruleKey === params.ruleKey);
  const currentWeight = existing?.weight ?? 1.0;

  const updatedRule = evaluateWeightUpdateGate({
    ruleKey: params.ruleKey,
    currentWeight,
    proposedDelta: params.proposedDelta,
    evidenceSampleCount: params.evidenceSampleCount,
    minSamplesRequired: params.minSamplesRequired,
    rationale: params.rationale,
  });

  if (existing) {
    const idx = ws.ruleWeights.indexOf(existing);
    ws.ruleWeights[idx] = updatedRule;
  } else {
    ws.ruleWeights.push(updatedRule);
  }

  writeWorkspacesRoot(root);
  syncActiveWorkspaceJournalToGlobalStore(ws);
  return { updatedRule, ruleWeights: ws.ruleWeights };
}

export function mergeEpochRuleWeightsIntoActiveWorkspace(proposed: RuleWeightRecord[]): RuleWeightRecord[] {
  const root = readWorkspacesRoot();
  const ws = root.workspaces.find((w) => w.id === root.activeWorkspaceId) ?? root.workspaces[0];
  for (const cand of proposed) {
    const idx = ws.ruleWeights.findIndex((r) => r.ruleKey === cand.ruleKey);
    if (idx >= 0) {
      ws.ruleWeights[idx] = cand;
    } else {
      ws.ruleWeights.push(cand);
    }
  }
  writeWorkspacesRoot(root);
  syncActiveWorkspaceJournalToGlobalStore(ws);
  return ws.ruleWeights;
}
