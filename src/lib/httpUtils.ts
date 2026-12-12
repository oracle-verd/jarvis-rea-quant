export interface MinimalFetchResponse {
  ok: boolean;
  status: number;
  statusText?: string;
  headers?: { get(name: string): string | null };
  text(): Promise<string>;
}

/**
 * Safely parses JSON from fetch() responses, converting HTML error/gateway pages
 * (e.g. "<!doctype html>..." from 413/502/504 proxies or SPA fallbacks) into clear Errors.
 */
export async function parseJsonResponseSafe<T = Record<string, unknown>>(
  resp: MinimalFetchResponse,
  contextLabel = 'request',
): Promise<T> {
  const rawText = await resp.text();
  const trimmed = rawText.trim();
  const contentType = resp.headers?.get('content-type')?.toLowerCase() ?? '';
  const looksLikeHtml =
    contentType.includes('text/html') ||
    trimmed.startsWith('<!doctype') ||
    trimmed.startsWith('<!DOCTYPE') ||
    trimmed.startsWith('<html') ||
    trimmed.startsWith('<');

  if (looksLikeHtml) {
    const statusLabel = `${resp.status}${resp.statusText ? ` ${resp.statusText}` : ''}`.trim();
    if (resp.status === 413) {
      throw new Error(
        `Request payload too large (HTTP 413) for ${contextLabel}. Reduce captured image count or paste smaller screenshots.`,
      );
    }
    if (resp.status === 502 || resp.status === 503 || resp.status === 504) {
      throw new Error(
        `Upstream gateway returned HTML (${statusLabel}) during ${contextLabel} — likely a transient model spike or request timeout. Retry in a few seconds.`,
      );
    }
    throw new Error(
      `Server returned HTML (${statusLabel || 'unexpected page'}) instead of JSON for ${contextLabel}. Please refresh or retry.`,
    );
  }

  if (!trimmed) {
    if (!resp.ok) {
      throw new Error(`Empty response (HTTP ${resp.status}) during ${contextLabel}.`);
    }
    return {} as T;
  }

  try {
    return JSON.parse(trimmed) as T;
  } catch {
    throw new Error(
      `Malformed JSON response (HTTP ${resp.status}) during ${contextLabel}: ${trimmed.slice(0, 120)}`,
    );
  }
}

export function compactFramesPayload<
  T extends { timeframe: string; dataBase64: string; mimeType?: string },
>(frames: T[], maxFrames = 8, maxTotalBase64Chars = 8_500_000): T[] {
  const byTf = new Map<string, T>();
  for (const frame of frames) {
    byTf.set(frame.timeframe, frame);
  }
  const deduped = Array.from(byTf.values()).slice(-maxFrames);

  let total = deduped.reduce((sum, f) => sum + (f.dataBase64?.length ?? 0), 0);
  if (total <= maxTotalBase64Chars) {
    return deduped;
  }

  // Prefer keeping critical LTF execution & HTF context frames (1M, 5M, 15M, 1H, 4H, Daily)
  const priority = ['5M', '1M', '15M', '1H', '4H', 'Daily', 'Weekly', 'Monthly'];
  const sortedByPriority = [...deduped].sort((a, b) => {
    const ai = priority.indexOf(a.timeframe);
    const bi = priority.indexOf(b.timeframe);
    return (ai === -1 ? 99 : ai) - (bi === -1 ? 99 : bi);
  });

  const kept: T[] = [];
  total = 0;
  for (const frame of sortedByPriority) {
    const len = frame.dataBase64?.length ?? 0;
    if (kept.length === 0 || total + len <= maxTotalBase64Chars) {
      kept.push(frame);
      total += len;
    }
  }
  return kept;
}
