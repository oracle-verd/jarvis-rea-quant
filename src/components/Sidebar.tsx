import { Activity, BookOpen, BrainCircuit, Cpu, Home, ShieldCheck, Terminal } from 'lucide-react';
import { NavSection } from './types';

interface SidebarProps {
  activeSection: NavSection;
  onSelectSection: (section: NavSection) => void;
  artifactsCount: number;
  logsCount: number;
  totalTrades: number;
  expectancyR: number;
  activeTasksCount?: number;
  activeRoutinesCount?: number;
}

const NAV_ITEMS: { id: NavSection; label: string; subtitle: string; icon: typeof Terminal }[] = [
  { id: 'home', label: 'Holo Home', subtitle: 'Merged Avatar & Reactor', icon: Home },
  { id: 'core', label: 'Core Command', subtitle: 'Orchestration & Guardrails', icon: Terminal },
  { id: 'rea', label: 'RE-Lab Inspector', subtitle: 'morluto/rea & 263 MCP Tools', icon: ShieldCheck },
  { id: 'ict', label: 'ICT + DexterLab', subtitle: '2022 Model & SD Math', icon: Activity },
  { id: 'journal', label: 'Learning Journal', subtitle: 'Post-Trade Attribution', icon: BookOpen },
  { id: 'automation', label: 'Memory & Tasks', subtitle: 'Mark-LVII Subsystems', icon: BrainCircuit },
];

export function Sidebar({
  activeSection,
  onSelectSection,
  artifactsCount,
  logsCount,
  totalTrades,
  expectancyR,
  activeTasksCount = 0,
  activeRoutinesCount = 0,
}: SidebarProps) {
  return (
    <aside className="w-full lg:w-64 shrink-0 border-b lg:border-b-0 lg:border-r border-slate-800/80 bg-[#090f1a] flex flex-col justify-between">
      <div>
        <button
          type="button"
          onClick={() => onSelectSection('home')}
          className="w-full px-5 py-4 border-b border-slate-800/80 flex items-center gap-2.5 text-left hover:bg-slate-800/30 transition-colors cursor-pointer"
        >
          <div className="w-8 h-8 rounded-md bg-cyan-500/10 border border-cyan-500/30 flex items-center justify-center text-cyan-300 shrink-0">
            <Cpu className="w-4 h-4" aria-hidden="true" />
          </div>
          <div>
            <div className="text-sm font-semibold tracking-tight text-slate-100 whitespace-nowrap">
              JARVIS Mark-LVII
            </div>
            <div className="text-[11px] text-slate-400 whitespace-nowrap">
              Autonomous Core + REA
            </div>
          </div>
        </button>

        <nav aria-label="Primary sections" className="p-3 flex lg:flex-col gap-1 overflow-x-auto">
          {NAV_ITEMS.map((item) => {
            const Icon = item.icon;
            const active = activeSection === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => onSelectSection(item.id)}
                className={`flex items-center gap-3 px-3 py-2.5 rounded-md text-left transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  active
                    ? 'bg-cyan-500/12 text-cyan-200 border border-cyan-500/35'
                    : 'text-slate-400 hover:text-slate-200 hover:bg-slate-800/40 border border-transparent'
                }`}
              >
                <Icon className={`w-4 h-4 shrink-0 ${active ? 'text-cyan-300' : 'text-slate-500'}`} aria-hidden="true" />
                <div>
                  <div className="text-[13px] font-medium leading-tight">{item.label}</div>
                  <div className="hidden lg:block text-[11px] text-slate-500 mt-0.5">{item.subtitle}</div>
                </div>
              </button>
            );
          })}
        </nav>
      </div>

      <div className="hidden lg:block p-4 border-t border-slate-800/80 space-y-2.5 text-xs">
        <div className="text-[11px] font-medium text-slate-400">Workspace Telemetry</div>
        <div className="flex items-center justify-between text-slate-300">
          <span className="text-slate-400">Artifacts</span>
          <span className="font-mono tabular-nums">{artifactsCount}</span>
        </div>
        <div className="flex items-center justify-between text-slate-300">
          <span className="text-slate-400">Evidence Reports</span>
          <span className="font-mono tabular-nums">{logsCount}</span>
        </div>
        <div className="flex items-center justify-between text-slate-300">
          <span className="text-slate-400">Workers / Routines</span>
          <span className="font-mono tabular-nums">
            {activeTasksCount} / {activeRoutinesCount}
          </span>
        </div>
        <div className="flex items-center justify-between text-slate-300">
          <span className="text-slate-400">Journal Expectancy</span>
          <span className={`font-mono tabular-nums ${expectancyR >= 0 ? 'text-emerald-400' : 'text-rose-400'}`}>
            {expectancyR >= 0 ? '+' : ''}{expectancyR.toFixed(2)}R ({totalTrades})
          </span>
        </div>
      </div>
    </aside>
  );
}
