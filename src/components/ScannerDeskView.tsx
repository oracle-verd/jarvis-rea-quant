import { FormEvent, useEffect, useState } from 'react';
import {
  Activity,
  ArrowUpRight,
  Pause,
  Play,
  Radar,
  RefreshCw,
  ShieldAlert,
  TrendingDown,
  TrendingUp,
  Unlock,
  XCircle,
} from 'lucide-react';
import { ScannerAssetSnapshot } from '../lib/backtestEngine';
import { NonCustodialReadinessSection } from './NonCustodialReadinessSection';
import { RiskAllocationDonut } from './OverviewPulseCharts';
import {
  BrokerAdapterEnvStatus,
  BrokerAdapterId,
  ReadinessStepState,
  TradingWorkspace,
  WatchlistScanResponse,
  WorkspaceCapitalMetrics,
} from './types';

interface ScannerDeskViewProps {
  activeWorkspace: TradingWorkspace | null;
  capitalMetrics: WorkspaceCapitalMetrics | null;
  brokerEnvStatus: BrokerAdapterEnvStatus[];
  onRefreshWorkspaceState: () => Promise<void>;
  onOpenAssetInIctDesk: (symbol: string) => void;
  onToggleReadinessStep: (stepId: ReadinessStepState['id']) => Promise<void>;
  onAutoVerifyAllReadiness: () => Promise<void>;
  onUpdateBrokerGuard: (payload: {
    adapter?: BrokerAdapterId;
    orderRoutingEnabled?: boolean;
    lockToPaperOnly?: boolean;
  }) => Promise<void>;
}

export function ScannerDeskView({
  activeWorkspace,
  capitalMetrics,
  brokerEnvStatus,
  onRefreshWorkspaceState,
  onOpenAssetInIctDesk,
  onToggleReadinessStep,
  onAutoVerifyAllReadiness,
  onUpdateBrokerGuard,
}: ScannerDeskViewProps) {
  const [scanTf, setScanTf] = useState<'5M' | '15M' | '1H'>('15M');
  const [scanData, setScanData] = useState<WatchlistScanResponse | null>(null);
  const [scanning, setScanning] = useState(false);
  const [syncingPrices, setSyncingPrices] = useState(false);
  const [runningCycle, setRunningCycle] = useState(false);
  const [feedback, setFeedback] = useState<string | null>(null);

  // Quick manual paper ticket
  const [manualSymbol, setManualSymbol] = useState('CAPITALCOM:US100');
  const [manualSide, setManualSide] = useState<'LONG' | 'SHORT'>('LONG');
  const [manualEntry, setManualEntry] = useState('');
  const [manualSl, setManualSl] = useState('');
  const [manualTp1, setManualTp1] = useState('');
  const [manualTp2, setManualTp2] = useState('');
  const [submittingOrder, setSubmittingOrder] = useState(false);

  async function runScan(refresh = false, tf = scanTf) {
    setScanning(true);
    setFeedback(null);
    try {
      const resp = await fetch(`/api/scanner?timeframe=${encodeURIComponent(tf)}&refresh=${refresh ? '1' : '0'}`);
      if (resp.ok) {
        const data = (await resp.json()) as WatchlistScanResponse;
        setScanData(data);
      }
    } finally {
      setScanning(false);
    }
  }

  useEffect(() => {
    void runScan(false, scanTf);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [scanTf]);

  async function handleStageFromScanner(asset: ScannerAssetSnapshot) {
    if (asset.entry === null || asset.stopLoss === null || asset.tp1 === null || asset.tp2 === null) {
      setFeedback(`No clean POI entry levels derived for ${asset.label} yet — inspect chart in ICT Desk.`);
      return;
    }
    const resp = await fetch('/api/paper-desk/open', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        symbol: asset.symbol,
        side: asset.bias === 'BEARISH' ? 'SHORT' : 'LONG',
        entryPrice: asset.entry,
        stopLoss: asset.stopLoss,
        tp1: asset.tp1,
        tp2: asset.tp2,
        confluenceScore: asset.score,
        source: 'SCANNER_SIGNAL',
        killzone: asset.killzone,
        rationale: `${asset.poiZone} | ${asset.smtDetail}`,
      }),
    });
    const data = await resp.json();
    if (resp.ok && data.ok) {
      setFeedback(`Staged Paper ${asset.bias === 'BEARISH' ? 'SHORT' : 'LONG'} ${asset.label} @ ${asset.entry}`);
      await onRefreshWorkspaceState();
    } else {
      setFeedback(data.error ?? 'Could not open paper position.');
    }
  }

  async function handleManualOrderSubmit(e: FormEvent) {
    e.preventDefault();
    if (!manualEntry || !manualSl || submittingOrder) return;
    setSubmittingOrder(true);
    setFeedback(null);
    try {
      const entry = Number(manualEntry);
      const sl = Number(manualSl);
      const dist = Math.abs(entry - sl);
      const tp1 = manualTp1 ? Number(manualTp1) : manualSide === 'LONG' ? entry + dist : entry - dist;
      const tp2 = manualTp2 ? Number(manualTp2) : manualSide === 'LONG' ? entry + dist * 2 : entry - dist * 2;
      const resp = await fetch('/api/paper-desk/open', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          symbol: manualSymbol,
          side: manualSide,
          entryPrice: entry,
          stopLoss: sl,
          tp1,
          tp2,
          source: 'MANUAL',
          rationale: 'Operator staged ticket from Paper Desk',
        }),
      });
      const data = await resp.json();
      if (resp.ok && data.ok) {
        setFeedback(`Opened Paper ${manualSide} ${manualSymbol} @ ${entry}`);
        await onRefreshWorkspaceState();
      } else {
        setFeedback(data.error ?? 'Order rejected.');
      }
    } finally {
      setSubmittingOrder(false);
    }
  }

  async function handleClosePosition(positionId: string) {
    const resp = await fetch('/api/paper-desk/close', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ positionId }),
    });
    if (resp.ok) {
      setFeedback('Closed paper position and synced outcome to Learning Journal.');
      await onRefreshWorkspaceState();
    }
  }

  async function handleSyncLiveMarks() {
    setSyncingPrices(true);
    try {
      const resp = await fetch('/api/paper-desk/sync-live', { method: 'POST' });
      const data = await resp.json();
      if (resp.ok && data.ok) {
        setFeedback('Evaluated open paper positions against live market OHLCV prices.');
        await onRefreshWorkspaceState();
      }
    } finally {
      setSyncingPrices(false);
    }
  }

  async function handleAgentControl(payload: { agentArmed?: boolean; resetCooldown?: boolean }) {
    const resp = await fetch('/api/paper-desk/agent-control', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    const data = await resp.json();
    if (resp.ok && data.ok) {
      await onRefreshWorkspaceState();
    } else {
      setFeedback(data.error ?? 'Agent state change blocked.');
    }
  }

  async function handleRunAutonomousCycle() {
    setRunningCycle(true);
    setFeedback(null);
    try {
      const resp = await fetch('/api/autonomous/cycle', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({}),
      });
      const data = await resp.json();
      if (resp.ok && data.ok) {
        await runScan(false, scanTf);
        await onRefreshWorkspaceState();
        setFeedback(
          data.autoOpenedSymbol
            ? `Autonomous Boss cycle finished -> Auto-staged ${data.autoOpenedSymbol} within 1.00% risk cap.`
            : `Autonomous Boss cycle finished (${data.closedCount ?? 0} positions closed).`,
        );
      }
    } finally {
      setRunningCycle(false);
    }
  }

  const openPositions = activeWorkspace?.paperPositions.filter((p) => p.status === 'OPEN') ?? [];
  const closedPositions = activeWorkspace?.paperPositions.filter((p) => p.status === 'CLOSED').slice(0, 6) ?? [];

  return (
    <div className="space-y-6" data-testid="scanner-desk-view">
      {/* Header + Controls */}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <div className="text-[11px] font-mono uppercase tracking-wider text-[#646D67] dark:text-[#8E9892]">
            01 / SCAN &amp; 03 / ROTATE
          </div>
          <h1 className="font-display text-xl sm:text-2xl font-semibold text-[#161B18] dark:text-[#E8ECE9] tracking-tight">
            Network Pulse Killzone Scanner &amp; Paper Execution Desk
          </h1>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <div className="ac-segmented inline-flex items-center gap-0.5">
            {(['5M', '15M', '1H'] as const).map((tf) => (
              <button
                key={tf}
                type="button"
                onClick={() => setScanTf(tf)}
                className={`ac-segmented-item px-2.5 py-1 text-[11px] font-mono font-medium cursor-pointer ${
                  scanTf === tf
                    ? 'ac-segmented-item-active'
                    : 'text-[#646D67] dark:text-[#8E9892]'
                }`}
              >
                {tf}
              </button>
            ))}
          </div>

          <button
            type="button"
            disabled={scanning}
            onClick={() => void runScan(true, scanTf)}
            className="ac-glass-btn inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-full text-xs font-medium cursor-pointer"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${scanning ? 'animate-spin' : ''}`} aria-hidden="true" />
            {scanning ? 'Scanning 8 Assets...' : 'Live Scan'}
          </button>

          <button
            type="button"
            disabled={runningCycle}
            onClick={() => void handleRunAutonomousCycle()}
            className="ac-primary-btn inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-full text-xs font-medium cursor-pointer"
          >
            <Radar className="w-3.5 h-3.5" aria-hidden="true" />
            {runningCycle ? 'Running Boss Cycle...' : 'Run Autonomous Cycle'}
          </button>
        </div>
      </div>

      {feedback && (
        <div role="status" className="ac-surface rounded-xl px-4 py-2.5 text-xs font-mono text-[#2A8556] dark:text-[#5DBE8A]">
          {feedback}
        </div>
      )}

      {/* Cooldown Lockout Warning if breached -2.0R */}
      {activeWorkspace?.cooldownLocked && (
        <div className="rounded-2xl p-4 bg-rose-500/10 border border-rose-500/35 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <ShieldAlert className="w-5 h-5 text-rose-500 shrink-0" aria-hidden="true" />
            <div>
              <div className="text-sm font-semibold text-rose-600 dark:text-rose-200">
                Session Drawdown Cooldown Lock Active
              </div>
              <div className="text-xs font-mono text-rose-600/80 dark:text-rose-300/90">
                {activeWorkspace.cooldownReason ?? 'Daily loss cap reached. Autonomous & paper entries paused.'}
              </div>
            </div>
          </div>
          <button
            type="button"
            onClick={() => void handleAgentControl({ resetCooldown: true, agentArmed: true })}
            className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-full text-xs font-medium bg-rose-500/20 text-rose-100 border border-rose-400/40 cursor-pointer"
          >
            <Unlock className="w-3.5 h-3.5" aria-hidden="true" />
            Unlock &amp; Re-Arm
          </button>
        </div>
      )}

      {/* 8-Asset Killzone Matrix */}
      <section className="ac-surface rounded-2xl p-4 sm:p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-sm font-semibold text-[#161B18] dark:text-[#E8ECE9]">
              01 / SCAN · Multi-Asset ICT 2022 Watchlist ({scanData?.assets.length ?? 8} Markets)
            </h2>
            <p className="text-xs text-[#646D67] dark:text-[#8E9892]">
              Real-time Sweep, Displacement, MSS, FVG C.E. / OTE proximity, and Intermarket SMT Divergence (US100 vs US500, EURUSD vs GBPUSD/DXY).
            </p>
          </div>
          {scanData?.topSetup && (
            <div className="text-xs font-mono text-[#2A8556] dark:text-[#5DBE8A]">
              Top Setup: {scanData.topSetup.label} ({scanData.topSetup.score}/10)
            </div>
          )}
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-xs font-mono tabular-nums">
            <thead>
              <tr className="text-[#646D67] dark:text-[#8E9892] border-b border-black/[0.08] dark:border-white/[0.08]">
                <th className="py-2.5 text-left font-medium">Asset</th>
                <th className="py-2.5 text-right font-medium">Last Price</th>
                <th className="py-2.5 text-center font-medium">ICT Score</th>
                <th className="py-2.5 text-left font-medium pl-3">Bias &amp; Sweep</th>
                <th className="py-2.5 text-left font-medium">POI / FVG Proximity</th>
                <th className="py-2.5 text-left font-medium">SMT Divergence</th>
                <th className="py-2.5 text-right font-medium">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-black/[0.06] dark:divide-white/[0.06]">
              {(scanData?.assets ?? []).map((asset) => {
                const isBull = asset.bias === 'BULLISH';
                const isBear = asset.bias === 'BEARISH';
                return (
                  <tr key={asset.symbol} className="hover:bg-black/[0.02] dark:hover:bg-white/[0.02]">
                    <td className="py-3 pr-2">
                      <div className="font-semibold text-[#161B18] dark:text-[#E8ECE9]">{asset.label}</div>
                      <div className="text-[10px] text-[#646D67] dark:text-[#8E9892]">
                        {asset.source.toUpperCase()} · {asset.po3Phase}
                      </div>
                    </td>
                    <td className="py-3 text-right">
                      <div className="text-[#161B18] dark:text-[#E8ECE9]">
                        {asset.lastPrice !== null ? asset.lastPrice.toFixed(asset.precision) : '—'}
                      </div>
                      <div className={`text-[10px] ${asset.changePct >= 0 ? 'text-[#2A8556] dark:text-[#5DBE8A]' : 'text-rose-500'}`}>
                        {asset.changePct >= 0 ? '+' : ''}
                        {asset.changePct.toFixed(2)}%
                      </div>
                    </td>
                    <td className="py-3 text-center">
                      <span
                        className={`font-semibold ${
                          asset.score >= 7
                            ? 'text-[#2A8556] dark:text-[#5DBE8A]'
                            : asset.score >= 5
                              ? 'text-amber-500'
                              : 'text-[#646D67] dark:text-[#8E9892]'
                        }`}
                      >
                        {asset.score.toFixed(1)}/10
                      </span>
                    </td>
                    <td className="py-3 pl-3">
                      <div className="inline-flex items-center gap-1">
                        {isBull && <TrendingUp className="w-3.5 h-3.5 text-[#5DBE8A]" aria-hidden="true" />}
                        {isBear && <TrendingDown className="w-3.5 h-3.5 text-rose-400" aria-hidden="true" />}
                        <span className={isBull ? 'text-[#2A8556] dark:text-[#5DBE8A]' : isBear ? 'text-rose-500' : 'text-[#646D67] dark:text-[#8E9892]'}>
                          {asset.bias}
                        </span>
                      </div>
                      <div className="text-[10px] text-[#646D67] dark:text-[#8E9892]">
                        {asset.sweepStatus} {asset.sweptLevel ? `@ ${asset.sweptLevel}` : ''}
                      </div>
                    </td>
                    <td className="py-3 max-w-[210px]">
                      <div className="text-[#161B18] dark:text-[#E8ECE9] truncate">{asset.poiZone}</div>
                      <div className="text-[10px] text-[#646D67] dark:text-[#8E9892]">
                        {asset.fvgOteProximityPct !== null ? `${asset.fvgOteProximityPct}% away` : '—'}
                        {asset.rrTp2 !== null ? ` · ${asset.rrTp2}R` : ''}
                      </div>
                    </td>
                    <td className="py-3 max-w-[210px]">
                      <div
                        className={`truncate ${
                          asset.smtStatus.startsWith('CONFIRMED')
                            ? 'text-amber-500 font-medium'
                            : 'text-[#646D67] dark:text-[#8E9892]'
                        }`}
                      >
                        {asset.smtStatus.replace('CONFIRMED_', '')}
                      </div>
                      <div className="text-[10px] text-[#646D67] dark:text-[#8E9892] truncate">
                        {asset.smtDetail}
                      </div>
                    </td>
                    <td className="py-3 text-right">
                      <div className="inline-flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => onOpenAssetInIctDesk(asset.symbol)}
                          className="ac-glass-btn inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[11px] font-medium cursor-pointer"
                        >
                          <Activity className="w-3 h-3" aria-hidden="true" />
                          Chart
                        </button>
                        <button
                          type="button"
                          disabled={asset.entry === null}
                          onClick={() => void handleStageFromScanner(asset)}
                          className="ac-primary-btn inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[11px] font-medium cursor-pointer disabled:opacity-40"
                        >
                          <ArrowUpRight className="w-3 h-3" aria-hidden="true" />
                          Stage
                        </button>
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </section>

      {/* 03 / ROTATE: Live Paper Positions, Allocation Donut & Cooldown Controls */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
        <section className="lg:col-span-8 ac-surface rounded-2xl p-4 sm:p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="text-sm font-semibold text-[#161B18] dark:text-[#E8ECE9]">
                03 / ROTATE · Live Paper Execution Desk ({openPositions.length} Open)
              </h2>
              <p className="text-xs text-[#646D67] dark:text-[#8E9892]">
                Auto-moves SL to Breakeven at -1.0 SD (TP1) and syncs TP2/SL closures straight into your Learning Journal.
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                disabled={syncingPrices}
                onClick={() => void handleSyncLiveMarks()}
                className="ac-glass-btn inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs font-medium cursor-pointer"
              >
                <RefreshCw className={`w-3 h-3 ${syncingPrices ? 'animate-spin' : ''}`} aria-hidden="true" />
                Mark-to-Market
              </button>

              <button
                type="button"
                onClick={() => void handleAgentControl({ agentArmed: !activeWorkspace?.agentArmed })}
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs font-medium cursor-pointer border ${
                  activeWorkspace?.agentArmed
                    ? 'bg-[#5DBE8A]/18 text-[#2A8556] dark:text-[#5DBE8A] border-[#5DBE8A]/40'
                    : 'ac-glass-btn text-[#646D67] dark:text-[#8E9892]'
                }`}
              >
                {activeWorkspace?.agentArmed ? (
                  <>
                    <Pause className="w-3 h-3" aria-hidden="true" />
                    Pause Autonomous
                  </>
                ) : (
                  <>
                    <Play className="w-3 h-3" aria-hidden="true" />
                    Arm Autonomous
                  </>
                )}
              </button>
            </div>
          </div>

          {openPositions.length === 0 ? (
            <div className="ac-surface-muted rounded-xl p-4 text-xs font-mono text-[#646D67] dark:text-[#8E9892]">
              No open paper positions in {activeWorkspace?.name ?? 'workspace'}. Stage one from the 8-asset Scanner above or submit a ticket below.
            </div>
          ) : (
            <div className="space-y-2.5">
              {openPositions.map((pos) => (
                <div
                  key={pos.id}
                  className="ac-surface-muted rounded-xl p-3.5 flex flex-wrap items-center justify-between gap-3 text-xs font-mono tabular-nums"
                >
                  <div className="space-y-1">
                    <div className="flex items-center gap-2">
                      <span className="font-semibold text-[#161B18] dark:text-[#E8ECE9]">{pos.symbol}</span>
                      <span className={pos.side === 'LONG' ? 'text-[#2A8556] dark:text-[#5DBE8A]' : 'text-rose-500'}>
                        {pos.side}
                      </span>
                      <span className="text-[#646D67] dark:text-[#8E9892]">
                        · {pos.riskPct.toFixed(2)}% (${pos.riskUsd})
                      </span>
                      {pos.beMoved && (
                        <span className="text-[#2A8556] dark:text-[#5DBE8A]">· BE SHIELD ACTIVE</span>
                      )}
                    </div>
                    <div className="text-[11px] text-[#646D67] dark:text-[#8E9892]">
                      Entry {pos.entryPrice} · Mark {pos.markPrice} · SL {pos.stopLoss} · TP1 {pos.tp1} · TP2 {pos.tp2}
                    </div>
                  </div>

                  <div className="flex items-center gap-3">
                    <div className="text-right">
                      <div className={`font-semibold ${pos.unrealizedR >= 0 ? 'text-[#2A8556] dark:text-[#5DBE8A]' : 'text-rose-500'}`}>
                        {pos.unrealizedR >= 0 ? '+' : ''}
                        {pos.unrealizedR.toFixed(2)}R
                      </div>
                      <div className="text-[11px] text-[#646D67] dark:text-[#8E9892]">
                        {pos.unrealizedUsd >= 0 ? '+' : ''}${pos.unrealizedUsd.toFixed(2)}
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => void handleClosePosition(pos.id)}
                      className="ac-glass-btn inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[11px] text-rose-500 cursor-pointer"
                    >
                      <XCircle className="w-3.5 h-3.5" aria-hidden="true" />
                      Close
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}

          {/* Quick Manual Stage Ticket */}
          <form onSubmit={handleManualOrderSubmit} className="pt-3 border-t border-black/[0.08] dark:border-white/[0.08] grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-12 gap-2.5 items-end text-xs font-mono">
            <div className="col-span-2 sm:col-span-2 lg:col-span-3">
              <label htmlFor="pd-sym" className="block text-[10px] text-[#646D67] dark:text-[#8E9892] mb-1">
                Symbol
              </label>
              <input
                id="pd-sym"
                type="text"
                value={manualSymbol}
                onChange={(e) => setManualSymbol(e.target.value)}
                className="w-full ac-surface-muted rounded-lg px-2.5 py-1.5 text-xs text-[#161B18] dark:text-[#E8ECE9]"
              />
            </div>
            <div className="lg:col-span-2">
              <label htmlFor="pd-side" className="block text-[10px] text-[#646D67] dark:text-[#8E9892] mb-1">
                Side
              </label>
              <select
                id="pd-side"
                value={manualSide}
                onChange={(e) => setManualSide(e.target.value as 'LONG' | 'SHORT')}
                className="w-full ac-surface-muted rounded-lg px-2 py-1.5 text-xs text-[#161B18] dark:text-[#E8ECE9]"
              >
                <option value="LONG">LONG</option>
                <option value="SHORT">SHORT</option>
              </select>
            </div>
            <div className="lg:col-span-2">
              <label htmlFor="pd-entry" className="block text-[10px] text-[#646D67] dark:text-[#8E9892] mb-1">
                Entry
              </label>
              <input
                id="pd-entry"
                type="number"
                step="any"
                value={manualEntry}
                onChange={(e) => setManualEntry(e.target.value)}
                placeholder="21400"
                className="w-full ac-surface-muted rounded-lg px-2 py-1.5 text-xs text-[#161B18] dark:text-[#E8ECE9]"
              />
            </div>
            <div className="lg:col-span-2">
              <label htmlFor="pd-sl" className="block text-[10px] text-[#646D67] dark:text-[#8E9892] mb-1">
                Stop Loss
              </label>
              <input
                id="pd-sl"
                type="number"
                step="any"
                value={manualSl}
                onChange={(e) => setManualSl(e.target.value)}
                placeholder="21360"
                className="w-full ac-surface-muted rounded-lg px-2 py-1.5 text-xs text-[#161B18] dark:text-[#E8ECE9]"
              />
            </div>
            <div className="lg:col-span-1">
              <label htmlFor="pd-tp2" className="block text-[10px] text-[#646D67] dark:text-[#8E9892] mb-1">
                TP2
              </label>
              <input
                id="pd-tp2"
                type="number"
                step="any"
                value={manualTp2}
                onChange={(e) => setManualTp2(e.target.value)}
                placeholder="Opt"
                className="w-full ac-surface-muted rounded-lg px-2 py-1.5 text-xs text-[#161B18] dark:text-[#E8ECE9]"
              />
            </div>
            <button
              type="submit"
              disabled={submittingOrder || !manualEntry || !manualSl}
              className="col-span-2 sm:col-span-2 lg:col-span-2 ac-primary-btn py-1.5 px-3 rounded-full text-xs font-medium cursor-pointer disabled:opacity-40 whitespace-nowrap"
            >
              Open Paper
            </button>
          </form>

          {closedPositions.length > 0 && (
            <div className="pt-2 border-t border-black/[0.08] dark:border-white/[0.08] space-y-1.5">
              <div className="text-[11px] font-mono text-[#646D67] dark:text-[#8E9892]">
                Recently Closed Paper Executions
              </div>
              {closedPositions.map((cp) => (
                <div key={cp.id} className="flex items-center justify-between text-xs font-mono tabular-nums text-[#646D67] dark:text-[#8E9892]">
                  <span>
                    {cp.symbol} {cp.side} · {cp.closeReason}
                  </span>
                  <span className={(cp.realizedR ?? 0) >= 0 ? 'text-[#2A8556] dark:text-[#5DBE8A]' : 'text-rose-500'}>
                    {(cp.realizedR ?? 0) >= 0 ? '+' : ''}
                    {(cp.realizedR ?? 0).toFixed(2)}R (${(cp.realizedUsd ?? 0).toFixed(2)})
                  </span>
                </div>
              ))}
            </div>
          )}
        </section>

        <div className="lg:col-span-4">
          <RiskAllocationDonut
            startingCapitalUsd={capitalMetrics?.startingCapitalUsd ?? 100_000}
            currentEquityUsd={capitalMetrics?.currentEquityUsd ?? 100_000}
            openRiskUsd={capitalMetrics?.openRiskUsd ?? 0}
            openRiskPct={capitalMetrics?.openRiskPct ?? 0}
            availableCapitalUsd={capitalMetrics?.availableCapitalUsd ?? 100_000}
            openPositionsCount={openPositions.length}
            todayRealizedR={capitalMetrics?.todayRealizedR ?? 0}
            dailyLossLockR={activeWorkspace?.dailyLossLockR ?? -2.0}
          />
        </div>
      </div>

      {/* Guided 4-Step Checklist & Non-Custodial Guard */}
      {activeWorkspace && (
        <NonCustodialReadinessSection
          workspaceName={activeWorkspace.name}
          readinessChecklist={activeWorkspace.readinessChecklist}
          brokerGuard={activeWorkspace.brokerGuard}
          brokerEnvStatus={brokerEnvStatus}
          onToggleReadinessStep={onToggleReadinessStep}
          onAutoVerifyAllReadiness={onAutoVerifyAllReadiness}
          onUpdateBrokerGuard={onUpdateBrokerGuard}
        />
      )}
    </div>
  );
}
