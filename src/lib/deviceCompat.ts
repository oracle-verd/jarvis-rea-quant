export type DeviceFormFactor =
  | 'pc'
  | 'ios_phone'
  | 'android_phone'
  | 'tablet'
  | 'android_tv';

export type DeviceDisplayMode = 'auto' | 'desktop' | 'mobile' | 'tv';

export type PerfTier = 'lite' | 'balanced' | 'full';

export type DpadDirection = 'up' | 'down' | 'left' | 'right';

export interface DeviceEnvironmentInput {
  userAgent: string;
  width: number;
  height: number;
  coarsePointer: boolean;
  anyHover: boolean;
  maxTouchPoints: number;
  standalone?: boolean;
  override?: DeviceDisplayMode;
  hardwareConcurrency?: number;
  deviceMemoryGb?: number;
  prefersReducedMotion?: boolean;
}

export interface DeviceProfile {
  formFactor: DeviceFormFactor;
  effectiveLayout: 'desktop' | 'mobile' | 'tv';
  displayModeOverride: DeviceDisplayMode;
  isTouch: boolean;
  isIos: boolean;
  isAndroid: boolean;
  isTv: boolean;
  isMobileViewport: boolean;
  isTablet: boolean;
  isStandalonePwa: boolean;
  recommendedTouchTargetPx: number;
  chartIframeHeightPx: number;
  perfTier: PerfTier;
  label: string;
}

export interface SpatialRect {
  index: number;
  left: number;
  top: number;
  width: number;
  height: number;
  disabled?: boolean;
}

const TV_UA_RE =
  /android.*tv|googletv|bravia|aft[a-z0-9]|tizen|web0s|webos|smart-tv|smarttv|hbbtv|shield|chromecast|viera|netcast|roku|firetv|silk\/.*tv/i;

export function detectDeviceProfile(input: DeviceEnvironmentInput): DeviceProfile {
  const ua = input.userAgent || '';
  const width = Math.max(0, input.width || 0);
  const maxTouchPoints = Math.max(0, input.maxTouchPoints || 0);
  const override: DeviceDisplayMode = input.override ?? 'auto';

  const isIosUa =
    /iphone|ipod|ipad/i.test(ua) ||
    (/macintosh/i.test(ua) && maxTouchPoints > 1);
  const isAndroidUa = /android/i.test(ua);

  const isTvByUa = TV_UA_RE.test(ua);
  const isSideloadedAndroidTv =
    isAndroidUa && width >= 960 && maxTouchPoints === 0 && !input.anyHover;
  const detectedTv = isTvByUa || isSideloadedAndroidTv;

  let formFactor: DeviceFormFactor = 'pc';
  if (detectedTv) {
    formFactor = 'android_tv';
  } else if (/iphone|ipod/i.test(ua)) {
    formFactor = 'ios_phone';
  } else if (isIosUa) {
    formFactor = width > 0 && width < 768 ? 'ios_phone' : 'tablet';
  } else if (isAndroidUa) {
    formFactor = width > 0 && width < 768 ? 'android_phone' : /mobile/i.test(ua) && width < 900 ? 'android_phone' : 'tablet';
  } else if (width > 0 && width < 768) {
    formFactor = input.coarsePointer ? 'android_phone' : 'android_phone';
  } else if (width >= 768 && width <= 1180 && (input.coarsePointer || maxTouchPoints > 0)) {
    formFactor = 'tablet';
  }

  let effectiveLayout: 'desktop' | 'mobile' | 'tv' =
    formFactor === 'android_tv'
      ? 'tv'
      : formFactor === 'ios_phone' || formFactor === 'android_phone'
        ? 'mobile'
        : 'desktop';

  if (override === 'tv') {
    effectiveLayout = 'tv';
  } else if (override === 'mobile') {
    effectiveLayout = 'mobile';
  } else if (override === 'desktop') {
    effectiveLayout = 'desktop';
  }

  const isTv = effectiveLayout === 'tv';
  const isMobileViewport = effectiveLayout === 'mobile';
  const isTablet = formFactor === 'tablet' && override === 'auto';
  const isTouch =
    !isTv && (input.coarsePointer || maxTouchPoints > 0 || isMobileViewport || isTablet);

  const recommendedTouchTargetPx = isTv ? 48 : isTouch ? 44 : 32;
  const chartIframeHeightPx = isTv
    ? 560
    : isMobileViewport
      ? 330
      : isTablet
        ? 440
        : 490;

  const label = isTv
    ? 'TV 10ft'
    : formFactor === 'ios_phone'
      ? 'iPhone / iOS'
      : formFactor === 'android_phone'
        ? 'Android Phone'
        : isTablet
          ? isIosUa
            ? 'iPadOS'
            : 'Tablet'
          : isMobileViewport
            ? 'Mobile'
            : 'Desktop PC';

  const cores = input.hardwareConcurrency ?? 8;
  const memGb = input.deviceMemoryGb ?? 8;
  const perfTier: PerfTier =
    input.prefersReducedMotion || isTv || isMobileViewport || cores <= 4 || memGb <= 4
      ? 'lite'
      : isTablet || cores <= 6
        ? 'balanced'
        : 'full';

  return {
    formFactor,
    effectiveLayout,
    displayModeOverride: override,
    isTouch,
    isIos: isIosUa,
    isAndroid: isAndroidUa,
    isTv,
    isMobileViewport,
    isTablet,
    isStandalonePwa: Boolean(input.standalone),
    recommendedTouchTargetPx,
    chartIframeHeightPx,
    perfTier,
    label,
  };
}

/**
 * Spatial 2D focus navigation solver for Android TV / Smart TV D-pad remotes
 * and keyboard arrow navigation across non-linear grid cards & bars.
 */
export function findSpatialNextElementIndex(
  rects: SpatialRect[],
  currentIndex: number,
  direction: DpadDirection,
): number | null {
  const current = rects.find((r) => r.index === currentIndex);
  if (!current || current.width <= 0 || current.height <= 0) {
    const firstValid = rects.find((r) => !r.disabled && r.width > 0 && r.height > 0);
    return firstValid ? firstValid.index : null;
  }

  const curCx = current.left + current.width / 2;
  const curCy = current.top + current.height / 2;
  const curRight = current.left + current.width;
  const curBottom = current.top + current.height;

  let bestIdx: number | null = null;
  let bestScore = Infinity;

  for (const cand of rects) {
    if (cand.disabled || cand.index === currentIndex || cand.width <= 0 || cand.height <= 0) {
      continue;
    }

    const candCx = cand.left + cand.width / 2;
    const candCy = cand.top + cand.height / 2;
    const candRight = cand.left + cand.width;
    const candBottom = cand.top + cand.height;

    const dx = candCx - curCx;
    const dy = candCy - curCy;

    let primaryDist = 0;
    let perpDist = 0;
    let overlapsOrtho = false;

    if (direction === 'right') {
      if (dx <= 4) continue;
      primaryDist = Math.max(0, cand.left - curRight) * 0.6 + dx * 0.4;
      perpDist = Math.abs(dy);
      overlapsOrtho = !(candBottom < current.top || cand.top > curBottom);
    } else if (direction === 'left') {
      if (dx >= -4) continue;
      primaryDist = Math.max(0, current.left - candRight) * 0.6 + Math.abs(dx) * 0.4;
      perpDist = Math.abs(dy);
      overlapsOrtho = !(candBottom < current.top || cand.top > curBottom);
    } else if (direction === 'down') {
      if (dy <= 4) continue;
      primaryDist = Math.max(0, cand.top - curBottom) * 0.6 + dy * 0.4;
      perpDist = Math.abs(dx);
      overlapsOrtho = !(candRight < current.left || cand.left > curRight);
    } else {
      // up
      if (dy >= -4) continue;
      primaryDist = Math.max(0, current.top - candBottom) * 0.6 + Math.abs(dy) * 0.4;
      perpDist = Math.abs(dx);
      overlapsOrtho = !(candRight < current.left || cand.left > curRight);
    }

    const alignmentBonus = overlapsOrtho ? 0.55 : 1.0;
    const score = (primaryDist + perpDist * 2.35) * alignmentBonus;

    if (score < bestScore) {
      bestScore = score;
      bestIdx = cand.index;
    }
  }

  return bestIdx;
}

export function getAudioContextConstructor(): typeof AudioContext | null {
  if (typeof window === 'undefined') return null;
  const win = window as unknown as {
    AudioContext?: typeof AudioContext;
    webkitAudioContext?: typeof AudioContext;
  };
  return win.AudioContext ?? win.webkitAudioContext ?? null;
}

export async function copyTextCrossDevice(text: string): Promise<boolean> {
  if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
    try {
      await navigator.clipboard.writeText(text);
      return true;
    } catch {
      // Fall back to execCommand on iOS Safari / restricted contexts
    }
  }

  if (typeof document === 'undefined') return false;
  try {
    const textarea = document.createElement('textarea');
    textarea.value = text;
    textarea.setAttribute('readonly', '');
    textarea.style.position = 'fixed';
    textarea.style.top = '-9999px';
    textarea.style.left = '-9999px';
    document.body.appendChild(textarea);
    textarea.focus();
    textarea.select();
    textarea.setSelectionRange(0, text.length);
    const ok = document.execCommand('copy');
    document.body.removeChild(textarea);
    return ok;
  } catch {
    return false;
  }
}
