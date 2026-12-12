import { FormEvent, useEffect, useState } from 'react';
import { BrainCircuit, Cpu, FlaskConical, Play, RefreshCw, Sparkles } from 'lucide-react';
import { BacktestResult, EquityPeriodFilter, SelfTrainingEpochReport } from '../lib/backtestEngine';
import { TV_SYMBOL_PRESETS } from '../lib/ictDexter';
import { EquityCurveChart } from './OverviewPulseCharts';
import { SectionGuidePanel } from './SectionGuidePanel';
import { AutonomousHubStateView } from './types';

interface BacktestTrainingViewProps {
  onRefreshWorkspaceState: () => Promise<void>;
}

export function BacktestTrainingView({ onRefreshWorkspaceState }: BacktestTrainingViewProps) {
  const [hubState, setHubState] = useState<AutonomousHubStateView | null>(null);
  const [symbol, setSymbol] = useState('CAPITALCOM:US100');
  const [timeframe, setTimeframe] = useState('15M');
  const [barsCount, setBarsCount] = useState('600');
  const [minConfluence, setMinConfluence] = useState('7');
  const [sdTargetLevel, setSdTargetLevel] = useState<'-1.0' | '-2.0' | '-2.5'>('-2.0');
  const [killzoneFilter, setKillzoneFilter] = useState<'ALL' | 'KILLZONES_ONLY'>('ALL');
  const [moveSlToBeAtTp1, setMoveSlToBeAtTp1] = useState(true);
  const [frictionBps, setFrictionBps] = useState('2.5');
  const [partialExitPct, setPartialExitPct] = useState('50');

  const [backtestResult, setBacktestResult] = useState<(BacktestResult & { dataSource?: string }) | null>(null);
  const [eqPeriod, setEqPeriod] = useState<EquityPeriodFilter>('ALL');
  const [runningBacktest, setRunningBacktest] = useState(false);
  const [runningEpoch, setRunningEpoch] = useState(false);
  const [feedback, setFeedback] = useState<string | null>(null);

  async function loadHubState() {
    const resp = await fetch('/api/backtest/state');
    if (resp.ok) {
      const data = (await resp.json()) as { ok: boolean } & AutonomousHubStateView;
      setHubState(data);
      if (data.latestBacktest && !backtestResult) {
        setBacktestResult(data.latestBacktest);
      }
    }
  }

  useEffect(() => {
    void loadHubState();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  async function handleRunBacktest(e: FormEvent) {
    e.preventDefault();
    if (runningBacktest) return;
    setRunningBacktest(true);
    setFeedback(null);
    try {
      const totalBps = Number(frictionBps) || 0;
      const spreadBps = Math.round(totalBps * 0.6 * 100) / 100;
      const slippageBps = Math.round(totalBps * 0.4 * 100) / 100;
      const resp = await fetch('/api/backtest/run', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          symbol,
          timeframe,
          barsCount: Number(barsCount),
          minConfluence: Number(minConfluence),
          moveSlToBeAtTp1,
          killzoneFilter,
          sdTargetLevel,
          spreadBps,
          slippageBps,
          partialExitAtTp1Pct: Number(partialExitPct),
        }),
      });
      const data = await resp.json();
      if (resp.ok && data.ok) {
        setBacktestResult(data);
        setFeedback(
          `Completed walk-forward backtest on ${data.barsAnalyzed} real ${data.dataSource?.toUpperCase() ?? ''} candles (${data.metrics.totalTrades} setups, ${data.metrics.expectancyR}R expectancy).`,
        );
        await loadHubState();
      } else {
        setFeedback(data.error ?? 'Backtest failed.');
      }
    } finally {
      setRunningBacktest(false);
    }
  }

  async function handleTrainEpochNow() {
    if (runningEpoch) return;
    setRunningEpoch(true);
    setFeedback(null);
    try {
      const resp = await fetch('/api/backtest/train-epoch', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          timeframe,
          barsPerAsset: 500,
        }),
      });
      const data = await resp.json();
      if (resp.ok && data.ok) {
        setFeedback(`AI Self-Training Epoch ${(data.epoch as SelfTrainingEpochReport).epochId} completed across real historical feeds.`);
        await loadHubState();
        await onRefreshWorkspaceState();
      } else {
        setFeedback(data.error ?? 'Training epoch failed.');
      }
    } finally {
      setRunningEpoch(false);
    }
  }

  async function handleToggleAutonomousLoop() {
    const next = !(hubState?.continuousLoopEnabled ?? true);
    const resp = await fetch('/api/autonomous/cycle', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ continuousLoopEnabled: next, toggleOnly: true }),
    });
    if (resp.ok) {
      await loadHubState();
    }
  }

  const latestEpoch: SelfTrainingEpochReport | null = hubState?.epochHistory?.[0] ?? null;

  return (
    <div className="space-y-6" data-testid="backtest-training-view">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <div className="text-[11px] font-mono uppercase tracking-wider text-[#646D67] dark:text-[#8E9892]">
            Walk-Forward Real Historical Engine
          </div>
          <h1 className="font-display text-xl sm:text-2xl font-semibold text-[#161B18] dark:text-[#E8ECE9] tracking-tight">
            Backtesting &amp; Autonomous AI Self-Training Hub
          </h1>
          <p className="text-xs text-[#646D67] dark:text-[#8E9892] mt-0.5">
            Causal bar-by-bar replay on real Yahoo Finance, Binance, Deriv WS &amp; TradingView OHLCV history with Train/OOS validation gates.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <button
            type="button"
            onClick={() => void handleToggleAutonomousLoop()}
            className={`inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-full text-xs font-medium cursor-pointer border ${
              hubState?.continuousLoopEnabled
                ? 'bg-[#5DBE8A]/18 text-[#2A8556] dark:text-[#5DBE8A] border-[#5DBE8A]/40'
                : 'ac-glass-btn text-[#646D67] dark:text-[#8E9892]'
            }`}
          >
            <Cpu className="w-3.5 h-3.5" aria-hidden="true" />
            24/7 Autonomous Loop: {hubState?.continuousLoopEnabled ? 'ON' : 'PAUSED'}
          </button>

          <button
            type="button"
            data-testid="run-training-epoch-btn"
            disabled={runningEpoch}
            onClick={() => void handleTrainEpochNow()}
            className="ac-primary-btn inline-flex items-center gap-1.5 px-4 py-1.5 rounded-full text-xs font-medium cursor-pointer disabled:opacity-50"
          >
            <BrainCircuit className={`w-3.5 h-3.5 ${runningEpoch ? 'animate-pulse' : ''}`} aria-hidden="true" />
            {runningEpoch ? 'Training AI Epoch...' : 'Train Self-Learning Epoch'}
          </button>
        </div>
      </div>

      <SectionGuidePanel sectionId="backtest" />

      {feedback && (
        <div role="status" className="ac-surface rounded-xl px-4 py-2.5 text-xs font-mono text-[#2A8556] dark:text-[#5DBE8A]">
          {feedback}
        </div>
      )}

      {/* Strategy Configuration Bar */}
      <form
        onSubmit={handleRunBacktest}
        className="ac-surface rounded-2xl p-4 sm:p-5 grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3.5 items-end text-xs font-mono"
      >
        <div className="col-span-2">
          <label htmlFor="bt-symbol" className="block text-[11px] text-[#646D67] dark:text-[#8E9892] mb-1">
            Market Symbol
          </label>
          <select
            id="bt-symbol"
            value={symbol}
            onChange={(e) => setSymbol(e.target.value)}
            className="w-full ac-surface-muted rounded-lg px-2.5 py-2 text-xs text-[#161B18] dark:text-[#E8ECE9]"
          >
            {(() => {
              const seen = new Set<string>();
              const combined: Array<{ symbol: string; label: string }> = [];
              for (const p of TV_SYMBOL_PRESETS) {
                seen.add(p.symbol);
                combined.push({ symbol: p.symbol, label: p.label });
              }
              for (const tw of hubState?.trackedWatchlist ?? []) {
                if (!seen.has(tw.symbol)) {
                  seen.add(tw.symbol);
                  combined.push({
                    symbol: tw.symbol,
                    label: tw.isCustomTracked ? `${tw.label} [Radar]` : tw.label,
                  });
                }
              }
              return combined.map((p) => (
                <option key={p.symbol} value={p.symbol}>
                  {p.label} ({p.symbol})
                </option>
              ));
            })()}
          </select>
        </div>

        <div>
          <label htmlFor="bt-tf" className="block text-[11px] text-[#646D67] dark:text-[#8E9892] mb-1">
            Timeframe
          </label>
          <select
            id="bt-tf"
            value={timeframe}
            onChange={(e) => setTimeframe(e.target.value)}
            className="w-full ac-surface-muted rounded-lg px-2.5 py-2 text-xs text-[#161B18] dark:text-[#E8ECE9]"
          >
            <option value="5M">5M</option>
            <option value="15M">15M</option>
            <option value="1H">1H</option>
            <option value="4H">4H</option>
            <option value="Daily">Daily</option>
          </select>
        </div>

        <div>
          <label htmlFor="bt-bars" className="block text-[11px] text-[#646D67] dark:text-[#8E9892] mb-1">
            Real Bars Depth
          </label>
          <select
            id="bt-bars"
            value={barsCount}
            onChange={(e) => setBarsCount(e.target.value)}
            className="w-full ac-surface-muted rounded-lg px-2.5 py-2 text-xs text-[#161B18] dark:text-[#E8ECE9]"
          >
            <option value="300">300 bars</option>
            <option value="600">600 bars</option>
            <option value="1000">1,000 bars</option>
            <option value="1500">1,500 bars</option>
          </select>
        </div>

        <div>
          <label htmlFor="bt-conf" className="block text-[11px] text-[#646D67] dark:text-[#8E9892] mb-1">
            Min Confluence
          </label>
          <select
            id="bt-conf"
            value={minConfluence}
            onChange={(e) => setMinConfluence(e.target.value)}
            className="w-full ac-surface-muted rounded-lg px-2.5 py-2 text-xs text-[#161B18] dark:text-[#E8ECE9]"
          >
            {[5, 6, 7, 8, 9].map((n) => (
              <option key={n} value={String(n)}>
                {n}/10
              </option>
            ))}
          </select>
        </div>

        <div>
          <label htmlFor="bt-sd" className="block text-[11px] text-[#646D67] dark:text-[#8E9892] mb-1">
            DexterLab Target
          </label>
          <select
            id="bt-sd"
            value={sdTargetLevel}
            onChange={(e) => setSdTargetLevel(e.target.value as '-1.0' | '-2.0' | '-2.5')}
            className="w-full ac-surface-muted rounded-lg px-2.5 py-2 text-xs text-[#161B18] dark:text-[#E8ECE9]"
          >
            <option value="-1.0">-1.0 SD</option>
            <option value="-2.0">-2.0 SD</option>
            <option value="-2.5">-2.5 SD</option>
          </select>
        </div>

        <div>
          <label htmlFor="bt-kz" className="block text-[11px] text-[#646D67] dark:text-[#8E9892] mb-1">
            Session Window
          </label>
          <select
            id="bt-kz"
            value={killzoneFilter}
            onChange={(e) => setKillzoneFilter(e.target.value as 'ALL' | 'KILLZONES_ONLY')}
            className="w-full ac-surface-muted rounded-lg px-2.5 py-2 text-xs text-[#161B18] dark:text-[#E8ECE9]"
          >
            <option value="ALL">All Sessions</option>
            <option value="KILLZONES_ONLY">Killzones Only</option>
          </select>
        </div>

        <div>
          <label htmlFor="bt-friction" className="block text-[11px] text-[#646D67] dark:text-[#8E9892] mb-1">
            Spread+Slip
          </label>
          <select
            id="bt-friction"
            value={frictionBps}
            onChange={(e) => setFrictionBps(e.target.value)}
            className="w-full ac-surface-muted rounded-lg px-2.5 py-2 text-xs text-[#161B18] dark:text-[#E8ECE9]"
          >
            <option value="0">0.0 bps (Ideal)</option>
            <option value="2.5">2.5 bps (Tight)</option>
            <option value="5.0">5.0 bps (Std)</option>
            <option value="10.0">10.0 bps (Wide)</option>
          </select>
        </div>

        <div>
          <label htmlFor="bt-partial" className="block text-[11px] text-[#646D67] dark:text-[#8E9892] mb-1">
            TP1 Scale Out
          </label>
          <select
            id="bt-partial"
            value={partialExitPct}
            onChange={(e) => setPartialExitPct(e.target.value)}
            className="w-full ac-surface-muted rounded-lg px-2.5 py-2 text-xs text-[#161B18] dark:text-[#E8ECE9]"
          >
            <option value="0">0% (Full Runner)</option>
            <option value="50">50% @ TP1</option>
            <option value="75">75% @ TP1</option>
          </select>
        </div>

        <div className="col-span-2 sm:col-span-3 lg:col-span-3 flex flex-wrap items-center justify-between gap-3 pt-2">
          <label className="inline-flex items-center gap-1.5 text-[11px] text-[#161B18] dark:text-[#E8ECE9] cursor-pointer whitespace-nowrap">
            <input
              type="checkbox"
              checked={moveSlToBeAtTp1}
              onChange={(e) => setMoveSlToBeAtTp1(e.target.checked)}
            />
            BE @ -1.0 SD
          </label>
          <button
            type="submit"
            data-testid="run-backtest-btn"
            disabled={runningBacktest}
            className="ac-primary-btn inline-flex items-center justify-center gap-1.5 py-2 px-4 rounded-full text-xs font-medium cursor-pointer disabled:opacity-50 whitespace-nowrap"
          >
            {runningBacktest ? (
              <RefreshCw className="w-3.5 h-3.5 animate-spin" aria-hidden="true" />
            ) : (
              <Play className="w-3.5 h-3.5" aria-hidden="true" />
            )}
            {runningBacktest ? 'Replaying...' : 'Run Backtest'}
          </button>
        </div>
      </form>

      {/* Backtest Results + Equity Curve */}
      {backtestResult && (
        <div className="space-y-5">
          <div className="grid grid-cols-2 md:grid-cols-5 gap-3">
            <div className="ac-surface rounded-2xl p-4">
              <div className="text-[11px] font-mono text-[#646D67] dark:text-[#8E9892]">Net Return</div>
              <div className={`text-lg font-mono font-semibold tabular-nums mt-1 ${backtestResult.metrics.netReturnPct >= 0 ? 'text-[#2A8556] dark:text-[#5DBE8A]' : 'text-rose-500'}`}>
                {backtestResult.metrics.netReturnPct >= 0 ? '+' : ''}
                {backtestResult.metrics.netReturnPct}%
              </div>
              <div className="text-[11px] font-mono text-[#646D67] dark:text-[#8E9892] mt-0.5">
                {backtestResult.barsAnalyzed} real bars
              </div>
            </div>
            <div className="ac-surface rounded-2xl p-4">
              <div className="text-[11px] font-mono text-[#646D67] dark:text-[#8E9892]">Win Rate</div>
              <div className="text-lg font-mono font-semibold tabular-nums mt-1 text-[#161B18] dark:text-[#E8ECE9]">
                {backtestResult.metrics.winRatePct}%
              </div>
              <div className="text-[11px] font-mono text-[#646D67] dark:text-[#8E9892] mt-0.5">
                {backtestResult.metrics.wins}W / {backtestResult.metrics.losses}L / {backtestResult.metrics.breakevens}BE
              </div>
            </div>
            <div className="ac-surface rounded-2xl p-4">
              <div className="text-[11px] font-mono text-[#646D67] dark:text-[#8E9892]">Expectancy</div>
              <div className={`text-lg font-mono font-semibold tabular-nums mt-1 ${backtestResult.metrics.expectancyR >= 0 ? 'text-[#2A8556] dark:text-[#5DBE8A]' : 'text-rose-500'}`}>
                {backtestResult.metrics.expectancyR >= 0 ? '+' : ''}
                {backtestResult.metrics.expectancyR.toFixed(2)}R
              </div>
              <div className="text-[11px] font-mono text-[#646D67] dark:text-[#8E9892] mt-0.5">
                1.00% hard risk cap
              </div>
            </div>
            <div className="ac-surface rounded-2xl p-4">
              <div className="text-[11px] font-mono text-[#646D67] dark:text-[#8E9892]">Profit Factor</div>
              <div className="text-lg font-mono font-semibold tabular-nums mt-1 text-[#161B18] dark:text-[#E8ECE9]">
                {backtestResult.metrics.profitFactor}
              </div>
              <div className="text-[11px] font-mono text-[#646D67] dark:text-[#8E9892] mt-0.5">
                {backtestResult.metrics.totalTrades} trades · -{Number(backtestResult.metrics.totalFrictionR ?? 0).toFixed(2)}R cost
              </div>
            </div>
            <div className="ac-surface rounded-2xl p-4">
              <div className="text-[11px] font-mono text-[#646D67] dark:text-[#8E9892]">Max Drawdown</div>
              <div className="text-lg font-mono font-semibold tabular-nums mt-1 text-amber-500">
                {backtestResult.metrics.maxDrawdownPct}%
              </div>
              <div className="text-[11px] font-mono text-[#646D67] dark:text-[#8E9892] mt-0.5">
                SL-first · {backtestResult.config.partialExitAtTp1Pct ?? 0}% TP1 exit
              </div>
            </div>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
            <div className="lg:col-span-8">
              <EquityCurveChart
                title={`Walk-Forward Equity · ${backtestResult.config.symbol} (${backtestResult.config.timeframe})`}
                subtitle={`${backtestResult.firstBarTimestamp} → ${backtestResult.lastBarTimestamp}`}
                points={backtestResult.equityCurve}
                period={eqPeriod}
                onChangePeriod={setEqPeriod}
              />
            </div>

            <div className="lg:col-span-4 ac-surface rounded-2xl p-4 sm:p-5 space-y-3">
              <h3 className="text-sm font-semibold text-[#161B18] dark:text-[#E8ECE9]">
                Session Killzone Breakdown
              </h3>
              {backtestResult.killzoneBreakdown.length === 0 ? (
                <div className="text-xs font-mono text-[#646D67] dark:text-[#8E9892]">
                  No trades triggered in window. Lower confluence or expand bars depth.
                </div>
              ) : (
                <div className="space-y-2 text-xs font-mono tabular-nums">
                  {backtestResult.killzoneBreakdown.map((kz) => (
                    <div key={kz.killzone} className="ac-surface-muted rounded-xl p-2.5 flex items-center justify-between gap-2">
                      <div>
                        <div className="text-[#161B18] dark:text-[#E8ECE9] font-medium">{kz.killzone}</div>
                        <div className="text-[10px] text-[#646D67] dark:text-[#8E9892]">
                          {kz.trades} trades · {kz.winRatePct}% WR
                        </div>
                      </div>
                      <span className={kz.netR >= 0 ? 'text-[#2A8556] dark:text-[#5DBE8A]' : 'text-rose-500'}>
                        {kz.netR >= 0 ? '+' : ''}
                        {kz.netR.toFixed(2)}R
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>

          {/* Historical Replay Log */}
          {backtestResult.trades.length > 0 && (
            <section className="ac-surface rounded-2xl p-4 sm:p-5 space-y-3">
              <h3 className="text-sm font-semibold text-[#161B18] dark:text-[#E8ECE9]">
                Walk-Forward Trade Replay ({backtestResult.trades.length} Executions)
              </h3>
              <div className="overflow-x-auto max-h-72 overflow-y-auto">
                <table className="w-full text-xs font-mono tabular-nums">
                  <thead>
                    <tr className="text-[#646D67] dark:text-[#8E9892] border-b border-black/[0.08] dark:border-white/[0.08]">
                      <th className="py-2 text-left">Entry → Exit</th>
                      <th className="py-2 text-left">Direction</th>
                      <th className="py-2 text-right">Entry</th>
                      <th className="py-2 text-right">SL / Exit</th>
                      <th className="py-2 text-right">Result</th>
                      <th className="py-2 text-left pl-4">ICT Rationale</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-black/[0.06] dark:divide-white/[0.06]">
                    {backtestResult.trades.slice(-30).reverse().map((tr) => (
                      <tr key={tr.id}>
                        <td className="py-2 text-[#646D67] dark:text-[#8E9892]">
                          {tr.entryTimestamp} → {tr.exitTimestamp}
                        </td>
                        <td className={`py-2 ${tr.direction === 'BULLISH' ? 'text-[#2A8556] dark:text-[#5DBE8A]' : 'text-rose-500'}`}>
                          {tr.direction}
                        </td>
                        <td className="py-2 text-right text-[#161B18] dark:text-[#E8ECE9]">
                          {tr.entryPrice}
                        </td>
                        <td className="py-2 text-right text-[#646D67] dark:text-[#8E9892]">
                          {tr.stopLoss} → {tr.actualExit}
                        </td>
                        <td className={`py-2 text-right font-semibold ${tr.rMultiple > 0 ? 'text-[#2A8556] dark:text-[#5DBE8A]' : tr.rMultiple < 0 ? 'text-rose-500' : 'text-amber-500'}`}>
                          {tr.rMultiple >= 0 ? '+' : ''}
                          {tr.rMultiple.toFixed(2)}R
                        </td>
                        <td className="py-2 pl-4 text-[#646D67] dark:text-[#8E9892] max-w-[260px] truncate">
                          {tr.rationale}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </section>
          )}
        </div>
      )}

      {/* Self-Training AI Epoch Intelligence */}
      <section className="ac-surface rounded-2xl p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <Sparkles className="w-4 h-4 text-[#5DBE8A]" aria-hidden="true" />
            <div>
              <h2 className="text-sm font-semibold text-[#161B18] dark:text-[#E8ECE9]">
                Autonomous Self-Training AI Epoch Telemetry
              </h2>
              <p className="text-xs text-[#646D67] dark:text-[#8E9892]">
                Continuously trains on multi-asset 65% In-Sample / 35% Out-of-Sample splits and updates RuleWeights only when sample floors pass.
              </p>
            </div>
          </div>
          <div className="text-xs font-mono text-[#646D67] dark:text-[#8E9892]">
            Cycles run: {hubState?.cycleCount ?? 0} · Epochs: {hubState?.epochHistory.length ?? 0}
          </div>
        </div>

        {!latestEpoch ? (
          <div className="ac-surface-muted rounded-xl p-4 text-xs font-mono text-[#646D67] dark:text-[#8E9892]">
            No AI Self-Training Epoch run yet. Click &ldquo;Train Self-Learning Epoch&rdquo; above to train JARVIS across all tracked Watchlist &amp; Smart Money Radar real historical bars.
          </div>
        ) : (
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
            <div className="lg:col-span-7 space-y-3">
              <div className="ac-surface-muted rounded-xl p-4 space-y-2">
                <div className="flex items-center justify-between text-xs font-mono">
                  <span className="text-[#2A8556] dark:text-[#5DBE8A] font-semibold">
                    Latest Epoch · {latestEpoch.epochId}
                  </span>
                  <span className="text-[#646D67] dark:text-[#8E9892]">
                    {latestEpoch.totalBarsProcessed} real bars · {latestEpoch.candidatesTested} policies tested
                  </span>
                </div>
                <p className="text-xs text-[#161B18] dark:text-[#E8ECE9] leading-relaxed">
                  {latestEpoch.bossSummary}
                </p>
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 pt-2 text-[11px] font-mono tabular-nums">
                  <div className="p-2 rounded-lg bg-white/50 dark:bg-black/20">
                    <div className="text-[#646D67] dark:text-[#8E9892]">OOS Win Rate</div>
                    <div className="font-semibold text-[#161B18] dark:text-[#E8ECE9]">
                      {latestEpoch.bestPolicy.oosWinRatePct}%
                    </div>
                  </div>
                  <div className="p-2 rounded-lg bg-white/50 dark:bg-black/20">
                    <div className="text-[#646D67] dark:text-[#8E9892]">OOS Expectancy</div>
                    <div className="font-semibold text-[#2A8556] dark:text-[#5DBE8A]">
                      {latestEpoch.bestPolicy.oosExpectancyR >= 0 ? '+' : ''}
                      {latestEpoch.bestPolicy.oosExpectancyR}R
                    </div>
                  </div>
                  <div className="p-2 rounded-lg bg-white/50 dark:bg-black/20">
                    <div className="text-[#646D67] dark:text-[#8E9892]">Best Gate</div>
                    <div className="font-semibold text-[#161B18] dark:text-[#E8ECE9]">
                      &ge; {latestEpoch.bestPolicy.minConfluence}/10
                    </div>
                  </div>
                  <div className="p-2 rounded-lg bg-white/50 dark:bg-black/20">
                    <div className="text-[#646D67] dark:text-[#8E9892]">Target / BE</div>
                    <div className="font-semibold text-[#161B18] dark:text-[#E8ECE9]">
                      {latestEpoch.bestPolicy.sdTargetLevel} / {latestEpoch.bestPolicy.moveSlToBeAtTp1 ? 'BE' : 'Hold'}
                    </div>
                  </div>
                </div>
              </div>

              <div className="ac-surface-muted rounded-xl p-3.5 space-y-1.5 text-xs font-mono">
                <div className="text-[11px] text-[#646D67] dark:text-[#8E9892] uppercase">
                  Sample-Gated Rule Weight Updates
                </div>
                {latestEpoch.proposedRuleUpdates.map((rw) => (
                  <div key={rw.ruleKey} className="flex items-center justify-between gap-2">
                    <span className="text-[#161B18] dark:text-[#E8ECE9] truncate">
                      {rw.ruleKey} ({rw.sampleCount}/{rw.minSamplesRequired})
                    </span>
                    <span className={rw.status === 'APPLIED' ? 'text-[#2A8556] dark:text-[#5DBE8A]' : 'text-amber-500'}>
                      {rw.weight} · {rw.status}
                    </span>
                  </div>
                ))}
              </div>
            </div>

            <div className="lg:col-span-5 ac-surface-muted rounded-xl p-4 space-y-2.5">
              <div className="flex items-center gap-1.5 text-xs font-semibold text-[#161B18] dark:text-[#E8ECE9]">
                <FlaskConical className="w-3.5 h-3.5 text-[#5DBE8A]" aria-hidden="true" />
                Autonomous Boss Activity Log
              </div>
              <div className="space-y-1.5 max-h-52 overflow-y-auto text-[11px] font-mono">
                {(hubState?.autonomousFeedLog ?? []).length === 0 ? (
                  <div className="text-[#646D67] dark:text-[#8E9892]">
                    Autonomous logs will populate as background scan &amp; training cycles run.
                  </div>
                ) : (
                  (hubState?.autonomousFeedLog ?? []).map((entry) => (
                    <div key={entry.id} className="pb-1.5 border-b border-black/[0.06] dark:border-white/[0.06]">
                      <span className="text-[#2A8556] dark:text-[#5DBE8A] mr-1.5">[{entry.kind}]</span>
                      <span className="text-[#161B18] dark:text-[#E8ECE9]">{entry.summary}</span>
                    </div>
                  ))
                )}
              </div>
            </div>
          </div>
        )}
      </section>
    </div>
  );
}
