import test from 'node:test';
import assert from 'node:assert/strict';
import {
  analyzeStaticIndicators,
  computeBufferEntropy,
  detectMagicSignature,
  validateArtifactName,
} from './reaProtocol';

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
