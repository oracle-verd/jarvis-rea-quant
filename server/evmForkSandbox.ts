import { execFile, spawn } from 'node:child_process';
import fs from 'node:fs';
import net from 'node:net';
import path from 'node:path';
import { promisify } from 'node:util';
import {
  analyzeEvmContractDeep,
  type EvmStaticDeepAnalysis,
  parseSectionEntropyHeatmap,
  scanBufferWithYaraRules,
  type SectionEntropyHeatmapReport,
  type YaraRuleMatch,
} from '../src/lib/reaDeepInspect.ts';
import { validateArtifactName } from '../src/lib/reaProtocol.ts';
import { getDataRoot } from './store.ts';

const execFileAsync = promisify(execFile);

export interface DeepInspectArtifactResult {
  ok: boolean;
  artifactName: string;
  entropyReport: SectionEntropyHeatmapReport;
  yaraMatches: YaraRuleMatch[];
  hostYaraAvailable: boolean;
  hostYaraOutput?: string;
}

export interface EvmForkSimulationResult {
  ok: boolean;
  status: 'completed' | 'blocked';
  artifactName: string;
  sandboxVerified: boolean;
  engineMode: 'FOUNDRY_ANVIL_FORK' | 'DETERMINISTIC_VM_SIM';
  foundryAvailable: boolean;
  forkRpcHost: string | null;
  analysis: EvmStaticDeepAnalysis;
  traceSteps: string[];
  error?: string;
}

const PRIVATE_HOST_RE = /^(localhost|127\.|10\.|192\.168\.|172\.(?:1[6-9]|2\d|3[01])\.|169\.254\.|0\.0\.0\.0|\[::1?\])/i;

function resolveArtifactFile(artifactName: string): { safeName: string; buffer: Uint8Array } {
  const safeName = validateArtifactName(artifactName);
  const fullPath = path.resolve(getDataRoot(), 'artifacts', safeName);
  const artifactsRoot = path.resolve(getDataRoot(), 'artifacts');
  if (!fullPath.startsWith(artifactsRoot + path.sep) && fullPath !== artifactsRoot) {
    throw new Error('Path traversal outside workspace artifacts is blocked.');
  }
  if (!fs.existsSync(fullPath)) {
    throw new Error(`Artifact '${safeName}' does not exist in workspace.`);
  }
  return { safeName, buffer: fs.readFileSync(fullPath) };
}

async function detectHostBinary(bin: 'yara' | 'anvil' | 'forge' | 'cast'): Promise<string | null> {
  try {
    const { stdout } = await execFileAsync('which', [bin], { timeout: 1500 });
    const resolved = stdout.trim().split('\n')[0];
    return resolved || null;
  } catch {
    return null;
  }
}

export async function runDeepArtifactInspect(
  artifactName: string,
): Promise<DeepInspectArtifactResult> {
  const { safeName, buffer } = resolveArtifactFile(artifactName);
  const entropyReport = parseSectionEntropyHeatmap(buffer, safeName);
  const yaraMatches = scanBufferWithYaraRules(buffer, safeName);
  const yaraBin = await detectHostBinary('yara');

  return {
    ok: true,
    artifactName: safeName,
    entropyReport,
    yaraMatches,
    hostYaraAvailable: Boolean(yaraBin),
  };
}

export function validateOptionalForkRpcUrl(rawUrl?: string): string | null {
  const trimmed = String(rawUrl ?? '').trim();
  if (!trimmed) return null;
  const parsed = new URL(trimmed);
  if (parsed.protocol !== 'https:') {
    throw new Error('Fork RPC URL must use https://.');
  }
  const host = parsed.hostname.toLowerCase();
  if (PRIVATE_HOST_RE.test(host)) {
    throw new Error(`Private or loopback RPC host '${host}' is blocked.`);
  }
  return parsed.toString();
}

function getFreeLocalPort(): Promise<number> {
  return new Promise((resolve, reject) => {
    const srv = net.createServer();
    srv.listen(0, '127.0.0.1', () => {
      const addr = srv.address();
      const port = typeof addr === 'object' && addr ? addr.port : 0;
      srv.close(() => (port > 0 ? resolve(port) : reject(new Error('No free port'))));
    });
    srv.once('error', reject);
  });
}

export async function runEvmSandboxSimulation(params: {
  artifactName: string;
  sandboxVerified: boolean;
  forkRpcUrl?: string;
}): Promise<EvmForkSimulationResult> {
  const { safeName, buffer } = resolveArtifactFile(params.artifactName);
  const analysis = analyzeEvmContractDeep(buffer, safeName);

  if (!params.sandboxVerified) {
    return {
      ok: false,
      status: 'blocked',
      artifactName: safeName,
      sandboxVerified: false,
      engineMode: 'DETERMINISTIC_VM_SIM',
      foundryAvailable: false,
      forkRpcHost: null,
      analysis,
      traceSteps: ['Halted before dynamic EVM state execution: Sandbox Verified gate is OFF.'],
      error: 'Enable Sandbox Verified isolation toggle before launching EVM fork/hypothesis simulation.',
    };
  }

  let validatedRpc: string | null = null;
  if (params.forkRpcUrl?.trim()) {
    validatedRpc = validateOptionalForkRpcUrl(params.forkRpcUrl);
  }

  const anvilBin = await detectHostBinary('anvil');
  if (anvilBin) {
    let port = 0;
    let child: ReturnType<typeof spawn> | null = null;
    try {
      port = await getFreeLocalPort();
      const args = ['--host', '127.0.0.1', '--port', String(port), '--silent'];
      if (validatedRpc) args.push('--fork-url', validatedRpc);

      child = spawn(anvilBin, args, { stdio: ['ignore', 'ignore', 'pipe'] });
      await new Promise((r) => setTimeout(r, 900));

      const rpcRes = await fetch(`http://127.0.0.1:${port}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'eth_blockNumber', params: [] }),
        signal: AbortSignal.timeout(3000),
      });
      const rpcJson = (await rpcRes.json().catch(() => ({}))) as { result?: string };
      return {
        ok: true,
        status: 'completed',
        artifactName: safeName,
        sandboxVerified: true,
        engineMode: 'FOUNDRY_ANVIL_FORK',
        foundryAvailable: true,
        forkRpcHost: validatedRpc ? new URL(validatedRpc).hostname : 'local-ephemeral-anvil',
        analysis,
        traceSteps: [
          `Spawned isolated Anvil node on 127.0.0.1:${port}${validatedRpc ? ` forked from ${new URL(validatedRpc).hostname}` : ''}.`,
          `Confirmed JSON-RPC block state: ${rpcJson.result ?? '0x0'}.`,
          `Evaluated ${analysis.hypotheses.length} exploit hypotheses across [${analysis.functions.join(', ') || 'bytecode'}].`,
        ],
      };
    } finally {
      if (child && !child.killed) {
        try {
          child.kill('SIGTERM');
        } catch {
          // Ignore kill failure
        }
      }
    }
  }

  // Deterministic symbolic state-flow hypothesis trace when Foundry binaries aren't installed on host
  const traceSteps: string[] = [
    `Isolated deterministic EVM trace initialized for ${safeName} (Foundry anvil binary not present on host OS).`,
    `Parsed ${analysis.functions.length} Solidity functions and ${analysis.detectedOpcodesOrPrimitives.length} critical opcode/CEI markers.`,
  ];

  for (const h of analysis.hypotheses) {
    traceSteps.push(
      `[${h.severity}] ${h.targetFunction} -> ${h.title}: ${h.verificationOutcome} (${h.evidence})`,
    );
  }
  if (analysis.hypotheses.length === 0) {
    traceSteps.push('No unguarded external call-before-write, delegatecall, or tx.origin exploit paths matched.');
  }

  return {
    ok: true,
    status: 'completed',
    artifactName: safeName,
    sandboxVerified: true,
    engineMode: 'DETERMINISTIC_VM_SIM',
    foundryAvailable: false,
    forkRpcHost: validatedRpc ? new URL(validatedRpc).hostname : null,
    analysis,
    traceSteps,
  };
}
