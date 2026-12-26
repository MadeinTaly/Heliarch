import { test } from 'node:test';
import assert from 'node:assert/strict';
import { follower } from '../web/drag.mjs';

// A clock moved by hand.
function clock() { let now = 0; const due = []; return { sleep: (ms) => new Promise((ok) => due.push([now + ms, ok])), async run(ms) { const end = now + ms; for (;;) { due.sort((a, b) => a[0] - b[0]); if (!due.length || due[0][0] > end) break; const [t, ok] = due.shift(); now = t; ok(); for (let i = 0; i < 20; i++) await Promise.resolve(); } now = end; } }; }

test('the light follows the finger, and stops where it stops', async () => {
  const c = clock(), sent = []; let ended = 0; const f = follower(async (id, v) => { sent.push([id, v]); }, () => ended++, { sleep: c.sleep });
  for (let v = 0; v <= 100; v++) { f.drag('blue', v); await c.run(20); }  // two seconds without ever pausing
  assert.ok(sent.length >= 6 && sent.length <= 9, `${sent.length} in two seconds`); assert.ok(f.holds('blue') && !f.holds('white')); await c.run(1000);
  assert.deepEqual([sent.at(-1), ended, f.holds('blue')], [['blue', 100], 1, false]); const n = sent.length; await c.run(5000); assert.equal(sent.length, n);
});
test('a slow device is never asked twice at once', async () => {
  const c = clock(); let busy = 0, most = 0; const sent = [], f = follower(async (id, v) => { most = Math.max(most, ++busy); await c.sleep(900); busy--; sent.push(v); }, undefined, { sleep: c.sleep });
  for (let v = 0; v <= 50; v++) { f.drag('blue', v); await c.run(50); } await c.run(5000); assert.deepEqual([most, sent.at(-1)], [1, 50]);
});
test('a refusal does not hold the control for ever', async () => { const c = clock(), f = follower(async () => { throw new Error('no'); }, undefined, { sleep: c.sleep }); f.drag('blue', 1).catch(() => {}); await c.run(400); assert.equal(f.holds('blue'), false); });
