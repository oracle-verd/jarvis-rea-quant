import { ChangeEvent, FormEvent, useEffect, useMemo, useState } from 'react';
import { Cpu, ExternalLink, FileUp, Globe, Play, ShieldAlert, Sparkles, Terminal } from 'lucide-react';
import {
  ALLOWED_REA_PROBES,
  AnalysisMode,
  DYNAMIC_MODES,
  EvidenceLedgerReport,
  ReaProbeId,
  STATIC_MODES,
} from '../lib/reaProtocol';
import { ReLabDeepPanel } from './ReLabDeepPanel';
import { SectionGuidePanel } from './SectionGuidePanel';
import { ArtifactSummary, RebuiltAppSummary, WorkspaceState } from './types';

interface ReLabViewProps {
  artifacts: ArtifactSummary[];
  reports: EvidenceLedgerReport[];
  rebuiltApps: RebuiltAppSummary[];
  sandboxVerified: boolean;
  onArtifactUploaded: (artifacts: ArtifactSummary[]) => void;
  onReportCreated: (reports: EvidenceLedgerReport[]) => void;
  onRebuiltAppCreated: (payload: {
    rebuiltApp?: RebuiltAppSummary | null;
    artifacts?: ArtifactSummary[];
    reports?: EvidenceLedgerReport[];
    rebuiltApps?: RebuiltAppSummary[];
    state?: WorkspaceState;
  }) => void;
}

interface ReaDoctorInfo {
  cliVersion: string;
  commandCount: number;
  mcpToolCount: number;
  mcpPromptCount?: number;
  installedTools?: Array<{
    id: string;
    available: boolean;
    detail: string;
  }>;
  mcp?: {
    connected: boolean;
    serverName: string;
    serverVersion: string;
    toolCount: number;
    promptCount: number;
    error?: string;
  };
  externalProviders: Array<{
    id: string;
    configured: boolean;
    available: boolean;
  }>;
}

interface McpToolItem {
  name: string;
  description: string;
  inputSchema?: {
    properties?: Record<string, { type?: string; description?: string }>;
    required?: string[];
  };
}

interface McpPromptItem {
  name: string;
  description?: string;
}

const ALL_MODES: { value: AnalysisMode; label: string }[] = [
  { value: 'static_triage', label: 'static_triage (Headers, Entropy, Strings)' },
  { value: 'apk_inspect', label: 'apk_inspect (Android APK / Manifest)' },
  { value: 'js_recover', label: 'js_recover (Web / JS / Electron .asar)' },
  { value: 'pcap_summary', label: 'pcap_summary (Network Capture)' },
  { value: 'evm_audit', label: 'evm_audit (Solidity / EVM)' },
  { value: 'dynamic_trace', label: 'dynamic_trace (Requires VM Sandbox)' },
];

function bytesToBase64(bytes: Uint8Array): string {
  const chunkSize = 0x8000;
  let binary = '';
  for (let i = 0; i < bytes.length; i += chunkSize) {
    const chunk = bytes.subarray(i, i + chunkSize);
    binary += String.fromCharCode(...chunk);
  }
  return btoa(binary);
}

export function ReLabView({
  artifacts,
  reports,
  rebuiltApps,
  sandboxVerified,
  onArtifactUploaded,
  onReportCreated,
  onRebuiltAppCreated,
}: ReLabViewProps) {
  const [selectedArtifact, setSelectedArtifact] = useState<string>(artifacts[0]?.name ?? '');
  const [mode, setMode] = useState<AnalysisMode>('static_triage');
  const [reaProbe, setReaProbe] = useState<ReaProbeId>('auto');
  const [running, setRunning] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [activeReport, setActiveReport] = useState<EvidenceLedgerReport | null>(reports[0] ?? null);
  const [doctorInfo, setDoctorInfo] = useState<ReaDoctorInfo | null>(null);

  const [externalTarget, setExternalTarget] = useState('');
  const [externalInstructions, setExternalInstructions] = useState('');
  const [acquiring, setAcquiring] = useState(false);
  const [rebuildingFromReport, setRebuildingFromReport] = useState(false);

  const [question, setQuestion] = useState(
    'Reconstruct the architecture, control flow, and key behaviors strictly from this REA evidence.',
  );
  const [explaining, setExplaining] = useState(false);
  const [aiReconstruction, setAiReconstruction] = useState<string | null>(null);

  const [mcpTools, setMcpTools] = useState<McpToolItem[]>([]);
  const [mcpPrompts, setMcpPrompts] = useState<McpPromptItem[]>([]);
  const [mcpSearch, setMcpSearch] = useState('');
  const [selectedMcpTool, setSelectedMcpTool] = useState('binary_session');
  const [mcpArgsJson, setMcpArgsJson] = useState('{}');
  const [mcpRunning, setMcpRunning] = useState(false);
  const [mcpResult, setMcpResult] = useState<string | null>(null);
  const [mcpError, setMcpError] = useState<string | null>(null);

  const currentArtifact = selectedArtifact || artifacts[0]?.name || '';
  const displayedReport = activeReport ?? reports[0] ?? null;
  const requiresSandbox = DYNAMIC_MODES.includes(mode) && !sandboxVerified;

  const filteredMcpTools = useMemo(() => {
    const q = mcpSearch.trim().toLowerCase();
    if (!q) return mcpTools;
    return mcpTools.filter(
      (t) => t.name.toLowerCase().includes(q) || t.description.toLowerCase().includes(q),
    );
  }, [mcpTools, mcpSearch]);

  const activeMcpToolMeta = useMemo(
    () =>
      mcpTools.find((t) => t.name === selectedMcpTool) ??
      filteredMcpTools[0] ??
      null,
    [mcpTools, filteredMcpTools, selectedMcpTool],
  );

  async function refreshDoctorAndMcp() {
    try {
      const [docResp, toolsResp, promptsResp] = await Promise.all([
        fetch('/api/rea/doctor'),
        fetch('/api/rea/mcp/tools?limit=300'),
        fetch('/api/rea/mcp/prompts'),
      ]);
      if (docResp.ok) {
        const data = await docResp.json();
        if (data.ok && data.doctor) {
          setDoctorInfo(data.doctor as ReaDoctorInfo);
        }
      }
      if (toolsResp.ok) {
        const data = await toolsResp.json();
        if (data.ok && Array.isArray(data.tools)) {
          const toolsList = data.tools as McpToolItem[];
          setMcpTools(toolsList);
          if (!toolsList.some((t) => t.name === 'binary_session') && toolsList[0]) {
            setSelectedMcpTool(toolsList[0].name);
          }
        }
      }
      if (promptsResp.ok) {
        const data = await promptsResp.json();
        if (data.ok && Array.isArray(data.prompts)) {
          setMcpPrompts(data.prompts as McpPromptItem[]);
        }
      }
    } catch {
      // Non-fatal UI enrichment
    }
  }

  useEffect(() => {
    void refreshDoctorAndMcp();
  }, []);

  async function handleRunAnalysis() {
    if (!currentArtifact || running) return;
    setRunning(true);
    setErrorMsg(null);
    setAiReconstruction(null);
    try {
      const resp = await fetch('/api/rea/analyze', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          artifactName: currentArtifact,
          mode,
          reaProbe,
          sandboxVerified,
        }),
      });
      const data = await resp.json();
      if (data.reports) {
        onReportCreated(data.reports);
      }
      if (data.reportId) {
        setActiveReport(data as EvidenceLedgerReport);
      }
      if (!resp.ok || !data.ok) {
        setErrorMsg(data.error ?? 'Analysis blocked or failed.');
      }
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Request failed.');
    } finally {
      setRunning(false);
    }
  }

  async function handleReconstructLogic() {
    if (!displayedReport || explaining) return;
    setExplaining(true);
    setErrorMsg(null);
    try {
      const resp = await fetch('/api/rea/explain', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          reportId: displayedReport.reportId,
          question,
        }),
      });
      const data = await resp.json();
      if (!resp.ok || !data.ok) {
        setErrorMsg(data.error ?? 'AI Evidence reconstruction failed.');
        return;
      }
      setAiReconstruction(String(data.analysis ?? ''));
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'AI reconstruction request failed.');
    } finally {
      setExplaining(false);
    }
  }

  async function handleFileUpload(e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    setUploading(true);
    setErrorMsg(null);
    try {
      const buffer = await file.arrayBuffer();
      const contentBase64 = bytesToBase64(new Uint8Array(buffer));

      const resp = await fetch('/api/rea/artifacts', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name: file.name, contentBase64 }),
      });
      const data = await resp.json();
      if (!resp.ok || !data.ok) {
        setErrorMsg(data.error ?? 'Upload failed.');
        return;
      }
      onArtifactUploaded(data.artifacts);
      setSelectedArtifact(data.artifact.name);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Upload failed.');
    } finally {
      setUploading(false);
      e.target.value = '';
    }
  }

  async function handleAcquireAndRebuild(e: FormEvent) {
    e.preventDefault();
    const target = externalTarget.trim();
    if (!target || acquiring) return;
    setAcquiring(true);
    setErrorMsg(null);
    setAiReconstruction(null);
    try {
      const resp = await fetch('/api/rea/acquire-and-rebuild', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          target,
          instructions: externalInstructions.trim() || undefined,
          rebuildApp: true,
        }),
      });
      const data = await resp.json();
      if (!resp.ok || !data.ok) {
        setErrorMsg(data.error ?? 'External target acquisition failed.');
        return;
      }
      if (data.report) {
        setActiveReport(data.report as EvidenceLedgerReport);
      }
      if (data.report?.targetMetadata?.artifactName) {
        setSelectedArtifact(String(data.report.targetMetadata.artifactName));
      }
      onRebuiltAppCreated({
        rebuiltApp: data.rebuiltApp,
        artifacts: data.artifacts,
        reports: data.reports,
        rebuiltApps: data.rebuiltApps,
        state: data.state,
      });
      setExternalTarget('');
      setExternalInstructions('');
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'External REA request failed.');
    } finally {
      setAcquiring(false);
    }
  }

  async function handleRebuildFromActiveReport() {
    if (!displayedReport || rebuildingFromReport) return;
    setRebuildingFromReport(true);
    setErrorMsg(null);
    try {
      const resp = await fetch('/api/rea/rebuild-from-report', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ reportId: displayedReport.reportId }),
      });
      const data = await resp.json();
      if (!resp.ok || !data.ok) {
        setErrorMsg(data.error ?? 'Failed to rebuild app from Evidence Ledger.');
        return;
      }
      onRebuiltAppCreated({
        rebuiltApp: data.rebuiltApp,
        rebuiltApps: data.rebuiltApps,
        state: data.state,
      });
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Rebuild request failed.');
    } finally {
      setRebuildingFromReport(false);
    }
  }

  function handleSelectMcpTool(toolName: string) {
    setSelectedMcpTool(toolName);
    setMcpError(null);
    const meta = mcpTools.find((t) => t.name === toolName);
    const props = meta?.inputSchema?.properties ?? {};
    if (toolName === 'binary_session') {
      setMcpArgsJson('{}');
    } else if ('path' in props && currentArtifact) {
      setMcpArgsJson(JSON.stringify({ path: currentArtifact }, null, 2));
    } else if ('target_path' in props && currentArtifact) {
      setMcpArgsJson(JSON.stringify({ target_path: currentArtifact }, null, 2));
    } else {
      setMcpArgsJson('{}');
    }
  }

  async function handleExecuteMcpTool() {
    const toolToRun = activeMcpToolMeta?.name ?? selectedMcpTool;
    if (!toolToRun || mcpRunning) return;
    setMcpRunning(true);
    setMcpError(null);
    try {
      let parsedArgs: Record<string, unknown> = {};
      if (mcpArgsJson.trim()) {
        const raw = JSON.parse(mcpArgsJson) as unknown;
        if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
          throw new Error('MCP Arguments must be a JSON object.');
        }
        parsedArgs = raw as Record<string, unknown>;
      }
      const resp = await fetch('/api/rea/mcp/call', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          toolName: toolToRun,
          arguments: parsedArgs,
        }),
      });
      const data = await resp.json();
      if (!resp.ok || !data.ok) {
        setMcpError(data.error ?? `MCP tool '${toolToRun}' execution failed.`);
        if (data.result) {
          setMcpResult(JSON.stringify(data.result, null, 2));
        }
        return;
      }
      if (data.state) {
        onRebuiltAppCreated({ state: data.state as WorkspaceState });
      }
      const displayPayload = data.result?.parsedTextJson ?? data.result?.structuredContent ?? data.result;
      setMcpResult(JSON.stringify(displayPayload, null, 2));
    } catch (err) {
      setMcpError(err instanceof Error ? err.message : 'Invalid JSON or MCP call failure.');
    } finally {
      setMcpRunning(false);
    }
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h2 className="text-lg font-display font-semibold tracking-tight text-[#161B18] dark:text-[#E8ECE9]">
            Reverse Engineering Evidence Lab (morluto/rea)
          </h2>
          <p className="text-xs text-[#646D67] dark:text-[#8E9892] mt-0.5">
            Powered by local <span className="font-mono text-[#2A8556] dark:text-[#5DBE8A]">rea-agents</span> static analyzers; artifacts stay confined to the workspace and dynamic modes require VM verification.
          </p>
        </div>

        <label className="ac-glass-btn inline-flex items-center gap-2 px-3 py-2 rounded-xl text-xs font-medium cursor-pointer whitespace-nowrap shrink-0">
          <FileUp className="w-3.5 h-3.5 text-[#2A8556] dark:text-[#5DBE8A]" aria-hidden="true" />
          {uploading ? 'Uploading...' : 'Upload App / Binary / Bundle'}
          <input type="file" onChange={handleFileUpload} className="sr-only" disabled={uploading} />
        </label>
      </div>

      <SectionGuidePanel sectionId="relab" />

      {/* REA Engine Readiness Strip */}
      {doctorInfo && (
        <section
          data-testid="rea-doctor-strip"
          className="ac-surface px-4 py-2.5 rounded-2xl flex flex-wrap items-center justify-between gap-3 text-xs font-mono"
        >
          <div className="flex flex-wrap items-center gap-2.5 text-[#353C38] dark:text-[#CBD3CE]">
            <Cpu className="w-3.5 h-3.5 text-[#2A8556] dark:text-[#5DBE8A] shrink-0" aria-hidden="true" />
            <span>
              rea-agents <span className="text-[#2A8556] dark:text-[#5DBE8A]">v{doctorInfo.cliVersion}</span>
            </span>
            <span className="text-[#646D67] dark:text-[#8E9892]" aria-hidden="true">·</span>
            <span className={doctorInfo.mcp?.connected ? 'text-[#2A8556] dark:text-[#5DBE8A]' : 'text-amber-700 dark:text-amber-300'}>
              {doctorInfo.mcp?.connected
                ? `MCP Connected (${doctorInfo.mcp.toolCount} tools · ${doctorInfo.mcp.promptCount} prompts)`
                : `${doctorInfo.commandCount} CLI / ${doctorInfo.mcpToolCount} MCP specs`}
            </span>
            <span className="text-[#646D67] dark:text-[#8E9892]" aria-hidden="true">·</span>
            <span className="text-teal-700 dark:text-cyan-300">JS / PE / ELF / Mach-O / APK / WASM / SQLite / BEAM / GGUF / UEFI</span>
          </div>
          <div className="flex flex-wrap items-center gap-2 text-[11px] text-[#646D67] dark:text-[#8E9892]">
            {doctorInfo.installedTools?.map((tool) => (
              <span key={tool.id} className={tool.available ? 'text-[#2A8556] dark:text-[#5DBE8A]' : 'opacity-60'}>
                {tool.id}: {tool.available ? 'ready' : 'missing'}
              </span>
            ))}
            {doctorInfo.externalProviders.map((prov) => (
              <span key={prov.id} className={prov.available ? 'text-[#2A8556] dark:text-[#5DBE8A]' : 'opacity-60'}>
                {prov.id}: {prov.available ? 'ready' : 'host-optional'}
              </span>
            ))}
            <button
              type="button"
              onClick={() => void refreshDoctorAndMcp()}
              className="ac-glass-btn px-2 py-0.5 rounded-lg cursor-pointer"
            >
              Refresh Engine
            </button>
          </div>
        </section>
      )}

      {/* Acquire & Reverse Engineer External App */}
      <section className="ac-surface p-4 rounded-2xl space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Globe className="w-4 h-4 text-[#2A8556] dark:text-[#5DBE8A] shrink-0" aria-hidden="true" />
            <h3 className="text-sm font-display font-semibold text-[#161B18] dark:text-[#E8ECE9]">
              Acquire &amp; Reverse Engineer Any External App (morluto/rea)
            </h3>
          </div>
          <span className="text-[11px] font-mono text-[#646D67] dark:text-[#8E9892]">
            Supports https:// URLs · github:owner/repo · npm:package · or App Name
          </span>
        </div>

        <form onSubmit={handleAcquireAndRebuild} className="grid grid-cols-1 lg:grid-cols-12 gap-3 items-end">
          <div className="lg:col-span-5">
            <label htmlFor="rea-external-target" className="block text-xs text-[#646D67] dark:text-[#8E9892] mb-1.5">
              External Target
            </label>
            <input
              id="rea-external-target"
              type="text"
              value={externalTarget}
              onChange={(e) => setExternalTarget(e.target.value)}
              placeholder="e.g. Netflix, https://example.com, github:morluto/rea, npm:zod"
              className="w-full bg-white dark:bg-[#0B100E] border border-black/15 dark:border-white/15 rounded-xl px-3 py-2 text-xs font-mono text-[#161B18] dark:text-[#E8ECE9] placeholder:text-[#646D67] dark:placeholder:text-[#8E9892] focus:outline-none focus:border-[#2A8556] dark:focus:border-[#5DBE8A]"
            />
          </div>
          <div className="lg:col-span-4">
            <label htmlFor="rea-external-instructions" className="block text-xs text-[#646D67] dark:text-[#8E9892] mb-1.5">
              Rebuild / Inspection Notes (Optional)
            </label>
            <input
              id="rea-external-instructions"
              type="text"
              value={externalInstructions}
              onChange={(e) => setExternalInstructions(e.target.value)}
              placeholder="e.g. Clean-room interactive UI with dark dashboard"
              className="w-full bg-white dark:bg-[#0B100E] border border-black/15 dark:border-white/15 rounded-xl px-3 py-2 text-xs font-mono text-[#161B18] dark:text-[#E8ECE9] placeholder:text-[#646D67] dark:placeholder:text-[#8E9892] focus:outline-none focus:border-[#2A8556] dark:focus:border-[#5DBE8A]"
            />
          </div>
          <div className="lg:col-span-3">
            <button
              type="submit"
              disabled={acquiring || !externalTarget.trim()}
              className="w-full ac-primary-btn inline-flex items-center justify-center gap-2 px-4 py-2 rounded-xl text-xs font-medium disabled:opacity-45 cursor-pointer whitespace-nowrap"
            >
              <Sparkles className="w-3.5 h-3.5" aria-hidden="true" />
              {acquiring ? 'Acquiring & Rebuilding...' : 'REA & Build Interactive App'}
            </button>
          </div>
        </form>
      </section>

      {/* Rebuilt Interactive Apps Launcher */}
      {rebuiltApps.length > 0 && (
        <section
          data-testid="rebuilt-apps-panel"
          className="ac-surface p-4 rounded-2xl space-y-3"
        >
          <div className="flex flex-wrap items-center justify-between gap-2 pb-2 border-b border-black/[0.08] dark:border-white/[0.08]">
            <h3 className="text-sm font-display font-semibold text-[#161B18] dark:text-[#E8ECE9]">
              Rebuilt Interactive Apps ({rebuiltApps.length})
            </h3>
            <span className="text-[11px] font-mono text-[#2A8556] dark:text-[#5DBE8A]">
              Sandboxed Clean-Room Tab Ready
            </span>
          </div>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            {rebuiltApps.map((app) => (
              <div
                key={app.appId}
                className="ac-surface-muted p-3.5 rounded-xl flex flex-col justify-between gap-3"
              >
                <div className="space-y-1 min-w-0">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-semibold text-[#161B18] dark:text-[#E8ECE9] truncate">{app.title}</span>
                    <span className="text-[11px] font-mono text-[#2A8556] dark:text-[#5DBE8A] uppercase shrink-0">
                      {app.targetKind}
                    </span>
                  </div>
                  <div className="text-[11px] font-mono text-[#646D67] dark:text-[#8E9892] truncate">{app.targetInput}</div>
                  <p className="text-xs text-[#353C38] dark:text-[#CBD3CE] leading-relaxed line-clamp-2">{app.summary}</p>
                </div>
                <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-black/[0.08] dark:border-white/[0.08]">
                  <span className="text-[11px] font-mono text-[#646D67] dark:text-[#8E9892]">
                    {new Date(app.createdAtUtc).toLocaleTimeString('en-US', { hour12: false })}
                  </span>
                  <a
                    href={app.url}
                    target="_blank"
                    rel="noopener noreferrer"
                    data-testid={`open-rebuilt-app-${app.appId}`}
                    className="ac-glass-btn inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium text-[#2A8556] dark:text-[#5DBE8A] whitespace-nowrap"
                  >
                    <ExternalLink className="w-3.5 h-3.5" aria-hidden="true" />
                    Open in New Tab
                  </a>
                </div>
              </div>
            ))}
          </div>
        </section>
      )}

      {/* Controls Bar */}
      <section className="ac-surface p-4 rounded-2xl space-y-4">
        <div className="grid grid-cols-1 md:grid-cols-4 gap-4 items-end">
          <div>
            <label htmlFor="rea-artifact-select" className="block text-xs text-[#646D67] dark:text-[#8E9892] mb-1.5">
              Target Artifact
            </label>
            <select
              id="rea-artifact-select"
              value={currentArtifact}
              onChange={(e) => setSelectedArtifact(e.target.value)}
              className="w-full bg-white dark:bg-[#0B100E] border border-black/15 dark:border-white/15 rounded-xl px-3 py-2 text-xs font-mono text-[#161B18] dark:text-[#E8ECE9] focus:outline-none focus:border-[#2A8556] dark:focus:border-[#5DBE8A]"
            >
              {artifacts.map((a) => (
                <option key={a.name} value={a.name}>
                  {a.name} ({a.sizeBytes} bytes)
                </option>
              ))}
            </select>
          </div>

          <div>
            <label htmlFor="rea-mode-select" className="block text-xs text-[#646D67] dark:text-[#8E9892] mb-1.5">
              Analysis Mode
            </label>
            <select
              id="rea-mode-select"
              value={mode}
              onChange={(e) => setMode(e.target.value as AnalysisMode)}
              className="w-full bg-white dark:bg-[#0B100E] border border-black/15 dark:border-white/15 rounded-xl px-3 py-2 text-xs font-mono text-[#161B18] dark:text-[#E8ECE9] focus:outline-none focus:border-[#2A8556] dark:focus:border-[#5DBE8A]"
            >
              {ALL_MODES.map((m) => (
                <option key={m.value} value={m.value}>
                  {m.label}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label htmlFor="rea-probe-select" className="block text-xs text-[#646D67] dark:text-[#8E9892] mb-1.5">
              morluto/rea Probe
            </label>
            <select
              id="rea-probe-select"
              value={reaProbe}
              onChange={(e) => setReaProbe(e.target.value as ReaProbeId)}
              className="w-full bg-white dark:bg-[#0B100E] border border-black/15 dark:border-white/15 rounded-xl px-3 py-2 text-xs font-mono text-[#161B18] dark:text-[#E8ECE9] focus:outline-none focus:border-[#2A8556] dark:focus:border-[#5DBE8A]"
            >
              {ALLOWED_REA_PROBES.map((probe) => (
                <option key={probe} value={probe}>
                  {probe === 'auto' ? 'auto (Smart Format Dispatch)' : probe}
                </option>
              ))}
            </select>
          </div>

          <div className="flex flex-wrap items-center gap-3">
            <button
              type="button"
              onClick={handleRunAnalysis}
              disabled={running || !currentArtifact}
              className="ac-primary-btn inline-flex items-center justify-center gap-2 px-4 py-2 rounded-xl text-xs font-medium disabled:opacity-45 cursor-pointer whitespace-nowrap shrink-0 w-full md:w-auto"
            >
              <Play className="w-3.5 h-3.5" aria-hidden="true" />
              {running ? 'Running REA Probes...' : 'Run Analysis'}
            </button>
            <span className="text-xs font-mono text-[#646D67] dark:text-[#8E9892] whitespace-nowrap">
              {STATIC_MODES.includes(mode) ? 'Static Gate: Safe' : 'Dynamic Gate'}
            </span>
          </div>
        </div>

        {requiresSandbox && (
          <div className="p-3 rounded-xl bg-amber-500/10 border border-amber-500/35 text-xs text-amber-800 dark:text-amber-200 flex items-center gap-2">
            <ShieldAlert className="w-4 h-4 shrink-0 text-amber-500" aria-hidden="true" />
            <span>
              Dynamic/runtime analysis is blocked while Sandbox is Static-Only. Confirm isolated VM execution via &ldquo;Static Lock / VM Verified&rdquo; in the top bar or switch to a static mode.
            </span>
          </div>
        )}

        {errorMsg && (
          <div role="alert" className="p-3 rounded-xl bg-rose-500/10 border border-rose-500/35 text-xs text-rose-700 dark:text-rose-200 font-mono">
            {errorMsg}
          </div>
        )}
      </section>

      <ReLabDeepPanel selectedArtifact={currentArtifact} sandboxVerified={sandboxVerified} />

      {/* Evidence Ledger + Saved Reports */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
        <section className="lg:col-span-8 ac-surface p-5 rounded-2xl space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-black/[0.08] dark:border-white/[0.08]">
            <h3 className="text-sm font-display font-semibold text-[#161B18] dark:text-[#E8ECE9]">Evidence Ledger</h3>
            {displayedReport && (
              <span
                className={`text-xs font-mono ${
                  displayedReport.status === 'success' ? 'text-[#2A8556] dark:text-[#5DBE8A]' : 'text-rose-600 dark:text-rose-400'
                }`}
              >
                {displayedReport.status.toUpperCase()} · {displayedReport.analysisMode}
              </span>
            )}
          </div>

          {!displayedReport ? (
            <div className="py-10 text-center text-xs text-[#646D67] dark:text-[#8E9892]">
              No Evidence Ledger report selected. Select an artifact above and click &ldquo;Run Analysis&rdquo;.
            </div>
          ) : (
            <div className="space-y-4 text-xs">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pb-4 border-b border-black/[0.08] dark:border-white/[0.08]">
                <div>
                  <span className="text-[#646D67] dark:text-[#8E9892] block">Target Artifact</span>
                  <span className="font-mono text-[#161B18] dark:text-[#E8ECE9]">{displayedReport.targetMetadata.artifactName}</span>
                </div>
                <div>
                  <span className="text-[#646D67] dark:text-[#8E9892] block">Detected Format</span>
                  <span className="font-mono text-teal-700 dark:text-cyan-300">
                    {displayedReport.reaEngine?.detectedFormat
                      ? `${displayedReport.targetMetadata.magicFormat} (${displayedReport.reaEngine.detectedFormat})`
                      : displayedReport.targetMetadata.magicFormat}
                  </span>
                </div>
                <div>
                  <span className="text-[#646D67] dark:text-[#8E9892] block">Size &amp; Shannon Entropy</span>
                  <span className="font-mono tabular-nums text-[#161B18] dark:text-[#E8ECE9]">
                    {displayedReport.targetMetadata.sizeBytes} bytes · {displayedReport.targetMetadata.shannonEntropy} bits/byte
                  </span>
                </div>
                <div>
                  <span className="text-[#646D67] dark:text-[#8E9892] block">SHA-256 Digest</span>
                  <span className="font-mono text-[#353C38] dark:text-[#CBD3CE] break-all">{displayedReport.targetMetadata.sha256}</span>
                </div>
              </div>

              {displayedReport.reaEngine && displayedReport.reaEngine.probes.length > 0 && (
                <div className="space-y-2.5">
                  <h4 className="font-medium text-[#161B18] dark:text-[#E8ECE9]">
                    morluto/rea Probe Results (v{displayedReport.reaEngine.cliVersion})
                  </h4>
                  <div className="space-y-2">
                    {displayedReport.reaEngine.probes.map((probe) => (
                      <div
                        key={probe.command}
                        className="ac-surface-muted p-3 rounded-xl space-y-1.5 font-mono text-[11px]"
                      >
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <span className="text-teal-700 dark:text-cyan-300 font-semibold">{probe.command}</span>
                          <span className={probe.ok ? 'text-[#2A8556] dark:text-[#5DBE8A]' : 'text-amber-700 dark:text-amber-300'}>
                            {probe.ok ? 'EVIDENCE CAPTURED' : 'PROVIDER NOTE'}
                          </span>
                        </div>
                        {probe.evidenceId && (
                          <div className="text-[#646D67] dark:text-[#8E9892] truncate">evidence_id: {probe.evidenceId}</div>
                        )}
                        {probe.ok ? (
                          <pre className="text-[#353C38] dark:text-[#CBD3CE] overflow-x-auto whitespace-pre-wrap break-words">
                            {JSON.stringify(probe.summary, null, 2)}
                          </pre>
                        ) : (
                          <div className="text-amber-700 dark:text-amber-200">{probe.error}</div>
                        )}
                      </div>
                    ))}
                  </div>
                </div>
              )}

              <div>
                <h4 className="font-medium text-[#161B18] dark:text-[#E8ECE9] mb-2">Static Indicators</h4>
                <ul className="space-y-1.5 text-[#353C38] dark:text-[#CBD3CE] font-mono">
                  {displayedReport.staticFindings.suspiciousIndicators.map((ind, idx) => (
                    <li key={idx} className="leading-relaxed">
                      • {ind}
                    </li>
                  ))}
                </ul>
              </div>

              {displayedReport.staticFindings.printableStringsSample.length > 0 && (
                <div>
                  <h4 className="font-medium text-[#161B18] dark:text-[#E8ECE9] mb-2">Extracted Printable Strings</h4>
                  <pre className="ac-surface-muted p-3 rounded-xl font-mono text-[11px] text-[#353C38] dark:text-[#CBD3CE] overflow-x-auto">
                    {displayedReport.staticFindings.printableStringsSample.join('\n')}
                  </pre>
                </div>
              )}

              <div className="pt-3 border-t border-black/[0.08] dark:border-white/[0.08] space-y-1.5">
                <div>
                  <span className="text-[#646D67] dark:text-[#8E9892]">Reconstructed Logic: </span>
                  <span className="text-[#161B18] dark:text-[#E8ECE9]">{displayedReport.reconstructedLogic}</span>
                </div>
                <div>
                  <span className="text-[#646D67] dark:text-[#8E9892]">Next Verification Step: </span>
                  <span className="text-teal-700 dark:text-cyan-300">{displayedReport.confidenceAndNextStep}</span>
                </div>
              </div>

              {/* AI Evidence Reconstruction & Interactive App Rebuild */}
              {displayedReport.ok && (
                <div className="pt-4 border-t border-black/[0.08] dark:border-white/[0.08] space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <h4 className="font-medium text-[#161B18] dark:text-[#E8ECE9]">
                      JARVIS Logic &amp; Architecture Reconstruction
                    </h4>
                    <button
                      type="button"
                      onClick={handleRebuildFromActiveReport}
                      disabled={rebuildingFromReport}
                      className="ac-glass-btn inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-medium text-[#2A8556] dark:text-[#5DBE8A] disabled:opacity-45 cursor-pointer whitespace-nowrap"
                    >
                      <ExternalLink className="w-3.5 h-3.5" aria-hidden="true" />
                      {rebuildingFromReport ? 'Synthesizing App...' : 'Build Interactive App'}
                    </button>
                  </div>
                  <div className="flex flex-col sm:flex-row gap-2">
                    <label htmlFor="rea-ai-question" className="sr-only">
                      Question about this artifact
                    </label>
                    <input
                      id="rea-ai-question"
                      type="text"
                      value={question}
                      onChange={(e) => setQuestion(e.target.value)}
                      placeholder="Ask JARVIS what this artifact does based strictly on REA evidence..."
                      className="flex-1 bg-white dark:bg-[#0B100E] border border-black/15 dark:border-white/15 rounded-xl px-3 py-2 text-xs font-mono text-[#161B18] dark:text-[#E8ECE9] focus:outline-none focus:border-[#2A8556] dark:focus:border-[#5DBE8A]"
                    />
                    <button
                      type="button"
                      onClick={handleReconstructLogic}
                      disabled={explaining}
                      className="ac-primary-btn inline-flex items-center justify-center gap-1.5 px-4 py-2 rounded-xl text-xs font-medium disabled:opacity-45 cursor-pointer whitespace-nowrap shrink-0"
                    >
                      <Sparkles className="w-3.5 h-3.5" aria-hidden="true" />
                      {explaining ? 'Reconstructing...' : 'Reconstruct Logic'}
                    </button>
                  </div>
                  {aiReconstruction && (
                    <pre
                      data-testid="rea-ai-reconstruction"
                      className="ac-surface-muted p-3.5 rounded-xl font-mono text-[11px] text-[#161B18] dark:text-[#E8ECE9] whitespace-pre-wrap break-words leading-relaxed"
                    >
                      {aiReconstruction}
                    </pre>
                  )}
                </div>
              )}
            </div>
          )}
        </section>

        <section className="lg:col-span-4 ac-surface p-4 rounded-2xl space-y-3">
          <h3 className="text-sm font-display font-semibold text-[#161B18] dark:text-[#E8ECE9] pb-2 border-b border-black/[0.08] dark:border-white/[0.08]">
            Saved Evidence Logs ({reports.length})
          </h3>
          {reports.length === 0 ? (
            <p className="text-xs text-[#646D67] dark:text-[#8E9892] py-4">No persisted reports yet. Run an analysis to generate one.</p>
          ) : (
            <div className="space-y-1.5 max-h-[420px] overflow-y-auto">
              {reports.map((rep) => {
                const selected = displayedReport?.reportId === rep.reportId;
                return (
                  <button
                    key={rep.reportId}
                    type="button"
                    onClick={() => {
                      setActiveReport(rep);
                      setAiReconstruction(null);
                    }}
                    className={`w-full text-left p-2.5 rounded-xl border text-xs transition-colors cursor-pointer ${
                      selected
                        ? 'bg-[#1C211E] text-white border-[#1C211E] dark:bg-[#2C322E] dark:border-[#5DBE8A]/45 dark:text-[#E8ECE9]'
                        : 'ac-surface-muted hover:border-black/20 dark:hover:border-white/20'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2 font-mono">
                      <span className="truncate font-medium">{rep.targetMetadata.artifactName}</span>
                      <span className={rep.status === 'success' ? 'text-[#2A8556] dark:text-[#5DBE8A]' : 'text-rose-500'}>
                        {rep.status}
                      </span>
                    </div>
                    <div className={`text-[11px] font-mono mt-1 truncate ${selected ? 'text-white/75' : 'text-[#646D67] dark:text-[#8E9892]'}`}>
                      {rep.analysisMode} · {new Date(rep.timestampUtc).toLocaleTimeString('en-US', { hour12: false })}
                    </div>
                  </button>
                );
              })}
            </div>
          )}
        </section>
      </div>

      {/* Reverse Engineer Anything MCP Console */}
      <section
        data-testid="rea-mcp-console"
        className="ac-surface p-4 rounded-2xl space-y-4"
      >
        <div className="flex flex-wrap items-center justify-between gap-2 pb-2 border-b border-black/[0.08] dark:border-white/[0.08]">
          <div className="flex items-center gap-2">
            <Terminal className="w-4 h-4 text-[#2A8556] dark:text-[#5DBE8A] shrink-0" aria-hidden="true" />
            <h3 className="text-sm font-display font-semibold text-[#161B18] dark:text-[#E8ECE9]">
              Reverse Engineer Anything MCP Console ({mcpTools.length || doctorInfo?.mcpToolCount || 263} Tools · {mcpPrompts.length || doctorInfo?.mcpPromptCount || 6} Prompts)
            </h3>
          </div>
          <span className="text-[11px] font-mono text-[#2A8556] dark:text-[#5DBE8A]">
            {doctorInfo?.mcp?.connected
              ? `Live stdio MCP · ${doctorInfo.mcp.serverName}@${doctorInfo.mcp.serverVersion}`
              : 'Stdio MCP Ready (.mcp.json)'}
          </span>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-start">
          <div className="lg:col-span-5 space-y-3">
            <div>
              <label htmlFor="rea-mcp-search" className="block text-xs text-[#646D67] dark:text-[#8E9892] mb-1.5">
                Filter MCP Tools
              </label>
              <input
                id="rea-mcp-search"
                type="text"
                value={mcpSearch}
                onChange={(e) => setMcpSearch(e.target.value)}
                placeholder="Search 263 MCP tools (e.g. recover_javascript, binary_session, wasm)..."
                className="w-full bg-white dark:bg-[#0B100E] border border-black/15 dark:border-white/15 rounded-xl px-3 py-2 text-xs font-mono text-[#161B18] dark:text-[#E8ECE9] placeholder:text-[#646D67] dark:placeholder:text-[#8E9892] focus:outline-none focus:border-[#2A8556] dark:focus:border-[#5DBE8A]"
              />
            </div>

            <div>
              <label htmlFor="rea-mcp-tool-select" className="block text-xs text-[#646D67] dark:text-[#8E9892] mb-1.5">
                MCP Tool ({filteredMcpTools.length} shown)
              </label>
              <select
                id="rea-mcp-tool-select"
                value={activeMcpToolMeta?.name ?? selectedMcpTool}
                onChange={(e) => handleSelectMcpTool(e.target.value)}
                className="w-full bg-white dark:bg-[#0B100E] border border-black/15 dark:border-white/15 rounded-xl px-3 py-2 text-xs font-mono text-[#161B18] dark:text-[#E8ECE9] focus:outline-none focus:border-[#2A8556] dark:focus:border-[#5DBE8A]"
              >
                {filteredMcpTools.length === 0 ? (
                  <option value={selectedMcpTool}>
                    {mcpTools.length === 0 ? 'Loading MCP tool registry...' : 'No matching tools'}
                  </option>
                ) : (
                  filteredMcpTools.map((tool) => (
                    <option key={tool.name} value={tool.name}>
                      {tool.name}
                    </option>
                  ))
                )}
              </select>
            </div>

            {activeMcpToolMeta && (
              <div className="ac-surface-muted p-3 rounded-xl space-y-1.5 text-xs">
                <div className="font-mono text-teal-700 dark:text-cyan-300 font-semibold">{activeMcpToolMeta.name}</div>
                <p className="text-[#353C38] dark:text-[#CBD3CE] leading-relaxed">{activeMcpToolMeta.description}</p>
                {activeMcpToolMeta.inputSchema?.properties && (
                  <div className="text-[11px] font-mono text-[#646D67] dark:text-[#8E9892] pt-1">
                    Params: {Object.keys(activeMcpToolMeta.inputSchema.properties).join(', ') || 'none'}
                  </div>
                )}
              </div>
            )}

            {mcpPrompts.length > 0 && (
              <div className="ac-surface-muted p-3 rounded-xl space-y-2">
                <div className="text-[11px] font-mono text-[#646D67] dark:text-[#8E9892]">
                  Guided MCP Prompts ({mcpPrompts.length}) — click to filter related tools
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {mcpPrompts.map((p) => (
                    <button
                      key={p.name}
                      type="button"
                      title={p.description ?? p.name}
                      onClick={() => {
                        const kw = p.name.split(/[_-]/)[0] || p.name;
                        setMcpSearch(kw);
                        const matched = mcpTools.find(
                          (t) => t.name.toLowerCase().includes(kw.toLowerCase()) || t.description.toLowerCase().includes(kw.toLowerCase()),
                        );
                        if (matched) handleSelectMcpTool(matched.name);
                      }}
                      className="ac-glass-btn px-2 py-1 rounded-lg text-[11px] font-mono text-teal-700 dark:text-cyan-300 cursor-pointer"
                    >
                      {p.name}
                    </button>
                  ))}
                </div>
              </div>
            )}
          </div>

          <div className="lg:col-span-7 space-y-3">
            <div>
              <label htmlFor="rea-mcp-args" className="block text-xs text-[#646D67] dark:text-[#8E9892] mb-1.5">
                Arguments JSON (relative paths resolve inside workspace artifacts)
              </label>
              <textarea
                id="rea-mcp-args"
                rows={4}
                value={mcpArgsJson}
                onChange={(e) => setMcpArgsJson(e.target.value)}
                className="w-full bg-white dark:bg-[#0B100E] border border-black/15 dark:border-white/15 rounded-xl p-3 text-xs font-mono text-[#161B18] dark:text-[#E8ECE9] focus:outline-none focus:border-[#2A8556] dark:focus:border-[#5DBE8A]"
              />
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={handleExecuteMcpTool}
                  disabled={mcpRunning || !activeMcpToolMeta}
                  className="ac-primary-btn inline-flex items-center gap-2 px-4 py-2 rounded-xl text-xs font-medium disabled:opacity-45 cursor-pointer whitespace-nowrap"
                >
                  <Play className="w-3.5 h-3.5" aria-hidden="true" />
                  {mcpRunning ? 'Executing MCP Tool...' : 'Execute MCP Tool'}
                </button>
                {mcpResult && (
                  <button
                    type="button"
                    onClick={() => {
                      setMcpResult(null);
                      setMcpError(null);
                    }}
                    className="ac-glass-btn px-3 py-2 rounded-xl text-xs font-mono cursor-pointer"
                  >
                    Clear Output
                  </button>
                )}
              </div>
              <span className="text-[11px] font-mono text-[#646D67] dark:text-[#8E9892]">
                Dynamic tools (Frida/LLDB/GDB) enforce Sandbox Verified lock
              </span>
            </div>

            {mcpError && (
              <div role="alert" className="p-3 rounded-xl bg-rose-500/10 border border-rose-500/35 text-xs text-rose-700 dark:text-rose-200 font-mono">
                {mcpError}
              </div>
            )}

            {mcpResult && (
              <pre
                data-testid="mcp-call-result"
                className="ac-surface-muted p-3.5 rounded-xl font-mono text-[11px] text-[#161B18] dark:text-[#E8ECE9] max-h-[300px] overflow-auto whitespace-pre-wrap break-words"
              >
                {mcpResult}
              </pre>
            )}
          </div>
        </div>
      </section>
    </div>
  );
}
