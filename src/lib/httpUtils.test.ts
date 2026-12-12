import test from 'node:test';
import assert from 'node:assert/strict';
import { compactFramesPayload, parseJsonResponseSafe } from './httpUtils.ts';

test('parseJsonResponseSafe throws readable error instead of SyntaxError on <!doctype html> response', async () => {
  await assert.rejects(
    () =>
      parseJsonResponseSafe(
        {
          ok: false,
          status: 504,
          statusText: 'Gateway Timeout',
          headers: { get: () => 'text/html; charset=utf-8' },
          text: async () => '<!doctype html><html><body>504 Gateway Timeout</body></html>',
        },
        '10-Section Report',
      ),
    (err: Error) => {
      assert.match(err.message, /HTML \(504 Gateway Timeout\).*10-Section Report/);
      assert.doesNotMatch(err.message, /Unexpected token/);
      return true;
    },
  );
});

test('parseJsonResponseSafe parses valid JSON cleanly', async () => {
  const result = await parseJsonResponseSafe<{ ok: boolean; count: number }>(
    {
      ok: true,
      status: 200,
      headers: { get: () => 'application/json' },
      text: async () => '{"ok":true,"count":10}',
    },
    'test',
  );
  assert.equal(result.ok, true);
  assert.equal(result.count, 10);
});

test('compactFramesPayload deduplicates timeframes and respects byte ceiling', () => {
  const frames = [
    { timeframe: 'Monthly', dataBase64: 'A'.repeat(2_000_000) },
    { timeframe: 'Weekly', dataBase64: 'B'.repeat(2_000_000) },
    { timeframe: '5M', dataBase64: 'C'.repeat(1_500_000) },
    { timeframe: '5M', dataBase64: 'D'.repeat(1_200_000) },
    { timeframe: '1M', dataBase64: 'E'.repeat(1_200_000) },
  ];
  const compacted = compactFramesPayload(frames, 8, 2_500_000);
  const tfs = compacted.map((f) => f.timeframe);
  assert.ok(tfs.includes('5M'));
  assert.ok(tfs.includes('1M'));
  assert.equal(compacted.find((f) => f.timeframe === '5M')?.dataBase64[0], 'D');
  const totalBytes = compacted.reduce((s, f) => s + f.dataBase64.length, 0);
  assert.ok(totalBytes <= 2_500_000);
});
