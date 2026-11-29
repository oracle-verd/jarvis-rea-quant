import test from 'node:test';
import assert from 'node:assert/strict';
import {
  analyzeStaticIndicators,
  computeBufferEntropy,
  detectMagicSignature,
  isAllowedReaProbe,
  selectProbesForArtifact,
  validateArtifactName,
} from './reaProtocol.ts';

test('validateArtifactName blocks traversal and absolute paths', () => {
  assert.equal(validateArtifactName('sample.bin'), 'sample.bin');
  assert.throws(() => validateArtifactName('../secret.txt'), /traversal/i);
  assert.throws(() => validateArtifactName('/etc/passwd'), /relative/i);
  assert.throws(() => validateArtifactName('C:\\Windows\\cmd.exe'), /relative/i);
});

test('dynamic analysis mode is blocked when sandboxVerified is false', () => {
  const bytes = new TextEncoder().encode('MZtest');
  const res = analyzeStaticIndicators({
    artifactName: 'sample.bin',
    buffer: bytes,
    sha256: 'abcdef1234567890',
    mode: 'dynamic_trace',
    sandboxVerified: false,
  });
  assert.equal(res.ok, false);
  assert.equal(res.status, 'blocked');
});

test('static_triage detects PE/MZ magic and computes entropy', () => {
  const bytes = new Uint8Array([0x4d, 0x5a, 0x90, 0x00, 0x56, 0x69, 0x72, 0x74, 0x75, 0x61, 0x6c, 0x41, 0x6c, 0x6c, 0x6f, 0x63]);
  assert.equal(detectMagicSignature(bytes, 'loader.bin'), 'Windows PE / COFF (MZ)');
  assert.ok(computeBufferEntropy(bytes) > 0);

  const report = analyzeStaticIndicators({
    artifactName: 'loader.bin',
    buffer: bytes,
    sha256: '1234567890abcdef',
    mode: 'static_triage',
    sandboxVerified: false,
  });
  assert.equal(report.ok, true);
  assert.equal(report.status, 'success');
  assert.ok(report.staticFindings.printableStringsSample.includes('VirtualAlloc'));
});

test('detectMagicSignature identifies Mach-O, WASM, SQLite, GGUF, BEAM, OpenAPI, and GraphQL', () => {
  assert.equal(
    detectMagicSignature(new Uint8Array([0xcf, 0xfa, 0xed, 0xfe, 0x07, 0x00]), 'app.dylib'),
    'Apple Mach-O Binary',
  );
  assert.equal(
    detectMagicSignature(new Uint8Array([0x00, 0x61, 0x73, 0x6d, 0x01, 0x00]), 'module.wasm'),
    'WebAssembly Module (WASM)',
  );
  assert.equal(
    detectMagicSignature(new TextEncoder().encode('SQLite format 3\x00test'), 'app.sqlite'),
    'SQLite 3 Database',
  );
  assert.equal(
    detectMagicSignature(new Uint8Array([0x47, 0x47, 0x55, 0x46, 0x03, 0x00]), 'weights.gguf'),
    'GGUF Model Artifact',
  );
  assert.equal(
    detectMagicSignature(new Uint8Array([0x46, 0x4f, 0x52, 0x31, 0x00, 0x00]), 'Elixir.Beam.beam'),
    'Erlang BEAM IFF Container',
  );
  assert.equal(
    detectMagicSignature(new TextEncoder().encode('{"openapi":"3.1.0","paths":{}}'), 'spec.json'),
    'OpenAPI JSON Contract',
  );
  assert.equal(
    detectMagicSignature(new TextEncoder().encode('type Query { user(id: ID!): String }'), 'schema.graphql'),
    'GraphQL SDL Contract',
  );
});

test('isAllowedReaProbe enforces strict 60-probe allowlist and blocks arbitrary commands', () => {
  assert.equal(isAllowedReaProbe('inspect-artifact'), true);
  assert.equal(isAllowedReaProbe('extract-artifact'), true);
  assert.equal(isAllowedReaProbe('recover-javascript-sources'), true);
  assert.equal(isAllowedReaProbe('audit-release-exposure'), true);
  assert.equal(isAllowedReaProbe('inspect-api-contract'), true);
  assert.equal(isAllowedReaProbe('analyze-javascript-application'), true);
  assert.equal(isAllowedReaProbe('auto'), true);
  assert.equal(isAllowedReaProbe('rm -rf /'), false);
  assert.equal(isAllowedReaProbe('instrument-with-frida'), false);
});

test('selectProbesForArtifact dispatches format-appropriate morluto/rea probes', () => {
  const jsProbes = selectProbesForArtifact('auth_bundle.js', 'JavaScript / Web Bundle', 'js_recover');
  assert.ok(jsProbes.includes('inspect-artifact'));
  assert.ok(jsProbes.includes('analyze-javascript-application'));
  assert.ok(jsProbes.includes('recover-javascript-sources'));
  assert.ok(jsProbes.includes('audit-release-exposure'));

  const peProbes = selectProbesForArtifact('sample_loader.bin', 'Windows PE / COFF (MZ)', 'static_triage');
  assert.ok(peProbes.includes('inspect-pe-imports'));
  assert.ok(peProbes.includes('inspect-binary-hardening'));

  const apkProbes = selectProbesForArtifact('mobile_wallet.apk', 'Android APK / ZIP Archive (PK)', 'apk_inspect');
  assert.ok(apkProbes.includes('inspect-apk-signature'));
  assert.ok(apkProbes.includes('extract-artifact'));
  assert.ok(apkProbes.includes('inspect-android-jni-bindings'));

  const apiProbes = selectProbesForArtifact('api.json', 'OpenAPI JSON Contract', 'static_triage');
  assert.ok(apiProbes.includes('inspect-api-contract'));

  const electronProbes = selectProbesForArtifact('app.asar', 'Electron ASAR Archive', 'static_triage');
  assert.ok(electronProbes.includes('analyze-javascript-application'));
  assert.ok(electronProbes.includes('inspect-electron-fuses'));
  assert.ok(electronProbes.includes('extract-artifact'));

  const manifestProbes = selectProbesForArtifact('spec.json', 'Raw / Unrecognized Byte Stream', 'js_recover');
  assert.equal(manifestProbes.includes('inspect-artifact'), false);
});
