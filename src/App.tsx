import { useCallback, useEffect, useState } from 'react';
import { CoreCommandView } from './components/CoreCommandView';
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
  JarvisMode,
  JournalPayload,
  JournalStats,
  NavSection,
  WorkspaceState,
} from './components/types';
import { useJarvisVoice } from './hooks/useJarvisVoice';
import { getNyKillzoneStatus } from './lib/ictDexter';
import { RuleWeightRecord, TradeRecord } from './lib/learningJournal';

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
  const [activeSection, setActiveSection] = useState<NavSection>('core');
  const [workspaceState, setWorkspaceState] = useState<WorkspaceState>({
    activeMode: 'CORE',
    sandboxVerified: false,
    maxRiskPct: 1.0,
    commandHistory: [],
  });
  const [artifacts, setArtifacts] = useState<ArtifactSummary[]>([]);
  const [reports, setReports] = useState<EvidenceReportItem[]>([]);
  const [trades, setTrades] = useState<TradeRecord[]>([]);
  const [ruleWeights, setRuleWeights] = useState<RuleWeightRecord[]>([]);
  const [journalStats, setJournalStats] = useState<JournalStats>(EMPTY_STATS);
  const [nyClock, setNyClock] = useState(() => getNyKillzoneStatus());
  const [togglingSandbox, setTogglingSandbox] = useState(false);
  const [autoSpeakReplies, setAutoSpeakReplies] = useState(false);

  const handleVoiceStateSync = useCallback((state: WorkspaceState) => {
    setWorkspaceState(state);
  }, []);

  const voice = useJarvisVoice(handleVoiceStateSync);

  useEffect(() => {
    const timer = window.setInterval(() => {
      setNyClock(getNyKillzoneStatus());
    }, 1000);
    return () => window.clearInterval(timer);
  }, []);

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
    if (data.state) {
      setWorkspaceState(data.state);
    }
    if (autoSpeakReplies && data.ok && data.reply) {
      void voice.speakTextReply(String(data.reply));
    }
  }

  function handleToggleTopBarVoice() {
    if (voice.voiceStatus === 'live' || voice.voiceStatus === 'connecting') {
      voice.stopVoiceSession();
    } else {
      setActiveSection('core');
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
          {activeSection === 'core' && (
            <CoreCommandView
              activeMode={workspaceState.activeMode}
              sandboxVerified={workspaceState.sandboxVerified}
              maxRiskPct={workspaceState.maxRiskPct}
              artifacts={artifacts}
              logsCount={reports.length}
              journalStats={journalStats}
              commandHistory={workspaceState.commandHistory}
              onSwitchMode={handleSwitchMode}
              onSendCommand={handleSendCommand}
              voicePanel={
                <VoiceConsole
                  voiceStatus={voice.voiceStatus}
                  voiceName={voice.voiceName}
                  onVoiceNameChange={voice.setVoiceName}
                  muted={voice.muted}
                  onToggleMute={() => voice.setMuted((m) => !m)}
                  micLevel={voice.micLevel}
                  speakerLevel={voice.speakerLevel}
                  liveInputTranscript={voice.liveInputTranscript}
                  liveOutputTranscript={voice.liveOutputTranscript}
                  voiceError={voice.voiceError}
                  autoSpeakReplies={autoSpeakReplies}
                  onToggleAutoSpeak={() => setAutoSpeakReplies((v) => !v)}
                  onStartVoice={() => void voice.startVoiceSession()}
                  onStopVoice={voice.stopVoiceSession}
                />
              }
            />
          )}

          {activeSection === 'rea' && (
            <ReLabView
              artifacts={artifacts}
              reports={reports}
              sandboxVerified={workspaceState.sandboxVerified}
              onArtifactUploaded={setArtifacts}
              onReportCreated={setReports}
            />
          )}

          {activeSection === 'ict' && <IctDexterView />}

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
        </main>
      </div>
    </div>
  );
}
