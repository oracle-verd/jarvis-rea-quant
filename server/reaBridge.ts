import { execFile } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { promisify } from 'node:util';
import {
  type AnalysisMode,
  analyzeStaticIndicators,
  type EvidenceLedgerReport,
  isAllowedReaProbe,
  type ReaProbeExecution,
  type ReaProbeId,
  selectProbesForArtifact,
  validateArtifactName,
} from '../src/lib/reaProtocol.ts';
import { getReaRuntimeEnv, type ReaInstalledToolInfo, resolveInstalledToolPaths } from './reaEnv.ts';
import { getReaMcpStatus, type ReaMcpStatus } from './reaMcpClient.ts';
import { getArtifactAbsolutePath, getDataRoot, readArtifactBytes } from './store.ts';

const execFileAsync = promisify(execFile);

const REA_BIN = path.resolve(process.cwd(), 'node_modules', '.bin', 'rea');
const PROBE_TIMEOUT_MS = 22_000;
const MAX_OUTPUT_BYTES = 4 * 1024 * 1024;

export interface ReaDoctorSummary {
  ok: boolean;
  cliVersion: string;
  commandCount: number;
  mcpToolCount: number;
  mcpPromptCount: number;
  builtInCapabilities: string[];
  installedTools: ReaInstalledToolInfo[];
  mcp: ReaMcpStatus;
  externalProviders: Array<{
    id: string;
    configured: boolean;
    available: boolean;
    remediation?: string;
  }>;
}

let cachedDoctor: { at: number; data: ReaDoctorSummary } | null = null;

function parseReaJson(raw: string): Record<string, unknown> | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;
  try {
    return JSON.parse(trimmed) as Record<string, unknown>;
  } catch {
    const lines = trimmed.split(/\r?\n/).reverse();
    for (const line of lines) {
      const candidate = line.trim();
      if (!candidate.startsWith('{')) continue;
      try {
        const parsed = JSON.parse(candidate) as Record<string, unknown>;
        if (!('rea_progress' in parsed)) {
          return parsed;
        }
      } catch {
        // Keep scanning
      }
    }
    return null;
  }
}

async function execReaRaw(args: string[]): Promise<{
  exitCode: number;
  stdout: string;
  stderr: string;
  json: Record<string, unknown> | null;
}> {
  if (!fs.existsSync(REA_BIN)) {
    throw new Error('rea-agents CLI binary is not installed in node_modules/.bin/rea.');
  }

  try {
    const { stdout, stderr } = await execFileAsync(REA_BIN, args, {
      cwd: process.cwd(),
      env: getReaRuntimeEnv(),
      timeout: PROBE_TIMEOUT_MS,
      maxBuffer: MAX_OUTPUT_BYTES,
    });
    return { exitCode: 0, stdout, stderr, json: parseReaJson(stdout) };
  } catch (err) {
    const execErr = err as {
      code?: number | string;
      stdout?: string;
      stderr?: string;
      message?: string;
    };
    const stdout = String(execErr.stdout ?? '');
    const stderr = String(execErr.stderr ?? '');
    const parsed = parseReaJson(stdout) ?? parseReaJson(stderr);
    return {
      exitCode: typeof execErr.code === 'number' ? execErr.code : 1,
      stdout,
      stderr,
      json: parsed,
    };
  }
}

export async function getReaDoctorStatus(forceRefresh = false): Promise<ReaDoctorSummary> {
  if (!forceRefresh && cachedDoctor && Date.now() - cachedDoctor.at < 60_000) {
    const liveMcp = await getReaMcpStatus().catch(() => cachedDoctor!.data.mcp);
    return { ...cachedDoctor.data, mcp: liveMcp };
  }

  const [res, mcp] = await Promise.all([
    execReaRaw(['doctor', '--json']),
    getReaMcpStatus(),
  ]);
  const payload = res.json ?? {};
  const identity = (payload.identity as Record<string, unknown> | undefined) ?? {};
  const catalog = (identity.catalog as Record<string, unknown> | undefined) ?? {};
  const counts = (catalog.counts as Record<string, unknown> | undefined) ?? {};
  const providersRaw = Array.isArray(payload.providerInspections)
    ? (payload.providerInspections as Array<Record<string, unknown>>)
    : [];

  const summary: ReaDoctorSummary = {
    ok: true,
    cliVersion: String(identity.cli_package_version ?? '6.10.1'),
    commandCount: Number(counts.cli_commands ?? 219),
    mcpToolCount: Number(counts.mcp_tools ?? 263),
    mcpPromptCount: Number(counts.mcp_prompts ?? 6),
    builtInCapabilities: [
      'Universal Artifact Graph & Archive Extraction (inspect-artifact, extract-artifact)',
      'Block Byte Entropy & Exposure Auditing (inspect-byte-entropy, audit-release-exposure)',
      'JS Source Recovery via Wakaru 1.17.0 & Electron .asar / API Contracts',
      'PE / ELF / Mach-O / DWARF / Go / Rust / .NET / GPU Code Objects / Kernel Modules',
      'Android APK/DEX/JNI / Flutter / IL2CPP / Apple Plist/IPS / WASM / SQLite / BEAM / GGUF / UEFI / EVM',
    ],
    installedTools: resolveInstalledToolPaths(),
    mcp,
    externalProviders: providersRaw.map((p) => {
      const checks = Array.isArray(p.checks) ? (p.checks as Array<Record<string, unknown>>) : [];
      return {
        id: String(p.id ?? 'unknown'),
        configured: Boolean(p.configured),
        available: Boolean(p.available),
        remediation: checks[0]?.remediation ? String(checks[0].remediation) : undefined,
      };
    }),
  };

  cachedDoctor = { at: Date.now(), data: summary };
  return summary;
}

function compactSummary(
  subcommand: string,
  norm: Record<string, unknown> | undefined,
): Record<string, unknown> {
  if (!norm) return {};

  if (subcommand === 'inspect-artifact') {
    const subject = (norm.subject as Record<string, unknown> | undefined) ?? {};
    const substeps = Array.isArray(norm.substeps) ? norm.substeps : [];
    const firstInv = (substeps[0] as Record<string, unknown> | undefined) ?? {};
    const invEvidence = (firstInv.evidence as Record<string, unknown> | undefined) ?? {};
    const invNorm = (invEvidence.normalized_result as Record<string, unknown> | undefined) ?? {};
    const manifest = (invNorm.manifest as Record<string, unknown> | undefined) ?? {};
    const nodes = Array.isArray(invNorm.nodes) ? (invNorm.nodes as Array<Record<string, unknown>>) : [];
    return {
      rootFormat: subject.root_format ?? manifest.root_format ?? 'unknown',
      nodeCount: manifest.node_count ?? nodes.length,
      edgeCount: manifest.edge_count ?? 0,
      sampleNodes: nodes.slice(0, 8).map((n) => ({
        format: n.format,
        path: n.path ?? n.name ?? n.artifact_id,
      })),
    };
  }

  if (subcommand === 'inspect-byte-entropy') {
    const runs = Array.isArray(norm.runs) ? norm.runs : [];
    const blocks = Array.isArray(norm.blocks) ? norm.blocks : [];
    return {
      fileEntropy: norm.file_entropy ?? null,
      blockSize: norm.block_size ?? null,
      blockCount: blocks.length,
      highEntropyRuns: runs.slice(0, 5),
    };
  }

  if (subcommand === 'analyze-javascript-application') {
    const graph = (norm.graph as Record<string, unknown> | undefined) ?? {};
    const nodes = Array.isArray(graph.nodes) ? (graph.nodes as Array<Record<string, unknown>>) : [];
    const routes = Array.isArray(norm.route_inventory) ? norm.route_inventory : [];
    return {
      format: norm.format ?? 'javascript',
      summary: norm.summary ?? null,
      statistics: norm.statistics ?? null,
      graphNodeCount: nodes.length,
      routeInventory: routes.slice(0, 12),
    };
  }

  if (subcommand === 'extract-artifact') {
    const entries = Array.isArray(norm.extracted_entries)
      ? (norm.extracted_entries as Array<Record<string, unknown>>)
      : Array.isArray(norm.entries)
        ? (norm.entries as Array<Record<string, unknown>>)
        : [];
    return {
      extractedFilesCount: norm.extracted_count ?? entries.length,
      integrityStatus: norm.integrity_status ?? norm.policy ?? 'recorded',
      sampleEntries: entries.slice(0, 12).map((e) => e.relative_path ?? e.path ?? e.name ?? e),
    };
  }

  if (subcommand === 'recover-javascript-sources') {
    const modules = Array.isArray(norm.recovered_files)
      ? norm.recovered_files
      : Array.isArray(norm.modules)
        ? norm.modules
        : [];
    return {
      extractionMode: norm.extraction_mode ?? 'structural',
      rewriteLevel: norm.rewrite_level ?? 'standard',
      recoveredModuleCount: modules.length,
      recoveredModules: modules.slice(0, 12),
    };
  }

  if (subcommand === 'audit-release-exposure') {
    const checks = Array.isArray(norm.checks) ? (norm.checks as Array<Record<string, unknown>>) : [];
    const exposed = checks.filter((c) => c.exposed === true || c.status === 'exposed' || c.severity);
    return {
      totalChecks: checks.length,
      exposedCount: exposed.length,
      findings: exposed.slice(0, 10).map((c) => ({
        id: c.id ?? c.check_id ?? c.name,
        severity: c.severity ?? 'info',
        status: c.status ?? (c.exposed ? 'exposed' : 'ok'),
        detail: c.detail ?? c.message ?? c.path,
      })),
    };
  }

  if (subcommand === 'inspect-api-contract') {
    const endpoints = Array.isArray(norm.endpoints)
      ? norm.endpoints
      : Array.isArray(norm.operations)
        ? norm.operations
        : [];
    return {
      contractFormat: norm.contract_format ?? norm.format ?? 'api-contract',
      title: norm.title ?? norm.info ?? null,
      endpointCount: endpoints.length,
      endpoints: endpoints.slice(0, 15),
    };
  }

  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(norm)) {
    if (k === 'limitations') continue;
    if (Array.isArray(v)) {
      out[k] = v.length > 15 ? { totalCount: v.length, sample: v.slice(0, 12) } : v;
    } else {
      out[k] = v;
    }
  }
  return out;
}

function buildProbeArgs(
  subcommand: Exclude<ReaProbeId, 'auto'>,
  artifactFullPath: string,
  artifactName: string,
): { args: string[]; tempDirsToClean: string[] } {
  const tempDirsToClean: string[] = [];
  const makeTempDir = (prefix: string, create = true) => {
    const dir = path.join(
      getDataRoot(),
      `.tmp-${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
    );
    if (create) {
      fs.mkdirSync(dir, { recursive: true });
    }
    tempDirsToClean.push(dir);
    return dir;
  };

  if (subcommand === 'analyze-javascript-application' && !artifactName.toLowerCase().endsWith('.asar')) {
    const stageDir = makeTempDir('rea-js', true);
    fs.copyFileSync(artifactFullPath, path.join(stageDir, path.basename(artifactName)));
    return { args: [subcommand, stageDir, '--json'], tempDirsToClean };
  }

  if (subcommand === 'extract-artifact') {
    const absentOutDir = makeTempDir('rea-extract', false);
    return {
      args: [
        subcommand,
        artifactFullPath,
        '--output-root',
        absentOutDir,
        '--integrity-policy',
        'record-and-continue',
        '--json',
      ],
      tempDirsToClean,
    };
  }

  if (subcommand === 'recover-javascript-sources') {
    const absentOutDir = makeTempDir('rea-recover', false);
    return {
      args: [
        subcommand,
        artifactFullPath,
        absentOutDir,
        '--extraction-mode',
        'structural',
        '--rewrite-level',
        'standard',
        '--json',
      ],
      tempDirsToClean,
    };
  }

  if (subcommand === 'inspect-api-contract') {
    const fmt = /\.(graphql|gql)$/i.test(artifactName) ? 'graphql-sdl' : 'openapi-json';
    return {
      args: [subcommand, artifactFullPath, '--contract-format', fmt, '--json'],
      tempDirsToClean,
    };
  }

  return { args: [subcommand, artifactFullPath, '--json'], tempDirsToClean };
}

function parseReaResponse(
  subcommand: string,
  res: { exitCode: number; stdout: string; stderr: string; json: Record<string, unknown> | null },
): ReaProbeExecution {
  const payload = res.json;

  if (res.exitCode !== 0 || !payload || payload.error || payload.code === 'capability_unavailable') {
    const errMessage = String(
      payload?.message ?? payload?.error ?? (res.stderr.trim() || `Probe exited with code ${res.exitCode}`),
    );
    return {
      command: subcommand,
      ok: false,
      summary: {},
      limitations: [],
      error: errMessage,
    };
  }

  const provider = (payload.provider as Record<string, unknown> | undefined) ?? {};
  const norm = payload.normalized_result as Record<string, unknown> | undefined;
  const rawLim = Array.isArray(payload.limitations)
    ? payload.limitations.map((l) =>
        typeof l === 'string' ? l : String((l as Record<string, unknown>)?.message ?? JSON.stringify(l)),
      )
    : [];

  return {
    command: subcommand,
    ok: true,
    evidenceId: payload.evidence_id ? String(payload.evidence_id) : undefined,
    providerId: provider.id ? String(provider.id) : undefined,
    operation: payload.operation ? String(payload.operation) : subcommand,
    summary: compactSummary(subcommand, norm),
    limitations: rawLim,
  };
}

async function runSingleProbe(
  subcommand: Exclude<ReaProbeId, 'auto'>,
  artifactFullPath: string,
  artifactName: string,
): Promise<ReaProbeExecution> {
  if (!isAllowedReaProbe(subcommand)) {
    return {
      command: subcommand,
      ok: false,
      summary: {},
      limitations: [],
      error: `Probe '${subcommand}' is not in the read-only REA allowlist.`,
    };
  }

  const { args, tempDirsToClean } = buildProbeArgs(subcommand, artifactFullPath, artifactName);

  try {
    const res = await execReaRaw(args);
    return parseReaResponse(subcommand, res);
  } finally {
    for (const dir of tempDirsToClean) {
      if (fs.existsSync(dir)) {
        fs.rmSync(dir, { recursive: true, force: true });
      }
    }
  }
}

export async function runReaDeepAnalysis(params: {
  artifactName: string;
  mode: AnalysisMode;
  sandboxVerified: boolean;
  reaProbe?: ReaProbeId;
}): Promise<EvidenceLedgerReport> {
  const safeArtifactName = validateArtifactName(params.artifactName);
  const { buffer, sha256, safeName } = readArtifactBytes(safeArtifactName);
  const { fullPath } = getArtifactAbsolutePath(safeName);

  const report = analyzeStaticIndicators({
    artifactName: safeName,
    buffer: new Uint8Array(buffer),
    sha256,
    mode: params.mode,
    sandboxVerified: params.sandboxVerified,
  });

  if (!report.ok) {
    return report;
  }

  const requestedProbe = params.reaProbe && isAllowedReaProbe(params.reaProbe) ? params.reaProbe : 'auto';
  const probesToRun: Exclude<ReaProbeId, 'auto'>[] =
    requestedProbe === 'auto'
      ? selectProbesForArtifact(safeName, report.targetMetadata.magicFormat, params.mode)
      : Array.from(new Set<Exclude<ReaProbeId, 'auto'>>(['inspect-artifact', requestedProbe]));

  const doctor = await getReaDoctorStatus().catch(() => null);
  const probeResults: ReaProbeExecution[] = [];

  for (const probe of probesToRun) {
    const result = await runSingleProbe(probe, fullPath, safeName);
    probeResults.push(result);
  }

  const artifactProbe = probeResults.find((p) => p.command === 'inspect-artifact' && p.ok);
  const detectedFormat = artifactProbe?.summary?.rootFormat
    ? String(artifactProbe.summary.rootFormat)
    : undefined;

  const allLimitations = Array.from(
    new Set(
      probeResults.flatMap((p) =>
        p.ok
          ? p.limitations
          : [`${p.command}: ${p.error ?? 'unavailable'}`],
      ),
    ),
  );

  const okProbes = probeResults.filter((p) => p.ok);
  if (okProbes.length > 0) {
    report.staticFindings.modeSpecificNotes.push(
      `Executed morluto/rea (${doctor?.cliVersion ?? '6.10.1'}) probes: ${okProbes.map((p) => p.command).join(', ')}.`,
    );
    report.reconstructedLogic =
      `morluto/rea Evidence Ledger classified '${safeName}' as ${detectedFormat ?? report.targetMetadata.magicFormat} ` +
      `(${buffer.length} bytes, entropy ${report.targetMetadata.shannonEntropy} bits/byte) across ${okProbes.length} verified static probe(s).`;
  }

  report.reaEngine = {
    cliVersion: doctor?.cliVersion ?? '6.10.1',
    probes: probeResults,
    detectedFormat,
    limitations: allLimitations.slice(0, 10),
  };

  return report;
}

export async function runReaDirectoryProbes(
  targetDir: string,
  entryFilePath?: string,
): Promise<{
  cliVersion: string;
  probes: ReaProbeExecution[];
  limitations: string[];
}> {
  const doctor = await getReaDoctorStatus().catch(() => null);
  const probes: ReaProbeExecution[] = [];
  const tempDirsToClean: string[] = [];

  const entries = fs.existsSync(targetDir)
    ? fs
        .readdirSync(targetDir, { withFileTypes: true })
        .filter((e) => e.isFile())
        .map((e) => path.join(targetDir, e.name))
    : [];

  const preferredStaticFile =
    entries.find((p) => /\.(js|mjs|cjs|ts|tsx|wasm|bin|exe|so|elf|apk|pyc|sqlite|db|plist)$/i.test(p)) ??
    entryFilePath;

  const primaryJsFile = entries.find((p) => /\.(js|mjs|cjs)$/i.test(p));
  const apiContractFile = entries.find((p) => /(?:openapi|swagger).*\.json$|\.(graphql|gql)$/i.test(p));

  const plan: Array<{ subcommand: Exclude<ReaProbeId, 'auto'>; args: string[] }> = [];

  if (preferredStaticFile && !preferredStaticFile.endsWith('.json')) {
    plan.push({
      subcommand: 'inspect-artifact',
      args: ['inspect-artifact', preferredStaticFile, '--json'],
    });
  }
  if (entryFilePath) {
    plan.push({
      subcommand: 'inspect-byte-entropy',
      args: ['inspect-byte-entropy', entryFilePath, '--json'],
    });
  }

  plan.push({
    subcommand: 'analyze-javascript-application',
    args: ['analyze-javascript-application', targetDir, '--json'],
  });

  plan.push({
    subcommand: 'audit-release-exposure',
    args: ['audit-release-exposure', targetDir, '--json'],
  });

  if (primaryJsFile) {
    const outDir = path.join(
      getDataRoot(),
      `.tmp-rea-dir-recover-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
    );
    tempDirsToClean.push(outDir);
    plan.push({
      subcommand: 'recover-javascript-sources',
      args: [
        'recover-javascript-sources',
        primaryJsFile,
        outDir,
        '--extraction-mode',
        'structural',
        '--rewrite-level',
        'standard',
        '--json',
      ],
    });
  }

  if (apiContractFile) {
    const fmt = /\.(graphql|gql)$/i.test(apiContractFile) ? 'graphql-sdl' : 'openapi-json';
    plan.push({
      subcommand: 'inspect-api-contract',
      args: ['inspect-api-contract', apiContractFile, '--contract-format', fmt, '--json'],
    });
  }

  try {
    for (const step of plan) {
      const res = await execReaRaw(step.args);
      probes.push(parseReaResponse(step.subcommand, res));
    }
  } finally {
    for (const dir of tempDirsToClean) {
      if (fs.existsSync(dir)) {
        fs.rmSync(dir, { recursive: true, force: true });
      }
    }
  }

  const limitations = Array.from(
    new Set(
      probes.flatMap((p) => (p.ok ? p.limitations : [`${p.command}: ${p.error ?? 'unavailable'}`])),
    ),
  );

  return {
    cliVersion: doctor?.cliVersion ?? '6.10.1',
    probes,
    limitations: limitations.slice(0, 12),
  };
}
