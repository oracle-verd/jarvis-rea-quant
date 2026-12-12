import WebSocket from 'ws';
import type { BrokerAdapterId, BrokerPermissionGuard } from './autonomousWorkspaceStore.ts';
import { broadcastHudEvent } from './liveStreamBus.ts';
import { normalizeTradingViewSymbol } from '../src/lib/ictDexter.ts';

export interface LiveBrokerOrderRequest {
  adapter: BrokerAdapterId;
  brokerGuard: BrokerPermissionGuard;
  cooldownLocked: boolean;
  maxRiskPct: number;
  operatorConfirmed: boolean;
  symbol: string;
  side: 'LONG' | 'SHORT';
  entryPrice: number;
  stopLoss: number;
  tp1: number;
  tp2: number;
  units: number;
  riskPct: number;
  riskUsd: number;
  rationale?: string;
}

export interface BrokerExecutionReceipt {
  adapter: BrokerAdapterId;
  mode: 'LIVE' | 'PAPER';
  status: 'FILLED' | 'REJECTED' | 'PAPER_ONLY';
  executedLive: boolean;
  externalOrderId?: string;
  mappedSymbol?: string;
  detail: string;
  executedAtUtc: string;
}

export function hasDerivTradeOnlyScope(scopes: string[]): { ok: boolean; reason?: string } {
  const lower = scopes.map((s) => s.toLowerCase());
  if (lower.includes('payments') || lower.includes('admin')) {
    return {
      ok: false,
      reason: 'DERIV_API_TOKEN contains prohibited "payments" or "admin" scope. Non-custodial guardrail requires read+trade only.',
    };
  }
  if (!lower.includes('trade')) {
    return {
      ok: false,
      reason: 'DERIV_API_TOKEN is missing required "trade" scope.',
    };
  }
  return { ok: true };
}

export function resolveDerivExecutionSymbol(rawSymbol: string): string {
  const norm = normalizeTradingViewSymbol(rawSymbol).toUpperCase();
  const suffix = norm.includes(':') ? norm.split(':')[1] : norm;
  const known: Record<string, string> = {
    VOLATILITY_75_INDEX: 'R_75',
    VOLATILITY_75_1S_INDEX: '1HZ75V',
    VOLATILITY_100_INDEX: 'R_100',
    VOLATILITY_100_1S_INDEX: '1HZ100V',
    VOLATILITY_50_INDEX: 'R_50',
    VOLATILITY_25_INDEX: 'R_25',
    VOLATILITY_10_INDEX: 'R_10',
    CRASH_1000_INDEX: 'CRASH1000',
    CRASH_500_INDEX: 'CRASH500',
    BOOM_1000_INDEX: 'BOOM1000',
    BOOM_500_INDEX: 'BOOM500',
  };
  if (known[suffix]) return known[suffix];
  return suffix.replace(/[^A-Z0-9_]/g, '');
}

export function resolveMetaApiSymbol(rawSymbol: string): string {
  const trimmed = rawSymbol.trim();
  if (trimmed.includes(':')) {
    return trimmed.split(':')[1];
  }
  return trimmed;
}

export function validateLiveBrokerOrderGuardrails(req: LiveBrokerOrderRequest): {
  allowed: boolean;
  reason?: string;
} {
  if (req.adapter === 'PAPER_ONLY' || req.brokerGuard.lockedToPaperOnly) {
    return {
      allowed: false,
      reason: 'Workspace is locked to Paper-Only mode.',
    };
  }
  if (!req.brokerGuard.orderRoutingEnabled) {
    return {
      allowed: false,
      reason: 'External order routing is paused in Broker Guardrails.',
    };
  }
  if (!req.brokerGuard.withdrawalsBlocked) {
    return {
      allowed: false,
      reason: 'Non-custodial invariant requires withdrawalsBlocked === true.',
    };
  }
  if (req.cooldownLocked) {
    return {
      allowed: false,
      reason: 'Daily loss cooldown lock is active — live routing blocked.',
    };
  }
  if (!req.operatorConfirmed) {
    return {
      allowed: false,
      reason: 'Explicit operator confirmation checkbox is required for live broker execution.',
    };
  }
  if (
    !Number.isFinite(req.entryPrice) ||
    !Number.isFinite(req.stopLoss) ||
    req.entryPrice <= 0 ||
    req.stopLoss <= 0
  ) {
    return {
      allowed: false,
      reason: 'Mandatory hard Stop Loss (> 0) and Entry Price are required.',
    };
  }
  if (req.side === 'LONG' && req.stopLoss >= req.entryPrice) {
    return {
      allowed: false,
      reason: `LONG hard Stop Loss (${req.stopLoss}) must sit below Entry (${req.entryPrice}).`,
    };
  }
  if (req.side === 'SHORT' && req.stopLoss <= req.entryPrice) {
    return {
      allowed: false,
      reason: `SHORT hard Stop Loss (${req.stopLoss}) must sit above Entry (${req.entryPrice}).`,
    };
  }
  const effectiveCap = Math.min(1.0, req.maxRiskPct || 1.0, req.brokerGuard.maxRiskPct || 1.0);
  if (!Number.isFinite(req.riskPct) || req.riskPct <= 0 || req.riskPct > effectiveCap + 0.001) {
    return {
      allowed: false,
      reason: `Order risk (${req.riskPct}%) exceeds workspace hard cap (${effectiveCap.toFixed(2)}%).`,
    };
  }
  return { allowed: true };
}

async function executeDerivMultiplierOrder(req: LiveBrokerOrderRequest): Promise<BrokerExecutionReceipt> {
  const token = process.env.DERIV_API_TOKEN?.trim() ?? '';
  if (!token) {
    return {
      adapter: 'DERIV_WS',
      mode: 'PAPER',
      status: 'REJECTED',
      executedLive: false,
      detail: 'DERIV_API_TOKEN is not configured on the server.',
      executedAtUtc: new Date().toISOString(),
    };
  }

  const appId = process.env.DERIV_APP_ID?.trim() || '1089';
  const derivSymbol = resolveDerivExecutionSymbol(req.symbol);
  const contractType = req.side === 'LONG' ? 'MULTUP' : 'MULTDOWN';
  const stakeAmount = Math.max(1, Number(Math.min(Math.max(1, req.riskUsd), 5000).toFixed(2)));
  const multiplier = 25;

  const stopPct = Math.abs(req.entryPrice - req.stopLoss) / Math.max(req.entryPrice, 1e-8);
  const stopLossAmount = Math.max(0.5, Number((stakeAmount * Math.min(0.95, stopPct * multiplier)).toFixed(2)));
  const tpDist = Number.isFinite(req.tp2) && req.tp2 > 0 ? Math.abs(req.tp2 - req.entryPrice) : Math.abs(req.entryPrice - req.stopLoss) * 2;
  const tpPct = tpDist / Math.max(req.entryPrice, 1e-8);
  const takeProfitAmount = Math.max(1, Number((stakeAmount * Math.min(5, tpPct * multiplier)).toFixed(2)));

  return new Promise<BrokerExecutionReceipt>((resolve) => {
    const ws = new WebSocket(`wss://ws.derivws.com/websockets/v3?app_id=${encodeURIComponent(appId)}`);
    let settled = false;
    const finish = (receipt: BrokerExecutionReceipt) => {
      if (settled) return;
      settled = true;
      clearTimeout(timeout);
      try {
        ws.close();
      } catch {
        // Ignore close error
      }
      resolve(receipt);
    };

    const timeout = setTimeout(() => {
      finish({
        adapter: 'DERIV_WS',
        mode: 'PAPER',
        status: 'REJECTED',
        executedLive: false,
        mappedSymbol: derivSymbol,
        detail: 'Deriv WS execution timed out after 12s.',
        executedAtUtc: new Date().toISOString(),
      });
    }, 12_000);

    ws.on('open', () => {
      ws.send(JSON.stringify({ authorize: token, req_id: 1 }));
    });

    ws.on('message', (raw) => {
      try {
        const msg = JSON.parse(String(raw)) as {
          req_id?: number;
          msg_type?: string;
          error?: { message?: string; code?: string };
          authorize?: { scopes?: string[]; loginid?: string };
          buy?: { contract_id?: number | string; longcode?: string; buy_price?: number };
        };

        if (msg.error) {
          finish({
            adapter: 'DERIV_WS',
            mode: 'PAPER',
            status: 'REJECTED',
            executedLive: false,
            mappedSymbol: derivSymbol,
            detail: `Deriv API error (${msg.error.code ?? 'ERR'}): ${msg.error.message ?? 'Order rejected.'}`,
            executedAtUtc: new Date().toISOString(),
          });
          return;
        }

        if (msg.msg_type === 'authorize' && msg.authorize) {
          const scopeCheck = hasDerivTradeOnlyScope(msg.authorize.scopes ?? []);
          if (!scopeCheck.ok) {
            finish({
              adapter: 'DERIV_WS',
              mode: 'PAPER',
              status: 'REJECTED',
              executedLive: false,
              mappedSymbol: derivSymbol,
              detail: scopeCheck.reason ?? 'Token scope check failed.',
              executedAtUtc: new Date().toISOString(),
            });
            return;
          }

          ws.send(
            JSON.stringify({
              buy: 1,
              price: stakeAmount,
              parameters: {
                amount: stakeAmount,
                basis: 'stake',
                contract_type: contractType,
                currency: 'USD',
                multiplier,
                symbol: derivSymbol,
                limit_order: {
                  stop_loss: stopLossAmount,
                  take_profit: takeProfitAmount,
                },
              },
              req_id: 2,
            }),
          );
          return;
        }

        if (msg.msg_type === 'buy' && msg.buy) {
          const contractId = String(msg.buy.contract_id ?? '');
          finish({
            adapter: 'DERIV_WS',
            mode: 'LIVE',
            status: 'FILLED',
            executedLive: true,
            externalOrderId: contractId,
            mappedSymbol: derivSymbol,
            detail: `Deriv ${contractType} (${derivSymbol}) #${contractId} | SL $${stopLossAmount} / TP $${takeProfitAmount}`,
            executedAtUtc: new Date().toISOString(),
          });
        }
      } catch (err) {
        finish({
          adapter: 'DERIV_WS',
          mode: 'PAPER',
          status: 'REJECTED',
          executedLive: false,
          mappedSymbol: derivSymbol,
          detail: err instanceof Error ? err.message : 'Malformed Deriv response.',
          executedAtUtc: new Date().toISOString(),
        });
      }
    });

    ws.on('error', (err) => {
      finish({
        adapter: 'DERIV_WS',
        mode: 'PAPER',
        status: 'REJECTED',
        executedLive: false,
        mappedSymbol: derivSymbol,
        detail: `Deriv WS error: ${err.message}`,
        executedAtUtc: new Date().toISOString(),
      });
    });
  });
}

async function executeMetaApiMt5Order(req: LiveBrokerOrderRequest): Promise<BrokerExecutionReceipt> {
  const token = process.env.METAAPI_TOKEN?.trim() ?? '';
  const accountId = process.env.METAAPI_ACCOUNT_ID?.trim() ?? '';
  const baseUrl =
    process.env.METAAPI_BASE_URL?.trim() || 'https://mt-client-api-v1.agiliumtrade.agiliumtrade.ai';

  if (!token || !accountId) {
    return {
      adapter: 'METAAPI_MT5',
      mode: 'PAPER',
      status: 'REJECTED',
      executedLive: false,
      detail: 'METAAPI_TOKEN and METAAPI_ACCOUNT_ID are required server-side for live MT5 bridge execution.',
      executedAtUtc: new Date().toISOString(),
    };
  }

  const mt5Symbol = resolveMetaApiSymbol(req.symbol);
  const actionType = req.side === 'LONG' ? 'ORDER_TYPE_BUY' : 'ORDER_TYPE_SELL';
  const volume = Math.max(0.01, Math.min(10, Number(req.units.toFixed(2)) || 0.01));
  const url = `${baseUrl.replace(/\/+$/, '')}/users/current/accounts/${encodeURIComponent(accountId)}/trade`;

  const resp = await fetch(url, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'auth-token': token,
    },
    body: JSON.stringify({
      actionType,
      symbol: mt5Symbol,
      volume,
      stopLoss: req.stopLoss,
      takeProfit: Number.isFinite(req.tp2) && req.tp2 > 0 ? req.tp2 : req.tp1,
      comment: `JARVIS_ICT_${req.side}`.slice(0, 31),
    }),
    signal: AbortSignal.timeout(12_000),
  });

  const payload = (await resp.json().catch(() => ({}))) as {
    orderId?: string | number;
    positionId?: string | number;
    message?: string;
    stringCode?: string;
  };

  if (!resp.ok) {
    return {
      adapter: 'METAAPI_MT5',
      mode: 'PAPER',
      status: 'REJECTED',
      executedLive: false,
      mappedSymbol: mt5Symbol,
      detail: `MetaApi MT5 rejected (${resp.status}): ${payload.message ?? payload.stringCode ?? 'Trade bridge failure.'}`,
      executedAtUtc: new Date().toISOString(),
    };
  }

  const orderId = String(payload.orderId ?? payload.positionId ?? 'MT5_OK');
  return {
    adapter: 'METAAPI_MT5',
    mode: 'LIVE',
    status: 'FILLED',
    executedLive: true,
    externalOrderId: orderId,
    mappedSymbol: mt5Symbol,
    detail: `MetaApi ${actionType} ${mt5Symbol} ${volume} lots #${orderId} | SL ${req.stopLoss}`,
    executedAtUtc: new Date().toISOString(),
  };
}

export async function routeGuardedBrokerOrder(
  req: LiveBrokerOrderRequest,
): Promise<BrokerExecutionReceipt> {
  const guard = validateLiveBrokerOrderGuardrails(req);
  if (!guard.allowed) {
    const receipt: BrokerExecutionReceipt = {
      adapter: req.adapter,
      mode: 'PAPER',
      status: 'REJECTED',
      executedLive: false,
      detail: guard.reason ?? 'Guarded broker execution denied.',
      executedAtUtc: new Date().toISOString(),
    };
    broadcastHudEvent('broker:execution', {
      adapter: req.adapter,
      mode: receipt.mode,
      symbol: req.symbol,
      side: req.side,
      status: receipt.status,
      detail: receipt.detail,
      timestampUtc: receipt.executedAtUtc,
    });
    return receipt;
  }

  let receipt: BrokerExecutionReceipt;
  if (req.adapter === 'DERIV_WS') {
    receipt = await executeDerivMultiplierOrder(req);
  } else if (req.adapter === 'METAAPI_MT5') {
    receipt = await executeMetaApiMt5Order(req);
  } else {
    receipt = {
      adapter: req.adapter,
      mode: 'PAPER',
      status: 'REJECTED',
      executedLive: false,
      detail: `Live bridge driver for ${req.adapter} is not enabled; paper execution preserved.`,
      executedAtUtc: new Date().toISOString(),
    };
  }

  broadcastHudEvent('broker:execution', {
    adapter: receipt.adapter,
    mode: receipt.mode,
    symbol: req.symbol,
    side: req.side,
    externalOrderId: receipt.externalOrderId,
    status: receipt.status,
    detail: receipt.detail,
    timestampUtc: receipt.executedAtUtc,
  });

  return receipt;
}
