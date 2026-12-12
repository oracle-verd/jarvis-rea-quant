import { FormEvent, useEffect, useState } from 'react';
import { CheckCircle2, RefreshCw, ShieldAlert } from 'lucide-react';
import { buildJournalRCurve, EquityPeriodFilter } from '../lib/backtestEngine';
import { type AssetDossier } from '../lib/ipdaEngine';
import {
  ALL_FAILURE_TAGS,
  FailureTag,
  RuleWeightRecord,
  TradeQuadrant,
  TradeRecord,
} from '../lib/learningJournal';
import { EquityCurveChart } from './OverviewPulseCharts';
import { PerformanceMatrixPanel } from './PerformanceMatrixPanel';
import { SectionGuidePanel } from './SectionGuidePanel';
import { JournalStats, ReadinessStepState } from './types';

interface LearningJournalViewProps {
  trades: TradeRecord[];
  ruleWeights: RuleWeightRecord[];
  stats: JournalStats;
  startingCapitalUsd?: number;
  readinessChecklist?: ReadinessStepState[];
  onAutoVerifyAllReadiness?: () => Promise<void>;
  onJournalUpdated: (payload: { trades: TradeRecord[]; ruleWeights: RuleWeightRecord[]; stats: JournalStats }) => void;
  onWeightsUpdated: (ruleWeights: RuleWeightRecord[]) => void;
}

const QUADRANT_LABELS: { id: TradeQuadrant; label: string }[] = [
  { id: 'GOOD_PROCESS_WIN', label: 'Good Process + Win' },
  { id: 'GOOD_PROCESS_LOSS', label: 'Good Process + Loss (Variance)' },
  { id: 'BAD_PROCESS_WIN', label: 'Bad Process + Win (Luck)' },
  { id: 'BAD_PROCESS_LOSS', label: 'Bad Process + Loss (Violation)' },
];

export function LearningJournalView({
  trades,
  ruleWeights,
  stats,
  startingCapitalUsd = 100_000,
  readinessChecklist = [],
  onAutoVerifyAllReadiness,
  onJournalUpdated,
  onWeightsUpdated,
}: LearningJournalViewProps) {
  const [filterQuad, setFilterQuad] = useState<'ALL' | TradeQuadrant>('ALL');
  const [rPeriod, setRPeriod] = useState<EquityPeriodFilter>('ALL');

  // Log trade form
  const [symbol, setSymbol] = useState('NQ1!');
  const [killzone, setKillzone] = useState('NY AM (08:30–11:00 NY)');
  const [htfBias, setHtfBias] = useState<'BULLISH' | 'BEARISH'>('BEARISH');
  const [rMultiple, setRMultiple] = useState('2.2');
  const [processFollowed, setProcessFollowed] = useState(true);
  const [selectedTags, setSelectedTags] = useState<FailureTag[]>([]);
  const [notes, setNotes] = useState('');
  const [submittingTrade, setSubmittingTrade] = useState(false);
  const [tradeFeedback, setTradeFeedback] = useState<string | null>(null);
  const [overrideReadinessGate, setOverrideReadinessGate] = useState(false);

  // Rule weight proposal form
  const [ruleKey, setRuleKey] = useState('ny_am_fvg_ce_weight');
  const [proposedDelta, setProposedDelta] = useState('-0.15');
  const [evidenceCount, setEvidenceCount] = useState('8');
  const [minSamples, setMinSamples] = useState('20');
  const [rationale, setRationale] = useState('Testing sample-size gate against recent stop-outs.');
  const [weightFeedback, setWeightFeedback] = useState<string | null>(null);

  // Synced IPDA Per-Asset Dossiers
  const [assetDossiers, setAssetDossiers] = useState<AssetDossier[]>([]);
  const [verifyingAsset, setVerifyingAsset] = useState<string | null>(null);
  const [assetVerifyNote, setAssetVerifyNote] = useState<string | null>(null);

  const readinessVerifiedCount = readinessChecklist.filter((s) => s.checked).length;
  const readinessAllComplete =
    readinessChecklist.length === 0 || readinessVerifiedCount === readinessChecklist.length;
  const canLogTrade = readinessAllComplete || overrideReadinessGate;

  const rCurvePoints = buildJournalRCurve(trades, rPeriod, startingCapitalUsd);

  async function loadAssetDossiers() {
    try {
      const resp = await fetch('/api/ict/asset-ledger');
      if (resp.ok) {
        const data = await resp.json();
        setAssetDossiers(data.dossiers ?? []);
      }
    } catch {
      // Ignore transient network error
    }
  }

  useEffect(() => {
    void loadAssetDossiers();
  }, []);

  async function handleVerifyAssetInJournal(targetSymbol: string) {
    setVerifyingAsset(targetSymbol);
    setAssetVerifyNote(null);
    try {
      const resp = await fetch('/api/ict/asset-ledger/verify', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ symbol: targetSymbol, auditLatestWithGemini: true }),
      });
      const data = await resp.json();
      if (resp.ok) {
        await loadAssetDossiers();
        if (data.journal && data.journalStats) {
          onJournalUpdated({
            trades: data.journal.trades,
            ruleWeights: data.journal.ruleWeights,
            stats: data.journalStats,
          });
        }
        setAssetVerifyNote(
          `${targetSymbol}: evaluated ${data.evaluatedCount ?? 0} thesis entries · synced ${data.journalSyncedCount ?? 0} resolved outcomes.`,
        );
      } else {
        setAssetVerifyNote(data.error ?? `Failed to verify ${targetSymbol}.`);
      }
    } finally {
      setVerifyingAsset(null);
    }
  }

  function toggleTag(tag: FailureTag) {
    setSelectedTags((prev) => (prev.includes(tag) ? prev.filter((t) => t !== tag) : [...prev, tag]));
  }

  async function handleLogTrade(e: FormEvent) {
    e.preventDefault();
    if (!symbol.trim() || submittingTrade || !canLogTrade) return;
    setSubmittingTrade(true);
    setTradeFeedback(null);
    try {
      const resp = await fetch('/api/journal/trades', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          symbol: symbol.trim(),
          sessionKillzone: killzone,
          htfBias,
          ictStages: { sweep: true, displacement: true, mss: processFollowed, fvgOte: processFollowed },
          sdAnchorHigh: 21456.5,
          sdAnchorLow: 21380.0,
          sdTargetLevel: '-2.0 SD',
          entryPrice: 21423.0,
          stopLoss: 21457.0,
          takeProfit: 21227.0,
          actualExit: Number(rMultiple) > 0 ? 21227.0 : 21457.0,
          rMultiple: Number(rMultiple),
          processFollowed,
          failureTags: selectedTags,
          notes,
        }),
      });
      const data = await resp.json();
      if (resp.ok && data.ok) {
        onJournalUpdated({ trades: data.trades, ruleWeights: data.ruleWeights, stats: data.stats });
        setNotes('');
        setSelectedTags([]);
        setTradeFeedback(`Logged ${data.trade?.symbol ?? symbol.trim()} (${Number(rMultiple).toFixed(2)}R) -> ${data.trade?.quadrant ?? 'Recorded'}.`);
      } else {
        setTradeFeedback(data.error ?? 'Failed to log trade.');
      }
    } finally {
      setSubmittingTrade(false);
    }
  }

  async function handleProposeWeight(e: FormEvent) {
    e.preventDefault();
    setWeightFeedback(null);
    const resp = await fetch('/api/journal/propose-weight', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        ruleKey,
        proposedDelta: Number(proposedDelta),
        evidenceSampleCount: Number(evidenceCount),
        minSamplesRequired: Number(minSamples),
        rationale,
      }),
    });
    const data = await resp.json();
    if (resp.ok && data.ok) {
      onWeightsUpdated(data.ruleWeights);
      const r = data.updatedRule as RuleWeightRecord;
      setWeightFeedback(
        r.status === 'APPLIED'
          ? `Applied: ${r.ruleKey} updated to ${r.weight} (${r.sampleCount}/${r.minSamplesRequired} samples).`
          : `Gated: ${r.ruleKey} held at ${r.weight} (${r.sampleCount}/${r.minSamplesRequired} samples required).`,
      );
    }
  }

  const visibleTrades = filterQuad === 'ALL' ? trades : trades.filter((t) => t.quadrant === filterQuad);

  return (
    <div className="space-y-6" data-testid="learning-journal-view">
      <div>
        <div className="text-[11px] font-mono uppercase tracking-wider text-[#646D67] dark:text-[#8E9892]">
          Attribution &amp; Sample-Size Governance
        </div>
        <h1 className="font-display text-xl sm:text-2xl font-semibold text-[#161B18] dark:text-[#E8ECE9] tracking-tight">
          Continuous Trading Learning Journal
        </h1>
        <p className="text-xs text-[#646D67] dark:text-[#8E9892] mt-0.5">
          Separates good-process variance from rule violations, tracks cumulative R-trajectory, and gates rule weights behind minimum out-of-sample floors.
        </p>
      </div>

      <SectionGuidePanel sectionId="journal" />

      {/* KPI Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="ac-surface rounded-2xl p-4">
          <div className="text-[11px] font-mono text-[#646D67] dark:text-[#8E9892]">Logged Trades</div>
          <div className="text-xl font-display tabular-nums font-semibold text-[#161B18] dark:text-[#E8ECE9] mt-1">
            {stats.totalTrades}
          </div>
        </div>
        <div className="ac-surface rounded-2xl p-4">
          <div className="text-[11px] font-mono text-[#646D67] dark:text-[#8E9892]">Win Rate</div>
          <div className="text-xl font-display tabular-nums font-semibold text-[#2A8556] dark:text-[#5DBE8A] mt-1">
            {stats.winRatePct}%
          </div>
        </div>
        <div className="ac-surface rounded-2xl p-4">
          <div className="text-[11px] font-mono text-[#646D67] dark:text-[#8E9892]">Process Adherence</div>
          <div className="text-xl font-display tabular-nums font-semibold text-[#2A8556] dark:text-[#5DBE8A] mt-1">
            {stats.processAdherencePct}%
          </div>
        </div>
        <div className="ac-surface rounded-2xl p-4">
          <div className="text-[11px] font-mono text-[#646D67] dark:text-[#8E9892]">Expectancy (Avg R)</div>
          <div
            className={`text-xl font-display tabular-nums font-semibold mt-1 ${
              stats.expectancyR >= 0 ? 'text-[#2A8556] dark:text-[#5DBE8A]' : 'text-rose-500'
            }`}
          >
            {stats.expectancyR >= 0 ? '+' : ''}
            {stats.expectancyR.toFixed(2)}R
          </div>
        </div>
      </div>

      {/* Cumulative R-Curve with Interactive Slicer */}
      <EquityCurveChart
        title="Cumulative Expectancy Trajectory (R-Multiple)"
        subtitle="Verified trade executions sorted chronologically across active workspace"
        points={rCurvePoints}
        period={rPeriod}
        onChangePeriod={setRPeriod}
        periodOptions={['SESSION', '7D', '30D', '90D', 'ALL']}
        valueMode="R"
      />

      <PerformanceMatrixPanel trades={trades} />

      {/* Log Trade + Sample-Size Weight Gate */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
        <form
          onSubmit={handleLogTrade}
          className="lg:col-span-7 ac-surface rounded-2xl p-5 space-y-4"
        >
          <div className="flex flex-wrap items-center justify-between gap-2 pb-2 border-b border-black/[0.08] dark:border-white/[0.08]">
            <h3 className="text-sm font-semibold text-[#161B18] dark:text-[#E8ECE9]">
              Record Post-Trade Attribution
            </h3>
            {readinessChecklist.length > 0 && (
              <span
                className={`inline-flex items-center gap-1 text-[11px] font-mono ${
                  readinessAllComplete
                    ? 'text-[#2A8556] dark:text-[#5DBE8A]'
                    : 'text-amber-500'
                }`}
              >
                {readinessAllComplete ? (
                  <CheckCircle2 className="w-3.5 h-3.5" aria-hidden="true" />
                ) : (
                  <ShieldAlert className="w-3.5 h-3.5" aria-hidden="true" />
                )}
                Killzone Protocol: {readinessVerifiedCount}/{readinessChecklist.length}
              </span>
            )}
          </div>

          {!canLogTrade && (
            <div className="p-3 rounded-xl bg-amber-500/10 border border-amber-500/35 text-xs space-y-2">
              <div className="font-mono text-amber-600 dark:text-amber-200">
                Pre-Killzone 4-Step Protocol is {readinessVerifiedCount}/{readinessChecklist.length} verified. Confirm checklist steps before logging execution, or log as historical backfill.
              </div>
              <div className="flex flex-wrap gap-2">
                {onAutoVerifyAllReadiness && (
                  <button
                    type="button"
                    onClick={() => void onAutoVerifyAllReadiness()}
                    className="ac-primary-btn px-3 py-1 rounded-full text-xs font-medium cursor-pointer"
                  >
                    Confirm All 4 Steps
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => setOverrideReadinessGate(true)}
                  className="ac-glass-btn px-3 py-1 rounded-full text-xs font-medium cursor-pointer"
                >
                  Log Historical Backfill
                </button>
              </div>
            </div>
          )}

          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
            <div>
              <label htmlFor="j-symbol" className="block text-[11px] font-mono text-[#646D67] dark:text-[#8E9892] mb-1">
                Symbol
              </label>
              <input
                id="j-symbol"
                type="text"
                value={symbol}
                onChange={(e) => setSymbol(e.target.value)}
                className="w-full ac-surface-muted rounded-lg px-2.5 py-1.5 text-xs font-mono text-[#161B18] dark:text-[#E8ECE9]"
              />
            </div>
            <div>
              <label htmlFor="j-bias" className="block text-[11px] font-mono text-[#646D67] dark:text-[#8E9892] mb-1">
                HTF Bias
              </label>
              <select
                id="j-bias"
                value={htfBias}
                onChange={(e) => setHtfBias(e.target.value as 'BULLISH' | 'BEARISH')}
                className="w-full ac-surface-muted rounded-lg px-2.5 py-1.5 text-xs font-mono text-[#161B18] dark:text-[#E8ECE9]"
              >
                <option value="BEARISH">BEARISH</option>
                <option value="BULLISH">BULLISH</option>
              </select>
            </div>
            <div>
              <label htmlFor="j-r" className="block text-[11px] font-mono text-[#646D67] dark:text-[#8E9892] mb-1">
                Realized R
              </label>
              <input
                id="j-r"
                type="number"
                step="0.1"
                value={rMultiple}
                onChange={(e) => setRMultiple(e.target.value)}
                className="w-full ac-surface-muted rounded-lg px-2.5 py-1.5 text-xs font-mono tabular-nums text-[#161B18] dark:text-[#E8ECE9]"
              />
            </div>
            <div className="flex items-end pb-1.5">
              <label className="inline-flex items-center gap-2 text-xs text-[#161B18] dark:text-[#E8ECE9] cursor-pointer">
                <input
                  type="checkbox"
                  checked={processFollowed}
                  onChange={(e) => setProcessFollowed(e.target.checked)}
                />
                Process Followed
              </label>
            </div>
          </div>

          <div>
            <label htmlFor="j-killzone" className="block text-[11px] font-mono text-[#646D67] dark:text-[#8E9892] mb-1">
              Session / Killzone
            </label>
            <input
              id="j-killzone"
              type="text"
              value={killzone}
              onChange={(e) => setKillzone(e.target.value)}
              className="w-full ac-surface-muted rounded-lg px-2.5 py-1.5 text-xs font-mono text-[#161B18] dark:text-[#E8ECE9]"
            />
          </div>

          <div>
            <div className="text-[11px] font-mono text-[#646D67] dark:text-[#8E9892] mb-1.5">
              Root-Cause Failure Tags (optional)
            </div>
            <div className="flex flex-wrap gap-1.5">
              {ALL_FAILURE_TAGS.map((tag) => {
                const active = selectedTags.includes(tag);
                return (
                  <button
                    key={tag}
                    type="button"
                    onClick={() => toggleTag(tag)}
                    className={`px-2.5 py-1 rounded-full text-[11px] font-mono border cursor-pointer transition-colors ${
                      active
                        ? 'bg-rose-500/20 border-rose-500/50 text-rose-500 dark:text-rose-200'
                        : 'ac-glass-btn text-[#646D67] dark:text-[#8E9892]'
                    }`}
                  >
                    {tag}
                  </button>
                );
              })}
            </div>
          </div>

          <div>
            <label htmlFor="j-notes" className="block text-[11px] font-mono text-[#646D67] dark:text-[#8E9892] mb-1">
              Execution Notes
            </label>
            <input
              id="j-notes"
              type="text"
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="What happened between entry and exit?"
              className="w-full ac-surface-muted rounded-lg px-2.5 py-1.5 text-xs font-mono text-[#161B18] dark:text-[#E8ECE9]"
            />
          </div>

          <div className="flex flex-wrap items-center gap-3">
            <button
              type="submit"
              disabled={submittingTrade || !canLogTrade}
              className="ac-primary-btn px-4 py-2 rounded-full text-xs font-medium cursor-pointer disabled:opacity-45"
            >
              {submittingTrade ? 'Logging...' : 'Log Trade'}
            </button>
            {tradeFeedback && (
              <span role="status" className="text-xs font-mono text-[#2A8556] dark:text-[#5DBE8A]">
                {tradeFeedback}
              </span>
            )}
          </div>
        </form>

        {/* Rule Weight Sample-Size Gate */}
        <section className="lg:col-span-5 ac-surface rounded-2xl p-5 space-y-4">
          <h3 className="text-sm font-semibold text-[#161B18] dark:text-[#E8ECE9] pb-2 border-b border-black/[0.08] dark:border-white/[0.08]">
            Sample-Size-Gated Rule Weights (Min 15)
          </h3>

          <div className="space-y-2 text-xs">
            {ruleWeights.map((rw) => (
              <div
                key={rw.ruleKey}
                className="ac-surface-muted p-2.5 rounded-xl flex items-center justify-between gap-3"
              >
                <div className="min-w-0">
                  <div className="font-mono text-[#161B18] dark:text-[#E8ECE9] truncate">{rw.ruleKey}</div>
                  <div className="text-[11px] text-[#646D67] dark:text-[#8E9892] font-mono">
                    Samples: {rw.sampleCount}/{rw.minSamplesRequired} · {rw.status}
                  </div>
                </div>
                <div className="font-mono tabular-nums text-[#2A8556] dark:text-[#5DBE8A] font-semibold shrink-0">
                  {rw.weight}
                </div>
              </div>
            ))}
          </div>

          <form onSubmit={handleProposeWeight} className="space-y-3 pt-3 border-t border-black/[0.08] dark:border-white/[0.08]">
            <div className="grid grid-cols-2 gap-2.5">
              <div>
                <label htmlFor="rw-key" className="block text-[11px] font-mono text-[#646D67] dark:text-[#8E9892] mb-1">
                  Rule Key
                </label>
                <input
                  id="rw-key"
                  type="text"
                  value={ruleKey}
                  onChange={(e) => setRuleKey(e.target.value)}
                  className="w-full ac-surface-muted rounded-lg px-2.5 py-1.5 text-xs font-mono text-[#161B18] dark:text-[#E8ECE9]"
                />
              </div>
              <div>
                <label htmlFor="rw-delta" className="block text-[11px] font-mono text-[#646D67] dark:text-[#8E9892] mb-1">
                  Proposed Delta
                </label>
                <input
                  id="rw-delta"
                  type="number"
                  step="0.05"
                  value={proposedDelta}
                  onChange={(e) => setProposedDelta(e.target.value)}
                  className="w-full ac-surface-muted rounded-lg px-2.5 py-1.5 text-xs font-mono tabular-nums text-[#161B18] dark:text-[#E8ECE9]"
                />
              </div>
              <div>
                <label htmlFor="rw-samples" className="block text-[11px] font-mono text-[#646D67] dark:text-[#8E9892] mb-1">
                  Observed Samples
                </label>
                <input
                  id="rw-samples"
                  type="number"
                  value={evidenceCount}
                  onChange={(e) => setEvidenceCount(e.target.value)}
                  className="w-full ac-surface-muted rounded-lg px-2.5 py-1.5 text-xs font-mono tabular-nums text-[#161B18] dark:text-[#E8ECE9]"
                />
              </div>
              <div>
                <label htmlFor="rw-min" className="block text-[11px] font-mono text-[#646D67] dark:text-[#8E9892] mb-1">
                  Min Required
                </label>
                <input
                  id="rw-min"
                  type="number"
                  min={15}
                  value={minSamples}
                  onChange={(e) => setMinSamples(e.target.value)}
                  className="w-full ac-surface-muted rounded-lg px-2.5 py-1.5 text-xs font-mono tabular-nums text-[#161B18] dark:text-[#E8ECE9]"
                />
              </div>
            </div>
            <div>
              <label htmlFor="rw-rationale" className="block text-[11px] font-mono text-[#646D67] dark:text-[#8E9892] mb-1">
                Rationale
              </label>
              <input
                id="rw-rationale"
                type="text"
                value={rationale}
                onChange={(e) => setRationale(e.target.value)}
                className="w-full ac-surface-muted rounded-lg px-2.5 py-1.5 text-xs font-mono text-[#161B18] dark:text-[#E8ECE9]"
              />
            </div>
            <button
              type="submit"
              className="ac-glass-btn px-3.5 py-1.5 rounded-full text-xs font-medium cursor-pointer"
            >
              Evaluate Weight Proposal
            </button>
            {weightFeedback && (
              <div className="text-xs font-mono text-[#2A8556] dark:text-[#5DBE8A]" role="status">
                {weightFeedback}
              </div>
            )}
          </form>
        </section>
      </div>

      {/* Trade Ledger Table */}
      <section className="ac-surface rounded-2xl p-5 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h3 className="text-sm font-semibold text-[#161B18] dark:text-[#E8ECE9]">Trade Attribution Ledger</h3>
          <div className="ac-segmented flex flex-wrap gap-1">
            <button
              type="button"
              onClick={() => setFilterQuad('ALL')}
              className={`ac-segmented-item px-2.5 py-1 text-xs cursor-pointer ${
                filterQuad === 'ALL'
                  ? 'ac-segmented-item-active font-medium'
                  : 'text-[#646D67] dark:text-[#8E9892]'
              }`}
            >
              All ({trades.length})
            </button>
            {QUADRANT_LABELS.map((q) => (
              <button
                key={q.id}
                type="button"
                onClick={() => setFilterQuad(q.id)}
                className={`ac-segmented-item px-2.5 py-1 text-xs cursor-pointer ${
                  filterQuad === q.id
                    ? 'ac-segmented-item-active font-medium'
                    : 'text-[#646D67] dark:text-[#8E9892]'
                }`}
              >
                {q.label} ({stats.quadrants[q.id] ?? 0})
              </button>
            ))}
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-xs font-mono tabular-nums">
            <thead>
              <tr className="text-[#646D67] dark:text-[#8E9892] border-b border-black/[0.08] dark:border-white/[0.08]">
                <th className="py-2 text-left font-medium">Symbol</th>
                <th className="py-2 text-left font-medium">Killzone</th>
                <th className="py-2 text-left font-medium">Quadrant</th>
                <th className="py-2 text-right font-medium">R-Multiple</th>
                <th className="py-2 text-left font-medium pl-4">Failure Tags / Notes</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-black/[0.06] dark:divide-white/[0.06]">
              {visibleTrades.length === 0 ? (
                <tr>
                  <td colSpan={5} className="py-4 text-center text-[#646D67] dark:text-[#8E9892]">
                    No trades recorded in this attribution quadrant yet.
                  </td>
                </tr>
              ) : (
                visibleTrades.map((t) => (
                  <tr key={t.id}>
                    <td className="py-2 text-[#161B18] dark:text-[#E8ECE9] font-medium">{t.symbol}</td>
                    <td className="py-2 text-[#646D67] dark:text-[#8E9892]">{t.sessionKillzone}</td>
                    <td className="py-2 text-[#2A8556] dark:text-[#5DBE8A]">{t.quadrant}</td>
                    <td className={`py-2 text-right ${t.rMultiple >= 0 ? 'text-[#2A8556] dark:text-[#5DBE8A]' : 'text-rose-500'}`}>
                      {t.rMultiple >= 0 ? '+' : ''}
                      {t.rMultiple.toFixed(2)}R
                    </td>
                    <td className="py-2 pl-4 text-[#646D67] dark:text-[#8E9892]">
                      {t.failureTags.length > 0 ? `${t.failureTags.join(', ')} — ` : ''}
                      {t.notes}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </section>

      {/* IPDA Per-Asset Tracked Dossiers & Learned Lessons */}
      <section
        data-testid="journal-ipda-dossiers"
        className="ac-surface rounded-2xl p-5 space-y-3"
      >
        <div className="flex flex-wrap items-center justify-between gap-3 pb-2 border-b border-black/[0.08] dark:border-white/[0.08]">
          <div>
            <h3 className="text-sm font-semibold text-[#161B18] dark:text-[#E8ECE9]">
              IPDA Tracked Asset Dossiers &amp; Post-Outcome Lessons
            </h3>
            <p className="text-xs text-[#646D67] dark:text-[#8E9892] mt-0.5">
              Persistent Smart Money history, TP/SL outcome audits, and learned algorithmic lessons per symbol (including Deriv V75).
            </p>
          </div>
          {assetVerifyNote && (
            <span className="text-xs font-mono text-[#2A8556] dark:text-[#5DBE8A]" role="status">
              {assetVerifyNote}
            </span>
          )}
        </div>

        {assetDossiers.length === 0 ? (
          <div className="text-xs font-mono text-[#646D67] dark:text-[#8E9892] py-3">
            No asset dossiers recorded yet. Analyze or log a setup in the ICT + DexterLab tab to initialize persistent IPDA tracking.
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {assetDossiers.map((dossier) => (
              <div
                key={dossier.symbol}
                className="ac-surface-muted p-4 rounded-xl space-y-2.5 text-xs font-mono"
              >
                <div className="flex items-center justify-between gap-2">
                  <div>
                    <span className="text-[#2A8556] dark:text-[#5DBE8A] font-semibold">{dossier.symbol}</span>
                    <span className="text-[#646D67] dark:text-[#8E9892] ml-2">
                      ({dossier.analyses.length} analyses · Last {dossier.lastKnownPrice ?? 'n/a'})
                    </span>
                  </div>
                  <button
                    type="button"
                    disabled={verifyingAsset === dossier.symbol}
                    onClick={() => void handleVerifyAssetInJournal(dossier.symbol)}
                    className="ac-glass-btn inline-flex items-center gap-1 px-2.5 py-1 rounded-full disabled:opacity-50 cursor-pointer whitespace-nowrap shrink-0"
                  >
                    <RefreshCw className={`w-3 h-3 ${verifyingAsset === dossier.symbol ? 'animate-spin' : ''}`} aria-hidden="true" />
                    {verifyingAsset === dossier.symbol ? 'Verifying...' : 'Verify & Sync'}
                  </button>
                </div>

                <div className="text-[#161B18] dark:text-[#E8ECE9] leading-relaxed">
                  {dossier.dominantSmartMoneyThesis}
                </div>

                <div
                  className={`text-[11px] font-semibold ${
                    dossier.currentIpdaAlignment === 'IN_LINE_WITH_ANALYSIS'
                      ? 'text-[#2A8556] dark:text-[#5DBE8A]'
                      : dossier.currentIpdaAlignment === 'PARTIAL_RETRACTION'
                        ? 'text-amber-500'
                        : 'text-rose-500'
                  }`}
                >
                  {dossier.currentIpdaAlignment}
                </div>

                {dossier.lessonsLearned.length > 0 && (
                  <div className="pt-2 border-t border-black/[0.08] dark:border-white/[0.08] space-y-1">
                    <div className="text-[11px] text-[#646D67] dark:text-[#8E9892] uppercase tracking-wider">
                      Learned Lessons
                    </div>
                    {dossier.lessonsLearned.slice(0, 3).map((lesson, idx) => (
                      <div key={idx} className="text-[#161B18] dark:text-[#E8ECE9]">
                        • {lesson}
                      </div>
                    ))}
                  </div>
                )}
              </div>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}
