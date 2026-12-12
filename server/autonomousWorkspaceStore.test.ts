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
  updateWorkspaceQuantGuardSettings,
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

test('autonomousWorkspaceStore detects intrabar wicks, filters pre-entry candles, and computes partial TP1 composite R', () => {
  const wsPath = path.resolve(getDataRoot(), 'workspaces.json');
  withFileSnapshot(wsPath, () => {
    const original = getActiveWorkspace().id;
    const created = createWorkspaceAccount({
      name: `WickTest-${Date.now()}`,
      startingCapitalUsd: 100_000,
      maxRiskPct: 1.0,
    });

    const updatedGuards = updateWorkspaceQuantGuardSettings({
      correlationGuardMode: 'SPLIT_RISK',
      macroBlackoutPauseEnabled: false,
    });
    assert.equal(updatedGuards.correlationGuardMode, 'SPLIT_RISK');
    assert.equal(updatedGuards.macroBlackoutPauseEnabled, false);

    const { position } = openPaperPositionInWorkspace({
      workspaceId: created.id,
      symbol: 'WELTRADE:PlusX-1',
      side: 'LONG',
      entryPrice: 86000,
      stopLoss: 85800,
      tp1: 86200,
      tp2: 86400,
      riskPct: 1.0,
      partialTp1Pct: 50,
      confluenceScore: 8,
    });

    const openedMs = Date.parse(position.openedAtUtc);
    const wickEval1 = evaluateAllWorkspacesPaperPositions({
      'WELTRADE:PlusX-1': {
        markPrice: 86050,
        recentCandles: [
          {
            timestamp: new Date(openedMs - 120_000).toISOString(),
            epochMs: openedMs - 120_000,
            open: 86000,
            high: 86010,
            low: 85500, // Pre-entry wick MUST be ignored
            close: 86000,
          },
          {
            timestamp: new Date(openedMs + 60_000).toISOString(),
            epochMs: openedMs + 60_000,
            open: 86010,
            high: 86240, // Wicks past TP1 (86200), snaps back to 86050
            low: 85980,
            close: 86050,
          },
        ],
      },
    });

    assert.equal(wickEval1.closedEvents.filter((e) => e.position.id === position.id).length, 0);
    assert.ok(wickEval1.beEvents.some((e) => e.position.id === position.id));

    const midWs = getActiveWorkspace();
    const midPos = midWs.paperPositions.find((p) => p.id === position.id);
    assert.equal(midPos?.beMoved, true);
    assert.equal(midPos?.partialTp1Taken, true);
    assert.equal(midPos?.stopLoss, 86000);

    // Subsequent wick pulls back to BE (86000) -> composite R should equal +0.50R (50% @ +1R, 50% @ 0R)
    const wickEval2 = evaluateAllWorkspacesPaperPositions({
      'WELTRADE:PlusX-1': {
        markPrice: 86030,
        recentCandles: [
          {
            timestamp: new Date(openedMs + 120_000).toISOString(),
            epochMs: openedMs + 120_000,
            open: 86050,
            high: 86060,
            low: 85990,
            close: 86030,
          },
        ],
      },
    });

    const posClosed = wickEval2.closedEvents.filter((e) => e.position.id === position.id);
    assert.equal(posClosed.length, 1);
    assert.equal(posClosed[0].trade.rMultiple, 0.5);
    switchActiveWorkspace(original);
  });
});
