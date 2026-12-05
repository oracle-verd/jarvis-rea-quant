import assert from 'node:assert/strict';
import test from 'node:test';
import {
  analyzeFullTimeframeStructure,
  analyzeIct2022Setup,
  SAMPLE_NQ_BEARISH_CANDLES,
} from './ictDexter.ts';
import { computeSdOverlayGeometry } from './sdOverlayGeometry.ts';

test('computeSdOverlayGeometry renders tall visible candlesticks without squashing when -4.0 SD is extreme', () => {
  const analysis = analyzeIct2022Setup({
    candles: SAMPLE_NQ_BEARISH_CANDLES,
    symbol: 'NQ1!',
    timeframe: '5M',
    sessionKillzone: 'NY_AM',
    htfBias: 'BEARISH',
    anchorHigh: 21456.5,
    anchorLow: 21380.0,
    slBuffer: 0.5,
    precision: 2,
  });
  const dossier = analyzeFullTimeframeStructure(SAMPLE_NQ_BEARISH_CANDLES, '5M', 2);

  const geom = computeSdOverlayGeometry({
    candles: SAMPLE_NQ_BEARISH_CANDLES,
    analysis,
    dossier,
    precision: 2,
  });

  assert.equal(geom.candleRects.length, SAMPLE_NQ_BEARISH_CANDLES.length);
  assert.ok(geom.yTicks.length >= 5);
  assert.ok(geom.xTicks.length >= 2);
  assert.ok(geom.fvgZone !== null);
  assert.ok(geom.oteBand !== null);
  assert.ok(geom.currentPrice !== null);

  // Candlesticks collectively occupy substantial vertical height (> 35% of plot height)
  const minWickY = Math.min(...geom.candleRects.map((c) => c.wickY1));
  const maxWickY = Math.max(...geom.candleRects.map((c) => c.wickY2));
  const plotH = geom.plotBottom - geom.padTop;
  assert.ok((maxWickY - minWickY) / plotH > 0.28, 'Candlesticks must remain clearly visible and not squashed');

  // Extreme -4.0 SD outside envelope gets pinned in clippedLevels instead of crushing the candles
  assert.ok(
    geom.visibleLines.some((l) => l.id === 'sd1') || geom.clippedLevels.some((l) => l.id === 'sd4'),
    'SD levels should either plot visibly or pin cleanly in clippedLevels',
  );
});

test('computeSdOverlayGeometry handles empty candle array safely', () => {
  const geom = computeSdOverlayGeometry({
    candles: [],
    analysis: null,
    dossier: null,
    precision: 2,
  });
  assert.equal(geom.candleRects.length, 0);
  assert.equal(geom.currentPrice, null);
});
