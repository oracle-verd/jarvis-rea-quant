import { FormEvent, useCallback, useEffect, useState } from 'react';
import {
  Activity,
  ArrowRight,
  Compass,
  Eye,
  Plus,
  RefreshCw,
  ShieldCheck,
  Target,
  TrendingDown,
  TrendingUp,
} from 'lucide-react';
import type { LiveSweepAlertBanner, LiveTickQuote } from '../hooks/useHudLiveStream';
import {
  formatRadarPrice,
  type SmartMoneyIpdaZone,
  type SmartMoneyRadarAsset,
} from '../lib/smartMoneyRadar';

interface SmartMoneyRadarSectionProps {
  onOpenAssetInIctDesk: (symbol: string) => void;
  liveTicksBySymbol?: Record<string, LiveTickQuote>;
  latestSweepAlert?: LiveSweepAlertBanner | null;
}

function zoneBadgeStyle(zone: SmartMoneyIpdaZone): string {
  if (zone === 'DEEP_DISCOUNT' || zone === 'DISCOUNT') {
    return 'bg-emerald-500/12 text-[#2A8556] dark:text-[#5DBE8A] border-emerald-500/35';
  }
  if (zone === 'DEEP_PREMIUM' || zone === 'PREMIUM') {
    return 'bg-rose-500/12 text-rose-600 dark:text-rose-300 border-rose-500/35';
  }
  if (zone === 'EQUILIBRIUM') {
    return 'bg-amber-500/12 text-amber-700 dark:text-amber-300 border-amber-500/35';
  }
  return 'bg-black/[0.04] dark:bg-white/[0.04] text-[#646D67] dark:text-[#8E9892] border-black/10 dark:border-white/10';
}

export function SmartMoneyRadarSection({
  onOpenAssetInIctDesk,
  liveTicksBySymbol = {},
  latestSweepAlert = null,
}: SmartMoneyRadarSectionProps) {
  const [assets, setAssets] = useState<SmartMoneyRadarAsset[]>([]);
  const [loading, setLoading] = useState(true);
  const [syncingAll, setSyncingAll] = useState(false);
  const [syncingSymbol, setSyncingSymbol] = useState<string | null>(null);
  const [newSymbolInput, setNewSymbolInput] = useState('');
  const [filterMode, setFilterMode] = useState<'ALL' | 'READY' | 'CUSTOM'>('ALL');
  const [feedback, setFeedback] = useState<string | null>(null);

  const loadRadar = useCallback(async (backgroundSyncIfUnresolved = false) => {
    try {
      const resp = await fetch('/api/ict/asset-radar').catch(() => null);
      if (resp?.ok) {
        const data = await resp.json();
        if (data.ok && Array.isArray(data.radar)) {
          const list = data.radar as SmartMoneyRadarAsset[];
          setAssets(list);
          if (backgroundSyncIfUnresolved && list.some((a) => a.ipdaZone === 'UNRESOLVED')) {
            void fetch('/api/ict/asset-radar/sync', {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({}),
            })
              .then((r) => (r.ok ? r.json() : null))
              .then((synced) => {
                if (synced?.ok && Array.isArray(synced.radar)) {
                  setAssets(synced.radar as SmartMoneyRadarAsset[]);
                }
              })
              .catch(() => null);
          }
        }
      }
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadRadar(true);
    const timer = window.setInterval(() => {
      void loadRadar(false);
    }, 90_000);
    return () => window.clearInterval(timer);
  }, [loadRadar]);

  useEffect(() => {
    if (!latestSweepAlert?.id) return;
    void loadRadar(false);
  }, [latestSweepAlert?.id, loadRadar]);

  async function handleSyncAll(addSymbol?: string) {
    setSyncingAll(true);
    setFeedback(null);
    try {
      const resp = await fetch('/api/ict/asset-radar/sync', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(addSymbol ? { addSymbol } : {}),
      });
      const data = await resp.json();
      if (resp.ok && data.ok && Array.isArray(data.radar)) {
        setAssets(data.radar as SmartMoneyRadarAsset[]);
        setFeedback(
          addSymbol
            ? `Added and synced ${addSymbol} into the Living Smart Money Asset Radar.`
            : `Synced ${data.radar.length} tracked assets with live IPDA & PO3 market feeds.`,
        );
      } else {
        setFeedback(data.error ?? 'Failed to sync tracked assets.');
      }
    } finally {
      setSyncingAll(false);
    }
  }

  async function handleSyncOne(symbol: string) {
    setSyncingSymbol(symbol);
    setFeedback(null);
    try {
      const resp = await fetch('/api/ict/asset-radar/sync', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ symbol }),
      });
      const data = await resp.json();
      if (resp.ok && data.ok && Array.isArray(data.radar)) {
        setAssets(data.radar as SmartMoneyRadarAsset[]);
      }
    } finally {
      setSyncingSymbol(null);
    }
  }

  async function handleAddCustomAsset(e: FormEvent) {
    e.preventDefault();
    const trimmed = newSymbolInput.trim();
    if (!trimmed || syncingAll) return;
    setNewSymbolInput('');
    await handleSyncAll(trimmed);
  }

  const filteredAssets = assets.filter((a) => {
    if (filterMode === 'READY') {
      return a.whatSmAboutToDo.readinessState === 'SETUP_READY' || a.activeCount > 0;
    }
    if (filterMode === 'CUSTOM') {
      return a.isCustomTracked || a.analysesCount > 0;
    }
    return true;
  });

  const readyCount = assets.filter((a) => a.whatSmAboutToDo.readinessState === 'SETUP_READY').length;
  const activeThesisCount = assets.reduce((acc, a) => acc + a.activeCount, 0);

  return (
    <section
      data-testid="smart-money-asset-radar"
      className="ac-surface rounded-2xl p-4 sm:p-5 space-y-4"
    >
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <div className="flex items-center gap-2 text-[11px] font-mono uppercase tracking-wider text-[#2A8556] dark:text-[#5DBE8A]">
            <Compass className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Living Algorithmic Asset Memory &amp; Smart Money Radar</span>
          </div>
          <h2 className="font-display text-base sm:text-lg font-semibold text-[#161B18] dark:text-[#E8ECE9] mt-0.5">
            All Tracked Assets ({assets.length}) · Past, Present &amp; Next Smart Money Delivery
          </h2>
          <p className="text-xs text-[#646D67] dark:text-[#8E9892] mt-0.5">
            JARVIS continuously tracks every watchlist and custom/Weltrade symbol—remembering what Smart Money swept, its active PO3 &amp; FVG phase now, and the next Draw on Liquidity.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="ac-segmented inline-flex items-center gap-0.5" role="group" aria-label="Asset Radar Filter">
            {(
              [
                { id: 'ALL', label: `All (${assets.length})` },
                { id: 'READY', label: `Ready/Active (${readyCount + activeThesisCount})` },
                { id: 'CUSTOM', label: 'Weltrade / Analyzed' },
              ] as const
            ).map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => setFilterMode(tab.id)}
                className={`ac-segmented-item px-2.5 py-1 text-[11px] font-mono cursor-pointer ${
                  filterMode === tab.id
                    ? 'ac-segmented-item-active font-medium'
                    : 'text-[#646D67] dark:text-[#8E9892]'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>

          <button
            type="button"
            data-testid="radar-sync-all-btn"
            disabled={syncingAll}
            onClick={() => void handleSyncAll()}
            className="ac-primary-btn inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-full text-xs font-medium cursor-pointer disabled:opacity-50"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${syncingAll ? 'animate-spin' : ''}`} aria-hidden="true" />
            {syncingAll ? 'Syncing All Assets...' : 'Sync All Assets'}
          </button>
        </div>
      </div>

      {/* Add Custom Asset Form */}
      <form onSubmit={handleAddCustomAsset} className="flex flex-wrap items-center gap-2">
        <label htmlFor="radar-add-asset-input" className="sr-only">
          Add custom asset symbol to Smart Money Radar
        </label>
        <input
          id="radar-add-asset-input"
          type="text"
          value={newSymbolInput}
          onChange={(e) => setNewSymbolInput(e.target.value)}
          placeholder="Track custom asset (e.g. WELTRADE:PainX-400, DERIV:VOLATILITY_100_INDEX, OANDA:NAS100USD)..."
          className="w-full sm:w-auto sm:flex-1 sm:min-w-[240px] bg-white dark:bg-[#0B100E] border border-black/15 dark:border-white/15 rounded-xl px-3 py-1.5 text-xs font-mono text-[#161B18] dark:text-[#E8ECE9] focus:outline-none focus:border-[#2A8556] dark:focus:border-[#5DBE8A]"
        />
        <button
          type="submit"
          disabled={!newSymbolInput.trim() || syncingAll}
          className="ac-glass-btn inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-xl text-xs font-medium cursor-pointer disabled:opacity-45"
        >
          <Plus className="w-3.5 h-3.5" aria-hidden="true" />
          Track Asset
        </button>
      </form>

      {feedback && (
        <div role="status" className="ac-surface-muted rounded-xl px-3.5 py-2 text-xs font-mono text-[#2A8556] dark:text-[#5DBE8A]">
          {feedback}
        </div>
      )}

      {loading && assets.length === 0 ? (
        <div className="py-8 text-center text-xs font-mono text-[#646D67] dark:text-[#8E9892]">
          Loading Smart Money Asset Radar...
        </div>
      ) : filteredAssets.length === 0 ? (
        <div className="py-8 text-center text-xs font-mono text-[#646D67] dark:text-[#8E9892]">
          No assets match this filter yet. Click &ldquo;All&rdquo; or track a custom asset above.
        </div>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-3.5">
          {filteredAssets.map((asset) => {
            const isBull = asset.whatSmIsDoing.bias === 'BULLISH';
            const isBear = asset.whatSmIsDoing.bias === 'BEARISH';
            const isReady = asset.whatSmAboutToDo.readinessState === 'SETUP_READY';
            const liveTick = liveTicksBySymbol[asset.symbol];
            const displayPrice = liveTick?.price ?? asset.currentPrice;
            const displayChangePct =
              liveTick?.changePct !== undefined ? liveTick.changePct : asset.changePct;

            return (
              <article
                key={asset.symbol}
                data-testid={`radar-asset-card-${asset.symbol.replace(/[^a-zA-Z0-9_-]/g, '_')}`}
                className="ac-surface-muted rounded-2xl p-4 space-y-3 border border-black/[0.07] dark:border-white/[0.08]"
              >
                {/* Top Strip: Symbol, Price, IPDA Zone */}
                <div className="flex flex-wrap items-start justify-between gap-2 pb-2.5 border-b border-black/[0.06] dark:border-white/[0.06]">
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-display text-sm font-semibold text-[#161B18] dark:text-[#E8ECE9]">
                        {asset.label}
                      </span>
                      <span className="text-[11px] font-mono text-[#646D67] dark:text-[#8E9892]">
                        {asset.symbol}
                      </span>
                      <span className="px-1.5 py-0.5 rounded bg-black/[0.04] dark:bg-white/[0.06] text-[10px] font-mono text-[#646D67] dark:text-[#8E9892]">
                        {asset.source}
                      </span>
                      {liveTick && (
                        <span className="px-1.5 py-0.5 rounded bg-[#5DBE8A]/15 text-[#2A8556] dark:text-[#5DBE8A] text-[10px] font-mono">
                          LIVE
                        </span>
                      )}
                    </div>
                    <div className="mt-1 flex flex-wrap items-center gap-2 text-xs font-mono tabular-nums">
                      <span className="font-semibold text-teal-700 dark:text-cyan-300">
                        {formatRadarPrice(displayPrice, asset.precision)}
                      </span>
                      {displayChangePct !== null && (
                        <span className={displayChangePct >= 0 ? 'text-[#2A8556] dark:text-[#5DBE8A]' : 'text-rose-500'}>
                          {displayChangePct >= 0 ? '+' : ''}
                          {displayChangePct.toFixed(2)}%
                        </span>
                      )}
                      {asset.ipdaEquilibrium50 !== null && (
                        <span className="text-[11px] text-[#646D67] dark:text-[#8E9892]">
                          EQ50: {formatRadarPrice(asset.ipdaEquilibrium50, asset.precision)}
                        </span>
                      )}
                    </div>
                  </div>

                  <div className="flex flex-col items-end gap-1 shrink-0">
                    <span className={`px-2 py-0.5 rounded-lg border text-[10px] font-mono font-semibold ${zoneBadgeStyle(asset.ipdaZone)}`}>
                      {asset.ipdaZone.replace(/_/g, ' ')}
                    </span>
                    <span className="text-[10px] font-mono text-[#646D67] dark:text-[#8E9892]">
                      {asset.analysesCount} analyses · {asset.winsCount}W/{asset.lossesCount}L
                    </span>
                  </div>
                </div>

                {/* 3-Stage Algo Narrative: DONE -> DOING NOW -> ABOUT TO DO */}
                <div className="space-y-2 text-xs">
                  <div className="rounded-xl bg-black/[0.025] dark:bg-white/[0.025] px-3 py-2 space-y-0.5">
                    <div className="flex items-center justify-between gap-2 text-[10px] font-mono uppercase tracking-wider text-[#646D67] dark:text-[#8E9892]">
                      <span>1. What Smart Money Did (Past)</span>
                      {asset.whatSmDid.latestOutcomeStatus && (
                        <span className="text-teal-700 dark:text-cyan-300">
                          {asset.whatSmDid.latestOutcomeStatus.replace(/_/g, ' ')}
                        </span>
                      )}
                    </div>
                    <div className="text-[#161B18] dark:text-[#E8ECE9] font-mono text-[11px]">
                      {asset.whatSmDid.latestSweepSummary}
                    </div>
                    <div className="text-[11px] text-[#646D67] dark:text-[#8E9892] line-clamp-1">
                      {asset.whatSmDid.priorThesisHeadline}
                    </div>
                  </div>

                  <div className="rounded-xl bg-black/[0.025] dark:bg-white/[0.025] px-3 py-2 space-y-0.5">
                    <div className="flex items-center justify-between gap-2 text-[10px] font-mono uppercase tracking-wider text-teal-700 dark:text-cyan-300">
                      <span className="inline-flex items-center gap-1">
                        <Eye className="w-3 h-3" aria-hidden="true" />
                        2. What Smart Money Is Doing Now
                      </span>
                      <span className="inline-flex items-center gap-1 font-semibold">
                        {isBull && <TrendingUp className="w-3 h-3 text-[#5DBE8A]" aria-hidden="true" />}
                        {isBear && <TrendingDown className="w-3 h-3 text-rose-400" aria-hidden="true" />}
                        {asset.whatSmIsDoing.bias} · {asset.whatSmIsDoing.setupScore.toFixed(1)}/10
                      </span>
                    </div>
                    <div className="text-[#161B18] dark:text-[#E8ECE9] font-mono text-[11px]">
                      {asset.whatSmIsDoing.po3Phase} · POI: {asset.whatSmIsDoing.activePoi}
                    </div>
                    <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-[#646D67] dark:text-[#8E9892]">
                      <span>{asset.whatSmIsDoing.smtStatus}</span>
                      <span className="inline-flex items-center gap-1 text-[#2A8556] dark:text-[#5DBE8A]">
                        <ShieldCheck className="w-3 h-3" aria-hidden="true" />
                        {asset.whatSmIsDoing.ipdaAlignment.replace(/_/g, ' ')}
                      </span>
                    </div>
                  </div>

                  <div
                    className={`rounded-xl px-3 py-2 space-y-0.5 border ${
                      isReady
                        ? 'bg-emerald-500/[0.07] border-emerald-500/35'
                        : 'bg-black/[0.025] dark:bg-white/[0.025] border-transparent'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2 text-[10px] font-mono uppercase tracking-wider">
                      <span className="inline-flex items-center gap-1 text-[#2A8556] dark:text-[#5DBE8A]">
                        <Target className="w-3 h-3" aria-hidden="true" />
                        3. What Smart Money Is About To Do
                      </span>
                      <span
                        className={`px-1.5 py-0.5 rounded font-semibold ${
                          isReady
                            ? 'bg-emerald-500/20 text-[#2A8556] dark:text-emerald-200'
                            : 'text-[#646D67] dark:text-[#8E9892]'
                        }`}
                      >
                        {asset.whatSmAboutToDo.readinessState.replace(/_/g, ' ')}
                      </span>
                    </div>
                    <div className="text-[#161B18] dark:text-[#E8ECE9] font-mono text-[11px]">
                      {asset.whatSmAboutToDo.nextDrawOnLiquidity}
                    </div>
                    <div className="text-[11px] text-[#353C38] dark:text-[#CBD3CE] leading-relaxed">
                      {asset.whatSmAboutToDo.conditionalTrigger}
                    </div>
                  </div>
                </div>

                {/* Footer Actions */}
                <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                  <button
                    type="button"
                    disabled={syncingSymbol === asset.symbol}
                    onClick={() => void handleSyncOne(asset.symbol)}
                    className="ac-glass-btn inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-[11px] font-mono cursor-pointer disabled:opacity-50"
                  >
                    <RefreshCw
                      className={`w-3 h-3 ${syncingSymbol === asset.symbol ? 'animate-spin' : ''}`}
                      aria-hidden="true"
                    />
                    Sync Feed
                  </button>

                  <button
                    type="button"
                    data-testid={`radar-open-ict-${asset.symbol.replace(/[^a-zA-Z0-9_-]/g, '_')}`}
                    onClick={() => onOpenAssetInIctDesk(asset.symbol)}
                    className="ac-primary-btn inline-flex items-center gap-1.5 px-3 py-1 rounded-lg text-[11px] font-medium cursor-pointer"
                  >
                    <Activity className="w-3 h-3" aria-hidden="true" />
                    Open in ICT Desk
                    <ArrowRight className="w-3 h-3" aria-hidden="true" />
                  </button>
                </div>
              </article>
            );
          })}
        </div>
      )}
    </section>
  );
}
