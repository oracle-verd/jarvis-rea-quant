import type { Server as HttpServer, IncomingMessage } from 'node:http';
import {
  FunctionDeclaration,
  LiveServerMessage,
  Modality,
  Type,
} from '@google/genai';
import { WebSocket, WebSocketServer } from 'ws';
import { getAiClient } from './geminiService';
import {
  appendCommand,
  JarvisMode,
  listArtifacts,
  readArtifactBytes,
  readJournal,
  readState,
  saveEvidenceReport,
  writeState,
} from './store';
import { calculateDexterLabProjections, getNyKillzoneStatus } from '../src/lib/ictDexter';
import { computeJournalStats } from '../src/lib/learningJournal';
import { AnalysisMode, analyzeStaticIndicators, validateArtifactName } from '../src/lib/reaProtocol';

const ALLOWED_VOICES = new Set(['Charon', 'Fenrir', 'Zephyr', 'Puck', 'Kore']);

const JARVIS_VOICE_PERSONA = `You are JARVIS, an elite, composed, British-mannered autonomous engineering, reverse-engineering, and quantitative market-analysis intelligence operating inside the Mark-LVI Command Center.

Conversation Style:
- Speak naturally, calmly, and crisply as in live spoken dialogue (address the user respectfully as "Sir" when natural, never overdo it).
- Keep spoken answers concise (1 to 3 clear sentences unless asked for a detailed walkthrough). Never read raw markdown syntax, asterisks, backticks, or JSON brackets aloud.
- When asked about workspace status, artifacts, static triage, risk guardrails, switching HUD modes, or DexterLab SD levels, invoke the provided tools so you speak verified numbers rather than guessing.`;

const JARVIS_LIVE_TOOLS: FunctionDeclaration[] = [
  {
    name: 'get_workspace_status',
    description:
      'Retrieve current JARVIS operating mode, New York time and Killzone, sandbox lock status, artifact list, and trading journal expectancy.',
    parameters: {
      type: Type.OBJECT,
      properties: {},
    },
  },
  {
    name: 'switch_operating_mode',
    description: 'Switch the JARVIS HUD active mode between CORE, RE-LAB, ICT-DEXTER, and LEARNING.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        mode: {
          type: Type.STRING,
          description: 'Target mode: CORE, RE-LAB, ICT-DEXTER, or LEARNING.',
        },
      },
      required: ['mode'],
    },
  },
  {
    name: 'run_static_triage',
    description:
      'Run safe static reverse-engineering triage on a named artifact inside the workspace artifacts folder.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        artifactName: {
          type: Type.STRING,
          description: 'Filename inside artifacts workspace, e.g. sample_loader.bin or Vault.sol.',
        },
        mode: {
          type: Type.STRING,
          description: 'static_triage, apk_inspect, js_recover, pcap_summary, or evm_audit.',
        },
      },
      required: ['artifactName'],
    },
  },
  {
    name: 'calculate_dexterlab_sd',
    description:
      'Calculate exact DexterLab -1.0, -2.0, -2.5, and -4.0 Standard Deviation target levels and 50% equilibrium from an anchor leg.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        anchorHigh: { type: Type.NUMBER },
        anchorLow: { type: Type.NUMBER },
        bias: { type: Type.STRING, description: 'BULLISH or BEARISH' },
      },
      required: ['anchorHigh', 'anchorLow', 'bias'],
    },
  },
];

function executeLiveTool(
  name: string,
  args: Record<string, unknown>,
  clientWs: WebSocket,
): Record<string, unknown> {
  if (name === 'get_workspace_status') {
    const state = readState();
    const artifacts = listArtifacts();
    const journal = readJournal();
    const stats = computeJournalStats(journal.trades);
    const ny = getNyKillzoneStatus();
    return {
      activeMode: state.activeMode,
      sandboxVerified: state.sandboxVerified,
      maxRiskPct: state.maxRiskPct,
      nyTime: ny.nyTime,
      killzone: ny.killzone,
      artifacts: artifacts.map((a) => a.name),
      journalExpectancyR: stats.expectancyR,
      totalTrades: stats.totalTrades,
      winRatePct: stats.winRatePct,
    };
  }

  if (name === 'switch_operating_mode') {
    const requested = String(args.mode ?? 'CORE').toUpperCase() as JarvisMode;
    const valid = new Set<JarvisMode>(['CORE', 'RE-LAB', 'ICT-DEXTER', 'LEARNING']);
    if (!valid.has(requested)) {
      return { ok: false, error: `Unsupported mode '${requested}'.` };
    }
    const state = readState();
    state.activeMode = requested;
    writeState(state);
    const updated = appendCommand('SYSTEM', `Voice command switched operating mode to ${requested}.`);
    if (clientWs.readyState === WebSocket.OPEN) {
      clientWs.send(JSON.stringify({ type: 'state_sync', state: updated }));
    }
    return { ok: true, activeMode: requested };
  }

  if (name === 'run_static_triage') {
    try {
      const artifactName = validateArtifactName(String(args.artifactName ?? ''));
      const mode = String(args.mode ?? 'static_triage') as AnalysisMode;
      const state = readState();
      const { buffer, sha256, safeName } = readArtifactBytes(artifactName);
      const report = analyzeStaticIndicators({
        artifactName: safeName,
        buffer: new Uint8Array(buffer),
        sha256,
        mode,
        sandboxVerified: state.sandboxVerified,
      });
      const logFile = saveEvidenceReport(report);
      const updated = appendCommand(
        'JARVIS',
        report.ok
          ? `Voice RE ${mode} on '${safeName}' -> ${logFile}`
          : `Voice RE ${mode} blocked: ${report.error}`,
      );
      if (clientWs.readyState === WebSocket.OPEN) {
        clientWs.send(JSON.stringify({ type: 'state_sync', state: updated }));
      }
      return {
        ok: report.ok,
        status: report.status,
        magicFormat: report.targetMetadata.magicFormat,
        entropy: report.targetMetadata.shannonEntropy,
        sha256Short: report.targetMetadata.sha256.slice(0, 12),
        indicators: report.staticFindings.suspiciousIndicators,
        logFile,
      };
    } catch (err) {
      return { ok: false, error: err instanceof Error ? err.message : 'Static triage failed.' };
    }
  }

  if (name === 'calculate_dexterlab_sd') {
    try {
      const high = Number(args.anchorHigh);
      const low = Number(args.anchorLow);
      const bias = String(args.bias ?? 'BEARISH').toUpperCase() === 'BULLISH' ? 'BULLISH' : 'BEARISH';
      const proj = calculateDexterLabProjections(high, low, bias, 2);
      return { ok: true, projections: proj };
    } catch (err) {
      return { ok: false, error: err instanceof Error ? err.message : 'Invalid SD inputs.' };
    }
  }

  return { ok: false, error: `Unknown tool: ${name}` };
}

export function attachVoiceLiveServer(httpServer: HttpServer): void {
  const wss = new WebSocketServer({ noServer: true });

  httpServer.on('upgrade', (req: IncomingMessage, socket, head) => {
    const reqUrl = new URL(req.url ?? '/', 'http://localhost');
    if (reqUrl.pathname !== '/ws/voice') {
      return;
    }
    wss.handleUpgrade(req, socket, head, (ws) => {
      wss.emit('connection', ws, req);
    });
  });

  wss.on('connection', async (clientWs: WebSocket, req: IncomingMessage) => {
    const reqUrl = new URL(req.url ?? '/', 'http://localhost');
    const requestedVoice = reqUrl.searchParams.get('voice') ?? 'Charon';
    const voiceName = ALLOWED_VOICES.has(requestedVoice) ? requestedVoice : 'Charon';

    let ai;
    try {
      ai = getAiClient();
    } catch (err) {
      if (clientWs.readyState === WebSocket.OPEN) {
        clientWs.send(
          JSON.stringify({
            type: 'error',
            error: err instanceof Error ? err.message : 'GEMINI_API_KEY is missing.',
          }),
        );
        clientWs.close();
      }
      return;
    }

    let closed = false;
    let session: Awaited<ReturnType<typeof ai.live.connect>> | null = null;
    let inputTranscriptBuf = '';
    let outputTranscriptBuf = '';

    try {
      session = await ai.live.connect({
        model: 'gemini-3.8-live',
        config: {
          responseModalities: [Modality.AUDIO],
          speechConfig: {
            voiceConfig: { prebuiltVoiceConfig: { voiceName } },
          },
          inputAudioTranscription: {},
          outputAudioTranscription: {},
          tools: [{ functionDeclarations: JARVIS_LIVE_TOOLS }],
          systemInstruction: JARVIS_VOICE_PERSONA,
        },
        callbacks: {
          onopen: () => {
            if (clientWs.readyState === WebSocket.OPEN) {
              clientWs.send(JSON.stringify({ type: 'ready', voice: voiceName }));
            }
          },
          onmessage: (message: LiveServerMessage) => {
            if (closed || clientWs.readyState !== WebSocket.OPEN) return;

            const content = message.serverContent;
            if (content?.inputTranscription?.text) {
              inputTranscriptBuf += content.inputTranscription.text;
              clientWs.send(
                JSON.stringify({ type: 'input_transcript', text: content.inputTranscription.text }),
              );
            }

            if (content?.outputTranscription?.text) {
              outputTranscriptBuf += content.outputTranscription.text;
              clientWs.send(
                JSON.stringify({ type: 'output_transcript', text: content.outputTranscription.text }),
              );
            }

            for (const part of content?.modelTurn?.parts ?? []) {
              if (part.inlineData?.data) {
                clientWs.send(JSON.stringify({ type: 'audio', audio: part.inlineData.data }));
              }
            }

            if (content?.interrupted) {
              clientWs.send(JSON.stringify({ type: 'interrupted' }));
            }

            if (content?.turnComplete) {
              if (inputTranscriptBuf.trim()) {
                appendCommand('USER', `[Voice] ${inputTranscriptBuf.trim()}`);
                inputTranscriptBuf = '';
              }
              if (outputTranscriptBuf.trim()) {
                const updated = appendCommand('JARVIS', `[Voice] ${outputTranscriptBuf.trim()}`);
                outputTranscriptBuf = '';
                clientWs.send(JSON.stringify({ type: 'state_sync', state: updated }));
              }
              clientWs.send(JSON.stringify({ type: 'turn_complete' }));
            }

            const toolCalls = message.toolCall?.functionCalls ?? [];
            if (toolCalls.length > 0 && session) {
              const responses = toolCalls.map((call) => ({
                id: call.id ?? '',
                name: call.name ?? '',
                response: executeLiveTool(
                  call.name ?? '',
                  (call.args as Record<string, unknown>) ?? {},
                  clientWs,
                ),
              }));
              session.sendToolResponse({ functionResponses: responses });
            }
          },
          onerror: (errEvent) => {
            if (clientWs.readyState === WebSocket.OPEN) {
              clientWs.send(
                JSON.stringify({
                  type: 'error',
                  error: errEvent?.message || 'Gemini Live connection error.',
                }),
              );
            }
          },
          onclose: () => {
            if (!closed && clientWs.readyState === WebSocket.OPEN) {
              clientWs.send(JSON.stringify({ type: 'closed' }));
              clientWs.close();
            }
          },
        },
      });
    } catch (err) {
      if (clientWs.readyState === WebSocket.OPEN) {
        clientWs.send(
          JSON.stringify({
            type: 'error',
            error: err instanceof Error ? err.message : 'Failed to open Gemini Live voice session.',
          }),
        );
        clientWs.close();
      }
      return;
    }

    clientWs.on('message', (rawData) => {
      if (!session || closed) return;
      try {
        const msg = JSON.parse(rawData.toString()) as { type?: string; audio?: string; text?: string };
        if (msg.type === 'audio' && typeof msg.audio === 'string' && msg.audio.length > 0) {
          session.sendRealtimeInput({
            audio: { data: msg.audio, mimeType: 'audio/pcm;rate=16000' },
          });
        } else if (msg.type === 'text' && typeof msg.text === 'string' && msg.text.trim()) {
          session.sendRealtimeInput({ text: msg.text.trim() });
        }
      } catch {
        // Ignore malformed client frame
      }
    });

    clientWs.on('close', () => {
      closed = true;
      try {
        session?.close();
      } catch {
        // Ignore close cleanup errors
      }
    });
  });
}
