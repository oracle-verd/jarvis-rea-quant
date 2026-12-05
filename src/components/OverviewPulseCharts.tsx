import { useId } from 'react';
import { EquityPeriodFilter, EquityPoint, sliceEquityByPeriod } from '../lib/backtestEngine';

interface EquityCurveChartProps {
  title: string;
  subtitle?: string;
  points: EquityPoint[];
  period: EquityPeriodFilter;
  onChangePeriod: (period: EquityPeriodFilter) => void;
  periodOptions?: EquityPeriodFilter[];
  valueMode?: 'USD' | 'R';
  height?: number;
}

export function EquityCurveChart({
  title,
  subtitle,
  points,
  period,
  onChangePeriod,
  periodOptions = ['7D', '30D', '90D', 'ALL'],
  valueMode = 'USD',
  height = 190,
}: EquityCurveChartProps) {
  const gradId = useId().replace(/:/g, '');
  const sliced = sliceEquityByPeriod(points, period);
  const values = sliced.map((p) => (valueMode === 'R' ? p.cumulativeR : p.equityUsd));

  const latestVal = values.length > 0 ? values[values.length - 1] : 0;
  const firstVal = values.length > 0 ? values[0] : 0;
  const delta = latestVal - firstVal;
  const positive = delta >= 0;

  const width = 640;
  const padX = 14;
  const padY = 16;
  const plotW = width - padX * 2;
  const plotH = height - padY * 2;

  const minV = values.length > 0 ? Math.min(...values) : 0;
  const maxV = values.length > 0 ? Math.max(...values) : 1;
  const span = Math.max(maxV - minV, valueMode === 'R' ? 0.5 : 10);

  const coords = sliced.map((pt, idx) => {
    const val = valueMode === 'R' ? pt.cumulativeR : pt.equityUsd;
    const x =
      sliced.length <= 1 ? padX + plotW / 2 : padX + (idx / (sliced.length - 1)) * plotW;
    const y = padY + plotH - ((val - minV) / span) * plotH;
    return { x, y, pt, val };
  });

  const linePath =
    coords.length > 0
      ? coords.map((c, idx) => `${idx === 0 ? 'M' : 'L'} ${c.x.toFixed(1)} ${c.y.toFixed(1)}`).join(' ')
      : '';
  const areaPath =
    coords.length > 0
      ? `${linePath} L ${coords[coords.length - 1].x.toFixed(1)} ${(height - padY).toFixed(1)} L ${coords[0].x.toFixed(1)} ${(height - padY).toFixed(1)} Z`
      : '';

  const strokeColor = positive ? '#5DBE8A' : '#EF4444';

  return (
    <div className="ac-surface rounded-2xl p-4 sm:p-5 space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <div className="text-[11px] font-mono uppercase tracking-wider text-[#646D67] dark:text-[#8E9892]">
            {title}
          </div>
          <div className="flex items-baseline gap-2.5 mt-1">
            <span className="text-xl sm:text-2xl font-display font-semibold tabular-nums text-[#161B18] dark:text-[#E8ECE9]">
              {valueMode === 'R'
                ? `${latestVal >= 0 ? '+' : ''}${latestVal.toFixed(2)}R`
                : `$${latestVal.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`}
            </span>
            {sliced.length > 1 && (
              <span
                className={`text-xs font-mono tabular-nums ${
                  positive ? 'text-[#2A8556] dark:text-[#5DBE8A]' : 'text-rose-500'
                }`}
              >
                {positive ? '+' : ''}
                {valueMode === 'R'
                  ? `${delta.toFixed(2)}R`
                  : `${firstVal > 0 ? ((delta / firstVal) * 100).toFixed(2) : '0.00'}%`}
              </span>
            )}
          </div>
          {subtitle && (
            <div className="text-xs text-[#646D67] dark:text-[#8E9892] mt-0.5">{subtitle}</div>
          )}
        </div>

        <div
          role="group"
          aria-label={`${title} timeframe slicer`}
          className="ac-segmented inline-flex items-center gap-0.5"
        >
          {periodOptions.map((opt) => {
            const active = period === opt;
            return (
              <button
                key={opt}
                type="button"
                onClick={() => onChangePeriod(opt)}
                className={`ac-segmented-item px-2.5 py-1 text-[11px] font-mono font-medium cursor-pointer whitespace-nowrap ${
                  active
                    ? 'ac-segmented-item-active'
                    : 'text-[#646D67] dark:text-[#8E9892] hover:text-[#161B18] dark:hover:text-[#E8ECE9]'
                }`}
              >
                {opt}
              </button>
            );
          })}
        </div>
      </div>

      {coords.length < 2 ? (
        <div
          style={{ height }}
          className="ac-surface-muted rounded-xl flex items-center justify-center text-xs font-mono text-[#646D67] dark:text-[#8E9892]"
        >
          Run a historical backtest or log trades to plot performance trajectory.
        </div>
      ) : (
        <div className="w-full overflow-hidden">
          <svg
            viewBox={`0 0 ${width} ${height}`}
            className="w-full h-auto block"
            role="img"
            aria-label={`${title} performance curve`}
          >
            <defs>
              <linearGradient id={`area-${gradId}`} x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stopColor={strokeColor} stopOpacity="0.28" />
                <stop offset="100%" stopColor={strokeColor} stopOpacity="0.01" />
              </linearGradient>
            </defs>

            {[0.25, 0.5, 0.75].map((ratio) => {
              const y = padY + plotH * ratio;
              return (
                <line
                  key={ratio}
                  x1={padX}
                  y1={y}
                  x2={width - padX}
                  y2={y}
                  stroke="currentColor"
                  className="text-black/[0.06] dark:text-white/[0.06]"
                  strokeDasharray="3 4"
                />
              );
            })}

            <path d={areaPath} fill={`url(#area-${gradId})`} />
            <path
              d={linePath}
              fill="none"
              stroke={strokeColor}
              strokeWidth="2.2"
              strokeLinecap="round"
              strokeLinejoin="round"
            />

            {coords.length <= 28 &&
              coords.map((c, idx) => (
                <circle
                  key={idx}
                  cx={c.x}
                  cy={c.y}
                  r={idx === coords.length - 1 ? 4 : 2.3}
                  fill={strokeColor}
                  className={idx === coords.length - 1 ? 'opacity-100' : 'opacity-70'}
                />
              ))}
          </svg>
          <div className="flex items-center justify-between text-[11px] font-mono text-[#646D67] dark:text-[#8E9892] px-1 mt-1 tabular-nums">
            <span>{sliced[0]?.timestamp}</span>
            <span>Peak Max DD {Math.max(...sliced.map((s) => s.drawdownPct), 0).toFixed(2)}%</span>
            <span>{sliced[sliced.length - 1]?.timestamp}</span>
          </div>
        </div>
      )}
    </div>
  );
}

interface RiskAllocationDonutProps {
  startingCapitalUsd: number;
  currentEquityUsd: number;
  openRiskUsd: number;
  openRiskPct: number;
  availableCapitalUsd: number;
  openPositionsCount: number;
  todayRealizedR: number;
  dailyLossLockR: number;
}

export function RiskAllocationDonut({
  currentEquityUsd,
  openRiskUsd,
  openRiskPct,
  availableCapitalUsd,
  openPositionsCount,
  todayRealizedR,
  dailyLossLockR,
}: RiskAllocationDonutProps) {
  // Represent risk utilization vs remaining daily risk budget (e.g. max 3.0% simultaneous or 2.0R lock)
  const capPct = Math.min(100, Math.max(0, (openRiskPct / 3.0) * 100));
  const radius = 44;
  const circ = 2 * Math.PI * radius;
  const activeStroke = (capPct / 100) * circ;

  return (
    <div className="ac-surface rounded-2xl p-4 sm:p-5 flex flex-col justify-between gap-4">
      <div>
        <div className="text-[11px] font-mono uppercase tracking-wider text-[#646D67] dark:text-[#8E9892]">
          Risk &amp; Capital Allocation
        </div>
        <div className="text-sm font-medium text-[#161B18] dark:text-[#E8ECE9] mt-0.5">
          Open Risk Exposure vs. Reserve
        </div>
      </div>

      <div className="flex items-center gap-5">
        <div className="relative w-28 h-28 shrink-0">
          <svg viewBox="0 0 110 110" className="w-full h-full -rotate-90">
            <circle
              cx="55"
              cy="55"
              r={radius}
              fill="none"
              stroke="currentColor"
              strokeWidth="10"
              className="text-black/[0.07] dark:text-white/[0.08]"
            />
            <circle
              cx="55"
              cy="55"
              r={radius}
              fill="none"
              stroke={openRiskPct > 2.0 ? '#F59E0B' : '#5DBE8A'}
              strokeWidth="10"
              strokeLinecap="round"
              strokeDasharray={`${activeStroke.toFixed(1)} ${circ.toFixed(1)}`}
            />
          </svg>
          <div className="absolute inset-0 flex flex-col items-center justify-center text-center">
            <span className="text-sm font-mono font-semibold tabular-nums text-[#161B18] dark:text-[#E8ECE9]">
              {openRiskPct.toFixed(2)}%
            </span>
            <span className="text-[10px] font-mono text-[#646D67] dark:text-[#8E9892]">
              AT RISK
            </span>
          </div>
        </div>

        <div className="flex-1 space-y-2 text-xs font-mono tabular-nums">
          <div className="flex items-center justify-between">
            <span className="text-[#646D67] dark:text-[#8E9892]">Equity</span>
            <span className="text-[#161B18] dark:text-[#E8ECE9] font-medium">
              ${currentEquityUsd.toLocaleString(undefined, { maximumFractionDigits: 2 })}
            </span>
          </div>
          <div className="flex items-center justify-between">
            <span className="text-[#646D67] dark:text-[#8E9892]">Active Risk ({openPositionsCount})</span>
            <span className="text-[#2A8556] dark:text-[#5DBE8A]">
              ${openRiskUsd.toLocaleString(undefined, { maximumFractionDigits: 2 })}
            </span>
          </div>
          <div className="flex items-center justify-between">
            <span className="text-[#646D67] dark:text-[#8E9892]">Reserve</span>
            <span className="text-[#161B18] dark:text-[#E8ECE9]">
              ${availableCapitalUsd.toLocaleString(undefined, { maximumFractionDigits: 2 })}
            </span>
          </div>
          <div className="flex items-center justify-between gap-3 pt-1 border-t border-black/[0.07] dark:border-white/[0.08]">
            <span className="text-[#646D67] dark:text-[#8E9892]">Session R / Cap</span>
            <span className={todayRealizedR <= dailyLossLockR ? 'text-rose-500' : 'text-[#161B18] dark:text-[#E8ECE9]'}>
              {todayRealizedR >= 0 ? '+' : ''}
              {todayRealizedR.toFixed(2)}R / {dailyLossLockR}R
            </span>
          </div>
        </div>
      </div>
    </div>
  );
}
