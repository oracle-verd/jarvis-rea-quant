import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Activity,
  ArrowUpRight,
  ChevronDown,
  ChevronUp,
  Layers,
  RefreshCw,
  Search,
  ShieldAlert,
  Sparkles,
  Zap,
} from 'lucide-react';
import { parseJsonResponseSafe } from '../lib/httpUtils';
import {
  type WeltradeCategory,
  type WeltradeFleetItem,
  type WeltradeFleetSnapshot,
} from '../lib/weltradeFleet';
import { SectionGuidePanel } from './SectionGuidePanel';
import { type TradingWorkspace } from './types';

interface WeltradeSyntxViewProps {
  activeWorkspace?: TradingWorkspace | null;
  onRefreshWorkspaceState?: () => Promise<void>;
  onOpenAssetInIctDesk: (symbol: string) => void;
}

type CategoryFilter = 'ALL' | 'ACTIONABLE' | WeltradeCategory;

const CATEGORY_TABS: { id: CategoryFilter; label: string }[] = [
  { id: 'ALL', label: 'All 41 SyntX' },
  { id: 'ACTIONABLE', label: 'Actionable Setups' },
  { id: 'PAINX', label: 'PainX / MAX' },
  { id: 'GAINX', label: 'GainX / MAX' },
  { id: 'FX_VOL', label: 'FX-Vol' },
  { id: 'SFX_VOL', label: 'SFX-Vol' },
  { id: 'FLIPX', label: 'FlipX / Quad / Fibo' },
  { id: 'BREAK_SWITCH_TREND', label: 'Break / Switch / Trend' },
];

function statusBadgeClass(status: WeltradeFleetItem['status']): string {
  switch (status) {
    case 'EXECUTE':
      return 'bg-emerald-500/15 text-[#2A8556] dark:text-emerald-300 border-emerald-500/45';
    case 'LIMIT_POI':
      return 'bg-teal-500/15 text-teal-700 dark:text-cyan-300 border-teal-500/40';
    case 'CONDITIONAL':
      return 'bg-sky-500/15 text-sky-700 dark:text-sky-200 border-sky-500/40';
    case 'WATCH':
      return 'bg-amber-500/15 text-amber-700 dark:text-amber-200 border-amber-500/40';
    default:
      return 'bg-black/5 dark:bg-white/5 text-[#646D67] dark:text-[#8E9892] border-black/15 dark:border-white/15';
  }
}

export function WeltradeSyntxView({
  activeWorkspace,
  onRefreshWorkspaceState,
  onOpenAssetInIctDesk,
}: WeltradeSyntxViewProps) {
  const [fleet, setFleet] = useState<WeltradeFleetSnapshot | null>(null);
  const [loading, setLoading] = useState(true);
  const [scanningBatch, setScanningBatch] = useState(false);
  const [refreshingSymbol, setRefreshingSymbol] = useState<string | null>(null);
  const [stagingSymbol, setStagingSymbol] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [category, setCategory] = useState<CategoryFilter>('ALL');
  const [searchQuery, setSearchQuery] = useState('');
  const [expandedRules, setExpandedRules] = useState<Record<string, boolean>>({});

  const fetchFleet = useCallback(async (withQuotes = true) => {
    try {
      const resp = await fetch(`/api/weltrade/fleet?quotes=${withQuotes ? '1' : '0'}`);
      if (!resp.ok) throw new Error(`Fleet HTTP ${resp.status}`);
      const data = await parseJsonResponseSafe<WeltradeFleetSnapshot & { error?: string }>(
        resp,
        'Weltrade SyntX Fleet',
      );
      if (data.ok) {
        setFleet(data);
        setError(null);
      } else {
        setError(data.error ?? 'Could not load Weltrade SyntX fleet.');
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Weltrade SyntX fleet request failed.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void fetchFleet(true);
    const id = window.setInterval(() => {
      if (typeof document !== 'undefined' && document.visibilityState !== 'visible') return;
      void fetchFleet(false);
    }, 20_000);
    return () => window.clearInterval(id);
  }, [fetchFleet]);

  async function handleScanNextBatch() {
    if (scanningBatch) return;
    setScanningBatch(true);
    setFeedback(null);
    setError(null);
    try {
      const resp = await fetch('/api/weltrade/fleet/scan', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ batchSize: 4 }),
      });
      const data = await parseJsonResponseSafe<WeltradeFleetSnapshot & { error?: string }>(
        resp,
        'Weltrade SyntX batch scan',
      );
      if (resp.ok && data.ok) {
        setFleet(data);
        setFeedback(
          `Batch scan complete — ${data.summary.analyzedWithBars}/${data.summary.totalInstruments} instruments analyzed with full OHLCV bars.`,
        );
      } else {
        setError(data.error ?? 'Batch scan hit temporary upstream cooldown.');
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Batch scan failed.');
    } finally {
      setScanningBatch(false);
    }
  }

  async function handleRefreshSingle(symbol: string) {
    if (refreshingSymbol) return;
    setRefreshingSymbol(symbol);
    setFeedback(null);
    try {
      const resp = await fetch('/api/weltrade/fleet/analyze-one', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ symbol }),
      });
      const data = await parseJsonResponseSafe<{
        ok?: boolean;
        error?: string;
        item?: WeltradeFleetItem;
        fleet?: WeltradeFleetSnapshot;
      }>(resp, 'Single Weltrade refresh');
      if (resp.ok && data.ok && data.fleet) {
        setFleet(data.fleet);
        setFeedback(`Refreshed ${symbol} with live 5M + 15M ICT/DexterLab analysis.`);
      } else {
        setError(data.error ?? `Failed to refresh ${symbol}.`);
      }
    } finally {
      setRefreshingSymbol(null);
    }
  }

  async function handleStagePaperTrade(item: WeltradeFleetItem) {
    if (
      stagingSymbol ||
      item.entryPrice === null ||
      item.stopLoss === null ||
      item.tp1 === null ||
      item.tp2 === null ||
      item.bias === 'NEUTRAL'
    ) {
      return;
    }
    setStagingSymbol(item.symbol);
    setFeedback(null);
    setError(null);
    try {
      const side: 'LONG' | 'SHORT' = item.bias === 'BULLISH' ? 'LONG' : 'SHORT';
      const maxRisk = activeWorkspace?.maxRiskPct ?? 1.0;
      const riskPct =
        item.status === 'EXECUTE' || item.status === 'LIMIT_POI'
          ? maxRisk
          : Math.max(0.25, Math.round((maxRisk / 2) * 100) / 100);
      const resp = await fetch('/api/paper-desk/open', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          symbol: item.symbol,
          side,
          entryPrice: item.entryPrice,
          stopLoss: item.stopLoss,
          tp1: item.tp1,
          tp2: item.tp2,
          tp3: item.tp3 ?? undefined,
          riskPct,
          partialTp1Pct: 50,
          confluenceScore: item.confluenceScore,
          source: 'SCANNER_SIGNAL',
          killzone: '24/7 Weltrade SyntX',
          rationale: `${item.entryModel}: ${item.operatorGuide}`,
        }),
      });
      const data = await parseJsonResponseSafe<{ ok?: boolean; error?: string }>(
        resp,
        'Stage Weltrade Paper Trade',
      );
      if (resp.ok && data.ok) {
        setFeedback(`Staged ${side} ${item.label} @ ${item.entryPrice} (${riskPct.toFixed(2)}% risk) to Paper Desk.`);
        await onRefreshWorkspaceState?.();
      } else {
        setError(data.error ?? 'Could not stage paper trade.');
      }
    } finally {
      setStagingSymbol(null);
    }
  }

  const filteredItems = useMemo(() => {
    const items = fleet?.items ?? [];
    const q = searchQuery.trim().toLowerCase();
    return items.filter((item) => {
      if (category === 'ACTIONABLE') {
        if (item.status !== 'EXECUTE' && item.status !== 'LIMIT_POI' && item.status !== 'CONDITIONAL') {
          return false;
        }
      } else if (category !== 'ALL' && item.category !== category) {
        return false;
      }
      if (!q) return true;
      return (
        item.code.toLowerCase().includes(q) ||
        item.label.toLowerCase().includes(q) ||
        item.entryModel.toLowerCase().includes(q) ||
        item.operatorGuide.toLowerCase().includes(q)
      );
    });
  }, [category, fleet?.items, searchQuery]);

  const summary = fleet?.summary;

  return (
    <div className="space-y-5" data-testid="weltrade-syntx-view">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h2 className="text-lg font-display font-semibold tracking-tight text-[#161B18] dark:text-[#E8ECE9]">
            Weltrade SyntX 24/7 Fleet Analyst (All 41 Synthetic Indices)
          </h2>
          <p className="text-xs text-[#646D67] dark:text-[#8E9892] mt-0.5">
            Continuous paced analysis across PainX, GainX, MAX-PainX/GainX, FX-Vol, SFX-Vol, FlipX, QuadX, FiboX, BreakX, SwitchX &amp; TrendX with per-asset ICT + DexterLab execution guides.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => void fetchFleet(true)}
            className="ac-glass-btn inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-medium cursor-pointer"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} aria-hidden="true" />
            Sync WS Quotes
          </button>
          <button
            type="button"
            data-testid="weltrade-scan-batch-btn"
            disabled={scanningBatch}
            onClick={() => void handleScanNextBatch()}
            className="ac-primary-btn inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-xl text-xs font-medium disabled:opacity-50 cursor-pointer"
          >
            <Sparkles className="w-3.5 h-3.5" aria-hidden="true" />
            {scanningBatch ? 'Scanning Batch...' : 'Scan Next 4 Assets'}
          </button>
        </div>
      </div>

      <SectionGuidePanel sectionId="weltrade" />

      {/* Fleet Coverage & Action KPI Strip */}
      <section className="grid grid-cols-2 md:grid-cols-5 gap-3">
        <div className="ac-surface rounded-2xl p-3.5">
          <div className="text-[10px] font-mono uppercase tracking-wider text-[#646D67] dark:text-[#8E9892]">
            Canonical SyntX Fleet
          </div>
          <div className="font-display text-xl font-semibold tabular-nums text-[#161B18] dark:text-[#E8ECE9] mt-1">
            {summary?.analyzedWithBars ?? 0} / {summary?.totalInstruments ?? 41}
          </div>
          <div className="text-[11px] font-mono text-[#646D67] dark:text-[#8E9892]">
            {fleet?.scanning ? `Background scan: ${fleet.scanProgress.currentSymbol ?? 'active'}` : 'Cached & live ready'}
          </div>
        </div>

        <div className="ac-surface rounded-2xl p-3.5">
          <div className="text-[10px] font-mono uppercase tracking-wider text-[#646D67] dark:text-[#8E9892]">
            Execute / Limit POI
          </div>
          <div className="font-display text-xl font-semibold tabular-nums text-[#2A8556] dark:text-[#5DBE8A] mt-1">
            {(summary?.executeCount ?? 0) + (summary?.limitCount ?? 0)}
          </div>
          <div className="text-[11px] font-mono text-[#646D67] dark:text-[#8E9892]">
            {summary?.executeCount ?? 0} live · {summary?.limitCount ?? 0} limits
          </div>
        </div>

        <div className="ac-surface rounded-2xl p-3.5">
          <div className="text-[10px] font-mono uppercase tracking-wider text-[#646D67] dark:text-[#8E9892]">
            Conditional Triggers
          </div>
          <div className="font-display text-xl font-semibold tabular-nums text-sky-700 dark:text-sky-300 mt-1">
            {summary?.conditionalCount ?? 0}
          </div>
          <div className="text-[11px] font-mono text-[#646D67] dark:text-[#8E9892]">
            Awaiting 1M/5M CISD
          </div>
        </div>

        <div className="ac-surface rounded-2xl p-3.5">
          <div className="text-[10px] font-mono uppercase tracking-wider text-[#646D67] dark:text-[#8E9892]">
            Mean Confluence
          </div>
          <div className="font-display text-xl font-semibold tabular-nums text-teal-700 dark:text-cyan-300 mt-1">
            {summary?.avgConfluence?.toFixed(1) ?? '0.0'} / 10
          </div>
          <div className="text-[11px] font-mono text-[#646D67] dark:text-[#8E9892]">
            ICT 2022 + DexterLab SD
          </div>
        </div>

        <div className="ac-surface rounded-2xl p-3.5 col-span-2 md:col-span-1">
          <div className="text-[10px] font-mono uppercase tracking-wider text-[#646D67] dark:text-[#8E9892]">
            Rate-Limit Guard
          </div>
          <div className="font-display text-sm font-semibold tabular-nums text-[#161B18] dark:text-[#E8ECE9] mt-1.5 truncate">
            {fleet?.rateLimitedUntilUtc ? 'Cooldown Active' : 'Healthy / Paced'}
          </div>
          <div className="text-[11px] font-mono text-[#646D67] dark:text-[#8E9892] truncate">
            {fleet?.rateLimitedUntilUtc
              ? `Until ${new Date(fleet.rateLimitedUntilUtc).toLocaleTimeString()}`
              : 'Auto-sweeping 2 assets/22s'}
          </div>
        </div>
      </section>

      {/* Filter & Search Bar */}
      <section className="ac-surface rounded-2xl p-3.5 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-1.5">
            {CATEGORY_TABS.map((tab) => (
              <button
                key={tab.id}
                type="button"
                data-testid={`weltrade-filter-${tab.id}`}
                onClick={() => setCategory(tab.id)}
                className={`px-2.5 py-1.5 rounded-xl text-xs font-mono cursor-pointer transition-colors ${
                  category === tab.id
                    ? 'bg-[#1C211E] text-white dark:bg-[#2C322E] dark:text-[#5DBE8A] border border-[#5DBE8A]/45 font-semibold'
                    : 'ac-glass-btn text-[#646D67] dark:text-[#8E9892]'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>

          <div className="relative w-full sm:w-64">
            <Search className="w-3.5 h-3.5 absolute left-3 top-1/2 -translate-y-1/2 text-[#646D67]" aria-hidden="true" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Filter PainX, FX-Vol, FlipX..."
              className="w-full bg-white dark:bg-[#0B100E] border border-black/15 dark:border-white/15 rounded-xl pl-8 pr-3 py-1.5 text-xs font-mono text-[#161B18] dark:text-[#E8ECE9]"
            />
          </div>
        </div>

        {feedback && (
          <div role="status" className="p-2.5 rounded-xl bg-emerald-500/10 border border-emerald-500/35 text-xs font-mono text-[#2A8556] dark:text-[#5DBE8A]">
            {feedback}
          </div>
        )}
        {error && (
          <div role="alert" className="p-2.5 rounded-xl bg-rose-500/10 border border-rose-500/35 text-xs font-mono text-rose-700 dark:text-rose-200">
            {error}
          </div>
        )}
      </section>

      {/* Instruments Grid */}
      {loading && !fleet ? (
        <div className="ac-surface rounded-2xl p-8 text-center text-xs font-mono text-[#646D67] dark:text-[#8E9892]">
          Loading Weltrade SyntX fleet intelligence...
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
          {filteredItems.map((item) => {
            const rulesOpen = Boolean(expandedRules[item.symbol]);
            const canStage =
              (item.status === 'EXECUTE' || item.status === 'LIMIT_POI') &&
              item.entryPrice !== null &&
              item.stopLoss !== null &&
              item.tp1 !== null &&
              item.tp2 !== null;

            return (
              <article
                key={item.symbol}
                data-testid={`weltrade-card-${item.code}`}
                className="ac-surface rounded-2xl p-4 flex flex-col justify-between gap-3"
              >
                <div className="space-y-3">
                  {/* Card Header */}
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <div className="flex items-center gap-2">
                        <h3 className="font-display text-sm font-semibold text-[#161B18] dark:text-[#E8ECE9] truncate">
                          {item.label}
                        </h3>
                        <span className="text-[10px] font-mono text-[#646D67] dark:text-[#8E9892] uppercase">
                          {item.category.replace(/_/g, '/')}
                        </span>
                      </div>
                      <div className="flex flex-wrap items-center gap-2 text-[11px] font-mono tabular-nums mt-0.5">
                        <span className="text-teal-700 dark:text-cyan-300 font-semibold">
                          Spot {item.spotPrice !== null ? item.spotPrice.toFixed(item.precision) : 'Syncing'}
                        </span>
                        {item.bid !== null && item.ask !== null && (
                          <span className="text-[#646D67] dark:text-[#8E9892]">
                            B:{item.bid.toFixed(item.precision)} / A:{item.ask.toFixed(item.precision)}
                          </span>
                        )}
                      </div>
                    </div>

                    <div className="flex items-center gap-1.5 shrink-0">
                      <span
                        className={`px-2 py-0.5 rounded-lg border font-mono text-[10px] font-semibold ${statusBadgeClass(item.status)}`}
                      >
                        {item.status.replace('_', ' ')}
                      </span>
                      <span className="px-2 py-0.5 rounded-lg ac-surface-muted font-mono tabular-nums text-[11px] font-semibold text-[#161B18] dark:text-[#E8ECE9]">
                        {item.confluenceScore}/10
                      </span>
                    </div>
                  </div>

                  {/* ICT Structure Tags */}
                  <div className="flex flex-wrap items-center gap-1.5 text-[10px] font-mono">
                    <span
                      className={`px-2 py-0.5 rounded border ${
                        item.bias === 'BULLISH'
                          ? 'border-emerald-500/35 bg-emerald-500/10 text-[#2A8556] dark:text-emerald-300'
                          : item.bias === 'BEARISH'
                            ? 'border-rose-500/35 bg-rose-500/10 text-rose-700 dark:text-rose-300'
                            : 'border-black/15 dark:border-white/15 text-[#646D67] dark:text-[#8E9892]'
                      }`}
                    >
                      {item.bias}
                    </span>
                    <span className="px-2 py-0.5 rounded ac-surface-muted text-[#161B18] dark:text-[#CBD3CE]">
                      {item.pdZone}
                    </span>
                    <span className="px-2 py-0.5 rounded ac-surface-muted text-[#646D67] dark:text-[#8E9892]">
                      PO3: {item.po3Phase}
                    </span>
                  </div>

                  {/* Trade Levels Grid (2x2 so high-digit SyntX prices never clip) */}
                  <div className="grid grid-cols-2 gap-1.5 text-[11px] font-mono tabular-nums">
                    <div className="ac-surface-muted rounded-lg px-2.5 py-1.5">
                      <div className="text-[9px] text-[#646D67] dark:text-[#8E9892]">ENTRY</div>
                      <div className="text-teal-700 dark:text-cyan-300 font-semibold">
                        {item.entryPrice !== null ? item.entryPrice.toFixed(item.precision) : '—'}
                      </div>
                    </div>
                    <div className="ac-surface-muted rounded-lg px-2.5 py-1.5">
                      <div className="text-[9px] text-[#646D67] dark:text-[#8E9892]">HARD SL</div>
                      <div className="text-rose-600 dark:text-rose-300 font-semibold">
                        {item.stopLoss !== null ? item.stopLoss.toFixed(item.precision) : '—'}
                      </div>
                    </div>
                    <div className="ac-surface-muted rounded-lg px-2.5 py-1.5">
                      <div className="text-[9px] text-[#646D67] dark:text-[#8E9892]">TP1 (-1.0 SD)</div>
                      <div className="text-[#2A8556] dark:text-emerald-300 font-semibold">
                        {item.tp1 !== null ? item.tp1.toFixed(item.precision) : '—'}
                        {item.rrTp1 !== null ? <span className="opacity-80"> ({item.rrTp1}R)</span> : ''}
                      </div>
                    </div>
                    <div className="ac-surface-muted rounded-lg px-2.5 py-1.5">
                      <div className="text-[9px] text-[#646D67] dark:text-[#8E9892]">TP2 (-2.0 SD)</div>
                      <div className="text-[#2A8556] dark:text-emerald-300 font-semibold">
                        {item.tp2 !== null ? item.tp2.toFixed(item.precision) : '—'}
                        {item.rrTp2 !== null ? <span className="opacity-80"> ({item.rrTp2}R)</span> : ''}
                      </div>
                    </div>
                  </div>

                  {/* Operator Action Guide */}
                  <div className="ac-surface-muted rounded-xl p-2.5 space-y-1 text-xs">
                    <div className="flex items-center justify-between gap-2 text-[10px] font-mono uppercase tracking-wider text-[#2A8556] dark:text-[#5DBE8A] font-semibold">
                      <span className="inline-flex items-center gap-1">
                        <Zap className="w-3 h-3" aria-hidden="true" />
                        Operator Guide ({item.entryModel})
                      </span>
                      <span className="text-[#646D67] dark:text-[#8E9892]">{item.feedSource}</span>
                    </div>
                    <p className="text-[#161B18] dark:text-[#E8ECE9] leading-relaxed text-[12px]">
                      {item.operatorGuide}
                    </p>
                    {item.spikeAlert !== item.operatorGuide && (
                      <div className="pt-1 border-t border-black/[0.06] dark:border-white/[0.06] flex items-start gap-1.5 text-[11px] font-mono text-amber-700 dark:text-amber-300">
                        <ShieldAlert className="w-3.5 h-3.5 shrink-0 mt-0.5" aria-hidden="true" />
                        <span>{item.spikeAlert}</span>
                      </div>
                    )}
                  </div>

                  {/* Expandable ICT Rule Checklist */}
                  <div>
                    <button
                      type="button"
                      onClick={() =>
                        setExpandedRules((prev) => ({ ...prev, [item.symbol]: !prev[item.symbol] }))
                      }
                      className="inline-flex items-center gap-1 text-[11px] font-mono text-[#646D67] dark:text-[#8E9892] hover:text-[#161B18] dark:hover:text-[#E8ECE9] cursor-pointer"
                    >
                      <Layers className="w-3 h-3" aria-hidden="true" />
                      {rulesOpen ? 'Hide ICT Checklist' : 'Show ICT Rule Checklist'}
                      {rulesOpen ? <ChevronUp className="w-3 h-3" /> : <ChevronDown className="w-3 h-3" />}
                    </button>

                    {rulesOpen && (
                      <ul className="mt-1.5 space-y-1 pl-2 border-l border-black/15 dark:border-white/15 text-[11px] font-mono text-[#353C38] dark:text-[#CBD3CE]">
                        {item.ruleChecklist.map((line, idx) => (
                          <li key={idx}>{line}</li>
                        ))}
                      </ul>
                    )}
                  </div>
                </div>

                {/* Action Footer */}
                <div className="pt-2 border-t border-black/[0.08] dark:border-white/[0.08] flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => onOpenAssetInIctDesk(item.symbol)}
                      className="ac-glass-btn inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl text-[11px] font-medium cursor-pointer"
                    >
                      <Activity className="w-3 h-3 text-[#2A8556] dark:text-[#5DBE8A]" aria-hidden="true" />
                      Open in ICT Desk
                    </button>
                    <button
                      type="button"
                      disabled={refreshingSymbol === item.symbol}
                      onClick={() => void handleRefreshSingle(item.symbol)}
                      className="ac-glass-btn inline-flex items-center gap-1 px-2 py-1.5 rounded-xl text-[11px] font-mono cursor-pointer disabled:opacity-50"
                      title="Fetch fresh 5M & 15M candles for this symbol"
                    >
                      <RefreshCw
                        className={`w-3 h-3 ${refreshingSymbol === item.symbol ? 'animate-spin' : ''}`}
                        aria-hidden="true"
                      />
                    </button>
                  </div>

                  {canStage && (
                    <button
                      type="button"
                      disabled={stagingSymbol === item.symbol}
                      onClick={() => void handleStagePaperTrade(item)}
                      className="ac-primary-btn inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl text-[11px] font-medium cursor-pointer disabled:opacity-50"
                    >
                      <ArrowUpRight className="w-3 h-3" aria-hidden="true" />
                      {stagingSymbol === item.symbol ? 'Staging...' : 'Stage Paper'}
                    </button>
                  )}
                </div>
              </article>
            );
          })}
        </div>
      )}
    </div>
  );
}
