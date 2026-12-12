import { useState } from 'react';
import {
  Activity,
  BookOpen,
  BrainCircuit,
  FlaskConical,
  Home,
  LayoutGrid,
  Radar,
  ShieldCheck,
  Terminal,
  X,
  Zap,
} from 'lucide-react';
import { NavSection } from './types';

interface MobileBottomDockProps {
  activeSection: NavSection;
  onSelectSection: (section: NavSection) => void;
  forceShow?: boolean;
}

const PRIMARY_TABS: { id: NavSection; label: string; icon: typeof Home }[] = [
  { id: 'home', label: 'Core', icon: Home },
  { id: 'scanner', label: 'Radar', icon: Radar },
  { id: 'ict', label: 'ICT+SD', icon: Activity },
  { id: 'backtest', label: 'Backtest', icon: FlaskConical },
];

const MORE_TABS: { id: NavSection; label: string; subtitle: string; icon: typeof Home }[] = [
  { id: 'weltrade', label: 'Weltrade SyntX Fleet', subtitle: 'All 41 SyntX Always-On', icon: Zap },
  { id: 'journal', label: 'Learning Journal', subtitle: 'Attribution & R-Curve', icon: BookOpen },
  { id: 'core', label: 'Core Command', subtitle: 'Mark-LVII Orchestrator', icon: Terminal },
  { id: 'rea', label: 'RE-Lab Forensic', subtitle: 'morluto/rea & 263 MCP', icon: ShieldCheck },
  { id: 'automation', label: 'Memory & Alerts', subtitle: 'Vault, Workers & TG', icon: BrainCircuit },
];

export function MobileBottomDock({
  activeSection,
  onSelectSection,
  forceShow = false,
}: MobileBottomDockProps) {
  const [drawerOpen, setDrawerOpen] = useState(false);
  const moreIsActive = MORE_TABS.some((t) => t.id === activeSection);

  return (
    <>
      {drawerOpen && (
        <div
          className={`${forceShow ? 'fixed' : 'fixed md:hidden'} inset-0 z-50 bg-black/50 backdrop-blur-xs flex items-end`}
          onClick={() => setDrawerOpen(false)}
        >
          <div
            role="dialog"
            aria-label="Additional JARVIS Modules"
            className="w-full bg-[#F1F3F1] dark:bg-[#101512] border-t border-black/15 dark:border-white/15 rounded-t-2xl p-4 safe-pb space-y-3 shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between">
              <span className="text-xs font-mono uppercase tracking-wider text-[#646D67] dark:text-[#8E9892]">
                Additional Modules
              </span>
              <button
                type="button"
                aria-label="Close modules sheet"
                onClick={() => setDrawerOpen(false)}
                className="ac-glass-btn p-2 rounded-xl cursor-pointer"
              >
                <X className="w-4 h-4" aria-hidden="true" />
              </button>
            </div>

            <div className="grid grid-cols-1 gap-2">
              {MORE_TABS.map((item) => {
                const Icon = item.icon;
                const active = activeSection === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    data-testid={`mobile-drawer-${item.id}`}
                    onClick={() => {
                      onSelectSection(item.id);
                      setDrawerOpen(false);
                    }}
                    className={`flex items-center gap-3 px-3.5 py-3 rounded-xl text-left cursor-pointer border ${
                      active
                        ? 'bg-[#FFFFFF] dark:bg-[#2C322E] border-[#5DBE8A]/50 text-[#161B18] dark:text-[#E8ECE9]'
                        : 'ac-surface-muted text-[#161B18] dark:text-[#E8ECE9]'
                    }`}
                  >
                    <Icon
                      className={`w-4 h-4 shrink-0 ${
                        active ? 'text-[#2A8556] dark:text-[#5DBE8A]' : 'text-[#646D67] dark:text-[#8E9892]'
                      }`}
                      aria-hidden="true"
                    />
                    <div className="min-w-0">
                      <div className="text-sm font-medium">{item.label}</div>
                      <div className="text-[11px] font-mono text-[#646D67] dark:text-[#8E9892]">
                        {item.subtitle}
                      </div>
                    </div>
                  </button>
                );
              })}
            </div>
          </div>
        </div>
      )}

      <nav
        aria-label="Mobile quick navigation"
        data-testid="mobile-bottom-dock"
        className={`${
          forceShow ? 'fixed' : 'fixed md:hidden'
        } bottom-0 inset-x-0 z-40 border-t border-black/10 dark:border-white/10 bg-[#F1F3F1]/98 dark:bg-[#101512]/98 safe-pb px-2 pt-1.5 shadow-[0_-8px_24px_rgba(0,0,0,0.18)]`}
      >
        <div className="grid grid-cols-5 gap-1 max-w-lg mx-auto">
          {PRIMARY_TABS.map((tab) => {
            const Icon = tab.icon;
            const active = activeSection === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                data-testid={`mobile-nav-${tab.id}`}
                onClick={() => {
                  setDrawerOpen(false);
                  onSelectSection(tab.id);
                }}
                className={`flex flex-col items-center justify-center gap-0.5 py-1.5 px-1 rounded-xl cursor-pointer transition-colors ${
                  active
                    ? 'bg-emerald-500/15 text-[#2A8556] dark:text-[#5DBE8A] font-semibold'
                    : 'text-[#646D67] dark:text-[#8E9892]'
                }`}
              >
                <Icon className="w-4 h-4" aria-hidden="true" />
                <span className="text-[10px] font-mono leading-tight">{tab.label}</span>
              </button>
            );
          })}

          <button
            type="button"
            data-testid="mobile-nav-more"
            aria-expanded={drawerOpen}
            onClick={() => setDrawerOpen((v) => !v)}
            className={`flex flex-col items-center justify-center gap-0.5 py-1.5 px-1 rounded-xl cursor-pointer transition-colors ${
              moreIsActive || drawerOpen
                ? 'bg-emerald-500/15 text-[#2A8556] dark:text-[#5DBE8A] font-semibold'
                : 'text-[#646D67] dark:text-[#8E9892]'
            }`}
          >
            <LayoutGrid className="w-4 h-4" aria-hidden="true" />
            <span className="text-[10px] font-mono leading-tight">More</span>
          </button>
        </div>
      </nav>
    </>
  );
}
