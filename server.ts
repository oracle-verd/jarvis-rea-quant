import 'dotenv/config';
import express from 'express';
import crypto from 'node:crypto';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  appendCommand,
  ensureWorkspaceSeeded,
  listArtifacts,
  listEvidenceReports,
  listRebuiltApps,
  readArtifactBytes,
  readEvidenceReportById,
  readRebuiltAppHtml,
  readState,
  saveArtifact,
  saveEvidenceReport,
  writeState,
  type JarvisMode,
} from './server/store.ts';
import {
  analyzeChartStackWithGemini,
  repairChartReportPricesWithGemini,
  runCommandWithGemini,
  runIctCopilotTurnWithGemini,
  synthesizeReaReportWithGemini,
  synthesizeSpeechWithGemini,
} from './server/geminiService.ts';
import {
  auditReportPriceIntegrity,
  computeVerifiedPriceEnvelope,
  filterFramesForSymbol,
} from './src/lib/priceIntegrity.ts';
import {
  deleteAssetAnalysis,
  formatAssetDossierForPrompt,
  formatIpdaLookbackSummary,
  formatIpdaTimeSummary,
  getAllTrackedWatchlistSpecs,
  getAssetDossier,
  getSmartMoneyAssetRadar,
  listAssetDossiers,
  listAssetDossierSummaries,
  recordAssetAnalysis,
  startAssetTrackerLoop,
  syncSmartMoneyWatchlistRadar,
  verifyAssetWithLiveMarket,
} from './server/assetLedger.ts';
import { getMacroBlackoutForSymbol, getMacroBlackoutsForSymbols } from './server/macroCalendarService.ts';
import {
  fetchFull8TfTelemetrySnapshot,
  fetchLiveMtfPairSnapshot,
  fetchLiveOhlcvCandles,
  fetchWeltradeSymbolsCatalog,
} from './server/marketDataService.ts';
import { exportFullVaultSnapshot, restoreVaultSnapshot } from './server/vaultPersistence.ts';
import {
  evaluateUnifiedDayTraderSuite,
  getDayTraderSkillStatus,
  runDayTraderCongressPtrCli,
  runDayTraderFactsCli,
  runDayTraderNewsCli,
  runPythonBudgetAndRiskCheck,
} from './server/dayTraderBridge.ts';
import { captureRealChartPixels, getChartChromiumPoolStatus } from './server/chartComputerUse.ts';
import { runSandboxedPython } from './server/pythonInterpreter.ts';
import { parseMasterAnalysisLevels } from './src/lib/ipdaEngine.ts';
import { computePerformanceMatrix } from './src/lib/performanceMatrix.ts';
import {
  type PropChallengePresetId,
  type PropEvaluationRules,
} from './src/lib/propCompliance.ts';
import { runDeepArtifactInspect, runEvmSandboxSimulation } from './server/evmForkSandbox.ts';
import { type SemanticCorpusKind, searchSemanticMemory } from './server/semanticMemory.ts';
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
import {
  addTradeToActiveWorkspace,
  applyRuleWeightToActiveWorkspace,
  attachBrokerExecutionToPosition,
  type BrokerAdapterId,
  closePaperPositionManually,
  computeWorkspaceCapitalMetrics,
  createWorkspaceAccount,
  evaluateAllWorkspacesPaperPositions,
  evaluateWorkspacePropEntryGate,
  getActiveWorkspace,
  getBrokerAdapterEnvStatus,
  listWorkspacesSummary,
  type LiveSymbolEvaluationInput,
  openPaperPositionInWorkspace,
  type ReadinessStepState,
  setWorkspaceAgentPauseOrCooldown,
  switchActiveWorkspace,
  updateWorkspaceBrokerGuard,
  updateWorkspacePropRules,
  updateWorkspaceQuantGuardSettings,
  updateWorkspaceReadinessStep,
} from './server/autonomousWorkspaceStore.ts';
import {
  readAutonomousHubState,
  runAutonomousCycleNow,
  runAutonomousTrainingEpochNow,
  runHistoricalBacktestRequest,
  runLiveWatchlistScan,
  setContinuousLoopEnabled,
  startAutonomousBrainLoop,
  startLiveTickStreamLoop,
} from './server/autonomousOrchestrator.ts';
import { routeGuardedBrokerOrder } from './server/brokerExecutionService.ts';
import { broadcastHudEvent, registerHudSseClient } from './server/liveStreamBus.ts';
import {
  getPublicTelegramStatus,
  sendTelegramAlert,
  type TelegramAlertToggles,
  updateTelegramConfig,
} from './server/telegramNotifier.ts';
import {
  getPublicWebPushStatus,
  removeWebPushSubscription,
  saveWebPushSubscription,
  sendWebPushAlert,
  updateWebPushSettings,
  type WebPushToggles,
} from './server/webPushNotifier.ts';
import { type RoutineRule } from './src/lib/mark57Protocol.ts';
import {
  analyzeIct2022Setup,
  type Bias,
  calculateDexterLabProjections,
  type Candle,
  getNyKillzoneStatus,
  normalizeTradingViewSymbol,
} from './src/lib/ictDexter.ts';
import {
  analyzeCoupled15m5m1m,
  analyzeFourHourPo3,
} from './src/lib/ictPo3MtfEngine.ts';
import { type CorrelationGuardMode, evaluateCorrelatedExposure } from './src/lib/quantGuards.ts';
import {
  ALLOWED_REA_PROBES,
  type AnalysisMode,
  isAllowedReaProbe,
  type ReaProbeId,
  validateArtifactName,
} from './src/lib/reaProtocol.ts';
import { extractReaDirective, validateRebuiltAppId } from './src/lib/targetSecurity.ts';
import { computeJournalStats, type FailureTag } from './src/lib/learningJournal.ts';
import { compactFramesPayload } from './src/lib/httpUtils.ts';
import { buildUnifiedIctSynthesis } from './src/lib/unifiedIctSynthesis.ts';
import { type WeltradeCategory } from './src/lib/weltradeFleet.ts';
import {
  analyzeSingleWeltradeFleetItem,
  getWeltradeFleetSnapshot,
  scanWeltradeFleetBatch,
  startWeltradeFleetBackgroundLoop,
} from './server/weltradeFleetService.ts';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PORT = Number(process.env.PORT) || 3000;
const VALID_MODES = new Set<JarvisMode>(['CORE', 'RE-LAB', 'ICT-DEXTER', 'LEARNING']);

const vaultHandoffTokens = new Map<
  string,
  { snapshot: Record<string, unknown>; expiresAtMs: number }
>();

async function startServer() {
  ensureWorkspaceSeeded();
  startRoutineScheduler();
  startAssetTrackerLoop();
  startAutonomousBrainLoop();
  startLiveTickStreamLoop();
  startWeltradeFleetBackgroundLoop();

  const app = express();
  app.use(express.json({ limit: '40mb' }));

  // Live Server-Sent Events Stream (Price ticks, Paper Desk updates & Sweep alerts)
  app.get('/api/stream', (req, res) => {
    const activeWorkspace = getActiveWorkspace();
    registerHudSseClient(req, res, {
      activeWorkspace,
      capitalMetrics: computeWorkspaceCapitalMetrics(activeWorkspace),
    });
  });

  // System & HUD State
  app.get('/api/state', (_req, res) => {
    const state = readState();
    const artifacts = listArtifacts();
    const logs = listEvidenceReports();
    const activeWorkspace = getActiveWorkspace();
    const workspaceList = listWorkspacesSummary();
    const ny = getNyKillzoneStatus();
    const telemetry = getHostTelemetry();
    const hub = readAutonomousHubState();

    res.json({
      ok: true,
      state,
      ny,
      artifacts,
      logsCount: logs.length,
      journalStats: computeJournalStats(activeWorkspace.trades),
      rebuiltApps: listRebuiltApps(),
      telemetry,
      activeWorkspace,
      workspaces: workspaceList.workspaces,
      capitalMetrics: computeWorkspaceCapitalMetrics(activeWorkspace),
      autonomousHub: {
        continuousLoopEnabled: hub.continuousLoopEnabled,
        cycleCount: hub.cycleCount,
        lastCycleUtc: hub.lastCycleUtc,
      },
    });
  });

  app.get('/api/telemetry', (_req, res) => {
    res.json({ ok: true, telemetry: getHostTelemetry() });
  });

  // Zero-Reset Full Vault Snapshot & Restore Routes
  app.get('/api/vault/snapshot', (_req, res) => {
    try {
      const exported = exportFullVaultSnapshot();
      res.json({ ok: true, ...exported });
    } catch (err) {
      res.status(500).json({
        ok: false,
        error: err instanceof Error ? err.message : 'Failed to export vault snapshot.',
      });
    }
  });

  app.post('/api/vault/restore', (req, res) => {
    try {
      const payload = req.body?.snapshot && typeof req.body.snapshot === 'object' ? req.body.snapshot : req.body;
      if (!payload || typeof payload !== 'object') {
        res.status(400).json({ ok: false, error: 'Valid vault snapshot object is required.' });
        return;
      }
      const restored = restoreVaultSnapshot(payload);
      appendCommand(
        'SYSTEM',
        `Vault synchronized (${restored.mergedWorkspacesCount} workspace(s), ${restored.mergedOpenPositionsCount} open position(s), ${restored.mergedDossiersCount} IPDA dossier(s)).`,
      );
      res.json({ ok: true, ...restored });
    } catch (err) {
      res.status(400).json({
        ok: false,
        error: err instanceof Error ? err.message : 'Failed to restore vault snapshot.',
      });
    }
  });

  // Cross-Device Short-Lived Vault Handoff Token (for Smart TV / Standalone PWAs without OAuth popups)
  app.post('/api/vault/handoff', (_req, res) => {
    try {
      const nowMs = Date.now();
      for (const [k, v] of vaultHandoffTokens.entries()) {
        if (v.expiresAtMs <= nowMs) vaultHandoffTokens.delete(k);
      }
      if (vaultHandoffTokens.size >= 25) {
        const oldestKey = vaultHandoffTokens.keys().next().value;
        if (oldestKey) vaultHandoffTokens.delete(oldestKey);
      }
      const rawHex = crypto.randomBytes(4).toString('hex').toUpperCase();
      const code = `${rawHex.slice(0, 4)}-${rawHex.slice(4, 8)}`;
      const exported = exportFullVaultSnapshot();
      const expiresAtMs = nowMs + 5 * 60_000;
      vaultHandoffTokens.set(code, {
        snapshot: exported.snapshot as unknown as Record<string, unknown>,
        expiresAtMs,
      });
      res.json({
        ok: true,
        code,
        expiresAtUtc: new Date(expiresAtMs).toISOString(),
      });
    } catch (err) {
      res.status(500).json({
        ok: false,
        error: err instanceof Error ? err.message : 'Failed to create handoff code.',
      });
    }
  });

  app.post('/api/vault/handoff/claim', (req, res) => {
    try {
      const normalizedCode = String(req.body?.code ?? '').trim().toUpperCase();
      const entry = vaultHandoffTokens.get(normalizedCode);
      if (!entry || entry.expiresAtMs <= Date.now()) {
        if (entry) vaultHandoffTokens.delete(normalizedCode);
        res.status(404).json({ ok: false, error: 'Handoff code invalid or expired (5-minute limit).' });
        return;
      }
      vaultHandoffTokens.delete(normalizedCode);
      const restored = restoreVaultSnapshot(entry.snapshot);
      appendCommand('SYSTEM', `Cross-device Vault handoff claimed (${normalizedCode}).`);
      res.json({ ok: true, ...restored, snapshot: entry.snapshot });
    } catch (err) {
      res.status(400).json({
        ok: false,
        error: err instanceof Error ? err.message : 'Failed to claim vault handoff.',
      });
    }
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
    const activeWs = getActiveWorkspace();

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
          tradeCount: activeWs.trades.length,
          appContextSummary: req.body?.appContextSummary ? String(req.body.appContextSummary) : undefined,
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

  app.post('/api/rea/deep-inspect', async (req, res) => {
    try {
      const artifactName = String(req.body?.artifactName ?? '').trim();
      if (!artifactName) {
        res.status(400).json({ ok: false, error: 'artifactName is required.' });
        return;
      }
      const inspection = await runDeepArtifactInspect(artifactName);
      res.json(inspection);
    } catch (err) {
      res.status(400).json({
        ok: false,
        error: err instanceof Error ? err.message : 'Deep artifact inspection failed.',
      });
    }
  });

  app.post('/api/rea/evm-sim', async (req, res) => {
    try {
      const artifactName = String(req.body?.artifactName ?? '').trim();
      if (!artifactName) {
        res.status(400).json({ ok: false, error: 'artifactName is required.' });
        return;
      }
      const state = readState();
      const sandboxVerified =
        typeof req.body?.sandboxVerified === 'boolean' ? req.body.sandboxVerified : state.sandboxVerified;
      const forkRpcUrl = req.body?.forkRpcUrl ? String(req.body.forkRpcUrl) : undefined;
      const result = await runEvmSandboxSimulation({
        artifactName,
        sandboxVerified,
        forkRpcUrl,
      });
      res.status(result.status === 'blocked' ? 403 : 200).json(result);
    } catch (err) {
      res.status(400).json({
        ok: false,
        error: err instanceof Error ? err.message : 'EVM fork simulation failed.',
      });
    }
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
      const sym = String(req.body?.symbol ?? 'NQ1!');
      const tf = String(req.body?.timeframe ?? '5M');
      const kz = String(req.body?.sessionKillzone ?? getNyKillzoneStatus().killzone);
      const bias = (String(req.body?.htfBias ?? 'BEARISH').toUpperCase() as Bias) || 'BEARISH';
      const slBuf = Number(req.body?.slBuffer ?? 0);
      const prec = Number(req.body?.precision ?? 2);

      const analysis = analyzeIct2022Setup({
        candles,
        symbol: sym,
        timeframe: tf,
        sessionKillzone: kz,
        htfBias: bias,
        anchorHigh: req.body?.anchorHigh !== undefined && req.body?.anchorHigh !== '' ? Number(req.body.anchorHigh) : undefined,
        anchorLow: req.body?.anchorLow !== undefined && req.body?.anchorLow !== '' ? Number(req.body.anchorLow) : undefined,
        slBuffer: slBuf,
        swingLookback: Number(req.body?.swingLookback ?? 2),
        precision: prec,
      });

      const candles4h = Array.isArray(req.body?.candles4h) ? (req.body.candles4h as Candle[]) : [];
      const candles15m = Array.isArray(req.body?.candles15m) ? (req.body.candles15m as Candle[]) : [];
      const candles5m = Array.isArray(req.body?.candles5m) ? (req.body.candles5m as Candle[]) : tf.toUpperCase() === '5M' ? candles : [];
      const candles1m = Array.isArray(req.body?.candles1m) ? (req.body.candles1m as Candle[]) : tf.toUpperCase() === '1M' ? candles : [];

      const fourHourPo3 =
        candles4h.length >= 3
          ? analyzeFourHourPo3({
              candles4h,
              livePrice: candles1m.slice(-1)[0]?.close ?? candles.slice(-1)[0]?.close ?? null,
              precision: prec,
            })
          : null;

      const coupledMtf =
        candles15m.length >= 5 || candles5m.length >= 5 || candles1m.length >= 5
          ? analyzeCoupled15m5m1m({
              symbol: sym,
              candles15m,
              candles5m,
              candles1m,
              candles4h,
              fourHourPo3,
              htfDailyBias: bias,
              slBuffer: slBuf,
              precision: prec,
              sessionKillzone: kz,
            })
          : null;

      res.json({
        ...analysis,
        fourHourPo3,
        coupledMtf,
      });
    } catch (err) {
      res.status(400).json({ ok: false, error: err instanceof Error ? err.message : 'Candle analysis failed.' });
    }
  });

  app.post('/api/ict/analyze-charts', async (req, res) => {
    try {
      const rawFrames = req.body?.frames;
      if (!Array.isArray(rawFrames) || rawFrames.length === 0) {
        res.status(400).json({
          ok: false,
          error: 'Capture or upload at least one chart image (Monthly -> 1M) before running multimodal analysis.',
        });
        return;
      }
      const ny = getNyKillzoneStatus();
      const symbol = String(req.body?.symbol ?? 'CAPITALCOM:US100');
      const correlatedSymbol = req.body?.correlatedSymbol ? String(req.body.correlatedSymbol) : undefined;
      const tradingViewInterval = req.body?.tradingViewInterval ? String(req.body.tradingViewInterval) : '5M';
      const accountBudgetUsd = Number(req.body?.accountBudgetUsd ?? 5000);

      const { matching: frames, rejectedCount } = filterFramesForSymbol(rawFrames, symbol);
      if (frames.length === 0) {
        res.status(422).json({
          ok: false,
          error: `Rejected ${rejectedCount} frame(s) belonging to another symbol. Capture or upload chart frames strictly for ${symbol}.`,
        });
        return;
      }

      const [fullMtf, liveSnap, realRenderedChart] = await Promise.all([
        fetchFull8TfTelemetrySnapshot(symbol, correlatedSymbol).catch(() => null),
        fetchLiveMtfPairSnapshot(symbol, tradingViewInterval, correlatedSymbol).catch(() => null),
        Promise.race([
          captureRealChartPixels({
            symbol,
            timeframe: tradingViewInterval,
            theme: 'dark',
          }).catch(() => null),
          new Promise<null>((resolve) => setTimeout(() => resolve(null), 4_500)),
        ]),
      ]);

      const envelope = computeVerifiedPriceEnvelope({
        symbol,
        precision: fullMtf?.precision ?? liveSnap?.primary?.precision ?? 2,
        feeds: [
          ...Object.values(fullMtf?.feedsByTf ?? {}),
          ...(liveSnap?.primary ? [liveSnap.primary] : []),
        ],
        liveQuote: fullMtf?.liveQuote ?? liveSnap?.primary?.liveQuote ?? null,
      });

      const hasManualScreenshots = frames.some(
        (f: { source?: string; dataBase64?: string }) =>
          f?.source !== 'live_feed' && typeof f?.dataBase64 === 'string' && f.dataBase64.length > 0,
      );

      if (!envelope && !hasManualScreenshots) {
        res.status(422).json({
          ok: false,
          error: `Live OHLC bars and real-time quote for ${symbol} could not be verified loaded yet (upstream feed unavailable/cooldown). Wait briefly and click Sync 5M, or paste/attach verified screenshots of ${symbol}.`,
        });
        return;
      }

      const verifiedPriceEnvelopeSummary = envelope
        ? [
            `Verified Asset: ${envelope.symbol} (${envelope.quoteSource})`,
            `Verified Price Bounds: Low=${envelope.minLow.toFixed(envelope.precision)} | High=${envelope.maxHigh.toFixed(envelope.precision)} | Latest Price=${envelope.lastClose.toFixed(envelope.precision)}`,
            `Verified Timeframes: ${envelope.verifiedTimeframes.join(', ')}`,
          ].join('\n')
        : undefined;

      const assetDossierContext = formatAssetDossierForPrompt(symbol);
      const ipdaTimeSummary = (fullMtf?.ipdaTime ?? liveSnap?.ipdaTime)
        ? formatIpdaTimeSummary((fullMtf?.ipdaTime ?? liveSnap?.ipdaTime)!)
        : undefined;
      const ipdaLookbackSummary = formatIpdaLookbackSummary(fullMtf?.ipdaLookback ?? liveSnap?.ipdaLookback);

      let dayTraderPrecheckPrompt: string | undefined;
      if (fullMtf?.simulationCandles && fullMtf.simulationCandles.length >= 12) {
        const simDossier =
          fullMtf.dossiersByTf[fullMtf.simulationTimeframe] ?? fullMtf.dossiersByTf['5M'] ?? fullMtf.dossiersByTf['15M'];
        const lastC = fullMtf.simulationCandles[fullMtf.simulationCandles.length - 1].close;
        const rangeSpan = simDossier
          ? Math.max(simDossier.metrics.rangeHigh - simDossier.metrics.rangeLow, lastC * 0.002)
          : lastC * 0.004;
        const dir = simDossier?.bias === 'BULLISH' ? 'BULLISH' : 'BEARISH';
        const sl = dir === 'BULLISH' ? lastC - rangeSpan * 0.25 : lastC + rangeSpan * 0.25;
        const tp = dir === 'BULLISH' ? lastC + rangeSpan * 0.5 : lastC - rangeSpan * 0.5;
        dayTraderPrecheckPrompt = evaluateUnifiedDayTraderSuite({
          candles: fullMtf.simulationCandles,
          symbol,
          timeframe: fullMtf.simulationTimeframe,
          direction: dir,
          entry: lastC,
          stopLoss: Number(sl.toFixed(fullMtf.precision)),
          takeProfit: Number(tp.toFixed(fullMtf.precision)),
          accountBudgetUsd: Number.isFinite(accountBudgetUsd) ? accountBudgetUsd : 5000,
          maxRiskPct: readState().maxRiskPct,
          precision: fullMtf.precision,
        }).promptDigest;
      }

      const compactInputFrames = compactFramesPayload(frames, 8, 8_500_000);
      const enrichedFrames =
        realRenderedChart?.ok && realRenderedChart.dataBase64
          ? [
              {
                timeframe: `${tradingViewInterval} (REAL TERMINAL PIXELS)`,
                symbol,
                mimeType: realRenderedChart.mimeType,
                dataBase64: realRenderedChart.dataBase64,
                capturedAtNy: ny.nyTime,
              },
              ...compactInputFrames,
            ]
          : compactInputFrames;

      let analysis = await analyzeChartStackWithGemini({
        symbol,
        correlatedSymbol,
        tradingViewInterval,
        nyTime: ny.nyTime,
        killzone: ny.killzone,
        frames: enrichedFrames,
        anchorHigh: req.body?.anchorHigh !== undefined && req.body?.anchorHigh !== '' ? Number(req.body.anchorHigh) : undefined,
        anchorLow: req.body?.anchorLow !== undefined && req.body?.anchorLow !== '' ? Number(req.body.anchorLow) : undefined,
        notes: req.body?.notes ? String(req.body.notes) : undefined,
        chartStateSummary: req.body?.chartStateSummary ? String(req.body.chartStateSummary) : undefined,
        assetDossierContext,
        ipdaTimeSummary,
        ipdaLookbackSummary,
        fullMtfTelemetrySummary: fullMtf?.summaryText,
        dayTraderRiskSummary: dayTraderPrecheckPrompt,
        quantModelSummary: req.body?.quantModelSummary ? String(req.body.quantModelSummary) : undefined,
        verifiedPriceEnvelopeSummary,
        appContextSummary: req.body?.appContextSummary ? String(req.body.appContextSummary) : undefined,
      });

      if (envelope) {
        let integrity = auditReportPriceIntegrity({ reportText: analysis, envelope });
        if (!integrity.ok) {
          analysis = await repairChartReportPricesWithGemini({
            symbol,
            draftReport: analysis,
            suspiciousPrices: integrity.suspiciousPrices,
            verifiedPriceEnvelopeSummary: verifiedPriceEnvelopeSummary!,
            fullMtfTelemetrySummary: fullMtf?.summaryText,
          });
          integrity = auditReportPriceIntegrity({ reportText: analysis, envelope });
          if (!integrity.ok) {
            res.status(422).json({
              ok: false,
              error: integrity.reason ?? `Price integrity guard blocked corrupted levels for ${symbol}.`,
            });
            return;
          }
        }
      }

      const recorded = recordAssetAnalysis({
        symbol,
        sourceKind: '10_SECTION_MASTER',
        timeframesCaptured: frames.map((f: { timeframe?: string }) => String(f.timeframe ?? 'Chart')),
        rawAnalysis: analysis,
        lastKnownPrice:
          liveSnap?.primary?.metrics?.lastClose ??
          fullMtf?.simulationCandles.slice(-1)[0]?.close ??
          envelope?.lastClose ??
          null,
        fallbackEquilibrium:
          fullMtf?.ipdaLookback?.activeEquilibrium50 ??
          liveSnap?.ipdaLookback?.activeEquilibrium50 ??
          liveSnap?.primary?.metrics?.equilibrium50,
      });

      // Validate the parsed Section 10 plan through Day-Trader-Skill Monte Carlo & Risk Gate
      const parsedPlan = parseMasterAnalysisLevels(analysis);
      let dayTraderValidation = null;
      if (
        fullMtf?.simulationCandles &&
        fullMtf.simulationCandles.length >= 12 &&
        parsedPlan.entryPrice !== null &&
        parsedPlan.stopLoss !== null &&
        (parsedPlan.tp2 ?? parsedPlan.tp1) !== null &&
        parsedPlan.bias !== 'NEUTRAL'
      ) {
        dayTraderValidation = evaluateUnifiedDayTraderSuite({
          candles: fullMtf.simulationCandles,
          symbol,
          timeframe: fullMtf.simulationTimeframe,
          direction: parsedPlan.bias,
          entry: parsedPlan.entryPrice,
          stopLoss: parsedPlan.stopLoss,
          takeProfit: (parsedPlan.tp2 ?? parsedPlan.tp1)!,
          accountBudgetUsd: Number.isFinite(accountBudgetUsd) ? accountBudgetUsd : 5000,
          maxRiskPct: readState().maxRiskPct,
          precision: fullMtf.precision,
        });
      }

      const macroAssessment = await getMacroBlackoutForSymbol(symbol).catch(() => null);
      const liveCandlesForDex = fullMtf?.simulationCandles ?? liveSnap?.primary?.candles ?? [];
      const dexFromMtf =
        liveCandlesForDex.length >= 10
          ? analyzeIct2022Setup({
              candles: liveCandlesForDex,
              symbol,
              timeframe: fullMtf?.simulationTimeframe ?? '5M',
              sessionKillzone: ny.killzone,
              htfBias:
                fullMtf?.dossiersByTf?.['4H']?.bias === 'BULLISH' || fullMtf?.dossiersByTf?.['Daily']?.bias === 'BULLISH'
                  ? 'BULLISH'
                  : fullMtf?.dossiersByTf?.['4H']?.bias === 'BEARISH' || fullMtf?.dossiersByTf?.['Daily']?.bias === 'BEARISH'
                    ? 'BEARISH'
                    : parsedPlan.bias !== 'NEUTRAL'
                      ? parsedPlan.bias
                      : 'NO_TRADE_WAIT',
              precision: fullMtf?.precision ?? liveSnap?.primary?.precision ?? 2,
            })
          : null;

      const unifiedSynthesis = buildUnifiedIctSynthesis({
        symbol,
        correlatedSymbol,
        timeframe: tradingViewInterval,
        livePrice:
          liveSnap?.primary?.metrics?.lastClose ??
          fullMtf?.simulationCandles.slice(-1)[0]?.close ??
          envelope?.lastClose ??
          null,
        precision: fullMtf?.precision ?? liveSnap?.primary?.precision ?? 2,
        dossiersByTf: fullMtf?.dossiersByTf ?? null,
        dexterAnalysis: dexFromMtf,
        fourHourPo3: fullMtf?.fourHourPo3 ?? liveSnap?.fourHourPo3 ?? null,
        coupledMtf: fullMtf?.coupled15m5m1m ?? liveSnap?.coupled15m5m1m ?? null,
        masterReportMarkdown: analysis,
        ipdaLookback: fullMtf?.ipdaLookback ?? liveSnap?.ipdaLookback ?? null,
        ipdaTime: fullMtf?.ipdaTime ?? liveSnap?.ipdaTime ?? null,
        macroAssessment: macroAssessment?.assessment ?? null,
        dayTraderSuite: dayTraderValidation,
        assetDossier: recorded.dossier,
        smtComparisonSummary: liveSnap?.smtComparisonSummary ?? null,
        maxWorkspaceRiskPct: readState().maxRiskPct,
      });

      appendCommand('JARVIS', `Completed 10-Section + 9.5 Master Standard Analysis for ${recorded.dossier.symbol} (${frames.length} frames) -> Asset Dossier updated.`);
      res.json({
        ok: true,
        analysis,
        ny,
        dossier: recorded.dossier,
        recordedAnalysis: recorded.record,
        dayTraderValidation,
        unifiedSynthesis,
        dossiersByTf: fullMtf?.dossiersByTf ?? null,
        fourHourPo3: fullMtf?.fourHourPo3 ?? null,
        coupledMtf: fullMtf?.coupled15m5m1m ?? null,
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Chart analysis failed.';
      res.status(502).json({ ok: false, error: msg });
    }
  });

  // jakeschincariol/day-trader-skill Endpoints
  app.get('/api/ict/day-trader-skill/status', async (_req, res) => {
    try {
      const status = await getDayTraderSkillStatus();
      res.json({ ok: true, status });
    } catch (err) {
      res.status(500).json({ ok: false, error: err instanceof Error ? err.message : 'Status check failed.' });
    }
  });

  app.post('/api/ict/day-trader-skill/simulate', async (req, res) => {
    try {
      const symbol = String(req.body?.symbol ?? 'CAPITALCOM:US100');
      const tf = String(req.body?.timeframe ?? '5M');
      const direction = String(req.body?.direction ?? 'BEARISH').toUpperCase() === 'BULLISH' ? 'BULLISH' : 'BEARISH';
      const entry = Number(req.body?.entry);
      const stopLoss = Number(req.body?.stopLoss);
      const takeProfit = Number(req.body?.takeProfit);
      const accountBudgetUsd = Number(req.body?.accountBudgetUsd ?? 5000);
      const maxRiskPct = Math.min(1.0, Math.max(0.1, Number(req.body?.maxRiskPct ?? readState().maxRiskPct)));
      const replays = Math.min(10000, Math.max(250, Number(req.body?.replays ?? 2000)));

      if (!Number.isFinite(entry) || !Number.isFinite(stopLoss) || !Number.isFinite(takeProfit)) {
        res.status(400).json({ ok: false, error: 'Valid numeric entry, stopLoss, and takeProfit are required.' });
        return;
      }

      let candles: Candle[] = Array.isArray(req.body?.candles) ? (req.body.candles as Candle[]) : [];
      let precision = Number(req.body?.precision ?? 2);
      if (candles.length < 10) {
        const live = await fetchLiveOhlcvCandles(symbol, tf);
        if (live.ok && live.candles.length >= 10) {
          candles = live.candles;
          precision = live.precision;
        }
      }

      const suite = evaluateUnifiedDayTraderSuite({
        candles,
        symbol,
        timeframe: tf,
        direction,
        entry,
        stopLoss,
        takeProfit,
        accountBudgetUsd,
        maxRiskPct,
        replays,
        precision,
      });

      const pythonCheck = await runPythonBudgetAndRiskCheck({
        ticker: symbol,
        entry,
        stopLoss,
        takeProfit,
        accountBudgetUsd,
        maxLossPerTradeUsd: Number(((accountBudgetUsd * maxRiskPct) / 100).toFixed(2)),
      }).catch(() => null);

      res.json({
        ok: true,
        ...suite,
        pythonEquityCheck: pythonCheck?.ok ? pythonCheck : null,
      });
    } catch (err) {
      res.status(400).json({ ok: false, error: err instanceof Error ? err.message : 'Simulation failed.' });
    }
  });

  app.post('/api/ict/day-trader-skill/research', async (req, res) => {
    try {
      const action = String(req.body?.action ?? 'news');
      const ticker = String(req.body?.ticker ?? 'NVDA');
      const member = String(req.body?.member ?? 'pelosi');

      if (action === 'facts') {
        const out = await runDayTraderFactsCli(ticker);
        res.json(out);
        return;
      }
      if (action === 'ptr') {
        const out = await runDayTraderCongressPtrCli(member);
        res.json(out);
        return;
      }
      const tickers = Array.isArray(req.body?.tickers)
        ? req.body.tickers.map(String)
        : ticker.split(/[,\s]+/).filter(Boolean);
      const out = await runDayTraderNewsCli(tickers);
      res.json(out);
    } catch (err) {
      res.status(400).json({ ok: false, error: err instanceof Error ? err.message : 'Research lookup failed.' });
    }
  });

  app.get('/api/ict/weltrade/symbols', async (_req, res) => {
    try {
      const symbols = await fetchWeltradeSymbolsCatalog();
      res.json({ ok: true, count: symbols.length, symbols });
    } catch (err) {
      res.status(502).json({
        ok: false,
        symbols: [],
        error: err instanceof Error ? err.message : 'Failed to fetch Weltrade symbol catalog.',
      });
    }
  });

  app.get('/api/weltrade/fleet', async (req, res) => {
    try {
      const refreshQuotes = req.query.quotes === '1' || req.query.quotes === 'true';
      const fleet = await getWeltradeFleetSnapshot(refreshQuotes);
      res.json(fleet);
    } catch (err) {
      res.status(500).json({
        ok: false,
        error: err instanceof Error ? err.message : 'Failed to load Weltrade SyntX fleet.',
      });
    }
  });

  app.post('/api/weltrade/fleet/scan', async (req, res) => {
    try {
      const category = (req.body?.category ? String(req.body.category) : 'ALL') as WeltradeCategory | 'ALL';
      const limit = req.body?.limit !== undefined ? Number(req.body.limit) : 10;
      const fleet = await scanWeltradeFleetBatch({ category, limit });
      res.json(fleet);
    } catch (err) {
      res.status(500).json({
        ok: false,
        error: err instanceof Error ? err.message : 'Weltrade SyntX fleet scan failed.',
      });
    }
  });

  app.post('/api/weltrade/fleet/analyze-one', async (req, res) => {
    try {
      const symbol = String(req.body?.symbol ?? '').trim();
      if (!symbol) {
        res.status(400).json({ ok: false, error: 'symbol is required.' });
        return;
      }
      const result = await analyzeSingleWeltradeFleetItem(symbol);
      res.status(result.ok ? 200 : 404).json(result);
    } catch (err) {
      res.status(500).json({
        ok: false,
        error: err instanceof Error ? err.message : 'Failed to analyze Weltrade instrument.',
      });
    }
  });

  app.get('/api/ict/live-candles', async (req, res) => {
    try {
      const symbol = String(req.query.symbol ?? 'CAPITALCOM:US100');
      const tf = String(req.query.tf ?? '5M');
      const correlated = typeof req.query.correlated === 'string' && req.query.correlated.trim()
        ? req.query.correlated.trim()
        : undefined;
      const includeCoupled = req.query.coupled === '1' || req.query.coupled === 'true';
      const snapshot = await fetchLiveMtfPairSnapshot(symbol, tf, correlated, { includeCoupled });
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
      const correlatedSymbol = req.body?.correlatedSymbol ? String(req.body.correlatedSymbol) : undefined;
      const ny = getNyKillzoneStatus();
      const liveSnap = await fetchLiveMtfPairSnapshot(symbol, activeTimeframe, correlatedSymbol).catch(() => null);
      const assetDossierContext = formatAssetDossierForPrompt(symbol);
      const ipdaTimeSummary = liveSnap?.ipdaTime ? formatIpdaTimeSummary(liveSnap.ipdaTime) : undefined;
      const ipdaLookbackSummary = formatIpdaLookbackSummary(liveSnap?.ipdaLookback);
      const activeDossierLine = liveSnap?.primary?.ictDossier?.summaryLine;

      const reply = await runIctCopilotTurnWithGemini({
        symbol,
        correlatedSymbol,
        activeTimeframe,
        capturedTimeframes: Array.isArray(req.body?.capturedTimeframes) ? req.body.capturedTimeframes.map(String) : [],
        nyTime: ny.nyTime,
        killzone: ny.killzone,
        userMessage,
        history: Array.isArray(req.body?.history) ? req.body.history : [],
        activeFrame: req.body?.activeFrame?.dataBase64 ? req.body.activeFrame : undefined,
        liveMetricsSummary: req.body?.liveMetricsSummary ? String(req.body.liveMetricsSummary) : undefined,
        assetDossierContext,
        ipdaTimeSummary,
        ipdaLookbackSummary,
        fullMtfTelemetrySummary: activeDossierLine,
        appContextSummary: req.body?.appContextSummary ? String(req.body.appContextSummary) : undefined,
      });

      appendCommand('USER', `[ICT Co-Pilot ${symbol} ${activeTimeframe}] ${userMessage}`);
      const updated = appendCommand('JARVIS', reply);
      res.json({ ok: true, reply, ny, state: updated, dossier: getAssetDossier(symbol) });
    } catch (err) {
      res.status(502).json({
        ok: false,
        error: err instanceof Error ? err.message : 'ICT Co-Pilot request failed.',
      });
    }
  });

  // Persistent Per-Asset IPDA Memory Dossier & Outcome Learning Routes
  app.get('/api/ict/asset-ledger', async (req, res) => {
    try {
      const symbol = typeof req.query.symbol === 'string' && req.query.symbol.trim() ? req.query.symbol.trim() : null;
      const summaries = listAssetDossierSummaries();
      const dossiers = listAssetDossiers();
      const activeDossier = symbol ? getAssetDossier(symbol) : null;
      res.json({
        ok: true,
        summaries,
        dossiers,
        dossier: activeDossier,
      });
    } catch (err) {
      res.status(500).json({
        ok: false,
        error: err instanceof Error ? err.message : 'Failed to load IPDA asset ledger.',
      });
    }
  });

  app.post('/api/ict/asset-ledger/log-thesis', async (req, res) => {
    try {
      const symbol = String(req.body?.symbol ?? '').trim();
      if (!symbol) {
        res.status(400).json({ ok: false, error: 'Symbol is required.' });
        return;
      }

      const rawText = String(req.body?.rawAnalysis ?? req.body?.narrativeSummary ?? '').trim() || `Manual IPDA thesis for ${symbol}`;
      const recorded = recordAssetAnalysis({
        symbol,
        sourceKind: (String(req.body?.sourceKind ?? 'MANUAL_THESIS') as '10_SECTION_MASTER' | 'QUANT_ENGINE' | 'COPILOT_THESIS' | 'MANUAL_THESIS'),
        timeframesCaptured: Array.isArray(req.body?.timeframesCaptured)
          ? req.body.timeframesCaptured.map(String)
          : ['5M'],
        rawAnalysis: rawText,
        scenario: req.body?.scenario ? String(req.body.scenario) : undefined,
        bias: req.body?.bias ? (String(req.body.bias).toUpperCase() as 'BULLISH' | 'BEARISH' | 'NEUTRAL') : undefined,
        ipdaPhase: req.body?.ipdaPhase ? String(req.body.ipdaPhase) : undefined,
        poiZone: req.body?.poiZone ? String(req.body.poiZone) : undefined,
        entryPrice: req.body?.entryPrice !== undefined && req.body?.entryPrice !== '' && req.body?.entryPrice !== null ? Number(req.body.entryPrice) : undefined,
        stopLoss: req.body?.stopLoss !== undefined && req.body?.stopLoss !== '' && req.body?.stopLoss !== null ? Number(req.body.stopLoss) : undefined,
        tp1: req.body?.tp1 !== undefined && req.body?.tp1 !== '' && req.body?.tp1 !== null ? Number(req.body.tp1) : undefined,
        tp2: req.body?.tp2 !== undefined && req.body?.tp2 !== '' && req.body?.tp2 !== null ? Number(req.body.tp2) : undefined,
        tp3: req.body?.tp3 !== undefined && req.body?.tp3 !== '' && req.body?.tp3 !== null ? Number(req.body.tp3) : undefined,
        confluenceScore: req.body?.confluenceScore !== undefined ? Number(req.body.confluenceScore) : undefined,
        invalidationRule: req.body?.invalidationRule ? String(req.body.invalidationRule) : undefined,
        narrativeSummary: req.body?.narrativeSummary ? String(req.body.narrativeSummary) : undefined,
        lastKnownPrice: req.body?.lastKnownPrice !== undefined ? Number(req.body.lastKnownPrice) : undefined,
      });

      appendCommand('JARVIS', `Logged IPDA thesis to ${recorded.dossier.symbol} Asset Dossier (Entry ${recorded.record.entryPrice ?? 'n/a'} / SL ${recorded.record.stopLoss ?? 'n/a'}).`);
      res.json({
        ok: true,
        dossier: recorded.dossier,
        record: recorded.record,
        summaries: listAssetDossierSummaries(),
      });
    } catch (err) {
      res.status(400).json({
        ok: false,
        error: err instanceof Error ? err.message : 'Failed to log asset thesis.',
      });
    }
  });

  app.post('/api/ict/asset-ledger/verify', async (req, res) => {
    try {
      const symbol = String(req.body?.symbol ?? '').trim();
      if (!symbol) {
        res.status(400).json({ ok: false, error: 'Symbol is required.' });
        return;
      }
      const result = await verifyAssetWithLiveMarket(symbol, {
        auditLatestWithGemini: req.body?.auditLatestWithGemini !== false,
      });
      res.json({
        ...result,
        summaries: listAssetDossierSummaries(),
      });
    } catch (err) {
      res.status(500).json({
        ok: false,
        error: err instanceof Error ? err.message : 'Failed to verify asset outcomes.',
      });
    }
  });

  app.delete('/api/ict/asset-ledger/:symbol/:id', (req, res) => {
    const symbol = decodeURIComponent(String(req.params.symbol ?? ''));
    const id = String(req.params.id ?? '');
    const dossier = deleteAssetAnalysis(symbol, id);
    res.json({
      ok: Boolean(dossier),
      dossier,
      summaries: listAssetDossierSummaries(),
    });
  });

  app.get('/api/ict/asset-radar', (_req, res) => {
    try {
      const hub = readAutonomousHubState();
      const radar = getSmartMoneyAssetRadar(hub.lastScannerResult?.assets ?? []);
      res.json({
        ok: true,
        radar,
        ny: getNyKillzoneStatus(),
        lastScannerUtc: hub.lastScannerResult?.scannedAtUtc ?? null,
      });
    } catch (err) {
      res.status(500).json({
        ok: false,
        error: err instanceof Error ? err.message : 'Failed to build Smart Money asset radar.',
      });
    }
  });

  app.post('/api/ict/asset-radar/sync', async (req, res) => {
    try {
      const hub = readAutonomousHubState();
      const symbol = typeof req.body?.symbol === 'string' ? req.body.symbol.trim() : undefined;
      const addSymbol = typeof req.body?.addSymbol === 'string' ? req.body.addSymbol.trim() : undefined;
      const radar = await syncSmartMoneyWatchlistRadar({
        symbol: symbol || undefined,
        addSymbol: addSymbol || undefined,
        scannerAssets: hub.lastScannerResult?.assets ?? [],
      });
      if (addSymbol) {
        appendCommand('JARVIS', `Added ${addSymbol} to Living Smart Money Asset Radar.`);
      }
      res.json({
        ok: true,
        radar,
        ny: getNyKillzoneStatus(),
      });
    } catch (err) {
      res.status(500).json({
        ok: false,
        error: err instanceof Error ? err.message : 'Failed to sync Smart Money asset radar.',
      });
    }
  });

  // Continuous Learning Journal Routes (Scoped to Active Workspace)
  app.get('/api/journal', (_req, res) => {
    const ws = getActiveWorkspace();
    res.json({
      ok: true,
      trades: ws.trades,
      ruleWeights: ws.ruleWeights,
      stats: computeJournalStats(ws.trades),
    });
  });

  app.post('/api/journal/trades', (req, res) => {
    try {
      const symbol = String(req.body?.symbol ?? '').trim();
      if (!symbol) {
        res.status(400).json({ ok: false, error: 'Symbol is required.' });
        return;
      }

      const result = addTradeToActiveWorkspace({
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

      appendCommand('JARVIS', `Logged ${result.trade.symbol} (${result.trade.rMultiple}R) -> ${result.trade.quadrant}`);
      res.json({
        ok: true,
        trade: result.trade,
        trades: result.trades,
        ruleWeights: result.ruleWeights,
        stats: result.stats,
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
      const result = applyRuleWeightToActiveWorkspace({
        ruleKey,
        proposedDelta: Number(req.body?.proposedDelta ?? 0),
        evidenceSampleCount: Number(req.body?.evidenceSampleCount ?? 0),
        minSamplesRequired: Number(req.body?.minSamplesRequired ?? 20),
        rationale: String(req.body?.rationale ?? 'Manual rule calibration review'),
      });
      res.json({
        ok: true,
        updatedRule: result.updatedRule,
        ruleWeights: result.ruleWeights,
      });
    } catch (err) {
      res.status(400).json({ ok: false, error: err instanceof Error ? err.message : 'Weight proposal failed.' });
    }
  });

  app.get('/api/journal/matrix', (_req, res) => {
    const activeWorkspace = getActiveWorkspace();
    res.json({
      ok: true,
      workspaceId: activeWorkspace.id,
      workspaceName: activeWorkspace.name,
      matrix: computePerformanceMatrix(activeWorkspace.trades),
    });
  });

  app.get('/api/memory/semantic', async (req, res) => {
    try {
      const query = typeof req.query.q === 'string' ? req.query.q : '';
      const limit = req.query.limit ? Math.max(1, Math.min(30, Number(req.query.limit))) : 12;
      const corpusRaw = typeof req.query.corpus === 'string' ? req.query.corpus.toUpperCase() : 'ALL';
      const corpusFilter: SemanticCorpusKind | 'ALL' =
        corpusRaw === 'MEMORY' || corpusRaw === 'TRADE' || corpusRaw === 'DOSSIER' || corpusRaw === 'RE_LEDGER'
          ? corpusRaw
          : 'ALL';
      const result = await searchSemanticMemory({
        query,
        limit,
        corpusFilter,
      });
      res.json(result);
    } catch (err) {
      res.status(500).json({
        ok: false,
        error: err instanceof Error ? err.message : 'Semantic memory search failed.',
      });
    }
  });

  // Multi-Account Isolated Workspaces
  app.get('/api/workspaces', (_req, res) => {
    const summary = listWorkspacesSummary();
    res.json({
      ok: true,
      ...summary,
      capitalMetrics: computeWorkspaceCapitalMetrics(summary.activeWorkspace),
      brokerEnvStatus: getBrokerAdapterEnvStatus(),
    });
  });

  app.post('/api/workspaces/switch', (req, res) => {
    try {
      const workspaceId = String(req.body?.workspaceId ?? '').trim();
      const activeWorkspace = switchActiveWorkspace(workspaceId);
      const summary = listWorkspacesSummary();
      appendCommand('SYSTEM', `Switched active workspace to ${activeWorkspace.name} ($${activeWorkspace.startingCapitalUsd.toLocaleString()}).`);
      res.json({
        ok: true,
        activeWorkspace,
        workspaces: summary.workspaces,
        capitalMetrics: computeWorkspaceCapitalMetrics(activeWorkspace),
        trades: activeWorkspace.trades,
        ruleWeights: activeWorkspace.ruleWeights,
        stats: computeJournalStats(activeWorkspace.trades),
      });
    } catch (err) {
      res.status(404).json({ ok: false, error: err instanceof Error ? err.message : 'Workspace switch failed.' });
    }
  });

  app.post('/api/workspaces/create', (req, res) => {
    try {
      const activeWorkspace = createWorkspaceAccount({
        name: String(req.body?.name ?? ''),
        accountLabel: req.body?.accountLabel ? String(req.body.accountLabel) : undefined,
        focusAsset: req.body?.focusAsset ? String(req.body.focusAsset) : undefined,
        startingCapitalUsd: Number(req.body?.startingCapitalUsd ?? 50_000),
        maxRiskPct: Number(req.body?.maxRiskPct ?? 1.0),
      });
      const summary = listWorkspacesSummary();
      appendCommand('SYSTEM', `Created workspace ${activeWorkspace.name} ($${activeWorkspace.startingCapitalUsd.toLocaleString()} | Max ${activeWorkspace.maxRiskPct}% risk).`);
      res.json({
        ok: true,
        activeWorkspace,
        workspaces: summary.workspaces,
        capitalMetrics: computeWorkspaceCapitalMetrics(activeWorkspace),
        trades: activeWorkspace.trades,
        ruleWeights: activeWorkspace.ruleWeights,
        stats: computeJournalStats(activeWorkspace.trades),
      });
    } catch (err) {
      res.status(400).json({ ok: false, error: err instanceof Error ? err.message : 'Workspace creation failed.' });
    }
  });

  // Guided 4-Step Pre-Killzone Readiness Accordion
  app.post('/api/readiness', (req, res) => {
    try {
      const activeWorkspace = updateWorkspaceReadinessStep({
        stepId: req.body?.stepId as ReadinessStepState['id'] | undefined,
        checked: typeof req.body?.checked === 'boolean' ? req.body.checked : undefined,
        autoVerifyAll: Boolean(req.body?.autoVerifyAll),
      });
      res.json({ ok: true, activeWorkspace });
    } catch (err) {
      res.status(400).json({ ok: false, error: err instanceof Error ? err.message : 'Failed to update readiness step.' });
    }
  });

  // Non-Custodial Broker Permissions & Kill-Switch Card
  app.get('/api/broker-guard', (_req, res) => {
    const activeWorkspace = getActiveWorkspace();
    res.json({
      ok: true,
      brokerGuard: activeWorkspace.brokerGuard,
      brokerEnvStatus: getBrokerAdapterEnvStatus(),
      agentArmed: activeWorkspace.agentArmed,
    });
  });

  app.post('/api/broker-guard', (req, res) => {
    try {
      const activeWorkspace = updateWorkspaceBrokerGuard({
        adapter: req.body?.adapter as BrokerAdapterId | undefined,
        orderRoutingEnabled:
          typeof req.body?.orderRoutingEnabled === 'boolean' ? req.body.orderRoutingEnabled : undefined,
        maxRiskPct: req.body?.maxRiskPct !== undefined ? Number(req.body.maxRiskPct) : undefined,
        lockToPaperOnly: Boolean(req.body?.lockToPaperOnly),
      });
      if (req.body?.lockToPaperOnly) {
        appendCommand('SYSTEM', `Execution Kill Switch triggered in ${activeWorkspace.name}: locked strictly to Paper-Only mode.`);
      }
      res.json({
        ok: true,
        activeWorkspace,
        brokerGuard: activeWorkspace.brokerGuard,
        brokerEnvStatus: getBrokerAdapterEnvStatus(),
      });
    } catch (err) {
      res.status(400).json({ ok: false, error: err instanceof Error ? err.message : 'Broker guard update failed.' });
    }
  });

  // Multi-Asset Network Pulse Killzone Scanner (01 / SCAN)
  app.get('/api/scanner', async (req, res) => {
    const hub = readAutonomousHubState();
    const force = req.query.refresh === '1';
    const tf = typeof req.query.timeframe === 'string' ? req.query.timeframe : '15M';
    if (!force && hub.lastScannerResult && hub.lastScannerResult.timeframe.toUpperCase() === tf.toUpperCase()) {
      res.json({ ok: true, ...hub.lastScannerResult });
      return;
    }
    try {
      const scan = await runLiveWatchlistScan(tf);
      res.json(scan);
    } catch (err) {
      res.status(502).json({ ok: false, error: err instanceof Error ? err.message : 'Watchlist scan failed.' });
    }
  });

  app.post('/api/scanner/run', async (req, res) => {
    try {
      const tf = String(req.body?.timeframe ?? '15M');
      const scan = await runLiveWatchlistScan(tf);
      res.json(scan);
    } catch (err) {
      res.status(502).json({ ok: false, error: err instanceof Error ? err.message : 'Watchlist scan failed.' });
    }
  });

  // Live Red-Folder Economic Calendar & Macro Blackout Feed
  app.get('/api/macro-calendar', async (req, res) => {
    try {
      const symbol = typeof req.query.symbol === 'string' && req.query.symbol.trim()
        ? normalizeTradingViewSymbol(req.query.symbol.trim())
        : null;
      const forceRefresh = req.query.refresh === '1' || req.query.refresh === 'true';
      const tracked = getAllTrackedWatchlistSpecs().map((s) => s.symbol);
      const targetSymbols = symbol
        ? Array.from(new Set([symbol, ...tracked]))
        : tracked;
      const { feed, assessmentsBySymbol } = await getMacroBlackoutsForSymbols(targetSymbols, {
        forceRefresh,
      });
      res.json({
        ok: true,
        feed: {
          ok: feed.ok,
          source: feed.source,
          fetchedAtUtc: feed.fetchedAtUtc,
          upcomingHighImpact: feed.upcomingHighImpact,
          error: feed.error,
        },
        assessment: symbol ? assessmentsBySymbol[symbol] ?? null : null,
        assessmentsBySymbol,
      });
    } catch (err) {
      res.status(502).json({
        ok: false,
        error: err instanceof Error ? err.message : 'Failed to load live macro calendar.',
      });
    }
  });

  app.post('/api/workspaces/quant-guards', (req, res) => {
    try {
      const activeWorkspace = updateWorkspaceQuantGuardSettings({
        correlationGuardMode:
          req.body?.correlationGuardMode === 'SPLIT_RISK' ||
          req.body?.correlationGuardMode === 'SINGLE_PER_CLUSTER'
            ? (req.body.correlationGuardMode as CorrelationGuardMode)
            : undefined,
        macroBlackoutPauseEnabled:
          typeof req.body?.macroBlackoutPauseEnabled === 'boolean'
            ? req.body.macroBlackoutPauseEnabled
            : undefined,
      });
      res.json({
        ok: true,
        activeWorkspace,
        capitalMetrics: computeWorkspaceCapitalMetrics(activeWorkspace),
      });
    } catch (err) {
      res.status(400).json({
        ok: false,
        error: err instanceof Error ? err.message : 'Failed to update quant guard settings.',
      });
    }
  });

  app.post('/api/workspaces/prop-rules', (req, res) => {
    try {
      const presetId = req.body?.presetId as PropChallengePresetId | undefined;
      const rules = req.body?.rules as Partial<PropEvaluationRules> | undefined;
      const activeWorkspace = updateWorkspacePropRules({ presetId, rules });
      const capitalMetrics = computeWorkspaceCapitalMetrics(activeWorkspace);
      res.json({
        ok: true,
        activeWorkspace,
        capitalMetrics,
      });
    } catch (err) {
      res.status(400).json({
        ok: false,
        error: err instanceof Error ? err.message : 'Failed to update prop evaluation rules.',
      });
    }
  });

  // Live Paper Positions, Open Risk Allocation & Cooldown Controls (03 / ROTATE)
  app.get('/api/paper-desk', (_req, res) => {
    const ws = getActiveWorkspace();
    const hub = readAutonomousHubState();
    res.json({
      ok: true,
      activeWorkspace: ws,
      capitalMetrics: computeWorkspaceCapitalMetrics(ws),
      autonomousHub: {
        continuousLoopEnabled: hub.continuousLoopEnabled,
        cycleCount: hub.cycleCount,
        lastCycleUtc: hub.lastCycleUtc,
        autonomousFeedLog: hub.autonomousFeedLog,
      },
    });
  });

  app.post('/api/paper-desk/open', async (req, res) => {
    try {
      const symbol = normalizeTradingViewSymbol(String(req.body?.symbol ?? '').trim());
      const side = String(req.body?.side ?? 'LONG').toUpperCase() === 'SHORT' ? 'SHORT' : 'LONG';
      const activeWs = getActiveWorkspace();
      const overrideGuard = Boolean(req.body?.overrideGuard);
      const enforceGuards = req.body?.enforceGuards !== false;

      let resolvedRiskPct =
        req.body?.riskPct !== undefined ? Number(req.body.riskPct) : activeWs.maxRiskPct;

      if (enforceGuards && !overrideGuard) {
        const openPositions = activeWs.paperPositions.filter((p) => p.status === 'OPEN');
        if (openPositions.some((p) => normalizeTradingViewSymbol(p.symbol) === symbol)) {
          res.status(409).json({
            ok: false,
            guardBlocked: 'DUPLICATE_SYMBOL',
            error: `Paper position already open on ${symbol}.`,
          });
          return;
        }
        const clusterCheck = evaluateCorrelatedExposure({
          candidateSymbol: symbol,
          candidateSide: side,
          openPositions: openPositions.map((p) => ({
            id: p.id,
            symbol: p.symbol,
            side: p.side,
            riskPct: p.riskPct,
            beMoved: p.beMoved,
          })),
          maxRiskPct: activeWs.maxRiskPct,
          mode: activeWs.correlationGuardMode ?? 'SINGLE_PER_CLUSTER',
        });
        if (!clusterCheck.allowed) {
          res.status(409).json({
            ok: false,
            guardBlocked: 'CORRELATION_CLUSTER',
            clusterCheck,
            error: clusterCheck.reason,
          });
          return;
        }
        resolvedRiskPct = Math.min(resolvedRiskPct, clusterCheck.adjustedRiskPct);

        let macroAssessmentInBlackout = false;
        let macroReason: string | undefined;
        if (activeWs.macroBlackoutPauseEnabled !== false && !req.body?.overrideMacroBlackout) {
          const macro = await getMacroBlackoutForSymbol(symbol).catch(() => null);
          if (macro?.assessment.inBlackout) {
            macroAssessmentInBlackout = true;
            macroReason = macro.assessment.reason;
            res.status(409).json({
              ok: false,
              guardBlocked: 'MACRO_BLACKOUT',
              macroAssessment: macro.assessment,
              error: macro.assessment.reason,
            });
            return;
          }
        }

        const propGate = evaluateWorkspacePropEntryGate({
          ws: activeWs,
          symbol,
          inNewsBlackout: macroAssessmentInBlackout,
          newsReason: macroReason,
        });
        if (!propGate.allowed) {
          res.status(409).json({
            ok: false,
            guardBlocked: 'PROP_COMPLIANCE_LOCK',
            propReport: propGate.report,
            error: propGate.reasons.join(' | '),
          });
          return;
        }
      }

      const { position, workspace } = openPaperPositionInWorkspace({
        symbol,
        side,
        entryPrice: Number(req.body?.entryPrice),
        stopLoss: Number(req.body?.stopLoss),
        tp1: Number(req.body?.tp1),
        tp2: Number(req.body?.tp2),
        tp3: req.body?.tp3 !== undefined ? Number(req.body.tp3) : undefined,
        riskPct: resolvedRiskPct,
        partialTp1Pct: req.body?.partialTp1Pct !== undefined ? Number(req.body.partialTp1Pct) : 50,
        confluenceScore: req.body?.confluenceScore !== undefined ? Number(req.body.confluenceScore) : 8,
        source: (req.body?.source ?? 'MANUAL') as 'AUTONOMOUS_BOSS' | 'SCANNER_SIGNAL' | 'ICT_10_SECTION' | 'MANUAL',
        killzone: req.body?.killzone ? String(req.body.killzone) : undefined,
        rationale: req.body?.rationale ? String(req.body.rationale) : undefined,
      });

      let updatedWorkspace = workspace;
      let brokerExecution: NonNullable<typeof position.brokerExecution> | null = null;
      const routeToLiveBroker = Boolean(req.body?.routeToLiveBroker);
      const operatorConfirmed = Boolean(req.body?.operatorConfirmed);

      if (routeToLiveBroker) {
        try {
          const execRes = await routeGuardedBrokerOrder({
            adapter: workspace.brokerGuard.adapter,
            brokerGuard: workspace.brokerGuard,
            cooldownLocked: workspace.cooldownLocked,
            maxRiskPct: workspace.maxRiskPct,
            operatorConfirmed,
            symbol: position.symbol,
            side: position.side,
            entryPrice: position.entryPrice,
            stopLoss: position.stopLoss,
            tp1: position.tp1,
            tp2: position.tp2,
            units: position.units,
            riskPct: position.riskPct,
            riskUsd: position.riskUsd,
            rationale: position.rationale,
          });
          brokerExecution = {
            adapter: execRes.adapter,
            mode: execRes.mode,
            status: execRes.status,
            externalOrderId: execRes.externalOrderId,
            mappedSymbol: execRes.mappedSymbol,
            detail: execRes.detail,
            executedAtUtc: execRes.executedAtUtc,
          };
          updatedWorkspace = attachBrokerExecutionToPosition(workspace.id, position.id, brokerExecution);
          position.brokerExecution = brokerExecution;
        } catch (brokerErr) {
          brokerExecution = {
            adapter: workspace.brokerGuard.adapter,
            mode: 'PAPER',
            status: 'REJECTED',
            detail: brokerErr instanceof Error ? brokerErr.message : 'Live broker order rejected; kept on Paper Ledger.',
            executedAtUtc: new Date().toISOString(),
          };
          updatedWorkspace = attachBrokerExecutionToPosition(workspace.id, position.id, brokerExecution);
          position.brokerExecution = brokerExecution;
        }
      }

      const openSummary = `Opened ${brokerExecution?.mode === 'LIVE' ? `LIVE (${brokerExecution.adapter}) + ` : ''}Paper ${side} ${position.symbol} @ ${position.entryPrice} (SL ${position.stopLoss} | Risk ${position.riskPct}%).`;
      appendCommand('JARVIS', openSummary);
      const latestMetrics = computeWorkspaceCapitalMetrics(updatedWorkspace);
      broadcastHudEvent('paper:event', {
        eventType: 'OPEN',
        workspaceId: updatedWorkspace.id,
        workspaceName: updatedWorkspace.name,
        position,
        summary: openSummary,
        activeWorkspace: updatedWorkspace,
        capitalMetrics: latestMetrics,
        timestampUtc: new Date().toISOString(),
      });
      void sendTelegramAlert({
        category: 'entryTriggers',
        title: `Paper Trade Opened: ${side} ${position.symbol}`,
        lines: [
          `Entry: ${position.entryPrice} | SL: ${position.stopLoss}`,
          `TP1 (-1.0 SD): ${position.tp1} | TP2 (-2.0 SD): ${position.tp2}`,
          `Risk: ${position.riskPct.toFixed(2)}% ($${position.riskUsd})`,
        ],
      });
      void sendWebPushAlert({
        category: 'entryTriggers',
        title: `${brokerExecution?.mode === 'LIVE' ? 'LIVE + ' : ''}Paper Entry: ${side} ${position.symbol}`,
        body: `Entry ${position.entryPrice} | SL ${position.stopLoss} | TP2 ${position.tp2} (${position.riskPct.toFixed(2)}% risk)`,
        tag: `open-${position.id}`,
        url: '/',
      });

      res.json({
        ok: true,
        position,
        brokerExecution,
        activeWorkspace: updatedWorkspace,
        capitalMetrics: latestMetrics,
      });
    } catch (err) {
      res.status(400).json({ ok: false, error: err instanceof Error ? err.message : 'Failed to open paper position.' });
    }
  });

  // Explicit Non-Custodial Guarded Broker Execution Endpoint (DERIV_WS / METAAPI_MT5)
  app.post('/api/broker/execute', async (req, res) => {
    try {
      const ws = getActiveWorkspace();
      const symbol = normalizeTradingViewSymbol(String(req.body?.symbol ?? '').trim());
      const side = String(req.body?.side ?? 'LONG').toUpperCase() === 'SHORT' ? 'SHORT' : 'LONG';
      const entryPrice = Number(req.body?.entryPrice);
      const stopLoss = Number(req.body?.stopLoss);
      const tp1 = Number(req.body?.tp1);
      const tp2 = Number(req.body?.tp2);
      const riskPct = Number(req.body?.riskPct ?? ws.maxRiskPct);
      const equity = computeWorkspaceCapitalMetrics(ws).currentEquityUsd;
      const riskUsd = Number(((equity * riskPct) / 100).toFixed(2));
      const stopDist = Math.abs(entryPrice - stopLoss);
      const units = Number((stopDist > 0 ? riskUsd / stopDist : 0).toFixed(4));

      const result = await routeGuardedBrokerOrder({
        adapter: ws.brokerGuard.adapter,
        brokerGuard: ws.brokerGuard,
        cooldownLocked: ws.cooldownLocked,
        maxRiskPct: ws.maxRiskPct,
        operatorConfirmed: Boolean(req.body?.operatorConfirmed),
        symbol,
        side,
        entryPrice,
        stopLoss,
        tp1,
        tp2,
        units,
        riskPct,
        riskUsd,
        rationale: req.body?.rationale ? String(req.body.rationale) : undefined,
      });
      res.status(result.status === 'REJECTED' ? 403 : 200).json({ ok: result.executedLive, execution: result });
    } catch (err) {
      res.status(400).json({
        ok: false,
        error: err instanceof Error ? err.message : 'Non-custodial broker routing failed.',
      });
    }
  });

  app.post('/api/paper-desk/close', (req, res) => {
    try {
      const positionId = String(req.body?.positionId ?? '').trim();
      const exitPrice = req.body?.exitPrice !== undefined ? Number(req.body.exitPrice) : undefined;
      const reason = req.body?.reason ? String(req.body.reason) : 'Manual Operator Close';
      const result = closePaperPositionManually(positionId, exitPrice, reason);
      const closeMetrics = computeWorkspaceCapitalMetrics(result.workspace);
      const closeSummary = `Closed Paper ${result.closedPosition.symbol} (${result.closedTrade.rMultiple}R) -> synced to Journal.`;

      appendCommand('JARVIS', closeSummary);
      broadcastHudEvent('paper:event', {
        eventType: 'CLOSE',
        workspaceId: result.workspace.id,
        workspaceName: result.workspace.name,
        position: result.closedPosition,
        trade: result.closedTrade,
        reason,
        summary: closeSummary,
        activeWorkspace: result.workspace,
        capitalMetrics: closeMetrics,
        timestampUtc: new Date().toISOString(),
      });
      void sendTelegramAlert({
        category: 'tpSlHits',
        title: `Paper Trade Closed: ${result.closedPosition.symbol} (${result.closedTrade.rMultiple}R)`,
        lines: [
          `Reason: ${reason}`,
          `Exit: ${result.closedTrade.actualExit} | Net: $${result.closedPosition.realizedUsd ?? 0}`,
        ],
      });
      void sendWebPushAlert({
        category: 'tpSlHits',
        title: `Trade Closed: ${result.closedPosition.symbol} (${result.closedTrade.rMultiple}R)`,
        body: `${reason} · Exit ${result.closedTrade.actualExit}`,
        tag: `close-${result.closedPosition.id}`,
        url: '/',
      });

      res.json({
        ok: true,
        activeWorkspace: result.workspace,
        capitalMetrics: closeMetrics,
        trades: result.workspace.trades,
        ruleWeights: result.workspace.ruleWeights,
        stats: computeJournalStats(result.workspace.trades),
      });
    } catch (err) {
      res.status(400).json({ ok: false, error: err instanceof Error ? err.message : 'Failed to close paper position.' });
    }
  });

  app.post('/api/paper-desk/sync-live', async (_req, res) => {
    try {
      const ws = getActiveWorkspace();
      const openSymbols = Array.from(
        new Set(ws.paperPositions.filter((p) => p.status === 'OPEN').map((p) => p.symbol)),
      );
      const feedBySymbol: Record<string, LiveSymbolEvaluationInput> = {};
      await Promise.all(
        openSymbols.map(async (sym) => {
          const feed1m = await fetchLiveOhlcvCandles(sym, '1M').catch(() => null);
          const feed =
            feed1m && feed1m.ok && feed1m.candles.length > 0
              ? feed1m
              : await fetchLiveOhlcvCandles(sym, '5M').catch(() => null);
          if (feed?.ok && feed.metrics) {
            feedBySymbol[sym] = {
              markPrice: feed.metrics.lastClose,
              recentCandles: feed.candles.slice(-24),
            };
          }
        }),
      );
      const evalRes = evaluateAllWorkspacesPaperPositions(feedBySymbol);
      const updated = getActiveWorkspace();
      const metrics = computeWorkspaceCapitalMetrics(updated);
      broadcastHudEvent('price:tick', {
        ticks: Object.entries(feedBySymbol).map(([symbol, f]) => ({
          symbol,
          price: typeof f === 'number' ? f : f.markPrice,
          source: 'mark-to-market',
          timestampUtc: new Date().toISOString(),
        })),
        workspaceId: updated.id,
        openPositions: updated.paperPositions.filter((p) => p.status === 'OPEN'),
        capitalMetrics: metrics,
        timestampUtc: new Date().toISOString(),
      });
      res.json({
        ok: true,
        activeWorkspace: updated,
        capitalMetrics: metrics,
        trades: updated.trades,
        stats: computeJournalStats(updated.trades),
        ...evalRes,
      });
    } catch (err) {
      res.status(502).json({ ok: false, error: err instanceof Error ? err.message : 'Live mark-to-market failed.' });
    }
  });

  app.post('/api/paper-desk/agent-control', (req, res) => {
    try {
      const activeWorkspace = setWorkspaceAgentPauseOrCooldown({
        agentArmed: typeof req.body?.agentArmed === 'boolean' ? req.body.agentArmed : undefined,
        resetCooldown: Boolean(req.body?.resetCooldown),
      });
      res.json({
        ok: true,
        activeWorkspace,
        capitalMetrics: computeWorkspaceCapitalMetrics(activeWorkspace),
      });
    } catch (err) {
      res.status(400).json({ ok: false, error: err instanceof Error ? err.message : 'Agent control failed.' });
    }
  });

  // Backtesting & Autonomous AI Self-Training Hub
  app.get('/api/backtest/state', (_req, res) => {
    const hub = readAutonomousHubState();
    const ws = getActiveWorkspace();
    res.json({
      ok: true,
      latestBacktest: hub.latestBacktest,
      epochHistory: hub.epochHistory,
      continuousLoopEnabled: hub.continuousLoopEnabled,
      cycleCount: hub.cycleCount,
      lastCycleUtc: hub.lastCycleUtc,
      autonomousFeedLog: hub.autonomousFeedLog,
      ruleWeights: ws.ruleWeights,
      trackedWatchlist: getAllTrackedWatchlistSpecs(),
    });
  });

  app.post('/api/backtest/run', async (req, res) => {
    try {
      const result = await runHistoricalBacktestRequest({
        symbol: String(req.body?.symbol ?? 'CAPITALCOM:US100'),
        timeframe: String(req.body?.timeframe ?? '15M'),
        barsCount: Number(req.body?.barsCount ?? 600),
        minConfluence: Number(req.body?.minConfluence ?? 7),
        moveSlToBeAtTp1: req.body?.moveSlToBeAtTp1 !== false,
        killzoneFilter: req.body?.killzoneFilter === 'KILLZONES_ONLY' ? 'KILLZONES_ONLY' : 'ALL',
        sdTargetLevel:
          req.body?.sdTargetLevel === '-1.0' || req.body?.sdTargetLevel === '-2.5'
            ? req.body.sdTargetLevel
            : '-2.0',
        spreadBps: req.body?.spreadBps !== undefined ? Number(req.body.spreadBps) : undefined,
        slippageBps: req.body?.slippageBps !== undefined ? Number(req.body.slippageBps) : undefined,
        partialExitAtTp1Pct:
          req.body?.partialExitAtTp1Pct !== undefined
            ? Number(req.body.partialExitAtTp1Pct)
            : undefined,
      });
      res.json(result);
    } catch (err) {
      res.status(400).json({ ok: false, error: err instanceof Error ? err.message : 'Historical backtest failed.' });
    }
  });

  app.post('/api/backtest/train-epoch', async (req, res) => {
    try {
      const epoch = await runAutonomousTrainingEpochNow({
        symbols: Array.isArray(req.body?.symbols) ? req.body.symbols.map(String) : undefined,
        timeframe: req.body?.timeframe ? String(req.body.timeframe) : '15M',
        barsPerAsset: req.body?.barsPerAsset ? Number(req.body.barsPerAsset) : 500,
      });
      const ws = getActiveWorkspace();
      const hub = readAutonomousHubState();
      res.json({
        ok: true,
        epoch,
        epochHistory: hub.epochHistory,
        ruleWeights: ws.ruleWeights,
        autonomousFeedLog: hub.autonomousFeedLog,
      });
    } catch (err) {
      res.status(500).json({ ok: false, error: err instanceof Error ? err.message : 'Self-training epoch failed.' });
    }
  });

  app.post('/api/autonomous/cycle', async (req, res) => {
    try {
      if (typeof req.body?.continuousLoopEnabled === 'boolean') {
        setContinuousLoopEnabled(req.body.continuousLoopEnabled);
      }
      if (req.body?.toggleOnly) {
        const hub = readAutonomousHubState();
        res.json({ ok: true, hub });
        return;
      }
      const outcome = await runAutonomousCycleNow();
      const ws = getActiveWorkspace();
      res.json({
        ok: true,
        ...outcome,
        activeWorkspace: ws,
        capitalMetrics: computeWorkspaceCapitalMetrics(ws),
        trades: ws.trades,
        stats: computeJournalStats(ws.trades),
      });
    } catch (err) {
      res.status(502).json({ ok: false, error: err instanceof Error ? err.message : 'Autonomous cycle failed.' });
    }
  });

  // Telegram Bot Alert Configuration & Dispatch
  app.get('/api/telegram/config', (_req, res) => {
    res.json({ ok: true, telegram: getPublicTelegramStatus() });
  });

  app.post('/api/telegram/config', (req, res) => {
    try {
      const telegram = updateTelegramConfig({
        botToken: typeof req.body?.botToken === 'string' ? req.body.botToken : undefined,
        clearStoredToken: Boolean(req.body?.clearStoredToken),
        chatId: typeof req.body?.chatId === 'string' ? req.body.chatId : undefined,
        enabled: typeof req.body?.enabled === 'boolean' ? req.body.enabled : undefined,
        toggles: req.body?.toggles as Partial<TelegramAlertToggles> | undefined,
      });
      res.json({ ok: true, telegram });
    } catch (err) {
      res.status(400).json({ ok: false, error: err instanceof Error ? err.message : 'Failed to update Telegram config.' });
    }
  });

  app.post('/api/telegram/test', async (_req, res) => {
    const ny = getNyKillzoneStatus();
    const result = await sendTelegramAlert({
      category: 'test',
      title: 'JARVIS Command Center Test Ping',
      lines: [
        `NY Time: ${ny.nyTime} | Session: ${ny.killzone}`,
        `Active Workspace: ${getActiveWorkspace().name}`,
        'Telegram alert webhook verified.',
      ],
    });
    res.status(result.ok ? 200 : 400).json({
      ...result,
      telegram: getPublicTelegramStatus(),
    });
  });

  // Native Browser / PWA Web Push Notifications (VAPID)
  app.get('/api/push/config', (_req, res) => {
    res.json({ ok: true, webPush: getPublicWebPushStatus() });
  });

  app.post('/api/push/subscribe', (req, res) => {
    try {
      const sub = req.body?.subscription ?? req.body;
      const webPush = saveWebPushSubscription({
        endpoint: String(sub?.endpoint ?? ''),
        expirationTime: typeof sub?.expirationTime === 'number' ? sub.expirationTime : null,
        keys: {
          p256dh: String(sub?.keys?.p256dh ?? ''),
          auth: String(sub?.keys?.auth ?? ''),
        },
        deviceLabel: req.body?.deviceLabel ? String(req.body.deviceLabel) : undefined,
      });
      res.json({ ok: true, webPush });
    } catch (err) {
      res.status(400).json({
        ok: false,
        error: err instanceof Error ? err.message : 'Failed to register Web Push subscription.',
      });
    }
  });

  app.post('/api/push/unsubscribe', (req, res) => {
    try {
      const endpoint = String(req.body?.endpoint ?? '').trim();
      const webPush = removeWebPushSubscription(endpoint);
      res.json({ ok: true, webPush });
    } catch (err) {
      res.status(400).json({
        ok: false,
        error: err instanceof Error ? err.message : 'Failed to unsubscribe Web Push device.',
      });
    }
  });

  app.post('/api/push/toggles', (req, res) => {
    try {
      const webPush = updateWebPushSettings({
        enabled: typeof req.body?.enabled === 'boolean' ? req.body.enabled : undefined,
        toggles: req.body?.toggles as Partial<WebPushToggles> | undefined,
      });
      res.json({ ok: true, webPush });
    } catch (err) {
      res.status(400).json({
        ok: false,
        error: err instanceof Error ? err.message : 'Failed to update Web Push preferences.',
      });
    }
  });

  app.post('/api/push/test', async (_req, res) => {
    const ny = getNyKillzoneStatus();
    const result = await sendWebPushAlert({
      category: 'test',
      title: 'JARVIS Command Center Web Push Ping',
      body: `NY ${ny.nyTime} (${ny.killzone}) · ${getActiveWorkspace().name} push channel active.`,
      tag: 'jarvis-test-ping',
      url: '/',
    });
    res.status(result.ok ? 200 : 400).json({
      ...result,
      webPush: getPublicWebPushStatus(),
    });
  });

  // Real Chart Computer-Use Pixel Observer (Weltrade / TradingView cross-origin screenshot)
  app.get('/api/vision/chart-capture/status', (_req, res) => {
    res.json({ ok: true, pool: getChartChromiumPoolStatus() });
  });

  app.get('/api/vision/chart-capture', async (req, res) => {
    try {
      const symbol = String(req.query.symbol ?? 'CAPITALCOM:US100');
      const timeframe = String(req.query.tf ?? '5M');
      const theme = String(req.query.theme ?? 'dark') === 'light' ? 'light' : 'dark';
      const forceRefresh = req.query.force === '1' || req.query.force === 'true';
      const captured = await captureRealChartPixels({
        symbol,
        timeframe,
        theme,
        forceRefresh,
      });
      res.status(captured.ok ? 200 : 502).json(captured);
    } catch (err) {
      res.status(400).json({
        ok: false,
        error: err instanceof Error ? err.message : 'Chart pixel capture failed.',
      });
    }
  });

  app.post('/api/vision/chart-capture', async (req, res) => {
    try {
      const symbol = String(req.body?.symbol ?? 'CAPITALCOM:US100');
      const timeframe = String(req.body?.timeframe ?? '5M');
      const theme = String(req.body?.theme ?? 'dark') === 'light' ? 'light' : 'dark';
      const forceRefresh = Boolean(req.body?.forceRefresh);
      const captured = await captureRealChartPixels({
        symbol,
        timeframe,
        theme,
        forceRefresh,
      });
      res.status(captured.ok ? 200 : 502).json(captured);
    } catch (err) {
      res.status(400).json({
        ok: false,
        error: err instanceof Error ? err.message : 'Chart pixel capture failed.',
      });
    }
  });

  // Sandboxed OpenInterpreter Quantitative Python Runner
  app.post('/api/interpreter/run', async (req, res) => {
    try {
      const code = String(req.body?.code ?? '');
      const rawCtx = req.body?.contextData ?? req.body?.context;
      const contextData =
        rawCtx && typeof rawCtx === 'object' && !Array.isArray(rawCtx)
          ? (rawCtx as Record<string, unknown>)
          : undefined;
      const result = await runSandboxedPython({ code, contextData });
      res.status(result.ok ? 200 : 400).json(result);
    } catch (err) {
      res.status(400).json({
        ok: false,
        error: err instanceof Error ? err.message : 'Python interpreter failed.',
      });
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

  // Prevent any /api/* request from falling through to HTML SPA index or Express HTML errors
  app.all('/api/*', (_req, res) => {
    res.status(404).json({ ok: false, error: 'API endpoint not found.' });
  });

  app.use((err: unknown, req: express.Request, res: express.Response, next: express.NextFunction) => {
    if (res.headersSent) {
      next(err);
      return;
    }
    const errObj = err as { status?: number; statusCode?: number; type?: string; message?: string };
    const status = errObj?.status ?? errObj?.statusCode ?? (errObj?.type === 'entity.too.large' ? 413 : 500);
    if (req.path.startsWith('/api/') || status === 413 || errObj?.type === 'entity.parse.failed') {
      const msg =
        status === 413
          ? 'Request payload too large. Capture fewer timeframes or smaller screenshots.'
          : errObj?.message || 'Unexpected server error.';
      res.status(status).json({ ok: false, error: msg });
      return;
    }
    next(err);
  });

  const httpServer = http.createServer(app);
  attachVoiceLiveServer(httpServer);

  // Vite middleware in dev; static dist/ in production
  if (process.env.NODE_ENV !== 'production') {
    const { createServer: createViteServer } = await import('vite');
    const hmrDisabled = process.env.DISABLE_HMR === 'true';
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        port: PORT,
        allowedHosts: true,
        ws: { server: httpServer },
        hmr: { server: httpServer },
        watch: hmrDisabled ? null : {},
      },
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

  httpServer.listen(PORT, '0.0.0.0', () => {
    console.log(`JARVIS Mark-LVI Command Center listening on http://0.0.0.0:${PORT}`);
  });
}

startServer();
