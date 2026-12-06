import test from 'node:test';
import assert from 'node:assert/strict';
import { denormalize1000Point, normalizeBboxTo1000 } from './uiTarsExecutor';

test('normalizeBboxTo1000 maps viewport pixel bounds cleanly onto 0..1000 UI-TARS grid', () => {
  const bbox = normalizeBboxTo1000(
    { left: 720, top: 450, right: 1440, bottom: 900 },
    1440,
    900,
  );
  assert.deepEqual(bbox, [500, 500, 1000, 1000]);

  const clamped = normalizeBboxTo1000(
    { left: -50, top: -10, right: 2000, bottom: 1200 },
    1440,
    900,
  );
  assert.deepEqual(clamped, [0, 0, 1000, 1000]);
});

test('denormalize1000Point converts 0..1000 point to viewport pixel coordinates', () => {
  assert.deepEqual(denormalize1000Point([250, 500], 1280, 720), { x: 320, y: 360 });
  assert.deepEqual(denormalize1000Point([1200, -50], 1000, 800), { x: 1000, y: 0 });
});
