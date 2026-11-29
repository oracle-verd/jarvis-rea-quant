import 'dotenv/config';
import express from 'express';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createServer as createViteServer } from 'vite';
import {
  addTradeRecord,
  appendCommand,
  applyOrGateRuleWeight,
  ensureWorkspaceSeeded,
  listArtifacts,
  listEvidenceReports,
  readArtifactBytes,
  readJournal,
  readState,
  saveArtifact,
  saveEvidenceReport,
  writeState,
  JarvisMode,
} from './server/store';
import {
  analyzeChartStackWithGemini,
  runCommandWithGemini,
  synthesizeSpeechWithGemini,
} from './server/geminiService';
import { attachVoiceLiveServer } from './server/voiceLive';
import {
  analyzeIct2022Setup,
  Bias,
  calculateDexterLabProjections,
  Candle,
  getNyKillzoneStatus,
} from './src/lib/ictDexter';
import { AnalysisMode, analyzeStaticIndicators, validateArtifactName } from './src/lib/reaProtocol';
import { computeJournalStats, FailureTag } from './src/lib/learningJournal';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PORT = 3000;
const VALID_MODES = new Set<JarvisMode>(['CORE', 'RE-LAB', 'ICT-DEXTER', 'LEARNING']);

async function startServer() {
  ensureWorkspaceSeeded();

  const app = express();
  app.use(express.json({ limit: '15mb' }));

  // System & HUD State
  app.get('/api/state', (_req, res) => {
    const state = readState();
    const artifacts = listArtifacts();
    const logs = listEvidenceReports();
    const journal = readJournal();
    const ny = getNyKillzoneStatus();

    res.json({
      ok: true,
      state,
      ny,
      artifacts,
      logsCount: logs.length,
      journalStats: computeJournalStats(journal.trades),
    });
  });

  app.post('/api/mode', (req, res) => {
    const mode = String(req.body?.mode ?? '').toUpperCase() as JarvisMode;
    if (!VALID_MODES.has(mode)) {
      res.status(400).json({ ok: false, error: `Invalid mode: ${mode}` });
      return;
    }
    const state = readState();
    state.activeMode = mode;
    writeState(state);
    const updated = appendCommand('SYSTEM', `Operating mode switched to ${mode}.`);
    res.json({ ok: true, state: updated });
  });

  app.post('/api/sandbox', (req, res) => {
    const verified = Boolean(req.body?.sandboxVerified);
    const state = readState();
    state.sandboxVerified = verified;
    writeState(state);
    const updated = appendCommand(
      'SYSTEM',
      verified
        ? 'Isolated VM boundary confirmed (sandboxVerified=true).'
        : 'Sandbox locked to static-only analysis (sandboxVerified=false).',
    );
    res.json({ ok: true, state: updated });
  });

  app.post('/api/command', async (req, res) => {
    const command = String(req.body?.command ?? '').trim();
    if (!command) {
      res.status(400).json({ ok: false, error: 'Command text is required.' });
      return;
    }

    appendCommand('USER', command);
    const lower = command.toLowerCase();
    const state = readState();
    const artifacts = listArtifacts();
    const journal = readJournal();

    let reply = '';
    if (lower === 'status') {
      const ny = getNyKillzoneStatus();
      reply = `Mode=${state.activeMode} | Sandbox=${state.sandboxVerified ? 'VERIFIED' : 'STATIC-ONLY'} | Risk=${state.maxRiskPct.toFixed(2)}% | NY=${ny.nyTime} (${ny.killzone}) | Artifacts=${artifacts.length}`;
    } else if (lower === 'risk' || lower === 'risk guardrails') {
      reply = `Hard Risk Lock: ${state.maxRiskPct.toFixed(2)}% max risk per trade. Dynamic RE execution requires sandboxVerified=true. Rule weight updates require >= 15 out-of-sample trades.`;
    } else if (lower === 'artifacts' || lower === 'list artifacts') {
      reply = `Indexed artifacts (${artifacts.length}): ${artifacts.map((a) => `${a.name} (${a.sizeBytes}B)`).join(', ')}`;
    } else {
      try {
        reply = await runCommandWithGemini({
          command,
          activeMode: state.activeMode,
          sandboxVerified: state.sandboxVerified,
          maxRiskPct: state.maxRiskPct,
          artifacts: artifacts.map((a) => a.name),
          tradeCount: journal.trades.length,
        });
      } catch (err) {
        const message = err instanceof Error ? err.message : 'Failed to reach Gemini API.';
        const updated = appendCommand('SYSTEM', `Command error: ${message}`);
        res.status(502).json({ ok: false, error: message, state: updated });
        return;
      }
    }

    const updated = appendCommand('JARVIS', reply);
    res.json({ ok: true, reply, state: updated });
  });

  // RE-Lab Inspector Routes
  app.get('/api/rea/artifacts', (_req, res) => {
    res.json({ ok: true, artifacts: listArtifacts() });
  });

  app.post('/api/rea/artifacts', (req, res) => {
    try {
      const name = validateArtifactName(String(req.body?.name ?? ''));
      const contentBase64 = String(req.body?.contentBase64 ?? '');
      const saved = saveArtifact(name, contentBase64);
      appendCommand('SYSTEM', `Uploaded artifact '${saved.name}' (${saved.sizeBytes} bytes, SHA-256 ${saved.sha256.slice(0, 12)}).`);
      res.json({ ok: true, artifact: saved, artifacts: listArtifacts() });
    } catch (err) {
      res.status(400).json({ ok: false, error: err instanceof Error ? err.message : 'Invalid artifact payload.' });
    }
  });

  app.get('/api/rea/logs', (_req, res) => {
    res.json({ ok: true, reports: listEvidenceReports() });
  });

  app.post('/api/rea/analyze', (req, res) => {
    try {
      const artifactName = validateArtifactName(String(req.body?.artifactName ?? ''));
      const mode = String(req.body?.mode ?? 'static_triage') as AnalysisMode;
      const state = readState();
      const sandboxVerified =
        typeof req.body?.sandboxVerified === 'boolean' ? req.body.sandboxVerified : state.sandboxVerified;

      const { buffer, sha256, safeName } = readArtifactBytes(artifactName);
      const report = analyzeStaticIndicators({
        artifactName: safeName,
        buffer: new Uint8Array(buffer),
        sha256,
        mode,
        sandboxVerified,
      });

      const logFile = saveEvidenceReport(report);
      appendCommand(
        'JARVIS',
        report.ok
          ? `REA ${mode} completed on '${safeName}' -> ${logFile}`
          : `REA ${mode} blocked on '${safeName}': ${report.error}`,
      );

      res.status(200).json({
        ...report,
        logFile,
        reports: listEvidenceReports(),
      });
    } catch (err) {
      res.status(400).json({
        ok: false,
        status: 'error',
        error: err instanceof Error ? err.message : 'Failed to analyze artifact.',
      });
    }
  });

  // ICT 2022 + DexterLab Routes
  app.post('/api/ict/sd-project', (req, res) => {
    try {
      const anchorHigh = Number(req.body?.anchorHigh);
      const anchorLow = Number(req.body?.anchorLow);
      const bias = String(req.body?.bias ?? 'BEARISH').toUpperCase() === 'BULLISH' ? 'BULLISH' : 'BEARISH';
      const precision = Number(req.body?.precision ?? 2);
      const projections = calculateDexterLabProjections(anchorHigh, anchorLow, bias, precision);
      res.json({ ok: true, projections });
    } catch (err) {
      res.status(400).json({ ok: false, error: err instanceof Error ? err.message : 'Invalid SD anchor parameters.' });
    }
  });

  app.post('/api/ict/analyze-candles', (req, res) => {
    try {
      const candles = req.body?.candles as Candle[];
      if (!Array.isArray(candles) || candles.length < 5) {
        res.status(400).json({ ok: false, error: 'At least 5 valid OHLC candles are required.' });
        return;
      }
      const analysis = analyzeIct2022Setup({
        candles,
        symbol: String(req.body?.symbol ?? 'NQ1!'),
        timeframe: String(req.body?.timeframe ?? '5M'),
        sessionKillzone: String(req.body?.sessionKillzone ?? getNyKillzoneStatus().killzone),
        htfBias: (String(req.body?.htfBias ?? 'BEARISH').toUpperCase() as Bias) || 'BEARISH',
        anchorHigh: req.body?.anchorHigh !== undefined && req.body?.anchorHigh !== '' ? Number(req.body.anchorHigh) : undefined,
        anchorLow: req.body?.anchorLow !== undefined && req.body?.anchorLow !== '' ? Number(req.body.anchorLow) : undefined,
        slBuffer: Number(req.body?.slBuffer ?? 0),
        swingLookback: Number(req.body?.swingLookback ?? 2),
        precision: Number(req.body?.precision ?? 2),
      });
      res.json(analysis);
    } catch (err) {
      res.status(400).json({ ok: false, error: err instanceof Error ? err.message : 'Candle analysis failed.' });
    }
  });

  app.post('/api/ict/analyze-charts', async (req, res) => {
    try {
      const frames = req.body?.frames;
      if (!Array.isArray(frames) || frames.length === 0) {
        res.status(400).json({
          ok: false,
          error: 'Upload at least one chart image (Monthly -> 1M) before running multimodal analysis.',
        });
        return;
      }
      const ny = getNyKillzoneStatus();
      const analysis = await analyzeChartStackWithGemini({
        symbol: String(req.body?.symbol ?? 'NQ1!'),
        nyTime: ny.nyTime,
        killzone: ny.killzone,
        frames,
        anchorHigh: req.body?.anchorHigh !== undefined && req.body?.anchorHigh !== '' ? Number(req.body.anchorHigh) : undefined,
        anchorLow: req.body?.anchorLow !== undefined && req.body?.anchorLow !== '' ? Number(req.body.anchorLow) : undefined,
        notes: req.body?.notes ? String(req.body.notes) : undefined,
      });

      appendCommand('JARVIS', `Completed 8-section ICT + DexterLab multimodal analysis for ${String(req.body?.symbol ?? 'NQ1!')} (${frames.length} frames).`);
      res.json({ ok: true, analysis, ny });
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Chart analysis failed.';
      res.status(502).json({ ok: false, error: msg });
    }
  });

  // Continuous Learning Journal Routes
  app.get('/api/journal', (_req, res) => {
    const journal = readJournal();
    res.json({
      ok: true,
      trades: journal.trades,
      ruleWeights: journal.ruleWeights,
      stats: computeJournalStats(journal.trades),
    });
  });

  app.post('/api/journal/trades', (req, res) => {
    try {
      const symbol = String(req.body?.symbol ?? '').trim();
      if (!symbol) {
        res.status(400).json({ ok: false, error: 'Symbol is required.' });
        return;
      }

      const { trade, journal } = addTradeRecord({
        symbol,
        sessionKillzone: String(req.body?.sessionKillzone ?? 'NY AM (08:30–11:00 NY)'),
        htfBias: String(req.body?.htfBias ?? 'BEARISH').toUpperCase() === 'BULLISH' ? 'BULLISH' : 'BEARISH',
        ictStages: {
          sweep: Boolean(req.body?.ictStages?.sweep),
          displacement: Boolean(req.body?.ictStages?.displacement),
          mss: Boolean(req.body?.ictStages?.mss),
          fvgOte: Boolean(req.body?.ictStages?.fvgOte),
        },
        sdAnchorHigh: Number(req.body?.sdAnchorHigh ?? 0),
        sdAnchorLow: Number(req.body?.sdAnchorLow ?? 0),
        sdTargetLevel: String(req.body?.sdTargetLevel ?? '-2.0 SD'),
        entryPrice: Number(req.body?.entryPrice ?? 0),
        stopLoss: Number(req.body?.stopLoss ?? 0),
        takeProfit: Number(req.body?.takeProfit ?? 0),
        actualExit: Number(req.body?.actualExit ?? 0),
        rMultiple: Number(req.body?.rMultiple ?? 0),
        processFollowed: Boolean(req.body?.processFollowed),
        failureTags: Array.isArray(req.body?.failureTags) ? (req.body.failureTags as FailureTag[]) : [],
        notes: String(req.body?.notes ?? ''),
      });

      appendCommand('JARVIS', `Logged ${trade.symbol} (${trade.rMultiple}R) -> ${trade.quadrant}`);
      res.json({
        ok: true,
        trade,
        trades: journal.trades,
        ruleWeights: journal.ruleWeights,
        stats: computeJournalStats(journal.trades),
      });
    } catch (err) {
      res.status(400).json({ ok: false, error: err instanceof Error ? err.message : 'Failed to log trade.' });
    }
  });

  app.post('/api/journal/propose-weight', (req, res) => {
    try {
      const ruleKey = String(req.body?.ruleKey ?? '').trim();
      if (!ruleKey) {
        res.status(400).json({ ok: false, error: 'ruleKey is required.' });
        return;
      }
      const result = applyOrGateRuleWeight({
        ruleKey,
        proposedDelta: Number(req.body?.proposedDelta ?? 0),
        evidenceSampleCount: Number(req.body?.evidenceSampleCount ?? 0),
        minSamplesRequired: Number(req.body?.minSamplesRequired ?? 20),
        rationale: String(req.body?.rationale ?? 'Manual rule calibration review'),
      });
      res.json({
        ok: true,
        updatedRule: result.updatedRule,
        ruleWeights: result.journal.ruleWeights,
      });
    } catch (err) {
      res.status(400).json({ ok: false, error: err instanceof Error ? err.message : 'Weight proposal failed.' });
    }
  });

  // Voice Text-to-Speech (on-demand reply narration)
  app.post('/api/voice/tts', async (req, res) => {
    try {
      const text = String(req.body?.text ?? '').trim();
      const voiceName = String(req.body?.voiceName ?? 'Charon');
      const audioBase64 = await synthesizeSpeechWithGemini(text, voiceName);
      res.json({ ok: true, mimeType: 'audio/wav', audioBase64 });
    } catch (err) {
      res.status(502).json({
        ok: false,
        error: err instanceof Error ? err.message : 'TTS synthesis failed.',
      });
    }
  });

  // Vite middleware in dev; static dist/ in production
  if (process.env.NODE_ENV !== 'production') {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  const httpServer = http.createServer(app);
  attachVoiceLiveServer(httpServer);

  httpServer.listen(PORT, '0.0.0.0', () => {
    console.log(`JARVIS Mark-LVI Command Center listening on http://0.0.0.0:${PORT}`);
  });
}

startServer();
