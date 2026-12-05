import fs from 'node:fs';
import path from 'node:path';
import {
  computeNextFire,
  describeRoutineRule,
  type RoutineRule,
} from '../src/lib/mark57Protocol.ts';
import { appendCommand, getDataRoot } from './store.ts';
import { sendTelegramAlert } from './telegramNotifier.ts';

export interface JarvisRoutine {
  id: string;
  name: string;
  instruction: string;
  rule: RoutineRule;
  ruleSummary: string;
  enabled: boolean;
  nextFireUtc: string | null;
  lastFiredUtc: string | null;
  fireCount: number;
  createdAtUtc: string;
}

function getRoutinesPath(): string {
  return path.resolve(getDataRoot(), 'routines.json');
}

export function listRoutines(): JarvisRoutine[] {
  const filePath = getRoutinesPath();
  if (!fs.existsSync(filePath)) {
    const now = new Date();
    const initial: JarvisRoutine[] = [
      {
        id: 'rtn-ny-am-killzone',
        name: 'NY AM Killzone Readiness Brief',
        instruction: 'Check active NY Killzone, risk limits, and pending journal sample gate.',
        rule: { type: 'weekly', time: '13:25', days: [1, 2, 3, 4, 5] },
        ruleSummary: describeRoutineRule({ type: 'weekly', time: '13:25', days: [1, 2, 3, 4, 5] }),
        enabled: true,
        nextFireUtc: computeNextFire({ type: 'weekly', time: '13:25', days: [1, 2, 3, 4, 5] }, now)?.toISOString() ?? null,
        lastFiredUtc: null,
        fireCount: 0,
        createdAtUtc: now.toISOString(),
      },
    ];
    fs.writeFileSync(filePath, JSON.stringify(initial, null, 2), 'utf8');
    return initial;
  }

  try {
    const parsed = JSON.parse(fs.readFileSync(filePath, 'utf8')) as JarvisRoutine[];
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export function saveRoutines(routines: JarvisRoutine[]): JarvisRoutine[] {
  fs.writeFileSync(getRoutinesPath(), JSON.stringify(routines, null, 2), 'utf8');
  return routines;
}

export function createRoutine(params: {
  name: string;
  instruction: string;
  rule: RoutineRule;
}): JarvisRoutine {
  const name = params.name.trim();
  const instruction = params.instruction.trim();
  if (!name || !instruction) {
    throw new Error('Routine name and instruction are required.');
  }
  const now = new Date();
  const nextFire = computeNextFire(params.rule, now);
  if (!nextFire && params.rule.type === 'once') {
    throw new Error('One-time routine timestamp must be in the future.');
  }

  const routine: JarvisRoutine = {
    id: `rtn-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`,
    name,
    instruction,
    rule: params.rule,
    ruleSummary: describeRoutineRule(params.rule),
    enabled: true,
    nextFireUtc: nextFire ? nextFire.toISOString() : null,
    lastFiredUtc: null,
    fireCount: 0,
    createdAtUtc: now.toISOString(),
  };

  const routines = listRoutines();
  routines.unshift(routine);
  saveRoutines(routines);
  return routine;
}

export function toggleRoutine(id: string, enabled?: boolean): JarvisRoutine {
  const routines = listRoutines();
  const target = routines.find((r) => r.id === id);
  if (!target) throw new Error(`Routine '${id}' not found.`);
  target.enabled = typeof enabled === 'boolean' ? enabled : !target.enabled;
  if (target.enabled) {
    const nextFire = computeNextFire(target.rule, new Date());
    target.nextFireUtc = nextFire ? nextFire.toISOString() : null;
  }
  saveRoutines(routines);
  return target;
}

export function deleteRoutine(id: string): boolean {
  const routines = listRoutines();
  const filtered = routines.filter((r) => r.id !== id);
  if (filtered.length === routines.length) return false;
  saveRoutines(filtered);
  return true;
}

export function evaluateDueRoutines(now: Date = new Date()): JarvisRoutine[] {
  const routines = listRoutines();
  const fired: JarvisRoutine[] = [];
  let dirty = false;

  for (const r of routines) {
    if (!r.enabled || !r.nextFireUtc) continue;
    const dueMs = new Date(r.nextFireUtc).getTime();
    if (!Number.isFinite(dueMs) || dueMs > now.getTime()) continue;

    r.lastFiredUtc = now.toISOString();
    r.fireCount += 1;
    const next = r.rule.type === 'once' ? null : computeNextFire(r.rule, now);
    r.nextFireUtc = next ? next.toISOString() : null;
    if (r.rule.type === 'once') {
      r.enabled = false;
    }
    dirty = true;
    fired.push(r);
    appendCommand('SYSTEM', `Routine [${r.name}] triggered: ${r.instruction}`);
    void sendTelegramAlert({
      category: 'routineAlerts',
      title: `Routine Fired: ${r.name}`,
      lines: [r.instruction, `Schedule: ${r.ruleSummary}`],
    });
  }

  if (dirty) {
    saveRoutines(routines);
  }
  return fired;
}

let schedulerTimer: NodeJS.Timeout | null = null;

export function startRoutineScheduler(): void {
  if (schedulerTimer) return;
  schedulerTimer = setInterval(() => {
    try {
      evaluateDueRoutines();
    } catch {
      // Keep scheduler resilient
    }
  }, 15_000);
}
