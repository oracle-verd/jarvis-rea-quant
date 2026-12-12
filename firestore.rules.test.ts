import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';

const rulesText = fs.readFileSync(path.resolve(process.cwd(), 'firestore.rules'), 'utf8');
const blueprint = JSON.parse(fs.readFileSync(path.resolve(process.cwd(), 'firebase-blueprint.json'), 'utf8'));

test('firestore.rules enforces global deny-all and verified email ownership isolation', () => {
  assert.match(rulesText, /rules_version\s*=\s*'2'/);
  assert.match(rulesText, /match\s*\/\{document=\*\*\}\s*\{\s*allow read, write:\s*if false;/);
  assert.match(rulesText, /request\.auth\.token\.email_verified\s*==\s*true/);
  assert.match(rulesText, /request\.auth\.uid\s*==\s*userId/);
  assert.match(rulesText, /allow list:\s*if false;/);
});

test('firestore.rules locks immutable keys, server timestamps, and subcollection schemas matching firebase-blueprint.json', () => {
  assert.ok(blueprint.firestore['/users/{userId}']);
  assert.ok(blueprint.firestore['/users/{userId}/vaultShards/{shardId}']);
  assert.ok(blueprint.firestore['/users/{userId}/trades/{tradeId}']);
  assert.ok(blueprint.firestore['/users/{userId}/paperPositions/{positionId}']);
  assert.ok(blueprint.firestore['/users/{userId}/dossiers/{symbolKey}']);

  assert.match(rulesText, /isValidUserVaultProfile\(incoming\(\),\s*userId\)/);
  assert.match(rulesText, /isValidVaultShard\(incoming\(\),\s*userId\)/);
  assert.match(rulesText, /isValidVaultTradeRecord\(incoming\(\),\s*userId\)/);
  assert.match(rulesText, /isValidVaultPaperPositionRecord\(incoming\(\),\s*userId\)/);
  assert.match(rulesText, /isValidVaultDossierRecord\(incoming\(\),\s*userId\)/);

  assert.match(rulesText, /incoming\(\)\.ownerId\s*==\s*existing\(\)\.ownerId/);
  assert.match(rulesText, /incoming\(\)\.createdAt\s*==\s*existing\(\)\.createdAt/);
  assert.match(rulesText, /incoming\(\)\.updatedAt\s*==\s*request\.time/);
  assert.match(rulesText, /shardId in \['workspaces', 'dossiers', 'hub'\]/);
  assert.match(rulesText, /\(resource == null \|\| existing\(\)\.ownerId == request\.auth\.uid\)/);
  assert.match(rulesText, /data\.payloadVersion <= 999999999999/);
  assert.match(rulesText, /allow list:\s*if isValidId\(userId\)\s*&& isOwner\(userId\)\s*&& resource\.data\.ownerId == request\.auth\.uid;/);
});
