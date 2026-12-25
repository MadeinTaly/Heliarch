import test from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:net';
import { levels, lightFrame, readFrames, send } from '../commander/ap700.mjs';

const hex = (s) => Buffer.from(s.replaceAll(' ', ''), 'hex');
const ON = hex('A9 05 01 00 27 01 D2 5C'), OFF = hex('A9 05 01 00 27 00 D3 5C');
// Invented calibration: every row and channel differs, full > half > lowest.
const ROWS = Array.from({ length: 27 }, (_, r) => Array.from({ length: 12 }, (_, c) => [3000, 1500, 100][r % 3] + Math.floor(r / 3) * 101 + c * 7));

function frame(...payload) {
  const body = [payload.length + 1, ...payload];
  return Buffer.from([0xA9, ...body, -body.reduce((a, b) => a + b) & 255, 0x5C]);
}
const rowFrame = (n) => frame(1, 0, 3, n, ...ROWS[n - 1].flatMap((v) => [v & 255, v >> 8]));

// answer(request, socket) returns the frame to send back, or nothing
async function fake(t, answer) {
  const sockets = new Set(), seen = [];
  const server = createServer((socket) => {
    sockets.add(socket);
    let buffer = Buffer.alloc(0);
    socket.on('error', () => {}).on('data', (data) => {
      const { frames, rest } = readFrames(Buffer.concat([buffer, data]));
      buffer = rest;
      for (const f of frames) {
        seen.push({ f: Buffer.from(f), at: performance.now() });
        const reply = answer(f, socket);
        if (!reply) continue;
        // doubled and cut in two
        const twice = Buffer.concat([reply, reply]);
        socket.write(twice.subarray(0, 3));
        setTimeout(() => socket.writable && socket.write(twice.subarray(3)), 5);
      }
    });
  });
  await new Promise((done) => server.listen(0, '127.0.0.1', done));
  t.after(() => { for (const s of sockets) s.destroy(); server.close(); });
  return { address: `127.0.0.1:${server.address().port}`, seen };
}

test('the two power frames', () => {
  const { frames, rest } = readFrames(Buffer.concat([ON, OFF]));
  assert.deepEqual(frames, [ON, OFF]);
  assert.equal(rest.length, 0);
});

test('split, doubled, damaged and rubbish input', () => {
  const first = readFrames(ON.subarray(0, 5));
  assert.deepEqual(first.frames, []);
  assert.deepEqual(readFrames(Buffer.concat([first.rest, ON.subarray(5)])).frames, [ON]);
  assert.deepEqual(readFrames(Buffer.concat([ON, ON])).frames, [ON, ON]);
  const sum = Buffer.from(ON), end = Buffer.from(ON);
  sum[6] ^= 1; end[7] = 0;
  assert.deepEqual(readFrames(Buffer.concat([sum, end, OFF])).frames, [OFF]);
  // rubbish with a start byte and a huge length in front
  assert.deepEqual(readFrames(Buffer.concat([hex('00 FF A9 F0 12'), ON])).frames, [ON]);
  assert.equal(readFrames(hex('01 02 03')).rest.length, 0);
});

test('levels', () => {
  for (const [blue, group] of [[1, 0], [0, 8], [0.5, 4]]) {
    assert.deepEqual(levels(ROWS, 100, blue), { values: ROWS[group * 3], intensity: 100 });
    assert.deepEqual(levels(ROWS, 50, blue), { values: ROWS[group * 3 + 1], intensity: 50 });
    assert.deepEqual(levels(ROWS, 1e-9, blue), { values: ROWS[group * 3 + 2], intensity: 1 });
    assert.deepEqual(levels(ROWS, 0, blue), { values: Array(12).fill(1), intensity: 0 });
  }
  assert.equal(levels(ROWS, 25, 1).values[0], 800);
  assert.equal(levels(ROWS, 100, 15 / 16).values[0], 3050);
  assert.deepEqual(levels(ROWS, 200, 7), levels(ROWS, 100, 1));
  assert.deepEqual(levels(ROWS, -1, -1), levels(ROWS, 0, 0));
  const top = ROWS[0].map((_, c) => Math.max(...ROWS.map((r) => r[c])));
  for (let p = 0; p <= 100; p += 2.5) for (let b = 0; b <= 1; b += 0.05) levels(ROWS, p, b).values.forEach((v, c) => assert.ok(Number.isInteger(v) && v <= top[c]));
});

test('light frame layout', () => {
  const values = Array.from({ length: 12 }, (_, i) => i * 372), f = lightFrame({ values, intensity: 73 });
  assert.equal(f.length, 37);
  assert.deepEqual([...f.subarray(0, 5)], [0xA9, 34, 1, 0, 1]);
  values.forEach((v, i) => assert.equal(f.readUInt16LE(5 + i * 2), v));
  assert.deepEqual([...f.subarray(29, 35)], [0, 0, 0, 0, 0, 73]);
  assert.deepEqual(readFrames(f).frames, [f]);
  for (const bad of [-1, 4096, 1.5, NaN]) assert.throws(() => lightFrame({ values: [bad, ...values.slice(1)], intensity: 1 }), /values/);
});

test('send: first reads the calibration and powers on, second does neither', async (t) => {
  let on = false, short = true;
  const lamp = await fake(t, (f) => {
    if (f[4] === 0x29) return frame(1, 0, 0x29, on ? 1 : 0);
    if (f[4] === 0x27) on = f[5] === 1;
    if (f[4] !== 0x03) return f;
    if (f[5] === 5 && short) { short = false; return frame(1, 0, 3); }
    return rowFrame(f[5]);
  });
  const memory = {}, cmds = () => lamp.seen.splice(0).map(({ f }) => f[4]);
  await send(lamp.address, { percent: 80, blue: 0.3 }, memory);
  assert.deepEqual(memory.rows, ROWS);
  const gaps = lamp.seen.slice(1).map((s, i) => s.at - lamp.seen[i].at);
  assert.ok(Math.min(...gaps) > 80, `gap ${Math.min(...gaps)}`);
  assert.deepEqual(lamp.seen.at(-1).f, lightFrame(levels(ROWS, 80, 0.3)));
  const rows = [...Array(28).fill(3)];
  assert.deepEqual(cmds(), [...rows, 0x29, 0x27, 0x01]);
  await send(lamp.address, { percent: 20, blue: 1 }, memory);
  assert.deepEqual(cmds(), [0x29, 0x01]);
  on = false;
  await send(lamp.address, { percent: 0, blue: 0 }, memory);
  assert.deepEqual(cmds(), [0x29, 0x01]);
});

test('unreadable calibration is not kept', async (t) => {
  const lamp = await fake(t, (f) => (f[5] === 3 ? frame(1, 0, 3, 3) : rowFrame(f[5]))), memory = {};
  await assert.rejects(send(lamp.address, { percent: 10, blue: 0 }, memory), /row 3 is unreadable/);
  assert.equal(memory.rows, undefined);
});

test('a silent lamp, a closing lamp and no lamp reject', async (t) => {
  const job = { percent: 10, blue: 0 };
  const silent = await fake(t, () => {});
  await assert.rejects(send(silent.address, job, {}), /timeout/);
  const closing = await fake(t, (f, socket) => { socket.end(); });
  await assert.rejects(send(closing.address, job, {}), /connection closed/);
  await assert.rejects(send('127.0.0.1:1', job, {}), /ECONNREFUSED/);
});
