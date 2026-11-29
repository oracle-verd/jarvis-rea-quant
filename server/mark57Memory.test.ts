import test from 'node:test';
import assert from 'node:assert/strict';
import {
  forgetMemoryFact,
  formatMemoryForPrompt,
  rememberMemoryFact,
  searchLongTermMemory,
} from './mark57Memory.ts';

test('Mark-LVII memory stores, searches, formats within budget, and forgets cleanly', () => {
  const saved = rememberMemoryFact({
    category: 'projects',
    key: 'mark57_unit_test_item',
    value: 'Testing persistent Mark-LVII 6-category memory architecture',
    source: 'unit_test',
  });
  assert.equal(saved.key, 'mark57_unit_test_item');

  const hits = searchLongTermMemory('6-category memory');
  assert.ok(hits.some((h) => h.key === 'mark57_unit_test_item'));

  const corePrompt = formatMemoryForPrompt();
  assert.ok(corePrompt.length <= 920);

  const removed = forgetMemoryFact('projects', 'mark57_unit_test_item');
  assert.equal(removed.removed, true);
});
