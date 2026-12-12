import { AlertTriangle, ArrowUpRight, CheckCircle2, Clock, GitCompareArrows, Lock, ShieldAlert } from 'lucide-react';
import { CrossModelReconciliation } from '../lib/modelReconciler';

export interface ReconciliationStagingGateProps {
  canStage: boolean;
  lockedByConflict: boolean;
  lockedByStandby: boolean;
  macroInBlackout: boolean;
  macroReason?: string | null;
  side: 'LONG' | 'SHORT' | null;
  entry: number | null;
  stopLoss: number | null;
  tp1: number | null;
  tp2: number | null;
  units: number | null;
  suggestedRiskPct: number;
  halfRiskMode: boolean;
  staging: boolean;
  feedback: string | null;
  onStage: (opts?: { overrideMacroBlackout?: boolean }) => void;
}

interface ReconciliationCardProps {
  reconciliation: CrossModelReconciliation;
  compact?: boolean;
  stagingGate?: ReconciliationStagingGateProps | null;
}

export function ReconciliationCard({
  reconciliation,
  compact = false,
  stagingGate = null,
}: ReconciliationCardProps) {
  const isConflict = reconciliation.status === 'TIMEFRAME_CONFLICT_STANDBY';
  const isAligned = reconciliation.status === 'ALIGNED_EXECUTION';

  const frameClass = isConflict
    ? 'border-amber-500/45 bg-amber-500/[0.08]'
    : isAligned
      ? 'border-emerald-500/45 bg-emerald-500/[0.08]'
      : 'border-sky-500/35 bg-sky-500/[0.06]';

  const titleClass = isConflict
    ? 'text-amber-700 dark:text-amber-300'
    : isAligned
      ? 'text-[#2A8556] dark:text-[#5DBE8A]'
      : 'text-sky-700 dark:text-sky-300';

  const Icon = isConflict ? AlertTriangle : isAligned ? CheckCircle2 : Clock;

  return (
    <section
      data-testid={compact ? 'dexter-reconciliation-strip' : 'cross-model-reconciliation-card'}
      className={`rounded-2xl border p-4 space-y-3 ${frameClass}`}
    >
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="flex items-start gap-2.5 min-w-0">
          <Icon className={`w-4 h-4 mt-0.5 shrink-0 ${titleClass}`} aria-hidden="true" />
          <div>
            <div className="flex items-center gap-2 text-[10px] font-mono uppercase tracking-wider text-[#646D67] dark:text-[#8E9892]">
              <GitCompareArrows className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Section 10 ↔ 5M DexterLab Cross-Model Gate</span>
            </div>
            <h5 className={`font-display text-sm font-semibold mt-0.5 ${titleClass}`}>
              {reconciliation.headline}
            </h5>
          </div>
        </div>

        <span
          className={`px-2.5 py-0.5 rounded-lg border font-mono text-[11px] font-semibold shrink-0 ${
            isConflict
              ? 'border-amber-500/40 bg-amber-500/15 text-amber-800 dark:text-amber-200'
              : isAligned
                ? 'border-emerald-500/40 bg-emerald-500/15 text-[#2A8556] dark:text-emerald-200'
                : 'border-sky-500/35 bg-sky-500/10 text-sky-700 dark:text-sky-200'
          }`}
        >
          {reconciliation.effectiveAction}
        </span>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5 text-xs font-mono tabular-nums">
        <div className="ac-surface-muted rounded-xl px-3 py-2">
          <div className="text-[10px] uppercase tracking-wider text-[#646D67] dark:text-[#8E9892]">
            Section 10 (AI Multi-TF / LTF Synthesis)
          </div>
          <div className="text-[#161B18] dark:text-[#E8ECE9] mt-0.5">{reconciliation.section10Summary}</div>
        </div>
        <div className="ac-surface-muted rounded-xl px-3 py-2">
          <div className="text-[10px] uppercase tracking-wider text-[#646D67] dark:text-[#8E9892]">
            ICT 2022 + DexterLab (5M Quantitative Engine)
          </div>
          <div className="text-[#161B18] dark:text-[#E8ECE9] mt-0.5">{reconciliation.dexterSummary}</div>
        </div>
      </div>

      <p className="text-xs text-[#161B18] dark:text-[#E8ECE9] leading-relaxed">
        {reconciliation.acknowledgmentNote}
      </p>

      {!compact && (
        <div className="space-y-1.5 pt-1 border-t border-black/[0.08] dark:border-white/[0.08]">
          <div className="text-[10px] font-mono uppercase tracking-wider text-[#646D67] dark:text-[#8E9892]">
            Conditional Trading Rules
          </div>
          <ul className="space-y-1 text-xs text-[#353C38] dark:text-[#CBD3CE]">
            {reconciliation.conditionalTriggers.map((rule, idx) => (
              <li key={idx} className="flex items-start gap-2 leading-relaxed">
                <span className="font-mono text-[11px] text-teal-700 dark:text-cyan-300 shrink-0">
                  {idx + 1}.
                </span>
                <span>{rule}</span>
              </li>
            ))}
          </ul>
          <div className="text-[11px] font-mono text-[#646D67] dark:text-[#8E9892] pt-1">
            {reconciliation.sharedInvalidationNote}
          </div>
        </div>
      )}

      {compact && reconciliation.conditionalTriggers[0] && (
        <div className="text-[11px] text-[#353C38] dark:text-[#CBD3CE] leading-relaxed border-t border-black/[0.07] dark:border-white/[0.07] pt-2">
          <span className="font-mono font-semibold text-teal-700 dark:text-cyan-300 mr-1.5">Rule:</span>
          {reconciliation.conditionalTriggers[0]}
        </div>
      )}

      {stagingGate && (
        <div
          data-testid="reconciliation-stage-bar"
          className="pt-2.5 border-t border-black/[0.08] dark:border-white/[0.08] space-y-2 text-xs font-mono tabular-nums"
        >
          {stagingGate.entry !== null && stagingGate.stopLoss !== null && stagingGate.side && (
            <div className="ac-surface-muted rounded-xl px-3 py-2 flex flex-wrap items-center justify-between gap-2 text-[11px]">
              <div className="flex flex-wrap items-center gap-2 text-[#161B18] dark:text-[#E8ECE9]">
                <span className={stagingGate.side === 'LONG' ? 'text-[#2A8556] dark:text-[#5DBE8A] font-semibold' : 'text-rose-500 font-semibold'}>
                  {stagingGate.side}
                </span>
                <span>Entry {stagingGate.entry}</span>
                <span className="text-[#646D67] dark:text-[#8E9892]">·</span>
                <span>SL {stagingGate.stopLoss}</span>
                {stagingGate.tp1 !== null && (
                  <>
                    <span className="text-[#646D67] dark:text-[#8E9892]">·</span>
                    <span>TP1 {stagingGate.tp1}</span>
                  </>
                )}
                {stagingGate.tp2 !== null && (
                  <>
                    <span className="text-[#646D67] dark:text-[#8E9892]">·</span>
                    <span>TP2 {stagingGate.tp2}</span>
                  </>
                )}
              </div>
              <div className="text-[#646D67] dark:text-[#8E9892]">
                {stagingGate.units !== null ? `${stagingGate.units} units · ` : ''}
                {stagingGate.suggestedRiskPct.toFixed(2)}% Risk
                {stagingGate.halfRiskMode ? ' (Half-Risk Pending)' : ' (Aligned)'}
              </div>
            </div>
          )}

          {stagingGate.macroInBlackout && (
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-rose-500/35 bg-rose-500/10 px-3 py-2 text-[11px] text-rose-700 dark:text-rose-200">
              <span className="inline-flex items-center gap-1.5">
                <ShieldAlert className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                {stagingGate.macroReason ?? 'High-impact red-folder macro blackout active.'}
              </span>
              {!stagingGate.lockedByConflict && !stagingGate.lockedByStandby && stagingGate.canStage && (
                <button
                  type="button"
                  disabled={stagingGate.staging}
                  onClick={() => stagingGate.onStage({ overrideMacroBlackout: true })}
                  className="px-2.5 py-1 rounded-lg border border-rose-500/40 bg-rose-500/15 hover:bg-rose-500/25 font-semibold cursor-pointer"
                >
                  Override Blackout
                </button>
              )}
            </div>
          )}

          <div className="flex flex-wrap items-center justify-between gap-2">
            <button
              type="button"
              data-testid="stage-reconciled-paper-btn"
              disabled={
                stagingGate.staging ||
                stagingGate.lockedByConflict ||
                stagingGate.lockedByStandby ||
                stagingGate.macroInBlackout ||
                !stagingGate.canStage
              }
              onClick={() => stagingGate.onStage()}
              className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-medium transition-colors cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed ${
                stagingGate.lockedByConflict
                  ? 'border border-amber-500/40 bg-amber-500/15 text-amber-800 dark:text-amber-200'
                  : 'ac-primary-btn'
              }`}
            >
              {stagingGate.lockedByConflict || stagingGate.lockedByStandby || stagingGate.macroInBlackout ? (
                <Lock className="w-3.5 h-3.5" aria-hidden="true" />
              ) : (
                <ArrowUpRight className="w-3.5 h-3.5" aria-hidden="true" />
              )}
              {stagingGate.staging
                ? 'Staging to Paper Desk...'
                : stagingGate.lockedByConflict
                  ? 'Execution Locked · TIMEFRAME_CONFLICT (NO_TRADE_WAIT)'
                  : stagingGate.macroInBlackout
                    ? 'Paused · Red-Folder News Blackout'
                    : stagingGate.lockedByStandby || !stagingGate.canStage
                      ? 'Standby · Awaiting Confirmed Entry & SL'
                      : stagingGate.halfRiskMode
                        ? `Stage Pending Setup to Paper Desk (${stagingGate.suggestedRiskPct.toFixed(2)}% Half-Risk)`
                        : `1-Click Stage to Paper Desk (${stagingGate.suggestedRiskPct.toFixed(2)}% Risk)`}
            </button>

            {stagingGate.feedback && (
              <span role="status" className="text-[11px] text-[#2A8556] dark:text-[#5DBE8A]">
                {stagingGate.feedback}
              </span>
            )}
          </div>
        </div>
      )}
    </section>
  );
}
