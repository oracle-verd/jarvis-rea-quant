import fs from 'node:fs';
import path from 'node:path';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';
import { getReaRuntimeEnv } from './reaEnv.ts';
import { getDataRoot, resolveSafeChildPath } from './store.ts';

export interface ReaMcpToolSummary {
  name: string;
  description: string;
  inputSchema?: Record<string, unknown>;
}

export interface ReaMcpPromptSummary {
  name: string;
  description?: string;
  arguments?: Array<{ name: string; description?: string; required?: boolean }>;
}

export interface ReaMcpStatus {
  connected: boolean;
  serverName: string;
  serverVersion: string;
  toolCount: number;
  promptCount: number;
  error?: string;
}

const REA_ENTRY_SCRIPT = path.resolve(process.cwd(), 'node_modules', 'rea-agents', 'scripts', 'rea.mjs');
const MCP_CALL_TIMEOUT_MS = 35_000;

const DYNAMIC_MCP_TOOL_PATTERN =
  /(frida|lldb|gdb|pwndbg|spawn|run_process|start_process|capture_browser|capture_process|instrument)/i;

const PATH_ARG_KEYS = new Set([
  'path',
  'target_path',
  'binary_path',
  'output_directory',
  'output_root',
  'outputDirectory',
  'file_path',
]);

let clientInstance: Client | null = null;
let transportInstance: StdioClientTransport | null = null;
let connectPromise: Promise<Client> | null = null;
let cachedTools: ReaMcpToolSummary[] = [];
let cachedPrompts: ReaMcpPromptSummary[] = [];
let serverMeta: { name: string; version: string } = { name: 'rea', version: '6.10.1' };
let lastError: string | undefined;

export function sanitizeMcpToolArgs(
  toolName: string,
  rawArgs: Record<string, unknown>,
  sandboxVerified: boolean,
): Record<string, unknown> {
  if (DYNAMIC_MCP_TOOL_PATTERN.test(toolName) && !sandboxVerified) {
    throw new Error(
      `MCP tool '${toolName}' performs dynamic/runtime instrumentation and requires sandboxVerified=true.`,
    );
  }

  const dataRoot = getDataRoot();
  const artifactsRoot = path.resolve(dataRoot, 'artifacts');
  const nextArgs: Record<string, unknown> = { ...rawArgs };

  for (const key of Object.keys(nextArgs)) {
    if (!PATH_ARG_KEYS.has(key)) continue;
    const val = nextArgs[key];
    if (typeof val !== 'string' || !val.trim()) continue;
    const trimmed = val.trim();

    if (key === 'output_directory' || key === 'output_root' || key === 'outputDirectory') {
      if (path.isAbsolute(trimmed)) {
        const normalized = path.resolve(trimmed);
        if (normalized !== dataRoot && !normalized.startsWith(dataRoot + path.sep)) {
          throw new Error(`Blocked MCP output path '${trimmed}': path must reside inside workspace .jarvis-data directory.`);
        }
        nextArgs[key] = normalized;
      } else {
        const strippedOut = trimmed.startsWith('.jarvis-data/') ? trimmed.slice('.jarvis-data/'.length) : trimmed;
        nextArgs[key] = resolveSafeChildPath(dataRoot, strippedOut);
      }
      continue;
    }

    if (path.isAbsolute(trimmed)) {
      const normalized = path.resolve(trimmed);
      if (normalized !== dataRoot && !normalized.startsWith(dataRoot + path.sep)) {
        throw new Error(`Blocked MCP path '${trimmed}': path must reside inside workspace .jarvis-data directory.`);
      }
      nextArgs[key] = normalized;
    } else {
      // Allow relative artifact names ("auth_bundle.js") or ".jarvis-data/artifacts/auth_bundle.js"
      const stripped = trimmed.replace(/^\.?\/*\.jarvis-data\/artifacts\//, '').replace(/^artifacts\//, '');
      const resolvedArtifact = resolveSafeChildPath(artifactsRoot, stripped);
      nextArgs[key] = resolvedArtifact;
    }
  }

  if (Array.isArray(nextArgs.additional_paths)) {
    nextArgs.additional_paths = nextArgs.additional_paths.map((item) => {
      if (typeof item !== 'string') return item;
      if (path.isAbsolute(item)) {
        const normalized = path.resolve(item);
        if (!normalized.startsWith(dataRoot + path.sep)) {
          throw new Error(`Blocked MCP additional_path '${item}': must reside inside .jarvis-data.`);
        }
        return normalized;
      }
      const stripped = item.replace(/^\.?\/*\.jarvis-data\/artifacts\//, '').replace(/^artifacts\//, '');
      return resolveSafeChildPath(artifactsRoot, stripped);
    });
  }

  return nextArgs;
}

async function ensureConnected(): Promise<Client> {
  if (clientInstance) return clientInstance;
  if (connectPromise) return connectPromise;

  connectPromise = (async () => {
    if (!fs.existsSync(REA_ENTRY_SCRIPT)) {
      throw new Error('rea-agents MCP entrypoint (node_modules/rea-agents/scripts/rea.mjs) is missing.');
    }

    const client = new Client(
      { name: 'jarvis-mark-lvi', version: '1.0.0' },
      { capabilities: {} },
    );

    const childEnv: Record<string, string> = {};
    for (const [k, v] of Object.entries(getReaRuntimeEnv())) {
      if (typeof v === 'string') {
        childEnv[k] = v;
      }
    }

    const transport = new StdioClientTransport({
      command: process.execPath,
      args: [REA_ENTRY_SCRIPT, 'mcp'],
      cwd: process.cwd(),
      env: childEnv,
      stderr: 'pipe',
    });

    transport.onclose = () => {
      if (clientInstance === client) {
        clientInstance = null;
        transportInstance = null;
      }
    };
    transport.onerror = (err) => {
      lastError = err instanceof Error ? err.message : String(err);
    };

    await client.connect(transport);
    const ver = client.getServerVersion();
    serverMeta = {
      name: ver?.name ?? 'rea',
      version: ver?.version ?? '6.10.1',
    };

    const toolsResp = await client.listTools();
    cachedTools = (toolsResp.tools ?? []).map((t) => ({
      name: t.name,
      description: t.description ?? '',
      inputSchema: t.inputSchema as Record<string, unknown> | undefined,
    }));

    const promptsResp = await client.listPrompts().catch(() => ({ prompts: [] }));
    cachedPrompts = (promptsResp.prompts ?? []).map((p) => ({
      name: p.name,
      description: p.description,
      arguments: p.arguments?.map((a) => ({
        name: a.name,
        description: a.description,
        required: a.required,
      })),
    }));

    clientInstance = client;
    transportInstance = transport;
    lastError = undefined;
    return client;
  })();

  try {
    return await connectPromise;
  } catch (err) {
    lastError = err instanceof Error ? err.message : String(err);
    clientInstance = null;
    transportInstance = null;
    throw err;
  } finally {
    connectPromise = null;
  }
}

export async function getReaMcpStatus(): Promise<ReaMcpStatus> {
  try {
    await ensureConnected();
    return {
      connected: true,
      serverName: serverMeta.name,
      serverVersion: serverMeta.version,
      toolCount: cachedTools.length,
      promptCount: cachedPrompts.length,
    };
  } catch (err) {
    return {
      connected: false,
      serverName: serverMeta.name,
      serverVersion: serverMeta.version,
      toolCount: cachedTools.length,
      promptCount: cachedPrompts.length,
      error: err instanceof Error ? err.message : lastError ?? 'Failed to start REA MCP server.',
    };
  }
}

export async function listReaMcpTools(search?: string, limit = 300): Promise<ReaMcpToolSummary[]> {
  await ensureConnected();
  const q = search?.trim().toLowerCase();
  const filtered = q
    ? cachedTools.filter(
        (t) =>
          t.name.toLowerCase().includes(q) ||
          t.description.toLowerCase().includes(q),
      )
    : cachedTools;
  return filtered.slice(0, Math.max(1, Math.min(300, limit)));
}

export async function listReaMcpPrompts(): Promise<ReaMcpPromptSummary[]> {
  await ensureConnected();
  return cachedPrompts;
}

export async function callReaMcpTool(params: {
  toolName: string;
  arguments?: Record<string, unknown>;
  sandboxVerified: boolean;
}): Promise<{
  ok: boolean;
  toolName: string;
  isError: boolean;
  content: unknown[];
  structuredContent?: Record<string, unknown>;
  parsedTextJson?: unknown;
}> {
  const toolName = params.toolName.trim();
  if (!toolName) {
    throw new Error('MCP toolName is required.');
  }

  const client = await ensureConnected();
  const known = cachedTools.some((t) => t.name === toolName);
  if (!known) {
    throw new Error(`Unknown REA MCP tool '${toolName}'. Query /api/rea/mcp/tools for the 263 supported tools.`);
  }

  const safeArgs = sanitizeMcpToolArgs(toolName, params.arguments ?? {}, params.sandboxVerified);

  const result = await client.callTool(
    { name: toolName, arguments: safeArgs },
    undefined,
    { timeout: MCP_CALL_TIMEOUT_MS },
  );

  const content = Array.isArray(result.content) ? result.content : [];
  let parsedTextJson: unknown;
  const firstText = content.find(
    (c): c is { type: 'text'; text: string } =>
      typeof c === 'object' && c !== null && (c as { type?: string }).type === 'text' && typeof (c as { text?: string }).text === 'string',
  );
  if (firstText) {
    try {
      parsedTextJson = JSON.parse(firstText.text);
    } catch {
      // Plain text response
    }
  }

  return {
    ok: !result.isError,
    toolName,
    isError: Boolean(result.isError),
    content,
    structuredContent: result.structuredContent as Record<string, unknown> | undefined,
    parsedTextJson,
  };
}

export async function closeReaMcpClient(): Promise<void> {
  if (transportInstance) {
    await transportInstance.close().catch(() => {});
  }
  clientInstance = null;
  transportInstance = null;
}
