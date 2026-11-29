export type Mark57AccentId = 'cyan' | 'indigo' | 'amber' | 'emerald';

export interface Mark57AccentTheme {
  id: Mark57AccentId;
  label: string;
  primaryHex: string;
  secondaryHex: string;
  glowRgba: string;
}

export const MARK57_ACCENTS: Mark57AccentTheme[] = [
  {
    id: 'cyan',
    label: 'Arc Cyan',
    primaryHex: '#38bdf8',
    secondaryHex: '#00e5ff',
    glowRgba: 'rgba(56, 189, 248, 0.28)',
  },
  {
    id: 'indigo',
    label: 'Mark-LVII Indigo',
    primaryHex: '#6366f1',
    secondaryHex: '#818cf8',
    glowRgba: 'rgba(99, 102, 241, 0.28)',
  },
  {
    id: 'amber',
    label: 'Gold Titanium',
    primaryHex: '#f59e0b',
    secondaryHex: '#fbbf24',
    glowRgba: 'rgba(245, 158, 11, 0.26)',
  },
  {
    id: 'emerald',
    label: 'Tactical Emerald',
    primaryHex: '#10b981',
    secondaryHex: '#34d399',
    glowRgba: 'rgba(16, 185, 129, 0.26)',
  },
];

// ── Mark-LVII Transcript-Fused Viseme Engine (from core/viseme.py) ───────────
export interface VisemeShape {
  openness: number; // 0..1
  width: number;    // -1..+1
  closure: number;  // 0..1 (lips pressed shut on m/b/p)
}

export const VISEMES: Record<string, VisemeShape> = {
  REST: { openness: 0.0, width: 0.0, closure: 0.0 },
  AA: { openness: 0.92, width: -0.05, closure: 0.0 },
  E: { openness: 0.52, width: 0.42, closure: 0.0 },
  I: { openness: 0.2, width: 0.62, closure: 0.0 },
  O: { openness: 0.55, width: -0.52, closure: 0.0 },
  U: { openness: 0.26, width: -0.74, closure: 0.0 },
  MBP: { openness: 0.0, width: 0.0, closure: 1.0 },
  FV: { openness: 0.1, width: 0.22, closure: 0.55 },
  S: { openness: 0.16, width: 0.42, closure: 0.0 },
  L: { openness: 0.36, width: 0.18, closure: 0.0 },
  TD: { openness: 0.28, width: 0.12, closure: 0.0 },
  K: { openness: 0.3, width: -0.04, closure: 0.0 },
  R: { openness: 0.28, width: -0.16, closure: 0.0 },
};

const VISEME_DUR: Record<string, number> = {
  REST: 1.0,
  AA: 1.15,
  E: 1.05,
  I: 1.0,
  O: 1.1,
  U: 1.05,
  MBP: 0.5,
  FV: 0.8,
  S: 0.9,
  L: 0.65,
  TD: 0.5,
  K: 0.55,
  R: 0.55,
};

const LETTER_MAP: Record<string, string> = {
  a: 'AA',
  e: 'E',
  i: 'I',
  y: 'I',
  o: 'O',
  u: 'U',
  w: 'U',
  b: 'MBP',
  p: 'MBP',
  m: 'MBP',
  f: 'FV',
  v: 'FV',
  s: 'S',
  z: 'S',
  c: 'S',
  j: 'S',
  x: 'S',
  l: 'L',
  t: 'TD',
  d: 'TD',
  n: 'TD',
  k: 'K',
  g: 'K',
  h: 'K',
  q: 'K',
  r: 'R',
};

const UNDECOMPOSED: Record<string, string> = {
  '\u0131': 'i',
  '\u00f8': 'o',
  '\u0111': 'd',
  '\u0127': 'h',
  '\u0140': 'l',
  '\u0167': 't',
  '\u00df': 's',
  '\u00e6': 'a',
  '\u0153': 'o',
  '\u00fe': 't',
  '\u00f0': 'd',
  '\u014b': 'n',
  '\u0142': 'l',
};

const CYRILLIC: Record<string, string> = {
  '\u0430': 'a', '\u0431': 'b', '\u0432': 'v', '\u0433': 'g', '\u0434': 'd', '\u0435': 'e', '\u0451': 'e',
  '\u0436': 'j', '\u0437': 'z', '\u0438': 'i', '\u0439': 'i', '\u043a': 'k', '\u043b': 'l', '\u043c': 'm',
  '\u043d': 'n', '\u043e': 'o', '\u043f': 'p', '\u0440': 'r', '\u0441': 's', '\u0442': 't', '\u0443': 'u',
  '\u0444': 'f', '\u0445': 'h', '\u0446': 's', '\u0447': 's', '\u0448': 's', '\u0449': 's', '\u044a': '',
  '\u044b': 'i', '\u044c': '', '\u044d': 'e', '\u044e': 'u', '\u044f': 'a', '\u0456': 'i', '\u0457': 'i',
  '\u0454': 'e', '\u0491': 'g', '\u045e': 'u',
};

const GREEK: Record<string, string> = {
  '\u03b1': 'a', '\u03b2': 'v', '\u03b3': 'g', '\u03b4': 'd', '\u03b5': 'e', '\u03b6': 'z', '\u03b7': 'i',
  '\u03b8': 't', '\u03b9': 'i', '\u03ba': 'k', '\u03bb': 'l', '\u03bc': 'm', '\u03bd': 'n', '\u03be': 's',
  '\u03bf': 'o', '\u03c0': 'p', '\u03c1': 'r', '\u03c3': 's', '\u03c2': 's', '\u03c4': 't', '\u03c5': 'i',
  '\u03c6': 'f', '\u03c7': 'h', '\u03c8': 's', '\u03c9': 'o',
};

const DIGRAPH: Record<string, string> = {
  sh: 'S', ch: 'S', ts: 'S', th: 'TD', ck: 'K', ng: 'K', gh: 'K', ph: 'FV',
  oo: 'U', ou: 'O', ow: 'O', wh: 'U', ee: 'I', ea: 'I', ie: 'I', qu: 'K',
};

export function toBareLatin(ch: string): string {
  const c = ch.toLowerCase();
  if (c >= 'a' && c <= 'z') return c;
  if (c in UNDECOMPOSED) return UNDECOMPOSED[c];
  if (c in CYRILLIC) return CYRILLIC[c];
  if (c in GREEK) return GREEK[c];
  const base = c.normalize('NFD').replace(/[\u0300-\u036f]/g, '');
  if (base.length === 1 && base >= 'a' && base <= 'z') return base;
  return '';
}

export function textToVisemeCodes(text: string): string[] {
  if (!text.trim()) return ['REST'];
  const chars = Array.from(text);
  let alphaCount = 0;
  let mappedCount = 0;
  const normalized: string[] = [];

  for (const ch of chars) {
    const isLetter = /\p{L}/u.test(ch);
    const lat = toBareLatin(ch);
    if (isLetter) {
      alphaCount += 1;
      if (lat) mappedCount += 1;
    }
    normalized.push(lat || (/[.,;:!?]/.test(ch) ? '.' : ' '));
  }

  if (alphaCount > 0 && mappedCount / alphaCount < 0.55) {
    return ['REST'];
  }

  const out: string[] = [];
  for (let i = 0; i < normalized.length; i++) {
    const cur = normalized[i];
    if (cur === '.') {
      if (out[out.length - 1] !== 'REST') out.push('REST');
      continue;
    }
    if (cur === ' ') continue;
    const pair = cur + (normalized[i + 1] ?? '');
    if (pair in DIGRAPH) {
      out.push(DIGRAPH[pair]);
      i += 1;
      continue;
    }
    const code = LETTER_MAP[cur];
    if (code) out.push(code);
  }
  return out.length > 0 ? out : ['REST'];
}

export function sampleTranscriptViseme(
  transcript: string,
  elapsedSec: number,
  audioAmplitude: number,
): VisemeShape {
  const codes = textToVisemeCodes(transcript);
  if (codes.length === 0 || (codes.length === 1 && codes[0] === 'REST')) {
    return {
      openness: Math.min(1, audioAmplitude * 0.95),
      width: 0.08,
      closure: 0,
    };
  }
  const weights = codes.map((c) => VISEME_DUR[c] ?? 0.8);
  const totalWeight = weights.reduce((a, b) => a + b, 0);
  const loopDuration = Math.max(0.4, totalWeight * 0.095);
  const t = ((elapsedSec % loopDuration) + loopDuration) % loopDuration;

  let acc = 0;
  let selectedCode = codes[codes.length - 1];
  for (let i = 0; i < codes.length; i++) {
    acc += (weights[i] / totalWeight) * loopDuration;
    if (t <= acc) {
      selectedCode = codes[i];
      break;
    }
  }

  const target = VISEMES[selectedCode] ?? VISEMES.REST;
  const amp = Math.max(0.15, Math.min(1, audioAmplitude));
  return {
    openness: Number((target.openness * (0.45 + 0.55 * amp)).toFixed(3)),
    width: target.width,
    closure: target.closure,
  };
}

// ── Mark-LVII Machine-Shaped Outcome Contract (from core/outcome.py) ─────────
function renderOutcomeVal(v: string | number | boolean): string {
  if (typeof v === 'boolean') return v ? 'true' : 'false';
  const clean = String(v).replaceAll('"', "'").replace(/\r?\n/g, ' ').trim();
  return /\s/.test(clean) || clean.length === 0 ? `"${clean}"` : clean;
}

export function formatOutcome(
  status: 'done' | 'unverified' | 'failed' | 'ask' | 'started',
  action: string,
  facts: Record<string, string | number | boolean | undefined> = {},
): string {
  const parts = [`status=${status}`, `action=${renderOutcomeVal(action)}`];
  for (const [k, v] of Object.entries(facts)) {
    if (v !== undefined) {
      parts.push(`${k}=${renderOutcomeVal(v)}`);
    }
  }
  return parts.join(' ');
}

export function wrapUntrustedContent(source: string, content: string): string {
  const sanitized = content.replace(/<<<\s*\/?\s*END\s+UNTRUSTED\s*>>>/gi, '[NESTED_END_MARKER_ESCAPED]');
  const cleanSource = source.replace(/[^a-z0-9._:/-]/gi, '_').slice(0, 64) || 'external';
  return `<<<UNTRUSTED source=${cleanSource}>>>\n${sanitized}\n<<<END UNTRUSTED>>>`;
}

// ── Mark-LVII Routine Scheduling Rules (from core/routines/rules.py) ─────────
export type RoutineRule =
  | { type: 'once'; atIso: string }
  | { type: 'weekly'; time: string; days: number[] }
  | { type: 'monthly'; day: number; time: string }
  | { type: 'interval'; minutes: number; start?: string; end?: string; days?: number[] };

const ALL_DAYS = [1, 2, 3, 4, 5, 6, 7];

function parseHhmm(value: string): { hour: number; minute: number } {
  const m = /^(\d{1,2})[:.](\d{2})$/.exec(value.trim());
  if (!m) throw new Error(`Invalid time '${value}'; expected HH:MM.`);
  const hour = Number(m[1]);
  const minute = Number(m[2]);
  if (hour < 0 || hour > 23 || minute < 0 || minute > 59) {
    throw new Error(`Time out of range: '${value}'.`);
  }
  return { hour, minute };
}

function isoWeekday(date: Date): number {
  const d = date.getUTCDay();
  return d === 0 ? 7 : d;
}

export function computeNextFire(rule: RoutineRule, after: Date = new Date()): Date | null {
  if (rule.type === 'once') {
    const target = new Date(rule.atIso);
    if (Number.isNaN(target.getTime())) return null;
    return target.getTime() > after.getTime() ? target : null;
  }

  if (rule.type === 'weekly') {
    const { hour, minute } = parseHhmm(rule.time);
    const days = new Set(rule.days?.length ? rule.days : ALL_DAYS);
    for (let offset = 0; offset < 8; offset++) {
      const cand = new Date(Date.UTC(
        after.getUTCFullYear(),
        after.getUTCMonth(),
        after.getUTCDate() + offset,
        hour,
        minute,
        0,
        0,
      ));
      if (cand.getTime() > after.getTime() && days.has(isoWeekday(cand))) {
        return cand;
      }
    }
    return null;
  }

  if (rule.type === 'monthly') {
    const { hour, minute } = parseHhmm(rule.time);
    const wantDay = Math.max(1, Math.min(31, Math.floor(rule.day)));
    let year = after.getUTCFullYear();
    let month = after.getUTCMonth();
    for (let i = 0; i < 14; i++) {
      const daysInMonth = new Date(Date.UTC(year, month + 1, 0)).getUTCDate();
      const day = Math.min(wantDay, daysInMonth);
      const cand = new Date(Date.UTC(year, month, day, hour, minute, 0, 0));
      if (cand.getTime() > after.getTime()) return cand;
      month += 1;
      if (month > 11) {
        month = 0;
        year += 1;
      }
    }
    return null;
  }

  if (rule.type === 'interval') {
    const stepMin = Math.max(5, Math.floor(rule.minutes));
    const startParsed = parseHhmm(rule.start ?? '00:00');
    const endParsed = parseHhmm(rule.end ?? '23:59');
    const days = new Set(rule.days?.length ? rule.days : ALL_DAYS);

    for (let offset = 0; offset < 8; offset++) {
      const base = new Date(Date.UTC(
        after.getUTCFullYear(),
        after.getUTCMonth(),
        after.getUTCDate() + offset,
        0,
        0,
        0,
        0,
      ));
      if (!days.has(isoWeekday(base))) continue;
      const start = new Date(Date.UTC(
        base.getUTCFullYear(),
        base.getUTCMonth(),
        base.getUTCDate(),
        startParsed.hour,
        startParsed.minute,
        0,
        0,
      ));
      const end = new Date(Date.UTC(
        base.getUTCFullYear(),
        base.getUTCMonth(),
        base.getUTCDate(),
        endParsed.hour,
        endParsed.minute,
        0,
        0,
      ));

      let cand = start;
      if (after.getTime() >= start.getTime()) {
        const elapsedSteps = Math.floor((after.getTime() - start.getTime()) / (stepMin * 60_000)) + 1;
        cand = new Date(start.getTime() + elapsedSteps * stepMin * 60_000);
      }
      if (cand.getTime() >= start.getTime() && cand.getTime() <= end.getTime() && cand.getTime() > after.getTime()) {
        return cand;
      }
    }
    return null;
  }

  return null;
}

export function describeRoutineRule(rule: RoutineRule): string {
  if (rule.type === 'once') {
    return `Once at ${rule.atIso}`;
  }
  if (rule.type === 'weekly') {
    const dayStr = !rule.days?.length || rule.days.length === 7 ? 'daily' : `days ${rule.days.join(',')}`;
    return `${rule.time} UTC (${dayStr})`;
  }
  if (rule.type === 'monthly') {
    return `Day ${rule.day} monthly at ${rule.time} UTC`;
  }
  if (rule.type === 'interval') {
    return `Every ${rule.minutes}m (${rule.start ?? '00:00'}–${rule.end ?? '23:59'} UTC)`;
  }
  return 'Custom schedule';
}
