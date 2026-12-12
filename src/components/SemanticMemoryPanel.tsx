import { FormEvent, useCallback, useEffect, useState } from 'react';
import { Database, Search } from 'lucide-react';
import type { SemanticSearchHitView } from './types';

type CorpusOption = 'ALL' | 'MEMORY' | 'TRADE' | 'DOSSIER' | 'RE_LEDGER';

interface SemanticApiResponse {
  ok: boolean;
  query: string;
  mode: 'HYBRID_BM25_GEMINI_EMBEDDINGS' | 'BM25_LEXICAL';
  corpusCounts: {
    MEMORY: number;
    TRADE: number;
    DOSSIER: number;
    RE_LEDGER: number;
  };
  hits: SemanticSearchHitView[];
}

const CORPUS_OPTIONS: CorpusOption[] = ['ALL', 'MEMORY', 'TRADE', 'DOSSIER', 'RE_LEDGER'];

export function SemanticMemoryPanel() {
  const [query, setQuery] = useState('');
  const [corpus, setCorpus] = useState<CorpusOption>('ALL');
  const [loading, setLoading] = useState(false);
  const [data, setData] = useState<SemanticApiResponse | null>(null);
  const [error, setError] = useState<string | null>(null);

  const runSearch = useCallback(async (q: string, filter: CorpusOption) => {
    setLoading(true);
    setError(null);
    try {
      const qs = new URLSearchParams({
        q,
        corpus: filter,
        limit: '12',
      });
      const resp = await fetch(`/api/memory/semantic?${qs.toString()}`);
      const json = (await resp.json()) as SemanticApiResponse & { error?: string };
      if (resp.ok && json.ok) {
        setData(json);
      } else {
        setError(json.error ?? 'Semantic memory retrieval failed.');
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Semantic memory search failed.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void runSearch('', 'ALL');
  }, [runSearch]);

  function handleSubmit(e: FormEvent) {
    e.preventDefault();
    void runSearch(query.trim(), corpus);
  }

  function handleCorpusSwitch(next: CorpusOption) {
    setCorpus(next);
    void runSearch(query.trim(), next);
  }

  return (
    <section
      data-testid="semantic-memory-panel"
      className="ac-surface rounded-2xl p-5 space-y-4"
    >
      <div className="flex flex-wrap items-start justify-between gap-3 pb-3 border-b border-black/[0.08] dark:border-white/[0.08]">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <Database className="w-4 h-4 text-[#2A8556] dark:text-[#5DBE8A]" aria-hidden="true" />
            <h3 className="text-sm font-semibold text-[#161B18] dark:text-[#E8ECE9]">
              Cross-Corpus Semantic &amp; BM25 Memory Retrieval
            </h3>
          </div>
          <p className="text-xs text-[#646D67] dark:text-[#8E9892] mt-0.5">
            Searches Long-Term Memory, Trade Attribution Notes, IPDA Asset Dossiers, and RE-Lab Evidence Ledgers in one ranked stream.
          </p>
        </div>

        {data && (
          <div className="text-[11px] font-mono text-[#646D67] dark:text-[#8E9892] tabular-nums">
            <span className="text-[#2A8556] dark:text-[#5DBE8A] font-semibold">
              {data.mode === 'HYBRID_BM25_GEMINI_EMBEDDINGS' ? 'HYBRID BM25 + EMBEDDINGS' : 'BM25 LEXICAL'}
            </span>
            {' · '}
            MEM {data.corpusCounts.MEMORY} · TRADES {data.corpusCounts.TRADE} · DOSSIERS {data.corpusCounts.DOSSIER} · RE {data.corpusCounts.RE_LEDGER}
          </div>
        )}
      </div>

      <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
        <form onSubmit={handleSubmit} className="flex-1 flex items-center gap-2">
          <div className="relative flex-1">
            <Search
              className="w-3.5 h-3.5 text-[#646D67] absolute left-3 top-1/2 -translate-y-1/2"
              aria-hidden="true"
            />
            <label htmlFor="semantic-memory-input" className="sr-only">
              Semantic query across memory, trades, dossiers, and RE ledgers
            </label>
            <input
              id="semantic-memory-input"
              data-testid="semantic-search-input"
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Query V75 sweep, reentrancy, NY AM, -2.0 SD, packer..."
              className="w-full ac-surface-muted rounded-lg pl-8 pr-3 py-2 text-xs font-mono text-[#161B18] dark:text-[#E8ECE9]"
            />
          </div>
          <button
            type="submit"
            disabled={loading}
            data-testid="semantic-search-btn"
            className="ac-primary-btn px-3.5 py-2 rounded-lg text-xs font-medium cursor-pointer disabled:opacity-45 whitespace-nowrap"
          >
            {loading ? 'Searching...' : 'Search All'}
          </button>
        </form>

        <div className="ac-segmented flex flex-wrap items-center gap-0.5">
          {CORPUS_OPTIONS.map((opt) => (
            <button
              key={opt}
              type="button"
              onClick={() => handleCorpusSwitch(opt)}
              className={`ac-segmented-item px-2.5 py-1 text-[11px] font-mono cursor-pointer ${
                corpus === opt
                  ? 'ac-segmented-item-active font-semibold'
                  : 'text-[#646D67] dark:text-[#8E9892]'
              }`}
            >
              {opt}
            </button>
          ))}
        </div>
      </div>

      {error && (
        <div role="alert" className="text-xs font-mono text-rose-500">
          {error}
        </div>
      )}

      <div className="space-y-2">
        {!data || data.hits.length === 0 ? (
          <div className="ac-surface-muted rounded-xl p-3 text-xs font-mono text-[#646D67] dark:text-[#8E9892]">
            No matching semantic records found for this query/corpus filter.
          </div>
        ) : (
          data.hits.map((hit) => (
            <div
              key={hit.id}
              data-testid="semantic-hit-row"
              className="ac-surface-muted rounded-xl p-3 space-y-1 text-xs"
            >
              <div className="flex flex-wrap items-center justify-between gap-2 font-mono">
                <div className="font-semibold text-[#161B18] dark:text-[#E8ECE9]">
                  <span className="text-teal-700 dark:text-cyan-300">[{hit.corpus}]</span>{' '}
                  {hit.title}
                </div>
                <div className="text-[11px] tabular-nums text-[#2A8556] dark:text-[#5DBE8A]">
                  Score {hit.combinedScore.toFixed(3)} · BM25 {hit.bm25Score.toFixed(2)}
                  {hit.vectorScore > 0 ? ` · Vec ${hit.vectorScore.toFixed(2)}` : ''}
                </div>
              </div>
              <p className="text-[#353C38] dark:text-[#CBD3CE] font-mono text-[11px] leading-relaxed break-words">
                {hit.snippet}
              </p>
              {hit.matchedTerms.length > 0 && (
                <div className="text-[10px] font-mono text-[#646D67] dark:text-[#8E9892]">
                  Matched: {hit.matchedTerms.join(' · ')}
                </div>
              )}
            </div>
          ))
        )}
      </div>
    </section>
  );
}
