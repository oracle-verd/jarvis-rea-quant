import { analyzeStaticIndicators, type EvidenceLedgerReport } from '../src/lib/reaProtocol.ts';
import { buildCleanRoomAppWithGemini } from './geminiService.ts';
import { runReaDirectoryProbes } from './reaBridge.ts';
import {
  getArtifactAbsolutePath,
  readArtifactBytes,
  readEvidenceReportById,
  readState,
  type RebuiltAppRecord,
  saveEvidenceReport,
  saveRebuiltApp,
} from './store.ts';
import { acquireExternalTarget } from './targetIngestor.ts';

export interface AcquireAndRebuildResult {
  report: EvidenceLedgerReport;
  logFile: string;
  rebuiltApp: RebuiltAppRecord | null;
  acquisitionSummary: string;
}

function makeAppId(baseSlug: string): string {
  const clean = baseSlug
    .toLowerCase()
    .replace(/[^a-z0-9_-]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 44);
  const stamp = Date.now().toString(36).slice(-5);
  const candidate = `${clean || 'app'}_${stamp}`;
  return /^[a-z0-9]/.test(candidate) ? candidate : `app_${candidate}`;
}

export async function acquireInspectAndRebuild(params: {
  target: string;
  instructions?: string;
  rebuildApp?: boolean;
  sandboxVerified?: boolean;
}): Promise<AcquireAndRebuildResult> {
  const acquired = await acquireExternalTarget(params.target);
  const { buffer, sha256, safeName } = readArtifactBytes(acquired.artifactName);
  const state = readState();
  const sandboxVerified =
    typeof params.sandboxVerified === 'boolean' ? params.sandboxVerified : state.sandboxVerified;

  const report = analyzeStaticIndicators({
    artifactName: safeName,
    buffer: new Uint8Array(buffer),
    sha256,
    mode: 'js_recover',
    sandboxVerified,
  });

  const { fullPath } = getArtifactAbsolutePath(safeName);
  const dirProbeRun = await runReaDirectoryProbes(acquired.targetDir, fullPath);
  const okProbes = dirProbeRun.probes.filter((p) => p.ok);
  const inspectSummary = okProbes.find((p) => p.command === 'inspect-artifact')?.summary;
  const detectedFormat = inspectSummary?.rootFormat
    ? String(inspectSummary.rootFormat)
    : `external:${acquired.kind}`;

  report.reaEngine = {
    cliVersion: dirProbeRun.cliVersion,
    probes: dirProbeRun.probes,
    detectedFormat,
    limitations: dirProbeRun.limitations,
  };
  report.staticFindings.modeSpecificNotes.unshift(acquired.summaryText);
  if (okProbes.length > 0) {
    report.reconstructedLogic = `${acquired.summaryText} morluto/rea (v${dirProbeRun.cliVersion}) executed ${okProbes.length} directory probe(s) on staged files.`;
  }

  const logFile = saveEvidenceReport(report);

  let rebuiltApp: RebuiltAppRecord | null = null;
  if (params.rebuildApp !== false) {
    const built = await buildCleanRoomAppWithGemini({
      title: acquired.title,
      targetInput: acquired.targetInput,
      targetKind: acquired.kind,
      report,
      sourceSamples: acquired.sourceSamples,
      instructions: params.instructions,
    });

    rebuiltApp = saveRebuiltApp({
      appId: makeAppId(acquired.targetId),
      title: built.title,
      targetInput: acquired.targetInput,
      targetKind: acquired.kind,
      artifactName: acquired.artifactName,
      reportId: report.reportId,
      summary: built.summary,
      htmlContent: built.htmlContent,
    });
  }

  return {
    report,
    logFile,
    rebuiltApp,
    acquisitionSummary: acquired.summaryText,
  };
}

export async function rebuildFromEvidenceReport(params: {
  reportId: string;
  instructions?: string;
}): Promise<RebuiltAppRecord> {
  const report = readEvidenceReportById(params.reportId);
  if (!report) {
    throw new Error(`Evidence Ledger report '${params.reportId}' was not found.`);
  }

  const artifactName = report.targetMetadata.artifactName;
  const sourceSamples: Array<{ name: string; content: string }> = [];
  if (/\.(js|mjs|cjs|ts|sol|json|plist|xml|har|txt|html)$/i.test(artifactName)) {
    try {
      const { buffer } = readArtifactBytes(artifactName);
      sourceSamples.push({
        name: artifactName,
        content: buffer.toString('utf8').slice(0, 14_000),
      });
    } catch {
      // Non-fatal if source file is unavailable
    }
  }

  const built = await buildCleanRoomAppWithGemini({
    title: artifactName,
    targetInput: artifactName,
    targetKind: 'concept',
    report,
    sourceSamples,
    instructions: params.instructions,
  });

  return saveRebuiltApp({
    appId: makeAppId(artifactName),
    title: built.title,
    targetInput: artifactName,
    targetKind: 'concept',
    artifactName,
    reportId: report.reportId,
    summary: built.summary,
    htmlContent: built.htmlContent,
  });
}
