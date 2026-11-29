import test from 'node:test';
import assert from 'node:assert/strict';
import { verifyCleanRoomHtml } from './htmlSandboxVerify.ts';

test('verifyCleanRoomHtml passes valid self-contained HTML5 application', () => {
  const validHtml = `<!DOCTYPE html>
<html lang="en">
<head><meta charset="utf-8" /><title>Clean-Room Streamer</title></head>
<body>
  <div id="app"></div>
  <script>
    (function () {
      const items = [{ id: 1, title: 'Horizon' }];
      document.getElementById('app').textContent = items[0].title;
    })();
  </script>
</body>
</html>`;
  const result = verifyCleanRoomHtml(validHtml);
  assert.equal(result.ok, true);
  assert.equal(result.errors.length, 0);
  assert.equal(result.scriptCount, 1);
});

test('verifyCleanRoomHtml catches JavaScript syntax errors', () => {
  const brokenJs = `<!DOCTYPE html>
<html><body><div id="x"></div><script>
const bad = function( { return 1; }
</script></body></html>`;
  const result = verifyCleanRoomHtml(brokenJs);
  assert.equal(result.ok, false);
  assert.ok(result.errors.some((e) => /syntax error/i.test(e)));
});

test('verifyCleanRoomHtml blocks sandbox-unsafe APIs, truncated HTML, and external URLs', () => {
  const unsafeHtml = `<!DOCTYPE html>
<html><body>
  <img src="https://images.unsplash.com/photo-123" />
  <script src="https://cdn.example.com/lib.js"></script>
  <script>
    localStorage.setItem('a', 'b');
    window.open('https://example.com');
    alert('hi');
  </script>
</body>`;
  const result = verifyCleanRoomHtml(unsafeHtml);
  assert.equal(result.ok, false);
  assert.ok(result.errors.some((e) => /closing <\/html>/i.test(e)));
  assert.ok(result.errors.some((e) => /placeholder image/i.test(e)));
  assert.ok(result.errors.some((e) => /external <script/i.test(e)));
  assert.ok(result.errors.some((e) => /localStorage/i.test(e)));
  assert.ok(result.errors.some((e) => /window\.open/i.test(e)));
  assert.ok(result.errors.some((e) => /alert/i.test(e)));
});
