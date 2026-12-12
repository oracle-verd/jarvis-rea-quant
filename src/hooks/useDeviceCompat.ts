import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  detectDeviceProfile,
  type DeviceDisplayMode,
  type DeviceProfile,
  type DpadDirection,
  findSpatialNextElementIndex,
  type SpatialRect,
} from '../lib/deviceCompat';

const STORAGE_KEY = 'jarvis_device_display_mode';

function readInitialOverride(): DeviceDisplayMode {
  if (typeof window === 'undefined') return 'auto';
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (raw === 'desktop' || raw === 'mobile' || raw === 'tv' || raw === 'auto') {
      return raw;
    }
  } catch {
    // Ignore storage restriction
  }
  return 'auto';
}

function isEditableElement(el: Element | null): boolean {
  if (!el) return false;
  const tag = el.tagName.toLowerCase();
  if (tag === 'textarea' || tag === 'select') return true;
  if (tag === 'input') {
    const type = (el as HTMLInputElement).type?.toLowerCase() || 'text';
    return !['button', 'submit', 'reset', 'checkbox', 'radio'].includes(type);
  }
  return (el as HTMLElement).isContentEditable === true;
}

export function useDeviceCompat(options?: { keepAwake?: boolean }) {
  const [override, setOverrideState] = useState<DeviceDisplayMode>(() => readInitialOverride());
  const [viewport, setViewport] = useState<{
    width: number;
    height: number;
    coarsePointer: boolean;
    anyHover: boolean;
    standalone: boolean;
  }>(() => {
    if (typeof window === 'undefined') {
      return {
        width: 1440,
        height: 900,
        coarsePointer: false,
        anyHover: true,
        standalone: false,
      };
    }
    return {
      width: window.innerWidth,
      height: window.innerHeight,
      coarsePointer: window.matchMedia?.('(pointer: coarse)').matches ?? false,
      anyHover: window.matchMedia?.('(any-hover: hover)').matches ?? true,
      standalone:
        window.matchMedia?.('(display-mode: standalone)').matches ||
        (navigator as unknown as { standalone?: boolean }).standalone === true,
    };
  });

  const setDisplayMode = useCallback((next: DeviceDisplayMode) => {
    setOverrideState(next);
    try {
      window.localStorage.setItem(STORAGE_KEY, next);
    } catch {
      // Ignore storage errors
    }
  }, []);

  const cycleDisplayMode = useCallback(() => {
    setOverrideState((prev) => {
      const order: DeviceDisplayMode[] = ['auto', 'desktop', 'mobile', 'tv'];
      const next = order[(order.indexOf(prev) + 1) % order.length];
      try {
        window.localStorage.setItem(STORAGE_KEY, next);
      } catch {
        // Ignore storage errors
      }
      return next;
    });
  }, []);

  useEffect(() => {
    const updateViewport = () => {
      setViewport({
        width: window.innerWidth,
        height: window.innerHeight,
        coarsePointer: window.matchMedia?.('(pointer: coarse)').matches ?? false,
        anyHover: window.matchMedia?.('(any-hover: hover)').matches ?? true,
        standalone:
          window.matchMedia?.('(display-mode: standalone)').matches ||
          (navigator as unknown as { standalone?: boolean }).standalone === true,
      });
    };
    window.addEventListener('resize', updateViewport);
    window.addEventListener('orientationchange', updateViewport);
    return () => {
      window.removeEventListener('resize', updateViewport);
      window.removeEventListener('orientationchange', updateViewport);
    };
  }, []);

  const profile: DeviceProfile = useMemo(() => {
    const ua = typeof navigator !== 'undefined' ? navigator.userAgent : '';
    const maxTouchPoints = typeof navigator !== 'undefined' ? navigator.maxTouchPoints ?? 0 : 0;
    const navExt =
      typeof navigator !== 'undefined'
        ? (navigator as Navigator & { deviceMemory?: number })
        : undefined;
    const hardwareConcurrency = navExt?.hardwareConcurrency;
    const deviceMemoryGb = navExt?.deviceMemory;
    const prefersReducedMotion =
      typeof window !== 'undefined'
        ? window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false
        : false;
    return detectDeviceProfile({
      userAgent: ua,
      width: viewport.width,
      height: viewport.height,
      coarsePointer: viewport.coarsePointer,
      anyHover: viewport.anyHover,
      maxTouchPoints,
      standalone: viewport.standalone,
      override,
      hardwareConcurrency,
      deviceMemoryGb,
      prefersReducedMotion,
    });
  }, [override, viewport]);

  // Reflect device mode & performance tier on <html> so CSS TV / low-end rules update immediately
  useEffect(() => {
    const root = document.documentElement;
    root.dataset.deviceMode = profile.effectiveLayout;
    root.dataset.formFactor = profile.formFactor;
    root.dataset.perfTier = profile.perfTier;
  }, [profile.effectiveLayout, profile.formFactor, profile.perfTier]);

  // Global Android TV / Smart TV D-Pad Spatial Navigation (+ Shift+Arrow on PC keyboards)
  useEffect(() => {
    function handleKeyDown(ev: KeyboardEvent) {
      let dir: DpadDirection | null = null;
      if (ev.key === 'ArrowUp') dir = 'up';
      else if (ev.key === 'ArrowDown') dir = 'down';
      else if (ev.key === 'ArrowLeft') dir = 'left';
      else if (ev.key === 'ArrowRight') dir = 'right';

      if (!dir) return;

      const active = document.activeElement as HTMLElement | null;
      const inEditable = isEditableElement(active);

      // In normal text inputs, let left/right edit text; in TV mode Up/Down can exit single-line inputs
      if (inEditable) {
        const isTextarea = active?.tagName.toLowerCase() === 'textarea';
        const isSelect = active?.tagName.toLowerCase() === 'select';
        if (!profile.isTv || isTextarea || isSelect || dir === 'left' || dir === 'right') {
          return;
        }
      }

      // Only intercept plain arrow keys when TV mode is active (or Shift+Arrow anywhere for D-Pad navigation)
      if (!profile.isTv && !ev.shiftKey) {
        return;
      }

      const candidates = Array.from(
        document.querySelectorAll<HTMLElement>(
          'button:not([disabled]), a[href], input:not([disabled]):not([type="hidden"]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])',
        ),
      ).filter((el) => {
        if (el.getAttribute('aria-hidden') === 'true') return false;
        const rect = el.getBoundingClientRect();
        return rect.width > 4 && rect.height > 4 && el.offsetParent !== null;
      });

      if (candidates.length === 0) return;

      const rects: SpatialRect[] = candidates.map((el, index) => {
        const r = el.getBoundingClientRect();
        return {
          index,
          left: r.left,
          top: r.top,
          width: r.width,
          height: r.height,
        };
      });

      const currentIdx = active ? candidates.indexOf(active) : -1;
      const nextIdx =
        currentIdx === -1
          ? 0
          : findSpatialNextElementIndex(rects, currentIdx, dir);

      if (nextIdx !== null && candidates[nextIdx]) {
        ev.preventDefault();
        const target = candidates[nextIdx];
        target.focus({ preventScroll: true });
        target.scrollIntoView({ behavior: 'smooth', block: 'nearest', inline: 'nearest' });
      }
    }

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [profile.isTv]);

  // Optional Screen Wake Lock while live voice/monitoring is active (gracefully no-ops if unsupported)
  useEffect(() => {
    if (!options?.keepAwake) return;
    const nav = navigator as Navigator & {
      wakeLock?: { request: (type: 'screen') => Promise<{ release: () => Promise<void> }> };
    };
    if (!nav.wakeLock?.request) return;

    let sentinel: { release: () => Promise<void> } | null = null;
    let cancelled = false;

    const acquire = async () => {
      try {
        if (document.visibilityState !== 'visible') return;
        sentinel = await nav.wakeLock!.request('screen');
      } catch {
        // iOS <16.4 or battery saver may reject silently
      }
    };

    void acquire();
    const onVis = () => {
      if (!cancelled && document.visibilityState === 'visible') {
        void acquire();
      }
    };
    document.addEventListener('visibilitychange', onVis);

    return () => {
      cancelled = true;
      document.removeEventListener('visibilitychange', onVis);
      if (sentinel) {
        void sentinel.release().catch(() => {});
      }
    };
  }, [options?.keepAwake]);

  return {
    profile,
    displayMode: override,
    setDisplayMode,
    cycleDisplayMode,
  };
}
