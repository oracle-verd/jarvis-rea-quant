import { domToJpeg } from 'modern-screenshot';
import {
  type Candle,
  type IctSetupAnalysis,
  type TimeframeIctDossier,
} from './ictDexter.ts';
import {
  collectAccessibilityTree,
  type UiTableSnapshot,
  type UiTreeNode,
} from './uiTarsExecutor.ts';

export interface OpenPositionDigest {
  symbol: string;
  direction: 'BULLISH' | 'BEARISH';
  entryPrice: number;
  stopLoss: number;
  tp1: number;
  tp2: number;
  unrealizedR: number;
}

export interface FullAppUiContext {
  capturedAtIso: string;
  activeSection: string;
  activeMode: string;
  nyTime: string;
  killzone: string;
  sandboxVerified: boolean;
  maxRiskPct: number;
  workspaceName: string;
  equityUsd: number | null;
  availableCapitalUsd: number | null;
  openPositionsCount: number;
  openPositions: OpenPositionDigest[];
  journalTradesCount: number;
  journalWinRatePct: number;
  journalExpectancyR: number;
  artifactsCount: number;
  reportsCount: number;
  autonomousCycles: number;
  latestBacktestSummary: string | null;
  ictDesk: {
    symbol: string;
    correlatedSymbol: string;
    timeframe: string;
    lastPrice: number | null;
    liveQuoteMid: number | null;
    chartLoaded: boolean;
    framesCaptured: string[];
    fiveMinCandlesCount: number;
    fiveMinSource: string;
    quantBias: string | null;
    quantScore: number | null;
    fvgSummary: string | null;
    sdLevels: { sd1?: number; sd2?: number; sd4?: number } | null;
    reportExcerpt: string | null;
  } | null;
  visibleDomHeadings: string[];
  visibleAlerts: string[];
  visibleControls: string[];
  uiTree?: UiTreeNode[];
  visibleTables?: UiTableSnapshot[];
  realChartPixelsReady?: boolean;
}

export function buildFullAppUiContext(params: {
  activeSection: string;
  activeMode: string;
  nyTime: string;
  killzone: string;
  sandboxVerified: boolean;
  maxRiskPct: number;
  workspaceName: string;
  equityUsd?: number | null;
  availableCapitalUsd?: number | null;
  openPositions?: OpenPositionDigest[];
  journalTradesCount: number;
  journalWinRatePct: number;
  journalExpectancyR: number;
  artifactsCount: number;
  reportsCount: number;
  autonomousCycles?: number;
  latestBacktestSummary?: string | null;
  ictDesk?: FullAppUiContext['ictDesk'];
  domSnapshot?: {
    headings: string[];
    alerts: string[];
    controls: string[];
  };
  uiTree?: UiTreeNode[];
  visibleTables?: UiTableSnapshot[];
  realChartPixelsReady?: boolean;
}): FullAppUiContext {
  const openPositions = (params.openPositions ?? []).slice(0, 6);
  return {
    capturedAtIso: new Date().toISOString(),
    activeSection: params.activeSection,
    activeMode: params.activeMode,
    nyTime: params.nyTime,
    killzone: params.killzone,
    sandboxVerified: params.sandboxVerified,
    maxRiskPct: params.maxRiskPct,
    workspaceName: params.workspaceName,
    equityUsd: params.equityUsd ?? null,
    availableCapitalUsd: params.availableCapitalUsd ?? null,
    openPositionsCount: params.openPositions?.length ?? 0,
    openPositions,
    journalTradesCount: params.journalTradesCount,
    journalWinRatePct: params.journalWinRatePct,
    journalExpectancyR: params.journalExpectancyR,
    artifactsCount: params.artifactsCount,
    reportsCount: params.reportsCount,
    autonomousCycles: params.autonomousCycles ?? 0,
    latestBacktestSummary: params.latestBacktestSummary ?? null,
    ictDesk: params.ictDesk ?? null,
    visibleDomHeadings: params.domSnapshot?.headings.slice(0, 10) ?? [],
    visibleAlerts: params.domSnapshot?.alerts.slice(0, 6) ?? [],
    visibleControls: params.domSnapshot?.controls.slice(0, 14) ?? [],
    uiTree: params.uiTree?.slice(0, 48),
    visibleTables: params.visibleTables?.slice(0, 3),
    realChartPixelsReady: params.realChartPixelsReady,
  };
}

export function formatAppContextForPrompt(ctx: FullAppUiContext): string {
  const lines: string[] = [
    `[FULL APP STATE] Page=${ctx.activeSection.toUpperCase()} | Mode=${ctx.activeMode} | NY=${ctx.nyTime} (${ctx.killzone}) | Sandbox=${ctx.sandboxVerified ? 'VERIFIED' : 'LOCKED'} | RiskCap=${ctx.maxRiskPct}%`,
    `Workspace=${ctx.workspaceName}${ctx.equityUsd !== null ? ` | Equity=$${ctx.equityUsd.toLocaleString()}` : ''}${ctx.availableCapitalUsd !== null ? ` | Free=$${ctx.availableCapitalUsd.toLocaleString()}` : ''} | OpenPositions=${ctx.openPositionsCount} | JournalTrades=${ctx.journalTradesCount} (WR=${ctx.journalWinRatePct}%, Exp=${ctx.journalExpectancyR}R) | RE-Artifacts=${ctx.artifactsCount} | Reports=${ctx.reportsCount} | AutoCycles=${ctx.autonomousCycles}`,
  ];

  if (ctx.openPositions.length > 0) {
    lines.push(
      `Open Paper Positions: ${ctx.openPositions
        .map(
          (p) =>
            `${p.symbol} ${p.direction} Entry=${p.entryPrice} SL=${p.stopLoss} TP1=${p.tp1} (${p.unrealizedR >= 0 ? '+' : ''}${p.unrealizedR}R)`,
        )
        .join(' ; ')}`,
    );
  }

  if (ctx.latestBacktestSummary) {
    lines.push(`Latest Backtest: ${ctx.latestBacktestSummary}`);
  }

  if (ctx.ictDesk) {
    const d = ctx.ictDesk;
    lines.push(
      `[LOADED CHART DESK] Symbol=${d.symbol} (SMT=${d.correlatedSymbol}) | ActiveTF=${d.timeframe} | ChartVerified=${d.chartLoaded ? 'YES' : 'NO'} | RealChartPixels=${ctx.realChartPixelsReady ? 'STREAMED' : 'LIVE-FEED'} | Price=${d.lastPrice ?? d.liveQuoteMid ?? 'pending'} | WSQuote=${d.liveQuoteMid ?? 'n/a'} | 5M=${d.fiveMinSource}(${d.fiveMinCandlesCount} bars) | Stack=[${d.framesCaptured.join('->') || 'none'}]`,
    );
    if (d.quantBias || d.fvgSummary || d.sdLevels) {
      lines.push(
        `Quant/SD: Bias=${d.quantBias ?? 'n/a'} Score=${d.quantScore ?? 'n/a'}/10 | ${d.fvgSummary ?? 'No FVG'} | SD=[-1:${d.sdLevels?.sd1 ?? 'n/a'}, -2:${d.sdLevels?.sd2 ?? 'n/a'}, -4:${d.sdLevels?.sd4 ?? 'n/a'}]`,
      );
    }
    if (d.reportExcerpt) {
      lines.push(`Latest 10-Section Report Excerpt: ${d.reportExcerpt}`);
    }
  }

  if (ctx.visibleDomHeadings.length > 0) {
    lines.push(`Visible UI Sections: ${ctx.visibleDomHeadings.join(' | ')}`);
  }
  if (ctx.visibleAlerts.length > 0) {
    lines.push(`Visible UI Alerts/Notices: ${ctx.visibleAlerts.join(' | ')}`);
  }
  if (ctx.visibleTables && ctx.visibleTables.length > 0) {
    for (const tbl of ctx.visibleTables.slice(0, 2)) {
      lines.push(
        `[TABLE ${tbl.caption}] ${tbl.headers.join(' | ')} :: ${tbl.rows
          .slice(0, 3)
          .map((r) => r.join(' / '))
          .join(' ;; ')}`,
      );
    }
  }
  if (ctx.uiTree && ctx.uiTree.length > 0) {
    const treeSummary = ctx.uiTree
      .slice(0, 28)
      .map(
        (n) =>
          `[${n.ref}] ${n.role} "${n.label}"${n.value ? ` val="${n.value}"` : ''}${n.checked !== undefined ? ` chk=${n.checked}` : ''} @(${n.bboxNorm.join(',')})`,
      )
      .join(' | ');
    lines.push(`[UI ACCESSIBILITY TREE] ${treeSummary}`);
  }
  return lines.join('\n');
}

export function collectVisibleDomSnapshot(): {
  headings: string[];
  alerts: string[];
  controls: string[];
  uiTree: UiTreeNode[];
  visibleTables: UiTableSnapshot[];
} {
  if (typeof document === 'undefined') {
    return { headings: [], alerts: [], controls: [], uiTree: [], visibleTables: [] };
  }

  const cleanText = (el: Element | null) =>
    (el?.textContent ?? '').replace(/\s+/g, ' ').trim().slice(0, 90);

  const headings = Array.from(document.querySelectorAll('main h1, main h2, main h3'))
    .map(cleanText)
    .filter((t, i, arr) => t.length > 2 && arr.indexOf(t) === i)
    .slice(0, 12);

  const alerts = Array.from(document.querySelectorAll('main [role="alert"], main [role="status"]'))
    .map(cleanText)
    .filter((t, i, arr) => t.length > 2 && arr.indexOf(t) === i)
    .slice(0, 6);

  const controls = Array.from(document.querySelectorAll('main button'))
    .map(cleanText)
    .filter((t, i, arr) => t.length > 1 && t.length <= 42 && arr.indexOf(t) === i)
    .slice(0, 16);

  const { nodes: uiTree, tables: visibleTables } = collectAccessibilityTree(42);

  return { headings, alerts, controls, uiTree, visibleTables };
}

export function computeUiContextFingerprint(ctx: FullAppUiContext): string {
  return JSON.stringify({
    s: ctx.activeSection,
    m: ctx.activeMode,
    sb: ctx.sandboxVerified,
    op: ctx.openPositionsCount,
    jt: ctx.journalTradesCount,
    ac: ctx.autonomousCycles,
    sym: ctx.ictDesk?.symbol ?? '',
    tf: ctx.ictDesk?.timeframe ?? '',
    cl: ctx.ictDesk?.chartLoaded ?? false,
    px: ctx.ictDesk?.lastPrice ?? ctx.ictDesk?.liveQuoteMid ?? null,
    fc: ctx.ictDesk?.framesCaptured ?? [],
    al: ctx.visibleAlerts,
    ut: ctx.uiTree?.length ?? 0,
    rc: Boolean(ctx.realChartPixelsReady),
  });
}

function loadImageElement(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('Failed to decode vision image layer.'));
    img.src = src;
  });
}

/**
 * Full-App Live DOM + Real Loaded Chart Composite Capture:
 * 1. Captures real pixels of the live React HUD DOM via modern-screenshot (`domToJpeg`),
 *    skipping cross-origin iframes cleanly so browser security never taints the capture.
 * 2. When a real server-rendered TradingView/Weltrade chart PNG (`chartPixelDataUrl`) is available,
 *    renders a synchronized side-by-side composite (Left: Real Chart Terminal Pixels, Right: Live HUD DOM Screenshot)
 *    so JARVIS sees BOTH the genuine embedded chart candles and the live application interface!
 */
export async function captureFullAppLiveScreenshot(params: {
  ctx: FullAppUiContext;
  candles: Candle[];
  dossier?: TimeframeIctDossier | null;
  analysis?: IctSetupAnalysis | null;
  liveQuote?: { ok?: boolean; mid?: number; bid?: number; ask?: number } | null;
  chartPixelDataUrl?: string | null;
}): Promise<{
  mimeType: string;
  dataBase64: string;
  previewUrl: string;
  mode: 'real_dom_and_chart' | 'real_dom' | 'canvas_fallback';
} | null> {
  if (typeof document === 'undefined') return null;

  let domDataUrl: string | null = null;
  try {
    const targetNode = document.getElementById('root') ?? document.body;
    domDataUrl = await domToJpeg(targetNode, {
      quality: 0.78,
      scale: 0.72,
      backgroundColor: '#0E1310',
      filter: (node) => {
        if (!(node instanceof Element)) return true;
        // Skip cross-origin chart iframes & live video tracks so DOM capture stays fast & taint-free
        if (node.tagName === 'IFRAME' || node.tagName === 'VIDEO') return false;
        if (node.getAttribute('data-vision-ignore') === 'true') return false;
        return true;
      },
    });
  } catch {
    domDataUrl = null;
  }

  // Case A: Both real headless chart pixels AND real DOM screenshot exist -> crisp side-by-side 1440x760 view
  if (domDataUrl && params.chartPixelDataUrl) {
    try {
      const [domImg, chartImg] = await Promise.all([
        loadImageElement(domDataUrl),
        loadImageElement(params.chartPixelDataUrl),
      ]);
      const canvas = document.createElement('canvas');
      canvas.width = 1440;
      canvas.height = 760;
      const g = canvas.getContext('2d');
      if (g) {
        g.fillStyle = '#070b12';
        g.fillRect(0, 0, canvas.width, canvas.height);

        g.fillStyle = '#0d1421';
        g.fillRect(0, 0, canvas.width, 40);
        g.fillStyle = '#5DBE8A';
        g.font = 'bold 13px monospace';
        g.fillText(
          `JARVIS FULL VISIBILITY STREAM · REAL CHART (${params.ctx.ictDesk?.symbol ?? 'CHART'} ${params.ctx.ictDesk?.timeframe ?? ''}) + LIVE HUD DOM (${params.ctx.activeSection.toUpperCase()})`,
          16,
          25,
        );

        // Left: Real Chart Terminal Pixels (760px wide)
        g.drawImage(chartImg, 12, 48, 760, 696);
        // Right: Live HUD DOM Pixels cropped cleanly to upper viewport ratio
        const domSrcH = Math.min(domImg.height, Math.round(domImg.width * (696 / 644)));
        g.drawImage(domImg, 0, 0, domImg.width, domSrcH, 784, 48, 644, 696);

        const outUrl = canvas.toDataURL('image/jpeg', 0.82);
        const comma = outUrl.indexOf(',');
        if (comma > 0) {
          return {
            mimeType: 'image/jpeg',
            dataBase64: outUrl.slice(comma + 1),
            previewUrl: outUrl,
            mode: 'real_dom_and_chart',
          };
        }
      }
    } catch {
      // Fall through cleanly
    }
  }

  // Case B: Real DOM screenshot captured cleanly -> frame into landscape 1280x720 viewport crop so aspect ratio stays readable
  if (domDataUrl) {
    try {
      const domImg = await loadImageElement(domDataUrl);
      const canvas = document.createElement('canvas');
      canvas.width = 1280;
      canvas.height = 720;
      const g = canvas.getContext('2d');
      if (g) {
        g.fillStyle = '#070b12';
        g.fillRect(0, 0, canvas.width, canvas.height);
        const cropH = Math.min(domImg.height, Math.round(domImg.width * (720 / 1280)));
        g.drawImage(domImg, 0, 0, domImg.width, cropH, 0, 0, 1280, 720);
        const outUrl = canvas.toDataURL('image/jpeg', 0.84);
        const comma = outUrl.indexOf(',');
        if (comma > 0) {
          return {
            mimeType: 'image/jpeg',
            dataBase64: outUrl.slice(comma + 1),
            previewUrl: outUrl,
            mode: 'real_dom',
          };
        }
      }
    } catch {
      const comma = domDataUrl.indexOf(',');
      if (comma > 0) {
        return {
          mimeType: 'image/jpeg',
          dataBase64: domDataUrl.slice(comma + 1),
          previewUrl: domDataUrl,
          mode: 'real_dom',
        };
      }
    }
  }

  // Case C: Deterministic dual-pane canvas fallback
  const fallback = renderFullAppAndChartComposite(params);
  if (!fallback) return null;
  return {
    ...fallback,
    mode: 'canvas_fallback',
  };
}

/**
 * Sylinko/Everywhere + UI-TARS dual-pane composite renderer (1280x720 JPEG):
 * Left Pane (0..780px): Active asset candlestick delivery, FVG/OB zones, SD levels, verified WS price & timeframe stack.
 * Right Pane (780..1280px): Full-App HUD Accessibility Context Tree (mode, risk cap, equity, open positions, visible panels, alerts).
 */
export function renderFullAppAndChartComposite(params: {
  ctx: FullAppUiContext;
  candles: Candle[];
  dossier?: TimeframeIctDossier | null;
  analysis?: IctSetupAnalysis | null;
  liveQuote?: { ok?: boolean; mid?: number; bid?: number; ask?: number } | null;
}): { mimeType: string; dataBase64: string; previewUrl: string } | null {
  if (typeof document === 'undefined') return null;

  const width = 1280;
  const height = 720;
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const g = canvas.getContext('2d');
  if (!g) return null;

  const { ctx, candles, dossier, analysis, liveQuote } = params;

  g.fillStyle = '#070b12';
  g.fillRect(0, 0, width, height);

  g.fillStyle = '#0d1421';
  g.fillRect(0, 0, width, 54);
  g.strokeStyle = '#1e293b';
  g.lineWidth = 1;
  g.beginPath();
  g.moveTo(0, 54);
  g.lineTo(width, 54);
  g.stroke();

  g.fillStyle = '#00e5ff';
  g.font = 'bold 17px monospace';
  g.fillText('JARVIS MARK-LVII · FULL-APP & CHART VISION HUD', 18, 24);

  g.fillStyle = '#cbd5e1';
  g.font = '12px monospace';
  g.fillText(
    `PAGE=${ctx.activeSection.toUpperCase()}  |  MODE=${ctx.activeMode}  |  NY=${ctx.nyTime} (${ctx.killzone})  |  RISK CAP=${ctx.maxRiskPct}%  |  WS=${ctx.ictDesk?.symbol ?? 'N/A'}`,
    18,
    43,
  );

  const chartLeft = 20;
  const chartTop = 74;
  const chartW = 736;
  const chartH = 590;
  const chartRight = chartLeft + chartW;
  const chartBottom = chartTop + chartH;

  g.fillStyle = '#0a101b';
  g.fillRect(chartLeft, chartTop, chartW, chartH);
  g.strokeStyle = '#1e293b';
  g.strokeRect(chartLeft, chartTop, chartW, chartH);

  const sym = ctx.ictDesk?.symbol ?? 'NO ASSET';
  const tf = ctx.ictDesk?.timeframe ?? '5M';
  const verifiedBadge = ctx.ictDesk?.chartLoaded ? 'CHART VERIFIED LOADED' : 'CHART PENDING LOAD';

  g.fillStyle = ctx.ictDesk?.chartLoaded ? '#10b981' : '#f59e0b';
  g.font = 'bold 13px monospace';
  g.fillText(`${sym} (${tf}) — ${verifiedBadge}`, chartLeft + 14, chartTop + 24);

  const liveMid = liveQuote?.mid ?? ctx.ictDesk?.liveQuoteMid ?? ctx.ictDesk?.lastPrice;
  if (typeof liveMid === 'number' && Number.isFinite(liveMid)) {
    g.fillStyle = '#38bdf8';
    g.font = 'bold 14px monospace';
    g.fillText(
      `SPOT: ${liveMid}${liveQuote?.bid && liveQuote?.ask ? `  (Bid ${liveQuote.bid} / Ask ${liveQuote.ask})` : ''}`,
      chartLeft + 14,
      chartTop + 46,
    );
  }

  if (candles.length >= 2) {
    const plotL = chartLeft + 18;
    const plotR = chartRight - 105;
    const plotT = chartTop + 62;
    const plotB = chartBottom - 44;
    const plotH = Math.max(80, plotB - plotT);

    const visibleCandles = candles.slice(-55);
    const highs = visibleCandles.map((c) => c.high);
    const lows = visibleCandles.map((c) => c.low);
    const minP = Math.min(...lows);
    const maxP = Math.max(...highs);
    const pad = Math.max((maxP - minP) * 0.08, 1e-6);
    const lo = minP - pad;
    const hi = maxP + pad;
    const span = Math.max(hi - lo, 1e-9);
    const yOf = (p: number) => plotB - ((p - lo) / span) * plotH;

    g.strokeStyle = 'rgba(148,163,184,0.14)';
    g.font = '11px monospace';
    for (let i = 0; i <= 5; i++) {
      const p = lo + (span * i) / 5;
      const y = yOf(p);
      g.beginPath();
      g.moveTo(plotL, y);
      g.lineTo(plotR, y);
      g.stroke();
      g.fillStyle = '#94a3b8';
      g.fillText(p.toFixed(p < 20 ? 4 : 2), plotR + 8, y + 4);
    }

    const fvg =
      analysis?.activeFvg ??
      dossier?.bullishFvgs?.slice(-1)[0] ??
      dossier?.bearishFvgs?.slice(-1)[0] ??
      null;
    if (fvg && fvg.high >= lo && fvg.low <= hi) {
      const y1 = yOf(fvg.high);
      const y2 = yOf(fvg.low);
      g.fillStyle = fvg.direction === 'BULLISH' ? 'rgba(16,185,129,0.16)' : 'rgba(239,68,68,0.16)';
      g.fillRect(plotL, Math.min(y1, y2), plotR - plotL, Math.max(4, Math.abs(y2 - y1)));
      g.strokeStyle = '#22d3ee';
      g.setLineDash([5, 4]);
      g.beginPath();
      g.moveTo(plotL, yOf(fvg.consequentEncroachment));
      g.lineTo(plotR, yOf(fvg.consequentEncroachment));
      g.stroke();
      g.setLineDash([]);
    }

    const sd = analysis?.dexterlabSd;
    if (sd) {
      const sdLines = [
        { label: '-1.0 SD', price: sd.sdNeg1_0, color: '#38bdf8' },
        { label: '-2.0 SD', price: sd.sdNeg2_0, color: '#10b981' },
      ];
      for (const line of sdLines) {
        if (line.price >= lo && line.price <= hi) {
          const ly = yOf(line.price);
          g.strokeStyle = line.color;
          g.setLineDash([4, 4]);
          g.beginPath();
          g.moveTo(plotL, ly);
          g.lineTo(plotR, ly);
          g.stroke();
          g.setLineDash([]);
          g.fillStyle = line.color;
          g.fillText(`${line.label} ${line.price}`, plotR + 8, ly + 4);
        }
      }
    }

    const step = (plotR - plotL) / visibleCandles.length;
    const bodyW = Math.max(3, Math.min(12, step * 0.62));
    for (let i = 0; i < visibleCandles.length; i++) {
      const c = visibleCandles[i];
      const cx = plotL + i * step + step / 2;
      const bull = c.close >= c.open;
      g.strokeStyle = bull ? '#34d399' : '#f87171';
      g.lineWidth = 1.4;
      g.beginPath();
      g.moveTo(cx, yOf(c.high));
      g.lineTo(cx, yOf(c.low));
      g.stroke();

      const yO = yOf(c.open);
      const yC = yOf(c.close);
      g.fillStyle = bull ? '#10b981' : '#ef4444';
      g.fillRect(cx - bodyW / 2, Math.min(yO, yC), bodyW, Math.max(2, Math.abs(yC - yO)));
    }

    const lastC = visibleCandles[visibleCandles.length - 1];
    g.fillStyle = '#e2e8f0';
    g.font = '11px monospace';
    g.fillText(
      `Bars: ${visibleCandles.length} (${ctx.ictDesk?.fiveMinSource ?? 'live'})  |  Close: ${lastC.close}  |  Range: ${minP.toFixed(2)} - ${maxP.toFixed(2)}`,
      chartLeft + 14,
      chartBottom - 16,
    );
  } else {
    g.fillStyle = '#94a3b8';
    g.font = '14px monospace';
    g.fillText(
      ctx.activeSection === 'ict'
        ? `Awaiting OHLC bar series for ${sym}. Live terminal & WS telemetry monitored.`
        : `Currently viewing HUD Page: ${ctx.activeSection.toUpperCase()}`,
      chartLeft + 24,
      chartTop + 260,
    );
  }

  const panelX = 774;
  const panelY = 74;
  const panelW = 486;
  const panelH = 590;
  g.fillStyle = '#0d1421';
  g.fillRect(panelX, panelY, panelW, panelH);
  g.strokeStyle = '#1e293b';
  g.strokeRect(panelX, panelY, panelW, panelH);

  let rowY = panelY + 26;
  const drawRow = (label: string, color = '#cbd5e1', bold = false) => {
    if (rowY > panelY + panelH - 16) return;
    g.fillStyle = color;
    g.font = `${bold ? 'bold ' : ''}12px monospace`;
    g.fillText(label.slice(0, 58), panelX + 14, rowY);
    rowY += 20;
  };

  drawRow('FULL-APP ACCESSIBILITY CONTEXT TREE', '#00e5ff', true);
  drawRow(`Workspace: ${ctx.workspaceName}`, '#e2e8f0');
  drawRow(
    `Equity: $${ctx.equityUsd?.toLocaleString() ?? 'n/a'} | Free: $${ctx.availableCapitalUsd?.toLocaleString() ?? 'n/a'}`,
    '#10b981',
  );
  drawRow(
    `Journal: ${ctx.journalTradesCount} trades | WR ${ctx.journalWinRatePct}% | Exp ${ctx.journalExpectancyR}R`,
    '#cbd5e1',
  );
  drawRow(
    `RE-Lab: ${ctx.artifactsCount} artifacts | ${ctx.reportsCount} reports | Cycles ${ctx.autonomousCycles}`,
    '#cbd5e1',
  );
  rowY += 6;

  drawRow(`OPEN PAPER POSITIONS (${ctx.openPositionsCount})`, '#f59e0b', true);
  if (ctx.openPositions.length === 0) {
    drawRow('  None currently open.', '#64748b');
  } else {
    for (const pos of ctx.openPositions.slice(0, 4)) {
      drawRow(
        `  ${pos.symbol} ${pos.direction} @ ${pos.entryPrice} (${pos.unrealizedR >= 0 ? '+' : ''}${pos.unrealizedR}R)`,
        pos.unrealizedR >= 0 ? '#34d399' : '#f87171',
      );
    }
  }
  rowY += 6;

  if (ctx.ictDesk) {
    drawRow('ACTIVE ICT DESK STATE', '#38bdf8', true);
    drawRow(`  Pair: ${ctx.ictDesk.symbol} vs ${ctx.ictDesk.correlatedSymbol}`, '#cbd5e1');
    drawRow(`  TF Stack: ${ctx.ictDesk.framesCaptured.join('->') || 'none yet'}`, '#cbd5e1');
    if (ctx.ictDesk.quantBias) {
      drawRow(
        `  Quant: ${ctx.ictDesk.quantBias} (${ctx.ictDesk.quantScore ?? 0}/10)`,
        '#34d399',
      );
    }
    rowY += 6;
  }

  drawRow('VISIBLE DOM PANELS & INTERACTIVE REFS', '#00e5ff', true);
  for (const h of ctx.visibleDomHeadings.slice(0, 4)) {
    drawRow(`  • ${h}`, '#cbd5e1');
  }
  for (const n of (ctx.uiTree ?? []).slice(0, 5)) {
    drawRow(`  [${n.ref}] ${n.role}: ${n.label}`, '#94a3b8');
  }
  for (const a of ctx.visibleAlerts.slice(0, 3)) {
    drawRow(`  ! ${a}`, '#f59e0b');
  }

  const dataUrl = canvas.toDataURL('image/jpeg', 0.82);
  const comma = dataUrl.indexOf(',');
  if (comma < 0) return null;
  return {
    mimeType: 'image/jpeg',
    dataBase64: dataUrl.slice(comma + 1),
    previewUrl: dataUrl,
  };
}
