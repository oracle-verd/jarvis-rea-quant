import assert from 'node:assert/strict';
import test from 'node:test';
import { computeRmsLevel, shouldSuppressEcho } from './audioPcm.ts';

test('shouldSuppressEcho blocks low-amplitude speaker bleed during or right after TTS', () => {
  assert.equal(
    shouldSuppressEcho({
      echoGuardEnabled: true,
      micLevel: 0.12,
      speakerLevel: 0.6,
      msSinceSpeakerOutput: 100,
    }),
    true,
  );
  // Strong direct voice barge-in overcomes calibrated threshold (0.6 * 0.45 = 0.27)
  assert.equal(
    shouldSuppressEcho({
      echoGuardEnabled: true,
      micLevel: 0.48,
      speakerLevel: 0.6,
      msSinceSpeakerOutput: 100,
    }),
    false,
  );
  // Outside tail window and speaker silent -> pass through
  assert.equal(
    shouldSuppressEcho({
      echoGuardEnabled: true,
      micLevel: 0.08,
      speakerLevel: 0,
      msSinceSpeakerOutput: 1500,
    }),
    false,
  );
  // Guard disabled -> pass through
  assert.equal(
    shouldSuppressEcho({
      echoGuardEnabled: false,
      micLevel: 0.05,
      speakerLevel: 0.9,
      msSinceSpeakerOutput: 10,
    }),
    false,
  );
});

test('computeRmsLevel bounds normalized RMS between 0 and 1', () => {
  assert.equal(computeRmsLevel(new Float32Array([0, 0, 0])), 0);
  assert.equal(computeRmsLevel(new Float32Array([0.9, -0.9])), 1);
});
