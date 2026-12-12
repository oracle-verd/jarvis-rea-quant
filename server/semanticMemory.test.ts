import test from 'node:test';
import assert from 'node:assert/strict';
import {
  cosineSimilarity,
  rankDocumentsHybrid,
  type SemanticCorpusDocument,
  tokenizeSemanticText,
} from './semanticMemory.ts';

test('rankDocumentsHybrid surfaces relevant cross-corpus matches via BM25', () => {
  const docs: SemanticCorpusDocument[] = [
    {
      id: 'trade:1',
      corpus: 'TRADE',
      title: 'US100 NY AM BULLISH (+3.2R)',
      text: 'NASDAQ US100 swept SSL during NY AM killzone and expanded to -2.0 SD.',
      timestampUtc: '2026-12-08T14:30:00.000Z',
    },
    {
      id: 'rea:1',
      corpus: 'RE_LEDGER',
      title: 'RE Ledger: Vault.sol (evm_audit)',
      text: 'Solidity smart contract external call before state update indicates reentrancy vulnerability.',
      timestampUtc: '2026-12-09T10:00:00.000Z',
    },
    {
      id: 'dossier:v75',
      corpus: 'DOSSIER',
      title: 'IPDA Dossier: DERIV:VOLATILITY_75_INDEX',
      text: 'V75 synthetic micro-accumulation lesson: avoid chasing outside OTE 0.705.',
      timestampUtc: '2026-12-09T12:00:00.000Z',
    },
  ];

  const reHits = rankDocumentsHybrid({
    query: 'Vault.sol reentrancy external call',
    documents: docs,
  });
  assert.equal(reHits[0]?.id, 'rea:1');
  assert.ok(reHits[0].bm25Score > 0);
  assert.ok(reHits[0].matchedTerms.includes('reentrancy'));

  const tradeHits = rankDocumentsHybrid({
    query: 'US100 NY AM killzone',
    documents: docs,
  });
  assert.equal(tradeHits[0]?.id, 'trade:1');
});

test('rankDocumentsHybrid incorporates vector cosine similarity when embeddings match', () => {
  const docs: SemanticCorpusDocument[] = [
    {
      id: 'd1',
      corpus: 'MEMORY',
      title: 'Execution discipline',
      text: 'Strictly follow risk parameters.',
      timestampUtc: '2026-12-09T00:00:00.000Z',
      embedding: [0.98, 0.1, 0.0],
    },
    {
      id: 'd2',
      corpus: 'MEMORY',
      title: 'Unrelated note',
      text: 'Coffee machine maintenance schedule.',
      timestampUtc: '2026-12-09T00:00:00.000Z',
      embedding: [0.0, 0.1, 0.99],
    },
  ];

  assert.ok(cosineSimilarity([1, 0, 0], [0.98, 0.1, 0.0]) > 0.95);

  const hits = rankDocumentsHybrid({
    query: 'capital protection protocol',
    documents: docs,
    queryEmbedding: [1, 0, 0],
  });
  assert.equal(hits[0]?.id, 'd1');
  assert.ok(hits[0].vectorScore > 0.9);
});

test('tokenizeSemanticText strips stopwords and punctuation cleanly', () => {
  const tokens = tokenizeSemanticText('Inspect Vault.sol for REENTRANCY and the delegatecall opcode!');
  assert.ok(tokens.includes('vault.sol'));
  assert.ok(tokens.includes('reentrancy'));
  assert.ok(tokens.includes('delegatecall'));
  assert.equal(tokens.includes('the'), false);
});
