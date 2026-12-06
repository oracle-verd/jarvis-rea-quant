import test from 'node:test';
import assert from 'node:assert/strict';
import { runSandboxedPython, validateSandboxedPythonCode } from './pythonInterpreter';

test('validateSandboxedPythonCode blocks unsafe imports, reflection, and file I/O', () => {
  assert.equal(validateSandboxedPythonCode('import os\nprint(os.listdir())').ok, false);
  assert.equal(validateSandboxedPythonCode('from subprocess import run').ok, false);
  assert.equal(validateSandboxedPythonCode('open("/etc/passwd").read()').ok, false);
  assert.equal(validateSandboxedPythonCode('x = "".__class__.__mro__').ok, false);
  assert.equal(validateSandboxedPythonCode('emit({"rr": round((100 - 90) / 5, 2)})').ok, true);
});

test('runSandboxedPython computes isolated math cleanly using CONTEXT', async () => {
  const res = await runSandboxedPython({
    code: 'anchor = CONTEXT["high"] - CONTEXT["low"]; emit({"sd2": round(CONTEXT["low"] - anchor * 2, 2)})',
    contextData: { high: 86200, low: 85900 },
  });
  assert.equal(res.ok, true);
  assert.deepEqual(res.parsedJson, { sd2: 85300 });
});
