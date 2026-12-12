import {
  evaluateMacroBlackout,
  type MacroBlackoutAssessment,
  type MacroCalendarEvent,
  normalizeFaireconomyCalendar,
} from '../src/lib/macroCalendar.ts';

export interface MacroCalendarFeedSnapshot {
  ok: boolean;
  source: 'forexfactory_live' | 'unavailable';
  fetchedAtUtc: string;
  events: MacroCalendarEvent[];
  upcomingHighImpact: MacroCalendarEvent[];
  error?: string;
}

const MACRO_CACHE_TTL_MS = 15 * 60_000;
let cachedFeed: { expiresAt: number; value: MacroCalendarFeedSnapshot } | null = null;
let inFlightFetch: Promise<MacroCalendarFeedSnapshot> | null = null;

async function fetchFaireconomyFeedUrl(url: string): Promise<MacroCalendarEvent[]> {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 7000);
  try {
    const resp = await fetch(url, {
      signal: ctrl.signal,
      headers: {
        'User-Agent': 'JARVIS-MarkLVII/1.0',
        Accept: 'application/json',
      },
    });
    if (!resp.ok) {
      throw new Error(`Calendar HTTP ${resp.status}`);
    }
    const raw = (await resp.json()) as unknown;
    if (!Array.isArray(raw)) {
      throw new Error('Unexpected calendar JSON format.');
    }
    return normalizeFaireconomyCalendar(raw);
  } finally {
    clearTimeout(timer);
  }
}

export async function fetchMacroCalendarSnapshot(options?: {
  forceRefresh?: boolean;
}): Promise<MacroCalendarFeedSnapshot> {
  const now = Date.now();
  if (!options?.forceRefresh && cachedFeed && cachedFeed.expiresAt > now) {
    return cachedFeed.value;
  }
  if (inFlightFetch && !options?.forceRefresh) {
    return inFlightFetch;
  }

  inFlightFetch = (async (): Promise<MacroCalendarFeedSnapshot> => {
    try {
      const [thisWeek, nextWeek] = await Promise.all([
        fetchFaireconomyFeedUrl('https://nfs.faireconomy.media/ff_calendar_thisweek.json'),
        fetchFaireconomyFeedUrl('https://nfs.faireconomy.media/ff_calendar_nextweek.json').catch(
          () => [] as MacroCalendarEvent[],
        ),
      ]);

      const mergedByKey = new Map<string, MacroCalendarEvent>();
      for (const ev of [...thisWeek, ...nextWeek]) {
        const key = `${ev.currency}|${ev.epochMs}|${ev.title}`;
        if (!mergedByKey.has(key)) mergedByKey.set(key, ev);
      }

      const events = Array.from(mergedByKey.values()).sort((a, b) => a.epochMs - b.epochMs);
      const upcomingHighImpact = events
        .filter((e) => e.impact === 'HIGH' && e.epochMs >= now - 20 * 60_000)
        .slice(0, 20);

      const snapshot: MacroCalendarFeedSnapshot = {
        ok: true,
        source: 'forexfactory_live',
        fetchedAtUtc: new Date(now).toISOString(),
        events,
        upcomingHighImpact,
      };
      cachedFeed = { expiresAt: now + MACRO_CACHE_TTL_MS, value: snapshot };
      return snapshot;
    } catch (err) {
      const errorMsg =
        err instanceof Error ? err.message : 'Live economic calendar feed unavailable.';
      if (cachedFeed?.value.ok) {
        return {
          ...cachedFeed.value,
          error: `Serving cached calendar (${errorMsg})`,
        };
      }
      return {
        ok: false,
        source: 'unavailable',
        fetchedAtUtc: new Date(now).toISOString(),
        events: [],
        upcomingHighImpact: [],
        error: errorMsg,
      };
    } finally {
      inFlightFetch = null;
    }
  })();

  return inFlightFetch;
}

export async function getMacroBlackoutForSymbol(
  symbol: string,
  options?: { forceRefresh?: boolean; nowMs?: number },
): Promise<{
  feed: MacroCalendarFeedSnapshot;
  assessment: MacroBlackoutAssessment;
}> {
  const feed = await fetchMacroCalendarSnapshot({ forceRefresh: options?.forceRefresh });
  const assessment = evaluateMacroBlackout({
    events: feed.events,
    symbol,
    nowMs: options?.nowMs,
  });
  return { feed, assessment };
}

export async function getMacroBlackoutsForSymbols(
  symbols: string[],
  options?: { forceRefresh?: boolean; nowMs?: number },
): Promise<{
  feed: MacroCalendarFeedSnapshot;
  assessmentsBySymbol: Record<string, MacroBlackoutAssessment>;
}> {
  const feed = await fetchMacroCalendarSnapshot({ forceRefresh: options?.forceRefresh });
  const assessmentsBySymbol: Record<string, MacroBlackoutAssessment> = {};
  for (const sym of symbols) {
    assessmentsBySymbol[sym] = evaluateMacroBlackout({
      events: feed.events,
      symbol: sym,
      nowMs: options?.nowMs,
    });
  }
  return { feed, assessmentsBySymbol };
}
