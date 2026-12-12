import {
  AlertTriangle,
  ArrowUpRight,
  CheckCircle2,
  Clock,
  Layers,
  Lock,
  ShieldAlert,
  ShieldCheck,
  Target,
} from 'lucide-react';
import { type FinalUnifiedTradeReport, type UnifiedEngineVote } from '../lib/unifiedIctSynthesis';

interface FinalUnifiedReportCardProps {
  report: FinalUnifiedTradeReport;
  compact?: boolean;
  macroInBlackout?: boolean;
  macroReason?: string | null;
  staging?: boolean;
  stageFeedback?: string | null;
  onStageTrade?: (report: FinalUnifiedTradeReport, opts?: { overrideMacroBlackout?: boolean }) => void;
}

function getVerdictTheme(verdict: FinalUnifiedTradeReport['actionVerdict']) {
  switch (verdict) {
    case 'EXECUTE BUY':
    case 'BUY LIMIT AT POI':
      return {
        frame: 'border-emerald-500/45 bg-emerald-500/[0.06]',
        badge: 'bg-emerald-500/15 text-[#2A8556] dark:text-emerald-300 border-emerald-500/45',
        accent: 'text-[#2A8556] dark:text-[#5DBE8A]',
        icon: CheckCircle2,
      };
    case 'EXECUTE SELL':
    case 'SELL LIMIT AT POI':
      return {
        frame: 'border-rose-500/45 bg-rose-500/[0.06]',
        badge: 'bg-rose-500/15 text-rose-700 dark:text-rose-300 border-rose-500/45',
        accent: 'text-rose-600 dark:text-rose-300',
        icon: Target,
      };
    case 'CONDITIONAL TRIGGER':
      return {
        frame: 'border-sky-500/40 bg-sky-500/[0.06]',
        badge: 'bg-sky-500/15 text-sky-700 dark:text-sky-200 border-sky-500/45',
        accent: 'text-sky-700 dark:text-sky-300',
        icon: Clock,
      };
    default:
      return {
        frame: 'border-amber-500/40 bg-amber-500/[0.06]',
        badge: 'bg-amber-500/15 text-amber-800 dark:text-amber-200 border-amber-500/45',
        accent: 'text-amber-700 dark:text-amber-300',
        icon: AlertTriangle,
      };
  }
}

function getVotePillClass(status: UnifiedEngineVote['status']): string {
  switch (status) {
    case 'ALIGNED':
      return 'bg-emerald-500/15 text-[#2A8556] dark:text-emerald-300 border-emerald-500/35';
    case 'PENDING':
      return 'bg-sky-500/12 text-sky-700 dark:text-sky-200 border-sky-500/35';
    case 'CAUTION':
      return 'bg-amber-500/12 text-amber-800 dark:text-amber-200 border-amber-500/35';
    case 'CONFLICT':
      return 'bg-rose-500/15 text-rose-700 dark:text-rose-300 border-rose-500/40';
  }
}

export function FinalUnifiedReportCard({
  report,
  compact = false,
  macroInBlackout = false,
  macroReason = null,
  staging = false,
  stageFeedback = null,
  onStageTrade,
}: FinalUnifiedReportCardProps) {
  const theme = getVerdictTheme(report.actionVerdict);
  const VerdictIcon = theme.icon;

  return (
    <section
      data-testid="final-unified-report-card"
      className={`rounded-2xl border p-4 md:p-5 space-y-4 ${theme.frame}`}
    >
      {/* Top Executive Verdict Header */}
      <div className="flex flex-wrap items-start justify-between gap-3 pb-3 border-b border-black/[0.08] dark:border-white/[0.08]">
        <div className="space-y-1 min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2 text-[11px] font-mono uppercase tracking-wider text-[#646D67] dark:text-[#8E9892]">
            <ShieldCheck className="w-3.5 h-3.5 text-[#2A8556] dark:text-[#5DBE8A]" aria-hidden="true" />
            <span>Final Unified ICT + DexterLab Execution Playbook</span>
            <span aria-hidden="true">·</span>
            <span className="text-[#161B18] dark:text-[#E8ECE9] font-semibold">{report.symbol}</span>
            {report.livePrice !== null && (
              <>
                <span aria-hidden="true">·</span>
                <span className="tabular-nums text-teal-700 dark:text-cyan-300">Spot {report.livePrice}</span>
              </>
            )}
          </div>
          <h4 className="font-display text-base md:text-lg font-semibold text-[#161B18] dark:text-[#E8ECE9] leading-snug">
            {report.executiveVerdictLine}
          </h4>
          <p className="text-[11px] font-mono text-[#646D67] dark:text-[#8E9892]">
            Model: <span className="text-[#161B18] dark:text-[#E8ECE9]">{report.selectedEntryModel}</span> ·{' '}
            {report.killzoneAndIpdaSummary}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <span
            data-testid="unified-action-verdict-badge"
            className={`inline-flex items-center gap-1.5 px-3 py-1 rounded-xl border font-mono text-xs font-semibold ${theme.badge}`}
          >
            <VerdictIcon className="w-3.5 h-3.5" aria-hidden="true" />
            {report.actionVerdict}
          </span>
          <span className="px-2.5 py-1 rounded-xl ac-surface-muted font-mono tabular-nums text-xs font-semibold text-teal-700 dark:text-cyan-300">
            {report.confidenceScore} / 10
          </span>
        </div>
      </div>

      {/* Execution Levels & Risk Strip */}
      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2.5 text-xs font-mono tabular-nums">
        <div className="ac-surface-muted rounded-xl p-2.5">
          <div className="text-[10px] uppercase text-[#646D67] dark:text-[#8E9892] truncate" title={report.entryZoneLabel}>
            Entry ({report.entryZoneLabel})
          </div>
          <div className="text-sm font-semibold text-teal-700 dark:text-cyan-300 mt-0.5">
            {report.entryPrice ?? 'Wait / LTF'}
          </div>
        </div>
        <div className="ac-surface-muted rounded-xl p-2.5">
          <div className="text-[10px] uppercase text-[#646D67] dark:text-[#8E9892]">Hard Stop Loss</div>
          <div className="text-sm font-semibold text-rose-600 dark:text-rose-300 mt-0.5">
            {report.stopLoss ?? '—'}
          </div>
        </div>
        <div className="ac-surface-muted rounded-xl p-2.5">
          <div className="text-[10px] uppercase text-[#646D67] dark:text-[#8E9892]">TP1 (-1.0 SD)</div>
          <div className="text-sm font-semibold text-[#2A8556] dark:text-emerald-300 mt-0.5">
            {report.tp1 ?? '—'}{' '}
            {report.rrTp1 !== null ? <span className="text-[11px] opacity-80">({report.rrTp1}R)</span> : ''}
          </div>
        </div>
        <div className="ac-surface-muted rounded-xl p-2.5">
          <div className="text-[10px] uppercase text-[#646D67] dark:text-[#8E9892]">TP2 (-2.0 SD)</div>
          <div className="text-sm font-semibold text-[#2A8556] dark:text-emerald-300 mt-0.5">
            {report.tp2 ?? '—'}{' '}
            {report.rrTp2 !== null ? <span className="text-[11px] opacity-80">({report.rrTp2}R)</span> : ''}
          </div>
        </div>
        <div className="ac-surface-muted rounded-xl p-2.5">
          <div className="text-[10px] uppercase text-[#646D67] dark:text-[#8E9892]">Runner (-4.0 SD)</div>
          <div className="text-sm font-semibold text-[#161B18] dark:text-[#E8ECE9] mt-0.5">
            {report.tp3 ?? '—'}{' '}
            {report.rrTp3 !== null ? <span className="text-[11px] opacity-75">({report.rrTp3}R)</span> : ''}
          </div>
        </div>
        <div className="ac-surface-muted rounded-xl p-2.5">
          <div className="text-[10px] uppercase text-[#646D67] dark:text-[#8E9892]">Risk &amp; Expectancy</div>
          <div className="text-sm font-semibold text-[#161B18] dark:text-[#E8ECE9] mt-0.5">
            {report.suggestedRiskPct.toFixed(2)}%
            {report.monteCarloWinPct !== null && report.monteCarloWinPct > 0 ? (
              <span className="text-[11px] text-[#2A8556] dark:text-[#5DBE8A] ml-1">
                · {report.monteCarloWinPct}% MC
              </span>
            ) : report.expectedValueR !== null ? (
              <span className="text-[11px] text-[#646D67] dark:text-[#8E9892] ml-1">
                · {report.expectedValueR >= 0 ? '+' : ''}{report.expectedValueR}R EV
              </span>
            ) : null}
          </div>
        </div>
      </div>

      {/* MTF Bias Stack (Monthly -> 1M) */}
      {report.mtfBiasStack.length > 0 && (
        <div className="space-y-1.5">
          <div className="flex items-center justify-between text-[10px] font-mono uppercase tracking-wider text-[#646D67] dark:text-[#8E9892]">
            <span className="inline-flex items-center gap-1.5">
              <Layers className="w-3.5 h-3.5 text-[#2A8556] dark:text-[#5DBE8A]" aria-hidden="true" />
              Multi-Timeframe Institutional Alignment (HTF Consensus: {report.htfConsensus})
            </span>
            <span>{report.mtfBiasStack.length} TFs Verified</span>
          </div>
          <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-8 gap-1.5 font-mono text-[11px]">
            {report.mtfBiasStack.map((row) => (
              <div key={row.timeframe} className="ac-surface-muted rounded-lg px-2 py-1.5">
                <div className="flex items-center justify-between gap-1">
                  <span className="font-semibold text-[#161B18] dark:text-[#E8ECE9]">{row.timeframe}</span>
                  <span
                    className={
                      row.bias === 'BULLISH'
                        ? 'text-[#2A8556] dark:text-emerald-300 font-semibold'
                        : row.bias === 'BEARISH'
                          ? 'text-rose-600 dark:text-rose-300 font-semibold'
                          : 'text-[#646D67] dark:text-[#8E9892]'
                    }
                  >
                    {row.bias === 'BULLISH' ? 'BULL' : row.bias === 'BEARISH' ? 'BEAR' : 'NEUT'}
                  </span>
                </div>
                <div className="text-[10px] text-[#646D67] dark:text-[#8E9892] truncate mt-0.5" title={row.keySignal}>
                  {row.keySignal}
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Numbered Execution Playbook + All-Engine Vote Matrix */}
      <div className={`grid grid-cols-1 ${compact ? '' : 'lg:grid-cols-12'} gap-4`}>
        <div className={`${compact ? '' : 'lg:col-span-6'} ac-surface rounded-xl p-3.5 space-y-2`}>
          <div className="text-[11px] font-mono uppercase tracking-wider font-semibold text-[#2A8556] dark:text-[#5DBE8A]">
            What To Do Right Now (Step-by-Step Playbook)
          </div>
          <ol className="space-y-1.5 text-xs text-[#161B18] dark:text-[#E8ECE9]">
            {report.executionSteps.map((step, i) => (
              <li key={i} className="flex items-start gap-2 leading-relaxed">
                <span className="font-mono font-semibold text-teal-700 dark:text-cyan-300 shrink-0">
                  {i + 1}.
                </span>
                <span>{step}</span>
              </li>
            ))}
          </ol>
          <div className="pt-2 border-t border-black/[0.07] dark:border-white/[0.07] text-[11px] font-mono space-y-1">
            <div>
              <span className="text-rose-600 dark:text-rose-300 font-semibold">Invalidation: </span>
              <span className="text-[#353C38] dark:text-[#CBD3CE]">{report.invalidationRule}</span>
            </div>
            <div className="text-[#646D67] dark:text-[#8E9892]">{report.memoryContextNote}</div>
          </div>
        </div>

        {!compact && (
          <div className="lg:col-span-6 ac-surface rounded-xl p-3.5 space-y-2">
            <div className="text-[11px] font-mono uppercase tracking-wider font-semibold text-[#646D67] dark:text-[#8E9892]">
              All-Engine Consensus Matrix ({report.engineVotes.length} Subsystems)
            </div>
            <div className="space-y-1.5 max-h-60 overflow-y-auto scrollbar-thin pr-1">
              {report.engineVotes.map((vote) => (
                <div
                  key={vote.moduleName}
                  className="ac-surface-muted rounded-lg px-2.5 py-2 text-[11px] flex flex-col gap-0.5"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-semibold text-[#161B18] dark:text-[#E8ECE9] truncate">
                      {vote.moduleName}
                    </span>
                    <span
                      className={`px-1.5 py-0.5 rounded border font-mono text-[10px] font-semibold shrink-0 ${getVotePillClass(vote.status)}`}
                    >
                      {vote.status}
                    </span>
                  </div>
                  <div className="font-mono text-teal-700 dark:text-cyan-200 truncate">{vote.signal}</div>
                  <div className="text-[#646D67] dark:text-[#8E9892] leading-snug">{vote.detail}</div>
                </div>
              ))}
            </div>
          </div>
        )}
      </div>

      {/* Macro Blackout Warning + 1-Click Unified Paper Staging Bar */}
      {onStageTrade && (
        <div className="pt-2 border-t border-black/[0.08] dark:border-white/[0.08] space-y-2">
          {macroInBlackout && (
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-rose-500/35 bg-rose-500/10 px-3 py-2 text-[11px] font-mono text-rose-700 dark:text-rose-200">
              <span className="inline-flex items-center gap-1.5">
                <ShieldAlert className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                {macroReason ?? 'High-impact red-folder macro blackout active.'}
              </span>
              {report.side && report.entryPrice !== null && report.stopLoss !== null && (
                <button
                  type="button"
                  disabled={staging}
                  onClick={() => onStageTrade(report, { overrideMacroBlackout: true })}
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
              data-testid="unified-stage-paper-btn"
              disabled={staging || macroInBlackout || !report.canStagePaper}
              onClick={() => onStageTrade(report)}
              className="ac-primary-btn inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-medium disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer"
            >
              {macroInBlackout || !report.canStagePaper ? (
                <Lock className="w-3.5 h-3.5" aria-hidden="true" />
              ) : (
                <ArrowUpRight className="w-3.5 h-3.5" aria-hidden="true" />
              )}
              {staging
                ? 'Staging Unified Setup...'
                : macroInBlackout
                  ? 'Paused · Macro News Blackout'
                  : !report.canStagePaper
                    ? `Standby · ${report.actionVerdict}`
                    : `Stage ${report.side} ${report.symbol} to Paper Desk (${report.suggestedRiskPct.toFixed(2)}% Risk)`}
            </button>

            {stageFeedback && (
              <span role="status" className="text-[11px] font-mono text-[#2A8556] dark:text-[#5DBE8A]">
                {stageFeedback}
              </span>
            )}
          </div>
        </div>
      )}
    </section>
  );
}
