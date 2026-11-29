import 'dotenv/config';
import express from 'express';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  addTradeRecord,
  appendCommand,
  applyOrGateRuleWeight,
  ensureWorkspaceSeeded,
  listArtifacts,
  listEvidenceReports,
  listRebuiltApps,
  readArtifactBytes,
  readEvidenceReportById,
  readJournal,
  readRebuiltAppHtml,
  readState,
  saveArtifact,
  saveEvidenceReport,
  writeState,
  type JarvisMode,
} from './server/store.ts';
import {
  analyzeChartStackWithGemini,
  runCommandWithGemini,
  runIctCopilotTurnWithGemini,
  synthesizeReaReportWithGemini,
  synthesizeSpeechWithGemini,
} from './server/geminiService.ts';
import { fetchLiveMtfPairSnapshot } from './server/marketDataService.ts';
import {
  forgetMemoryFact,
  type MemoryCategory,
  readLongTermMemory,
  rememberMemoryFact,
  searchLongTermMemory,
} from './server/mark57Memory.ts';
import {
  createRoutine,
  deleteRoutine,
  listRoutines,
  startRoutineScheduler,
  toggleRoutine,
} from './server/mark57Routines.ts';
import {
  cancelBackgroundTask,
  createBackgroundTask,
  listBackgroundTasks,
  steerBackgroundTask,
} from './server/mark57Tasks.ts';
import { acquireInspectAndRebuild, rebuildFromEvidenceReport } from './server/reaAcquireOrchestrator.ts';
import { getReaDoctorStatus, runReaDeepAnalysis } from './server/reaBridge.ts';
import {
  callReaMcpTool,
  getReaMcpStatus,
  listReaMcpPrompts,
  listReaMcpTools,
} from './server/reaMcpClient.ts';
import { getHostTelemetry } from './server/telemetry.ts';
import { attachVoiceLiveServer } from './server/voiceLive.ts';
import { type RoutineRule } from './src/lib/mark57Protocol.ts';
import {
  analyzeIct2022Setup,
  type Bias,
  calculateDexterLabProjections,
  type Candle,
  getNyKillzoneStatus,
} from './src/lib/ictDexter.ts';
import {
  ALLOWED_REA_PROBES,
  type AnalysisMode,
  isAllowedReaProbe,
  type ReaProbeId,
  validateArtifactName,
} from './src/lib/reaProtocol.ts';
import { extractReaDirective, validateRebuiltAppId } from './src/lib/targetSecurity.ts';
import { computeJournalStats, type FailureTag } from './src/lib/learningJournal.ts';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PORT = 3000;
const VALID_MODES = new Set<JarvisMode>(['CORE', 'RE-LAB', 'ICT-DEXTER', 'LEARNING']);

async function startServer() {
  ensureWorkspaceSeeded();
  startRoutineScheduler();

  const app = express();
  app.use(express.json({ limit: '25mb' }));

  // System & HUD State
  app.get('/api/state', (_req, res) => {
    const state = readState();
    const artifacts = listArtifacts();
    const logs = listEvidenceReports();
    const journal = readJournal();
    const ny = getNyKillzoneStatus();
    const telemetry = getHostTelemetry();

    res.json({
      ok: true,
      state,
      ny,
      artifacts,
      logsCount: logs.length,
      journalStats: computeJournalStats(journal.trades),
      rebuiltApps: listRebuiltApps(),
      telemetry,
    });
  });

  app.get('/api/telemetry', (_req, res) => {
    res.json({ ok: true, telemetry: getHostTelemetry() });
  });

  // Mark-LVII Persistent Memory Routes
  app.get('/api/memory', (req, res) => {
    const q = typeof req.query.q === 'string' ? req.query.q : '';
    const store = readLongTermMemory();
    const entries = searchLongTermMemory(q);
    res.json({ ok: true, store, entries });
  });

  app.post('/api/memory', (req, res) => {
    try {
      const saved = rememberMemoryFact({
        category: String(req.body?.category ?? 'notes') as MemoryCategory,
        key: String(req.body?.key ?? ''),
        value: String(req.body?.value ?? ''),
        source: 'hud',
      });
      const updated = appendCommand('SYSTEM', `Memory stored [${saved.category}/${saved.key}].`);
      res.json({ ok: true, ...saved, entries: searchLongTermMemory(''), state: updated });
    } catch (err) {
      res.status(400).json({ ok: false, error: err instanceof Error ? err.message : 'Failed to store memory.' });
    }
  });

  app.delete('/api/memory/:category/:key', (req, res) => {
    const category = String(req.params.category ?? 'notes') as MemoryCategory;
    const key = String(req.params.key ?? '');
    const result = forgetMemoryFact(category, key);
    res.json({ ok: true, ...result, entries: searchLongTermMemory('') });
  });

  // Mark-LVII Autonomous Background Tasks Routes
  app.get('/api/tasks', (_req, res) => {
    res.json({ ok: true, tasks: listBackgroundTasks() });
  });

  app.post('/api/tasks', (req, res) => {
    try {
      const task = createBackgroundTask({
        title: String(req.body?.title ?? ''),
        prompt: String(req.body?.prompt ?? ''),
        kind: (String(req.body?.kind ?? 'research') as 'research' | 'rea' | 'general'),
        maxRounds: req.body?.maxRounds ? Number(req.body.maxRounds) : 4,
      });
      const updated = appendCommand('JARVIS', `Started Mark-LVII background task [${task.title}] (${task.id}).`);
      res.json({ ok: true, task, tasks: listBackgroundTasks(), state: updated });
    } catch (err) {
      res.status(400).json({ ok: false, error: err instanceof Error ? err.message : 'Failed to start task.' });
    }
  });

  app.post('/api/tasks/:id/steer', (req, res) => {
    try {
      const task = steerBackgroundTask(String(req.params.id ?? ''), String(req.body?.note ?? ''));
      res.json({ ok: true, task, tasks: listBackgroundTasks() });
    } catch (err) {
      res.status(400).json({ ok: false, error: err instanceof Error ? err.message : 'Failed to steer task.' });
    }
  });

  app.post('/api/tasks/:id/cancel', (req, res) => {
    try {
      const task = cancelBackgroundTask(String(req.params.id ?? ''), Boolean(req.body?.finishNow));
      res.json({ ok: true, task, tasks: listBackgroundTasks() });
    } catch (err) {
      res.status(400).json({ ok: false, error: err instanceof Error ? err.message : 'Failed to cancel task.' });
    }
  });

  // Mark-LVII Routine Scheduler Routes
  app.get('/api/routines', (_req, res) => {
    res.json({ ok: true, routines: listRoutines() });
  });

  app.post('/api/routines', (req, res) => {
    try {
      const routine = createRoutine({
        name: String(req.body?.name ?? ''),
        instruction: String(req.body?.instruction ?? ''),
        rule: req.body?.rule as RoutineRule,
      });
      const updated = appendCommand('SYSTEM', `Scheduled routine [${routine.name}] (${routine.ruleSummary}).`);
      res.json({ ok: true, routine, routines: listRoutines(), state: updated });
    } catch (err) {
      res.status(400).json({ ok: false, error: err instanceof Error ? err.message : 'Failed to create routine.' });
    }
  });

  app.post('/api/routines/:id/toggle', (req, res) => {
    try {
      const routine = toggleRoutine(String(req.params.id ?? ''), req.body?.enabled);
      res.json({ ok: true, routine, routines: listRoutines() });
    } catch (err) {
      res.status(400).json({ ok: false, error: err instanceof Error ? err.message : 'Failed to toggle routine.' });
    }
  });

  app.delete('/api/routines/:id', (req, res) => {
    const removed = deleteRoutine(String(req.params.id ?? ''));
    res.json({ ok: removed, routines: listRoutines() });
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
    const reaDirective = extractReaDirective(command);
    if (lower === 'status') {
      const ny = getNyKillzoneStatus();
      reply = `Mode=${state.activeMode} | Sandbox=${state.sandboxVerified ? 'VERIFIED' : 'STATIC-ONLY'} | Risk=${state.maxRiskPct.toFixed(2)}% | NY=${ny.nyTime} (${ny.killzone}) | Artifacts=${artifacts.length}`;
    } else if (lower === 'risk' || lower === 'risk guardrails') {
      reply = `Hard Risk Lock: ${state.maxRiskPct.toFixed(2)}% max risk per trade. Dynamic RE execution requires sandboxVerified=true. Rule weight updates require >= 15 out-of-sample trades.`;
    } else if (lower === 'artifacts' || lower === 'list artifacts') {
      reply = `Indexed artifacts (${artifacts.length}): ${artifacts.map((a) => `${a.name} (${a.sizeBytes}B)`).join(', ')}`;
    } else if (lower === 'memory' || lower === 'memory brief') {
      const memEntries = searchLongTermMemory('');
      reply = `Long-Term Memory (${memEntries.length} entries):\n${memEntries.slice(0, 6).map((m) => `- [${m.category}/${m.key}] ${m.value}`).join('\n') || 'None stored yet.'}`;
    } else if (reaDirective) {
      try {
        const result = await acquireInspectAndRebuild({
          target: reaDirective.target,
          instructions: reaDirective.instructions,
          rebuildApp: true,
          sandboxVerified: state.sandboxVerified,
        });
        const okCount = result.report.reaEngine?.probes.filter((p) => p.ok).length ?? 0;
        reply = result.rebuiltApp
          ? `${result.acquisitionSummary} morluto/rea ran ${okCount} probe(s) -> ${result.logFile}. Interactive clean-room app '${result.rebuiltApp.title}' is ready at ${result.rebuiltApp.url} (click Open in New Tab).`
          : `${result.acquisitionSummary} morluto/rea ran ${okCount} probe(s) -> ${result.logFile}.`;
        const updated = appendCommand('JARVIS', reply);
        res.json({
          ok: true,
          reply,
          state: updated,
          rebuiltApp: result.rebuiltApp,
          report: result.report,
          artifacts: listArtifacts(),
          reports: listEvidenceReports(),
          rebuiltApps: listRebuiltApps(),
        });
        return;
      } catch (err) {
        const message = err instanceof Error ? err.message : 'External target acquisition failed.';
        const updated = appendCommand('SYSTEM', `REA target error: ${message}`);
        res.status(400).json({ ok: false, error: message, state: updated });
        return;
      }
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

  // RE-Lab Inspector Routes (morluto/rea + Evidence Ledger)
  app.get('/api/rea/doctor', async (_req, res) => {
    try {
      const doctor = await getReaDoctorStatus();
      res.json({ ok: true, doctor, allowedProbes: ALLOWED_REA_PROBES });
    } catch (err) {
      res.status(500).json({
        ok: false,
        error: err instanceof Error ? err.message : 'Unable to inspect rea-agents engine.',
      });
    }
  });

  app.get('/api/rea/mcp/status', async (_req, res) => {
    try {
      const status = await getReaMcpStatus();
      res.json({ ok: status.connected, status });
    } catch (err) {
      res.status(500).json({
        ok: false,
        error: err instanceof Error ? err.message : 'Failed to inspect REA MCP server.',
      });
    }
  });

  app.get('/api/rea/mcp/tools', async (req, res) => {
    try {
      const q = typeof req.query.q === 'string' ? req.query.q : undefined;
      const limit = req.query.limit ? Number(req.query.limit) : 300;
      const tools = await listReaMcpTools(q, Number.isFinite(limit) ? limit : 300);
      res.json({ ok: true, count: tools.length, tools });
    } catch (err) {
      res.status(500).json({
        ok: false,
        error: err instanceof Error ? err.message : 'Failed to list REA MCP tools.',
      });
    }
  });

  app.get('/api/rea/mcp/prompts', async (_req, res) => {
    try {
      const prompts = await listReaMcpPrompts();
      res.json({ ok: true, count: prompts.length, prompts });
    } catch (err) {
      res.status(500).json({
        ok: false,
        error: err instanceof Error ? err.message : 'Failed to list REA MCP prompts.',
      });
    }
  });

  app.post('/api/rea/mcp/call', async (req, res) => {
    try {
      const toolName = String(req.body?.toolName ?? '').trim();
      if (!toolName) {
        res.status(400).json({ ok: false, error: 'toolName is required.' });
        return;
      }
      const rawArgs =
        req.body?.arguments && typeof req.body.arguments === 'object' && !Array.isArray(req.body.arguments)
          ? (req.body.arguments as Record<string, unknown>)
          : {};
      const state = readState();
      const result = await callReaMcpTool({
        toolName,
        arguments: rawArgs,
        sandboxVerified: state.sandboxVerified,
      });

      const updated = result.ok
        ? appendCommand('JARVIS', `Executed REA MCP tool '${toolName}'.`)
        : state;

      res.status(result.ok ? 200 : 400).json({
        ok: result.ok,
        result,
        state: updated,
      });
    } catch (err) {
      res.status(400).json({
        ok: false,
        error: err instanceof Error ? err.message : 'Failed to execute REA MCP tool.',
      });
    }
  });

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

  app.post('/api/rea/analyze', async (req, res) => {
    try {
      const artifactName = validateArtifactName(String(req.body?.artifactName ?? ''));
      const mode = String(req.body?.mode ?? 'static_triage') as AnalysisMode;
      const rawProbe = String(req.body?.reaProbe ?? 'auto');
      const reaProbe: ReaProbeId = isAllowedReaProbe(rawProbe) ? rawProbe : 'auto';
      const state = readState();
      const sandboxVerified =
        typeof req.body?.sandboxVerified === 'boolean' ? req.body.sandboxVerified : state.sandboxVerified;

      const report = await runReaDeepAnalysis({
        artifactName,
        mode,
        sandboxVerified,
        reaProbe,
      });

      const logFile = saveEvidenceReport(report);
      appendCommand(
        'JARVIS',
        report.ok
          ? `REA ${mode} (${reaProbe}) completed on '${report.targetMetadata.artifactName}' -> ${logFile}`
          : `REA ${mode} blocked on '${report.targetMetadata.artifactName}': ${report.error}`,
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

  app.post('/api/rea/explain', async (req, res) => {
    try {
      const reportId = String(req.body?.reportId ?? '').trim();
      const question = req.body?.question ? String(req.body.question) : undefined;
      if (!reportId) {
        res.status(400).json({ ok: false, error: 'reportId is required.' });
        return;
      }

      const report = readEvidenceReportById(reportId);
      if (!report) {
        res.status(404).json({ ok: false, error: `Evidence report '${reportId}' not found.` });
        return;
      }

      let sourcePreview: string | undefined;
      const artifactName = report.targetMetadata.artifactName;
      if (/\.(js|mjs|cjs|ts|sol|json|plist|xml|har|txt)$/i.test(artifactName)) {
        try {
          const { buffer } = readArtifactBytes(artifactName);
          sourcePreview = buffer.toString('utf8');
        } catch {
          // Non-fatal if source artifact was removed after report generation
        }
      }

      const analysis = await synthesizeReaReportWithGemini({
        report,
        sourcePreview,
        question,
      });
      appendCommand('JARVIS', `Synthesized REA Evidence Ledger reconstruction for '${artifactName}'.`);
      res.json({ ok: true, analysis });
    } catch (err) {
      res.status(502).json({
        ok: false,
        error: err instanceof Error ? err.message : 'Failed to reconstruct artifact logic.',
      });
    }
  });

  app.get('/api/rea/rebuilt-apps', (_req, res) => {
    res.json({ ok: true, apps: listRebuiltApps() });
  });

  app.post('/api/rea/acquire-and-rebuild', async (req, res) => {
    try {
      const target = String(req.body?.target ?? '').trim();
      if (!target) {
        res.status(400).json({ ok: false, error: 'Target URL, GitHub repo, npm package, or app name is required.' });
        return;
      }
      const instructions = req.body?.instructions ? String(req.body.instructions).trim() : undefined;
      const rebuildApp = req.body?.rebuildApp !== false;
      const state = readState();

      const result = await acquireInspectAndRebuild({
        target,
        instructions,
        rebuildApp,
        sandboxVerified: state.sandboxVerified,
      });

      const updated = appendCommand(
        'JARVIS',
        result.rebuiltApp
          ? `Acquired & rebuilt '${result.rebuiltApp.title}' via morluto/rea -> ${result.rebuiltApp.url}`
          : `Acquired & inspected '${target}' via morluto/rea -> ${result.logFile}`,
      );

      res.json({
        ok: true,
        ...result,
        artifacts: listArtifacts(),
        reports: listEvidenceReports(),
        rebuiltApps: listRebuiltApps(),
        state: updated,
      });
    } catch (err) {
      res.status(400).json({
        ok: false,
        error: err instanceof Error ? err.message : 'Failed to acquire or rebuild target.',
      });
    }
  });

  app.post('/api/rea/rebuild-from-report', async (req, res) => {
    try {
      const reportId = String(req.body?.reportId ?? '').trim();
      const instructions = req.body?.instructions ? String(req.body.instructions).trim() : undefined;
      if (!reportId) {
        res.status(400).json({ ok: false, error: 'reportId is required.' });
        return;
      }

      const rebuiltApp = await rebuildFromEvidenceReport({ reportId, instructions });
      const updated = appendCommand(
        'JARVIS',
        `Synthesized interactive clean-room app '${rebuiltApp.title}' from report ${reportId} -> ${rebuiltApp.url}`,
      );
      res.json({
        ok: true,
        rebuiltApp,
        rebuiltApps: listRebuiltApps(),
        state: updated,
      });
    } catch (err) {
      res.status(400).json({
        ok: false,
        error: err instanceof Error ? err.message : 'Failed to rebuild app from Evidence Ledger.',
      });
    }
  });

  app.get('/apps/:appId', (req, res) => {
    try {
      const appId = validateRebuiltAppId(String(req.params.appId ?? ''));
      const html = readRebuiltAppHtml(appId);
      if (!html) {
        res.status(404).type('text/plain').send('Rebuilt application not found.');
        return;
      }
      res.setHeader('Content-Type', 'text/html; charset=utf-8');
      res.setHeader('X-Content-Type-Options', 'nosniff');
      res.setHeader('Referrer-Policy', 'no-referrer');
      res.setHeader(
        'Content-Security-Policy',
        "sandbox allow-scripts allow-forms allow-modals; default-src 'self' 'unsafe-inline' data: blob:; img-src * data: blob:; style-src 'self' 'unsafe-inline';",
      );
      res.send(html);
    } catch {
      res.status(400).type('text/plain').send('Invalid rebuilt application identifier.');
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
          error: 'Capture or upload at least one chart image (Monthly -> 1M) before running multimodal analysis.',
        });
        return;
      }
      const ny = getNyKillzoneStatus();
      const symbol = String(req.body?.symbol ?? 'CME_MINI:NQ1!');
      const analysis = await analyzeChartStackWithGemini({
        symbol,
        correlatedSymbol: req.body?.correlatedSymbol ? String(req.body.correlatedSymbol) : undefined,
        tradingViewInterval: req.body?.tradingViewInterval ? String(req.body.tradingViewInterval) : undefined,
        nyTime: ny.nyTime,
        killzone: ny.killzone,
        frames,
        anchorHigh: req.body?.anchorHigh !== undefined && req.body?.anchorHigh !== '' ? Number(req.body.anchorHigh) : undefined,
        anchorLow: req.body?.anchorLow !== undefined && req.body?.anchorLow !== '' ? Number(req.body.anchorLow) : undefined,
        notes: req.body?.notes ? String(req.body.notes) : undefined,
        chartStateSummary: req.body?.chartStateSummary ? String(req.body.chartStateSummary) : undefined,
      });

      appendCommand('JARVIS', `Completed 10-section Master Standard Analysis for ${symbol} (${frames.length} frames).`);
      res.json({ ok: true, analysis, ny });
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Chart analysis failed.';
      res.status(502).json({ ok: false, error: msg });
    }
  });

  app.get('/api/ict/live-candles', async (req, res) => {
    try {
      const symbol = String(req.query.symbol ?? 'CAPITALCOM:US100');
      const tf = String(req.query.tf ?? '5M');
      const correlated = typeof req.query.correlated === 'string' && req.query.correlated.trim()
        ? req.query.correlated.trim()
        : undefined;
      const snapshot = await fetchLiveMtfPairSnapshot(symbol, tf, correlated);
      res.json(snapshot);
    } catch (err) {
      res.status(500).json({
        ok: false,
        error: err instanceof Error ? err.message : 'Failed to fetch live candles.',
      });
    }
  });

  app.post('/api/ict/copilot-turn', async (req, res) => {
    try {
      const symbol = String(req.body?.symbol ?? 'CAPITALCOM:US100');
      const activeTimeframe = String(req.body?.activeTimeframe ?? '5M');
      const userMessage = String(req.body?.userMessage ?? '').trim();
      if (!userMessage) {
        res.status(400).json({ ok: false, error: 'userMessage is required.' });
        return;
      }
      const ny = getNyKillzoneStatus();
      const reply = await runIctCopilotTurnWithGemini({
        symbol,
        correlatedSymbol: req.body?.correlatedSymbol ? String(req.body.correlatedSymbol) : undefined,
        activeTimeframe,
        capturedTimeframes: Array.isArray(req.body?.capturedTimeframes) ? req.body.capturedTimeframes.map(String) : [],
        nyTime: ny.nyTime,
        killzone: ny.killzone,
        userMessage,
        history: Array.isArray(req.body?.history) ? req.body.history : [],
        activeFrame: req.body?.activeFrame?.dataBase64 ? req.body.activeFrame : undefined,
        liveMetricsSummary: req.body?.liveMetricsSummary ? String(req.body.liveMetricsSummary) : undefined,
      });

      appendCommand('USER', `[ICT Co-Pilot ${symbol} ${activeTimeframe}] ${userMessage}`);
      const updated = appendCommand('JARVIS', reply);
      res.json({ ok: true, reply, ny, state: updated });
    } catch (err) {
      res.status(502).json({
        ok: false,
        error: err instanceof Error ? err.message : 'ICT Co-Pilot request failed.',
      });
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
    const { createServer: createViteServer } = await import('vite');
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
