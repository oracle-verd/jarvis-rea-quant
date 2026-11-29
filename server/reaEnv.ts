import fs from 'node:fs';
import path from 'node:path';

export interface ReaInstalledToolInfo {
  id: string;
  available: boolean;
  path: string | null;
  detail: string;
}

export function resolveInstalledToolPaths(): ReaInstalledToolInfo[] {
  const wakaruCandidate = path.resolve(process.cwd(), 'node_modules', '@wakaru', 'cli', 'bin', 'wakaru');
  const wakaruExists = fs.existsSync(wakaruCandidate);

  const objdumpCandidate = '/usr/bin/objdump';
  const objdumpExists = fs.existsSync(objdumpCandidate);

  const prlimitCandidate = '/usr/bin/prlimit';
  const prlimitExists = fs.existsSync(prlimitCandidate);

  return [
    {
      id: 'wakaru',
      available: wakaruExists,
      path: wakaruExists ? wakaruCandidate : null,
      detail: wakaruExists ? 'Wakaru 1.17.0 (JS source recovery ready)' : 'Not installed',
    },
    {
      id: 'objdump',
      available: objdumpExists,
      path: objdumpExists ? objdumpCandidate : null,
      detail: objdumpExists ? 'GNU objdump available' : 'Not installed',
    },
    {
      id: 'prlimit',
      available: prlimitExists,
      path: prlimitExists ? prlimitCandidate : null,
      detail: prlimitExists ? 'util-linux prlimit available' : 'Not installed',
    },
  ];
}

export function getReaRuntimeEnv(): NodeJS.ProcessEnv {
  const env: NodeJS.ProcessEnv = { ...process.env };
  const tools = resolveInstalledToolPaths();
  const wakaru = tools.find((t) => t.id === 'wakaru');
  const objdump = tools.find((t) => t.id === 'objdump');
  const prlimit = tools.find((t) => t.id === 'prlimit');

  if (!env.REA_WAKARU_COMMAND && wakaru?.available && wakaru.path) {
    env.REA_WAKARU_COMMAND = wakaru.path;
  }
  if (!env.REA_OBJDUMP_COMMAND && objdump?.available && objdump.path) {
    env.REA_OBJDUMP_COMMAND = objdump.path;
  }
  if (!env.REA_JAVASCRIPT_PRLIMIT_COMMAND && prlimit?.available && prlimit.path) {
    env.REA_JAVASCRIPT_PRLIMIT_COMMAND = prlimit.path;
  }
  return env;
}
