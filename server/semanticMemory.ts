import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { GoogleGenAI } from '@google/genai';
import { type EvidenceLedgerReport } from '../src/lib/reaProtocol.ts';
import { exportAssetDossiersMap } from './assetLedger.ts';
import { readWorkspacesRoot } from './autonomousWorkspaceStore.ts';
import { MEMORY_CATEGORIES, readLongTermMemory } from './mark57Memory.ts';
import { getDataRoot } from './store.ts';

export type SemanticCorpusKind = 'MEMORY' | 'TRADE' | 'DOSSIER' | 'RE_LEDGER';

export interface SemanticCorpusDocument {
  id: string;
  corpus: SemanticCorpusKind;
  title: string;
  text: string;
  timestampUtc: string;
  metadata?: Record<string, string | number | boolean>;
  embedding?: number[];
}

export interface SemanticSearchHit {
  id: string;
  corpus: SemanticCorpusKind;
  title: string;
  snippet: string;
  timestampUtc: string;
  bm25Score: number;
  vectorScore: number;
  combinedScore: number;
  matchedTerms: string[];
  metadata?: Record<string, string | number | boolean>;
}

const STOPWORDS = new Set([
  'the',
  'and',
  'for',
  'with',
  'from',
  'that',
  'this',
  'into',
  'over',
  'then',
  'when',
  'what',
  'your',
  'have',
  'been',
  'were',
  'they',
  'them',
  'are',
  'was',
  'not',
]);

export function tokenizeSemanticText(text: string): string[] {
  if (!text) return [];
  return text
    .toLowerCase()
    .replace(/[^a-z0-9._:-]+/g, ' ')
    .split(/\s+/)
    .map((t) => t.replace(/^[._:-]+|[._:-]+$/g, ''))
    .filter((t) => t.length >= 2 && !STOPWORDS.has(t));
}

export function cosineSimilarity(a: number[] | undefined, b: number[] | undefined): number {
  if (!a || !b || a.length === 0 || b.length === 0 || a.length !== b.length) return 0;
  let dot = 0;
  let magA = 0;
  let magB = 0;
  for (let i = 0; i < a.length; i++) {
    dot += a[i] * b[i];
    magA += a[i] * a[i];
    magB += b[i] * b[i];
  }
  if (magA <= 0 || magB <= 0) return 0;
  return dot / (Math.sqrt(magA) * Math.sqrt(magB));
}

export function rankDocumentsHybrid(params: {
  query: string;
  documents: SemanticCorpusDocument[];
  queryEmbedding?: number[];
  limit?: number;
  corpusFilter?: SemanticCorpusKind | 'ALL';
}): SemanticSearchHit[] {
  const { query, documents, queryEmbedding, limit = 12, corpusFilter = 'ALL' } = params;
  const filtered =
    corpusFilter === 'ALL'
      ? documents
      : documents.filter((d) => d.corpus === corpusFilter);

  if (filtered.length === 0) return [];

  const qTokens = Array.from(new Set(tokenizeSemanticText(query)));
  if (qTokens.length === 0) {
    return [...filtered]
      .sort((a, b) => b.timestampUtc.localeCompare(a.timestampUtc))
      .slice(0, limit)
      .map((d) => ({
        id: d.id,
        corpus: d.corpus,
        title: d.title,
        snippet: d.text.slice(0, 260),
        timestampUtc: d.timestampUtc,
        bm25Score: 0,
        vectorScore: 0,
        combinedScore: 0.1,
        matchedTerms: [],
        metadata: d.metadata,
      }));
  }

  const docTokenSets = filtered.map((doc) => {
    const tokens = tokenizeSemanticText(`${doc.title} ${doc.text}`);
    const freq = new Map<string, number>();
    for (const tok of tokens) {
      freq.set(tok, (freq.get(tok) ?? 0) + 1);
    }
    return { doc, tokens, freq, len: Math.max(1, tokens.length) };
  });

  const N = docTokenSets.length;
  const avgDl = docTokenSets.reduce((s, d) => s + d.len, 0) / Math.max(1, N);
  const k1 = 1.5;
  const b = 0.75;

  // Document frequency across exact or prefix/substring token matches
  const df = new Map<string, number>();
  for (const qt of qTokens) {
    let count = 0;
    for (const item of docTokenSets) {
      let matched = item.freq.has(qt);
      if (!matched) {
        for (const k of item.freq.keys()) {
          if (k.includes(qt) || (k.length >= 4 && qt.includes(k))) {
            matched = true;
            break;
          }
        }
      }
      if (matched) count++;
    }
    df.set(qt, count);
  }

  const nowMs = Date.now();
  const rawScored = docTokenSets.map((item) => {
    let bm25 = 0;
    const matchedTerms: string[] = [];

    for (const qt of qTokens) {
      const nDf = df.get(qt) ?? 0;
      const idf = Math.log(1 + (N - nDf + 0.5) / (nDf + 0.5));
      let tf = item.freq.get(qt) ?? 0;
      if (tf === 0) {
        for (const [k, cnt] of item.freq.entries()) {
          if (k.includes(qt) || (k.length >= 4 && qt.includes(k))) {
            tf += cnt * 0.65;
          }
        }
      }
      if (tf > 0) {
        matchedTerms.push(qt);
        const norm = tf * (k1 + 1) / (tf + k1 * (1 - b + b * (item.len / avgDl)));
        bm25 += idf * norm;
      }
    }

    const vectorScore = Math.max(0, cosineSimilarity(queryEmbedding, item.doc.embedding));
    const ageDays = Math.max(0, (nowMs - (Date.parse(item.doc.timestampUtc) || nowMs)) / 86_400_000);
    const recencyBoost = Math.max(0, 0.12 - Math.min(0.12, ageDays * 0.002));

    return {
      item,
      bm25,
      vectorScore,
      recencyBoost,
      matchedTerms,
    };
  });

  const maxBm25 = Math.max(1e-6, ...rawScored.map((s) => s.bm25));

  const results: SemanticSearchHit[] = [];
  for (const row of rawScored) {
    if (row.bm25 <= 0 && row.vectorScore <= 0.28) continue;
    const bm25Norm = row.bm25 / maxBm25;
    const hasVector = Boolean(queryEmbedding && row.item.doc.embedding);
    const combinedScore = hasVector
      ? bm25Norm * 0.62 + row.vectorScore * 0.38 + row.recencyBoost
      : bm25Norm * 0.92 + row.recencyBoost;

    results.push({
      id: row.item.doc.id,
      corpus: row.item.doc.corpus,
      title: row.item.doc.title,
      snippet: row.item.doc.text.slice(0, 280),
      timestampUtc: row.item.doc.timestampUtc,
      bm25Score: Math.round(row.bm25 * 1000) / 1000,
      vectorScore: Math.round(row.vectorScore * 1000) / 1000,
      combinedScore: Math.round(combinedScore * 1000) / 1000,
      matchedTerms: row.matchedTerms,
      metadata: row.item.doc.metadata,
    });
  }

  return results
    .sort((a, b) => b.combinedScore - a.combinedScore || b.timestampUtc.localeCompare(a.timestampUtc))
    .slice(0, limit);
}

function getEmbeddingCachePath(): string {
  return path.resolve(getDataRoot(), 'memory-embeddings.json');
}

function readEmbeddingCache(): Record<string, number[]> {
  try {
    const file = getEmbeddingCachePath();
    if (!fs.existsSync(file)) return {};
    const parsed = JSON.parse(fs.readFileSync(file, 'utf8')) as Record<string, number[]>;
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
}

function writeEmbeddingCache(cache: Record<string, number[]>): void {
  try {
    const entries = Object.entries(cache).slice(-400);
    fs.writeFileSync(getEmbeddingCachePath(), JSON.stringify(Object.fromEntries(entries)), 'utf8');
  } catch {
    // Non-fatal cache write failure
  }
}

function hashText(text: string): string {
  return crypto.createHash('sha256').update(text).digest('hex').slice(0, 24);
}

export function buildUnifiedSemanticCorpus(): SemanticCorpusDocument[] {
  const docs: SemanticCorpusDocument[] = [];

  // 1. Long-term memory store
  const mem = readLongTermMemory();
  for (const cat of MEMORY_CATEGORIES) {
    for (const [key, entry] of Object.entries(mem[cat])) {
      docs.push({
        id: `mem:${cat}:${key}`,
        corpus: 'MEMORY',
        title: `Memory [${cat}/${key}]`,
        text: `${cat} ${key} ${entry.value} ${entry.source ?? ''}`,
        timestampUtc: entry.updatedUtc,
        metadata: { category: cat, key },
      });
    }
  }

  // 2. Workspace trades & post-mortem attribution notes
  const wsRoot = readWorkspacesRoot();
  for (const ws of wsRoot.workspaces) {
    for (const tr of ws.trades) {
      docs.push({
        id: `trade:${ws.id}:${tr.id}`,
        corpus: 'TRADE',
        title: `${tr.symbol} ${tr.htfBias} (${tr.rMultiple >= 0 ? '+' : ''}${tr.rMultiple}R · ${tr.quadrant})`,
        text: `${tr.symbol} ${tr.sessionKillzone} ${tr.sdTargetLevel} ${tr.quadrant} ${tr.failureTags.join(' ')} ${tr.notes}`,
        timestampUtc: tr.createdAtUtc,
        metadata: {
          workspace: ws.name,
          symbol: tr.symbol,
          rMultiple: tr.rMultiple,
          quadrant: tr.quadrant,
        },
      });
    }
  }

  // 3. IPDA Asset Dossiers & learned lessons
  const dossiers = exportAssetDossiersMap();
  for (const [sym, dossier] of Object.entries(dossiers)) {
    const lessons = dossier.lessonsLearned.join(' | ');
    const latestAnalysis = dossier.analyses[0];
    const latestThesis = latestAnalysis
      ? `${latestAnalysis.scenario} (${latestAnalysis.bias}) @ ${latestAnalysis.poiZone}`
      : '';
    docs.push({
      id: `dossier:${sym}`,
      corpus: 'DOSSIER',
      title: `IPDA Dossier: ${sym} (${dossier.currentIpdaAlignment})`,
      text: `${sym} ${dossier.dominantSmartMoneyThesis} ${lessons} ${latestThesis}`,
      timestampUtc: dossier.updatedAtUtc,
      metadata: {
        symbol: sym,
        alignment: dossier.currentIpdaAlignment,
        analysesCount: dossier.analyses.length,
      },
    });
  }

  // 4. REA Evidence Ledgers
  const logsDir = path.resolve(getDataRoot(), 'logs');
  if (fs.existsSync(logsDir)) {
    const files = fs
      .readdirSync(logsDir)
      .filter((f) => f.startsWith('rea_') && f.endsWith('.json'))
      .slice(-40);
    for (const file of files) {
      try {
        const rep = JSON.parse(
          fs.readFileSync(path.join(logsDir, file), 'utf8'),
        ) as EvidenceLedgerReport;
        if (!rep || !rep.reportId) continue;
        docs.push({
          id: `rea:${rep.reportId}`,
          corpus: 'RE_LEDGER',
          title: `RE Ledger: ${rep.targetMetadata.artifactName} (${rep.analysisMode})`,
          text: `${rep.targetMetadata.artifactName} ${rep.targetMetadata.magicFormat} ${rep.staticFindings.suspiciousIndicators.join(' ')} ${rep.reconstructedLogic} ${rep.confidenceAndNextStep}`,
          timestampUtc: rep.timestampUtc,
          metadata: {
            artifact: rep.targetMetadata.artifactName,
            mode: rep.analysisMode,
            entropy: rep.targetMetadata.shannonEntropy,
          },
        });
      } catch {
        // Ignore malformed log file
      }
    }
  }

  return docs;
}

async function maybeEmbedWithGemini(
  texts: string[],
): Promise<number[][] | null> {
  const apiKey = process.env.GEMINI_API_KEY?.trim();
  if (!apiKey || texts.length === 0) return null;
  try {
    const ai = new GoogleGenAI({
      apiKey,
      apiVersion: 'v1beta',
      httpOptions: {
        headers: { 'User-Agent': 'aistudio-build' },
      },
    });
    const result = await ai.models.embedContent({
      model: 'gemini-embedding-2',
      contents: texts,
    });
    const embeddings = result.embeddings?.map((e) => e.values ?? []) ?? [];
    return embeddings.length === texts.length ? embeddings : null;
  } catch {
    return null;
  }
}

export async function searchSemanticMemory(params: {
  query: string;
  limit?: number;
  corpusFilter?: SemanticCorpusKind | 'ALL';
  useGeminiEmbeddings?: boolean;
}): Promise<{
  ok: boolean;
  query: string;
  mode: 'HYBRID_BM25_GEMINI_EMBEDDINGS' | 'BM25_LEXICAL';
  corpusCounts: Record<SemanticCorpusKind, number>;
  hits: SemanticSearchHit[];
}> {
  const docs = buildUnifiedSemanticCorpus();
  const corpusCounts: Record<SemanticCorpusKind, number> = {
    MEMORY: 0,
    TRADE: 0,
    DOSSIER: 0,
    RE_LEDGER: 0,
  };
  for (const d of docs) {
    corpusCounts[d.corpus]++;
  }

  let queryEmbedding: number[] | undefined;
  let usedEmbeddings = false;

  if (params.useGeminiEmbeddings !== false && process.env.GEMINI_API_KEY?.trim() && params.query.trim()) {
    const cache = readEmbeddingCache();
    let cacheDirty = false;
    const missingTexts: string[] = [];
    const missingHashes: string[] = [];

    const topDocs = docs.slice(0, 60);
    for (const d of topDocs) {
      const h = hashText(`${d.title} ${d.text.slice(0, 500)}`);
      if (cache[h]) {
        d.embedding = cache[h];
      } else if (missingTexts.length < 18) {
        missingTexts.push(`${d.title}\n${d.text.slice(0, 500)}`);
        missingHashes.push(h);
      }
    }

    const qHash = hashText(`QUERY:${params.query.trim()}`);
    if (cache[qHash]) {
      queryEmbedding = cache[qHash];
      usedEmbeddings = true;
    } else {
      missingTexts.push(params.query.trim());
      missingHashes.push(qHash);
    }

    if (missingTexts.length > 0) {
      const vecs = await maybeEmbedWithGemini(missingTexts);
      if (vecs) {
        for (let i = 0; i < vecs.length; i++) {
          if (vecs[i].length > 0) {
            cache[missingHashes[i]] = vecs[i];
            cacheDirty = true;
          }
        }
        if (cache[qHash]) {
          queryEmbedding = cache[qHash];
          usedEmbeddings = true;
        }
        for (const d of topDocs) {
          const h = hashText(`${d.title} ${d.text.slice(0, 500)}`);
          if (cache[h]) d.embedding = cache[h];
        }
      }
    }

    if (cacheDirty) {
      writeEmbeddingCache(cache);
    }
  }

  const hits = rankDocumentsHybrid({
    query: params.query,
    documents: docs,
    queryEmbedding,
    limit: params.limit ?? 12,
    corpusFilter: params.corpusFilter ?? 'ALL',
  });

  return {
    ok: true,
    query: params.query,
    mode: usedEmbeddings ? 'HYBRID_BM25_GEMINI_EMBEDDINGS' : 'BM25_LEXICAL',
    corpusCounts,
    hits,
  };
}

export function retrieveRelevantContextSync(query: string, charBudget = 1600): string {
  const docs = buildUnifiedSemanticCorpus();
  const hits = rankDocumentsHybrid({
    query,
    documents: docs,
    limit: 10,
    corpusFilter: 'ALL',
  });
  if (hits.length === 0) return 'No matching cross-corpus memory hits.';
  const lines: string[] = [];
  let remaining = charBudget;
  for (const hit of hits) {
    const line = `- [${hit.corpus}] ${hit.title}: ${hit.snippet}`;
    if (remaining - line.length < 0 && lines.length > 0) break;
    lines.push(line.slice(0, Math.max(120, remaining)));
    remaining -= line.length + 1;
  }
  return lines.join('\n');
}
