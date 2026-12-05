import { execFile } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';
import {
  type DayTraderBudgetAndRiskResult,
  evaluateDayTraderBudgetAndRisk,
  runUniversalTimeMachineSimulation,
  type TimeMachineResult,
} from '../src/lib/dayTraderQuant.ts';
import { type Candle } from '../src/lib/ictDexter.ts';

const execFileAsync = promisify(execFile);

const SKILL_ROOT = path.resolve(process.cwd(), '.agents', 'skills', 'day-trader-skill');

const EXPECTED_SKILLS = [
  'trader-analyst',
  'trader-alerts',
  'trader-broker',
  'trader-budget',
  'trader-entry',
  'trader-exit',
  'trader-news',
  'trader-pelosi',
  'trader-risk',
  'trader-scanner',
  'trader-timemachine',
] as const;

export interface DayTraderSkillStatus {
  installed: boolean;
  skillRoot: string;
  pythonAvailable: boolean;
  pythonVersion: string | null;
  skillsCount: number;
  skills: string[];
  secConfigured: boolean;
}

function sanitizeEquityTicker(raw: string): string {
  const cleaned = raw.trim().toUpperCase().replace(/^[A-Z0-9_]+:/, '');
  if (!/^[A-Z0-9.-]{1,12}$/.test(cleaned)) {
    throw new Error(`Invalid US equity ticker format: ${raw}`);
  }
  return cleaned;
}

async function runPythonJsonScript(
  relativeScriptPath: string,
  args: string[],
  timeoutMs = 15_000,
): Promise<{ ok: boolean; data?: unknown; stdout: string; stderr: string; error?: string }> {
  const scriptPath = path.join(SKILL_ROOT, relativeScriptPath);
  if (!fs.existsSync(scriptPath)) {
    return {
      ok: false,
      stdout: '',
      stderr: '',
      error: `day-trader-skill script missing at ${relativeScriptPath}`,
    };
  }
  try {
    const { stdout, stderr } = await execFileAsync('python3', [scriptPath, ...args], {
      cwd: SKILL_ROOT,
      timeout: timeoutMs,
      maxBuffer: 4 * 1024 * 1024,
      env: { ...process.env, PYTHONDONTWRITEBYTECODE: '1' },
    });
    let parsed: unknown;
    try {
      parsed = JSON.parse(stdout);
    } catch {
      parsed = undefined;
    }
    return { ok: true, data: parsed, stdout, stderr };
  } catch (err) {
    const execErr = err as { stdout?: string; stderr?: string; message?: string };
    const stdout = execErr.stdout ?? '';
    const stderr = execErr.stderr ?? '';
    let parsed: unknown;
    try {
      parsed = stdout ? JSON.parse(stdout) : undefined;
    } catch {
      parsed = undefined;
    }
    return {
      ok: Boolean(parsed),
      data: parsed,
      stdout,
      stderr,
      error: stderr.trim() || execErr.message || 'Python script execution failed.',
    };
  }
}

export async function getDayTraderSkillStatus(): Promise<DayTraderSkillStatus> {
  const installedSkills = EXPECTED_SKILLS.filter((name) =>
    fs.existsSync(path.join(SKILL_ROOT, name)),
  );
  let pythonVersion: string | null = null;
  try {
    const { stdout } = await execFileAsync('python3', ['--version'], { timeout: 4000 });
    pythonVersion = stdout.trim() || null;
  } catch {
    pythonVersion = null;
  }

  return {
    installed: fs.existsSync(SKILL_ROOT) && installedSkills.length > 0,
    skillRoot: SKILL_ROOT,
    pythonAvailable: Boolean(pythonVersion),
    pythonVersion,
    skillsCount: installedSkills.length,
    skills: [...installedSkills],
    secConfigured: Boolean(process.env.SEC_USER_AGENT?.includes('@')),
  };
}

export async function runDayTraderNewsCli(tickersRaw: string[]): Promise<{
  ok: boolean;
  tickers: string[];
  payload?: unknown;
  error?: string;
}> {
  const tickers = tickersRaw.map(sanitizeEquityTicker);
  if (tickers.length === 0) {
    return { ok: false, tickers: [], error: 'At least one ticker is required.' };
  }
  const tmpState = path.join(os.tmpdir(), `dts-news-${Date.now()}.json`);
  try {
    const res = await runPythonJsonScript('trader-news/news.py', [
      '--tickers',
      ...tickers,
      '--all',
      '--hours',
      '72',
      '--no-sec',
      '--dry-run',
      '--state',
      tmpState,
      '--json',
    ]);
    return {
      ok: Boolean(res.data) || res.ok,
      tickers,
      payload: res.data ?? { raw: res.stdout },
      ...(res.error && !res.data ? { error: res.error } : {}),
    };
  } finally {
    fs.rmSync(tmpState, { force: true });
  }
}

export async function runDayTraderFactsCli(tickerRaw: string): Promise<{
  ok: boolean;
  ticker: string;
  payload?: unknown;
  error?: string;
}> {
  const ticker = sanitizeEquityTicker(tickerRaw);
  const ua = process.env.SEC_USER_AGENT?.trim();
  if (!ua || !ua.includes('@')) {
    return {
      ok: false,
      ticker,
      error:
        'SEC_USER_AGENT ("Your Name you@example.com") is not set in environment secrets; EDGAR XBRL facts require a declared User-Agent.',
    };
  }
  const res = await runPythonJsonScript('trader-analyst/facts.py', [
    ticker,
    '--quarters',
    '4',
    '--user-agent',
    ua,
    '--json',
  ]);
  return {
    ok: Boolean(res.data) && res.ok,
    ticker,
    payload: res.data,
    ...(res.error ? { error: res.error } : {}),
  };
}

export async function runDayTraderCongressPtrCli(member = 'pelosi'): Promise<{
  ok: boolean;
  member: string;
  payload?: unknown;
  error?: string;
}> {
  const safeMember = member.replace(/[^a-zA-Z0-9\s-]/g, '').trim() || 'pelosi';
  const res = await runPythonJsonScript(
    'trader-pelosi/ptr.py',
    ['index', '--member', safeMember, '--limit', '8', '--json'],
    20_000,
  );
  return {
    ok: Boolean(res.data),
    member: safeMember,
    payload: res.data,
    ...(res.error && !res.data ? { error: res.error } : {}),
  };
}

export async function runPythonBudgetAndRiskCheck(params: {
  ticker: string;
  entry: number;
  stopLoss: number;
  takeProfit: number;
  accountBudgetUsd: number;
  maxLossPerTradeUsd: number;
}): Promise<{
  ok: boolean;
  sizing?: unknown;
  riskVerdict?: unknown;
  error?: string;
}> {
  const ticker = sanitizeEquityTicker(params.ticker);
  if (!/^[A-Z]{1,5}(?:[.-][A-Z]{1,2})?$/.test(ticker)) {
    return {
      ok: false,
      error: 'Native Python bracket checker applies strictly to US cash equities (1-5 letters).',
    };
  }

  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'dts-risk-'));
  try {
    const planPath = path.join(tmpDir, 'plan.json');
    const cfgPath = path.join(tmpDir, 'config.json');
    const ordersPath = path.join(tmpDir, 'orders.json');
    const pricesPath = path.join(tmpDir, 'prices.json');
    const riskOutPath = path.join(tmpDir, 'risk.json');

    fs.writeFileSync(
      cfgPath,
      JSON.stringify({
        budget: params.accountBudgetUsd,
        cash_buffer_pct: 10,
        max_position_pct: 75,
        max_order_usd: Math.max(4000, params.accountBudgetUsd),
        min_order_usd: 5,
        max_loss_per_trade_usd: params.maxLossPerTradeUsd,
        max_daily_loss_usd: params.maxLossPerTradeUsd * 3,
        max_trades_per_day: 3,
        max_orders_per_day: 10,
        min_reward_risk: 1.0,
        require_stop: true,
        no_entries_before: '09:45',
        no_entries_after: '15:30',
        flat_by: '15:55',
        fractional: false,
        paper: true,
      }),
    );

    fs.writeFileSync(
      planPath,
      JSON.stringify({
        symbol: ticker,
        setup: 'ICT-DexterLab',
        entry: params.entry,
        stop: params.stopLoss,
        target: params.takeProfit,
      }),
    );

    fs.writeFileSync(
      pricesPath,
      JSON.stringify({
        as_of: new Date().toISOString(),
        prices: { [ticker]: params.entry },
      }),
    );

    const sizeRes = await runPythonJsonScript('trader-budget/size.py', [
      '--plan',
      planPath,
      '--config',
      cfgPath,
      '--prices',
      pricesPath,
      '--limit',
      String(params.entry),
      '--write',
      ordersPath,
      '--json',
    ]);

    if (!fs.existsSync(ordersPath)) {
      return {
        ok: false,
        sizing: sizeRes.data,
        error: sizeRes.error || 'Position sizer refused order (0 whole shares or R:R below minimum).',
      };
    }

    const riskRes = await runPythonJsonScript('trader-risk/check.py', [
      '--orders',
      ordersPath,
      '--config',
      cfgPath,
      '--prices',
      pricesPath,
      '--now',
      '2026-10-19 10:15',
      '--out',
      riskOutPath,
      '--no-write',
      '--json',
    ]);

    return {
      ok: true,
      sizing: sizeRes.data,
      riskVerdict: riskRes.data,
    };
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
}

export function evaluateUnifiedDayTraderSuite(params: {
  candles: Candle[];
  symbol: string;
  timeframe: string;
  direction: 'BULLISH' | 'BEARISH';
  entry: number;
  stopLoss: number;
  takeProfit: number;
  accountBudgetUsd?: number;
  maxRiskPct?: number;
  replays?: number;
  precision?: number;
}): {
  timeMachine: TimeMachineResult;
  riskGate: DayTraderBudgetAndRiskResult;
  promptDigest: string;
} {
  const timeMachine = runUniversalTimeMachineSimulation({
    candles: params.candles,
    symbol: params.symbol,
    timeframe: params.timeframe,
    entry: params.entry,
    stop: params.stopLoss,
    target: params.takeProfit,
    direction: params.direction,
    replays: params.replays ?? 2000,
    barsPerPath: 24,
    seed: 19,
    precision: params.precision ?? 2,
  });

  const riskGate = evaluateDayTraderBudgetAndRisk({
    symbol: params.symbol,
    direction: params.direction,
    entry: params.entry,
    stopLoss: params.stopLoss,
    takeProfit: params.takeProfit,
    accountBudgetUsd: params.accountBudgetUsd ?? 5000,
    maxRiskPct: params.maxRiskPct ?? 1.0,
  });

  const promptDigest = [
    `DAY-TRADER-SKILL QUANT GATE (${params.symbol} @ ${params.timeframe}):`,
    timeMachine.ok
      ? `- Monte Carlo Time Machine (${timeMachine.replays} seeded replays, ${timeMachine.barsPerPath} bars/path, Seed=${timeMachine.seed}): TargetFirst=${timeMachine.targetFirstPct}% vs StopFirst=${timeMachine.stopFirstPct}% | Unresolved=${timeMachine.neitherPct}% | AvgR=${timeMachine.averageR} | TargetR=${timeMachine.targetR}:1 (Break-even need ${timeMachine.breakEvenNeedPct}%) | MedianClose=${timeMachine.medianClose} [P05=${timeMachine.p05Close}, P95=${timeMachine.p95Close}] | Verdict: ${timeMachine.verdict}`
      : `- Monte Carlo Time Machine: ${timeMachine.verdict}`,
    `- Position Sizer & Risk Firewall Verdict: ${riskGate.verdict} | Budget=$${riskGate.accountBudgetUsd} | MaxRisk=${riskGate.maxRiskPct}% ($${riskGate.maxLossPerTradeUsd}) | Units=${riskGate.recommendedUnits} ($${riskGate.notionalUsd}) | WorstCaseLoss=$${riskGate.worstCaseLossUsd} | R:R=${riskGate.rewardToRisk}:1 | Notes: ${riskGate.reasons.join(' ')}`,
  ].join('\n');

  return { timeMachine, riskGate, promptDigest };
}
