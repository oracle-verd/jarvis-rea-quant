import test from 'node:test';
import assert from 'node:assert/strict';
import {
  analyzeEvmContractDeep,
  parseSectionEntropyHeatmap,
  scanBufferWithYaraRules,
} from './reaDeepInspect.ts';

function buildMinimalPeBuffer(): Uint8Array {
  const buf = new Uint8Array(512);
  const view = new DataView(buf.buffer);
  // MZ header
  buf[0] = 0x4d;
  buf[1] = 0x5a;
  view.setUint32(0x3c, 0x80, true); // e_lfanew = 0x80
  // PE\0\0
  buf[0x80] = 0x50;
  buf[0x81] = 0x45;
  // NumberOfSections = 2
  view.setUint16(0x80 + 6, 2, true);
  view.setUint16(0x80 + 20, 0, true); // OptionalHeaderSize = 0
  // Section 1: .text at offset 256 size 96
  const s1 = 0x80 + 24;
  '.text'.split('').forEach((ch, idx) => (buf[s1 + idx] = ch.charCodeAt(0)));
  view.setUint32(s1 + 16, 96, true);
  view.setUint32(s1 + 20, 256, true);
  for (let i = 0; i < 96; i++) buf[256 + i] = (i * 37) & 0xff;

  // Section 2: UPX1 at offset 352 size 128 (high entropy)
  const s2 = s1 + 40;
  'UPX1'.split('').forEach((ch, idx) => (buf[s2 + idx] = ch.charCodeAt(0)));
  view.setUint32(s2 + 16, 128, true);
  view.setUint32(s2 + 20, 352, true);
  for (let i = 0; i < 128; i++) buf[352 + i] = (i * 199 + 17) % 256;

  // Inject PE API string for YARA test
  const apiStr = 'VirtualAlloc CreateRemoteThread';
  for (let i = 0; i < apiStr.length; i++) buf[260 + i] = apiStr.charCodeAt(i);

  return buf;
}

test('parseSectionEntropyHeatmap parses PE section table and calculates per-section entropy', () => {
  const pe = buildMinimalPeBuffer();
  const report = parseSectionEntropyHeatmap(pe, 'sample_loader.bin');
  assert.equal(report.detectedContainer, 'PE_COFF');
  assert.equal(report.sections.length, 2);
  assert.equal(report.sections[0]?.name, '.text');
  assert.equal(report.sections[1]?.name, 'UPX1');
  assert.ok(report.sections[1].entropy > 5);
  assert.ok(report.chunkHeatmap.length >= 4);
});

test('scanBufferWithYaraRules matches injection APIs, UPX marker, and JS eval sinks with byte offsets', () => {
  const pe = buildMinimalPeBuffer();
  const peHits = scanBufferWithYaraRules(pe, 'sample_loader.bin');
  assert.ok(peHits.some((h) => h.ruleId === 'PE_Process_Injection_APIs'));
  assert.ok(peHits.some((h) => h.ruleId === 'UPX_Or_Custom_Packer_Markers'));

  const jsBuf = new TextEncoder().encode("const x = eval(atob('YWJj'));");
  const jsHits = scanBufferWithYaraRules(jsBuf, 'auth_bundle.js');
  assert.ok(jsHits.some((h) => h.ruleId === 'JS_Eval_Dynamic_Decode_Sink'));
  assert.ok(jsHits[0].offsets.length > 0);
});

test('analyzeEvmContractDeep detects Solidity CEI reentrancy violation and raw bytecode opcodes', () => {
  const sol = `pragma solidity ^0.8.20;
contract Vault {
  mapping(address => uint256) public balances;
  function withdraw() external {
    uint256 amt = balances[msg.sender];
    (bool ok,) = msg.sender.call{value: amt}("");
    require(ok);
    balances[msg.sender] = 0;
  }
}`;
  const solAudit = analyzeEvmContractDeep(new TextEncoder().encode(sol), 'Vault.sol');
  assert.equal(solAudit.isSoliditySource, true);
  assert.ok(solAudit.functions.includes('withdraw'));
  assert.ok(
    solAudit.hypotheses.some(
      (h) => h.targetFunction === 'withdraw' && h.verificationOutcome === 'CONFIRMED_RISK',
    ),
  );

  // Raw EVM bytecode with CALL (0xF1), DELEGATECALL (0xF4), SSTORE (0x55)
  const bytecodeAudit = analyzeEvmContractDeep(
    new TextEncoder().encode('0x6080604052f455f100'),
    'proxy.hex',
  );
  assert.equal(bytecodeAudit.isRawBytecode, true);
  assert.ok(bytecodeAudit.detectedOpcodesOrPrimitives.includes('DELEGATECALL (0xF4)'));
  assert.ok(bytecodeAudit.hypotheses.some((h) => h.pattern.includes('0xF4')));
});
