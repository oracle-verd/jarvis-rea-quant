import { useState } from 'react';
import { Flame, Layers, ShieldAlert, ShieldCheck, TerminalSquare } from 'lucide-react';
import type { DeepInspectArtifactResponse, EvmForkSimResponse } from './types';

interface ReLabDeepPanelProps {
  selectedArtifact: string;
  sandboxVerified: boolean;
}

function heatBarClasses(entropy: number): string {
  const heightCls =
    entropy >= 7.2
      ? 'h-10'
      : entropy >= 6.4
        ? 'h-8'
        : entropy >= 4.8
          ? 'h-6'
          : entropy >= 3.2
            ? 'h-4'
            : 'h-2.5';
  const colorCls =
    entropy >= 7.2
      ? 'bg-rose-500'
      : entropy >= 6.4
        ? 'bg-amber-500'
        : entropy >= 3.2
          ? 'bg-teal-600 dark:bg-cyan-400'
          : 'bg-[#2A8556] dark:bg-[#5DBE8A]';
  return `w-full rounded-sm transition-all ${heightCls} ${colorCls}`;
}

export function ReLabDeepPanel({ selectedArtifact, sandboxVerified }: ReLabDeepPanelProps) {
  const [inspectBusy, setInspectBusy] = useState(false);
  const [inspectResult, setInspectResult] = useState<DeepInspectArtifactResponse | null>(null);
  const [inspectError, setInspectError] = useState<string | null>(null);

  const [forkRpcUrl, setForkRpcUrl] = useState('');
  const [evmBusy, setEvmBusy] = useState(false);
  const [evmResult, setEvmResult] = useState<EvmForkSimResponse | null>(null);
  const [evmError, setEvmError] = useState<string | null>(null);

  async function handleRunDeepInspect() {
    if (!selectedArtifact || inspectBusy) return;
    setInspectBusy(true);
    setInspectError(null);
    try {
      const resp = await fetch('/api/rea/deep-inspect', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ artifactName: selectedArtifact }),
      });
      const json = (await resp.json()) as DeepInspectArtifactResponse;
      if (resp.ok && json.ok) {
        setInspectResult(json);
      } else {
        setInspectError(json.error ?? 'Deep static inspection failed.');
      }
    } catch (err) {
      setInspectError(err instanceof Error ? err.message : 'Deep inspection failed.');
    } finally {
      setInspectBusy(false);
    }
  }

  async function handleRunEvmSim() {
    if (!selectedArtifact || evmBusy) return;
    setEvmBusy(true);
    setEvmError(null);
    try {
      const resp = await fetch('/api/rea/evm-sim', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          artifactName: selectedArtifact,
          sandboxVerified,
          forkRpcUrl: forkRpcUrl.trim() || undefined,
        }),
      });
      const json = (await resp.json()) as EvmForkSimResponse;
      if (json.status === 'blocked' || !resp.ok || !json.ok) {
        setEvmResult(json.analysis ? json : null);
        setEvmError(json.error ?? 'EVM simulation blocked by Sandbox gate.');
      } else {
        setEvmResult(json);
      }
    } catch (err) {
      setEvmError(err instanceof Error ? err.message : 'EVM simulation failed.');
    } finally {
      setEvmBusy(false);
    }
  }

  return (
    <section
      data-testid="relab-deep-panel"
      className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start"
    >
      {/* Left: Section Entropy Heatmap & YARA Scanner */}
      <div className="lg:col-span-6 ac-surface p-5 rounded-2xl space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-black/[0.08] dark:border-white/[0.08]">
          <div>
            <div className="flex items-center gap-2">
              <Flame className="w-4 h-4 text-[#2A8556] dark:text-[#5DBE8A]" aria-hidden="true" />
              <h3 className="text-sm font-display font-semibold text-[#161B18] dark:text-[#E8ECE9]">
                Section Entropy Heatmap &amp; YARA Scanner
              </h3>
            </div>
            <p className="text-xs text-[#646D67] dark:text-[#8E9892] mt-0.5">
              Parses PE/ELF/ZIP section headers, plots 16-bucket byte-offset Shannon entropy, and runs 12 YARA triage rules with exact offsets.
            </p>
          </div>
          <button
            type="button"
            disabled={inspectBusy || !selectedArtifact}
            data-testid="run-deep-inspect-btn"
            onClick={() => void handleRunDeepInspect()}
            className="ac-primary-btn px-3.5 py-1.5 rounded-xl text-xs font-medium cursor-pointer disabled:opacity-45 whitespace-nowrap"
          >
            {inspectBusy ? 'Scanning Binary...' : 'Run Deep Scan (Entropy + YARA)'}
          </button>
        </div>

        {inspectError && (
          <div role="alert" className="p-3 rounded-xl bg-rose-500/10 border border-rose-500/35 text-xs font-mono text-rose-500">
            {inspectError}
          </div>
        )}

        {!inspectResult ? (
          <div className="ac-surface-muted rounded-xl p-4 text-xs font-mono text-[#646D67] dark:text-[#8E9892]">
            Select an artifact above and click &ldquo;Run Deep Scan&rdquo; to compute per-section Shannon entropy and YARA byte offsets.
          </div>
        ) : (
          <div className="space-y-4 text-xs font-mono">
            <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-[#646D67] dark:text-[#8E9892] tabular-nums">
              <span>
                Container:{' '}
                <strong className="text-[#161B18] dark:text-[#E8ECE9]">
                  {inspectResult.entropyReport.detectedContainer}
                </strong>{' '}
                · Overall {inspectResult.entropyReport.overallEntropy} bits/byte
              </span>
              <span
                className={
                  inspectResult.entropyReport.packedAlert
                    ? 'text-rose-500 font-semibold'
                    : 'text-[#2A8556] dark:text-[#5DBE8A]'
                }
              >
                {inspectResult.entropyReport.packedAlert
                  ? 'PACKED / HIGH-ENTROPY ALERT'
                  : 'ENTROPY NORMAL'}
                {' · '}
                {inspectResult.hostYaraAvailable ? 'Host yara + Built-in' : 'Built-in YARA (12 rules)'}
              </span>
            </div>

            {/* 16-Bucket Chunk Entropy Heatmap Strip */}
            <div className="ac-surface-muted rounded-xl p-3 space-y-2">
              <div className="text-[11px] text-[#646D67] dark:text-[#8E9892]">
                Byte-Offset Entropy Heatmap ({inspectResult.entropyReport.chunkHeatmap.length} buckets)
              </div>
              <div className="grid grid-cols-8 sm:grid-cols-16 gap-1.5 items-end h-12 pt-1">
                {inspectResult.entropyReport.chunkHeatmap.map((chunk) => (
                  <div
                    key={chunk.index}
                    title={`0x${chunk.offsetStart.toString(16)}..0x${chunk.offsetEnd.toString(16)}: ${chunk.entropy} bits/byte (${chunk.heat})`}
                    className="flex flex-col items-center justify-end h-full"
                  >
                    <div className={heatBarClasses(chunk.entropy)} />
                  </div>
                ))}
              </div>
            </div>

            {/* Section Headers Table */}
            {inspectResult.entropyReport.sections.length > 0 && (
              <div className="overflow-x-auto">
                <table className="w-full text-[11px] tabular-nums">
                  <thead>
                    <tr className="text-[#646D67] dark:text-[#8E9892] border-b border-black/[0.08] dark:border-white/[0.08]">
                      <th className="py-1.5 text-left font-medium">Section</th>
                      <th className="py-1.5 text-right font-medium">Offset</th>
                      <th className="py-1.5 text-right font-medium">Size</th>
                      <th className="py-1.5 text-right font-medium">Entropy</th>
                      <th className="py-1.5 text-left font-medium pl-3">State</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-black/[0.06] dark:divide-white/[0.06]">
                    {inspectResult.entropyReport.sections.map((sec, idx) => (
                      <tr key={`${sec.name}-${idx}`}>
                        <td className="py-1.5 font-semibold text-[#161B18] dark:text-[#E8ECE9]">{sec.name}</td>
                        <td className="py-1.5 text-right text-[#646D67] dark:text-[#8E9892]">
                          0x{sec.offset.toString(16)}
                        </td>
                        <td className="py-1.5 text-right text-[#161B18] dark:text-[#E8ECE9]">{sec.size} B</td>
                        <td className="py-1.5 text-right text-[#161B18] dark:text-[#E8ECE9]">{sec.entropy}</td>
                        <td
                          className={`py-1.5 pl-3 ${
                            sec.heat === 'PACKED_OR_ENCRYPTED'
                              ? 'text-rose-500 font-semibold'
                              : sec.heat === 'HIGH'
                                ? 'text-amber-500'
                                : 'text-[#2A8556] dark:text-[#5DBE8A]'
                          }`}
                        >
                          {sec.heat}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}

            {/* YARA Rule Matches */}
            <div className="space-y-2">
              <div className="text-[11px] text-[#646D67] dark:text-[#8E9892]">
                YARA Signature Matches ({inspectResult.yaraMatches.length})
              </div>
              {inspectResult.yaraMatches.length === 0 ? (
                <div className="ac-surface-muted rounded-xl p-2.5 text-[11px] text-[#2A8556] dark:text-[#5DBE8A]">
                  Zero suspicious YARA signatures matched inside {inspectResult.artifactName}.
                </div>
              ) : (
                inspectResult.yaraMatches.map((ym) => (
                  <div
                    key={ym.ruleId}
                    data-testid={`yara-match-${ym.ruleId}`}
                    className="ac-surface-muted rounded-xl p-2.5 space-y-1 text-[11px]"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="font-semibold text-[#161B18] dark:text-[#E8ECE9]">{ym.ruleId}</span>
                      <span
                        className={
                          ym.severity === 'CRITICAL' || ym.severity === 'HIGH'
                            ? 'text-rose-500 font-semibold'
                            : 'text-amber-500 font-semibold'
                        }
                      >
                        {ym.severity} · {ym.category} · {ym.matchCount}x
                      </span>
                    </div>
                    <div className="text-[#353C38] dark:text-[#CBD3CE]">{ym.description}</div>
                    <div className="text-[#646D67] dark:text-[#8E9892]">
                      Offsets: {ym.offsets.slice(0, 6).map((o) => `0x${o.toString(16)} (${o})`).join(', ')}
                      {ym.matchedSamples.length > 0 ? ` · Samples: ${ym.matchedSamples.join(' | ')}` : ''}
                    </div>
                  </div>
                ))
              )}
            </div>
          </div>
        )}
      </div>

      {/* Right: EVM Deep Contract Audit & Sandbox-Gated Hypothesis / Fork Sim */}
      <div className="lg:col-span-6 ac-surface p-5 rounded-2xl space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-black/[0.08] dark:border-white/[0.08]">
          <div>
            <div className="flex items-center gap-2">
              <Layers className="w-4 h-4 text-[#2A8556] dark:text-[#5DBE8A]" aria-hidden="true" />
              <h3 className="text-sm font-display font-semibold text-[#161B18] dark:text-[#E8ECE9]">
                EVM Contract Deep Audit &amp; Sandbox Fork Sim
              </h3>
            </div>
            <p className="text-xs text-[#646D67] dark:text-[#8E9892] mt-0.5">
              Analyzes Solidity/bytecode opcodes, CEI reentrancy surfaces, and runs sandbox-gated Foundry Anvil forks or deterministic VM simulations.
            </p>
          </div>
        </div>

        <div className="flex flex-col sm:flex-row gap-2 items-stretch sm:items-end text-xs font-mono">
          <div className="flex-1">
            <label htmlFor="evm-fork-rpc" className="block text-[10px] text-[#646D67] dark:text-[#8E9892] mb-1">
              Optional HTTPS RPC Fork URL (Blank = Offline Deterministic EVM VM)
            </label>
            <input
              id="evm-fork-rpc"
              type="url"
              value={forkRpcUrl}
              onChange={(e) => setForkRpcUrl(e.target.value)}
              placeholder="https://eth-mainnet.example/v1/..."
              className="w-full ac-surface-muted rounded-lg px-3 py-2 text-xs text-[#161B18] dark:text-[#E8ECE9]"
            />
          </div>
          <button
            type="button"
            disabled={evmBusy || !selectedArtifact}
            data-testid="run-evm-sim-btn"
            onClick={() => void handleRunEvmSim()}
            className="ac-primary-btn inline-flex items-center justify-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-medium cursor-pointer disabled:opacity-45 whitespace-nowrap"
          >
            <TerminalSquare className="w-3.5 h-3.5" aria-hidden="true" />
            {evmBusy ? 'Simulating EVM...' : 'Run EVM Hypothesis / Fork Sim'}
          </button>
        </div>

        <div
          className={`rounded-xl p-2.5 text-[11px] font-mono flex items-center gap-2 ${
            sandboxVerified
              ? 'bg-[#5DBE8A]/10 border border-[#5DBE8A]/35 text-[#2A8556] dark:text-[#5DBE8A]'
              : 'bg-amber-500/10 border border-amber-500/35 text-amber-700 dark:text-amber-200'
          }`}
        >
          {sandboxVerified ? (
            <ShieldCheck className="w-4 h-4 shrink-0" aria-hidden="true" />
          ) : (
            <ShieldAlert className="w-4 h-4 shrink-0 text-amber-500" aria-hidden="true" />
          )}
          <span>
            {sandboxVerified
              ? 'Sandbox Gate Verified: EVM hypothesis and Foundry fork execution permitted.'
              : 'Static-Only Lock Active: Running EVM dynamic/fork simulation will be blocked until "VM Verified" is enabled in the top bar.'}
          </span>
        </div>

        {evmError && (
          <div
            role="alert"
            data-testid="evm-sim-error"
            className="p-3 rounded-xl bg-rose-500/10 border border-rose-500/35 text-xs font-mono text-rose-500"
          >
            {evmError}
          </div>
        )}

        {evmResult && (
          <div className="space-y-3 text-xs font-mono">
            <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-[#646D67] dark:text-[#8E9892]">
              <span className="text-[#2A8556] dark:text-[#5DBE8A] font-semibold">
                {evmResult.engineMode} {evmResult.forkRpcHost ? `· ${evmResult.forkRpcHost}` : ''}
              </span>
              <span>
                {evmResult.analysis.pragmaVersion ?? 'Raw/No Pragma'} · {evmResult.analysis.functions.length} fn
              </span>
            </div>

            {evmResult.analysis.detectedOpcodesOrPrimitives.length > 0 && (
              <div className="ac-surface-muted rounded-xl p-2.5 text-[11px] text-[#161B18] dark:text-[#E8ECE9]">
                Primitives: {evmResult.analysis.detectedOpcodesOrPrimitives.join(' · ')}
              </div>
            )}

            <div className="space-y-2">
              {evmResult.analysis.hypotheses.map((hyp) => (
                <div key={hyp.id} className="ac-surface-muted rounded-xl p-2.5 space-y-1 text-[11px]">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-semibold text-[#161B18] dark:text-[#E8ECE9]">{hyp.title}</span>
                    <span
                      className={
                        hyp.severity === 'CRITICAL' || hyp.severity === 'HIGH'
                          ? 'text-rose-500 font-semibold'
                          : 'text-amber-500'
                      }
                    >
                      {hyp.severity} · {hyp.targetFunction}
                    </span>
                  </div>
                  <div className="text-[#353C38] dark:text-[#CBD3CE]">{hyp.hypothesis}</div>
                  <div className="text-[#646D67] dark:text-[#8E9892]">Evidence: {hyp.evidence}</div>
                </div>
              ))}
            </div>

            {evmResult.traceSteps.length > 0 && (
              <pre className="ac-surface-muted rounded-xl p-3 text-[11px] text-[#353C38] dark:text-[#CBD3CE] overflow-x-auto whitespace-pre-wrap">
                {evmResult.traceSteps.join('\n')}
              </pre>
            )}
          </div>
        )}
      </div>
    </section>
  );
}
