import { useMemo, useState } from 'react';
import { Grid3X3, TrendingUp } from 'lucide-react';
import type { TradeRecord } from '../lib/learningJournal';
import {
  computeAssetSpecificScannerAdjustment,
  computePerformanceMatrix,
} from '../lib/performanceMatrix';

interface PerformanceMatrixPanelProps {
  trades: TradeRecord[];
}

export function PerformanceMatrixPanel({ trades }: PerformanceMatrixPanelProps) {
  const matrix = useMemo(() => computePerformanceMatrix(trades), [trades]);
  const [assetFilter, setAssetFilter] = useState<string>('ALL');
  const [killzoneFilter, setKillzoneFilter] = useState<string>('ALL');

  const visibleCells = useMemo(() => {
    return matrix.cells.filter((c) => {
      if (assetFilter !== 'ALL' && c.symbol !== assetFilter) return false;
      if (killzoneFilter !== 'ALL' && c.killzone !== killzoneFilter) return false;
      return true;
    });
  }, [assetFilter, killzoneFilter, matrix.cells]);

  return (
    <section
      data-testid="performance-matrix-panel"
      className="ac-surface rounded-2xl p-5 space-y-4"
    >
      <div className="flex flex-wrap items-start justify-between gap-3 pb-3 border-b border-black/[0.08] dark:border-white/[0.08]">
        <div>
          <div className="flex items-center gap-2">
            <Grid3X3 className="w-4 h-4 text-[#2A8556] dark:text-[#5DBE8A]" aria-hidden="true" />
            <h3 className="text-sm font-semibold text-[#161B18] dark:text-[#E8ECE9]">
              Per-Asset × Per-Killzone Performance Matrix &amp; SD Fit
            </h3>
          </div>
          <p className="text-xs text-[#646D67] dark:text-[#8E9892] mt-0.5">
            Breaks down win rate, profit factor, expectancy, and optimal DexterLab SD projection per market and session window; feeds live bounded weight adjustments into Scanner scoring.
          </p>
        </div>

        {matrix.bestCell && (
          <div className="text-xs font-mono text-[#2A8556] dark:text-[#5DBE8A] flex items-center gap-1.5">
            <TrendingUp className="w-3.5 h-3.5" aria-hidden="true" />
            <span>
              Top Edge: {matrix.bestCell.symbol} · {matrix.bestCell.killzone} ({matrix.bestCell.expectancyR >= 0 ? '+' : ''}
              {matrix.bestCell.expectancyR.toFixed(2)}R exp · {matrix.bestCell.recommendedSd})
            </span>
          </div>
        )}
      </div>

      {/* Global SD Projection Fit Strip */}
      {matrix.sdSummary.length > 0 && (
        <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-6 gap-2.5 text-xs font-mono tabular-nums">
          {matrix.sdSummary.map((sd) => (
            <div key={sd.sdBucket} className="ac-surface-muted rounded-xl p-2.5 space-y-0.5">
              <div className="font-semibold text-[#161B18] dark:text-[#E8ECE9]">{sd.sdBucket}</div>
              <div className="text-[11px] text-[#646D67] dark:text-[#8E9892]">
                {sd.tradesCount} trades · {sd.winRatePct}% WR
              </div>
              <div className={sd.expectancyR >= 0 ? 'text-[#2A8556] dark:text-[#5DBE8A]' : 'text-rose-500'}>
                Exp {sd.expectancyR >= 0 ? '+' : ''}
                {sd.expectancyR.toFixed(2)}R (Net {sd.netR >= 0 ? '+' : ''}
                {sd.netR.toFixed(1)}R)
              </div>
            </div>
          ))}
        </div>
      )}

      {/* Interactive Filters */}
      <div className="flex flex-wrap items-center gap-3 text-xs font-mono">
        <div className="flex items-center gap-1.5">
          <label htmlFor="matrix-asset-filter" className="text-[#646D67] dark:text-[#8E9892]">
            Asset:
          </label>
          <select
            id="matrix-asset-filter"
            value={assetFilter}
            onChange={(e) => setAssetFilter(e.target.value)}
            className="ac-surface-muted rounded-lg px-2.5 py-1 text-xs text-[#161B18] dark:text-[#E8ECE9]"
          >
            <option value="ALL">All Assets ({matrix.uniqueAssets.length})</option>
            {matrix.uniqueAssets.map((sym) => (
              <option key={sym} value={sym}>
                {sym}
              </option>
            ))}
          </select>
        </div>

        <div className="flex items-center gap-1.5">
          <label htmlFor="matrix-kz-filter" className="text-[#646D67] dark:text-[#8E9892]">
            Killzone:
          </label>
          <select
            id="matrix-kz-filter"
            value={killzoneFilter}
            onChange={(e) => setKillzoneFilter(e.target.value)}
            className="ac-surface-muted rounded-lg px-2.5 py-1 text-xs text-[#161B18] dark:text-[#E8ECE9]"
          >
            <option value="ALL">All Killzones ({matrix.uniqueKillzones.length})</option>
            {matrix.uniqueKillzones.map((kz) => (
              <option key={kz} value={kz}>
                {kz}
              </option>
            ))}
          </select>
        </div>
      </div>

      {/* Breakdown Table */}
      <div className="overflow-x-auto">
        <table className="w-full text-xs font-mono tabular-nums">
          <thead>
            <tr className="text-[#646D67] dark:text-[#8E9892] border-b border-black/[0.08] dark:border-white/[0.08]">
              <th className="py-2 text-left font-medium">Asset</th>
              <th className="py-2 text-left font-medium">Killzone</th>
              <th className="py-2 text-right font-medium">Trades</th>
              <th className="py-2 text-right font-medium">Win Rate</th>
              <th className="py-2 text-right font-medium">Profit Factor</th>
              <th className="py-2 text-right font-medium">Net R</th>
              <th className="py-2 text-right font-medium">Expectancy</th>
              <th className="py-2 text-left font-medium pl-4">Best SD</th>
              <th className="py-2 text-right font-medium">Scanner Weight</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-black/[0.06] dark:divide-white/[0.06]">
            {visibleCells.length === 0 ? (
              <tr>
                <td colSpan={9} className="py-4 text-center text-[#646D67] dark:text-[#8E9892]">
                  No trades match the selected Asset × Killzone filter yet. Log or sync paper trades to populate matrix weights.
                </td>
              </tr>
            ) : (
              visibleCells.map((cell) => {
                const adj = computeAssetSpecificScannerAdjustment({
                  matrix,
                  symbol: cell.symbol,
                  killzone: cell.killzone,
                });
                return (
                  <tr key={`${cell.symbol}:${cell.killzone}`} className="hover:bg-black/[0.02] dark:hover:bg-white/[0.02]">
                    <td className="py-2 font-semibold text-[#161B18] dark:text-[#E8ECE9]">{cell.symbol}</td>
                    <td className="py-2 text-[#646D67] dark:text-[#8E9892]">{cell.killzone}</td>
                    <td className="py-2 text-right text-[#161B18] dark:text-[#E8ECE9]">
                      {cell.tradesCount} ({cell.wins}W/{cell.losses}L)
                    </td>
                    <td className="py-2 text-right text-[#161B18] dark:text-[#E8ECE9]">{cell.winRatePct}%</td>
                    <td className="py-2 text-right text-[#161B18] dark:text-[#E8ECE9]">{cell.profitFactor.toFixed(2)}</td>
                    <td className={`py-2 text-right ${cell.netR >= 0 ? 'text-[#2A8556] dark:text-[#5DBE8A]' : 'text-rose-500'}`}>
                      {cell.netR >= 0 ? '+' : ''}
                      {cell.netR.toFixed(2)}R
                    </td>
                    <td className={`py-2 text-right ${cell.expectancyR >= 0 ? 'text-[#2A8556] dark:text-[#5DBE8A]' : 'text-rose-500'}`}>
                      {cell.expectancyR >= 0 ? '+' : ''}
                      {cell.expectancyR.toFixed(2)}R
                    </td>
                    <td className="py-2 pl-4 text-teal-700 dark:text-cyan-300">{cell.recommendedSd}</td>
                    <td
                      className={`py-2 text-right font-semibold ${
                        adj.delta > 0
                          ? 'text-[#2A8556] dark:text-[#5DBE8A]'
                          : adj.delta < 0
                            ? 'text-rose-500'
                            : 'text-[#646D67] dark:text-[#8E9892]'
                      }`}
                    >
                      {adj.delta > 0 ? `+${adj.delta.toFixed(2)}` : adj.delta.toFixed(2)}
                    </td>
                  </tr>
                );
              })
            )}
          </tbody>
        </table>
      </div>
    </section>
  );
}
