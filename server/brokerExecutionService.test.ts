import assert from 'node:assert/strict';
import test from 'node:test';
import {
  hasDerivTradeOnlyScope,
  resolveDerivExecutionSymbol,
  resolveMetaApiSymbol,
  validateLiveBrokerOrderGuardrails,
} from './brokerExecutionService.ts';

const baseGuard = {
  adapter: 'DERIV_WS' as const,
  lockedToPaperOnly: false,
  orderRoutingEnabled: true,
  withdrawalsBlocked: true as const,
  maxRiskPct: 1.0,
  lastRevokedAtUtc: null,
};

const baseOrder = {
  adapter: 'DERIV_WS' as const,
  brokerGuard: baseGuard,
  cooldownLocked: false,
  maxRiskPct: 1.0,
  operatorConfirmed: true,
  symbol: 'DERIV:VOLATILITY_75_INDEX',
  side: 'LONG' as const,
  entryPrice: 42000,
  stopLoss: 41800,
  tp1: 42400,
  tp2: 42800,
  units: 0.25,
  riskPct: 1.0,
  riskUsd: 500,
};

test('validateLiveBrokerOrderGuardrails blocks Paper-Only lock, paused routing, cooldown, unconfirmed, and missing SL', () => {
  assert.equal(
    validateLiveBrokerOrderGuardrails({
      ...baseOrder,
      brokerGuard: { ...baseGuard, lockedToPaperOnly: true },
    }).allowed,
    false,
  );
  assert.equal(
    validateLiveBrokerOrderGuardrails({
      ...baseOrder,
      brokerGuard: { ...baseGuard, orderRoutingEnabled: false },
    }).allowed,
    false,
  );
  assert.equal(
    validateLiveBrokerOrderGuardrails({
      ...baseOrder,
      cooldownLocked: true,
    }).allowed,
    false,
  );
  assert.equal(
    validateLiveBrokerOrderGuardrails({
      ...baseOrder,
      operatorConfirmed: false,
    }).allowed,
    false,
  );
  assert.equal(
    validateLiveBrokerOrderGuardrails({
      ...baseOrder,
      stopLoss: 0,
    }).allowed,
    false,
  );
  // Inverted SL direction check
  assert.equal(
    validateLiveBrokerOrderGuardrails({
      ...baseOrder,
      side: 'LONG',
      stopLoss: 42100,
    }).allowed,
    false,
  );
  // Over risk cap
  assert.equal(
    validateLiveBrokerOrderGuardrails({
      ...baseOrder,
      riskPct: 1.5,
    }).allowed,
    false,
  );
  assert.equal(validateLiveBrokerOrderGuardrails(baseOrder).allowed, true);
});

test('hasDerivTradeOnlyScope rejects payments/admin tokens and requires trade scope', () => {
  assert.equal(hasDerivTradeOnlyScope(['read', 'trade']).ok, true);
  assert.equal(hasDerivTradeOnlyScope(['read', 'trade', 'payments']).ok, false);
  assert.equal(hasDerivTradeOnlyScope(['read', 'admin']).ok, false);
  assert.equal(hasDerivTradeOnlyScope(['read']).ok, false);
});

test('symbol mappers translate Deriv and Weltrade/FX symbols cleanly', () => {
  assert.equal(resolveDerivExecutionSymbol('DERIV:VOLATILITY_75_INDEX'), 'R_75');
  assert.equal(resolveDerivExecutionSymbol('DERIV:VOLATILITY_75_1S_INDEX'), '1HZ75V');
  assert.equal(resolveMetaApiSymbol('WELTRADE:PlusX-1'), 'PlusX-1');
  assert.equal(resolveMetaApiSymbol('FX:EURUSD'), 'EURUSD');
});
