import { Fragment, useMemo, useState } from 'react';
import {
  Check,
  ChevronDown,
  ChevronUp,
  Copy,
  Download,
  FileCode2,
  LayoutTemplate,
} from 'lucide-react';
import { type TimeframeIctDossier, type IctSetupAnalysis } from '../lib/ictDexter';
import {
  type AssetDossier,
  type IpdaLookbackMatrix,
  type IpdaTimeEngineState,
  parseMasterAnalysisLevels,
} from '../lib/ipdaEngine';
import { type MacroBlackoutAssessment } from '../lib/macroCalendar';
import {
  type ParsedReportSection,
  type ReportBlock,
  parseMasterStandardReport,
} from '../lib/masterReportParser';
import { reconcileSection10AndDexterLab } from '../lib/modelReconciler';
import {
  buildUnifiedIctSynthesis,
  type FinalUnifiedTradeReport,
  type UnifiedDayTraderSuiteInput,
} from '../lib/unifiedIctSynthesis';
import { FinalUnifiedReportCard } from './FinalUnifiedReportCard';
import { ReconciliationCard, type ReconciliationStagingGateProps } from './ReconciliationCard';
import { SectionGuidePanel } from './SectionGuidePanel';

interface MasterStandardReportProps {
  rawMarkdown: string;
  symbol: string;
  timeframesCaptured: string[];
  dexterAnalysis?: IctSetupAnalysis | null;
  stagingGate?: ReconciliationStagingGateProps | null;
  unifiedSynthesis?: FinalUnifiedTradeReport | null;
  dossiersByTf?: Partial<Record<string, TimeframeIctDossier>> | null;
  ipdaLookback?: IpdaLookbackMatrix | null;
  ipdaTime?: IpdaTimeEngineState | null;
  macroAssessment?: MacroBlackoutAssessment | null;
  dayTraderSuite?: UnifiedDayTraderSuiteInput | null;
  assetDossier?: AssetDossier | null;
  livePrice?: number | null;
  precision?: number;
  correlatedSymbol?: string | null;
  smtComparisonSummary?: string | null;
  stagingUnified?: boolean;
  stageUnifiedFeedback?: string | null;
  onStageUnifiedTrade?: (
    report: FinalUnifiedTradeReport,
    opts?: { overrideMacroBlackout?: boolean },
  ) => void;
}

type LineContextTone = 'neutral' | 'entry' | 'sl' | 'tp' | 'smt' | 'status';

function inferLineTone(label?: string): LineContextTone {
  if (!label) return 'neutral';
  const low = label.toLowerCase();
  if (low.includes('stop loss') || low.includes('(sl)') || low.includes('invalidation')) return 'sl';
  if (low.includes('tp1') || low.includes('tp2') || low.includes('tp3') || low.includes('target') || low.includes('take profit')) return 'tp';
  if (low.includes('entry') || low.includes('point of interest') || low.includes('poi') || low.includes('execution parameters')) return 'entry';
  if (low.includes('smt') || low.includes('manipulation') || low.includes('judas') || low.includes('micro-action') || low.includes('continuity')) return 'smt';
  if (low.includes('operational status') || low.includes('active scenario') || low.includes('final decision') || low.includes('classification')) return 'status';
  return 'neutral';
}

function getBoldSpanClass(inner: string, lineTone: LineContextTone): string {
  const upper = inner.toUpperCase();
  if (upper.includes('EXECUTE MARKET BUY') || upper.includes('BUY LIMIT')) {
    return 'text-[#2A8556] dark:text-emerald-300 font-semibold font-mono';
  }
  if (upper.includes('EXECUTE MARKET SELL') || upper.includes('SELL LIMIT')) {
    return 'text-rose-600 dark:text-rose-300 font-semibold font-mono';
  }
  if (
    upper.includes('LIMIT ORDER PENDING') ||
    upper.includes('NO_TRADE_WAIT') ||
    upper.includes('STANDBY') ||
    upper.includes('WAIT (REPRICING')
  ) {
    return 'text-amber-700 dark:text-amber-200 font-semibold font-mono';
  }
  const isPureNumericToken = /^[\d.,\s\-–—+/%:()$~]+(?:\s*(?:SD|STDV|R|R:R|pts|points|pips|TP1|TP2|TP3))?$/i.test(
    inner.trim(),
  );
  if (isPureNumericToken) {
    if (lineTone === 'sl') return 'text-rose-600 dark:text-rose-300 font-semibold font-mono tabular-nums';
    if (lineTone === 'tp') return 'text-[#2A8556] dark:text-emerald-300 font-semibold font-mono tabular-nums';
    if (lineTone === 'entry') return 'text-teal-700 dark:text-cyan-300 font-semibold font-mono tabular-nums';
    if (lineTone === 'smt') return 'text-amber-700 dark:text-amber-300 font-semibold font-mono tabular-nums';
    return 'text-teal-700 dark:text-cyan-200 font-semibold font-mono tabular-nums';
  }
  if (upper === 'YES' || upper.startsWith('YES ')) {
    return 'text-[#2A8556] dark:text-emerald-300 font-semibold';
  }
  if (upper === 'NO' || upper.startsWith('NO ')) {
    return 'text-amber-700 dark:text-amber-300 font-semibold';
  }
  return 'text-[#161B18] dark:text-[#E8ECE9] font-semibold';
}

function renderSemanticInlinePlain(text: string): Array<string | { key: string; cls: string; val: string }> {
  const regex = /\b(EXECUTE MARKET BUY|EXECUTE MARKET SELL|LIMIT ORDER PENDING|NO_TRADE_WAIT|Bullish|Bearish|BULLISH|BEARISH|Discount|Premium|DISCOUNT|PREMIUM|Class A|Class B|CISD|MSS|FVG|IFVG|BSL|SSL|IRL|ERL|OTE|C\.E\.|STDV|Judas Swing)\b|(\b\d{1,6}\.\d{2,5}(?:\s*[–-]\s*\d{1,6}\.\d{2,5})?\b)/g;
  const out: Array<string | { key: string; cls: string; val: string }> = [];
  let lastIdx = 0;
  let m: RegExpExecArray | null;
  let count = 0;

  while ((m = regex.exec(text)) !== null) {
    if (m.index > lastIdx) {
      out.push(text.slice(lastIdx, m.index));
    }
    const token = m[0];
    if (m[2]) {
      out.push({ key: `${m.index}-${count++}`, cls: 'font-mono tabular-nums text-teal-700 dark:text-cyan-200 font-medium', val: token });
      lastIdx = regex.lastIndex;
      continue;
    }
    const up = token.toUpperCase();
    let cls = 'text-sky-700 dark:text-sky-300 font-medium';
    if (up === 'BULLISH' || up === 'DISCOUNT' || up === 'EXECUTE MARKET BUY') {
      cls = 'text-[#2A8556] dark:text-emerald-300 font-medium';
    } else if (up === 'BEARISH' || up === 'PREMIUM' || up === 'EXECUTE MARKET SELL') {
      cls = 'text-rose-600 dark:text-rose-300 font-medium';
    } else if (up === 'CLASS A' || up === 'JUDAS SWING' || up === 'LIMIT ORDER PENDING') {
      cls = 'text-amber-700 dark:text-amber-300 font-medium';
    } else if (up === 'NO_TRADE_WAIT') {
      cls = 'text-amber-700 dark:text-amber-200 font-mono font-medium';
    } else if (['CISD', 'MSS', 'FVG', 'IFVG', 'BSL', 'SSL', 'IRL', 'ERL', 'OTE', 'C.E.', 'STDV'].includes(up)) {
      cls = 'text-teal-700 dark:text-cyan-300/95 font-medium';
    }
    out.push({ key: `${m.index}-${count++}`, cls, val: token });
    lastIdx = regex.lastIndex;
  }
  if (lastIdx < text.length) {
    out.push(text.slice(lastIdx));
  }
  return out;
}

function FormattedInlineText({
  text,
  lineTone = 'neutral',
}: {
  text: string;
  lineTone?: LineContextTone;
}) {
  const segments = text.split(/(\*\*[^*]+?\*\*|`[^`]+?`|\*[^*]+?\*)/g);

  return (
    <>
      {segments.map((seg, idx) => {
        if (!seg) return null;
        if (seg.startsWith('**') && seg.endsWith('**') && seg.length > 4) {
          const inner = seg.slice(2, -2);
          const boldCls = getBoldSpanClass(inner, lineTone);
          if (boldCls === 'text-[#161B18] dark:text-[#E8ECE9] font-semibold') {
            const innerTokens = renderSemanticInlinePlain(inner);
            return (
              <span key={idx} className={boldCls}>
                {innerTokens.map((tok, tIdx) =>
                  typeof tok === 'string' ? (
                    <Fragment key={tIdx}>{tok}</Fragment>
                  ) : (
                    <span key={`${idx}-${tok.key}`} className={tok.cls}>
                      {tok.val}
                    </span>
                  ),
                )}
              </span>
            );
          }
          return (
            <span key={idx} className={boldCls}>
              {inner}
            </span>
          );
        }
        if (seg.startsWith('`') && seg.endsWith('`') && seg.length > 2) {
          return (
            <code
              key={idx}
              className="px-1.5 py-0.5 rounded bg-black/[0.06] dark:bg-white/[0.08] text-teal-800 dark:text-cyan-200 font-mono text-[12px]"
            >
              {seg.slice(1, -1)}
            </code>
          );
        }
        if (seg.startsWith('*') && seg.endsWith('*') && seg.length > 2) {
          return (
            <em key={idx} className="italic text-[#646D67] dark:text-[#8E9892]">
              {seg.slice(1, -1)}
            </em>
          );
        }

        const tokens = renderSemanticInlinePlain(seg);
        return (
          <Fragment key={idx}>
            {tokens.map((tok, tIdx) =>
              typeof tok === 'string' ? (
                <Fragment key={tIdx}>{tok}</Fragment>
              ) : (
                <span key={`${idx}-${tok.key}`} className={tok.cls}>
                  {tok.val}
                </span>
              ),
            )}
          </Fragment>
        );
      })}
    </>
  );
}

const THEME_ACCENTS: Record<
  ParsedReportSection['accentTheme'],
  { numBg: string; titleText: string; labelText: string }
> = {
  cyan: {
    numBg: 'bg-teal-500/10 text-teal-700 dark:text-cyan-300 border-teal-500/30',
    titleText: 'text-[#161B18] dark:text-[#E8ECE9]',
    labelText: 'text-teal-700 dark:text-cyan-300',
  },
  amber: {
    numBg: 'bg-amber-500/12 text-amber-700 dark:text-amber-300 border-amber-500/30',
    titleText: 'text-[#161B18] dark:text-amber-100',
    labelText: 'text-amber-700 dark:text-amber-300',
  },
  sky: {
    numBg: 'bg-sky-500/12 text-sky-700 dark:text-sky-300 border-sky-500/30',
    titleText: 'text-[#161B18] dark:text-sky-100',
    labelText: 'text-sky-700 dark:text-sky-300',
  },
  emerald: {
    numBg: 'bg-emerald-500/12 text-[#2A8556] dark:text-[#5DBE8A] border-emerald-500/30',
    titleText: 'text-[#161B18] dark:text-emerald-100',
    labelText: 'text-[#2A8556] dark:text-[#5DBE8A]',
  },
  rose: {
    numBg: 'bg-rose-500/12 text-rose-700 dark:text-rose-300 border-rose-500/30',
    titleText: 'text-[#161B18] dark:text-rose-100',
    labelText: 'text-rose-700 dark:text-rose-300',
  },
};

function renderBlock(block: ReportBlock, idx: number, sectionTheme: ParsedReportSection['accentTheme']) {
  if (block.kind === 'paragraph') {
    return (
      <p
        key={idx}
        className={`text-[14px] leading-[1.65] tracking-[0.005em] ${
          block.italic ? 'italic text-[#646D67] dark:text-[#8E9892] text-[13px]' : 'text-[#161B18] dark:text-[#E8ECE9]'
        }`}
      >
        <FormattedInlineText text={block.text} />
      </p>
    );
  }

  if (block.kind === 'numbered') {
    const tone = inferLineTone(block.label);
    return (
      <div
        key={idx}
        className="flex items-start gap-3 py-1.5 text-[14px] leading-[1.6] text-[#161B18] dark:text-[#E8ECE9]"
      >
        <span className="font-mono tabular-nums text-xs text-amber-700 dark:text-amber-300 mt-1 shrink-0 w-5">
          {block.index}.
        </span>
        <div className="min-w-0 flex-1">
          {block.label && (
            <span className="font-semibold text-[#161B18] dark:text-[#E8ECE9] mr-1.5">{block.label}:</span>
          )}
          <FormattedInlineText text={block.text} lineTone={tone} />
        </div>
      </div>
    );
  }

  if (block.kind === 'table') {
    return (
      <div key={idx} className="my-2 overflow-x-auto rounded-xl border border-black/[0.08] dark:border-white/[0.08] bg-white dark:bg-[#0B100E]">
        <table className="w-full text-left border-collapse text-[13px]">
          <thead>
            <tr className="bg-[#F0F3F1] dark:bg-[#141917] border-b border-black/[0.08] dark:border-white/[0.08] text-[#161B18] dark:text-[#E8ECE9] font-display text-xs uppercase tracking-wider">
              {block.headers.map((h, hIdx) => (
                <th key={hIdx} className="px-3.5 py-2.5 font-semibold whitespace-nowrap">
                  {h}
                </th>
              ))}
            </tr>
          </thead>
          <tbody className="divide-y divide-black/[0.06] dark:divide-white/[0.06]">
            {block.rows.map((row, rIdx) => (
              <tr key={rIdx} className="hover:bg-black/[0.02] dark:hover:bg-white/[0.03] transition-colors">
                {row.map((cell, cIdx) => {
                  const isPriceCol = cIdx === 1 || /\d+\.\d+/.test(cell);
                  return (
                    <td
                      key={cIdx}
                      className={`px-3.5 py-2.5 align-top ${
                        isPriceCol
                          ? 'font-mono tabular-nums text-teal-700 dark:text-cyan-200 font-medium'
                          : cIdx === 0
                            ? 'text-[#161B18] dark:text-[#E8ECE9] font-medium'
                            : 'text-[#646D67] dark:text-[#8E9892]'
                      }`}
                    >
                      <FormattedInlineText text={cell} />
                    </td>
                  );
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    );
  }

  const tone = inferLineTone(block.label);
  const labelCls =
    tone === 'sl'
      ? 'text-rose-600 dark:text-rose-300'
      : tone === 'tp'
        ? 'text-[#2A8556] dark:text-emerald-300'
        : tone === 'entry'
          ? 'text-teal-700 dark:text-cyan-300'
          : tone === 'smt'
            ? 'text-amber-700 dark:text-amber-300'
            : block.depth === 0 && !block.text
              ? THEME_ACCENTS[sectionTheme].labelText
              : 'text-[#161B18] dark:text-[#E8ECE9]';

  const isSectionSubheader = block.depth === 0 && !block.text && Boolean(block.label);

  if (isSectionSubheader) {
    return (
      <div
        key={idx}
        className={`pt-2 first:pt-0 text-xs font-display font-semibold uppercase tracking-wider ${labelCls}`}
      >
        {block.label}
      </div>
    );
  }

  return (
    <div
      key={idx}
      className={`text-[14px] leading-[1.6] tracking-[0.005em] text-[#353C38] dark:text-[#CBD3CE] ${
        block.depth > 0 ? 'pl-4 border-l border-black/10 dark:border-white/10 ml-1' : ''
      }`}
    >
      {block.label && (
        <span className={`font-semibold mr-1.5 ${labelCls}`}>{block.label}:</span>
      )}
      <FormattedInlineText text={block.text} lineTone={tone} />
    </div>
  );
}

export function MasterStandardReport({
  rawMarkdown,
  symbol,
  timeframesCaptured,
  dexterAnalysis = null,
  stagingGate = null,
  unifiedSynthesis = null,
  dossiersByTf = null,
  ipdaLookback = null,
  ipdaTime = null,
  macroAssessment = null,
  dayTraderSuite = null,
  assetDossier = null,
  livePrice = null,
  precision = 2,
  correlatedSymbol = null,
  smtComparisonSummary = null,
  stagingUnified = false,
  stageUnifiedFeedback = null,
  onStageUnifiedTrade,
}: MasterStandardReportProps) {
  const [viewMode, setViewMode] = useState<'formatted' | 'raw'>('formatted');
  const [copied, setCopied] = useState(false);
  const [collapsedSections, setCollapsedSections] = useState<Record<number, boolean>>({});

  const parsed = useMemo(() => parseMasterStandardReport(rawMarkdown), [rawMarkdown]);
  const extractedLevels = useMemo(() => parseMasterAnalysisLevels(rawMarkdown), [rawMarkdown]);
  const reconciliation = useMemo(
    () =>
      reconcileSection10AndDexterLab({
        symbol,
        section10: {
          operationalStatus: parsed.operationalStatus,
          parsedLevels: extractedLevels,
        },
        dexterAnalysis,
      }),
    [dexterAnalysis, extractedLevels, parsed.operationalStatus, symbol],
  );

  const resolvedUnified = useMemo(
    () =>
      unifiedSynthesis ??
      buildUnifiedIctSynthesis({
        symbol,
        correlatedSymbol,
        livePrice,
        precision,
        dossiersByTf,
        dexterAnalysis,
        masterReportMarkdown: rawMarkdown,
        ipdaLookback,
        ipdaTime,
        macroAssessment,
        dayTraderSuite,
        assetDossier,
        smtComparisonSummary,
      }),
    [
      assetDossier,
      correlatedSymbol,
      dayTraderSuite,
      dexterAnalysis,
      dossiersByTf,
      ipdaLookback,
      ipdaTime,
      livePrice,
      macroAssessment,
      precision,
      rawMarkdown,
      smtComparisonSummary,
      symbol,
      unifiedSynthesis,
    ],
  );

  const anyCollapsed = parsed.sections.some((s) => collapsedSections[s.number]);

  function toggleSection(secNum: number) {
    setCollapsedSections((prev) => ({ ...prev, [secNum]: !prev[secNum] }));
  }

  function toggleAllSections() {
    if (anyCollapsed) {
      setCollapsedSections({});
    } else {
      const next: Record<number, boolean> = {};
      for (const s of parsed.sections) next[s.number] = true;
      setCollapsedSections(next);
    }
  }

  async function handleCopy() {
    let ok = false;
    try {
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(rawMarkdown);
        ok = true;
      }
    } catch {
      ok = false;
    }
    if (!ok && typeof document !== 'undefined') {
      const ta = document.createElement('textarea');
      ta.value = rawMarkdown;
      ta.setAttribute('readonly', '');
      ta.style.position = 'fixed';
      ta.style.opacity = '0';
      document.body.appendChild(ta);
      ta.focus();
      ta.select();
      ta.setSelectionRange(0, rawMarkdown.length);
      try {
        ok = document.execCommand('copy');
      } finally {
        document.body.removeChild(ta);
      }
    }
    if (ok) {
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2000);
    }
  }

  function handleDownloadMd() {
    const safeSym = symbol.replace(/[^a-zA-Z0-9_-]+/g, '_').toLowerCase();
    const blob = new Blob([rawMarkdown], { type: 'text/markdown;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `${safeSym}-master-standard-analysis.md`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  }

  const statusTone = parsed.operationalStatus?.includes('BUY')
    ? 'text-[#2A8556] dark:text-emerald-300 border-emerald-500/40 bg-emerald-500/10'
    : parsed.operationalStatus?.includes('SELL')
      ? 'text-rose-700 dark:text-rose-300 border-rose-500/40 bg-rose-500/10'
      : 'text-amber-700 dark:text-amber-200 border-amber-500/40 bg-amber-500/10';

  const scoreValue = parsed.confluenceScore ?? extractedLevels.confluenceScore;

  return (
    <div data-testid="ict-master-analysis-output" className="space-y-4">
      {/* Executive Header & Action Bar */}
      <div className="ac-surface rounded-2xl p-4 md:p-5 space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="space-y-1.5 min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-2 text-xs text-[#646D67] dark:text-[#8E9892]">
              <span className="font-display font-semibold tracking-wider text-[#2A8556] dark:text-[#5DBE8A] uppercase">
                Master Standard Analysis
              </span>
              <span aria-hidden="true">·</span>
              <span className="font-mono text-[#161B18] dark:text-[#E8ECE9]">{symbol}</span>
              {timeframesCaptured.length > 0 && (
                <>
                  <span aria-hidden="true">·</span>
                  <span className="font-mono text-[#646D67] dark:text-[#8E9892]">
                    {timeframesCaptured.join(' -> ')}
                  </span>
                </>
              )}
            </div>

            <h4 className="font-display text-lg md:text-xl font-semibold text-[#161B18] dark:text-[#E8ECE9] leading-snug text-balance">
              {parsed.activeScenario}
            </h4>

            {parsed.scenarioLegend && (
              <p className="text-xs text-[#646D67] dark:text-[#8E9892] leading-relaxed">
                {parsed.scenarioLegend}
              </p>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <div
              role="group"
              aria-label="Report Display Mode"
              className="ac-segmented inline-flex items-center gap-0.5"
            >
              <button
                type="button"
                onClick={() => setViewMode('formatted')}
                className={`ac-segmented-item inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-medium cursor-pointer ${
                  viewMode === 'formatted'
                    ? 'ac-segmented-item-active'
                    : 'text-[#646D67] dark:text-[#8E9892] hover:text-[#161B18] dark:hover:text-[#E8ECE9]'
                }`}
              >
                <LayoutTemplate className="w-3.5 h-3.5" aria-hidden="true" />
                Formatted
              </button>
              <button
                type="button"
                onClick={() => setViewMode('raw')}
                className={`ac-segmented-item inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-medium cursor-pointer ${
                  viewMode === 'raw'
                    ? 'ac-segmented-item-active'
                    : 'text-[#646D67] dark:text-[#8E9892] hover:text-[#161B18] dark:hover:text-[#E8ECE9]'
                }`}
              >
                <FileCode2 className="w-3.5 h-3.5" aria-hidden="true" />
                Raw
              </button>
            </div>

            {viewMode === 'formatted' && parsed.sections.length > 0 && (
              <button
                type="button"
                onClick={toggleAllSections}
                className="ac-glass-btn inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl text-xs cursor-pointer"
              >
                {anyCollapsed ? (
                  <>
                    <ChevronDown className="w-3.5 h-3.5" aria-hidden="true" />
                    Expand All
                  </>
                ) : (
                  <>
                    <ChevronUp className="w-3.5 h-3.5" aria-hidden="true" />
                    Collapse All
                  </>
                )}
              </button>
            )}

            <button
              type="button"
              onClick={() => void handleCopy()}
              className="ac-glass-btn inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl text-xs cursor-pointer"
            >
              {copied ? (
                <>
                  <Check className="w-3.5 h-3.5 text-[#2A8556] dark:text-[#5DBE8A]" aria-hidden="true" />
                  Copied
                </>
              ) : (
                <>
                  <Copy className="w-3.5 h-3.5" aria-hidden="true" />
                  Copy Report
                </>
              )}
            </button>

            <button
              type="button"
              onClick={handleDownloadMd}
              className="ac-glass-btn inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl text-xs cursor-pointer"
            >
              <Download className="w-3.5 h-3.5" aria-hidden="true" />
              Export .md
            </button>
          </div>
        </div>

        {/* Key Operational & Execution Readout Strip */}
        {(parsed.operationalStatus ||
          scoreValue !== null ||
          extractedLevels.entryPrice !== null ||
          extractedLevels.stopLoss !== null) && (
          <div className="pt-3 border-t border-black/[0.08] dark:border-white/[0.08] grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3 text-xs">
            <div className="space-y-0.5">
              <div className="text-[#646D67] dark:text-[#8E9892]">Status</div>
              <div className={`inline-block px-2 py-0.5 rounded border font-mono font-semibold ${statusTone}`}>
                {parsed.operationalStatus ?? extractedLevels.bias}
              </div>
            </div>

            <div className="space-y-0.5">
              <div className="text-[#646D67] dark:text-[#8E9892]">Confluence Score</div>
              <div className="font-mono tabular-nums font-semibold text-teal-700 dark:text-cyan-300 text-sm">
                {scoreValue !== null ? `${scoreValue} / 10` : '—'}
              </div>
            </div>

            <div className="space-y-0.5">
              <div className="text-[#646D67] dark:text-[#8E9892]">Entry Level</div>
              <div className="font-mono tabular-nums font-semibold text-teal-700 dark:text-cyan-200 text-sm">
                {extractedLevels.entryPrice ?? 'Wait / LTF'}
              </div>
            </div>

            <div className="space-y-0.5">
              <div className="text-[#646D67] dark:text-[#8E9892]">Hard Stop Loss</div>
              <div className="font-mono tabular-nums font-semibold text-rose-600 dark:text-rose-300 text-sm">
                {extractedLevels.stopLoss ?? '—'}
              </div>
            </div>

            <div className="space-y-0.5">
              <div className="text-[#646D67] dark:text-[#8E9892]">TP1 (-1.0 SD)</div>
              <div className="font-mono tabular-nums font-semibold text-[#2A8556] dark:text-emerald-300 text-sm">
                {extractedLevels.tp1 ?? '—'}
              </div>
            </div>

            <div className="space-y-0.5">
              <div className="text-[#646D67] dark:text-[#8E9892]">TP2 (-2.0 SD)</div>
              <div className="font-mono tabular-nums font-semibold text-[#2A8556] dark:text-emerald-300 text-sm">
                {extractedLevels.tp2 ?? '—'}
              </div>
            </div>

            <div className="col-span-2 sm:col-span-3 lg:col-span-6 pt-2 border-t border-black/[0.06] dark:border-white/[0.06] flex flex-wrap items-center justify-between gap-2">
              <span className="text-[#646D67] dark:text-[#8E9892]">
                Cross-Model Gate (Sec. 10 ↔ 5M DexterLab):
              </span>
              <span
                className={`px-2 py-0.5 rounded border font-mono font-semibold ${
                  reconciliation.status === 'TIMEFRAME_CONFLICT_STANDBY'
                    ? 'border-amber-500/40 bg-amber-500/12 text-amber-700 dark:text-amber-200'
                    : reconciliation.status === 'ALIGNED_EXECUTION'
                      ? 'border-emerald-500/40 bg-emerald-500/12 text-[#2A8556] dark:text-emerald-300'
                      : 'border-sky-500/35 bg-sky-500/10 text-sky-700 dark:text-sky-200'
                }`}
              >
                {reconciliation.badgeLabel} · {reconciliation.effectiveAction}
              </span>
            </div>
          </div>
        )}
      </div>

      <SectionGuidePanel sectionId="master_report" compact />

      {/* Body Content */}
      {viewMode === 'raw' ? (
        <pre className="p-4 rounded-xl ac-surface-muted text-xs font-mono text-[#161B18] dark:text-[#E8ECE9] whitespace-pre-wrap leading-relaxed max-h-[680px] overflow-y-auto">
          {rawMarkdown}
        </pre>
      ) : (
        <div className="space-y-3">
          {parsed.preambleBlocks.length > 0 && (
            <div className="ac-surface rounded-2xl p-4 space-y-2">
              {parsed.preambleBlocks.map((block, bIdx) => renderBlock(block, bIdx, 'cyan'))}
            </div>
          )}

          {parsed.sections.length === 0 ? (
            <div className="ac-surface rounded-2xl p-5 space-y-2.5 text-[14px] leading-[1.65] text-[#161B18] dark:text-[#E8ECE9] whitespace-pre-wrap">
              <FormattedInlineText text={rawMarkdown} />
            </div>
          ) : (
            parsed.sections.map((section) => {
              const isCollapsed = Boolean(collapsedSections[section.number]);
              const theme = THEME_ACCENTS[section.accentTheme];
              return (
                <article
                  key={section.number}
                  data-testid={`master-section-${section.number}`}
                  className="ac-surface rounded-2xl overflow-hidden"
                >
                  <button
                    type="button"
                    aria-expanded={!isCollapsed}
                    onClick={() => toggleSection(section.number)}
                    className="w-full px-4 py-3.5 flex items-center justify-between gap-3 text-left bg-[#F0F3F1]/70 dark:bg-[#181E1B]/90 hover:bg-black/[0.04] dark:hover:bg-white/[0.04] transition-colors border-b border-black/[0.08] dark:border-white/[0.08] cursor-pointer"
                  >
                    <div className="flex items-center gap-3 min-w-0">
                      <span
                        className={`inline-flex items-center justify-center min-w-[2.25rem] px-1.5 h-7 rounded-lg border font-mono tabular-nums text-xs font-semibold shrink-0 ${theme.numBg}`}
                      >
                        {section.displayNumber}
                      </span>
                      <h5 className={`font-display text-[15px] md:text-base font-semibold tracking-[0.01em] ${theme.titleText}`}>
                        {section.title}
                      </h5>
                      {section.number === 9.5 && (
                        <span className="px-2 py-0.5 rounded bg-amber-500/15 border border-amber-500/35 text-[10px] font-mono uppercase tracking-wider text-amber-700 dark:text-amber-200 shrink-0">
                          Live Micro
                        </span>
                      )}
                    </div>
                    {isCollapsed ? (
                      <ChevronDown className="w-4 h-4 text-[#646D67] dark:text-[#8E9892] shrink-0" aria-hidden="true" />
                    ) : (
                      <ChevronUp className="w-4 h-4 text-[#646D67] dark:text-[#8E9892] shrink-0" aria-hidden="true" />
                    )}
                  </button>

                  {!isCollapsed && (
                    <div className="p-4 md:p-5 space-y-2">
                      {section.blocks.map((block, bIdx) =>
                        renderBlock(block, bIdx, section.accentTheme),
                      )}
                    </div>
                  )}
                </article>
              );
            })
          )}
          <ReconciliationCard reconciliation={reconciliation} stagingGate={stagingGate} />
          <FinalUnifiedReportCard
            report={resolvedUnified}
            macroInBlackout={Boolean(stagingGate?.macroInBlackout)}
            macroReason={stagingGate?.macroReason ?? macroAssessment?.reason ?? null}
            staging={stagingUnified}
            stageFeedback={stageUnifiedFeedback ?? stagingGate?.feedback ?? null}
            onStageTrade={onStageUnifiedTrade}
          />
        </div>
      )}
    </div>
  );
}
