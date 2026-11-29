import test from 'node:test';
import assert from 'node:assert/strict';
import {
  extractReaDirective,
  isPrivateOrReservedIp,
  parseTargetSpecifier,
  validateExternalHttpUrl,
  validateRebuiltAppId,
} from './targetSecurity.ts';

test('isPrivateOrReservedIp blocks loopback, RFC1918, metadata, and IPv6 local addresses', () => {
  assert.equal(isPrivateOrReservedIp('127.0.0.1'), true);
  assert.equal(isPrivateOrReservedIp('10.0.0.5'), true);
  assert.equal(isPrivateOrReservedIp('172.16.4.1'), true);
  assert.equal(isPrivateOrReservedIp('192.168.1.10'), true);
  assert.equal(isPrivateOrReservedIp('169.254.169.254'), true);
  assert.equal(isPrivateOrReservedIp('::1'), true);
  assert.equal(isPrivateOrReservedIp('::ffff:127.0.0.1'), true);
  assert.equal(isPrivateOrReservedIp('fe80::1'), true);
  assert.equal(isPrivateOrReservedIp('93.184.216.34'), false);
  assert.equal(isPrivateOrReservedIp('8.8.8.8'), false);
});

test('validateExternalHttpUrl rejects file protocol, localhost, and credentials', () => {
  assert.throws(() => validateExternalHttpUrl('file:///etc/passwd'), /protocol/i);
  assert.throws(() => validateExternalHttpUrl('http://localhost:3000/api'), /internal/i);
  assert.throws(() => validateExternalHttpUrl('http://169.254.169.254/latest/meta-data'), /private|loopback/i);
  assert.throws(() => validateExternalHttpUrl('https://user:pass@example.com'), /credentials/i);
  const ok = validateExternalHttpUrl('https://example.com/app');
  assert.equal(ok.hostname, 'example.com');
});

test('parseTargetSpecifier classifies URL, GitHub, npm, and concept specs accurately', () => {
  assert.equal(parseTargetSpecifier('https://news.ycombinator.com').kind, 'url');
  assert.equal(parseTargetSpecifier('example.com').kind, 'url');

  const gh = parseTargetSpecifier('github:morluto/rea');
  assert.equal(gh.kind, 'github');
  assert.equal(gh.owner, 'morluto');
  assert.equal(gh.repo, 'rea');

  const ghUrl = parseTargetSpecifier('https://github.com/morluto/rea');
  assert.equal(ghUrl.kind, 'github');
  assert.equal(ghUrl.repo, 'rea');

  const npmPkg = parseTargetSpecifier('npm:zod');
  assert.equal(npmPkg.kind, 'npm');
  assert.equal(npmPkg.packageName, 'zod');

  const concept = parseTargetSpecifier('Pomodoro Focus Timer with Sound Alerts');
  assert.equal(concept.kind, 'concept');

  assert.throws(() => parseTargetSpecifier('file:///etc/passwd'), /protocol/i);
  assert.throws(() => parseTargetSpecifier('ftp://example.com/app.zip'), /protocol/i);
});

test('validateRebuiltAppId prevents path traversal in /apps/:appId', () => {
  assert.equal(validateRebuiltAppId('app_pomodoro-123'), 'app_pomodoro-123');
  assert.throws(() => validateRebuiltAppId('../secret'), /Invalid/);
  assert.throws(() => validateRebuiltAppId('a/b'), /Invalid/);
});

test('extractReaDirective recognizes natural-language RE target requests and ignores normal chat', () => {
  const urlDir = extractReaDirective('rea https://example.com');
  assert.equal(urlDir?.target, 'https://example.com');

  const politeDir = extractReaDirective('Jarvis, can you please rea github:morluto/rea with full overview');
  assert.equal(politeDir?.target, 'github:morluto/rea');
  assert.equal(politeDir?.instructions, 'with full overview');

  const wantDir = extractReaDirective('I want you to reverse engineer an app called Habit Tracker');
  assert.equal(wantDir?.target, 'Habit Tracker');

  const reShort = extractReaDirective('RE Netflix');
  assert.equal(reShort?.target, 'Netflix');

  const reDots = extractReaDirective('r.e. Spotify with player controls');
  assert.equal(reDots?.target, 'Spotify');
  assert.equal(reDots?.instructions, 'with player controls');

  const cloneDir = extractReaDirective('clone Notion');
  assert.equal(cloneDir?.target, 'Notion');

  const cleanRoomDir = extractReaDirective('build a clean-room version of Discord');
  assert.equal(cleanRoomDir?.target, 'Discord');

  const inspectDir = extractReaDirective('inspect and rebuild https://example.com');
  assert.equal(inspectDir?.target, 'https://example.com');

  const conceptDir = extractReaDirective('reverse-engineer a Pomodoro Focus Timer app');
  assert.equal(conceptDir?.target, 'Pomodoro Focus Timer app');

  assert.equal(extractReaDirective('what is the current NY killzone?'), null);
  assert.equal(extractReaDirective('what is RE mode?'), null);
  assert.equal(extractReaDirective('re: status'), null);
  assert.equal(extractReaDirective('re mode check'), null);
  assert.equal(extractReaDirective('status'), null);
});
