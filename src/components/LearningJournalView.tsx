import { FormEvent, useState } from 'react';
import {
  ALL_FAILURE_TAGS,
  FailureTag,
  RuleWeightRecord,
  TradeQuadrant,
  TradeRecord,
} from '../lib/learningJournal';
import { JournalStats } from './types';

interface LearningJournalViewProps {
  trades: TradeRecord[];
  ruleWeights: RuleWeightRecord[];
  stats: JournalStats;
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
  onJournalUpdated,
  onWeightsUpdated,
}: LearningJournalViewProps) {
  const [filterQuad, setFilterQuad] = useState<'ALL' | TradeQuadrant>('ALL');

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

  // Rule weight proposal form
  const [ruleKey, setRuleKey] = useState('ny_am_fvg_ce_weight');
  const [proposedDelta, setProposedDelta] = useState('-0.15');
  const [evidenceCount, setEvidenceCount] = useState('8');
  const [minSamples, setMinSamples] = useState('20');
  const [rationale, setRationale] = useState('Testing sample-size gate against recent stop-outs.');
  const [weightFeedback, setWeightFeedback] = useState<string | null>(null);

  function toggleTag(tag: FailureTag) {
    setSelectedTags((prev) => (prev.includes(tag) ? prev.filter((t) => t !== tag) : [...prev, tag]));
  }

  async function handleLogTrade(e: FormEvent) {
    e.preventDefault();
    if (!symbol.trim() || submittingTrade) return;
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
    <div className="space-y-6">
      <div>
        <h2 className="text-base font-semibold text-slate-100">Continuous Trading Learning Journal</h2>
        <p className="text-xs text-slate-400 mt-0.5">
          Separates good-process variance from rule violations and gates rule-weight updates behind minimum out-of-sample thresholds.
        </p>
      </div>

      {/* KPI Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="p-4 rounded-lg bg-[#0d1421] border border-slate-800/90">
          <div className="text-xs text-slate-400">Logged Trades</div>
          <div className="text-lg font-mono tabular-nums font-semibold text-slate-100 mt-1">{stats.totalTrades}</div>
        </div>
        <div className="p-4 rounded-lg bg-[#0d1421] border border-slate-800/90">
          <div className="text-xs text-slate-400">Win Rate</div>
          <div className="text-lg font-mono tabular-nums font-semibold text-cyan-300 mt-1">{stats.winRatePct}%</div>
        </div>
        <div className="p-4 rounded-lg bg-[#0d1421] border border-slate-800/90">
          <div className="text-xs text-slate-400">Process Adherence</div>
          <div className="text-lg font-mono tabular-nums font-semibold text-emerald-400 mt-1">
            {stats.processAdherencePct}%
          </div>
        </div>
        <div className="p-4 rounded-lg bg-[#0d1421] border border-slate-800/90">
          <div className="text-xs text-slate-400">Expectancy (Avg R)</div>
          <div
            className={`text-lg font-mono tabular-nums font-semibold mt-1 ${
              stats.expectancyR >= 0 ? 'text-emerald-400' : 'text-rose-400'
            }`}
          >
            {stats.expectancyR >= 0 ? '+' : ''}
            {stats.expectancyR.toFixed(2)}R
          </div>
        </div>
      </div>

      {/* Log Trade + Sample-Size Weight Gate */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
        <form
          onSubmit={handleLogTrade}
          className="lg:col-span-7 p-4 rounded-lg bg-[#0d1421] border border-slate-800/90 space-y-4"
        >
          <h3 className="text-sm font-semibold text-slate-200 pb-2 border-b border-slate-800/80">
            Record Post-Trade Attribution
          </h3>
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
            <div>
              <label htmlFor="j-symbol" className="block text-xs text-slate-400 mb-1">
                Symbol
              </label>
              <input
                id="j-symbol"
                type="text"
                value={symbol}
                onChange={(e) => setSymbol(e.target.value)}
                className="w-full bg-[#070b12] border border-slate-700 rounded px-2.5 py-1.5 text-xs font-mono text-slate-100"
              />
            </div>
            <div>
              <label htmlFor="j-bias" className="block text-xs text-slate-400 mb-1">
                HTF Bias
              </label>
              <select
                id="j-bias"
                value={htfBias}
                onChange={(e) => setHtfBias(e.target.value as 'BULLISH' | 'BEARISH')}
                className="w-full bg-[#070b12] border border-slate-700 rounded px-2.5 py-1.5 text-xs font-mono text-slate-100"
              >
                <option value="BEARISH">BEARISH</option>
                <option value="BULLISH">BULLISH</option>
              </select>
            </div>
            <div>
              <label htmlFor="j-r" className="block text-xs text-slate-400 mb-1">
                Realized R
              </label>
              <input
                id="j-r"
                type="number"
                step="0.1"
                value={rMultiple}
                onChange={(e) => setRMultiple(e.target.value)}
                className="w-full bg-[#070b12] border border-slate-700 rounded px-2.5 py-1.5 text-xs font-mono tabular-nums text-slate-100"
              />
            </div>
            <div className="flex items-end pb-1.5">
              <label className="inline-flex items-center gap-2 text-xs text-slate-200 cursor-pointer">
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
            <label htmlFor="j-killzone" className="block text-xs text-slate-400 mb-1">
              Session / Killzone
            </label>
            <input
              id="j-killzone"
              type="text"
              value={killzone}
              onChange={(e) => setKillzone(e.target.value)}
              className="w-full bg-[#070b12] border border-slate-700 rounded px-2.5 py-1.5 text-xs font-mono text-slate-100"
            />
          </div>

          <div>
            <div className="text-xs text-slate-400 mb-1.5">Root-Cause Failure Tags (optional)</div>
            <div className="flex flex-wrap gap-1.5">
              {ALL_FAILURE_TAGS.map((tag) => {
                const active = selectedTags.includes(tag);
                return (
                  <button
                    key={tag}
                    type="button"
                    onClick={() => toggleTag(tag)}
                    className={`px-2 py-1 rounded text-[11px] font-mono border cursor-pointer transition-colors ${
                      active
                        ? 'bg-rose-500/20 border-rose-500/50 text-rose-200'
                        : 'bg-[#070b12] border-slate-800 text-slate-400 hover:text-slate-200'
                    }`}
                  >
                    {tag}
                  </button>
                );
              })}
            </div>
          </div>

          <div>
            <label htmlFor="j-notes" className="block text-xs text-slate-400 mb-1">
              Execution Notes
            </label>
            <input
              id="j-notes"
              type="text"
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="What happened between entry and exit?"
              className="w-full bg-[#070b12] border border-slate-700 rounded px-2.5 py-1.5 text-xs font-mono text-slate-100"
            />
          </div>

          <div className="flex flex-wrap items-center gap-3">
            <button
              type="submit"
              disabled={submittingTrade}
              className="px-4 py-2 rounded-md text-xs font-medium bg-amber-500/15 text-amber-200 border border-amber-500/45 hover:bg-amber-500/25 cursor-pointer"
            >
              {submittingTrade ? 'Logging...' : 'Log Trade'}
            </button>
            {tradeFeedback && (
              <span role="status" className="text-xs font-mono text-emerald-300">
                {tradeFeedback}
              </span>
            )}
          </div>
        </form>

        {/* Rule Weight Sample-Size Gate */}
        <section className="lg:col-span-5 p-4 rounded-lg bg-[#0d1421] border border-slate-800/90 space-y-4">
          <h3 className="text-sm font-semibold text-slate-200 pb-2 border-b border-slate-800/80">
            Sample-Size-Gated Rule Weights (Min 15)
          </h3>

          <div className="space-y-2 text-xs">
            {ruleWeights.map((rw) => (
              <div key={rw.ruleKey} className="p-2.5 rounded bg-[#070b12] border border-slate-800 flex items-center justify-between gap-3">
                <div className="min-w-0">
                  <div className="font-mono text-slate-200 truncate">{rw.ruleKey}</div>
                  <div className="text-[11px] text-slate-400 font-mono">
                    Samples: {rw.sampleCount}/{rw.minSamplesRequired} · {rw.status}
                  </div>
                </div>
                <div className="font-mono tabular-nums text-cyan-300 font-semibold shrink-0">{rw.weight}</div>
              </div>
            ))}
          </div>

          <form onSubmit={handleProposeWeight} className="space-y-3 pt-3 border-t border-slate-800/80">
            <div className="grid grid-cols-2 gap-2.5">
              <div>
                <label htmlFor="rw-key" className="block text-xs text-slate-400 mb-1">
                  Rule Key
                </label>
                <input
                  id="rw-key"
                  type="text"
                  value={ruleKey}
                  onChange={(e) => setRuleKey(e.target.value)}
                  className="w-full bg-[#070b12] border border-slate-700 rounded px-2.5 py-1.5 text-xs font-mono text-slate-100"
                />
              </div>
              <div>
                <label htmlFor="rw-delta" className="block text-xs text-slate-400 mb-1">
                  Proposed Delta
                </label>
                <input
                  id="rw-delta"
                  type="number"
                  step="0.05"
                  value={proposedDelta}
                  onChange={(e) => setProposedDelta(e.target.value)}
                  className="w-full bg-[#070b12] border border-slate-700 rounded px-2.5 py-1.5 text-xs font-mono tabular-nums text-slate-100"
                />
              </div>
              <div>
                <label htmlFor="rw-samples" className="block text-xs text-slate-400 mb-1">
                  Observed Samples
                </label>
                <input
                  id="rw-samples"
                  type="number"
                  value={evidenceCount}
                  onChange={(e) => setEvidenceCount(e.target.value)}
                  className="w-full bg-[#070b12] border border-slate-700 rounded px-2.5 py-1.5 text-xs font-mono tabular-nums text-slate-100"
                />
              </div>
              <div>
                <label htmlFor="rw-min" className="block text-xs text-slate-400 mb-1">
                  Min Required
                </label>
                <input
                  id="rw-min"
                  type="number"
                  min={15}
                  value={minSamples}
                  onChange={(e) => setMinSamples(e.target.value)}
                  className="w-full bg-[#070b12] border border-slate-700 rounded px-2.5 py-1.5 text-xs font-mono tabular-nums text-slate-100"
                />
              </div>
            </div>
            <div>
              <label htmlFor="rw-rationale" className="block text-xs text-slate-400 mb-1">
                Rationale
              </label>
              <input
                id="rw-rationale"
                type="text"
                value={rationale}
                onChange={(e) => setRationale(e.target.value)}
                className="w-full bg-[#070b12] border border-slate-700 rounded px-2.5 py-1.5 text-xs font-mono text-slate-100"
              />
            </div>
            <button
              type="submit"
              className="px-3 py-1.5 rounded-md text-xs font-medium bg-amber-500/12 text-amber-200 border border-amber-500/40 hover:bg-amber-500/20 cursor-pointer"
            >
              Evaluate Weight Proposal
            </button>
            {weightFeedback && (
              <div className="text-xs font-mono text-cyan-300" role="status">
                {weightFeedback}
              </div>
            )}
          </form>
        </section>
      </div>

      {/* Trade Ledger Table */}
      <section className="p-4 rounded-lg bg-[#0d1421] border border-slate-800/90 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h3 className="text-sm font-semibold text-slate-200">Trade Attribution Ledger</h3>
          <div className="flex flex-wrap gap-1 p-1 rounded bg-[#070b12] border border-slate-800">
            <button
              type="button"
              onClick={() => setFilterQuad('ALL')}
              className={`px-2.5 py-1 rounded text-xs cursor-pointer ${
                filterQuad === 'ALL' ? 'bg-cyan-500/15 text-cyan-200' : 'text-slate-400'
              }`}
            >
              All ({trades.length})
            </button>
            {QUADRANT_LABELS.map((q) => (
              <button
                key={q.id}
                type="button"
                onClick={() => setFilterQuad(q.id)}
                className={`px-2.5 py-1 rounded text-xs cursor-pointer ${
                  filterQuad === q.id ? 'bg-cyan-500/15 text-cyan-200' : 'text-slate-400'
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
              <tr className="text-slate-400 border-b border-slate-800">
                <th className="py-2 text-left font-medium">Symbol</th>
                <th className="py-2 text-left font-medium">Killzone</th>
                <th className="py-2 text-left font-medium">Quadrant</th>
                <th className="py-2 text-right font-medium">R-Multiple</th>
                <th className="py-2 text-left font-medium pl-4">Failure Tags / Notes</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800/60">
              {visibleTrades.length === 0 ? (
                <tr>
                  <td colSpan={5} className="py-4 text-center text-slate-500">
                    No trades recorded in this attribution quadrant yet.
                  </td>
                </tr>
              ) : (
                visibleTrades.map((t) => (
                  <tr key={t.id}>
                    <td className="py-2 text-slate-100">{t.symbol}</td>
                    <td className="py-2 text-slate-400">{t.sessionKillzone}</td>
                    <td className="py-2 text-cyan-300">{t.quadrant}</td>
                    <td className={`py-2 text-right ${t.rMultiple >= 0 ? 'text-emerald-400' : 'text-rose-400'}`}>
                      {t.rMultiple >= 0 ? '+' : ''}
                      {t.rMultiple.toFixed(2)}R
                    </td>
                    <td className="py-2 pl-4 text-slate-300">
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
    </div>
  );
}
