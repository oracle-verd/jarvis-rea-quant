export interface UiTreeNode {
  ref: string;
  role: string;
  label: string;
  value?: string;
  checked?: boolean;
  disabled?: boolean;
  testId?: string;
  elementId?: string;
  /** Normalized viewport bounding box [x1, y1, x2, y2] in 0..1000 coordinate space (UI-TARS scale) */
  bboxNorm: [number, number, number, number];
}

export interface UiTableSnapshot {
  caption: string;
  headers: string[];
  rows: string[][];
}

export interface UiTarsActionRequest {
  requestId?: string;
  action: 'click' | 'fill' | 'select' | 'scroll' | 'focus' | 'press_key';
  ref?: string;
  label?: string;
  testId?: string;
  /** Normalized 0..1000 viewport point [x, y] */
  coordinate?: [number, number];
  value?: string;
  deltaY?: number;
}

export interface UiTarsActionOutcome {
  ok: boolean;
  action: string;
  matchedRef?: string;
  matchedLabel?: string;
  detail: string;
}

export function normalizeBboxTo1000(
  rect: { left: number; top: number; right: number; bottom: number },
  viewportWidth: number,
  viewportHeight: number,
): [number, number, number, number] {
  const vw = Math.max(1, viewportWidth);
  const vh = Math.max(1, viewportHeight);
  const clamp = (n: number) => Math.max(0, Math.min(1000, Math.round(n)));
  return [
    clamp((rect.left / vw) * 1000),
    clamp((rect.top / vh) * 1000),
    clamp((rect.right / vw) * 1000),
    clamp((rect.bottom / vh) * 1000),
  ];
}

export function denormalize1000Point(
  coord: [number, number],
  viewportWidth: number,
  viewportHeight: number,
): { x: number; y: number } {
  const cx = Math.max(0, Math.min(1000, Number(coord[0]) || 0));
  const cy = Math.max(0, Math.min(1000, Number(coord[1]) || 0));
  return {
    x: Math.round((cx / 1000) * Math.max(1, viewportWidth)),
    y: Math.round((cy / 1000) * Math.max(1, viewportHeight)),
  };
}

function cleanLabel(text: string | null | undefined, maxLen = 64): string {
  return (text ?? '').replace(/\s+/g, ' ').trim().slice(0, maxLen);
}

function inferRole(el: Element): string {
  const explicit = el.getAttribute('role');
  if (explicit) return explicit.toLowerCase();
  const tag = el.tagName.toLowerCase();
  if (tag === 'a') return 'link';
  if (tag === 'select') return 'combobox';
  if (tag === 'textarea') return 'textbox';
  if (tag === 'input') {
    const t = (el as HTMLInputElement).type.toLowerCase();
    if (t === 'checkbox') return 'checkbox';
    if (t === 'radio') return 'radio';
    if (t === 'submit' || t === 'button') return 'button';
    return 'textbox';
  }
  return tag;
}

function findAssociatedLabel(el: Element): string {
  const aria = el.getAttribute('aria-label');
  if (aria) return cleanLabel(aria);
  const id = el.getAttribute('id');
  if (id && typeof document !== 'undefined') {
    const lbl = document.querySelector(`label[for="${CSS.escape(id)}"]`);
    if (lbl) {
      const txt = cleanLabel(lbl.textContent);
      if (txt) return txt;
    }
  }
  const parentLabel = el.closest('label');
  if (parentLabel) {
    const cloneTxt = cleanLabel(parentLabel.textContent);
    if (cloneTxt) return cloneTxt;
  }
  const placeholder = el.getAttribute('placeholder');
  if (placeholder) return cleanLabel(placeholder);
  const title = el.getAttribute('title');
  if (title) return cleanLabel(title);
  return cleanLabel(el.textContent);
}

/**
 * Sylinko/Everywhere-inspired deep Accessibility Context Tree collector:
 * Indexes visible interactive controls across the full DOM (sidebar + header + active module)
 * and visible data tables with normalized UI-TARS 0..1000 bounding boxes.
 */
export function collectAccessibilityTree(maxNodes = 48): {
  nodes: UiTreeNode[];
  tables: UiTableSnapshot[];
} {
  if (typeof document === 'undefined' || typeof window === 'undefined') {
    return { nodes: [], tables: [] };
  }

  const vw = window.innerWidth || 1440;
  const vh = window.innerHeight || 900;
  const selectors =
    'a[href], button, input, select, textarea, [role="button"], [role="tab"], [role="switch"]';
  const candidates = Array.from(document.querySelectorAll(selectors));

  const nodes: UiTreeNode[] = [];
  let seq = 1;

  for (const el of candidates) {
    if (nodes.length >= maxNodes) break;
    const htmlEl = el as HTMLElement;
    const rect = htmlEl.getBoundingClientRect();
    if (rect.width < 6 || rect.height < 6) continue;
    if (rect.bottom < 0 || rect.top > vh + 120) continue;

    const style = window.getComputedStyle(htmlEl);
    if (style.display === 'none' || style.visibility === 'hidden' || style.opacity === '0') {
      continue;
    }

    const label = findAssociatedLabel(el) || cleanLabel(el.getAttribute('data-testid')) || cleanLabel(el.id);
    if (!label) continue;

    const ref = `e${seq++}`;
    el.setAttribute('data-jarvis-ref', ref);

    const node: UiTreeNode = {
      ref,
      role: inferRole(el),
      label,
      bboxNorm: normalizeBboxTo1000(rect, vw, vh),
    };

    const testId = el.getAttribute('data-testid');
    if (testId) node.testId = testId;
    if (el.id) node.elementId = el.id;

    if (el instanceof HTMLInputElement) {
      if (el.type === 'checkbox' || el.type === 'radio') {
        node.checked = el.checked;
      } else if (el.type !== 'password') {
        node.value = cleanLabel(el.value, 60);
      }
      if (el.disabled) node.disabled = true;
    } else if (el instanceof HTMLSelectElement || el instanceof HTMLTextAreaElement) {
      node.value = cleanLabel(el.value, 60);
      if (el.disabled) node.disabled = true;
    } else if (el instanceof HTMLButtonElement && el.disabled) {
      node.disabled = true;
    }

    nodes.push(node);
  }

  const tables: UiTableSnapshot[] = [];
  const tableEls = Array.from(document.querySelectorAll('main table')).slice(0, 3);
  for (const table of tableEls) {
    const rect = table.getBoundingClientRect();
    if (rect.width < 20 || rect.height < 20) continue;
    const captionEl = table.querySelector('caption');
    const headingAbove = table.closest('section, div')?.querySelector('h2, h3, h4');
    const caption = cleanLabel(captionEl?.textContent || headingAbove?.textContent || 'Data Table', 50);
    const headers = Array.from(table.querySelectorAll('thead th'))
      .map((th) => cleanLabel(th.textContent, 24))
      .filter(Boolean)
      .slice(0, 8);
    const rows = Array.from(table.querySelectorAll('tbody tr'))
      .slice(0, 5)
      .map((tr) =>
        Array.from(tr.querySelectorAll('td'))
          .slice(0, 8)
          .map((td) => cleanLabel(td.textContent, 28)),
      )
      .filter((r) => r.length > 0);
    if (headers.length > 0 || rows.length > 0) {
      tables.push({ caption, headers, rows });
    }
  }

  return { nodes, tables };
}

function setReactElementValue(
  el: HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement,
  nextValue: string,
): void {
  const proto =
    el instanceof HTMLSelectElement
      ? HTMLSelectElement.prototype
      : el instanceof HTMLTextAreaElement
        ? HTMLTextAreaElement.prototype
        : HTMLInputElement.prototype;
  const descriptor = Object.getOwnPropertyDescriptor(proto, 'value');
  if (descriptor?.set) {
    descriptor.set.call(el, nextValue);
  } else {
    el.value = nextValue;
  }
  el.dispatchEvent(new Event('input', { bubbles: true }));
  el.dispatchEvent(new Event('change', { bubbles: true }));
}

function resolveTargetElement(req: UiTarsActionRequest): Element | null {
  if (typeof document === 'undefined' || typeof window === 'undefined') return null;

  if (req.ref) {
    const byRef = document.querySelector(`[data-jarvis-ref="${CSS.escape(req.ref)}"]`);
    if (byRef) return byRef;
  }
  if (req.testId) {
    const byTestId = document.querySelector(`[data-testid="${CSS.escape(req.testId)}"]`);
    if (byTestId) return byTestId;
  }
  if (req.label) {
    const targetLower = req.label.trim().toLowerCase();
    const candidates = Array.from(
      document.querySelectorAll('button, a[href], input, select, textarea, [role="button"], [role="tab"]'),
    );
    const exact = candidates.find((el) => findAssociatedLabel(el).toLowerCase() === targetLower);
    if (exact) return exact;
    const partial = candidates.find((el) => findAssociatedLabel(el).toLowerCase().includes(targetLower));
    if (partial) return partial;
  }
  if (Array.isArray(req.coordinate) && req.coordinate.length === 2) {
    const { x, y } = denormalize1000Point(req.coordinate, window.innerWidth, window.innerHeight);
    return document.elementFromPoint(x, y);
  }
  return null;
}

export async function executeUiTarsAction(req: UiTarsActionRequest): Promise<UiTarsActionOutcome> {
  if (typeof document === 'undefined' || typeof window === 'undefined') {
    return { ok: false, action: req.action, detail: 'DOM unavailable outside browser.' };
  }

  if (req.action === 'scroll') {
    const dy = Number.isFinite(req.deltaY) ? Number(req.deltaY) : 360;
    window.scrollBy({ top: dy, behavior: 'smooth' });
    await new Promise((r) => window.setTimeout(r, 180));
    return { ok: true, action: 'scroll', detail: `Scrolled viewport by ${dy}px.` };
  }

  const el = resolveTargetElement(req);
  if (!el) {
    return {
      ok: false,
      action: req.action,
      detail: `Target UI control not found (ref=${req.ref ?? 'n/a'}, label=${req.label ?? 'n/a'}, testId=${req.testId ?? 'n/a'}).`,
    };
  }

  const matchedRef = el.getAttribute('data-jarvis-ref') ?? undefined;
  const matchedLabel = findAssociatedLabel(el) || cleanLabel(el.tagName);
  const htmlEl = el as HTMLElement;
  htmlEl.scrollIntoView({ block: 'center', behavior: 'auto' });

  if (req.action === 'focus') {
    htmlEl.focus();
    return { ok: true, action: 'focus', matchedRef, matchedLabel, detail: `Focused '${matchedLabel}'.` };
  }

  if (req.action === 'fill') {
    const val = String(req.value ?? '');
    if (el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement) {
      htmlEl.focus();
      setReactElementValue(el, val);
      await new Promise((r) => window.setTimeout(r, 140));
      return {
        ok: true,
        action: 'fill',
        matchedRef,
        matchedLabel,
        detail: `Set '${matchedLabel}' to '${val}'.`,
      };
    }
    return {
      ok: false,
      action: 'fill',
      matchedRef,
      matchedLabel,
      detail: `Element '${matchedLabel}' is not a text input.`,
    };
  }

  if (req.action === 'select') {
    const val = String(req.value ?? '');
    if (el instanceof HTMLSelectElement) {
      const opt = Array.from(el.options).find(
        (o) =>
          o.value.toLowerCase() === val.toLowerCase() ||
          o.textContent?.toLowerCase().includes(val.toLowerCase()),
      );
      if (!opt) {
        return {
          ok: false,
          action: 'select',
          matchedRef,
          matchedLabel,
          detail: `Option '${val}' not found in '${matchedLabel}'.`,
        };
      }
      setReactElementValue(el, opt.value);
      await new Promise((r) => window.setTimeout(r, 140));
      return {
        ok: true,
        action: 'select',
        matchedRef,
        matchedLabel,
        detail: `Selected '${opt.textContent}' on '${matchedLabel}'.`,
      };
    }
    return {
      ok: false,
      action: 'select',
      matchedRef,
      matchedLabel,
      detail: `Element '${matchedLabel}' is not a <select> dropdown.`,
    };
  }

  if (req.action === 'press_key') {
    const key = String(req.value ?? 'Enter');
    htmlEl.focus();
    htmlEl.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true }));
    htmlEl.dispatchEvent(new KeyboardEvent('keyup', { key, bubbles: true }));
    if (key === 'Enter') {
      const form = htmlEl.closest('form');
      if (form) {
        form.requestSubmit();
      }
    }
    await new Promise((r) => window.setTimeout(r, 180));
    return { ok: true, action: 'press_key', matchedRef, matchedLabel, detail: `Pressed '${key}' on '${matchedLabel}'.` };
  }

  // Default: click
  htmlEl.click();
  await new Promise((r) => window.setTimeout(r, 180));
  return {
    ok: true,
    action: 'click',
    matchedRef,
    matchedLabel,
    detail: `Clicked '${matchedLabel}'${matchedRef ? ` [${matchedRef}]` : ''}.`,
  };
}
