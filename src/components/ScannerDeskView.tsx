import { FormEvent, useEffect, useState } from 'react';
import {
  Activity,
  ArrowUpRight,
  CalendarClock,
  GitBranch,
  Pause,
  Play,
  Radar,
  RefreshCw,
  ShieldAlert,
  ShieldCheck,
  TrendingDown,
  TrendingUp,
  Unlock,
  XCircle,
} from 'lucide-react';
import { ScannerAssetSnapshot } from '../lib/backtestEngine';
import type { LiveSweepAlertBanner, LiveTickQuote } from '../hooks/useHudLiveStream';
import { formatMacroCountdown, type MacroCalendarEvent } from '../lib/macroCalendar';
import { NonCustodialReadinessSection } from './NonCustodialReadinessSection';
import { RiskAllocationDonut } from './OverviewPulseCharts';
import { PropCompliancePanel } from './PropCompliancePanel';
import { SectionGuidePanel } from './SectionGuidePanel';
import { SmartMoneyRadarSection } from './SmartMoneyRadarSection';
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
  sseConnected?: boolean;
  liveTicksBySymbol?: Record<string, LiveTickQuote>;
  latestSweepAlert?: LiveSweepAlertBanner | null;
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
  sseConnected = false,
  liveTicksBySymbol = {},
  latestSweepAlert = null,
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
  const [updatingGuards, setUpdatingGuards] = useState(false);
  const [fallbackMacroEvents, setFallbackMacroEvents] = useState<MacroCalendarEvent[]>([]);
  const [feedback, setFeedback] = useState<string | null>(null);

  // Quick manual paper / guarded live ticket
  const [manualSymbol, setManualSymbol] = useState('CAPITALCOM:US100');
  const [manualSide, setManualSide] = useState<'LONG' | 'SHORT'>('LONG');
  const [manualEntry, setManualEntry] = useState('');
  const [manualSl, setManualSl] = useState('');
  const [manualTp1, setManualTp1] = useState('');
  const [manualTp2, setManualTp2] = useState('');
  const [operatorConfirmedLive, setOperatorConfirmedLive] = useState(false);
  const [submittingOrder, setSubmittingOrder] = useState(false);

  const liveRoutingEligible = Boolean(
    activeWorkspace &&
      !activeWorkspace.brokerGuard.lockedToPaperOnly &&
      activeWorkspace.brokerGuard.orderRoutingEnabled &&
      activeWorkspace.brokerGuard.adapter !== 'PAPER_ONLY',
  );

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

  useEffect(() => {
    let active = true;
    fetch('/api/macro-calendar')
      .then((r) => (r.ok ? r.json() : null))
      .then((data: { ok?: boolean; feed?: { upcomingHighImpact?: MacroCalendarEvent[] } } | null) => {
        if (active && data?.ok && Array.isArray(data.feed?.upcomingHighImpact)) {
          setFallbackMacroEvents(data.feed.upcomingHighImpact);
        }
      })
      .catch(() => {
        // Resilient if calendar network unavailable
      });
    return () => {
      active = false;
    };
  }, []);

  async function handleToggleQuantGuard(payload: {
    correlationGuardMode?: 'SINGLE_PER_CLUSTER' | 'SPLIT_RISK';
    macroBlackoutPauseEnabled?: boolean;
  }) {
    if (updatingGuards) return;
    setUpdatingGuards(true);
    try {
      const resp = await fetch('/api/workspaces/quant-guards', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      const data = await resp.json();
      if (resp.ok && data.ok) {
        await onRefreshWorkspaceState();
        setFeedback('Updated Correlation Cluster & Macro Blackout firewall settings.');
      } else {
        setFeedback(data.error ?? 'Failed to update guard settings.');
      }
    } finally {
      setUpdatingGuards(false);
    }
  }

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
          routeToLiveBroker: liveRoutingEligible && operatorConfirmedLive,
          operatorConfirmed: operatorConfirmedLive,
        }),
      });
      const data = await resp.json();
      if (resp.ok && data.ok) {
        const brokerNote = data.brokerExecution?.detail ? ` · ${data.brokerExecution.detail}` : '';
        setFeedback(`Staged Paper ${asset.bias === 'BEARISH' ? 'SHORT' : 'LONG'} ${asset.label} @ ${asset.entry}${brokerNote}`);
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
          routeToLiveBroker: liveRoutingEligible && operatorConfirmedLive,
          operatorConfirmed: operatorConfirmedLive,
        }),
      });
      const data = await resp.json();
      if (resp.ok && data.ok) {
        const brokerNote = data.brokerExecution?.detail ? ` · ${data.brokerExecution.detail}` : '';
        setFeedback(`Opened Paper ${manualSide} ${manualSymbol} @ ${entry}${brokerNote}`);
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
            {scanning ? `Scanning ${scanData?.assets.length ?? 'All'} Assets...` : 'Live Scan'}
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

      <SectionGuidePanel sectionId="scanner" />

      <SmartMoneyRadarSection
        onOpenAssetInIctDesk={onOpenAssetInIctDesk}
        liveTicksBySymbol={liveTicksBySymbol}
        latestSweepAlert={latestSweepAlert}
      />

      {latestSweepAlert && (
        <div
          data-testid="live-sweep-alert-banner"
          className="rounded-2xl px-4 py-3 bg-[#5DBE8A]/12 border border-[#5DBE8A]/40 flex flex-wrap items-center justify-between gap-3 text-xs font-mono"
        >
          <div className="space-y-0.5">
            <div className="font-semibold text-[#2A8556] dark:text-[#5DBE8A]">
              LIVE KILLZONE SWEEP · {latestSweepAlert.label} ({latestSweepAlert.score}/10 {latestSweepAlert.bias})
            </div>
            <div className="text-[#161B18] dark:text-[#E8ECE9]">
              {latestSweepAlert.sweepStatus} @ {latestSweepAlert.sweptLevel ?? 'POI'} · {latestSweepAlert.poiZone}
            </div>
          </div>
          <button
            type="button"
            onClick={() => onOpenAssetInIctDesk(latestSweepAlert.symbol)}
            className="ac-primary-btn px-3 py-1.5 rounded-full text-[11px] font-medium cursor-pointer"
          >
            Inspect in ICT Desk
          </button>
        </div>
      )}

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

      {/* Live Red-Folder Macro Calendar & Correlation Exposure Guard Controls */}
      <section
        data-testid="macro-calendar-guard-strip"
        className="ac-surface rounded-2xl p-4 space-y-3"
      >
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <CalendarClock className="w-4 h-4 text-[#2A8556] dark:text-[#5DBE8A]" aria-hidden="true" />
            <div>
              <h2 className="text-sm font-semibold text-[#161B18] dark:text-[#E8ECE9]">
                Red-Folder Macro Calendar &amp; Exposure Firewall
              </h2>
              <p className="text-[11px] font-mono text-[#646D67] dark:text-[#8E9892]">
                Live USD/EUR/GBP high-impact event countdowns (-20m / +15m blackout pause) &amp; correlation cluster guard.
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 text-xs font-mono">
            <button
              type="button"
              disabled={updatingGuards}
              data-testid="toggle-cluster-guard-btn"
              onClick={() =>
                void handleToggleQuantGuard({
                  correlationGuardMode:
                    activeWorkspace?.correlationGuardMode === 'SPLIT_RISK'
                      ? 'SINGLE_PER_CLUSTER'
                      : 'SPLIT_RISK',
                })
              }
              className="ac-glass-btn inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg cursor-pointer"
            >
              <GitBranch className="w-3.5 h-3.5 text-[#2A8556] dark:text-[#5DBE8A]" aria-hidden="true" />
              Cluster Guard: {activeWorkspace?.correlationGuardMode === 'SPLIT_RISK' ? 'SPLIT_RISK (0.5%)' : 'SINGLE_PER_CLUSTER'}
            </button>

            <button
              type="button"
              disabled={updatingGuards}
              data-testid="toggle-macro-blackout-btn"
              onClick={() =>
                void handleToggleQuantGuard({
                  macroBlackoutPauseEnabled: !(activeWorkspace?.macroBlackoutPauseEnabled !== false),
                })
              }
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border cursor-pointer ${
                activeWorkspace?.macroBlackoutPauseEnabled !== false
                  ? 'bg-[#5DBE8A]/18 text-[#2A8556] dark:text-[#5DBE8A] border-[#5DBE8A]/40'
                  : 'ac-glass-btn text-[#646D67] dark:text-[#8E9892]'
              }`}
            >
              <ShieldCheck className="w-3.5 h-3.5" aria-hidden="true" />
              Macro Pause: {activeWorkspace?.macroBlackoutPauseEnabled !== false ? 'ON' : 'OFF'}
            </button>
          </div>
        </div>

        {(() => {
          const events = (
            scanData?.macroCalendar?.upcomingHighImpact ?? fallbackMacroEvents
          ).slice(0, 4);
          if (events.length === 0) {
            return (
              <div className="ac-surface-muted rounded-xl px-3 py-2 text-xs font-mono text-[#646D67] dark:text-[#8E9892]">
                No upcoming high-impact red-folder macro releases remaining in the current schedule window (synthetics decoupled 24/7).
              </div>
            );
          }
          const nowMs = Date.now();
          return (
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5 text-xs font-mono tabular-nums">
              {events.map((ev) => {
                const deltaMin = (ev.epochMs - nowMs) / 60_000;
                const isLiveBlackout = deltaMin >= -15 && deltaMin <= 20;
                const isSoon = deltaMin > 20 && deltaMin <= 90;
                return (
                  <div
                    key={ev.id}
                    className={`rounded-xl border px-3 py-2 space-y-0.5 ${
                      isLiveBlackout
                        ? 'border-rose-500/45 bg-rose-500/10'
                        : isSoon
                          ? 'border-amber-500/40 bg-amber-500/[0.08]'
                          : 'ac-surface-muted border-transparent'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-semibold text-[#161B18] dark:text-[#E8ECE9]">
                        {ev.currency} · HIGH
                      </span>
                      <span
                        className={
                          isLiveBlackout
                            ? 'text-rose-500 font-semibold'
                            : isSoon
                              ? 'text-amber-500 font-semibold'
                              : 'text-[#2A8556] dark:text-[#5DBE8A]'
                        }
                      >
                        {formatMacroCountdown(deltaMin)}
                      </span>
                    </div>
                    <div className="text-[#161B18] dark:text-[#E8ECE9] truncate">{ev.title}</div>
                    {(ev.forecast || ev.previous) && (
                      <div className="text-[10px] text-[#646D67] dark:text-[#8E9892]">
                        {ev.forecast ? `Fcst ${ev.forecast}` : ''}
                        {ev.forecast && ev.previous ? ' · ' : ''}
                        {ev.previous ? `Prev ${ev.previous}` : ''}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          );
        })()}
      </section>

      {/* Multi-Asset Killzone Matrix */}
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
                const macroAssess = scanData?.macroCalendar?.assessmentsBySymbol?.[asset.symbol];
                return (
                  <tr key={asset.symbol} className="hover:bg-black/[0.02] dark:hover:bg-white/[0.02]">
                    <td className="py-3 pr-2">
                      <div className="flex items-center gap-1.5 font-semibold text-[#161B18] dark:text-[#E8ECE9]">
                        <span>{asset.label}</span>
                        {asset.isCustomTracked && (
                          <span className="px-1.5 py-0.2 rounded border border-teal-500/35 text-[9px] text-teal-700 dark:text-cyan-300">
                            RADAR
                          </span>
                        )}
                        {macroAssess?.inBlackout && (
                          <span className="px-1.5 py-0.2 rounded border border-rose-500/40 text-[9px] text-rose-500">
                            NEWS BLACKOUT
                          </span>
                        )}
                      </div>
                      <div className="text-[10px] text-[#646D67] dark:text-[#8E9892]">
                        {asset.source.toUpperCase()} · {asset.po3Phase}
                        {asset.correlationCluster ? ` · ${asset.correlationCluster}` : ''}
                      </div>
                    </td>
                    <td className="py-3 text-right">
                      <div className="text-[#161B18] dark:text-[#E8ECE9]">
                        {(liveTicksBySymbol[asset.symbol]?.price ?? asset.lastPrice) !== null
                          ? (liveTicksBySymbol[asset.symbol]?.price ?? asset.lastPrice)!.toFixed(asset.precision)
                          : '—'}
                      </div>
                      <div
                        className={`text-[10px] ${
                          (liveTicksBySymbol[asset.symbol]?.changePct ?? asset.changePct) >= 0
                            ? 'text-[#2A8556] dark:text-[#5DBE8A]'
                            : 'text-rose-500'
                        }`}
                      >
                        {(liveTicksBySymbol[asset.symbol]?.changePct ?? asset.changePct) >= 0 ? '+' : ''}
                        {(liveTicksBySymbol[asset.symbol]?.changePct ?? asset.changePct).toFixed(2)}%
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
                      {asset.matrixWeightApplied && asset.matrixWeightApplied.delta !== 0 && (
                        <div
                          title={asset.matrixWeightApplied.rationale}
                          className="text-[10px] text-[#646D67] dark:text-[#8E9892]"
                        >
                          Matrix {asset.matrixWeightApplied.delta > 0
                            ? `+${asset.matrixWeightApplied.delta.toFixed(2)}`
                            : asset.matrixWeightApplied.delta.toFixed(2)}
                        </div>
                      )}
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
                    <td className="py-3 pr-4 max-w-[210px]">
                      <div className="text-[#161B18] dark:text-[#E8ECE9] truncate">{asset.poiZone}</div>
                      <div className="text-[10px] text-[#646D67] dark:text-[#8E9892]">
                        {asset.fvgOteProximityPct !== null ? `${asset.fvgOteProximityPct}% away` : '—'}
                        {asset.rrTp2 !== null ? ` · ${asset.rrTp2}R` : ''}
                      </div>
                    </td>
                    <td className="py-3 pr-4 max-w-[210px]">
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

      <PropCompliancePanel
        activeWorkspace={activeWorkspace}
        capitalMetrics={capitalMetrics}
        onUpdated={onRefreshWorkspaceState}
      />

      {/* 03 / ROTATE: Live Paper Positions, Allocation Donut & Cooldown Controls */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
        <section className="lg:col-span-8 ac-surface rounded-2xl p-4 sm:p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="text-sm font-semibold text-[#161B18] dark:text-[#E8ECE9]">
                  03 / ROTATE · Live Paper Execution Desk ({openPositions.length} Open)
                </h2>
                <span
                  className={`text-[10px] font-mono px-2 py-0.5 rounded-full border ${
                    sseConnected
                      ? 'border-[#5DBE8A]/40 bg-[#5DBE8A]/12 text-[#2A8556] dark:text-[#5DBE8A]'
                      : 'border-amber-500/35 text-amber-500'
                  }`}
                >
                  {sseConnected ? 'SSE STREAM LIVE' : 'HTTP SYNC'}
                </span>
              </div>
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
              No open paper positions in {activeWorkspace?.name ?? 'workspace'}. Stage one from the Multi-Asset Scanner above or submit a ticket below.
            </div>
          ) : (
            <div className="space-y-2.5">
              {openPositions.map((pos) => {
                const liveMark = liveTicksBySymbol[pos.symbol]?.price ?? pos.markPrice;
                let liveUnrealizedR = pos.unrealizedR;
                let liveUnrealizedUsd = pos.unrealizedUsd;
                if (liveTicksBySymbol[pos.symbol]?.price !== undefined) {
                  const initialDist = Math.max(Math.abs(pos.entryPrice - pos.initialStopLoss), 1e-9);
                  const signed = pos.side === 'LONG' ? liveMark - pos.entryPrice : pos.entryPrice - liveMark;
                  const rawR = signed / initialDist;
                  const tp1Pct = pos.partialTp1Pct ?? 0;
                  if (pos.partialTp1Taken && tp1Pct > 0 && tp1Pct < 100) {
                    const f1 = tp1Pct / 100;
                    const tp1Signed = pos.side === 'LONG' ? pos.tp1 - pos.entryPrice : pos.entryPrice - pos.tp1;
                    const tp1R = tp1Signed / initialDist;
                    liveUnrealizedR = Math.round((tp1R * f1 + rawR * (1 - f1)) * 100) / 100;
                  } else {
                    liveUnrealizedR = Math.round(rawR * 100) / 100;
                  }
                  liveUnrealizedUsd = Math.round(pos.riskUsd * liveUnrealizedR * 100) / 100;
                }

                return (
                <div
                  key={pos.id}
                  className="ac-surface-muted rounded-xl p-3.5 flex flex-wrap items-center justify-between gap-3 text-xs font-mono tabular-nums"
                >
                  <div className="space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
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
                      {pos.partialTp1Taken && (
                        <span className="text-sky-700 dark:text-sky-300">
                          · {pos.partialTp1Pct ?? 50}% TP1 BANKED
                        </span>
                      )}
                      {pos.brokerExecution && (
                        <span
                          className={
                            pos.brokerExecution.mode === 'LIVE'
                              ? 'text-[#2A8556] dark:text-[#5DBE8A]'
                              : 'text-[#646D67] dark:text-[#8E9892]'
                          }
                        >
                          · {pos.brokerExecution.mode} ({pos.brokerExecution.adapter}
                          {pos.brokerExecution.externalOrderId ? ` #${pos.brokerExecution.externalOrderId}` : ''})
                        </span>
                      )}
                    </div>
                    <div className="text-[11px] text-[#646D67] dark:text-[#8E9892]">
                      Entry {pos.entryPrice} · Mark {liveMark} · SL {pos.stopLoss} · TP1 {pos.tp1} · TP2 {pos.tp2}
                    </div>
                  </div>

                  <div className="flex items-center gap-3">
                    <div className="text-right">
                      <div className={`font-semibold ${liveUnrealizedR >= 0 ? 'text-[#2A8556] dark:text-[#5DBE8A]' : 'text-rose-500'}`}>
                        {liveUnrealizedR >= 0 ? '+' : ''}
                        {liveUnrealizedR.toFixed(2)}R
                      </div>
                      <div className="text-[11px] text-[#646D67] dark:text-[#8E9892]">
                        {liveUnrealizedUsd >= 0 ? '+' : ''}${liveUnrealizedUsd.toFixed(2)}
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
                );
              })}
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
              {liveRoutingEligible && operatorConfirmedLive
                ? `Route ${activeWorkspace?.brokerGuard.adapter}`
                : 'Open Paper'}
            </button>
          </form>

          {liveRoutingEligible && (
            <label
              data-testid="live-broker-confirm-gate"
              className="flex items-center gap-2 text-xs font-mono text-[#161B18] dark:text-[#E8ECE9] bg-[#5DBE8A]/10 border border-[#5DBE8A]/35 rounded-xl px-3 py-2 cursor-pointer"
            >
              <input
                type="checkbox"
                checked={operatorConfirmedLive}
                onChange={(e) => setOperatorConfirmedLive(e.target.checked)}
              />
              <span>
                Confirm Live Non-Custodial Broker Order ({activeWorkspace?.brokerGuard.adapter}) with mandatory Hard Stop Loss &amp; &le;{activeWorkspace?.maxRiskPct.toFixed(2)}% risk cap
              </span>
            </label>
          )}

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
