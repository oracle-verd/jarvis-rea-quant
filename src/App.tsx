import { useCallback, useEffect, useState } from 'react';
import { AutomationMemoryView } from './components/AutomationMemoryView';
import { CoreCommandView } from './components/CoreCommandView';
import { HomeLandingView } from './components/HomeLandingView';
import { IctDexterView } from './components/IctDexterView';
import { LearningJournalView } from './components/LearningJournalView';
import { ReLabView } from './components/ReLabView';
import { Sidebar } from './components/Sidebar';
import { TopBar } from './components/TopBar';
import { VoiceConsole } from './components/VoiceConsole';
import {
  AppBootstrapPayload,
  ArtifactSummary,
  EvidenceReportItem,
  HostTelemetrySnapshot,
  JarvisMode,
  JournalPayload,
  JournalStats,
  NavSection,
  RebuiltAppSummary,
  WorkspaceState,
} from './components/types';
import { IctVoiceDirective, useJarvisVoice } from './hooks/useJarvisVoice';
import { getNyKillzoneStatus } from './lib/ictDexter';
import { RuleWeightRecord, TradeRecord } from './lib/learningJournal';
import { MARK57_ACCENTS, Mark57AccentId } from './lib/mark57Protocol';

const EMPTY_STATS: JournalStats = {
  totalTrades: 0,
  winRatePct: 0,
  processAdherencePct: 0,
  expectancyR: 0,
  quadrants: {
    GOOD_PROCESS_WIN: 0,
    GOOD_PROCESS_LOSS: 0,
    BAD_PROCESS_WIN: 0,
    BAD_PROCESS_LOSS: 0,
  },
  failureTagCounts: {},
};

export default function App() {
  const [activeSection, setActiveSection] = useState<NavSection>('home');
  const [accentId, setAccentId] = useState<Mark57AccentId>('cyan');
  const [workspaceState, setWorkspaceState] = useState<WorkspaceState>({
    activeMode: 'CORE',
    sandboxVerified: false,
    maxRiskPct: 1.0,
    commandHistory: [],
  });
  const [artifacts, setArtifacts] = useState<ArtifactSummary[]>([]);
  const [reports, setReports] = useState<EvidenceReportItem[]>([]);
  const [rebuiltApps, setRebuiltApps] = useState<RebuiltAppSummary[]>([]);
  const [trades, setTrades] = useState<TradeRecord[]>([]);
  const [ruleWeights, setRuleWeights] = useState<RuleWeightRecord[]>([]);
  const [journalStats, setJournalStats] = useState<JournalStats>(EMPTY_STATS);
  const [telemetry, setTelemetry] = useState<HostTelemetrySnapshot | null>(null);
  const [nyClock, setNyClock] = useState(() => getNyKillzoneStatus());
  const [togglingSandbox, setTogglingSandbox] = useState(false);
  const [autoSpeakReplies, setAutoSpeakReplies] = useState(false);
  const [ictDirective, setIctDirective] = useState<{ nonce: number; directive: IctVoiceDirective } | null>(null);

  const activeAccent = MARK57_ACCENTS.find((a) => a.id === accentId) ?? MARK57_ACCENTS[0];

  const handleVoiceStateSync = useCallback((state: WorkspaceState) => {
    setWorkspaceState(state);
  }, []);

  const handleRebuiltSync = useCallback(
    (payload: {
      rebuiltApp?: RebuiltAppSummary | null;
      artifacts?: ArtifactSummary[];
      reports?: EvidenceReportItem[];
      rebuiltApps?: RebuiltAppSummary[];
      state?: WorkspaceState;
    }) => {
      if (payload.state) setWorkspaceState(payload.state);
      if (payload.artifacts) setArtifacts(payload.artifacts);
      if (payload.reports) setReports(payload.reports);
      if (payload.rebuiltApps) {
        setRebuiltApps(payload.rebuiltApps);
      } else if (payload.rebuiltApp) {
        const app = payload.rebuiltApp;
        setRebuiltApps((prev) => [app, ...prev.filter((a) => a.appId !== app.appId)]);
      }
    },
    [],
  );

  const handleIctDirective = useCallback((directive: IctVoiceDirective) => {
    setActiveSection('ict');
    setIctDirective({ nonce: Date.now(), directive });
  }, []);

  const voice = useJarvisVoice(handleVoiceStateSync, handleRebuiltSync, handleIctDirective);

  useEffect(() => {
    const timer = window.setInterval(() => {
      setNyClock(getNyKillzoneStatus());
    }, 1000);
    return () => window.clearInterval(timer);
  }, []);

  const refreshTelemetry = useCallback(async () => {
    try {
      const resp = await fetch('/api/telemetry');
      if (resp.ok) {
        const data = await resp.json();
        if (data.telemetry) setTelemetry(data.telemetry);
      }
    } catch {
      // Ignore transient telemetry polling error
    }
  }, []);

  useEffect(() => {
    const id = window.setInterval(() => {
      void refreshTelemetry();
    }, 4000);
    return () => window.clearInterval(id);
  }, [refreshTelemetry]);

  useEffect(() => {
    async function loadAll() {
      const [stateResp, logsResp, journalResp] = await Promise.all([
        fetch('/api/state'),
        fetch('/api/rea/logs'),
        fetch('/api/journal'),
      ]);
      if (stateResp.ok) {
        const boot = (await stateResp.json()) as AppBootstrapPayload;
        setWorkspaceState(boot.state);
        setArtifacts(boot.artifacts);
        setJournalStats(boot.journalStats);
        if (boot.rebuiltApps) {
          setRebuiltApps(boot.rebuiltApps);
        }
        if (boot.telemetry) {
          setTelemetry(boot.telemetry);
        }
      }
      if (logsResp.ok) {
        const logData = await logsResp.json();
        setReports(logData.reports ?? []);
      }
      if (journalResp.ok) {
        const jData = (await journalResp.json()) as JournalPayload;
        setTrades(jData.trades);
        setRuleWeights(jData.ruleWeights);
        setJournalStats(jData.stats);
      }
    }
    void loadAll();
  }, []);

  async function handleSwitchMode(mode: JarvisMode) {
    const resp = await fetch('/api/mode', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ mode }),
    });
    if (resp.ok) {
      const data = await resp.json();
      setWorkspaceState(data.state);
    }
  }

  async function handleToggleSandbox() {
    setTogglingSandbox(true);
    try {
      const resp = await fetch('/api/sandbox', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ sandboxVerified: !workspaceState.sandboxVerified }),
      });
      if (resp.ok) {
        const data = await resp.json();
        setWorkspaceState(data.state);
      }
    } finally {
      setTogglingSandbox(false);
    }
  }

  async function handleSendCommand(command: string) {
    if (voice.voiceStatus === 'live' && voice.sendLiveVoiceText(command)) {
      return;
    }

    const resp = await fetch('/api/command', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ command }),
    });
    const data = await resp.json();
    if (data.state || data.rebuiltApps || data.rebuiltApp || data.artifacts || data.reports) {
      handleRebuiltSync({
        state: data.state,
        rebuiltApp: data.rebuiltApp,
        rebuiltApps: data.rebuiltApps,
        artifacts: data.artifacts,
        reports: data.reports,
      });
    }
    if (autoSpeakReplies && data.ok && data.reply) {
      void voice.speakTextReply(String(data.reply));
    }
  }

  function handleToggleTopBarVoice() {
    if (voice.voiceStatus === 'live' || voice.voiceStatus === 'connecting') {
      voice.stopVoiceSession();
    } else {
      void voice.startVoiceSession();
    }
  }

  return (
    <div className="min-h-screen bg-[#070b12] text-slate-100 flex flex-col lg:flex-row">
      <Sidebar
        activeSection={activeSection}
        onSelectSection={setActiveSection}
        artifactsCount={artifacts.length}
        logsCount={reports.length}
        totalTrades={journalStats.totalTrades}
        expectancyR={journalStats.expectancyR}
        activeTasksCount={telemetry?.activeTasksCount ?? 0}
        activeRoutinesCount={telemetry?.activeRoutinesCount ?? 0}
      />

      <div className="flex-1 min-w-0 flex flex-col">
        <TopBar
          activeSection={activeSection}
          activeMode={workspaceState.activeMode}
          sandboxVerified={workspaceState.sandboxVerified}
          maxRiskPct={workspaceState.maxRiskPct}
          nyTime={nyClock.nyTime}
          killzone={nyClock.killzone}
          onToggleSandbox={handleToggleSandbox}
          togglingSandbox={togglingSandbox}
          voiceStatus={voice.voiceStatus}
          onToggleVoice={handleToggleTopBarVoice}
        />

        <main className="flex-1 p-5 md:p-6 max-w-7xl w-full mx-auto">
          {activeSection === 'home' && (
            <HomeLandingView
              activeMode={workspaceState.activeMode}
              sandboxVerified={workspaceState.sandboxVerified}
              maxRiskPct={workspaceState.maxRiskPct}
              nyClock={nyClock}
              artifacts={artifacts}
              logsCount={reports.length}
              rebuiltApps={rebuiltApps}
              journalStats={journalStats}
              telemetry={telemetry}
              commandHistory={workspaceState.commandHistory}
              accentId={accentId}
              accent={activeAccent}
              onSelectAccent={setAccentId}
              onNavigate={setActiveSection}
              onSwitchMode={handleSwitchMode}
              onSendCommand={handleSendCommand}
              voiceStatus={voice.voiceStatus}
              voiceName={voice.voiceName}
              onVoiceNameChange={voice.setVoiceName}
              muted={voice.muted}
              onToggleMute={() => voice.setMuted((m) => !m)}
              echoGuard={voice.echoGuard}
              onToggleEchoGuard={() => voice.setEchoGuard((g) => !g)}
              wakeWordEnabled={voice.wakeWordEnabled}
              wakeStatus={voice.wakeStatus}
              onToggleWakeWord={() => voice.setWakeWordEnabled((w) => !w)}
              autoSpeakReplies={autoSpeakReplies}
              onToggleAutoSpeak={() => setAutoSpeakReplies((v) => !v)}
              micLevel={voice.micLevel}
              speakerLevel={voice.speakerLevel}
              liveInputTranscript={voice.liveInputTranscript}
              liveOutputTranscript={voice.liveOutputTranscript}
              voiceError={voice.voiceError}
              onStartVoice={() => void voice.startVoiceSession()}
              onStopVoice={voice.stopVoiceSession}
            />
          )}

          {activeSection === 'core' && (
            <CoreCommandView
              activeMode={workspaceState.activeMode}
              sandboxVerified={workspaceState.sandboxVerified}
              maxRiskPct={workspaceState.maxRiskPct}
              artifacts={artifacts}
              logsCount={reports.length}
              journalStats={journalStats}
              commandHistory={workspaceState.commandHistory}
              rebuiltApps={rebuiltApps}
              telemetry={telemetry}
              accentId={accentId}
              onSelectAccent={setAccentId}
              onSwitchMode={handleSwitchMode}
              onSendCommand={handleSendCommand}
              onOpenAutomation={() => setActiveSection('automation')}
              voicePanel={
                <VoiceConsole
                  voiceStatus={voice.voiceStatus}
                  voiceName={voice.voiceName}
                  onVoiceNameChange={voice.setVoiceName}
                  muted={voice.muted}
                  onToggleMute={() => voice.setMuted((m) => !m)}
                  echoGuard={voice.echoGuard}
                  onToggleEchoGuard={() => voice.setEchoGuard((g) => !g)}
                  wakeWordEnabled={voice.wakeWordEnabled}
                  wakeStatus={voice.wakeStatus}
                  onToggleWakeWord={() => voice.setWakeWordEnabled((w) => !w)}
                  micLevel={voice.micLevel}
                  speakerLevel={voice.speakerLevel}
                  liveInputTranscript={voice.liveInputTranscript}
                  liveOutputTranscript={voice.liveOutputTranscript}
                  voiceError={voice.voiceError}
                  autoSpeakReplies={autoSpeakReplies}
                  onToggleAutoSpeak={() => setAutoSpeakReplies((v) => !v)}
                  onStartVoice={() => void voice.startVoiceSession()}
                  onStopVoice={voice.stopVoiceSession}
                  accent={activeAccent}
                />
              }
            />
          )}

          {activeSection === 'rea' && (
            <ReLabView
              artifacts={artifacts}
              reports={reports}
              rebuiltApps={rebuiltApps}
              sandboxVerified={workspaceState.sandboxVerified}
              onArtifactUploaded={setArtifacts}
              onReportCreated={setReports}
              onRebuiltAppCreated={handleRebuiltSync}
            />
          )}

          {activeSection === 'ict' && (
            <IctDexterView
              nyTime={nyClock.nyTime}
              voiceStatus={voice.voiceStatus}
              voiceLinkMode={voice.voiceLinkMode}
              muted={voice.muted}
              onToggleMute={() => voice.setMuted((m) => !m)}
              liveInputTranscript={voice.liveInputTranscript}
              liveOutputTranscript={voice.liveOutputTranscript}
              voiceError={voice.voiceError}
              onStartMicVoice={() => void voice.startVoiceSession()}
              onStartAudioCoPilot={() => void voice.startAudioCoPilotSession()}
              onStopVoice={voice.stopVoiceSession}
              onSendLiveVoiceText={voice.sendLiveVoiceText}
              onSpeakTextReply={voice.speakTextReply}
              onSendLiveVisionFrame={voice.sendLiveVisionFrame}
              ictDirective={ictDirective}
            />
          )}

          {activeSection === 'journal' && (
            <LearningJournalView
              trades={trades}
              ruleWeights={ruleWeights}
              stats={journalStats}
              onJournalUpdated={({ trades: t, ruleWeights: rw, stats: s }) => {
                setTrades(t);
                setRuleWeights(rw);
                setJournalStats(s);
              }}
              onWeightsUpdated={setRuleWeights}
            />
          )}

          {activeSection === 'automation' && (
            <AutomationMemoryView onStateNote={() => void refreshTelemetry()} />
          )}
        </main>
      </div>
    </div>
  );
}
