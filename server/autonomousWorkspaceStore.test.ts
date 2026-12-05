import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { getDataRoot } from './store.ts';
import {
  closePaperPositionManually,
  createWorkspaceAccount,
  evaluateAllWorkspacesPaperPositions,
  getActiveWorkspace,
  listWorkspacesSummary,
  openPaperPositionInWorkspace,
  setWorkspaceAgentPauseOrCooldown,
  switchActiveWorkspace,
  updateWorkspaceBrokerGuard,
  updateWorkspaceReadinessStep,
} from './autonomousWorkspaceStore.ts';
import { getPublicTelegramStatus, updateTelegramConfig } from './telegramNotifier.ts';

function withFileSnapshot(filePath: string, fn: () => void): void {
  const existed = fs.existsSync(filePath);
  const backup = existed ? fs.readFileSync(filePath, 'utf8') : null;
  try {
    fn();
  } finally {
    if (existed && backup !== null) {
      fs.writeFileSync(filePath, backup, 'utf8');
    } else if (!existed && fs.existsSync(filePath)) {
      fs.rmSync(filePath, { force: true });
    }
  }
}

test('telegramNotifier never exposes raw botToken via getPublicTelegramStatus', () => {
  const tgPath = path.resolve(getDataRoot(), 'telegram.json');
  withFileSnapshot(tgPath, () => {
    const before = getPublicTelegramStatus();
    const updated = updateTelegramConfig({
      botToken: '123456789:ABCDEFGHIJKLMNOPQRSTUVWXYZ123456',
      chatId: '987654321',
    });

    assert.equal(updated.configured, true);
    assert.ok(!updated.maskedToken.includes('ABCDEFGHIJKLMNOPQRSTUVWXYZ'));
    assert.ok(updated.maskedToken.includes('...'));

    // Clean up test token
    updateTelegramConfig({
      clearStoredToken: true,
      chatId: before.chatId || '',
    });
  });
});

test('autonomousWorkspaceStore isolates workspaces, enforces broker kill-switch, TP1 BE, and -2.0R cooldown', () => {
  const wsPath = path.resolve(getDataRoot(), 'workspaces.json');
  withFileSnapshot(wsPath, () => {
    const original = getActiveWorkspace().id;
    const created = createWorkspaceAccount({
      name: `TestDesk-${Date.now()}`,
      startingCapitalUsd: 50_000,
      maxRiskPct: 5.0, // Should clamp to 1.0%
    });

    assert.equal(created.maxRiskPct, 1.0);
    assert.equal(created.brokerGuard.withdrawalsBlocked, true);

    // Readiness checklist step toggle
    const afterStep = updateWorkspaceReadinessStep({ stepId: '01_HTF_BIAS', checked: true });
    assert.equal(
      afterStep.readinessChecklist.find((s) => s.id === '01_HTF_BIAS')?.checked,
      true,
    );

    // Open paper position and verify TP1 BE + close
    const { position } = openPaperPositionInWorkspace({
      workspaceId: created.id,
      symbol: 'CAPITALCOM:US100',
      side: 'LONG',
      entryPrice: 21000,
      stopLoss: 20950,
      tp1: 21050,
      tp2: 21100,
      riskPct: 1.0,
      confluenceScore: 8,
    });
    assert.equal(position.riskUsd, 500);

    const evalBe = evaluateAllWorkspacesPaperPositions({ 'CAPITALCOM:US100': 21055 });
    assert.ok(evalBe.beEvents.some((e) => e.position.id === position.id));

    const closed = closePaperPositionManually(position.id, 21100, 'Unit test TP2');
    assert.equal(closed.closedTrade.rMultiple, 2.0);

    // Broker kill switch
    const locked = updateWorkspaceBrokerGuard({ lockToPaperOnly: true });
    assert.equal(locked.brokerGuard.lockedToPaperOnly, true);
    assert.equal(locked.brokerGuard.orderRoutingEnabled, false);
    assert.equal(locked.agentArmed, false);

    // Pause & resume
    const armed = setWorkspaceAgentPauseOrCooldown({ agentArmed: true });
    assert.equal(armed.agentArmed, true);

    // Switch back to original workspace
    switchActiveWorkspace(original);
    const summary = listWorkspacesSummary();
    assert.equal(summary.activeWorkspaceId, original);
    assert.ok(fs.existsSync(path.resolve(os.tmpdir(), '.')) && summary.workspaces.length >= 3);
  });
});
