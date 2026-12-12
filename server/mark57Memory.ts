import fs from 'node:fs';
import path from 'node:path';
import { getDataRoot } from './store.ts';

export type MemoryCategory =
  | 'identity'
  | 'preferences'
  | 'projects'
  | 'relationships'
  | 'wishes'
  | 'notes';

export const MEMORY_CATEGORIES: MemoryCategory[] = [
  'identity',
  'preferences',
  'projects',
  'relationships',
  'wishes',
  'notes',
];

export interface MemoryEntry {
  value: string;
  updatedUtc: string;
  source?: string;
}

export type LongTermMemoryStore = Record<MemoryCategory, Record<string, MemoryEntry>>;

const MAX_VALUE_LENGTH = 380;
const PROMPT_CORE_CHARS = 900;
const PROMPT_MAX_PER_CATEGORY = 6;

function getMemoryFilePath(): string {
  return path.resolve(getDataRoot(), 'long_term_memory.json');
}

function emptyMemory(): LongTermMemoryStore {
  return {
    identity: {},
    preferences: {},
    projects: {},
    relationships: {},
    wishes: {},
    notes: {},
  };
}

export function readLongTermMemory(): LongTermMemoryStore {
  const filePath = getMemoryFilePath();
  if (!fs.existsSync(filePath)) {
    const seeded = emptyMemory();
    seeded.projects.jarvis_core = {
      value: 'JARVIS Mark-LVII + morluto/rea + ICT 2022 + DexterLab SD Command Center',
      updatedUtc: new Date().toISOString(),
      source: 'system_seed',
    };
    seeded.preferences.risk_discipline = {
      value: 'Hard 1.00% max risk per trade; static-only RE unless isolated VM sandbox is verified',
      updatedUtc: new Date().toISOString(),
      source: 'system_seed',
    };
    fs.writeFileSync(filePath, JSON.stringify(seeded, null, 2), 'utf8');
    return seeded;
  }

  try {
    const raw = JSON.parse(fs.readFileSync(filePath, 'utf8')) as Partial<LongTermMemoryStore>;
    const normalized = emptyMemory();
    for (const cat of MEMORY_CATEGORIES) {
      if (raw[cat] && typeof raw[cat] === 'object') {
        normalized[cat] = raw[cat] as Record<string, MemoryEntry>;
      }
    }
    return normalized;
  } catch {
    return emptyMemory();
  }
}

export function writeLongTermMemory(store: LongTermMemoryStore): LongTermMemoryStore {
  const filePath = getMemoryFilePath();
  fs.writeFileSync(filePath, JSON.stringify(store, null, 2), 'utf8');
  return store;
}

export function normalizeMemoryKey(rawKey: string): string {
  return rawKey
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9_-]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 64) || 'entry';
}

export function rememberMemoryFact(params: {
  category: MemoryCategory;
  key: string;
  value: string;
  source?: string;
}): { store: LongTermMemoryStore; category: MemoryCategory; key: string; entry: MemoryEntry } {
  const category: MemoryCategory = MEMORY_CATEGORIES.includes(params.category) ? params.category : 'notes';
  const key = normalizeMemoryKey(params.key);
  const rawVal = params.value.trim();
  if (!rawVal) {
    throw new Error('Memory value cannot be empty.');
  }
  const value =
    rawVal.length > MAX_VALUE_LENGTH ? `${rawVal.slice(0, MAX_VALUE_LENGTH).trimEnd()}...` : rawVal;

  const store = readLongTermMemory();
  const entry: MemoryEntry = {
    value,
    updatedUtc: new Date().toISOString(),
    ...(params.source ? { source: params.source } : {}),
  };
  store[category][key] = entry;
  writeLongTermMemory(store);
  return { store, category, key, entry };
}

export function forgetMemoryFact(category: MemoryCategory, key: string): { removed: boolean; store: LongTermMemoryStore } {
  const store = readLongTermMemory();
  const normKey = normalizeMemoryKey(key);
  if (store[category] && normKey in store[category]) {
    delete store[category][normKey];
    writeLongTermMemory(store);
    return { removed: true, store };
  }
  return { removed: false, store };
}

export function searchLongTermMemory(query: string): Array<{
  category: MemoryCategory;
  key: string;
  value: string;
  updatedUtc: string;
}> {
  const store = readLongTermMemory();
  const q = query.trim().toLowerCase();
  const results: Array<{ category: MemoryCategory; key: string; value: string; updatedUtc: string }> = [];

  for (const cat of MEMORY_CATEGORIES) {
    for (const [key, entry] of Object.entries(store[cat])) {
      if (!q || key.toLowerCase().includes(q) || entry.value.toLowerCase().includes(q) || cat.includes(q)) {
        results.push({
          category: cat,
          key,
          value: entry.value,
          updatedUtc: entry.updatedUtc,
        });
      }
    }
  }
  return results.sort((a, b) => b.updatedUtc.localeCompare(a.updatedUtc));
}

export function formatMemoryForPrompt(query?: string, charLimit = PROMPT_CORE_CHARS): string {
  const store = readLongTermMemory();
  const lines: string[] = [];
  let charBudget = Math.max(200, charLimit);
  const qTokens = (query ?? '')
    .toLowerCase()
    .split(/[^a-z0-9_.-]+/)
    .filter((t) => t.length >= 2);

  const flat: Array<{ cat: MemoryCategory; key: string; entry: MemoryEntry; score: number }> = [];
  for (const cat of MEMORY_CATEGORIES) {
    const entries = Object.entries(store[cat])
      .sort((a, b) => b[1].updatedUtc.localeCompare(a[1].updatedUtc))
      .slice(0, PROMPT_MAX_PER_CATEGORY);
    for (const [k, v] of entries) {
      let score = 0;
      if (qTokens.length > 0) {
        const hay = `${cat} ${k} ${v.value}`.toLowerCase();
        for (const qt of qTokens) {
          if (hay.includes(qt)) score += 1;
        }
      }
      flat.push({ cat, key: k, entry: v, score });
    }
  }

  flat.sort((a, b) => b.score - a.score || b.entry.updatedUtc.localeCompare(a.entry.updatedUtc));

  for (const item of flat) {
    const line = `- [${item.cat}/${item.key}] ${item.entry.value}`;
    if (charBudget - line.length < 0) break;
    lines.push(line);
    charBudget -= line.length + 1;
  }
  return lines.join('\n') || 'None recorded yet.';
}
