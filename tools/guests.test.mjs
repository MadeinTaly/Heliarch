// The optional password of Commander: who has none looks, or changes the light for a while, and nothing else.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { BlockList, connect, createServer as tcp } from 'node:net';
import { tmpdir } from 'node:os';
import { cookie, createAccess, GUEST } from '../commander/access.mjs';
import { createCommander } from '../commander/server.mjs';

const loopback = new BlockList(); loopback.addSubnet('127.0.0.0', 8); const WORD = 'my-own-password', later = () => new Promise((ok) => setTimeout(ok, 1050));
const listen = (t, handler) => new Promise((ok) => { const s = createServer(handler); t.after(() => { s.close(); s.closeAllConnections(); }); s.listen(0, '127.0.0.1', () => ok(`127.0.0.1:${s.address().port}`)); });
// A Commander with a WLED and an ESP32, both pretend.
async function house(t, access, dir = mkdtempSync(`${tmpdir()}/commander-`)) {
  const got = [], lamp = await listen(t, async (q, r) => { let b = ''; for await (const x of q) b += x; got.push([q.method, q.url, b && JSON.parse(b), q.headers.authorization, q.headers.cookie]); r.setHeader('Content-Type', 'application/json'); r.end('{"fw":"1.9.0","success":true}'); });
  const said = [], c = await createCommander({ dir, home: loopback, access, log: (x) => said.push(x), imported: [{ id: 'strip', driver: 'wled', address: lamp }, { id: 'esp', driver: 'heliarch', address: lamp }] }), at = await listen(t, c.handler); t.after(() => c.close());
  const ask = async (method, path, body, more = {}) => { const r = await fetch(`http://${at}${path}`, { method, headers: { ...(body && { 'Content-Type': 'application/json' }), ...more }, body: body && JSON.stringify(body) }); return { status: r.status, cookie: r.headers.get('set-cookie')?.split(';')[0], whole: r.headers.get('set-cookie'), body: await r.json().catch(() => null) }; };
  return { ask, got, dir, said, enter: async (word = WORD) => ({ Cookie: (await ask('POST', '/api/login', { password: word })).cookie }) };
}
const color = { white: 10, blue: 10 };

test('without a choice everything is open, and no file is written', async (t) => {
  const { ask, dir } = await house(t); const { body } = await ask('GET', '/api/lamps'); assert.deepEqual([body.access, body.protected, body.owner], ['open', false, true]);
  assert.equal((await ask('PUT', '/api/lamps/strip', { name: 'S', address: body.lamps[0].address })).status, 200); assert.equal((await ask('POST', '/lamps/strip/api/fields', { values: color })).status, 200); assert.throws(() => statSync(`${dir}/_access.json`));
});
for (const access of ['light', 'look']) test(`${access}: a guest gets no further than that`, async (t) => {
  const { ask, got } = await house(t, { access, password: WORD }), ok = access === 'light' ? 200 : 401;
  for (const path of ['/api/lamps', '/lamps/strip/api/state', '/lamps/strip/api/schedule', '/lamps/esp/api/state', '/']) assert.ok([200, 500].includes((await ask('GET', path)).status), path);
  const owner = [['POST', '/api/lamps', { name: 'X', driver: 'wled', address: '127.0.0.1:9' }], ['PUT', '/api/lamps/strip', { name: 'X' }], ['DELETE', '/api/lamps/strip', {}], ['POST', '/api/test', { driver: 'wled', address: '127.0.0.1:9' }],
    ['POST', '/lamps/strip/api/schedule', { points: [] }], ['POST', '/lamps/strip/api/config', { nickname: 'x' }], ['POST', '/lamps/strip/api/profile', {}], ['POST', '/lamps/strip/api/fields', { values: { intensity: 5 } }], ['POST', '/lamps/strip/api/fields', { values: { mode: 'off' } }], ['POST', '/lamps/strip/api/fields', {}, 'any'],
    ['POST', '/lamps/esp/api/schedule', {}], ['POST', '/lamps/esp/api/config', { access: 'open' }], ['POST', '/lamps/esp/api/config?x=/api/color', {}], ['POST', '/lamps/esp/update', {}], ['POST', '/lamps/esp/api/fields', { values: color }], ['POST', '/lamps/esp/api/password', {}], ['PUT', '/lamps/esp/api/color', {}, 'any'], ['POST', '/lamps/esp/__proto__', {}], ['POST', '/lamps/esp/api/color/', {}]];
  got.length = 0;
  for (const [method, path, body, any] of owner) { const r = await ask(method, path, body); if (!any) assert.deepEqual([r.status, r.body.whose], [401, 'Commander'], `${method} ${path}`); }
  assert.ok(got.every(([m, url]) => m === 'GET' || url === '/json/state' || (access === 'light' && url === '/api/color')), JSON.stringify(got));
  assert.equal((await ask('POST', '/lamps/strip/api/fields', { values: color, hold_min: 9999 })).status, ok); assert.equal((await ask('POST', '/lamps/esp/api/color', { B: 5, hold_min: 0, keep_exp: true })).status, ok);
  if (access === 'light') {
    const { manual } = (await ask('GET', '/lamps/strip/api/state')).body; assert.ok(Math.abs(manual.white - Date.now() / 1000 - 7200) < 60, 'two hours, not 9999 minutes');
    assert.deepEqual(got.findLast(([, url]) => url === '/api/color')[2], { B: 5, hold_min: 120 });
  }
});
test('the owner enters once, and everything opens', async (t) => {
  const { ask, enter, got } = await house(t, { access: 'look', password: WORD }), wrong = await ask('POST', '/api/login', { password: 'not-this-one' }); assert.equal(wrong.status, 403);
  assert.equal((await ask('POST', '/api/login', { password: WORD })).status, 429, 'one attempt a second'); await later();
  const mine = await enter(); assert.equal((await ask('GET', '/api/lamps', undefined, mine)).body.owner, true);
  assert.equal((await ask('POST', '/lamps/strip/api/fields', { values: { intensity: 50 } }, mine)).status, 200); await ask('POST', '/lamps/esp/api/config', { nickname: 'x' }, { ...mine, Authorization: 'Bearer lamp' });
  const last = got.findLast(([, url]) => url === '/api/config'); assert.deepEqual([last[3], last[4]], ['Bearer lamp', undefined], 'the lamp gets its own token, never the cookie of Commander');
  for (const Cookie of ['commander=', 'commander=x', 'commander=undefined', 'x=commander=1']) assert.equal((await ask('PUT', '/api/lamps/strip', { name: 'X' }, { Cookie })).status, 401, Cookie);
});
test('the cookie cannot be read by a page nor sent by another site', () => { for (const word of ['HttpOnly', 'SameSite=Strict', 'Path=/']) assert.ok(cookie('x').includes(word)); assert.match(cookie(), /Max-Age=0/); });
test('each password goes where it was asked', async (t) => {
  const { ask, got } = await house(t, { access: 'look', password: WORD }), refused = await ask('POST', '/lamps/esp/api/config', {}); assert.deepEqual([refused.body.whose, refused.body.door], ['Commander', '/api/login']);
  got.length = 0; const r = await ask('POST', '/lamps/esp/api/login', { password: WORD }); assert.equal(r.cookie, undefined, 'what is typed for the lamp does not open Commander'); assert.deepEqual(got.at(-1).slice(0, 3), ['POST', '/api/login', { password: WORD }]);
  got.length = 0; assert.ok((await ask('POST', '/api/login', { password: WORD })).cookie); assert.ok(!got.some(([, url]) => url === '/api/login'), 'nor the other way round');
});
test('the query of a guest does not reach the lamp', async (t) => {
  const { ask, got } = await house(t, { access: 'light', password: WORD }); got.length = 0;
  for (const path of ['color', 'effect', 'auto']) assert.equal((await ask('POST', `/lamps/esp/api/${path}?plain=${encodeURIComponent('{"B":100,"hold_min":0}')}`, { B: 1 })).status, 200);
  assert.deepEqual(got.filter(([m]) => m === 'POST' ).map(([, url]) => url).filter((u) => u.startsWith('/api/')), ['/api/color', '/api/effect', '/api/auto']);
});
test('nothing travels behind a GET', async (t) => {
  const dir = mkdtempSync(`${tmpdir()}/commander-`); let raw = ''; const lamp = tcp((k) => { k.on('error', () => {}); k.on('data', (b) => { raw += b; k.end('HTTP/1.1 200 OK\r\nContent-Type: application/json\r\nContent-Length: 2\r\n\r\n{}'); }); }); t.after(() => lamp.close()); const at = await new Promise((ok) => lamp.listen(0, '127.0.0.1', () => ok(`127.0.0.1:${lamp.address().port}`)));
  const c = await createCommander({ dir, home: loopback, access: { access: 'look', password: WORD }, log() {}, imported: [{ id: 'esp', driver: 'heliarch', address: at }] }), front = await listen(t, c.handler), [host, port] = front.split(':'); t.after(() => c.close());
  const hidden = 'POST /api/config HTTP/1.1\r\nHost: x\r\nContent-Length: 2\r\n\r\n{}'; await new Promise((ok) => { const k = connect({ host, port }); k.on('data', () => k.end()).on('close', ok); k.write(`GET /lamps/esp/api/state HTTP/1.1\r\nHost: ${front}\r\nTransfer-Encoding: chunked\r\n\r\n${hidden.length.toString(16)}\r\n${hidden}\r\n0\r\n\r\n`); });
  await new Promise((ok) => setTimeout(ok, 100)); assert.ok(raw.startsWith('GET /api/state')); assert.ok(!raw.includes('/api/config'), raw);
});
test('a hundred attempts together count as one', async (t) => {
  const { ask, enter } = await house(t, { access: 'look', password: WORD }), all = await Promise.all(Array.from({ length: 100 }, (_, i) => ask('POST', '/api/login', { password: `wrong-word-${i}` })));
  assert.equal(all.filter((r) => r.status === 403).length, 1); assert.equal(all.filter((r) => r.status === 429).length, 99); await later(); assert.ok((await enter()).Cookie);
});
test('from the page: protect, change the password, open again', async (t) => {
  const { ask, dir } = await house(t); assert.equal((await ask('PUT', '/api/access', { access: 'look' })).status, 400); assert.equal((await ask('PUT', '/api/access', { access: 'look', password: 'short' })).status, 400); assert.equal((await ask('PUT', '/api/access', { access: 'none' })).status, 400);
  const first = await ask('PUT', '/api/access', { access: 'look', password: WORD }); assert.equal(first.status, 200); const mine = { Cookie: first.cookie };
  assert.equal((await ask('GET', '/api/lamps', undefined, mine)).body.owner, true); assert.equal((await ask('GET', '/api/lamps')).body.owner, false);
  assert.equal((await ask('PUT', '/api/access', { access: 'open' }, mine)).status, 403, 'the cookie alone does not open'); await later();
  const second = await ask('PUT', '/api/access', { password: 'another-password', now: WORD }, mine); assert.equal(second.status, 200); assert.equal((await ask('GET', '/api/lamps', undefined, mine)).body.owner, false, 'the old browsers are out');
  assert.equal((await ask('PUT', '/api/access', { access: 'open', now: 'another-password' })).status, 200); assert.equal((await ask('PUT', '/api/access', { access: 'look', password: 'of-a-guest-1' })).status, 403, 'also when open, the password in use is asked');
  const text = readFileSync(`${dir}/_access.json`, 'utf8'); assert.ok(!text.includes('another-password') && !text.includes(WORD)); assert.equal(statSync(`${dir}/_access.json`).mode & 0o777, 0o600);
});
test('it outlives a restart, and the YAML does not put the old one back', async (t) => {
  const { dir } = await house(t, { access: 'look', password: WORD }), again = await house(t, { access: 'open', password: 'from-the-yaml' }, dir); assert.equal((await again.ask('GET', '/api/lamps')).body.access, 'look'); assert.ok(again.said.some((x) => x.includes('chosen already'))); assert.ok((await again.enter()).Cookie);
});
test('wrong choices stop at once instead of leaving the door open', async () => {
  const store = { read: () => undefined, write() {} }; for (const first of [{ access: 'look' }, { access: 'look', password: 'short' }, { access: 'closed', password: WORD }, { access: 'open', password: 'short' }]) await assert.rejects(createAccess({ store, first }));
  await assert.rejects(createAccess({ store: { read: () => ({ access: 'x' }), write() {} } }), /damaged/); const dir = mkdtempSync(`${tmpdir()}/commander-`); writeFileSync(`${dir}/_access.json`, '{'); await assert.rejects(createCommander({ dir, log() {} }));
});
test('what a guest sends is cut down', () => {
  assert.deepEqual([GUEST['/api/color']({ B: 1 }), GUEST['/api/color']({ hold_min: 30 }), GUEST['/api/effect']({ name: 'storm', duration_s: 0 }), GUEST['/api/effect']({ duration_s: 'x' }), GUEST['/api/effect']({ duration_s: 0.5 })], [{ B: 1, hold_min: 120 }, { hold_min: 30 }, { name: 'storm', duration_s: 7200 }, { duration_s: 7200 }, { duration_s: 7200 }]);
  assert.throws(() => GUEST['/api/fields']({ values: { cycle: 'x' } }, ['white'])); assert.throws(() => GUEST['/api/fields']({ values: color }, undefined));
});
