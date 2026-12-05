import { Cloud, CloudOff, Lock, Mic, Moon, PhoneOff, RefreshCw, ShieldAlert, ShieldCheck, Sun } from 'lucide-react';
import { JarvisMode, NavSection, ThemeMode, VaultSyncStatus } from './types';
import { VoiceStatus } from '../hooks/useJarvisVoice';
import { OfflineIndicator, PWAInstallButton } from './PwaStatusControls';

interface TopBarProps {
  activeSection: NavSection;
  activeMode: JarvisMode;
  workspaceName: string;
  themeMode: ThemeMode;
  onChangeTheme: (theme: ThemeMode) => void;
  sandboxVerified: boolean;
  maxRiskPct: number;
  nyTime: string;
  killzone: string;
  onToggleSandbox: () => void;
  togglingSandbox: boolean;
  voiceStatus: VoiceStatus;
  onToggleVoice: () => void;
  vaultStatus?: VaultSyncStatus;
  onVaultAction?: () => void;
  onReconnectResync?: () => void;
}

const SECTION_LABELS: Record<NavSection, string> = {
  home: 'Overview & Holo Core',
  scanner: '01 / SCAN · Multi-Asset Pulse & Paper Desk',
  ict: '02 / SCORE · ICT 2022 + DexterLab Terminal',
  backtest: 'Backtesting & AI Self-Training Lab',
  journal: 'Continuous Learning Journal',
  core: 'Mark-LVII Core Command',
  rea: 'RE-Lab Forensic Workbench',
  automation: 'Memory, Vault, Workers & Alerts',
};

export function TopBar({
  activeSection,
  activeMode,
  workspaceName,
  themeMode,
  onChangeTheme,
  sandboxVerified,
  maxRiskPct,
  nyTime,
  killzone,
  onToggleSandbox,
  togglingSandbox,
  voiceStatus,
  onToggleVoice,
  vaultStatus,
  onVaultAction,
  onReconnectResync,
}: TopBarProps) {
  const voiceActive = voiceStatus === 'live' || voiceStatus === 'connecting';

  return (
    <header className="px-4 md:px-6 py-3 border-b border-black/[0.08] dark:border-white/[0.08] bg-[#F7F8F7]/90 dark:bg-[#0E1310]/90 backdrop-blur-md flex flex-wrap items-center justify-between gap-3 transition-colors duration-200">
      <div className="min-w-0">
        <div className="text-xs font-medium text-[#161B18] dark:text-[#E8ECE9] truncate">
          {workspaceName} <span className="text-[#646D67] dark:text-[#8E9892] mx-1">/</span>{' '}
          {SECTION_LABELS[activeSection]}
        </div>
        <div className="flex flex-wrap items-center gap-2 text-[11px] text-[#646D67] dark:text-[#8E9892] mt-0.5 font-mono tabular-nums">
          <span>Mode: {activeMode}</span>
          <span aria-hidden="true">·</span>
          <span>{nyTime} NY</span>
          <span aria-hidden="true">·</span>
          <span>{killzone}</span>
          <span aria-hidden="true">·</span>
          <span className="text-[#2A8556] dark:text-[#5DBE8A]">Risk Cap {maxRiskPct.toFixed(2)}%</span>
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-2 max-w-full">
        <OfflineIndicator onOnlineReconnect={onReconnectResync} />
        <PWAInstallButton />

        {vaultStatus && onVaultAction && (
          <button
            type="button"
            data-testid="topbar-vault-btn"
            onClick={onVaultAction}
            title={
              vaultStatus.signedIn
                ? `Cloud Vault connected (${vaultStatus.userEmail ?? vaultStatus.userDisplayName ?? 'Google'}) · Click to manage`
                : 'Connect Google Cloud Vault so running trades & assets survive redeployments'
            }
            className="ac-glass-btn inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-full text-[11px] font-mono cursor-pointer whitespace-nowrap shrink-0"
          >
            {vaultStatus.syncing ? (
              <RefreshCw className="w-3.5 h-3.5 animate-spin text-[#2A8556] dark:text-[#5DBE8A]" aria-hidden="true" />
            ) : vaultStatus.signedIn ? (
              <Cloud className="w-3.5 h-3.5 text-[#2A8556] dark:text-[#5DBE8A]" aria-hidden="true" />
            ) : (
              <CloudOff className="w-3.5 h-3.5 text-amber-500" aria-hidden="true" />
            )}
            <span>{vaultStatus.signedIn ? 'Cloud Vault' : 'Connect Vault'}</span>
          </button>
        )}

        {/* AlphaChaser Light | Dark Preview Toggle */}
        <div
          role="group"
          aria-label="Theme Appearance"
          className="ac-segmented inline-flex items-center gap-0.5"
        >
          <button
            type="button"
            data-testid="theme-light-btn"
            onClick={() => onChangeTheme('light')}
            className={`ac-segmented-item inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-medium cursor-pointer ${
              themeMode === 'light'
                ? 'ac-segmented-item-active'
                : 'text-[#646D67] dark:text-[#8E9892] hover:text-[#161B18] dark:hover:text-[#E8ECE9]'
            }`}
          >
            <Sun className="w-3 h-3" aria-hidden="true" />
            Light
          </button>
          <button
            type="button"
            data-testid="theme-dark-btn"
            onClick={() => onChangeTheme('dark')}
            className={`ac-segmented-item inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-medium cursor-pointer ${
              themeMode === 'dark'
                ? 'ac-segmented-item-active'
                : 'text-[#646D67] dark:text-[#8E9892] hover:text-[#161B18] dark:hover:text-[#E8ECE9]'
            }`}
          >
            <Moon className="w-3 h-3" aria-hidden="true" />
            Dark
          </button>
        </div>

        <button
          type="button"
          disabled={togglingSandbox}
          onClick={onToggleSandbox}
          title={sandboxVerified ? 'VM Sandbox Verified — click to lock static-only' : 'Static-Only Mode — click to verify VM'}
          className="ac-glass-btn inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs font-medium cursor-pointer whitespace-nowrap shrink-0"
        >
          {sandboxVerified ? (
            <ShieldCheck className="w-3.5 h-3.5 text-[#2A8556] dark:text-[#5DBE8A]" aria-hidden="true" />
          ) : (
            <ShieldAlert className="w-3.5 h-3.5 text-amber-500" aria-hidden="true" />
          )}
          <span>{sandboxVerified ? 'VM Verified' : 'Static Lock'}</span>
          <Lock className="w-3 h-3 opacity-60" aria-hidden="true" />
        </button>

        <button
          type="button"
          onClick={onToggleVoice}
          className={`inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-full text-xs font-medium whitespace-nowrap shrink-0 cursor-pointer transition-all ${
            voiceActive
              ? 'bg-rose-500/15 text-rose-500 dark:text-rose-200 border border-rose-500/40'
              : 'ac-primary-btn'
          }`}
        >
          {voiceActive ? (
            <PhoneOff className="w-3.5 h-3.5" aria-hidden="true" />
          ) : (
            <Mic className="w-3.5 h-3.5" aria-hidden="true" />
          )}
          {voiceStatus === 'connecting' ? 'Connecting...' : voiceActive ? 'End Voice' : 'Talk to JARVIS'}
        </button>
      </div>
    </header>
  );
}
