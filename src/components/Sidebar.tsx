import { FormEvent, useState } from 'react';
import {
  Activity,
  BookOpen,
  BrainCircuit,
  ChevronDown,
  Cpu,
  FlaskConical,
  Home,
  Plus,
  Radar,
  ShieldCheck,
  Terminal,
  Zap,
} from 'lucide-react';
import { NavSection, TradingWorkspace, WorkspaceSummaryItem } from './types';

interface SidebarProps {
  activeSection: NavSection;
  onSelectSection: (section: NavSection) => void;
  activeWorkspace: TradingWorkspace | null;
  workspaces: WorkspaceSummaryItem[];
  onSwitchWorkspace: (workspaceId: string) => Promise<void>;
  onCreateWorkspace: (payload: {
    name: string;
    startingCapitalUsd: number;
    maxRiskPct: number;
  }) => Promise<void>;
  artifactsCount: number;
  logsCount: number;
  totalTrades: number;
  expectancyR: number;
  activeTasksCount?: number;
  activeRoutinesCount?: number;
  isMobileLayout?: boolean;
}

const TRADING_NAV: { id: NavSection; label: string; subtitle: string; icon: typeof Terminal }[] = [
  { id: 'home', label: 'Overview', subtitle: 'Holo Core & Pulse', icon: Home },
  { id: 'scanner', label: 'Killzone & Asset Radar', subtitle: 'Tracked Assets & Paper Desk', icon: Radar },
  { id: 'ict', label: 'ICT + DexterLab', subtitle: 'TradingView & 10-Sec IPDA', icon: Activity },
  { id: 'weltrade', label: 'Weltrade SyntX Fleet', subtitle: 'All 41 SyntX Always-On', icon: Zap },
  { id: 'backtest', label: 'Backtest & AI Lab', subtitle: 'Real History & Self-Train', icon: FlaskConical },
  { id: 'journal', label: 'Learning Journal', subtitle: 'Attribution & R-Curve', icon: BookOpen },
];

const CORE_NAV: { id: NavSection; label: string; subtitle: string; icon: typeof Terminal }[] = [
  { id: 'core', label: 'Core Command', subtitle: 'Mark-LVII Orchestrator', icon: Terminal },
  { id: 'rea', label: 'RE-Lab Forensic', subtitle: 'morluto/rea & 263 MCP', icon: ShieldCheck },
  { id: 'automation', label: 'Memory & Alerts', subtitle: 'Workers, Routines & TG', icon: BrainCircuit },
];

export function Sidebar({
  activeSection,
  onSelectSection,
  activeWorkspace,
  workspaces,
  onSwitchWorkspace,
  onCreateWorkspace,
  artifactsCount,
  logsCount,
  totalTrades,
  expectancyR,
  activeTasksCount = 0,
  activeRoutinesCount = 0,
  isMobileLayout = false,
}: SidebarProps) {
  const [wsOpen, setWsOpen] = useState(false);
  const [showCreateForm, setShowCreateForm] = useState(false);
  const [newName, setNewName] = useState('');
  const [newCapital, setNewCapital] = useState('50000');
  const [newRisk, setNewRisk] = useState('1.0');
  const [creating, setCreating] = useState(false);

  async function handleCreateSubmit(e: FormEvent) {
    e.preventDefault();
    if (!newName.trim() || creating) return;
    setCreating(true);
    try {
      await onCreateWorkspace({
        name: newName.trim(),
        startingCapitalUsd: Number(newCapital) || 50_000,
        maxRiskPct: Number(newRisk) || 1.0,
      });
      setNewName('');
      setShowCreateForm(false);
      setWsOpen(false);
    } finally {
      setCreating(false);
    }
  }

  return (
    <aside className="w-full lg:w-64 shrink-0 border-b lg:border-b-0 lg:border-r border-black/[0.08] dark:border-white/[0.08] bg-[#F1F3F1] dark:bg-[#101512] flex flex-col justify-between transition-colors duration-200 safe-pt lg:pt-0">
      <div>
        {/* Brand Header */}
        <button
          type="button"
          onClick={() => onSelectSection('home')}
          className="w-full px-4 md:px-5 py-3 md:py-4 border-b border-black/[0.08] dark:border-white/[0.08] flex items-center gap-2.5 text-left hover:bg-black/[0.03] dark:hover:bg-white/[0.03] transition-colors cursor-pointer"
        >
          <div className="w-8 h-8 rounded-lg bg-[#1C211E] dark:bg-[#2C322E] border border-white/10 flex items-center justify-center text-[#5DBE8A] shrink-0 shadow-xs">
            <Cpu className="w-4 h-4" aria-hidden="true" />
          </div>
          <div className="min-w-0">
            <div className="text-sm font-display font-semibold tracking-tight text-[#161B18] dark:text-[#E8ECE9] truncate">
              JARVIS Mark-LVII
            </div>
            <div className="text-[11px] font-mono text-[#646D67] dark:text-[#8E9892] truncate">
              IPDA · DexterLab · REA
            </div>
          </div>
        </button>

        {/* Multi-Account Workspace Switcher */}
        <div className="px-3 pt-2.5 pb-2 relative">
          <button
            type="button"
            data-testid="workspace-switcher-btn"
            onClick={() => setWsOpen((v) => !v)}
            className="w-full ac-surface-muted rounded-xl px-3 py-2 flex items-center justify-between gap-2 text-left cursor-pointer hover:border-black/20 dark:hover:border-white/20 transition-colors"
          >
            <div className="min-w-0">
              <div className="text-[10px] font-mono uppercase tracking-wider text-[#646D67] dark:text-[#8E9892]">
                Workspace
              </div>
              <div className="text-xs font-medium text-[#161B18] dark:text-[#E8ECE9] truncate">
                {activeWorkspace?.name ?? '$100k Prop Eval'}
              </div>
            </div>
            <ChevronDown
              className={`w-3.5 h-3.5 text-[#646D67] dark:text-[#8E9892] shrink-0 transition-transform ${
                wsOpen ? 'rotate-180' : ''
              }`}
              aria-hidden="true"
            />
          </button>

          {wsOpen && (
            <div className="mt-1.5 ac-surface rounded-xl p-2 space-y-1 shadow-lg z-30 relative">
              {workspaces.map((ws) => {
                const isActive = ws.id === activeWorkspace?.id;
                return (
                  <button
                    key={ws.id}
                    type="button"
                    onClick={() => {
                      void onSwitchWorkspace(ws.id);
                      setWsOpen(false);
                    }}
                    className={`w-full text-left px-2.5 py-2 rounded-lg text-xs transition-colors cursor-pointer flex items-center justify-between gap-2 ${
                      isActive
                        ? 'bg-[#1C211E] text-white dark:bg-[#2C322E] dark:text-[#E8ECE9]'
                        : 'text-[#161B18] dark:text-[#E8ECE9] hover:bg-black/[0.04] dark:hover:bg-white/[0.05]'
                    }`}
                  >
                    <div className="min-w-0">
                      <div className="font-medium truncate">{ws.name}</div>
                      <div className={`text-[10px] font-mono ${isActive ? 'text-white/70' : 'text-[#646D67] dark:text-[#8E9892]'}`}>
                        ${ws.currentEquityUsd.toLocaleString()} · {ws.maxRiskPct.toFixed(2)}%
                      </div>
                    </div>
                    {ws.cooldownLocked && (
                      <span className="text-[10px] font-mono text-rose-400 shrink-0">LOCKED</span>
                    )}
                  </button>
                );
              })}

              {!showCreateForm ? (
                <button
                  type="button"
                  onClick={() => setShowCreateForm(true)}
                  className="w-full inline-flex items-center justify-center gap-1.5 px-2.5 py-1.5 mt-1 rounded-lg text-[11px] font-mono text-[#2A8556] dark:text-[#5DBE8A] hover:bg-black/[0.04] dark:hover:bg-white/[0.04] cursor-pointer"
                >
                  <Plus className="w-3 h-3" aria-hidden="true" />
                  New Workspace
                </button>
              ) : (
                <form onSubmit={handleCreateSubmit} className="pt-2 mt-1 border-t border-black/[0.08] dark:border-white/[0.08] space-y-1.5">
                  <input
                    type="text"
                    value={newName}
                    onChange={(e) => setNewName(e.target.value)}
                    placeholder="Account name..."
                    className="w-full bg-white dark:bg-[#0E1310] border border-black/15 dark:border-white/15 rounded-lg px-2 py-1 text-xs font-mono text-[#161B18] dark:text-[#E8ECE9]"
                  />
                  <div className="grid grid-cols-2 gap-1.5">
                    <input
                      type="number"
                      value={newCapital}
                      onChange={(e) => setNewCapital(e.target.value)}
                      placeholder="Capital"
                      className="w-full bg-white dark:bg-[#0E1310] border border-black/15 dark:border-white/15 rounded-lg px-2 py-1 text-xs font-mono text-[#161B18] dark:text-[#E8ECE9]"
                    />
                    <input
                      type="number"
                      step="0.1"
                      max="1.0"
                      value={newRisk}
                      onChange={(e) => setNewRisk(e.target.value)}
                      placeholder="Risk %"
                      className="w-full bg-white dark:bg-[#0E1310] border border-black/15 dark:border-white/15 rounded-lg px-2 py-1 text-xs font-mono text-[#161B18] dark:text-[#E8ECE9]"
                    />
                  </div>
                  <button
                    type="submit"
                    disabled={creating || !newName.trim()}
                    className="w-full ac-primary-btn py-1.5 rounded-lg text-xs font-medium cursor-pointer"
                  >
                    {creating ? 'Creating...' : 'Create Account'}
                  </button>
                </form>
              )}
            </div>
          )}
        </div>

        {/* Organized Module Navigation (Desktop, Tablet & Android TV; mobile phones use MobileBottomDock) */}
        <nav aria-label="Primary modules" className={`${isMobileLayout ? 'hidden' : 'hidden md:block'} p-3 space-y-4`}>
          <div>
            <div className="hidden lg:block px-2.5 pb-1.5 text-[10px] font-mono uppercase tracking-wider text-[#646D67] dark:text-[#8E9892]">
              Trading &amp; Quant Engine
            </div>
            <div className="flex flex-wrap lg:flex-nowrap lg:flex-col gap-1">
              {TRADING_NAV.map((item) => {
                const Icon = item.icon;
                const active = activeSection === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    data-testid={`nav-${item.id}`}
                    onClick={() => {
                      setWsOpen(false);
                      onSelectSection(item.id);
                    }}
                    className={`flex items-center gap-3 px-3 py-2 rounded-xl text-left transition-all whitespace-nowrap shrink-0 cursor-pointer ${
                      active
                        ? 'bg-[#FFFFFF] dark:bg-[#2C322E] text-[#161B18] dark:text-[#E8ECE9] border border-black/[0.10] dark:border-white/[0.14] shadow-xs'
                        : 'text-[#646D67] dark:text-[#8E9892] hover:text-[#161B18] dark:hover:text-[#E8ECE9] hover:bg-black/[0.03] dark:hover:bg-white/[0.04] border border-transparent'
                    }`}
                  >
                    <Icon
                      className={`w-4 h-4 shrink-0 ${
                        active ? 'text-[#2A8556] dark:text-[#5DBE8A]' : 'text-[#646D67] dark:text-[#8E9892]'
                      }`}
                      aria-hidden="true"
                    />
                    <div>
                      <div className="text-[13px] font-medium leading-tight">{item.label}</div>
                      <div className="hidden lg:block text-[10px] font-mono text-[#646D67] dark:text-[#8E9892] mt-0.5">
                        {item.subtitle}
                      </div>
                    </div>
                  </button>
                );
              })}
            </div>
          </div>

          <div>
            <div className="hidden lg:block px-2.5 pb-1.5 text-[10px] font-mono uppercase tracking-wider text-[#646D67] dark:text-[#8E9892]">
              Core &amp; Forensics
            </div>
            <div className="flex flex-wrap lg:flex-nowrap lg:flex-col gap-1">
              {CORE_NAV.map((item) => {
                const Icon = item.icon;
                const active = activeSection === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    data-testid={`nav-${item.id}`}
                    onClick={() => {
                      setWsOpen(false);
                      onSelectSection(item.id);
                    }}
                    className={`flex items-center gap-3 px-3 py-2 rounded-xl text-left transition-all whitespace-nowrap shrink-0 cursor-pointer ${
                      active
                        ? 'bg-[#FFFFFF] dark:bg-[#2C322E] text-[#161B18] dark:text-[#E8ECE9] border border-black/[0.10] dark:border-white/[0.14] shadow-xs'
                        : 'text-[#646D67] dark:text-[#8E9892] hover:text-[#161B18] dark:hover:text-[#E8ECE9] hover:bg-black/[0.03] dark:hover:bg-white/[0.04] border border-transparent'
                    }`}
                  >
                    <Icon
                      className={`w-4 h-4 shrink-0 ${
                        active ? 'text-[#2A8556] dark:text-[#5DBE8A]' : 'text-[#646D67] dark:text-[#8E9892]'
                      }`}
                      aria-hidden="true"
                    />
                    <div>
                      <div className="text-[13px] font-medium leading-tight">{item.label}</div>
                      <div className="hidden lg:block text-[10px] font-mono text-[#646D67] dark:text-[#8E9892] mt-0.5">
                        {item.subtitle}
                      </div>
                    </div>
                  </button>
                );
              })}
            </div>
          </div>
        </nav>
      </div>

      {/* Custody & Telemetry Footer */}
      <div className="hidden lg:block p-4 border-t border-black/[0.08] dark:border-white/[0.08] space-y-2 text-xs">
        <div className="text-[11px] font-medium text-[#161B18] dark:text-[#E8ECE9]">
          Your capital, your control
        </div>
        <div className="flex items-center justify-between text-[#646D67] dark:text-[#8E9892]">
          <span>Execution Mode</span>
          <span className="font-mono text-[#2A8556] dark:text-[#5DBE8A]">
            {activeWorkspace?.brokerGuard.lockedToPaperOnly ? 'Paper-Locked' : activeWorkspace?.brokerGuard.adapter ?? 'Paper'}
          </span>
        </div>
        <div className="flex items-center justify-between text-[#646D67] dark:text-[#8E9892]">
          <span>Expectancy</span>
          <span className={`font-mono tabular-nums ${expectancyR >= 0 ? 'text-[#2A8556] dark:text-[#5DBE8A]' : 'text-rose-500'}`}>
            {expectancyR >= 0 ? '+' : ''}
            {expectancyR.toFixed(2)}R ({totalTrades})
          </span>
        </div>
        <div className="flex items-center justify-between text-[#646D67] dark:text-[#8E9892]">
          <span>Artifacts / Logs</span>
          <span className="font-mono tabular-nums">
            {artifactsCount} / {logsCount}
          </span>
        </div>
        <div className="flex items-center justify-between text-[#646D67] dark:text-[#8E9892]">
          <span>Workers / Routines</span>
          <span className="font-mono tabular-nums">
            {activeTasksCount} / {activeRoutinesCount}
          </span>
        </div>
      </div>
    </aside>
  );
}
