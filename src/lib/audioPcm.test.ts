import test from 'node:test';
import assert from 'node:assert/strict';
import { computeRmsLevel, float32ToPcm16Base64, pcm16Base64ToFloat32 } from './audioPcm';

test('float32ToPcm16Base64 and pcm16Base64ToFloat32 round-trip accurately', () => {
  const input = new Float32Array([0, 0.5, -0.5, 1.0, -1.0, 0.25]);
  const b64 = float32ToPcm16Base64(input);
  const decoded = pcm16Base64ToFloat32(b64);

  assert.equal(decoded.length, input.length);
  for (let i = 0; i < input.length; i++) {
    assert.ok(Math.abs(decoded[i] - input[i]) < 0.001, `Sample ${i} mismatch: ${decoded[i]} vs ${input[i]}`);
  }
});

test('pcm16Base64ToFloat32 handles empty input safely', () => {
  const decoded = pcm16Base64ToFloat32('');
  assert.equal(decoded.length, 0);
});

test('computeRmsLevel returns bounded normalized amplitude', () => {
  assert.equal(computeRmsLevel(new Float32Array(0)), 0);
  assert.equal(computeRmsLevel(new Float32Array([0, 0, 0, 0])), 0);
  const loud = computeRmsLevel(new Float32Array([0.8, -0.8, 0.8, -0.8]));
  assert.equal(loud, 1);
});
