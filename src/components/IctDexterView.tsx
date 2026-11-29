import { ChangeEvent, useEffect, useMemo, useState } from 'react';
import { Calculator, ImagePlus, Trash2, TrendingDown, TrendingUp } from 'lucide-react';
import {
  Bias,
  Candle,
  IctSetupAnalysis,
  SAMPLE_EURUSD_BULLISH_CANDLES,
  SAMPLE_NQ_BEARISH_CANDLES,
} from '../lib/ictDexter';

interface UploadedFrame {
  id: string;
  timeframe: string;
  mimeType: string;
  dataBase64: string;
  previewUrl: string;
}

const TIMEFRAME_OPTIONS = ['Monthly', 'Weekly', 'Daily', '4H', '1H', '15M', '5M', '1M', '30S'];

export function IctDexterView() {
  const [symbol, setSymbol] = useState('NQ1!');
  const [timeframe, setTimeframe] = useState('5M');
  const [htfBias, setHtfBias] = useState<Bias>('BEARISH');
  const [candles, setCandles] = useState<Candle[]>(SAMPLE_NQ_BEARISH_CANDLES);
  const [anchorHighInput, setAnchorHighInput] = useState('21456.5');
  const [anchorLowInput, setAnchorLowInput] = useState('21380.0');
  const [slBufferInput, setSlBufferInput] = useState('0.5');

  const [analysis, setAnalysis] = useState<IctSetupAnalysis | null>(null);
  const [engineLoading, setEngineLoading] = useState(false);
  const [engineError, setEngineError] = useState<string | null>(null);

  // Multimodal chart uploader state
  const [selectedSlotTf, setSelectedSlotTf] = useState('4H');
  const [frames, setFrames] = useState<UploadedFrame[]>([]);
  const [aiNotes, setAiNotes] = useState('');
  const [aiReport, setAiReport] = useState<string | null>(null);
  const [aiLoading, setAiLoading] = useState(false);
  const [aiError, setAiError] = useState<string | null>(null);

  async function runQuantitativeEngine(
    customCandles = candles,
    customBias = htfBias,
    customHigh = anchorHighInput,
    customLow = anchorLowInput,
    customSymbol = symbol,
    customSlBuffer = slBufferInput,
  ) {
    setEngineLoading(true);
    setEngineError(null);
    try {
      const resp = await fetch('/api/ict/analyze-candles', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          candles: customCandles,
          symbol: customSymbol,
          timeframe,
          htfBias: customBias,
          anchorHigh: customHigh.trim() ? Number(customHigh) : undefined,
          anchorLow: customLow.trim() ? Number(customLow) : undefined,
          slBuffer: Number(customSlBuffer || 0),
          precision: customSymbol === 'EURUSD' ? 4 : 2,
        }),
      });
      const data = await resp.json();
      if (!resp.ok || !data.ok) {
        setEngineError(data.error ?? 'Failed to run ICT/DexterLab engine.');
        return;
      }
      setAnalysis(data as IctSetupAnalysis);
    } catch (err) {
      setEngineError(err instanceof Error ? err.message : 'Engine request failed.');
    } finally {
      setEngineLoading(false);
    }
  }

  useEffect(() => {
    void runQuantitativeEngine(SAMPLE_NQ_BEARISH_CANDLES, 'BEARISH', '21456.5', '21380.0', 'NQ1!', '0.5');
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  function loadPreset(preset: 'NQ' | 'EURUSD') {
    if (preset === 'NQ') {
      setSymbol('NQ1!');
      setTimeframe('5M');
      setHtfBias('BEARISH');
      setCandles(SAMPLE_NQ_BEARISH_CANDLES);
      setAnchorHighInput('21456.5');
      setAnchorLowInput('21380.0');
      setSlBufferInput('0.5');
      void runQuantitativeEngine(SAMPLE_NQ_BEARISH_CANDLES, 'BEARISH', '21456.5', '21380.0', 'NQ1!', '0.5');
    } else {
      setSymbol('EURUSD');
      setTimeframe('5M');
      setHtfBias('BULLISH');
      setCandles(SAMPLE_EURUSD_BULLISH_CANDLES);
      setAnchorHighInput('1.0562');
      setAnchorLowInput('1.0512');
      setSlBufferInput('0.0002');
      void runQuantitativeEngine(SAMPLE_EURUSD_BULLISH_CANDLES, 'BULLISH', '1.0562', '1.0512', 'EURUSD', '0.0002');
    }
  }

  async function handleAddChartImage(e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      const result = String(reader.result ?? '');
      const commaIdx = result.indexOf(',');
      const dataBase64 = commaIdx >= 0 ? result.slice(commaIdx + 1) : result;
      setFrames((prev) => [
        ...prev,
        {
          id: `${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
          timeframe: selectedSlotTf,
          mimeType: file.type || 'image/png',
          dataBase64,
          previewUrl: result,
        },
      ]);
    };
    reader.readAsDataURL(file);
    e.target.value = '';
  }

  async function handleAnalyzeChartStack() {
    if (frames.length === 0 || aiLoading) return;
    setAiLoading(true);
    setAiError(null);
    try {
      const ordered = [...frames].sort(
        (a, b) => TIMEFRAME_OPTIONS.indexOf(a.timeframe) - TIMEFRAME_OPTIONS.indexOf(b.timeframe),
      );
      const resp = await fetch('/api/ict/analyze-charts', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          symbol,
          frames: ordered.map((f) => ({
            timeframe: f.timeframe,
            mimeType: f.mimeType,
            dataBase64: f.dataBase64,
          })),
          anchorHigh: anchorHighInput.trim() ? Number(anchorHighInput) : undefined,
          anchorLow: anchorLowInput.trim() ? Number(anchorLowInput) : undefined,
          notes: aiNotes,
        }),
      });
      const data = await resp.json();
      if (!resp.ok || !data.ok) {
        setAiError(data.error ?? 'Multimodal chart analysis failed.');
        return;
      }
      setAiReport(data.analysis);
    } catch (err) {
      setAiError(err instanceof Error ? err.message : 'Request failed.');
    } finally {
      setAiLoading(false);
    }
  }

  // SVG Candlestick + SD Overlay Geometry
  const chartGeometry = useMemo(() => {
    const prices = candles.flatMap((c) => [c.high, c.low]);
    if (analysis?.dexterlabSd) {
      prices.push(analysis.dexterlabSd.sdNeg1_0, analysis.dexterlabSd.sdNeg2_0);
    }
    const minP = Math.min(...prices);
    const maxP = Math.max(...prices);
    const pad = (maxP - minP) * 0.08 || 1;
    const lowBound = minP - pad;
    const highBound = maxP + pad;
    const span = highBound - lowBound || 1;

    const width = 760;
    const height = 270;
    const plotRight = 620;
    const yOf = (price: number) => Math.round(height - 20 - ((price - lowBound) / span) * (height - 40));

    return { width, height, plotRight, yOf };
  }, [candles, analysis]);

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h2 className="text-base font-semibold text-slate-100">ICT 2022 + DexterLab Standard Deviation</h2>
          <p className="text-xs text-slate-400 mt-0.5">
            Deterministic liquidity sweep, displacement, MSS, FVG Consequent Encroachment, and -1.0 to -4.0 SD math.
          </p>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => loadPreset('NQ')}
            className="px-3 py-1.5 rounded-md text-xs font-medium bg-[#0d1421] border border-slate-700 text-slate-200 hover:bg-slate-800 cursor-pointer whitespace-nowrap"
          >
            Load NQ1! Bearish Sample
          </button>
          <button
            type="button"
            onClick={() => loadPreset('EURUSD')}
            className="px-3 py-1.5 rounded-md text-xs font-medium bg-[#0d1421] border border-slate-700 text-slate-200 hover:bg-slate-800 cursor-pointer whitespace-nowrap"
          >
            Load EURUSD Bullish Sample
          </button>
        </div>
      </div>

      {/* Inputs & Run Engine */}
      <section className="p-4 rounded-lg bg-[#0d1421] border border-slate-800/90 space-y-4">
        <div className="grid grid-cols-2 md:grid-cols-6 gap-3 items-end">
          <div>
            <label htmlFor="ict-symbol" className="block text-xs text-slate-400 mb-1">
              Symbol
            </label>
            <input
              id="ict-symbol"
              type="text"
              value={symbol}
              onChange={(e) => setSymbol(e.target.value)}
              className="w-full bg-[#070b12] border border-slate-700 rounded-md px-2.5 py-1.5 text-xs font-mono text-slate-100"
            />
          </div>
          <div>
            <label htmlFor="ict-bias" className="block text-xs text-slate-400 mb-1">
              HTF Bias
            </label>
            <select
              id="ict-bias"
              value={htfBias}
              onChange={(e) => setHtfBias(e.target.value as Bias)}
              className="w-full bg-[#070b12] border border-slate-700 rounded-md px-2.5 py-1.5 text-xs font-mono text-slate-100"
            >
              <option value="BEARISH">BEARISH</option>
              <option value="BULLISH">BULLISH</option>
            </select>
          </div>
          <div>
            <label htmlFor="ict-anchor-high" className="block text-xs text-slate-400 mb-1">
              Anchor High
            </label>
            <input
              id="ict-anchor-high"
              type="number"
              step="any"
              value={anchorHighInput}
              onChange={(e) => setAnchorHighInput(e.target.value)}
              className="w-full bg-[#070b12] border border-slate-700 rounded-md px-2.5 py-1.5 text-xs font-mono tabular-nums text-slate-100"
            />
          </div>
          <div>
            <label htmlFor="ict-anchor-low" className="block text-xs text-slate-400 mb-1">
              Anchor Low
            </label>
            <input
              id="ict-anchor-low"
              type="number"
              step="any"
              value={anchorLowInput}
              onChange={(e) => setAnchorLowInput(e.target.value)}
              className="w-full bg-[#070b12] border border-slate-700 rounded-md px-2.5 py-1.5 text-xs font-mono tabular-nums text-slate-100"
            />
          </div>
          <div>
            <label htmlFor="ict-sl-buffer" className="block text-xs text-slate-400 mb-1">
              SL Buffer
            </label>
            <input
              id="ict-sl-buffer"
              type="number"
              step="any"
              value={slBufferInput}
              onChange={(e) => setSlBufferInput(e.target.value)}
              className="w-full bg-[#070b12] border border-slate-700 rounded-md px-2.5 py-1.5 text-xs font-mono tabular-nums text-slate-100"
            />
          </div>
          <div>
            <button
              type="button"
              disabled={engineLoading}
              onClick={() => void runQuantitativeEngine()}
              className="w-full inline-flex items-center justify-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-medium bg-cyan-500/15 text-cyan-200 border border-cyan-500/40 hover:bg-cyan-500/25 cursor-pointer whitespace-nowrap"
            >
              <Calculator className="w-3.5 h-3.5" aria-hidden="true" />
              {engineLoading ? 'Computing...' : 'Calculate Levels'}
            </button>
          </div>
        </div>

        {engineError && (
          <div role="alert" className="p-2.5 rounded bg-rose-500/10 border border-rose-500/35 text-xs text-rose-200 font-mono">
            {engineError}
          </div>
        )}
      </section>

      {/* Candlestick + DexterLab SD Chart & Execution Plan */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-5 items-start">
        <section className="xl:col-span-7 p-4 rounded-lg bg-[#0d1421] border border-slate-800/90 space-y-3">
          <div className="flex items-center justify-between text-xs">
            <h3 className="font-semibold text-slate-200">
              {symbol} ({timeframe}) Price Delivery &amp; SD Projection Overlay
            </h3>
            {analysis && (
              <span className="inline-flex items-center gap-1.5 font-mono text-cyan-300">
                {analysis.verdict === 'BULLISH' ? (
                  <TrendingUp className="w-3.5 h-3.5 text-emerald-400" aria-hidden="true" />
                ) : (
                  <TrendingDown className="w-3.5 h-3.5 text-rose-400" aria-hidden="true" />
                )}
                Verdict: {analysis.verdict} · Confluence {analysis.confluenceScore}/10
              </span>
            )}
          </div>

          <div className="rounded bg-[#070b12] border border-slate-800/80 p-2 overflow-x-auto">
            <svg
              data-testid="ict-sd-chart"
              viewBox={`0 0 ${chartGeometry.width} ${chartGeometry.height}`}
              className="w-full h-64 min-w-[540px]"
              role="img"
              aria-label="Candlestick and DexterLab Standard Deviation levels chart"
            >
              {/* FVG Highlight Band */}
              {analysis?.activeFvg && (
                <rect
                  x={20}
                  y={chartGeometry.yOf(analysis.activeFvg.high)}
                  width={chartGeometry.plotRight - 20}
                  height={Math.max(
                    4,
                    chartGeometry.yOf(analysis.activeFvg.low) - chartGeometry.yOf(analysis.activeFvg.high),
                  )}
                  fill="rgba(0, 229, 255, 0.12)"
                  stroke="rgba(0, 229, 255, 0.35)"
                  strokeDasharray="3 3"
                />
              )}

              {/* Swept Liquidity Line */}
              {analysis?.sweep && (
                <g>
                  <line
                    x1={20}
                    x2={chartGeometry.plotRight}
                    y1={chartGeometry.yOf(analysis.sweep.sweptLevel)}
                    y2={chartGeometry.yOf(analysis.sweep.sweptLevel)}
                    stroke="#f59e0b"
                    strokeDasharray="4 4"
                    strokeWidth={1.2}
                  />
                  <text
                    x={chartGeometry.plotRight + 6}
                    y={chartGeometry.yOf(analysis.sweep.sweptLevel) + 3}
                    fill="#f59e0b"
                    fontSize="10"
                    fontFamily="JetBrains Mono, monospace"
                  >
                    SWEPT {analysis.sweep.sweptLevel}
                  </text>
                </g>
              )}

              {/* SD Projection Lines (-1.0, -2.0) */}
              {analysis?.dexterlabSd && (
                <>
                  <line
                    x1={20}
                    x2={chartGeometry.plotRight}
                    y1={chartGeometry.yOf(analysis.dexterlabSd.sdNeg1_0)}
                    y2={chartGeometry.yOf(analysis.dexterlabSd.sdNeg1_0)}
                    stroke="#38bdf8"
                    strokeDasharray="2 3"
                    strokeWidth={1}
                  />
                  <text
                    x={chartGeometry.plotRight + 6}
                    y={chartGeometry.yOf(analysis.dexterlabSd.sdNeg1_0) + 3}
                    fill="#38bdf8"
                    fontSize="10"
                    fontFamily="JetBrains Mono, monospace"
                  >
                    -1.0 SD {analysis.dexterlabSd.sdNeg1_0}
                  </text>

                  <line
                    x1={20}
                    x2={chartGeometry.plotRight}
                    y1={chartGeometry.yOf(analysis.dexterlabSd.sdNeg2_0)}
                    y2={chartGeometry.yOf(analysis.dexterlabSd.sdNeg2_0)}
                    stroke="#10b981"
                    strokeDasharray="5 3"
                    strokeWidth={1.2}
                  />
                  <text
                    x={chartGeometry.plotRight + 6}
                    y={chartGeometry.yOf(analysis.dexterlabSd.sdNeg2_0) + 3}
                    fill="#10b981"
                    fontSize="10"
                    fontFamily="JetBrains Mono, monospace"
                  >
                    -2.0 SD {analysis.dexterlabSd.sdNeg2_0}
                  </text>
                </>
              )}

              {/* Candles */}
              {candles.map((c, idx) => {
                const slotW = (chartGeometry.plotRight - 40) / Math.max(candles.length, 1);
                const cx = 30 + idx * slotW + slotW / 2;
                const yHigh = chartGeometry.yOf(c.high);
                const yLow = chartGeometry.yOf(c.low);
                const yOpen = chartGeometry.yOf(c.open);
                const yClose = chartGeometry.yOf(c.close);
                const bullish = c.close >= c.open;
                const color = bullish ? '#10b981' : '#ef4444';
                const bodyTop = Math.min(yOpen, yClose);
                const bodyH = Math.max(2, Math.abs(yClose - yOpen));
                return (
                  <g key={`${c.timestamp}-${idx}`}>
                    <line x1={cx} x2={cx} y1={yHigh} y2={yLow} stroke={color} strokeWidth={1.3} />
                    <rect
                      x={cx - Math.max(4, slotW * 0.28)}
                      y={bodyTop}
                      width={Math.max(8, slotW * 0.56)}
                      height={bodyH}
                      fill={color}
                      rx={1}
                    />
                  </g>
                );
              })}
            </svg>
          </div>
        </section>

        {/* ICT 2022 Stages + Execution Plan Table */}
        <section className="xl:col-span-5 p-4 rounded-lg bg-[#0d1421] border border-slate-800/90 space-y-4">
          <h3 className="text-sm font-semibold text-slate-200 pb-2 border-b border-slate-800/80">
            ICT 2022 Execution &amp; DexterLab Targets
          </h3>

          {!analysis ? (
            <div className="py-8 text-xs text-slate-400">
              Click "Calculate Levels" or load a sample dataset to inspect ICT stages, SD levels, and R:R targets.
            </div>
          ) : (
            <div className="space-y-4 text-xs">
              <div className="grid grid-cols-2 gap-2 font-mono">
                <div className="p-2 rounded bg-[#070b12] border border-slate-800 flex justify-between">
                  <span className="text-slate-400">1. Sweep</span>
                  <span className={analysis.ictStages.liquiditySweep ? 'text-emerald-400' : 'text-slate-500'}>
                    {analysis.ictStages.liquiditySweep ? 'CONFIRMED' : 'PENDING'}
                  </span>
                </div>
                <div className="p-2 rounded bg-[#070b12] border border-slate-800 flex justify-between">
                  <span className="text-slate-400">2. Displacement</span>
                  <span className={analysis.ictStages.displacement ? 'text-emerald-400' : 'text-slate-500'}>
                    {analysis.ictStages.displacement ? 'CONFIRMED' : 'PENDING'}
                  </span>
                </div>
                <div className="p-2 rounded bg-[#070b12] border border-slate-800 flex justify-between">
                  <span className="text-slate-400">3. MSS</span>
                  <span className={analysis.ictStages.mss ? 'text-emerald-400' : 'text-slate-500'}>
                    {analysis.ictStages.mss ? 'CONFIRMED' : 'PENDING'}
                  </span>
                </div>
                <div className="p-2 rounded bg-[#070b12] border border-slate-800 flex justify-between">
                  <span className="text-slate-400">4. FVG / OTE</span>
                  <span className={analysis.ictStages.fvgOte ? 'text-emerald-400' : 'text-slate-500'}>
                    {analysis.ictStages.fvgOte ? 'CONFIRMED' : 'PENDING'}
                  </span>
                </div>
              </div>

              {analysis.executionPlan && analysis.dexterlabSd && (
                <table className="w-full font-mono tabular-nums text-xs">
                  <thead>
                    <tr className="text-slate-400 border-b border-slate-800">
                      <th className="py-1.5 text-left font-medium">Level</th>
                      <th className="py-1.5 text-right font-medium">Price</th>
                      <th className="py-1.5 text-right font-medium">Context / R:R</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-800/60">
                    <tr>
                      <td className="py-1.5 text-slate-300">Entry (FVG CE / OTE)</td>
                      <td className="py-1.5 text-right text-cyan-300">{analysis.executionPlan.entry}</td>
                      <td className="py-1.5 text-right text-slate-400">OTE {analysis.dexterlabSd.ote705}</td>
                    </tr>
                    <tr>
                      <td className="py-1.5 text-slate-300">Hard Stop Loss</td>
                      <td className="py-1.5 text-right text-rose-400">{analysis.executionPlan.stopLoss}</td>
                      <td className="py-1.5 text-right text-slate-400">Invalidation</td>
                    </tr>
                    <tr>
                      <td className="py-1.5 text-slate-300">TP1 (-1.0 SD)</td>
                      <td className="py-1.5 text-right text-slate-100">{analysis.executionPlan.tp1Neg1_0Sd}</td>
                      <td className="py-1.5 text-right text-emerald-400">{analysis.executionPlan.rrTp1}R</td>
                    </tr>
                    <tr>
                      <td className="py-1.5 text-slate-300">TP2 (-2.0 SD)</td>
                      <td className="py-1.5 text-right text-slate-100">{analysis.executionPlan.tp2Neg2_0Sd}</td>
                      <td className="py-1.5 text-right text-emerald-400">{analysis.executionPlan.rrTp2}R</td>
                    </tr>
                    <tr>
                      <td className="py-1.5 text-slate-300">Extended (-2.5 SD)</td>
                      <td className="py-1.5 text-right text-slate-100">{analysis.executionPlan.tp2ExtNeg2_5Sd}</td>
                      <td className="py-1.5 text-right text-slate-400">Terminus</td>
                    </tr>
                    <tr>
                      <td className="py-1.5 text-slate-300">Runner (-4.0 SD)</td>
                      <td className="py-1.5 text-right text-slate-100">{analysis.executionPlan.runnerNeg4_0Sd}</td>
                      <td className="py-1.5 text-right text-emerald-400">{analysis.executionPlan.rrRunner}R</td>
                    </tr>
                  </tbody>
                </table>
              )}

              <div className="pt-2 border-t border-slate-800/70 text-slate-300">
                <span className="text-slate-400">Invalidation: </span>
                <span className="font-mono text-rose-300">{analysis.invalidation}</span>
              </div>
            </div>
          )}
        </section>
      </div>

      {/* Multimodal Chart Stack Analyst (Monthly -> 1M / 30S) */}
      <section className="p-5 rounded-lg bg-[#0d1421] border border-slate-800/90 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3 pb-3 border-b border-slate-800/80">
          <div>
            <h3 className="text-sm font-semibold text-slate-100">
              Multi-Timeframe Chart Stack Analyst (Monthly to 1M)
            </h3>
            <p className="text-xs text-slate-400 mt-0.5">
              Attach chart screenshots in top-down sequence to generate the complete 8-section ICT / PO3 / Obsidian report via Gemini.
            </p>
          </div>
          <div className="flex items-center gap-2">
            <label htmlFor="chart-slot-tf" className="sr-only">
              Timeframe slot
            </label>
            <select
              id="chart-slot-tf"
              value={selectedSlotTf}
              onChange={(e) => setSelectedSlotTf(e.target.value)}
              className="bg-[#070b12] border border-slate-700 rounded-md px-2.5 py-1.5 text-xs font-mono text-slate-100"
            >
              {TIMEFRAME_OPTIONS.map((tf) => (
                <option key={tf} value={tf}>
                  {tf}
                </option>
              ))}
            </select>
            <label className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-medium bg-slate-800 border border-slate-700 text-slate-200 hover:bg-slate-700 cursor-pointer whitespace-nowrap">
              <ImagePlus className="w-3.5 h-3.5 text-cyan-300" aria-hidden="true" />
              Attach Chart
              <input type="file" accept="image/*" onChange={handleAddChartImage} className="sr-only" />
            </label>
            <button
              type="button"
              disabled={frames.length === 0 || aiLoading}
              onClick={handleAnalyzeChartStack}
              className="px-4 py-1.5 rounded-md text-xs font-medium bg-cyan-500/15 text-cyan-200 border border-cyan-500/40 hover:bg-cyan-500/25 disabled:opacity-45 cursor-pointer whitespace-nowrap"
            >
              {aiLoading ? 'Analyzing Stack...' : 'Analyze Charts'}
            </button>
          </div>
        </div>

        <div className="flex flex-wrap gap-3">
          {frames.length === 0 ? (
            <div className="text-xs text-slate-400 font-mono">
              NO_TRADE_WAIT: Attach one or more chart screenshots above to run the 8-section ICT &amp; Obsidian analysis.
            </div>
          ) : (
            frames.map((frame) => (
              <div
                key={frame.id}
                className="w-44 rounded-md bg-[#070b12] border border-slate-800 overflow-hidden"
              >
                <img
                  src={frame.previewUrl}
                  alt={`${frame.timeframe} chart screenshot`}
                  className="w-full h-24 object-cover"
                />
                <div className="px-2.5 py-1.5 flex items-center justify-between text-xs font-mono">
                  <span className="text-cyan-300">{frame.timeframe}</span>
                  <button
                    type="button"
                    aria-label={`Remove ${frame.timeframe} chart`}
                    onClick={() => setFrames((prev) => prev.filter((f) => f.id !== frame.id))}
                    className="text-slate-400 hover:text-rose-400 cursor-pointer"
                  >
                    <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                  </button>
                </div>
              </div>
            ))
          )}
        </div>

        <div>
          <label htmlFor="ict-ai-notes" className="block text-xs text-slate-400 mb-1">
            Session / Context Notes (optional)
          </label>
          <input
            id="ict-ai-notes"
            type="text"
            value={aiNotes}
            onChange={(e) => setAiNotes(e.target.value)}
            placeholder="e.g., NY AM open, ES SMT divergence present at 09:35..."
            className="w-full bg-[#070b12] border border-slate-700/80 rounded-md px-3 py-2 text-xs font-mono text-slate-100"
          />
        </div>

        {aiError && (
          <div role="alert" className="p-3 rounded bg-rose-500/10 border border-rose-500/35 text-xs text-rose-200 font-mono">
            {aiError}
          </div>
        )}

        {aiReport && (
          <pre className="p-4 rounded-md bg-[#070b12] border border-slate-800 text-xs font-mono text-slate-200 whitespace-pre-wrap leading-relaxed max-h-[460px] overflow-y-auto">
            {aiReport}
          </pre>
        )}
      </section>
    </div>
  );
}
