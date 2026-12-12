import { FormEvent, useEffect, useState } from 'react';
import { AlertTriangle, CheckCircle2, ShieldAlert, SlidersHorizontal } from 'lucide-react';
import {
  defaultPropRulesForWorkspace,
  PROP_CHALLENGE_PRESETS,
  type PropChallengePresetId,
  type PropEvaluationRules,
} from '../lib/propCompliance';
import type { TradingWorkspace, WorkspaceCapitalMetrics } from './types';

interface PropCompliancePanelProps {
  activeWorkspace: TradingWorkspace | null;
  capitalMetrics: WorkspaceCapitalMetrics | null;
  onUpdated: () => Promise<void>;
}

function MeterBar({ pct, tone }: { pct: number; tone: 'emerald' | 'amber' | 'rose' }) {
  const clamped = Math.max(0, Math.min(100, Number.isFinite(pct) ? pct : 0));
  const fillClass =
    tone === 'rose'
      ? 'fill-rose-500'
      : tone === 'amber'
        ? 'fill-amber-500'
        : 'fill-[#2A8556] dark:fill-[#5DBE8A]';
  return (
    <svg
      className="w-full h-1.5 rounded overflow-hidden bg-black/10 dark:bg-white/10"
      viewBox="0 0 100 4"
      preserveAspectRatio="none"
      aria-hidden="true"
    >
      <rect x="0" y="0" width={clamped} height="4" rx="1" className={fillClass} />
    </svg>
  );
}

export function PropCompliancePanel({
  activeWorkspace,
  capitalMetrics,
  onUpdated,
}: PropCompliancePanelProps) {
  const baselineRules: PropEvaluationRules =
    activeWorkspace?.propRules ??
    defaultPropRulesForWorkspace(
      activeWorkspace?.id ?? 'paper',
      activeWorkspace?.startingCapitalUsd ?? 100_000,
    );

  const [presetId, setPresetId] = useState<PropChallengePresetId>(baselineRules.presetId);
  const [trailingPct, setTrailingPct] = useState(String(baselineRules.trailingDrawdownPct));
  const [totalPct, setTotalPct] = useState(String(baselineRules.maxTotalDrawdownPct));
  const [targetPct, setTargetPct] = useState(String(baselineRules.profitTargetPct));
  const [consistencyPct, setConsistencyPct] = useState(
    String(baselineRules.bestDayConsistencyMaxPct),
  );
  const [blockNews, setBlockNews] = useState(baselineRules.blockNewsBlackout);
  const [blockWeekend, setBlockWeekend] = useState(baselineRules.blockWeekendHold);
  const [saving, setSaving] = useState(false);
  const [note, setNote] = useState<string | null>(null);

  useEffect(() => {
    const r =
      activeWorkspace?.propRules ??
      defaultPropRulesForWorkspace(
        activeWorkspace?.id ?? 'paper',
        activeWorkspace?.startingCapitalUsd ?? 100_000,
      );
    setPresetId(r.presetId);
    setTrailingPct(String(r.trailingDrawdownPct));
    setTotalPct(String(r.maxTotalDrawdownPct));
    setTargetPct(String(r.profitTargetPct));
    setConsistencyPct(String(r.bestDayConsistencyMaxPct));
    setBlockNews(r.blockNewsBlackout);
    setBlockWeekend(r.blockWeekendHold);
  }, [activeWorkspace?.id, activeWorkspace?.startingCapitalUsd, activeWorkspace?.propRules]);

  const compliance = capitalMetrics?.propCompliance;
  const rules = activeWorkspace?.propRules ?? baselineRules;

  async function savePropRules(payload: {
    presetId?: PropChallengePresetId;
    rules?: Partial<PropEvaluationRules>;
  }) {
    if (saving) return;
    setSaving(true);
    setNote(null);
    try {
      const resp = await fetch('/api/workspaces/prop-rules', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      const data = await resp.json();
      if (resp.ok && data.ok) {
        await onUpdated();
        setNote('Prop evaluation limits synchronized and armed across execution desk.');
      } else {
        setNote(data.error ?? 'Failed to update prop evaluation rules.');
      }
    } finally {
      setSaving(false);
    }
  }

  function handlePresetSelect(id: PropChallengePresetId) {
    const found = PROP_CHALLENGE_PRESETS.find((p) => p.id === id);
    if (!found) return;
    setPresetId(found.id);
    setTrailingPct(String(found.rules.trailingDrawdownPct));
    setTotalPct(String(found.rules.maxTotalDrawdownPct));
    setTargetPct(String(found.rules.profitTargetPct));
    setConsistencyPct(String(found.rules.bestDayConsistencyMaxPct));
    setBlockNews(found.rules.blockNewsBlackout);
    setBlockWeekend(found.rules.blockWeekendHold);
    void savePropRules({ presetId: found.id, rules: found.rules });
  }

  function handleCustomSubmit(e: FormEvent) {
    e.preventDefault();
    void savePropRules({
      presetId: 'CUSTOM',
      rules: {
        enabled: true,
        presetId: 'CUSTOM',
        trailingDrawdownPct: Number(trailingPct),
        maxTotalDrawdownPct: Number(totalPct),
        profitTargetPct: Number(targetPct),
        bestDayConsistencyMaxPct: Number(consistencyPct),
        blockNewsBlackout: blockNews,
        blockWeekendHold: blockWeekend,
      },
    });
  }

  const statusTone =
    compliance?.status === 'BREACHED'
      ? 'text-rose-500'
      : compliance?.status === 'WARNING'
        ? 'text-amber-500'
        : 'text-[#2A8556] dark:text-[#5DBE8A]';

  const trailingRatio =
    rules.trailingDrawdownPct > 0
      ? ((compliance?.trailingDrawdownUsedPct ?? 0) / rules.trailingDrawdownPct) * 100
      : 0;
  const totalRatio =
    rules.maxTotalDrawdownPct > 0
      ? ((compliance?.totalDrawdownUsedPct ?? 0) / rules.maxTotalDrawdownPct) * 100
      : 0;
  const targetRatio = compliance?.profitTargetProgressPct ?? 0;
  const consistencyRatio =
    rules.bestDayConsistencyMaxPct > 0
      ? ((compliance?.bestDaySharePct ?? 0) / rules.bestDayConsistencyMaxPct) * 100
      : 0;

  return (
    <section
      data-testid="prop-compliance-panel"
      className="ac-surface rounded-2xl p-4 sm:p-5 space-y-4"
    >
      <div className="flex flex-wrap items-start justify-between gap-3 pb-3 border-b border-black/[0.08] dark:border-white/[0.08]">
        <div>
          <div className="flex flex-wrap items-center gap-2 text-xs font-mono">
            <SlidersHorizontal className="w-4 h-4 text-[#2A8556] dark:text-[#5DBE8A]" aria-hidden="true" />
            <h2 className="text-sm font-sans font-semibold text-[#161B18] dark:text-[#E8ECE9]">
              Prop-Firm Evaluation &amp; Drawdown Compliance Tracker
            </h2>
            <span className="text-[#646D67] dark:text-[#8E9892]">·</span>
            <span data-testid="prop-compliance-status" className={`font-semibold uppercase ${statusTone}`}>
              {compliance ? compliance.status : 'COMPLIANT'}
            </span>
          </div>
          <p className="text-xs text-[#646D67] dark:text-[#8E9892] mt-0.5">
            Enforces High-Water-Mark trailing floor, static max loss floor, profit target progress, best-day consistency %, and news/weekend entry gates.
          </p>
        </div>

        <div className="ac-segmented flex flex-wrap items-center gap-1">
          {PROP_CHALLENGE_PRESETS.map((preset) => (
            <button
              key={preset.id}
              type="button"
              disabled={saving}
              data-testid={`prop-preset-${preset.id}`}
              onClick={() => handlePresetSelect(preset.id)}
              className={`ac-segmented-item px-2.5 py-1 text-[11px] font-mono cursor-pointer ${
                presetId === preset.id
                  ? 'ac-segmented-item-active font-semibold'
                  : 'text-[#646D67] dark:text-[#8E9892]'
              }`}
            >
              {preset.id}
            </button>
          ))}
        </div>
      </div>

      {/* 4 Evaluation Gauges */}
      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-3 text-xs font-mono tabular-nums">
        <div className="ac-surface-muted rounded-xl p-3.5 space-y-2">
          <div className="flex items-center justify-between gap-2">
            <span className="text-[#646D67] dark:text-[#8E9892]">HWM Trailing DD</span>
            <span
              className={
                compliance?.trailingBreached
                  ? 'text-rose-500 font-semibold'
                  : trailingRatio >= 75
                    ? 'text-amber-500 font-semibold'
                    : 'text-[#161B18] dark:text-[#E8ECE9] font-semibold'
              }
            >
              {(compliance?.trailingDrawdownUsedPct ?? 0).toFixed(2)}% / {rules.trailingDrawdownPct}%
            </span>
          </div>
          <MeterBar
            pct={trailingRatio}
            tone={compliance?.trailingBreached ? 'rose' : trailingRatio >= 75 ? 'amber' : 'emerald'}
          />
          <div className="text-[11px] text-[#646D67] dark:text-[#8E9892]">
            Peak ${(compliance?.peakEquityUsd ?? 100000).toLocaleString()} · Floor ${(compliance?.trailingFloorUsd ?? 95000).toLocaleString()}
          </div>
          <div className="text-[11px] text-[#2A8556] dark:text-[#5DBE8A]">
            Buffer: ${(compliance?.trailingBufferUsd ?? 0).toLocaleString()}
          </div>
        </div>

        <div className="ac-surface-muted rounded-xl p-3.5 space-y-2">
          <div className="flex items-center justify-between gap-2">
            <span className="text-[#646D67] dark:text-[#8E9892]">Max Total DD (Static)</span>
            <span
              className={
                compliance?.maxTotalBreached
                  ? 'text-rose-500 font-semibold'
                  : totalRatio >= 75
                    ? 'text-amber-500 font-semibold'
                    : 'text-[#161B18] dark:text-[#E8ECE9] font-semibold'
              }
            >
              {(compliance?.totalDrawdownUsedPct ?? 0).toFixed(2)}% / {rules.maxTotalDrawdownPct}%
            </span>
          </div>
          <MeterBar
            pct={totalRatio}
            tone={compliance?.maxTotalBreached ? 'rose' : totalRatio >= 75 ? 'amber' : 'emerald'}
          />
          <div className="text-[11px] text-[#646D67] dark:text-[#8E9892]">
            Floor ${(compliance?.maxTotalFloorUsd ?? 90000).toLocaleString()}
          </div>
          <div className="text-[11px] text-[#2A8556] dark:text-[#5DBE8A]">
            Static Buffer: ${(compliance?.totalBufferUsd ?? 0).toLocaleString()}
          </div>
        </div>

        <div className="ac-surface-muted rounded-xl p-3.5 space-y-2">
          <div className="flex items-center justify-between gap-2">
            <span className="text-[#646D67] dark:text-[#8E9892]">Profit Target</span>
            <span className="text-[#2A8556] dark:text-[#5DBE8A] font-semibold">
              {targetRatio.toFixed(1)}% / 100%
            </span>
          </div>
          <MeterBar pct={targetRatio} tone="emerald" />
          <div className="text-[11px] text-[#646D67] dark:text-[#8E9892]">
            Net {(compliance?.netProfitUsd ?? 0) >= 0 ? '+' : ''}${(compliance?.netProfitUsd ?? 0).toLocaleString()} / Target +${(compliance?.profitTargetUsd ?? 0).toLocaleString()}
          </div>
          <div className="text-[11px] text-[#161B18] dark:text-[#E8ECE9]">
            {compliance?.profitTargetReached ? 'TARGET PASSED' : `Target ${rules.profitTargetPct}% of initial equity`}
          </div>
        </div>

        <div className="ac-surface-muted rounded-xl p-3.5 space-y-2">
          <div className="flex items-center justify-between gap-2">
            <span className="text-[#646D67] dark:text-[#8E9892]">Best-Day Consistency</span>
            <span
              className={
                compliance?.consistencyWarning
                  ? 'text-amber-500 font-semibold'
                  : 'text-[#161B18] dark:text-[#E8ECE9] font-semibold'
              }
            >
              {(compliance?.bestDaySharePct ?? 0).toFixed(1)}% / {rules.bestDayConsistencyMaxPct}%
            </span>
          </div>
          <MeterBar
            pct={consistencyRatio}
            tone={compliance?.consistencyWarning ? 'amber' : 'emerald'}
          />
          <div className="text-[11px] text-[#646D67] dark:text-[#8E9892]">
            Best Day: {compliance?.bestDayDateUtc ?? 'n/a'} (+${(compliance?.bestDayProfitUsd ?? 0).toLocaleString()})
          </div>
          <div className={compliance?.consistencyWarning ? 'text-[11px] text-amber-500' : 'text-[11px] text-[#2A8556] dark:text-[#5DBE8A]'}>
            {compliance?.consistencyWarning ? 'CONCENTRATED PROFIT WARNING' : 'WITHIN CONSISTENCY CAP'}
          </div>
        </div>
      </div>

      {/* Active Warnings / Weekend Status */}
      {compliance && compliance.activeWarnings.length > 0 && (
        <div className="rounded-xl p-3 bg-amber-500/10 border border-amber-500/35 space-y-1 text-xs font-mono text-amber-700 dark:text-amber-200">
          {compliance.activeWarnings.map((warn, idx) => (
            <div key={idx} className="flex items-start gap-2">
              {compliance.status === 'BREACHED' ? (
                <ShieldAlert className="w-4 h-4 text-rose-500 shrink-0 mt-0.5" aria-hidden="true" />
              ) : (
                <AlertTriangle className="w-4 h-4 text-amber-500 shrink-0 mt-0.5" aria-hidden="true" />
              )}
              <span>{warn}</span>
            </div>
          ))}
        </div>
      )}

      {/* Editable Prop Limits & Locks */}
      <form
        onSubmit={handleCustomSubmit}
        className="pt-2 border-t border-black/[0.08] dark:border-white/[0.08] grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-12 gap-2.5 items-end text-xs font-mono"
      >
        <div className="lg:col-span-2">
          <label htmlFor="prop-trail" className="block text-[10px] text-[#646D67] dark:text-[#8E9892] mb-1">
            Trailing DD %
          </label>
          <input
            id="prop-trail"
            type="number"
            step="0.5"
            min="1"
            max="50"
            value={trailingPct}
            onChange={(e) => setTrailingPct(e.target.value)}
            className="w-full ac-surface-muted rounded-lg px-2.5 py-1.5 text-xs tabular-nums text-[#161B18] dark:text-[#E8ECE9]"
          />
        </div>

        <div className="lg:col-span-2">
          <label htmlFor="prop-total" className="block text-[10px] text-[#646D67] dark:text-[#8E9892] mb-1">
            Max Total DD %
          </label>
          <input
            id="prop-total"
            type="number"
            step="0.5"
            min="1"
            max="80"
            value={totalPct}
            onChange={(e) => setTotalPct(e.target.value)}
            className="w-full ac-surface-muted rounded-lg px-2.5 py-1.5 text-xs tabular-nums text-[#161B18] dark:text-[#E8ECE9]"
          />
        </div>

        <div className="lg:col-span-2">
          <label htmlFor="prop-target" className="block text-[10px] text-[#646D67] dark:text-[#8E9892] mb-1">
            Profit Target %
          </label>
          <input
            id="prop-target"
            type="number"
            step="0.5"
            min="1"
            max="100"
            value={targetPct}
            onChange={(e) => setTargetPct(e.target.value)}
            className="w-full ac-surface-muted rounded-lg px-2.5 py-1.5 text-xs tabular-nums text-[#161B18] dark:text-[#E8ECE9]"
          />
        </div>

        <div className="lg:col-span-2">
          <label htmlFor="prop-consistency" className="block text-[10px] text-[#646D67] dark:text-[#8E9892] mb-1">
            Best-Day Cap %
          </label>
          <input
            id="prop-consistency"
            type="number"
            step="1"
            min="15"
            max="100"
            value={consistencyPct}
            onChange={(e) => setConsistencyPct(e.target.value)}
            className="w-full ac-surface-muted rounded-lg px-2.5 py-1.5 text-xs tabular-nums text-[#161B18] dark:text-[#E8ECE9]"
          />
        </div>

        <div className="col-span-2 sm:col-span-2 lg:col-span-2 flex flex-col gap-1 pb-1 text-[11px] text-[#161B18] dark:text-[#E8ECE9]">
          <label className="inline-flex items-center gap-1.5 cursor-pointer">
            <input
              type="checkbox"
              checked={blockNews}
              onChange={(e) => setBlockNews(e.target.checked)}
            />
            <span>News Blackout Lock</span>
          </label>
          <label className="inline-flex items-center gap-1.5 cursor-pointer">
            <input
              type="checkbox"
              checked={blockWeekend}
              onChange={(e) => setBlockWeekend(e.target.checked)}
            />
            <span>Weekend FX Lock</span>
          </label>
        </div>

        <div className="col-span-2 sm:col-span-2 lg:col-span-2 flex justify-end">
          <button
            type="submit"
            disabled={saving}
            data-testid="prop-save-rules-btn"
            className="w-full ac-glass-btn inline-flex items-center justify-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium cursor-pointer disabled:opacity-45"
          >
            <CheckCircle2 className="w-3.5 h-3.5 text-[#2A8556] dark:text-[#5DBE8A]" aria-hidden="true" />
            {saving ? 'Saving...' : 'Apply Prop Limits'}
          </button>
        </div>
      </form>

      {note && (
        <div role="status" className="text-[11px] font-mono text-[#2A8556] dark:text-[#5DBE8A]">
          {note}
        </div>
      )}
    </section>
  );
}
