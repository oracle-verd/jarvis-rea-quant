import {
  isDerivSyntheticSymbol,
  isWeltradeSymbol,
  normalizeTradingViewSymbol,
} from './ictDexter.ts';
import { type MacroBlackoutAssessment } from './macroCalendar.ts';
import { type CrossModelReconciliation } from './modelReconciler.ts';

export type CorrelationClusterId =
  | 'USD_INDICES'
  | 'EUR_GBP_FX'
  | 'METALS_DOLLAR'
  | 'CRYPTO'
  | 'DERIV_SYNTHETICS'
  | 'WELTRADE_SYNTHETICS'
  | 'OTHER';

export type CorrelationGuardMode = 'SINGLE_PER_CLUSTER' | 'SPLIT_RISK';

export interface OpenClusterPositionRef {
  id: string;
  symbol: string;
  side: 'LONG' | 'SHORT';
  riskPct: number;
  beMoved?: boolean;
}

export interface CorrelatedExposureCheck {
  cluster: CorrelationClusterId;
  allowed: boolean;
  adjustedRiskPct: number;
  conflictingPositions: OpenClusterPositionRef[];
  reason: string;
}

export interface AutonomousCandidateGateResult {
  allowed: boolean;
  adjustedRiskPct: number;
  clusterCheck: CorrelatedExposureCheck;
  blockedBy: Array<'CORRELATION_CLUSTER' | 'MACRO_BLACKOUT' | 'MODEL_CONFLICT' | 'DUPLICATE_SYMBOL'>;
  summary: string;
}

export function getCorrelationCluster(rawSymbol: string): CorrelationClusterId {
  const sym = normalizeTradingViewSymbol(rawSymbol);
  if (isDerivSyntheticSymbol(sym)) return 'DERIV_SYNTHETICS';
  if (isWeltradeSymbol(sym)) return 'WELTRADE_SYNTHETICS';

  const short = (sym.split(':')[1] ?? sym).toUpperCase();
  if (
    short.includes('US100') ||
    short.includes('US500') ||
    short.includes('US30') ||
    short.includes('NAS100') ||
    short.includes('SPX') ||
    short.includes('NDX') ||
    short.includes('QQQ') ||
    short.includes('SPY')
  ) {
    return 'USD_INDICES';
  }
  if (
    short.includes('EURUSD') ||
    short.includes('GBPUSD') ||
    short.includes('EURGBP') ||
    short.includes('DXY')
  ) {
    return 'EUR_GBP_FX';
  }
  if (short.includes('XAU') || short.includes('XAG') || short.includes('GOLD') || short.includes('SILVER')) {
    return 'METALS_DOLLAR';
  }
  if (short.includes('BTC') || short.includes('ETH') || short.includes('SOL')) {
    return 'CRYPTO';
  }
  return 'OTHER';
}

export function evaluateCorrelatedExposure(params: {
  candidateSymbol: string;
  candidateSide: 'LONG' | 'SHORT';
  openPositions: OpenClusterPositionRef[];
  maxRiskPct: number;
  mode?: CorrelationGuardMode;
}): CorrelatedExposureCheck {
  const candidateSymbol = normalizeTradingViewSymbol(params.candidateSymbol);
  const cluster = getCorrelationCluster(candidateSymbol);
  const mode = params.mode ?? 'SINGLE_PER_CLUSTER';
  const maxRisk = Math.max(0.1, Math.min(1.0, params.maxRiskPct || 1.0));

  const sameClusterActive = params.openPositions.filter((pos) => {
    const posCluster = getCorrelationCluster(pos.symbol);
    return posCluster === cluster && !pos.beMoved;
  });

  if (sameClusterActive.length === 0) {
    return {
      cluster,
      allowed: true,
      adjustedRiskPct: maxRisk,
      conflictingPositions: [],
      reason: `Cluster ${cluster} has 0% active risk deployed.`,
    };
  }

  const activeClusterRisk = sameClusterActive.reduce((sum, p) => sum + (p.riskPct || 0), 0);
  const openLabels = sameClusterActive.map((p) => `${p.symbol} ${p.side}`).join(', ');

  if (mode === 'SINGLE_PER_CLUSTER') {
    return {
      cluster,
      allowed: false,
      adjustedRiskPct: 0,
      conflictingPositions: sameClusterActive,
      reason: `Blocked by ${cluster} correlation guard: active risk already open on ${openLabels} (${activeClusterRisk.toFixed(2)}%).`,
    };
  }

  // SPLIT_RISK mode caps total cluster exposure at maxRiskPct (max 2 cluster trades)
  const remainingRisk = Math.round((maxRisk - activeClusterRisk) * 100) / 100;
  if (sameClusterActive.length >= 2 || remainingRisk < 0.25) {
    return {
      cluster,
      allowed: false,
      adjustedRiskPct: 0,
      conflictingPositions: sameClusterActive,
      reason: `Cluster ${cluster} risk budget saturated (${activeClusterRisk.toFixed(2)}% / ${maxRisk.toFixed(2)}% across ${openLabels}).`,
    };
  }

  const splitRisk = Math.min(remainingRisk, Math.round((maxRisk / 2) * 100) / 100);
  return {
    cluster,
    allowed: true,
    adjustedRiskPct: Math.max(0.1, splitRisk),
    conflictingPositions: sameClusterActive,
    reason: `Cluster ${cluster} split-risk active: capped at ${splitRisk.toFixed(2)}% alongside ${openLabels}.`,
  };
}

export function evaluateAutonomousCandidateGate(params: {
  candidateSymbol: string;
  candidateSide: 'LONG' | 'SHORT';
  openPositions: OpenClusterPositionRef[];
  maxRiskPct: number;
  correlationMode?: CorrelationGuardMode;
  macroBlackout?: MacroBlackoutAssessment | null;
  macroPauseEnabled?: boolean;
  reconciliation?: CrossModelReconciliation | null;
}): AutonomousCandidateGateResult {
  const sym = normalizeTradingViewSymbol(params.candidateSymbol);
  const blockedBy: AutonomousCandidateGateResult['blockedBy'] = [];
  const notes: string[] = [];

  if (params.openPositions.some((p) => normalizeTradingViewSymbol(p.symbol) === sym)) {
    blockedBy.push('DUPLICATE_SYMBOL');
    notes.push(`Position already open on ${sym}.`);
  }

  const clusterCheck = evaluateCorrelatedExposure({
    candidateSymbol: sym,
    candidateSide: params.candidateSide,
    openPositions: params.openPositions,
    maxRiskPct: params.maxRiskPct,
    mode: params.correlationMode ?? 'SINGLE_PER_CLUSTER',
  });
  if (!clusterCheck.allowed) {
    blockedBy.push('CORRELATION_CLUSTER');
    notes.push(clusterCheck.reason);
  }

  if (params.macroPauseEnabled !== false && params.macroBlackout?.inBlackout) {
    blockedBy.push('MACRO_BLACKOUT');
    notes.push(params.macroBlackout.reason);
  }

  if (params.reconciliation?.status === 'TIMEFRAME_CONFLICT_STANDBY') {
    blockedBy.push('MODEL_CONFLICT');
    notes.push(params.reconciliation.headline);
  }

  const allowed = blockedBy.length === 0;
  return {
    allowed,
    adjustedRiskPct: allowed ? clusterCheck.adjustedRiskPct : 0,
    clusterCheck,
    blockedBy,
    summary: allowed
      ? `Cleared (${clusterCheck.cluster}, ${clusterCheck.adjustedRiskPct.toFixed(2)}% risk).`
      : notes.join(' | '),
  };
}
