import { execFile } from 'node:child_process';
import { promisify } from 'node:util';

const execFileAsync = promisify(execFile);

const BLOCKED_PYTHON_PATTERNS: Array<{ pattern: RegExp; reason: string }> = [
  { pattern: /\bimport\s+(os|subprocess|sys|socket|shutil|ctypes|pty|http|urllib|requests|pathlib|importlib)\b/i, reason: 'Restricted module import in sandboxed interpreter' },
  { pattern: /\bfrom\s+(os|subprocess|sys|socket|shutil|ctypes|pty|http|urllib|requests|pathlib|importlib)\b/i, reason: 'Restricted module import in sandboxed interpreter' },
  { pattern: /__(import|builtins|subclasses|globals|class|mro|bases)__/i, reason: 'Dunder reflection access is disallowed in sandboxed interpreter' },
  { pattern: /\b(open|exec|eval|compile|breakpoint|input)\s*\(/i, reason: 'Arbitrary file I/O or dynamic eval is disallowed in sandboxed interpreter' },
];

export interface PythonInterpreterResult {
  ok: boolean;
  stdout: string;
  stderr: string;
  parsedJson: unknown | null;
  error?: string;
}

export function validateSandboxedPythonCode(code: string): { ok: boolean; reason?: string } {
  const trimmed = code.trim();
  if (!trimmed) {
    return { ok: false, reason: 'Python code cannot be empty.' };
  }
  if (trimmed.length > 6000) {
    return { ok: false, reason: 'Python snippet exceeds 6000 character sandbox limit.' };
  }
  for (const rule of BLOCKED_PYTHON_PATTERNS) {
    if (rule.pattern.test(trimmed)) {
      return { ok: false, reason: rule.reason };
    }
  }
  return { ok: true };
}

export async function runSandboxedPython(params: {
  code: string;
  contextData?: Record<string, unknown>;
  timeoutMs?: number;
}): Promise<PythonInterpreterResult> {
  const check = validateSandboxedPythonCode(params.code);
  if (!check.ok) {
    return {
      ok: false,
      stdout: '',
      stderr: '',
      parsedJson: null,
      error: check.reason,
    };
  }

  const contextJson = JSON.stringify(params.contextData ?? {});
  const bootstrap = [
    'import json, math, statistics',
    `CONTEXT = json.loads(${JSON.stringify(contextJson)})`,
    'def emit(obj):',
    '    print(json.dumps(obj))',
    '',
    params.code,
  ].join('\n');

  try {
    const { stdout, stderr } = await execFileAsync('python3', ['-I', '-c', bootstrap], {
      timeout: Math.min(8000, Math.max(1000, params.timeoutMs ?? 4500)),
      maxBuffer: 256 * 1024,
      env: {
        PATH: process.env.PATH ?? '/usr/bin:/bin',
        PYTHONIOENCODING: 'utf-8',
      },
    });
    const out = (stdout ?? '').trim();
    let parsedJson: unknown | null = null;
    if (out) {
      const lines = out.split(/\r?\n/).filter(Boolean);
      const lastLine = lines[lines.length - 1];
      try {
        parsedJson = JSON.parse(out);
      } catch {
        try {
          parsedJson = JSON.parse(lastLine);
        } catch {
          parsedJson = null;
        }
      }
    }
    return {
      ok: true,
      stdout: out.slice(0, 4000),
      stderr: (stderr ?? '').trim().slice(0, 1000),
      parsedJson,
    };
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Python interpreter failed.';
    return {
      ok: false,
      stdout: '',
      stderr: message,
      parsedJson: null,
      error: message,
    };
  }
}
