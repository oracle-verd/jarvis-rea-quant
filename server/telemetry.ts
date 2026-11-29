import os from 'node:os';
import { listRoutines } from './mark57Routines.ts';
import { listBackgroundTasks } from './mark57Tasks.ts';

export interface HostTelemetrySnapshot {
  platform: string;
  arch: string;
  cpuCount: number;
  cpuLoadPct: number;
  memUsedPct: number;
  memUsedGb: number;
  memTotalGb: number;
  uptimeSec: number;
  activeTasksCount: number;
  activeRoutinesCount: number;
  sampledAtUtc: string;
}

export function getHostTelemetry(): HostTelemetrySnapshot {
  const cpus = os.cpus();
  const cpuCount = Math.max(1, cpus.length);
  const load1m = os.loadavg()[0] ?? 0;
  const cpuLoadPct = Math.min(100, Math.max(0, Math.round((load1m / cpuCount) * 1000) / 10));

  const totalMem = os.totalmem();
  const freeMem = os.freemem();
  const usedMem = Math.max(0, totalMem - freeMem);
  const memUsedPct = totalMem > 0 ? Math.round((usedMem / totalMem) * 1000) / 10 : 0;

  const tasks = listBackgroundTasks();
  const activeTasksCount = tasks.filter((t) => t.status === 'running' || t.status === 'queued').length;
  const routines = listRoutines();
  const activeRoutinesCount = routines.filter((r) => r.enabled).length;

  return {
    platform: `${os.platform()} ${os.release()}`,
    arch: os.arch(),
    cpuCount,
    cpuLoadPct,
    memUsedPct,
    memUsedGb: Math.round((usedMem / 1024 ** 3) * 100) / 100,
    memTotalGb: Math.round((totalMem / 1024 ** 3) * 100) / 100,
    uptimeSec: Math.round(process.uptime()),
    activeTasksCount,
    activeRoutinesCount,
    sampledAtUtc: new Date().toISOString(),
  };
}
