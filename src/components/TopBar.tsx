import { Lock, Mic, PhoneOff, ShieldAlert, ShieldCheck } from 'lucide-react';
import { JarvisMode, NavSection } from './types';
import { VoiceStatus } from '../hooks/useJarvisVoice';

interface TopBarProps {
  activeSection: NavSection;
  activeMode: JarvisMode;
  sandboxVerified: boolean;
  maxRiskPct: number;
  nyTime: string;
  killzone: string;
  onToggleSandbox: () => void;
  togglingSandbox: boolean;
  voiceStatus: VoiceStatus;
  onToggleVoice: () => void;
}

const SECTION_LABELS: Record<NavSection, string> = {
  home: 'JARVIS Mark-LVII / Holo Command Home',
  core: 'JARVIS Mark-LVII / Core Command',
  rea: 'JARVIS Mark-LVII / RE-Lab Inspector',
  ict: 'JARVIS Mark-LVII / ICT + DexterLab',
  journal: 'JARVIS Mark-LVII / Learning Journal',
  automation: 'JARVIS Mark-LVII / Memory & Tasks',
};

export function TopBar({
  activeSection,
  activeMode,
  sandboxVerified,
  maxRiskPct,
  nyTime,
  killzone,
  onToggleSandbox,
  togglingSandbox,
  voiceStatus,
  onToggleVoice,
}: TopBarProps) {
  const voiceActive = voiceStatus === 'live' || voiceStatus === 'connecting';

  return (
    <header className="px-4 md:px-5 py-2.5 border-b border-slate-800/80 bg-[#090f1a]/90 flex flex-wrap items-center justify-between gap-3">
      <div className="min-w-0">
        <div className="text-xs font-medium text-slate-300 truncate">
          {SECTION_LABELS[activeSection]}
        </div>
        <div className="flex flex-wrap items-center gap-2 text-[11px] text-slate-400 mt-0.5 font-mono tabular-nums">
          <span>Mode: {activeMode}</span>
          <span aria-hidden="true">·</span>
          <span>{nyTime} NY</span>
          <span aria-hidden="true">·</span>
          <span>{killzone}</span>
          <span aria-hidden="true">·</span>
          <span className="text-emerald-400">Risk {maxRiskPct.toFixed(2)}%</span>
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-2.5 max-w-full">
        <div className="flex items-center gap-1.5 text-xs font-mono whitespace-nowrap">
          {sandboxVerified ? (
            <ShieldCheck className="w-3.5 h-3.5 text-emerald-400" aria-hidden="true" />
          ) : (
            <ShieldAlert className="w-3.5 h-3.5 text-amber-400" aria-hidden="true" />
          )}
          <span className={sandboxVerified ? 'text-emerald-300' : 'text-amber-300'}>
            {sandboxVerified ? 'Sandbox: VM Verified' : 'Sandbox: Static-Only'}
          </span>
        </div>

        <button
          type="button"
          disabled={togglingSandbox}
          onClick={onToggleSandbox}
          className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer border ${
            sandboxVerified
              ? 'bg-slate-800/70 text-slate-200 border-slate-700 hover:bg-slate-800'
              : 'bg-amber-500/12 text-amber-200 border-amber-500/40 hover:bg-amber-500/20'
          }`}
        >
          <Lock className="w-3.5 h-3.5" aria-hidden="true" />
          {sandboxVerified ? 'Lock to Static' : 'Verify Sandbox'}
        </button>

        <button
          type="button"
          onClick={onToggleVoice}
          className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer border ${
            voiceActive
              ? 'bg-rose-500/15 text-rose-200 border-rose-500/45 hover:bg-rose-500/25'
              : 'bg-cyan-500/15 text-cyan-200 border-cyan-500/45 hover:bg-cyan-500/25'
          }`}
        >
          {voiceActive ? <PhoneOff className="w-3.5 h-3.5" aria-hidden="true" /> : <Mic className="w-3.5 h-3.5" aria-hidden="true" />}
          {voiceStatus === 'connecting' ? 'Connecting Voice...' : voiceActive ? 'End Voice' : 'Talk to JARVIS'}
        </button>
      </div>
    </header>
  );
}
