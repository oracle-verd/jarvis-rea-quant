import { FormEvent, useCallback, useEffect, useState } from 'react';
import { BrainCircuit, Clock, ListTodo, Pause, Play, Plus, Search, Square, Trash2 } from 'lucide-react';
import {
  BackgroundTaskRecord,
  JarvisRoutine,
  MemoryCategory,
  MemoryEntryItem,
} from './types';
import { RoutineRule } from '../lib/mark57Protocol';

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
}

export function AutomationMemoryView({ onStateNote }: AutomationMemoryViewProps) {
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

  const [feedback, setFeedback] = useState<string | null>(null);

  const loadAll = useCallback(async (query = '') => {
    const [mRes, tRes, rRes] = await Promise.all([
      fetch(`/api/memory?q=${encodeURIComponent(query)}`),
      fetch('/api/tasks'),
      fetch('/api/routines'),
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
  }, []);

  useEffect(() => {
    void loadAll(memSearch);
  }, [loadAll, memSearch]);

  // Poll background tasks while any task is queued/running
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

  return (
    <div className="space-y-6" data-testid="automation-memory-view">
      <div>
        <h2 className="text-base font-semibold text-slate-100">
          JARVIS Mark-LVII Memory, Autonomous Workers &amp; Routines
        </h2>
        <p className="text-xs text-slate-400 mt-0.5">
          Bounded 6-category long-term memory injected into voice/text prompts, SSRF-safe autonomous background workers, and rule-based routines.
        </p>
      </div>

      {feedback && (
        <div className="px-3.5 py-2.5 rounded-md bg-cyan-500/10 border border-cyan-500/35 text-xs font-mono text-cyan-200">
          {feedback}
        </div>
      )}

      {/* 1. Long-Term Memory */}
      <section className="p-4 rounded-lg bg-[#0d1421] border border-slate-800/90 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <BrainCircuit className="w-4 h-4 text-cyan-300" aria-hidden="true" />
            <h3 className="text-sm font-semibold text-slate-100">Long-Term Persistent Memory</h3>
            <span className="text-xs font-mono text-slate-400">({memories.length} entries)</span>
          </div>
          <div className="relative w-full sm:w-64">
            <Search className="w-3.5 h-3.5 text-slate-500 absolute left-2.5 top-1/2 -translate-y-1/2" aria-hidden="true" />
            <label htmlFor="memory-search-input" className="sr-only">
              Search memory entries
            </label>
            <input
              id="memory-search-input"
              type="text"
              value={memSearch}
              onChange={(e) => setMemSearch(e.target.value)}
              placeholder="Filter memory key or value..."
              className="w-full bg-[#070b12] border border-slate-700/80 rounded-md pl-8 pr-3 py-1.5 text-xs font-mono text-slate-100 placeholder:text-slate-500"
            />
          </div>
        </div>

        <form onSubmit={handleSaveMemory} className="grid grid-cols-1 md:grid-cols-12 gap-2.5">
          <div className="md:col-span-2">
            <label htmlFor="mem-cat-select" className="block text-[11px] text-slate-400 mb-1">
              Category
            </label>
            <select
              id="mem-cat-select"
              value={memCategory}
              onChange={(e) => setMemCategory(e.target.value as MemoryCategory)}
              className="w-full bg-[#070b12] border border-slate-700/80 rounded-md px-2.5 py-2 text-xs font-mono text-slate-100"
            >
              {MEMORY_CATEGORIES.map((c) => (
                <option key={c} value={c}>
                  {c}
                </option>
              ))}
            </select>
          </div>
          <div className="md:col-span-3">
            <label htmlFor="mem-key-input" className="block text-[11px] text-slate-400 mb-1">
              Key
            </label>
            <input
              id="mem-key-input"
              type="text"
              value={memKey}
              onChange={(e) => setMemKey(e.target.value)}
              placeholder="e.g. primary_market"
              className="w-full bg-[#070b12] border border-slate-700/80 rounded-md px-2.5 py-2 text-xs font-mono text-slate-100"
            />
          </div>
          <div className="md:col-span-5">
            <label htmlFor="mem-val-input" className="block text-[11px] text-slate-400 mb-1">
              Fact / Preference
            </label>
            <input
              id="mem-val-input"
              type="text"
              value={memValue}
              onChange={(e) => setMemValue(e.target.value)}
              placeholder="e.g. NQ1! NY AM Killzone 08:30-11:00 NY"
              className="w-full bg-[#070b12] border border-slate-700/80 rounded-md px-2.5 py-2 text-xs font-mono text-slate-100"
            />
          </div>
          <div className="md:col-span-2 flex items-end">
            <button
              type="submit"
              disabled={memBusy || !memKey.trim() || !memValue.trim()}
              className="w-full inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-md text-xs font-medium bg-cyan-500/15 text-cyan-200 border border-cyan-500/40 hover:bg-cyan-500/25 disabled:opacity-45 cursor-pointer whitespace-nowrap"
            >
              <Plus className="w-3.5 h-3.5" aria-hidden="true" />
              Save Memory
            </button>
          </div>
        </form>

        <div className="divide-y divide-slate-800/70 rounded-md border border-slate-800/80 bg-[#070b12]">
          {memories.length === 0 ? (
            <div className="p-3 text-xs font-mono text-slate-500">No matching memory entries found.</div>
          ) : (
            memories.map((item) => (
              <div
                key={`${item.category}:${item.key}`}
                data-testid={`memory-row-${item.category}-${item.key}`}
                className="px-3 py-2.5 flex flex-wrap items-center justify-between gap-3 text-xs"
              >
                <div className="min-w-0 flex-1">
                  <div className="font-mono text-cyan-300">
                    [{item.category}/{item.key}]
                  </div>
                  <div className="text-slate-200 mt-0.5 break-words">{item.value}</div>
                </div>
                <button
                  type="button"
                  onClick={() => void handleDeleteMemory(item.category, item.key)}
                  aria-label={`Delete memory ${item.category} ${item.key}`}
                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded border border-slate-700 text-slate-400 hover:text-rose-300 hover:border-rose-500/40 cursor-pointer shrink-0"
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
      <section className="p-4 rounded-lg bg-[#0d1421] border border-slate-800/90 space-y-4">
        <div className="flex items-center gap-2">
          <ListTodo className="w-4 h-4 text-cyan-300" aria-hidden="true" />
          <h3 className="text-sm font-semibold text-slate-100">Autonomous Background Workers</h3>
        </div>

        <form onSubmit={handleStartTask} className="grid grid-cols-1 md:grid-cols-12 gap-2.5">
          <div className="md:col-span-3">
            <label htmlFor="task-title-input" className="block text-[11px] text-slate-400 mb-1">
              Task Title
            </label>
            <input
              id="task-title-input"
              type="text"
              value={taskTitle}
              onChange={(e) => setTaskTitle(e.target.value)}
              placeholder="e.g. Audit public API surface"
              className="w-full bg-[#070b12] border border-slate-700/80 rounded-md px-2.5 py-2 text-xs font-mono text-slate-100"
            />
          </div>
          <div className="md:col-span-2">
            <label htmlFor="task-kind-select" className="block text-[11px] text-slate-400 mb-1">
              Worker Kind
            </label>
            <select
              id="task-kind-select"
              value={taskKind}
              onChange={(e) => setTaskKind(e.target.value as 'research' | 'rea' | 'general')}
              className="w-full bg-[#070b12] border border-slate-700/80 rounded-md px-2.5 py-2 text-xs font-mono text-slate-100"
            >
              <option value="research">research</option>
              <option value="rea">rea</option>
              <option value="general">general</option>
            </select>
          </div>
          <div className="md:col-span-5">
            <label htmlFor="task-prompt-input" className="block text-[11px] text-slate-400 mb-1">
              Objective Prompt
            </label>
            <input
              id="task-prompt-input"
              type="text"
              value={taskPrompt}
              onChange={(e) => setTaskPrompt(e.target.value)}
              placeholder="Inspect https://... or workspace artifacts and summarize verified findings"
              className="w-full bg-[#070b12] border border-slate-700/80 rounded-md px-2.5 py-2 text-xs font-mono text-slate-100"
            />
          </div>
          <div className="md:col-span-2 flex items-end">
            <button
              type="submit"
              disabled={taskBusy || !taskTitle.trim() || !taskPrompt.trim()}
              className="w-full inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-md text-xs font-medium bg-cyan-500/15 text-cyan-200 border border-cyan-500/40 hover:bg-cyan-500/25 disabled:opacity-45 cursor-pointer whitespace-nowrap"
            >
              <Play className="w-3.5 h-3.5" aria-hidden="true" />
              Start Task
            </button>
          </div>
        </form>

        <div className="space-y-3">
          {tasks.length === 0 ? (
            <div className="p-3 rounded-md border border-slate-800/80 bg-[#070b12] text-xs font-mono text-slate-500">
              No background worker tasks recorded yet.
            </div>
          ) : (
            tasks.map((task) => {
              const isActive = task.status === 'queued' || task.status === 'running';
              const statusTone =
                task.status === 'done'
                  ? 'text-emerald-400'
                  : task.status === 'failed' || task.status === 'cancelled'
                    ? 'text-rose-400'
                    : 'text-amber-300';
              return (
                <div
                  key={task.id}
                  data-testid={`task-card-${task.id}`}
                  className="p-3 rounded-md border border-slate-800/80 bg-[#070b12] space-y-2 text-xs"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="font-semibold text-slate-100">
                      {task.title}{' '}
                      <span className="font-mono text-slate-500 font-normal">({task.kind})</span>
                    </div>
                    <div className={`font-mono font-medium uppercase ${statusTone}`}>
                      {task.status} · Round {task.rounds}/{task.maxRounds}
                    </div>
                  </div>
                  <div className="text-slate-400 font-mono">{task.prompt}</div>

                  {task.sourcesChecked.length > 0 && (
                    <div className="text-[11px] font-mono text-slate-400">
                      Sources checked: {task.sourcesChecked.join(', ')}
                    </div>
                  )}

                  {task.resultSummary && (
                    <div className="p-2.5 rounded bg-[#0d1421] border border-slate-800 text-slate-200 font-mono whitespace-pre-wrap break-words">
                      {task.resultSummary}
                    </div>
                  )}

                  {task.error && (
                    <div className="text-rose-300 font-mono">{task.error}</div>
                  )}

                  {isActive && (
                    <div className="flex flex-wrap items-center gap-2 pt-1">
                      <input
                        type="text"
                        value={steerDrafts[task.id] ?? ''}
                        onChange={(e) => setSteerDrafts((prev) => ({ ...prev, [task.id]: e.target.value }))}
                        placeholder="Send live steering instruction..."
                        className="flex-1 min-w-[200px] bg-[#0d1421] border border-slate-700 rounded px-2.5 py-1.5 text-xs font-mono text-slate-100"
                      />
                      <button
                        type="button"
                        onClick={() => void handleSteerTask(task.id)}
                        className="px-2.5 py-1.5 rounded border border-cyan-500/40 text-cyan-200 hover:bg-cyan-500/15 cursor-pointer whitespace-nowrap"
                      >
                        Steer
                      </button>
                      <button
                        type="button"
                        onClick={() => void handleStopTask(task.id, true)}
                        className="px-2.5 py-1.5 rounded border border-amber-500/40 text-amber-200 hover:bg-amber-500/15 cursor-pointer whitespace-nowrap"
                      >
                        Finish Early
                      </button>
                      <button
                        type="button"
                        onClick={() => void handleStopTask(task.id, false)}
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded border border-rose-500/40 text-rose-200 hover:bg-rose-500/15 cursor-pointer whitespace-nowrap"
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
      <section className="p-4 rounded-lg bg-[#0d1421] border border-slate-800/90 space-y-4">
        <div className="flex items-center gap-2">
          <Clock className="w-4 h-4 text-cyan-300" aria-hidden="true" />
          <h3 className="text-sm font-semibold text-slate-100">Scheduled Routines Engine</h3>
        </div>

        <form onSubmit={handleCreateRoutine} className="grid grid-cols-1 md:grid-cols-12 gap-2.5">
          <div className="md:col-span-3">
            <label htmlFor="routine-name-input" className="block text-[11px] text-slate-400 mb-1">
              Routine Name
            </label>
            <input
              id="routine-name-input"
              type="text"
              value={routineName}
              onChange={(e) => setRoutineName(e.target.value)}
              placeholder="e.g. London Killzone Sweep"
              className="w-full bg-[#070b12] border border-slate-700/80 rounded-md px-2.5 py-2 text-xs font-mono text-slate-100"
            />
          </div>
          <div className="md:col-span-2">
            <label htmlFor="routine-type-select" className="block text-[11px] text-slate-400 mb-1">
              Cadence
            </label>
            <select
              id="routine-type-select"
              value={ruleType}
              onChange={(e) => setRuleType(e.target.value as 'interval' | 'weekly' | 'monthly' | 'once')}
              className="w-full bg-[#070b12] border border-slate-700/80 rounded-md px-2.5 py-2 text-xs font-mono text-slate-100"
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
                <label htmlFor="routine-interval-input" className="block text-[11px] text-slate-400 mb-1">
                  Every (min &ge;5)
                </label>
                <input
                  id="routine-interval-input"
                  type="number"
                  min={5}
                  value={intervalMinutes}
                  onChange={(e) => setIntervalMinutes(e.target.value)}
                  className="w-full bg-[#070b12] border border-slate-700/80 rounded-md px-2.5 py-2 text-xs font-mono text-slate-100"
                />
              </>
            )}
            {(ruleType === 'weekly' || ruleType === 'monthly') && (
              <div className="flex gap-1.5">
                {ruleType === 'monthly' && (
                  <div className="w-16">
                    <label htmlFor="routine-day-input" className="block text-[11px] text-slate-400 mb-1">
                      Day
                    </label>
                    <input
                      id="routine-day-input"
                      type="number"
                      min={1}
                      max={31}
                      value={monthlyDay}
                      onChange={(e) => setMonthlyDay(e.target.value)}
                      className="w-full bg-[#070b12] border border-slate-700/80 rounded-md px-2 py-2 text-xs font-mono text-slate-100"
                    />
                  </div>
                )}
                <div className="flex-1">
                  <label htmlFor="routine-time-input" className="block text-[11px] text-slate-400 mb-1">
                    UTC HH:MM
                  </label>
                  <input
                    id="routine-time-input"
                    type="text"
                    value={timeHhmm}
                    onChange={(e) => setTimeHhmm(e.target.value)}
                    placeholder="13:30"
                    className="w-full bg-[#070b12] border border-slate-700/80 rounded-md px-2.5 py-2 text-xs font-mono text-slate-100"
                  />
                </div>
              </div>
            )}
            {ruleType === 'once' && (
              <>
                <label htmlFor="routine-once-input" className="block text-[11px] text-slate-400 mb-1">
                  Target Date/Time
                </label>
                <input
                  id="routine-once-input"
                  type="datetime-local"
                  value={onceIso}
                  onChange={(e) => setOnceIso(e.target.value)}
                  className="w-full bg-[#070b12] border border-slate-700/80 rounded-md px-2 py-2 text-xs font-mono text-slate-100"
                />
              </>
            )}
          </div>
          <div className="md:col-span-3">
            <label htmlFor="routine-instruction-input" className="block text-[11px] text-slate-400 mb-1">
              Action / Alert
            </label>
            <input
              id="routine-instruction-input"
              type="text"
              value={routineInstruction}
              onChange={(e) => setRoutineInstruction(e.target.value)}
              placeholder="Check BSL/SSL sweep and risk status"
              className="w-full bg-[#070b12] border border-slate-700/80 rounded-md px-2.5 py-2 text-xs font-mono text-slate-100"
            />
          </div>
          <div className="md:col-span-2 flex items-end">
            <button
              type="submit"
              disabled={routineBusy || !routineName.trim() || !routineInstruction.trim()}
              className="w-full inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-md text-xs font-medium bg-cyan-500/15 text-cyan-200 border border-cyan-500/40 hover:bg-cyan-500/25 disabled:opacity-45 cursor-pointer whitespace-nowrap"
            >
              <Plus className="w-3.5 h-3.5" aria-hidden="true" />
              Add Routine
            </button>
          </div>
        </form>

        <div className="divide-y divide-slate-800/70 rounded-md border border-slate-800/80 bg-[#070b12]">
          {routines.length === 0 ? (
            <div className="p-3 text-xs font-mono text-slate-500">No routines scheduled.</div>
          ) : (
            routines.map((r) => (
              <div
                key={r.id}
                data-testid={`routine-row-${r.id}`}
                className="px-3 py-2.5 flex flex-wrap items-center justify-between gap-3 text-xs"
              >
                <div className="min-w-0 flex-1 space-y-0.5">
                  <div className="font-medium text-slate-100 flex flex-wrap items-center gap-2">
                    <span>{r.name}</span>
                    <span className={`font-mono text-[11px] ${r.enabled ? 'text-emerald-400' : 'text-slate-500'}`}>
                      {r.enabled ? 'ACTIVE' : 'PAUSED'}
                    </span>
                  </div>
                  <div className="text-slate-400 font-mono">
                    {r.ruleSummary} · Next:{' '}
                    {r.nextFireUtc ? new Date(r.nextFireUtc).toISOString().replace('T', ' ').slice(0, 16) + 'Z' : '—'}
                    {' · '}Fired {r.fireCount}x
                  </div>
                  <div className="text-slate-300">{r.instruction}</div>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  <button
                    type="button"
                    onClick={() => void handleToggleRoutine(r.id)}
                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded border border-slate-700 text-slate-300 hover:bg-slate-800 cursor-pointer whitespace-nowrap"
                  >
                    {r.enabled ? <Pause className="w-3 h-3" aria-hidden="true" /> : <Play className="w-3 h-3" aria-hidden="true" />}
                    {r.enabled ? 'Pause' : 'Resume'}
                  </button>
                  <button
                    type="button"
                    onClick={() => void handleDeleteRoutine(r.id)}
                    aria-label={`Delete routine ${r.name}`}
                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded border border-slate-700 text-slate-400 hover:text-rose-300 hover:border-rose-500/40 cursor-pointer whitespace-nowrap"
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
