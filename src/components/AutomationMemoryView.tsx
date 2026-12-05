import { ChangeEvent, FormEvent, useCallback, useEffect, useState } from 'react';
import {
  BellRing,
  BrainCircuit,
  Clock,
  Cloud,
  CloudOff,
  Download,
  HardDrive,
  ListTodo,
  LogIn,
  LogOut,
  Pause,
  Play,
  Plus,
  RefreshCw,
  Search,
  Send,
  Square,
  Trash2,
  Upload,
} from 'lucide-react';
import { RoutineRule } from '../lib/mark57Protocol';
import {
  BackgroundTaskRecord,
  JarvisRoutine,
  MemoryCategory,
  MemoryEntryItem,
  TelegramConfigStatus,
  VaultSyncStatus,
} from './types';

const MEMORY_CATEGORIES: MemoryCategory[] = [
  'identity',
  'preferences',
  'projects',
  'relationships',
  'wishes',
  'notes',
];

interface AutomationMemoryViewProps {
  onStateNote?: () => void;
  vaultStatus?: VaultSyncStatus;
  onSignInCloudVault?: () => Promise<void>;
  onSignOutCloudVault?: () => Promise<void>;
  onSyncVaultNow?: () => Promise<void>;
  onExportVaultJson?: () => Promise<void>;
  onImportVaultJson?: (rawJson: string) => Promise<{ ok: boolean; message: string }>;
}

export function AutomationMemoryView({
  onStateNote,
  vaultStatus,
  onSignInCloudVault,
  onSignOutCloudVault,
  onSyncVaultNow,
  onExportVaultJson,
  onImportVaultJson,
}: AutomationMemoryViewProps) {
  const [memories, setMemories] = useState<MemoryEntryItem[]>([]);
  const [memSearch, setMemSearch] = useState('');
  const [memCategory, setMemCategory] = useState<MemoryCategory>('preferences');
  const [memKey, setMemKey] = useState('');
  const [memValue, setMemValue] = useState('');
  const [memBusy, setMemBusy] = useState(false);

  const [tasks, setTasks] = useState<BackgroundTaskRecord[]>([]);
  const [taskTitle, setTaskTitle] = useState('');
  const [taskKind, setTaskKind] = useState<'research' | 'rea' | 'general'>('research');
  const [taskPrompt, setTaskPrompt] = useState('');
  const [taskBusy, setTaskBusy] = useState(false);
  const [steerDrafts, setSteerDrafts] = useState<Record<string, string>>({});

  const [routines, setRoutines] = useState<JarvisRoutine[]>([]);
  const [routineName, setRoutineName] = useState('');
  const [routineInstruction, setRoutineInstruction] = useState('');
  const [ruleType, setRuleType] = useState<'interval' | 'weekly' | 'monthly' | 'once'>('interval');
  const [intervalMinutes, setIntervalMinutes] = useState('30');
  const [timeHhmm, setTimeHhmm] = useState('13:30');
  const [monthlyDay, setMonthlyDay] = useState('1');
  const [onceIso, setOnceIso] = useState('');
  const [routineBusy, setRoutineBusy] = useState(false);

  // Telegram Bot Alert Config (secret stays server-side only)
  const [tgStatus, setTgStatus] = useState<TelegramConfigStatus | null>(null);
  const [tgBotTokenInput, setTgBotTokenInput] = useState('');
  const [tgChatIdInput, setTgChatIdInput] = useState('');
  const [tgEnabled, setTgEnabled] = useState(true);
  const [tgToggles, setTgToggles] = useState({
    killzoneSweeps: true,
    entryTriggers: true,
    tpSlHits: true,
    trainingEpochs: true,
    routineAlerts: true,
  });
  const [tgBusy, setTgBusy] = useState(false);
  const [tgTesting, setTgTesting] = useState(false);

  const [feedback, setFeedback] = useState<string | null>(null);

  const loadAll = useCallback(async (query = '') => {
    const [mRes, tRes, rRes, tgRes] = await Promise.all([
      fetch(`/api/memory?q=${encodeURIComponent(query)}`),
      fetch('/api/tasks'),
      fetch('/api/routines'),
      fetch('/api/telegram/config'),
    ]);
    if (mRes.ok) {
      const mData = await mRes.json();
      setMemories(mData.entries ?? []);
    }
    if (tRes.ok) {
      const tData = await tRes.json();
      setTasks(tData.tasks ?? []);
    }
    if (rRes.ok) {
      const rData = await rRes.json();
      setRoutines(rData.routines ?? []);
    }
    if (tgRes.ok) {
      const tgData = await tgRes.json();
      if (tgData.telegram) {
        const s = tgData.telegram as TelegramConfigStatus;
        setTgStatus(s);
        setTgChatIdInput(s.chatId ?? '');
        setTgEnabled(s.enabled);
        setTgToggles(s.toggles);
      }
    }
  }, []);

  useEffect(() => {
    void loadAll(memSearch);
  }, [loadAll, memSearch]);

  useEffect(() => {
    const hasActive = tasks.some((t) => t.status === 'queued' || t.status === 'running');
    if (!hasActive) return;
    const id = window.setInterval(() => {
      void fetch('/api/tasks')
        .then((r) => (r.ok ? r.json() : null))
        .then((data) => {
          if (data?.tasks) setTasks(data.tasks);
        });
    }, 2500);
    return () => window.clearInterval(id);
  }, [tasks]);

  async function handleSaveTelegramConfig(e: FormEvent) {
    e.preventDefault();
    if (tgBusy) return;
    setTgBusy(true);
    setFeedback(null);
    try {
      const resp = await fetch('/api/telegram/config', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          botToken: tgBotTokenInput.trim() || undefined,
          chatId: tgChatIdInput.trim(),
          enabled: tgEnabled,
          toggles: tgToggles,
        }),
      });
      const data = await resp.json();
      if (resp.ok && data.telegram) {
        setTgStatus(data.telegram as TelegramConfigStatus);
        setTgBotTokenInput('');
        setFeedback('Saved Telegram alert webhook configuration.');
      } else {
        setFeedback(data.error ?? 'Failed to save Telegram configuration.');
      }
    } finally {
      setTgBusy(false);
    }
  }

  async function handleClearStoredToken() {
    setTgBusy(true);
    try {
      const resp = await fetch('/api/telegram/config', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ clearStoredToken: true }),
      });
      const data = await resp.json();
      if (resp.ok && data.telegram) {
        setTgStatus(data.telegram as TelegramConfigStatus);
        setFeedback('Cleared stored Telegram bot token from server vault.');
      }
    } finally {
      setTgBusy(false);
    }
  }

  async function handleSendTelegramTest() {
    setTgTesting(true);
    setFeedback(null);
    try {
      const resp = await fetch('/api/telegram/test', { method: 'POST' });
      const data = await resp.json();
      if (data.telegram) {
        setTgStatus(data.telegram as TelegramConfigStatus);
      }
      setFeedback(data.ok ? 'Telegram test ping dispatched successfully.' : data.error ?? 'Telegram test ping failed.');
    } finally {
      setTgTesting(false);
    }
  }

  async function handleSaveMemory(e: FormEvent) {
    e.preventDefault();
    if (!memKey.trim() || !memValue.trim() || memBusy) return;
    setMemBusy(true);
    setFeedback(null);
    try {
      const resp = await fetch('/api/memory', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          category: memCategory,
          key: memKey.trim(),
          value: memValue.trim(),
        }),
      });
      const data = await resp.json();
      if (!resp.ok || !data.ok) {
        setFeedback(data.error ?? 'Failed to save memory.');
      } else {
        setMemories(data.entries ?? []);
        setMemKey('');
        setMemValue('');
        setFeedback(`Stored memory [${data.category}/${data.key}].`);
        onStateNote?.();
      }
    } finally {
      setMemBusy(false);
    }
  }

  async function handleDeleteMemory(category: MemoryCategory, key: string) {
    const resp = await fetch(`/api/memory/${encodeURIComponent(category)}/${encodeURIComponent(key)}`, {
      method: 'DELETE',
    });
    if (resp.ok) {
      const data = await resp.json();
      setMemories(data.entries ?? []);
    }
  }

  async function handleStartTask(e: FormEvent) {
    e.preventDefault();
    if (!taskTitle.trim() || !taskPrompt.trim() || taskBusy) return;
    setTaskBusy(true);
    setFeedback(null);
    try {
      const resp = await fetch('/api/tasks', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          title: taskTitle.trim(),
          kind: taskKind,
          prompt: taskPrompt.trim(),
          maxRounds: 4,
        }),
      });
      const data = await resp.json();
      if (!resp.ok || !data.ok) {
        setFeedback(data.error ?? 'Failed to start background task.');
      } else {
        setTasks(data.tasks ?? []);
        setTaskTitle('');
        setTaskPrompt('');
        setFeedback(`Dispatched Mark-LVII background worker [${data.task?.title ?? ''}].`);
        onStateNote?.();
      }
    } finally {
      setTaskBusy(false);
    }
  }

  async function handleSteerTask(id: string) {
    const note = (steerDrafts[id] ?? '').trim();
    if (!note) return;
    const resp = await fetch(`/api/tasks/${encodeURIComponent(id)}/steer`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ note }),
    });
    if (resp.ok) {
      const data = await resp.json();
      setTasks(data.tasks ?? []);
      setSteerDrafts((prev) => ({ ...prev, [id]: '' }));
    }
  }

  async function handleStopTask(id: string, finishNow: boolean) {
    const resp = await fetch(`/api/tasks/${encodeURIComponent(id)}/cancel`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ finishNow }),
    });
    if (resp.ok) {
      const data = await resp.json();
      setTasks(data.tasks ?? []);
    }
  }

  async function handleCreateRoutine(e: FormEvent) {
    e.preventDefault();
    if (!routineName.trim() || !routineInstruction.trim() || routineBusy) return;
    setRoutineBusy(true);
    setFeedback(null);

    let rule: RoutineRule;
    if (ruleType === 'interval') {
      rule = { type: 'interval', minutes: Math.max(5, Number(intervalMinutes) || 30) };
    } else if (ruleType === 'weekly') {
      rule = { type: 'weekly', time: timeHhmm || '13:30', days: [1, 2, 3, 4, 5] };
    } else if (ruleType === 'monthly') {
      rule = { type: 'monthly', day: Math.max(1, Math.min(31, Number(monthlyDay) || 1)), time: timeHhmm || '13:30' };
    } else {
      const targetIso = onceIso.trim()
        ? new Date(onceIso).toISOString()
        : new Date(Date.now() + 15 * 60_000).toISOString();
      rule = { type: 'once', atIso: targetIso };
    }

    try {
      const resp = await fetch('/api/routines', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: routineName.trim(),
          instruction: routineInstruction.trim(),
          rule,
        }),
      });
      const data = await resp.json();
      if (!resp.ok || !data.ok) {
        setFeedback(data.error ?? 'Failed to schedule routine.');
      } else {
        setRoutines(data.routines ?? []);
        setRoutineName('');
        setRoutineInstruction('');
        setFeedback(`Scheduled routine [${data.routine?.name ?? ''}].`);
        onStateNote?.();
      }
    } finally {
      setRoutineBusy(false);
    }
  }

  async function handleToggleRoutine(id: string) {
    const resp = await fetch(`/api/routines/${encodeURIComponent(id)}/toggle`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({}),
    });
    if (resp.ok) {
      const data = await resp.json();
      setRoutines(data.routines ?? []);
    }
  }

  async function handleDeleteRoutine(id: string) {
    const resp = await fetch(`/api/routines/${encodeURIComponent(id)}`, {
      method: 'DELETE',
    });
    if (resp.ok) {
      const data = await resp.json();
      setRoutines(data.routines ?? []);
    }
  }

  async function handleVaultFileImport(e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file || !onImportVaultJson) return;
    try {
      const text = await file.text();
      const res = await onImportVaultJson(text);
      setFeedback(res.message);
      if (res.ok) {
        void loadAll(memSearch);
      }
    } finally {
      e.target.value = '';
    }
  }

  return (
    <div className="space-y-6" data-testid="automation-memory-view">
      <div>
        <div className="text-[11px] font-mono uppercase tracking-wider text-[#646D67] dark:text-[#8E9892]">
          Memory Vault, Autonomous Daemons &amp; Alert Webhooks
        </div>
        <h1 className="font-display text-xl sm:text-2xl font-semibold text-[#161B18] dark:text-[#E8ECE9] tracking-tight">
          JARVIS Zero-Reset Vault, Background Workers, Routines &amp; Alerts
        </h1>
      </div>

      {feedback && (
        <div role="status" className="ac-surface rounded-xl px-4 py-2.5 text-xs font-mono text-[#2A8556] dark:text-[#5DBE8A]">
          {feedback}
        </div>
      )}

      {/* -1. Zero-Reset Cloud & Offline Persistence Vault */}
      {vaultStatus && (
        <section
          data-testid="zero-reset-vault-section"
          className="ac-surface rounded-2xl p-5 space-y-4"
        >
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2.5">
              {vaultStatus.signedIn ? (
                <Cloud className="w-4 h-4 text-[#2A8556] dark:text-[#5DBE8A]" aria-hidden="true" />
              ) : (
                <CloudOff className="w-4 h-4 text-amber-500" aria-hidden="true" />
              )}
              <div>
                <h3 className="text-sm font-semibold text-[#161B18] dark:text-[#E8ECE9]">
                  Zero-Reset Cloud &amp; Offline Persistence Vault
                </h3>
                <p className="text-xs text-[#646D67] dark:text-[#8E9892]">
                  Preserves open paper trades, IPDA dossiers, backtests, memories, and routines across app updates and restarts via IndexedDB + Firebase Cloud Vault.
                </p>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              {vaultStatus.signedIn ? (
                onSignOutCloudVault && (
                  <button
                    type="button"
                    data-testid="vault-signout-btn"
                    onClick={() => void onSignOutCloudVault()}
                    className="ac-glass-btn inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs font-medium cursor-pointer"
                  >
                    <LogOut className="w-3.5 h-3.5" aria-hidden="true" />
                    Sign Out ({vaultStatus.userDisplayName ?? vaultStatus.userEmail ?? 'Google'})
                  </button>
                )
              ) : (
                onSignInCloudVault && (
                  <button
                    type="button"
                    data-testid="vault-signin-btn"
                    onClick={() => void onSignInCloudVault()}
                    className="ac-primary-btn inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-full text-xs font-medium cursor-pointer"
                  >
                    <LogIn className="w-3.5 h-3.5" aria-hidden="true" />
                    Sign In with Google Cloud Vault
                  </button>
                )
              )}

              {onSyncVaultNow && (
                <button
                  type="button"
                  data-testid="vault-sync-btn"
                  disabled={vaultStatus.syncing}
                  onClick={() => void onSyncVaultNow()}
                  className="ac-glass-btn inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs font-medium cursor-pointer disabled:opacity-50"
                >
                  <RefreshCw className={`w-3.5 h-3.5 ${vaultStatus.syncing ? 'animate-spin' : ''}`} aria-hidden="true" />
                  {vaultStatus.syncing ? 'Syncing...' : 'Sync Vault Now'}
                </button>
              )}

              {onExportVaultJson && (
                <button
                  type="button"
                  data-testid="vault-export-btn"
                  onClick={() => void onExportVaultJson()}
                  className="ac-glass-btn inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs font-medium cursor-pointer"
                >
                  <Download className="w-3.5 h-3.5" aria-hidden="true" />
                  Export JSON
                </button>
              )}

              {onImportVaultJson && (
                <label className="ac-glass-btn inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs font-medium cursor-pointer">
                  <Upload className="w-3.5 h-3.5 text-[#2A8556] dark:text-[#5DBE8A]" aria-hidden="true" />
                  Import JSON
                  <input
                    data-testid="vault-import-input"
                    type="file"
                    accept="application/json,.json"
                    onChange={(e) => void handleVaultFileImport(e)}
                    className="sr-only"
                  />
                </label>
              )}
            </div>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 text-xs font-mono tabular-nums">
            <div className="ac-surface-muted p-3 rounded-xl space-y-0.5">
              <div className="text-[10px] text-[#646D67] dark:text-[#8E9892] uppercase">Browser Mirror (IDB)</div>
              <div className="inline-flex items-center gap-1.5 text-[#2A8556] dark:text-[#5DBE8A] font-semibold">
                <HardDrive className="w-3.5 h-3.5" aria-hidden="true" />
                {vaultStatus.localSaved ? 'ACTIVE · MIRRORED' : 'INITIALIZING'}
              </div>
            </div>
            <div className="ac-surface-muted p-3 rounded-xl space-y-0.5">
              <div className="text-[10px] text-[#646D67] dark:text-[#8E9892] uppercase">Firestore Cloud Vault</div>
              <div className={vaultStatus.cloudSaved ? 'text-[#2A8556] dark:text-[#5DBE8A] font-semibold' : 'text-amber-600 dark:text-amber-300'}>
                {vaultStatus.signedIn ? (vaultStatus.cloudSaved ? 'SYNCED' : 'PENDING SYNC') : 'SIGN IN TO SYNC'}
              </div>
            </div>
            <div className="ac-surface-muted p-3 rounded-xl space-y-0.5">
              <div className="text-[10px] text-[#646D67] dark:text-[#8E9892] uppercase">Preserved State</div>
              <div className="text-[#161B18] dark:text-[#E8ECE9]">
                {vaultStatus.openPositionsCount} Open · {vaultStatus.dossiersCount} Asset Dossiers
              </div>
            </div>
            <div className="ac-surface-muted p-3 rounded-xl space-y-0.5">
              <div className="text-[10px] text-[#646D67] dark:text-[#8E9892] uppercase">24/7 Autonomous Brain</div>
              <div className="text-[#161B18] dark:text-[#E8ECE9]">
                {vaultStatus.autonomousCycles} cycles · {vaultStatus.lastHash ?? '—'}
              </div>
            </div>
          </div>

          {vaultStatus.error && (
            <div role="alert" className="p-2.5 rounded-xl bg-rose-500/10 border border-rose-500/35 text-xs font-mono text-rose-600 dark:text-rose-300">
              Vault Sync Warning: {vaultStatus.error}
            </div>
          )}
        </section>
      )}

      {/* 0. Telegram Trade, Killzone & Epoch Alerts */}
      <section data-testid="telegram-alerts-section" className="ac-surface rounded-2xl p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <BellRing className="w-4 h-4 text-[#5DBE8A]" aria-hidden="true" />
            <div>
              <h3 className="text-sm font-semibold text-[#161B18] dark:text-[#E8ECE9]">
                Telegram Bot Alerts &amp; Webhook Dispatcher
              </h3>
              <p className="text-xs text-[#646D67] dark:text-[#8E9892]">
                Server-side dispatch only (tokens never return to the browser). Supports TELEGRAM_BOT_TOKEN env or encrypted local vault.
              </p>
            </div>
          </div>

          <div className="text-xs font-mono">
            {tgStatus?.configured ? (
              <span className="text-[#2A8556] dark:text-[#5DBE8A]">
                CONNECTED ({tgStatus.maskedToken || 'ENV'})
              </span>
            ) : (
              <span className="text-amber-500">AWAITING BOT TOKEN / CHAT ID</span>
            )}
          </div>
        </div>

        <form onSubmit={handleSaveTelegramConfig} className="space-y-4">
          <div className="grid grid-cols-1 md:grid-cols-12 gap-3 items-end">
            <div className="md:col-span-5">
              <label htmlFor="tg-bot-token" className="block text-[11px] font-mono text-[#646D67] dark:text-[#8E9892] mb-1">
                Bot Token {tgStatus?.maskedToken ? `(Current: ${tgStatus.maskedToken})` : '(Write-Only)'}
              </label>
              <input
                id="tg-bot-token"
                type="password"
                value={tgBotTokenInput}
                onChange={(e) => setTgBotTokenInput(e.target.value)}
                placeholder={tgStatus?.source === 'stored' ? 'Leave blank to keep saved token...' : '123456:ABC-DEF...'}
                className="w-full ac-surface-muted rounded-lg px-3 py-2 text-xs font-mono text-[#161B18] dark:text-[#E8ECE9]"
              />
            </div>
            <div className="md:col-span-4">
              <label htmlFor="tg-chat-id" className="block text-[11px] font-mono text-[#646D67] dark:text-[#8E9892] mb-1">
                Telegram Chat ID
              </label>
              <input
                id="tg-chat-id"
                type="text"
                value={tgChatIdInput}
                onChange={(e) => setTgChatIdInput(e.target.value)}
                placeholder="-1001234567890"
                className="w-full ac-surface-muted rounded-lg px-3 py-2 text-xs font-mono text-[#161B18] dark:text-[#E8ECE9]"
              />
            </div>
            <div className="md:col-span-3 flex items-center gap-2">
              <label className="inline-flex items-center gap-1.5 text-xs text-[#161B18] dark:text-[#E8ECE9] cursor-pointer">
                <input
                  type="checkbox"
                  checked={tgEnabled}
                  onChange={(e) => setTgEnabled(e.target.checked)}
                />
                Enabled
              </label>
            </div>
          </div>

          <div className="flex flex-wrap gap-3 text-xs text-[#161B18] dark:text-[#E8ECE9]">
            {(
              [
                { key: 'killzoneSweeps', label: 'Killzone Sweeps (Score ≥ 7.5)' },
                { key: 'entryTriggers', label: 'Paper Entry Triggers' },
                { key: 'tpSlHits', label: 'TP1 / TP2 / SL Closures' },
                { key: 'trainingEpochs', label: 'AI Training Epochs' },
                { key: 'routineAlerts', label: 'Scheduled Routines' },
              ] as const
            ).map((item) => (
              <label
                key={item.key}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full ac-surface-muted cursor-pointer"
              >
                <input
                  type="checkbox"
                  checked={tgToggles[item.key]}
                  onChange={(e) =>
                    setTgToggles((prev) => ({ ...prev, [item.key]: e.target.checked }))
                  }
                />
                <span>{item.label}</span>
              </label>
            ))}
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            <button
              type="submit"
              disabled={tgBusy}
              className="ac-primary-btn px-4 py-1.5 rounded-full text-xs font-medium cursor-pointer"
            >
              {tgBusy ? 'Saving...' : 'Save Telegram Config'}
            </button>
            <button
              type="button"
              data-testid="telegram-test-btn"
              disabled={tgTesting}
              onClick={() => void handleSendTelegramTest()}
              className="ac-glass-btn inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-full text-xs font-medium cursor-pointer"
            >
              <Send className="w-3.5 h-3.5" aria-hidden="true" />
              {tgTesting ? 'Sending Test...' : 'Send Test Alert'}
            </button>
            {tgStatus?.source === 'stored' && (
              <button
                type="button"
                onClick={() => void handleClearStoredToken()}
                className="ac-glass-btn px-3 py-1.5 rounded-full text-xs text-rose-500 cursor-pointer"
              >
                Clear Saved Token
              </button>
            )}
          </div>
        </form>

        {tgStatus && tgStatus.recentDeliveries.length > 0 && (
          <div className="ac-surface-muted rounded-xl p-3 space-y-1 text-[11px] font-mono max-h-32 overflow-y-auto">
            <div className="text-[#646D67] dark:text-[#8E9892] uppercase">Recent Alert Dispatches</div>
            {tgStatus.recentDeliveries.slice(0, 6).map((log, i) => (
              <div key={log.id ?? i} className="flex items-center justify-between gap-2">
                <span className="truncate text-[#161B18] dark:text-[#E8ECE9]">
                  [{log.category}] {log.title}
                </span>
                <span className={log.ok ? 'text-[#2A8556] dark:text-[#5DBE8A]' : 'text-rose-500'}>
                  {log.ok ? 'DELIVERED' : log.statusText}
                </span>
              </div>
            ))}
          </div>
        )}
      </section>

      {/* 1. Long-Term Memory */}
      <section className="ac-surface rounded-2xl p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <BrainCircuit className="w-4 h-4 text-[#5DBE8A]" aria-hidden="true" />
            <h3 className="text-sm font-semibold text-[#161B18] dark:text-[#E8ECE9]">
              Long-Term Persistent Memory
            </h3>
            <span className="text-xs font-mono text-[#646D67] dark:text-[#8E9892]">({memories.length} entries)</span>
          </div>
          <div className="relative w-full sm:w-64">
            <Search className="w-3.5 h-3.5 text-[#646D67] absolute left-2.5 top-1/2 -translate-y-1/2" aria-hidden="true" />
            <label htmlFor="memory-search-input" className="sr-only">
              Search memory entries
            </label>
            <input
              id="memory-search-input"
              type="text"
              value={memSearch}
              onChange={(e) => setMemSearch(e.target.value)}
              placeholder="Filter memory key or value..."
              className="w-full ac-surface-muted rounded-lg pl-8 pr-3 py-1.5 text-xs font-mono text-[#161B18] dark:text-[#E8ECE9]"
            />
          </div>
        </div>

        <form onSubmit={handleSaveMemory} className="grid grid-cols-1 md:grid-cols-12 gap-2.5">
          <div className="md:col-span-2">
            <label htmlFor="mem-cat-select" className="block text-[11px] font-mono text-[#646D67] dark:text-[#8E9892] mb-1">
              Category
            </label>
            <select
              id="mem-cat-select"
              value={memCategory}
              onChange={(e) => setMemCategory(e.target.value as MemoryCategory)}
              className="w-full ac-surface-muted rounded-lg px-2.5 py-2 text-xs font-mono text-[#161B18] dark:text-[#E8ECE9]"
            >
              {MEMORY_CATEGORIES.map((c) => (
                <option key={c} value={c}>
                  {c}
                </option>
              ))}
            </select>
          </div>
          <div className="md:col-span-3">
            <label htmlFor="mem-key-input" className="block text-[11px] font-mono text-[#646D67] dark:text-[#8E9892] mb-1">
              Key
            </label>
            <input
              id="mem-key-input"
              type="text"
              value={memKey}
              onChange={(e) => setMemKey(e.target.value)}
              placeholder="e.g. primary_market"
              className="w-full ac-surface-muted rounded-lg px-2.5 py-2 text-xs font-mono text-[#161B18] dark:text-[#E8ECE9]"
            />
          </div>
          <div className="md:col-span-5">
            <label htmlFor="mem-val-input" className="block text-[11px] font-mono text-[#646D67] dark:text-[#8E9892] mb-1">
              Fact / Preference
            </label>
            <input
              id="mem-val-input"
              type="text"
              value={memValue}
              onChange={(e) => setMemValue(e.target.value)}
              placeholder="e.g. NQ1! NY AM Killzone 08:30-11:00 NY"
              className="w-full ac-surface-muted rounded-lg px-2.5 py-2 text-xs font-mono text-[#161B18] dark:text-[#E8ECE9]"
            />
          </div>
          <div className="md:col-span-2 flex items-end">
            <button
              type="submit"
              disabled={memBusy || !memKey.trim() || !memValue.trim()}
              className="w-full ac-primary-btn inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-full text-xs font-medium disabled:opacity-45 cursor-pointer whitespace-nowrap"
            >
              <Plus className="w-3.5 h-3.5" aria-hidden="true" />
              Save Memory
            </button>
          </div>
        </form>

        <div className="divide-y divide-black/[0.06] dark:divide-white/[0.06] rounded-xl ac-surface-muted">
          {memories.length === 0 ? (
            <div className="p-3 text-xs font-mono text-[#646D67] dark:text-[#8E9892]">
              No matching memory entries found.
            </div>
          ) : (
            memories.map((item) => (
              <div
                key={`${item.category}:${item.key}`}
                data-testid={`memory-row-${item.category}-${item.key}`}
                className="px-3 py-2.5 flex flex-wrap items-center justify-between gap-3 text-xs"
              >
                <div className="min-w-0 flex-1">
                  <div className="font-mono text-[#2A8556] dark:text-[#5DBE8A]">
                    [{item.category}/{item.key}]
                  </div>
                  <div className="text-[#161B18] dark:text-[#E8ECE9] mt-0.5 break-words">{item.value}</div>
                </div>
                <button
                  type="button"
                  onClick={() => void handleDeleteMemory(item.category, item.key)}
                  aria-label={`Delete memory ${item.category} ${item.key}`}
                  className="ac-glass-btn inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-rose-500 cursor-pointer shrink-0"
                >
                  <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                  Delete
                </button>
              </div>
            ))
          )}
        </div>
      </section>

      {/* 2. Autonomous Background Tasks */}
      <section className="ac-surface rounded-2xl p-5 space-y-4">
        <div className="flex items-center gap-2">
          <ListTodo className="w-4 h-4 text-[#5DBE8A]" aria-hidden="true" />
          <h3 className="text-sm font-semibold text-[#161B18] dark:text-[#E8ECE9]">Autonomous Background Workers</h3>
        </div>

        <form onSubmit={handleStartTask} className="grid grid-cols-1 md:grid-cols-12 gap-2.5">
          <div className="md:col-span-3">
            <label htmlFor="task-title-input" className="block text-[11px] font-mono text-[#646D67] dark:text-[#8E9892] mb-1">
              Task Title
            </label>
            <input
              id="task-title-input"
              type="text"
              value={taskTitle}
              onChange={(e) => setTaskTitle(e.target.value)}
              placeholder="e.g. Audit public API surface"
              className="w-full ac-surface-muted rounded-lg px-2.5 py-2 text-xs font-mono text-[#161B18] dark:text-[#E8ECE9]"
            />
          </div>
          <div className="md:col-span-2">
            <label htmlFor="task-kind-select" className="block text-[11px] font-mono text-[#646D67] dark:text-[#8E9892] mb-1">
              Worker Kind
            </label>
            <select
              id="task-kind-select"
              value={taskKind}
              onChange={(e) => setTaskKind(e.target.value as 'research' | 'rea' | 'general')}
              className="w-full ac-surface-muted rounded-lg px-2.5 py-2 text-xs font-mono text-[#161B18] dark:text-[#E8ECE9]"
            >
              <option value="research">research</option>
              <option value="rea">rea</option>
              <option value="general">general</option>
            </select>
          </div>
          <div className="md:col-span-5">
            <label htmlFor="task-prompt-input" className="block text-[11px] font-mono text-[#646D67] dark:text-[#8E9892] mb-1">
              Objective Prompt
            </label>
            <input
              id="task-prompt-input"
              type="text"
              value={taskPrompt}
              onChange={(e) => setTaskPrompt(e.target.value)}
              placeholder="Inspect https://... or workspace artifacts"
              className="w-full ac-surface-muted rounded-lg px-2.5 py-2 text-xs font-mono text-[#161B18] dark:text-[#E8ECE9]"
            />
          </div>
          <div className="md:col-span-2 flex items-end">
            <button
              type="submit"
              disabled={taskBusy || !taskTitle.trim() || !taskPrompt.trim()}
              className="w-full ac-primary-btn inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-full text-xs font-medium disabled:opacity-45 cursor-pointer whitespace-nowrap"
            >
              <Play className="w-3.5 h-3.5" aria-hidden="true" />
              Start Task
            </button>
          </div>
        </form>

        <div className="space-y-3">
          {tasks.length === 0 ? (
            <div className="p-3 rounded-xl ac-surface-muted text-xs font-mono text-[#646D67] dark:text-[#8E9892]">
              No background worker tasks recorded yet.
            </div>
          ) : (
            tasks.map((task) => {
              const isActive = task.status === 'queued' || task.status === 'running';
              const statusTone =
                task.status === 'done'
                  ? 'text-[#2A8556] dark:text-[#5DBE8A]'
                  : task.status === 'failed' || task.status === 'cancelled'
                    ? 'text-rose-500'
                    : 'text-amber-500';
              return (
                <div
                  key={task.id}
                  data-testid={`task-card-${task.id}`}
                  className="p-3.5 rounded-xl ac-surface-muted space-y-2 text-xs"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="font-semibold text-[#161B18] dark:text-[#E8ECE9]">
                      {task.title}{' '}
                      <span className="font-mono text-[#646D67] dark:text-[#8E9892] font-normal">({task.kind})</span>
                    </div>
                    <div className={`font-mono font-medium uppercase ${statusTone}`}>
                      {task.status} · Round {task.rounds}/{task.maxRounds}
                    </div>
                  </div>
                  <div className="text-[#646D67] dark:text-[#8E9892] font-mono">{task.prompt}</div>

                  {task.resultSummary && (
                    <div className="p-2.5 rounded-lg ac-surface text-[#161B18] dark:text-[#E8ECE9] font-mono whitespace-pre-wrap break-words">
                      {task.resultSummary}
                    </div>
                  )}

                  {task.error && <div className="text-rose-500 font-mono">{task.error}</div>}

                  {isActive && (
                    <div className="flex flex-wrap items-center gap-2 pt-1">
                      <input
                        type="text"
                        value={steerDrafts[task.id] ?? ''}
                        onChange={(e) => setSteerDrafts((prev) => ({ ...prev, [task.id]: e.target.value }))}
                        placeholder="Send live steering instruction..."
                        className="flex-1 min-w-[200px] ac-surface rounded-lg px-2.5 py-1.5 text-xs font-mono text-[#161B18] dark:text-[#E8ECE9]"
                      />
                      <button
                        type="button"
                        onClick={() => void handleSteerTask(task.id)}
                        className="ac-glass-btn px-2.5 py-1.5 rounded-full cursor-pointer"
                      >
                        Steer
                      </button>
                      <button
                        type="button"
                        onClick={() => void handleStopTask(task.id, true)}
                        className="ac-glass-btn px-2.5 py-1.5 rounded-full text-amber-500 cursor-pointer"
                      >
                        Finish Early
                      </button>
                      <button
                        type="button"
                        onClick={() => void handleStopTask(task.id, false)}
                        className="ac-glass-btn inline-flex items-center gap-1 px-2.5 py-1.5 rounded-full text-rose-500 cursor-pointer"
                      >
                        <Square className="w-3 h-3" aria-hidden="true" />
                        Cancel
                      </button>
                    </div>
                  )}
                </div>
              );
            })
          )}
        </div>
      </section>

      {/* 3. Scheduled Routines */}
      <section className="ac-surface rounded-2xl p-5 space-y-4">
        <div className="flex items-center gap-2">
          <Clock className="w-4 h-4 text-[#5DBE8A]" aria-hidden="true" />
          <h3 className="text-sm font-semibold text-[#161B18] dark:text-[#E8ECE9]">Scheduled Routines Engine</h3>
        </div>

        <form onSubmit={handleCreateRoutine} className="grid grid-cols-1 md:grid-cols-12 gap-2.5">
          <div className="md:col-span-3">
            <label htmlFor="routine-name-input" className="block text-[11px] font-mono text-[#646D67] dark:text-[#8E9892] mb-1">
              Routine Name
            </label>
            <input
              id="routine-name-input"
              type="text"
              value={routineName}
              onChange={(e) => setRoutineName(e.target.value)}
              placeholder="e.g. London Killzone Sweep"
              className="w-full ac-surface-muted rounded-lg px-2.5 py-2 text-xs font-mono text-[#161B18] dark:text-[#E8ECE9]"
            />
          </div>
          <div className="md:col-span-2">
            <label htmlFor="routine-type-select" className="block text-[11px] font-mono text-[#646D67] dark:text-[#8E9892] mb-1">
              Cadence
            </label>
            <select
              id="routine-type-select"
              value={ruleType}
              onChange={(e) => setRuleType(e.target.value as 'interval' | 'weekly' | 'monthly' | 'once')}
              className="w-full ac-surface-muted rounded-lg px-2.5 py-2 text-xs font-mono text-[#161B18] dark:text-[#E8ECE9]"
            >
              <option value="interval">Interval (min)</option>
              <option value="weekly">Weekly (UTC)</option>
              <option value="monthly">Monthly (UTC)</option>
              <option value="once">One-Time</option>
            </select>
          </div>
          <div className="md:col-span-2">
            {ruleType === 'interval' && (
              <>
                <label htmlFor="routine-interval-input" className="block text-[11px] font-mono text-[#646D67] dark:text-[#8E9892] mb-1">
                  Every (min &ge;5)
                </label>
                <input
                  id="routine-interval-input"
                  type="number"
                  min={5}
                  value={intervalMinutes}
                  onChange={(e) => setIntervalMinutes(e.target.value)}
                  className="w-full ac-surface-muted rounded-lg px-2.5 py-2 text-xs font-mono text-[#161B18] dark:text-[#E8ECE9]"
                />
              </>
            )}
            {(ruleType === 'weekly' || ruleType === 'monthly') && (
              <div className="flex gap-1.5">
                {ruleType === 'monthly' && (
                  <div className="w-16">
                    <label htmlFor="routine-day-input" className="block text-[11px] font-mono text-[#646D67] dark:text-[#8E9892] mb-1">
                      Day
                    </label>
                    <input
                      id="routine-day-input"
                      type="number"
                      min={1}
                      max={31}
                      value={monthlyDay}
                      onChange={(e) => setMonthlyDay(e.target.value)}
                      className="w-full ac-surface-muted rounded-lg px-2 py-2 text-xs font-mono text-[#161B18] dark:text-[#E8ECE9]"
                    />
                  </div>
                )}
                <div className="flex-1">
                  <label htmlFor="routine-time-input" className="block text-[11px] font-mono text-[#646D67] dark:text-[#8E9892] mb-1">
                    UTC HH:MM
                  </label>
                  <input
                    id="routine-time-input"
                    type="text"
                    value={timeHhmm}
                    onChange={(e) => setTimeHhmm(e.target.value)}
                    placeholder="13:30"
                    className="w-full ac-surface-muted rounded-lg px-2.5 py-2 text-xs font-mono text-[#161B18] dark:text-[#E8ECE9]"
                  />
                </div>
              </div>
            )}
            {ruleType === 'once' && (
              <>
                <label htmlFor="routine-once-input" className="block text-[11px] font-mono text-[#646D67] dark:text-[#8E9892] mb-1">
                  Target Date/Time
                </label>
                <input
                  id="routine-once-input"
                  type="datetime-local"
                  value={onceIso}
                  onChange={(e) => setOnceIso(e.target.value)}
                  className="w-full ac-surface-muted rounded-lg px-2 py-2 text-xs font-mono text-[#161B18] dark:text-[#E8ECE9]"
                />
              </>
            )}
          </div>
          <div className="md:col-span-3">
            <label htmlFor="routine-instruction-input" className="block text-[11px] font-mono text-[#646D67] dark:text-[#8E9892] mb-1">
              Action / Alert
            </label>
            <input
              id="routine-instruction-input"
              type="text"
              value={routineInstruction}
              onChange={(e) => setRoutineInstruction(e.target.value)}
              placeholder="Check BSL/SSL sweep and risk status"
              className="w-full ac-surface-muted rounded-lg px-2.5 py-2 text-xs font-mono text-[#161B18] dark:text-[#E8ECE9]"
            />
          </div>
          <div className="md:col-span-2 flex items-end">
            <button
              type="submit"
              disabled={routineBusy || !routineName.trim() || !routineInstruction.trim()}
              className="w-full ac-primary-btn inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-full text-xs font-medium disabled:opacity-45 cursor-pointer whitespace-nowrap"
            >
              <Plus className="w-3.5 h-3.5" aria-hidden="true" />
              Add Routine
            </button>
          </div>
        </form>

        <div className="divide-y divide-black/[0.06] dark:divide-white/[0.06] rounded-xl ac-surface-muted">
          {routines.length === 0 ? (
            <div className="p-3 text-xs font-mono text-[#646D67] dark:text-[#8E9892]">No routines scheduled.</div>
          ) : (
            routines.map((r) => (
              <div
                key={r.id}
                data-testid={`routine-row-${r.id}`}
                className="px-3 py-2.5 flex flex-wrap items-center justify-between gap-3 text-xs"
              >
                <div className="min-w-0 flex-1 space-y-0.5">
                  <div className="font-medium text-[#161B18] dark:text-[#E8ECE9] flex flex-wrap items-center gap-2">
                    <span>{r.name}</span>
                    <span className={`font-mono text-[11px] ${r.enabled ? 'text-[#2A8556] dark:text-[#5DBE8A]' : 'text-[#646D67]'}`}>
                      {r.enabled ? 'ACTIVE' : 'PAUSED'}
                    </span>
                  </div>
                  <div className="text-[#646D67] dark:text-[#8E9892] font-mono">
                    {r.ruleSummary} · Next:{' '}
                    {r.nextFireUtc ? new Date(r.nextFireUtc).toISOString().replace('T', ' ').slice(0, 16) + 'Z' : '—'}
                    {' · '}Fired {r.fireCount}x
                  </div>
                  <div className="text-[#161B18] dark:text-[#E8ECE9]">{r.instruction}</div>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  <button
                    type="button"
                    onClick={() => void handleToggleRoutine(r.id)}
                    className="ac-glass-btn inline-flex items-center gap-1 px-2.5 py-1 rounded-full cursor-pointer whitespace-nowrap"
                  >
                    {r.enabled ? <Pause className="w-3 h-3" aria-hidden="true" /> : <Play className="w-3 h-3" aria-hidden="true" />}
                    {r.enabled ? 'Pause' : 'Resume'}
                  </button>
                  <button
                    type="button"
                    onClick={() => void handleDeleteRoutine(r.id)}
                    aria-label={`Delete routine ${r.name}`}
                    className="ac-glass-btn inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-rose-500 cursor-pointer whitespace-nowrap"
                  >
                    <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                    Delete
                  </button>
                </div>
              </div>
            ))
          )}
        </div>
      </section>
    </div>
  );
}
