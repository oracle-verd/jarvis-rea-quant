import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  detectDeviceProfile,
  findSpatialNextElementIndex,
  type SpatialRect,
} from './deviceCompat';

describe('detectDeviceProfile', () => {
  it('classifies Windows/macOS desktop as pc with desktop layout', () => {
    const profile = detectDeviceProfile({
      userAgent:
        'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 Chrome/126.0.0.0 Safari/537.36',
      width: 1440,
      height: 900,
      coarsePointer: false,
      anyHover: true,
      maxTouchPoints: 0,
    });
    assert.equal(profile.formFactor, 'pc');
    assert.equal(profile.effectiveLayout, 'desktop');
    assert.equal(profile.isTv, false);
    assert.equal(profile.isMobileViewport, false);
    assert.equal(profile.chartIframeHeightPx, 490);
  });

  it('classifies iPhone Safari and touch iPadOS cleanly', () => {
    const iphone = detectDeviceProfile({
      userAgent:
        'Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 Version/17.5 Mobile/15E148 Safari/604.1',
      width: 390,
      height: 844,
      coarsePointer: true,
      anyHover: false,
      maxTouchPoints: 5,
    });
    assert.equal(iphone.formFactor, 'ios_phone');
    assert.equal(iphone.effectiveLayout, 'mobile');
    assert.equal(iphone.isIos, true);
    assert.equal(iphone.recommendedTouchTargetPx, 44);
    assert.equal(iphone.chartIframeHeightPx, 330);

    const ipad = detectDeviceProfile({
      userAgent:
        'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 Version/17.5 Safari/605.1.15',
      width: 820,
      height: 1180,
      coarsePointer: true,
      anyHover: false,
      maxTouchPoints: 5,
    });
    assert.equal(ipad.formFactor, 'tablet');
    assert.equal(ipad.isIos, true);
    assert.equal(ipad.isTablet, true);
    assert.equal(ipad.chartIframeHeightPx, 440);
  });

  it('classifies Android phone and Android TV / Smart TV browsers', () => {
    const androidPhone = detectDeviceProfile({
      userAgent:
        'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 Chrome/126.0.0.0 Mobile Safari/537.36',
      width: 360,
      height: 800,
      coarsePointer: true,
      anyHover: false,
      maxTouchPoints: 5,
    });
    assert.equal(androidPhone.formFactor, 'android_phone');
    assert.equal(androidPhone.effectiveLayout, 'mobile');
    assert.equal(androidPhone.isAndroid, true);

    const androidTv = detectDeviceProfile({
      userAgent:
        'Mozilla/5.0 (Linux; Android 12; BRAVIA 4K VH2) AppleWebKit/537.36 Chrome/120.0.0.0 Safari/537.36',
      width: 1920,
      height: 1080,
      coarsePointer: false,
      anyHover: false,
      maxTouchPoints: 0,
    });
    assert.equal(androidTv.formFactor, 'android_tv');
    assert.equal(androidTv.effectiveLayout, 'tv');
    assert.equal(androidTv.isTv, true);
    assert.equal(androidTv.recommendedTouchTargetPx, 48);
    assert.equal(androidTv.chartIframeHeightPx, 560);
  });

  it('respects manual device display override for TV 10ft testing on PC', () => {
    const tvOverride = detectDeviceProfile({
      userAgent: 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 Chrome/126.0.0.0 Safari/537.36',
      width: 1920,
      height: 1080,
      coarsePointer: false,
      anyHover: true,
      maxTouchPoints: 0,
      override: 'tv',
    });
    assert.equal(tvOverride.effectiveLayout, 'tv');
    assert.equal(tvOverride.isTv, true);
    assert.equal(tvOverride.label, 'TV 10ft');
  });
});

describe('findSpatialNextElementIndex (TV D-pad solver)', () => {
  const grid: SpatialRect[] = [
    { index: 0, left: 40, top: 40, width: 200, height: 60 },
    { index: 1, left: 280, top: 40, width: 200, height: 60 },
    { index: 2, left: 520, top: 40, width: 200, height: 60, disabled: true },
    { index: 3, left: 40, top: 140, width: 200, height: 80 },
    { index: 4, left: 280, top: 140, width: 200, height: 80 },
  ];

  it('navigates right, down, left, and up while skipping disabled controls', () => {
    assert.equal(findSpatialNextElementIndex(grid, 0, 'right'), 1);
    // Index 2 is disabled so right from 1 returns null instead of focusing disabled control
    assert.equal(findSpatialNextElementIndex(grid, 1, 'right'), null);
    assert.equal(findSpatialNextElementIndex(grid, 0, 'down'), 3);
    assert.equal(findSpatialNextElementIndex(grid, 4, 'left'), 3);
    assert.equal(findSpatialNextElementIndex(grid, 4, 'up'), 1);
  });
});
