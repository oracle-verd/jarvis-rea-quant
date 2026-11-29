import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { sanitizeMcpToolArgs } from './reaMcpClient.ts';

test('sanitizeMcpToolArgs blocks dynamic MCP tools when sandboxVerified is false', () => {
  assert.throws(
    () => sanitizeMcpToolArgs('start_frida_session', { target: 'app' }, false),
    /sandboxVerified=true/i,
  );
  const allowed = sanitizeMcpToolArgs('start_frida_session', { target: 'app' }, true);
  assert.equal(allowed.target, 'app');
});

test('sanitizeMcpToolArgs blocks path traversal and resolves workspace artifacts cleanly', () => {
  assert.throws(
    () => sanitizeMcpToolArgs('inspect_artifact', { path: '/etc/passwd' }, false),
    /Blocked MCP path/i,
  );
  assert.throws(
    () => sanitizeMcpToolArgs('inspect_artifact', { path: '../../package.json' }, false),
    /escapes workspace|traversal/i,
  );

  const safe = sanitizeMcpToolArgs('inspect_artifact', { path: 'auth_bundle.js' }, false);
  assert.equal(
    safe.path,
    path.resolve(process.cwd(), '.jarvis-data', 'artifacts', 'auth_bundle.js'),
  );

  assert.throws(
    () => sanitizeMcpToolArgs('recover_javascript_sources', { output_directory: '/tmp/outside' }, false),
    /Blocked MCP output path/i,
  );
  const safeOut = sanitizeMcpToolArgs('recover_javascript_sources', { output_directory: 'recovered_js' }, false);
  assert.equal(
    safeOut.output_directory,
    path.resolve(process.cwd(), '.jarvis-data', 'recovered_js'),
  );
});
