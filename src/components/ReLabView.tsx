import { ChangeEvent, useState } from 'react';
import { FileUp, Play, ShieldAlert } from 'lucide-react';
import { AnalysisMode, DYNAMIC_MODES, EvidenceLedgerReport, STATIC_MODES } from '../lib/reaProtocol';
import { ArtifactSummary } from './types';

interface ReLabViewProps {
  artifacts: ArtifactSummary[];
  reports: EvidenceLedgerReport[];
  sandboxVerified: boolean;
  onArtifactUploaded: (artifacts: ArtifactSummary[]) => void;
  onReportCreated: (reports: EvidenceLedgerReport[]) => void;
}

const ALL_MODES: { value: AnalysisMode; label: string }[] = [
  { value: 'static_triage', label: 'static_triage (Headers, Entropy, Strings)' },
  { value: 'apk_inspect', label: 'apk_inspect (Android APK / Manifest)' },
  { value: 'js_recover', label: 'js_recover (Web / JS Bundle)' },
  { value: 'pcap_summary', label: 'pcap_summary (Network Capture)' },
  { value: 'evm_audit', label: 'evm_audit (Solidity / EVM)' },
  { value: 'dynamic_trace', label: 'dynamic_trace (Requires VM Sandbox)' },
];

export function ReLabView({
  artifacts,
  reports,
  sandboxVerified,
  onArtifactUploaded,
  onReportCreated,
}: ReLabViewProps) {
  const [selectedArtifact, setSelectedArtifact] = useState<string>(artifacts[0]?.name ?? '');
  const [mode, setMode] = useState<AnalysisMode>('static_triage');
  const [running, setRunning] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [activeReport, setActiveReport] = useState<EvidenceLedgerReport | null>(reports[0] ?? null);

  const currentArtifact = selectedArtifact || artifacts[0]?.name || '';
  const requiresSandbox = DYNAMIC_MODES.includes(mode) && !sandboxVerified;

  async function handleRunAnalysis() {
    if (!currentArtifact || running) return;
    setRunning(true);
    setErrorMsg(null);
    try {
      const resp = await fetch('/api/rea/analyze', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          artifactName: currentArtifact,
          mode,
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

  async function handleFileUpload(e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    setUploading(true);
    setErrorMsg(null);
    try {
      const buffer = await file.arrayBuffer();
      const bytes = new Uint8Array(buffer);
      let binary = '';
      for (let i = 0; i < bytes.length; i++) {
        binary += String.fromCharCode(bytes[i]);
      }
      const contentBase64 = btoa(binary);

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

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h2 className="text-base font-semibold text-slate-100">Reverse Engineering Evidence Lab</h2>
          <p className="text-xs text-slate-400 mt-0.5">
            Artifacts are confined to the isolated workspace directory; dynamic execution requires explicit VM verification.
          </p>
        </div>

        <label className="inline-flex items-center gap-2 px-3 py-2 rounded-md text-xs font-medium bg-[#0d1421] border border-slate-700 text-slate-200 hover:bg-slate-800 cursor-pointer whitespace-nowrap shrink-0">
          <FileUp className="w-3.5 h-3.5 text-cyan-300" aria-hidden="true" />
          {uploading ? 'Uploading...' : 'Upload Artifact'}
          <input type="file" onChange={handleFileUpload} className="sr-only" disabled={uploading} />
        </label>
      </div>

      {/* Controls Bar */}
      <section className="p-4 rounded-lg bg-[#0d1421] border border-slate-800/90 space-y-4">
        <div className="grid grid-cols-1 md:grid-cols-3 gap-4 items-end">
          <div>
            <label htmlFor="rea-artifact-select" className="block text-xs text-slate-400 mb-1.5">
              Target Artifact
            </label>
            <select
              id="rea-artifact-select"
              value={currentArtifact}
              onChange={(e) => setSelectedArtifact(e.target.value)}
              className="w-full bg-[#070b12] border border-slate-700/80 rounded-md px-3 py-2 text-xs font-mono text-slate-100 focus:outline-none focus:border-cyan-400"
            >
              {artifacts.map((a) => (
                <option key={a.name} value={a.name}>
                  {a.name} ({a.sizeBytes} bytes)
                </option>
              ))}
            </select>
          </div>

          <div>
            <label htmlFor="rea-mode-select" className="block text-xs text-slate-400 mb-1.5">
              Analysis Mode
            </label>
            <select
              id="rea-mode-select"
              value={mode}
              onChange={(e) => setMode(e.target.value as AnalysisMode)}
              className="w-full bg-[#070b12] border border-slate-700/80 rounded-md px-3 py-2 text-xs font-mono text-slate-100 focus:outline-none focus:border-cyan-400"
            >
              {ALL_MODES.map((m) => (
                <option key={m.value} value={m.value}>
                  {m.label}
                </option>
              ))}
            </select>
          </div>

          <div className="flex flex-wrap items-center gap-3">
            <button
              type="button"
              onClick={handleRunAnalysis}
              disabled={running || !currentArtifact}
              className="inline-flex items-center justify-center gap-2 px-4 py-2 rounded-md text-xs font-medium bg-cyan-500/15 text-cyan-200 border border-cyan-500/40 hover:bg-cyan-500/25 disabled:opacity-45 cursor-pointer whitespace-nowrap shrink-0 w-full md:w-auto"
            >
              <Play className="w-3.5 h-3.5" aria-hidden="true" />
              {running ? 'Running Analysis...' : 'Run Analysis'}
            </button>
            <span className="text-xs font-mono text-slate-400 whitespace-nowrap">
              {STATIC_MODES.includes(mode) ? 'Static Gate: Safe' : 'Dynamic Gate'}
            </span>
          </div>
        </div>

        {requiresSandbox && (
          <div className="p-3 rounded-md bg-amber-500/10 border border-amber-500/35 text-xs text-amber-200 flex items-center gap-2">
            <ShieldAlert className="w-4 h-4 shrink-0 text-amber-300" aria-hidden="true" />
            <span>
              Dynamic/runtime analysis is blocked while Sandbox is Static-Only. Confirm isolated VM execution via "Verify Sandbox" in the top bar or switch to a static mode.
            </span>
          </div>
        )}

        {errorMsg && (
          <div role="alert" className="p-3 rounded-md bg-rose-500/10 border border-rose-500/35 text-xs text-rose-200 font-mono">
            {errorMsg}
          </div>
        )}
      </section>

      {/* Evidence Ledger + Saved Reports */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
        <section className="lg:col-span-8 p-5 rounded-lg bg-[#0d1421] border border-slate-800/90 space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-slate-800/80">
            <h3 className="text-sm font-semibold text-slate-100">Evidence Ledger</h3>
            {activeReport && (
              <span
                className={`text-xs font-mono ${
                  activeReport.status === 'success' ? 'text-emerald-400' : 'text-rose-400'
                }`}
              >
                {activeReport.status.toUpperCase()} · {activeReport.analysisMode}
              </span>
            )}
          </div>

          {!activeReport ? (
            <div className="py-10 text-center text-xs text-slate-400">
              No Evidence Ledger report selected. Select an artifact above and click "Run Analysis".
            </div>
          ) : (
            <div className="space-y-4 text-xs">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pb-4 border-b border-slate-800/70">
                <div>
                  <span className="text-slate-400 block">Target Artifact</span>
                  <span className="font-mono text-slate-100">{activeReport.targetMetadata.artifactName}</span>
                </div>
                <div>
                  <span className="text-slate-400 block">Detected Format</span>
                  <span className="font-mono text-cyan-300">{activeReport.targetMetadata.magicFormat}</span>
                </div>
                <div>
                  <span className="text-slate-400 block">Size &amp; Shannon Entropy</span>
                  <span className="font-mono tabular-nums text-slate-200">
                    {activeReport.targetMetadata.sizeBytes} bytes · {activeReport.targetMetadata.shannonEntropy} bits/byte
                  </span>
                </div>
                <div>
                  <span className="text-slate-400 block">SHA-256 Digest</span>
                  <span className="font-mono text-slate-300 break-all">{activeReport.targetMetadata.sha256}</span>
                </div>
              </div>

              <div>
                <h4 className="font-medium text-slate-300 mb-2">Static Indicators</h4>
                <ul className="space-y-1.5 text-slate-200 font-mono">
                  {activeReport.staticFindings.suspiciousIndicators.map((ind, idx) => (
                    <li key={idx} className="leading-relaxed">
                      • {ind}
                    </li>
                  ))}
                </ul>
              </div>

              {activeReport.staticFindings.printableStringsSample.length > 0 && (
                <div>
                  <h4 className="font-medium text-slate-300 mb-2">Extracted Printable Strings</h4>
                  <pre className="p-3 rounded bg-[#070b12] border border-slate-800 font-mono text-[11px] text-slate-300 overflow-x-auto">
                    {activeReport.staticFindings.printableStringsSample.join('\n')}
                  </pre>
                </div>
              )}

              <div className="pt-3 border-t border-slate-800/70 space-y-1.5">
                <div>
                  <span className="text-slate-400">Reconstructed Logic: </span>
                  <span className="text-slate-200">{activeReport.reconstructedLogic}</span>
                </div>
                <div>
                  <span className="text-slate-400">Next Verification Step: </span>
                  <span className="text-cyan-300">{activeReport.confidenceAndNextStep}</span>
                </div>
              </div>
            </div>
          )}
        </section>

        <section className="lg:col-span-4 p-4 rounded-lg bg-[#0d1421] border border-slate-800/90 space-y-3">
          <h3 className="text-sm font-semibold text-slate-100 pb-2 border-b border-slate-800/80">
            Saved Evidence Logs ({reports.length})
          </h3>
          {reports.length === 0 ? (
            <p className="text-xs text-slate-400 py-4">No persisted reports yet. Run an analysis to generate one.</p>
          ) : (
            <div className="space-y-1.5 max-h-[420px] overflow-y-auto">
              {reports.map((rep) => {
                const selected = activeReport?.reportId === rep.reportId;
                return (
                  <button
                    key={rep.reportId}
                    type="button"
                    onClick={() => setActiveReport(rep)}
                    className={`w-full text-left p-2.5 rounded-md border text-xs transition-colors cursor-pointer ${
                      selected
                        ? 'bg-cyan-500/12 border-cyan-500/40 text-slate-100'
                        : 'bg-[#070b12] border-slate-800 text-slate-300 hover:border-slate-700'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2 font-mono">
                      <span className="truncate font-medium">{rep.targetMetadata.artifactName}</span>
                      <span className={rep.status === 'success' ? 'text-emerald-400' : 'text-rose-400'}>
                        {rep.status}
                      </span>
                    </div>
                    <div className="text-[11px] text-slate-400 font-mono mt-1 truncate">
                      {rep.analysisMode} · {new Date(rep.timestampUtc).toLocaleTimeString('en-US', { hour12: false })}
                    </div>
                  </button>
                );
              })}
            </div>
          )}
        </section>
      </div>
    </div>
  );
}
