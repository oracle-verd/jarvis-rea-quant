import { useEffect, useState } from 'react';
import { Download, Wifi, WifiOff } from 'lucide-react';
import { usePWAInstall } from '../hooks/usePWAInstall';

export function PWAInstallButton() {
  const { canInstall, isInstalled, triggerInstall } = usePWAInstall();
  const [showInstructions, setShowInstructions] = useState(false);

  if (isInstalled) {
    return (
      <span
        data-testid="pwa-installed-badge"
        className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[11px] font-mono bg-emerald-500/10 border border-emerald-500/30 text-[#2A8556] dark:text-[#5DBE8A]"
      >
        App Installed
      </span>
    );
  }

  return (
    <div className="relative">
      <button
        type="button"
        data-testid="pwa-install-btn"
        onClick={() => {
          if (canInstall) {
            void triggerInstall();
          } else {
            setShowInstructions((prev) => !prev);
          }
        }}
        title={canInstall ? 'Install JARVIS as an offline-ready desktop/mobile app' : 'Show PWA install steps'}
        className="ac-glass-btn inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-full text-[11px] font-medium cursor-pointer whitespace-nowrap"
      >
        <Download className="w-3.5 h-3.5 text-[#2A8556] dark:text-[#5DBE8A]" aria-hidden="true" />
        <span>{canInstall ? 'Install App' : 'PWA Ready'}</span>
      </button>

      {showInstructions && !canInstall && (
        <div
          role="dialog"
          aria-label="PWA Install Instructions"
          className="absolute right-0 mt-2 w-64 p-3 rounded-xl ac-surface border border-black/15 dark:border-white/15 shadow-xl z-50 text-[11px] font-mono space-y-1.5"
        >
          <div className="font-semibold text-[#161B18] dark:text-[#E8ECE9]">
            Install Offline App
          </div>
          <p className="text-[#646D67] dark:text-[#8E9892] leading-relaxed">
            Use browser menu → <strong>Install App</strong> (Desktop/Android) or <strong>Share → Add to Home Screen</strong> (iOS). Local IndexedDB + Service Worker keep your workspace cached offline.
          </p>
          <button
            type="button"
            onClick={() => setShowInstructions(false)}
            className="text-[#2A8556] dark:text-[#5DBE8A] underline cursor-pointer"
          >
            Dismiss
          </button>
        </div>
      )}
    </div>
  );
}

export function OfflineIndicator({
  onOnlineReconnect,
}: {
  onOnlineReconnect?: () => void;
}) {
  const [online, setOnline] = useState(
    typeof navigator !== 'undefined' ? navigator.onLine : true,
  );

  useEffect(() => {
    const handleOnline = () => {
      setOnline(true);
      onOnlineReconnect?.();
    };
    const handleOffline = () => setOnline(false);

    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);
    return () => {
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
    };
  }, [onOnlineReconnect]);

  return (
    <span
      data-testid="network-status-pill"
      title={
        online
          ? 'Connected — Server 24/7 autonomous engine & Cloud Vault active'
          : 'Device offline — Local IndexedDB vault cached; server engine keeps scanning & trading autonomously'
      }
      className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[11px] font-mono border whitespace-nowrap ${
        online
          ? 'bg-emerald-500/10 border-emerald-500/30 text-[#2A8556] dark:text-[#5DBE8A]'
          : 'bg-amber-500/15 border-amber-500/40 text-amber-700 dark:text-amber-300'
      }`}
    >
      {online ? (
        <Wifi className="w-3 h-3" aria-hidden="true" />
      ) : (
        <WifiOff className="w-3 h-3" aria-hidden="true" />
      )}
      <span>{online ? '24/7 Live' : 'Offline Cached'}</span>
    </span>
  );
}
