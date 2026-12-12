export type ReportBlock =
  | {
      kind: 'bullet';
      depth: number;
      label?: string;
      text: string;
    }
  | {
      kind: 'numbered';
      index: string;
      label?: string;
      text: string;
    }
  | {
      kind: 'table';
      headers: string[];
      rows: string[][];
    }
  | {
      kind: 'paragraph';
      text: string;
      italic?: boolean;
    };

export interface ParsedReportSection {
  number: number;
  displayNumber: string;
  title: string;
  accentTheme: 'cyan' | 'amber' | 'sky' | 'emerald' | 'rose';
  blocks: ReportBlock[];
}

export interface ParsedMasterReport {
  title: string;
  activeScenario: string;
  scenarioLegend: string | null;
  operationalStatus: string | null;
  confluenceScore: number | null;
  biasDirection: 'BULLISH' | 'BEARISH' | 'NEUTRAL';
  preambleBlocks: ReportBlock[];
  sections: ParsedReportSection[];
}

const SECTION_THEMES: Record<string, ParsedReportSection['accentTheme']> = {
  '1': 'cyan',
  '2': 'amber',
  '3': 'sky',
  '4': 'emerald',
  '5': 'cyan',
  '6': 'sky',
  '7': 'cyan',
  '8': 'amber',
  '9': 'sky',
  '9.5': 'amber',
  '10': 'emerald',
};

function formatSectionDisplayNumber(num: number): string {
  if (Number.isInteger(num)) {
    return String(num).padStart(2, '0');
  }
  const [whole, frac] = String(num).split('.');
  return `${whole.padStart(2, '0')}.${frac}`;
}

function stripOuterMarkdownBold(text: string): string {
  return text.replace(/^\*{1,2}(.+?)\*{1,2}$/, '$1').trim();
}

function splitLabelAndValue(rawLine: string, allowPlainLabel = false): { label?: string; text: string } {
  const cleaned = rawLine.trim();
  // Pattern 1: **Label:** rest
  const colonInsideBold = cleaned.match(/^\*\*([^*]+?):\*\*\s*(.*)$/);
  if (colonInsideBold) {
    return {
      label: colonInsideBold[1].trim(),
      text: colonInsideBold[2].trim(),
    };
  }
  // Pattern 2: **Label**: rest
  const colonOutsideBold = cleaned.match(/^\*\*([^*]+?)\*\*:\s*(.*)$/);
  if (colonOutsideBold) {
    return {
      label: colonOutsideBold[1].trim(),
      text: colonOutsideBold[2].trim(),
    };
  }
  // Pattern 3: Plain "Label: rest" inside bullets or well-formed key-value lines
  if (allowPlainLabel) {
    const plainColon = cleaned.match(/^([A-Za-z0-9/()&.\s-]{3,52}):\s+(.+)$/);
    if (plainColon && !/^https?$/i.test(plainColon[1].trim())) {
      return {
        label: plainColon[1].trim(),
        text: plainColon[2].trim(),
      };
    }
  }
  return { text: cleaned };
}

function isTableDividerRow(line: string): boolean {
  const trimmed = line.trim();
  if (!trimmed.startsWith('|')) return false;
  const cells = trimmed
    .split('|')
    .slice(1, -1)
    .map((c) => c.trim());
  return cells.length > 0 && cells.every((c) => /^:?-{2,}:?$/.test(c));
}

function parseTableRow(line: string): string[] {
  const trimmed = line.trim();
  const raw = trimmed.startsWith('|') ? trimmed.slice(1) : trimmed;
  const withoutTrailing = raw.endsWith('|') ? raw.slice(0, -1) : raw;
  return withoutTrailing.split('|').map((cell) => cell.trim());
}

function parseBlocksFromLines(lines: string[]): ReportBlock[] {
  const blocks: ReportBlock[] = [];
  let i = 0;

  while (i < lines.length) {
    const raw = lines[i];
    const trimmed = raw.trim();

    if (!trimmed || /^-{3,}$/.test(trimmed)) {
      i++;
      continue;
    }

    // Markdown table block
    if (
      trimmed.startsWith('|') &&
      i + 1 < lines.length &&
      isTableDividerRow(lines[i + 1])
    ) {
      const headers = parseTableRow(trimmed);
      i += 2;
      const rows: string[][] = [];
      while (i < lines.length && lines[i].trim().startsWith('|')) {
        rows.push(parseTableRow(lines[i]));
        i++;
      }
      blocks.push({ kind: 'table', headers, rows });
      continue;
    }

    // Bullet item (- or * )
    const bulletMatch = raw.match(/^(\s*)[-*]\s+(.*)$/);
    if (bulletMatch) {
      const spaces = bulletMatch[1].length;
      const depth = spaces >= 2 ? 1 : 0;
      const { label, text } = splitLabelAndValue(bulletMatch[2], true);
      blocks.push({ kind: 'bullet', depth, label, text });
      i++;
      continue;
    }

    // Numbered item (1. ...)
    const numberedMatch = raw.match(/^\s*(\d+)\.\s+(.*)$/);
    if (numberedMatch) {
      const { label, text } = splitLabelAndValue(numberedMatch[2], true);
      blocks.push({
        kind: 'numbered',
        index: numberedMatch[1],
        label,
        text,
      });
      i++;
      continue;
    }

    // Key-value bold line not preceded by dash (e.g. "**Monthly Timeframe:** ..." or "Macro Structural State: ...")
    const boldKv = splitLabelAndValue(trimmed, /^[A-Z][A-Za-z0-9\s/()&-]{2,48}:\s+/.test(trimmed));
    if (boldKv.label) {
      blocks.push({
        kind: 'bullet',
        depth: 0,
        label: boldKv.label,
        text: boldKv.text,
      });
      i++;
      continue;
    }

    // Italic standalone note (*(...) *)
    if (/^\*[^*].*\*$/.test(trimmed)) {
      blocks.push({
        kind: 'paragraph',
        text: trimmed.slice(1, -1).trim(),
        italic: true,
      });
      i++;
      continue;
    }

    // Regular paragraph (merge consecutive plain lines)
    const paraLines: string[] = [trimmed];
    i++;
    while (i < lines.length) {
      const next = lines[i];
      const nextTrimmed = next.trim();
      if (
        !nextTrimmed ||
        /^-{3,}$/.test(nextTrimmed) ||
        nextTrimmed.startsWith('|') ||
        /^\s*[-*]\s+/.test(next) ||
        /^\s*\d+\.\s+/.test(next) ||
        /^\*\*[^*]+?(?::\*\*|\*\*:)/.test(nextTrimmed) ||
        /^\*[^*].*\*$/.test(nextTrimmed)
      ) {
        break;
      }
      paraLines.push(nextTrimmed);
      i++;
    }
    blocks.push({
      kind: 'paragraph',
      text: paraLines.join(' '),
    });
  }

  return blocks;
}

export function parseMasterStandardReport(rawMarkdown: string): ParsedMasterReport {
  const normalized = rawMarkdown
    .replace(/\r\n/g, '\n')
    .replace(/\s*\[cite:\s*[^\]]+\]/gi, '')
    .trim();
  const lines = normalized.split('\n');

  let title = 'MASTER STANDARD ANALYSIS';
  let activeScenario = 'Institutional Top-Down Assessment';
  let scenarioLegend: string | null = null;

  const preambleLines: string[] = [];
  const sectionsRaw: Array<{ number: number; title: string; lines: string[] }> = [];
  let currentSection: { number: number; title: string; lines: string[] } | null = null;

  // Matches integer headings "### **1. Title**" / "10. Title" AND fractional "### **9.5 LTF Live Monitoring...**" / "9.5 Title"
  const sectionHeaderRegex = /^(?:#{1,4}\s*)?(?:\*{1,2})?(\d{1,2}\.\d+|\d{1,2}\.)\s+(.+?)(?:\*{1,2})?$/;

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    const trimmed = line.trim();

    if (!currentSection) {
      if (/^(?:#{1,4}\s*)?(?:\*{1,2})?MASTER STANDARD ANALYSIS(?:\*{1,2})?$/i.test(trimmed)) {
        title = 'MASTER STANDARD ANALYSIS';
        continue;
      }
      const scenarioMatch = trimmed.match(/^(?:\*{1,2})?Active Scenario:\s*(.+?)(?:\*{1,2})?$/i);
      if (scenarioMatch) {
        activeScenario = stripOuterMarkdownBold(scenarioMatch[1]);
        continue;
      }
      if (!scenarioLegend && /^\*\(Scenario #1[\s\S]*\)\*$/i.test(trimmed)) {
        scenarioLegend = trimmed.slice(1, -1).trim();
        continue;
      }
    }

    const secMatch = !/^\s{2,}/.test(line) ? trimmed.match(sectionHeaderRegex) : null;
    if (secMatch) {
      const secNum = Number(secMatch[1].replace(/\.$/, ''));
      if (Number.isFinite(secNum) && secNum >= 1 && secNum <= 10 && (!currentSection || secNum > currentSection.number)) {
        const cleanTitle = stripOuterMarkdownBold(secMatch[2]).replace(/\*{2}/g, '').trim();
        currentSection = {
          number: secNum,
          title: cleanTitle,
          lines: [],
        };
        sectionsRaw.push(currentSection);
        continue;
      }
    }

    if (currentSection) {
      currentSection.lines.push(line);
    } else {
      preambleLines.push(line);
    }
  }

  const statusMatch = normalized.match(
    /Current Operational Status:\*{0,2}\s*\*{0,2}(\[[^\]]+\]|EXECUTE MARKET BUY|EXECUTE MARKET SELL|BUY LIMIT PENDING|SELL LIMIT PENDING|CONDITIONAL TRIGGER|LIMIT ORDER PENDING|NO_TRADE_WAIT|MARKET BUY|MARKET SELL|STANDBY[^\n]*)/i,
  );
  const operationalStatus = statusMatch
    ? statusMatch[1].replace(/^\*+|\*+$/g, '').trim().toUpperCase()
    : null;

  const scoreMatch = normalized.match(/Confluence Score:\*{0,2}\s*\*{0,2}(\d{1,2})\s*\/\s*10/i);
  const confluenceScore = scoreMatch ? Math.min(10, Math.max(0, Number(scoreMatch[1]))) : null;

  let biasDirection: ParsedMasterReport['biasDirection'] = 'NEUTRAL';
  if (
    operationalStatus?.includes('BUY') ||
    /\b(?:bullish bias|bullish re-accumulation|long re-accumulation|execute market buy|buy limit)\b/i.test(normalized)
  ) {
    biasDirection = 'BULLISH';
  }
  if (
    operationalStatus?.includes('SELL') ||
    /\b(?:bearish bias|bearish distribution|bearish order flow|execute market sell|sell limit)\b/i.test(normalized)
  ) {
    biasDirection = 'BEARISH';
  }
  if (operationalStatus?.includes('BUY')) biasDirection = 'BULLISH';
  if (operationalStatus?.includes('SELL')) biasDirection = 'BEARISH';

  return {
    title,
    activeScenario,
    scenarioLegend,
    operationalStatus,
    confluenceScore,
    biasDirection,
    preambleBlocks: parseBlocksFromLines(preambleLines),
    sections: sectionsRaw.map((sec) => ({
      number: sec.number,
      displayNumber: formatSectionDisplayNumber(sec.number),
      title: sec.title,
      accentTheme: SECTION_THEMES[String(sec.number)] ?? 'cyan',
      blocks: parseBlocksFromLines(sec.lines),
    })),
  };
}
