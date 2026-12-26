import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { createServer as tcp } from 'node:net';
import { readdirSync, readFileSync } from 'node:fs';
import { parse } from 'yaml';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { BlockList } from 'node:net';
import { tmpdir } from 'node:os';
import { addFrom, DRIVERS } from '../commander/drivers.mjs';
import { hostsOf, identify } from '../commander/discover.mjs';
import { createCommander } from '../commander/server.mjs';
import { createLamp } from '../commander/lamp.mjs';
import { proxy } from '../commander/proxy.mjs';

const { lamps: [, strip, , xaqua] } = parse(readFileSync(new URL('../commander/lamps.example.yaml', import.meta.url), 'utf8'));
const listen = (s) => new Promise((ok) => s.listen(0, '127.0.0.1', () => ok(`127.0.0.1:${s.address().port}`)));
const clock = () => { const c = { t: +new Date(2026, 5, 1, 14, 0), now: () => new Date(c.t) }; return c; };
async function wled(t) {
  const got = [], s = createServer(async (req, res) => { let b = ''; for await (const x of req) b += x; got.push([req.url, JSON.parse(b)]); res.end('{"success":true}'); });
  t.after(() => s.close());
  return { got, address: await listen(s) };
}

test('WLED: brightness is the sum, temperature the ratio', () => {
  const f = DRIVERS.wled.frame;
  assert.deepEqual([f({ white: 30, blue: 30 }).bri, f({ white: 30, blue: 30 }).seg[0].cct], [153, 128]);
  assert.equal(f({ white: 90, blue: 90 }).bri, 255);
  assert.deepEqual([f({ white: 0, blue: 0 }).on, f({ white: 0, blue: 0 }).seg[0].cct], [false, 0]);
});
test('the day reaches the lamp, a manual level too, and nothing is repeated for nothing', async (t) => {
  const { got, address } = await wled(t), c = clock(), lamp = createLamp({ ...strip, address }, { now: c.now });
  await lamp.tick(); assert.equal(got[0][0], '/json/state'); assert.ok(got[0][1].bri > 0);
  c.t += 2000; await lamp.tick(); assert.equal(got.length, 1);
  c.t += 61000; await lamp.tick(); assert.equal(got.length, 2);
  lamp.request('POST', '/api/fields', { values: { white: 0, blue: 0 } });
  c.t += 2000; await lamp.tick(); assert.equal(got.at(-1)[1].on, false);
});
test('a lamp that is gone is reported, retried slowly and found again', async () => {
  const s = createServer((req, res) => res.end('{}')), address = await listen(s), port = address.split(':')[1], c = clock(), said = [];
  await new Promise((ok) => s.close(ok));
  const lamp = createLamp({ ...strip, address }, { now: c.now, log: (x) => said.push(x) }), state = () => lamp.request('GET', '/api/state');
  await lamp.tick(); assert.equal(state().fields.offline_fault, true); assert.equal(state().faults[0].id, 'offline');
  await new Promise((ok) => s.listen(port, '127.0.0.1', ok));
  c.t += 5000; await lamp.tick(); assert.equal(state().fields.offline_fault, true);
  c.t += 11000; await lamp.tick(); assert.equal(state().fields.offline_fault, false); assert.equal(said.length, 2);
  s.close();
});
test('Xaqua: its answers with bare line feeds are accepted', async (t) => {
  let got = '';
  const s = tcp((k) => k.on('data', (b) => { got += b; if (/\}\}$/.test(got)) k.end('HTTP/1.1 200 OK\nContent-Type: application/json\nContent-Length: 2\n\n{}'); }).on('error', () => {}));
  t.after(() => s.close());
  const lamp = createLamp({ ...xaqua, address: await listen(s) }, { now: clock().now, log: () => {} });
  await lamp.tick();
  assert.match(got, /^POST \/SetColorSchema\/ /); assert.match(got, /"Amber":\d+,"Blue":\d+,"White":\d+,"Power":100/);
  assert.equal(lamp.request('GET', '/api/state').fields.offline_fault, false);
});
test('the day drawn in the app is kept across a restart', async (t) => {
  const { address } = await wled(t), config = { ...strip, address }; let kept;
  const lamp = createLamp(config, { save: (p) => { kept = JSON.parse(JSON.stringify(p)); } });
  const points = [{ at: '08:00', values: { white: 5, blue: 60 }, ramp_min: 30 }, { at: '20:00', values: { white: 0, blue: 0 }, ramp_min: 30 }];
  lamp.request('POST', '/api/schedule', { points });
  assert.deepEqual(createLamp(config, { saved: kept }).request('GET', '/api/schedule').points, points);
});
test('what Commander cannot measure is not offered', () => {
  assert.throws(() => createLamp({ ...strip, sensors: [{ id: 'x' }] }), /not available/);
  assert.throws(() => createLamp({ ...strip, driver: 'other' }), /unknown driver/);
  assert.throws(() => createLamp({ ...strip, channels: [{ color: 'cold white', name: 'White' }] }), /needs the channels/);
  const d = createLamp(strip).request('GET', '/api/device');
  assert.equal(d.interpreted, true);
  assert.ok(!d.fields.some((f) => ['rssi', 'cycle'].includes(f.id)));
});

test('an ESP32 with Heliarch answers through Commander, and only its interface does', async (t) => {
  const got = [], esp = createServer(async (req, res) => { let b = ''; for await (const x of req) b += x; got.push([req.method, req.url, req.headers.authorization, b]); res.writeHead(req.url === '/api/device' ? 404 : 200, { 'Content-Type': 'application/json' }).end('{"fw":"1"}'); });
  const front = createServer(proxy(await listen(esp))), url = `http://${await listen(front)}`; t.after(() => { esp.close(); front.close(); });
  assert.equal((await fetch(`${url}/api/device`)).status, 404);
  assert.deepEqual(await (await fetch(`${url}/api/state?x=1`)).json(), { fw: '1' });
  await fetch(`${url}/api/color`, { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: 'Basic eA==' }, body: '{"B":1}' });
  assert.deepEqual(got.at(-1), ['POST', '/api/color', 'Basic eA==', '{"B":1}']);
  const n = got.length; assert.equal((await fetch(`${url}/wifi`)).status, 404); assert.equal(got.length, n);
  esp.close(); esp.closeAllConnections(); assert.equal((await fetch(`${url}/api/state`)).status, 502);
});
test('every lamp of the example is accepted', () => {
  const { lamps } = parse(readFileSync(new URL('../commander/lamps.example.yaml', import.meta.url), 'utf8'));
  for (const l of lamps.filter((x) => x.driver !== 'heliarch')) assert.ok(createLamp(l).request('GET', '/api/device').fields.length);
  assert.deepEqual([...new Set(lamps.map((l) => l.driver))].sort(), ['heliarch', ...Object.keys(DRIVERS)].sort());
});

// The manager, on lamps of this computer only.
const loopback = new BlockList(); loopback.addSubnet('127.0.0.0', 8);
async function manager(t, options = {}) {
  const dir = options.dir ?? mkdtempSync(`${tmpdir()}/commander-`), c = await createCommander({ dir, home: loopback, log: () => {}, ...options }), s = createServer(c.handler), at = await listen(s);
  const stop = () => { c.close(); s.close(); s.closeAllConnections(); }; t.after(stop);
  const ask = async (method, path, body, headers = {}) => { const r = await fetch(`http://${at}${path}`, { method, redirect: 'manual', headers: { ...(body && { 'Content-Type': 'application/json' }), ...headers }, body: body && JSON.stringify(body) }); return { status: r.status, body: await r.json().catch(() => null) }; };
  return { dir, ask, stop, at };
}
test('a lamp is added, opened, renamed, kept across a restart and removed', async (t) => {
  const { got, address } = await wled(t), m = await manager(t);
  const { body: { id } } = await m.ask('POST', '/api/lamps', { name: ' Strip ', driver: 'wled', address });
  assert.equal((await m.ask('GET', `/lamps/${id}/api/device`)).body.name, 'Strip');
  await m.ask('POST', `/lamps/${id}/api/fields`, { values: { white: 7, blue: 0 } });
  assert.equal((await m.ask('PUT', `/api/lamps/${id}`, { name: 'Reef', address })).status, 200);
  const state = (await m.ask('GET', `/lamps/${id}/api/state`)).body;
  assert.equal(state.fields.white, 7, 'a new name keeps the level set by hand');
  m.stop();
  const again = await manager(t, { dir: m.dir }), { lamps } = (await again.ask('GET', '/api/lamps')).body;
  assert.deepEqual(lamps.map((l) => [l.id, l.name, l.address]), [[id, 'Reef', address]]);
  assert.equal((await again.ask('DELETE', `/api/lamps/${id}`, {})).status, 200); await new Promise((ok) => setTimeout(ok, 200));
  const n = got.length; await new Promise((ok) => setTimeout(ok, 1300)); assert.equal(got.length, n);
  assert.equal((await again.ask('GET', `/lamps/${id}/api/state`)).status, 404);
});
test('wrong names, addresses and origins are refused', async (t) => {
  const { address } = await wled(t), m = await manager(t), add = (x) => m.ask('POST', '/api/lamps', { name: 'A', driver: 'wled', address, ...x });
  for (const x of [{ name: '' }, { driver: 'other' }, { address: 'example.com' }, { address: '8.8.8.8' }, { address: '127.0.0.1:0' }, { address: '127.0.0.1:80:1' }]) assert.equal((await add(x)).status, 400, JSON.stringify(x));
  assert.equal((await add({})).status, 200); assert.equal((await add({})).status, 409);
  assert.equal((await m.ask('POST', '/api/lamps', { name: 'B' }, { Origin: 'http://example.com' })).status, 403);
  assert.equal((await m.ask('POST', '/api/lamps', { name: 'B' }, { 'Content-Type': 'text/plain' })).status, 415);
});
test('one lamp with a bad file does not stop the others', async (t) => {
  const { address } = await wled(t), m = await manager(t, { imported: [{ id: 'one', driver: 'wled', address }, { id: 'two', driver: 'wled', address: '127.0.0.1:1' }] });
  m.stop(); writeFileSync(`${m.dir}/two.json`, '{');
  const again = await manager(t, { dir: m.dir }), { lamps } = (await again.ask('GET', '/api/lamps')).body;
  assert.equal(lamps[1].state, 'failed'); assert.notEqual(lamps[0].state, 'failed');
});
test('testing a connection only reads', async (t) => {
  const got = [], s = createServer((req, res) => { got.push(req.method); res.end(JSON.stringify({ brand: 'WLED', name: 'Desk', ver: '0.15', leds: { cct: true } })); }); t.after(() => s.close());
  const m = await manager(t), address = await listen(s);
  assert.equal((await m.ask('POST', '/api/test', { driver: 'wled', address })).body.found, 'Desk 0.15');
  assert.equal((await m.ask('POST', '/api/test', { driver: 'wled-rgb', address })).status, 502);
  assert.deepEqual(got, ['GET', 'GET']);
});
test('discovery recognises lamps with GET only, and leaves the others alone', async (t) => {
  const got = [], fake = async (answers) => { const s = createServer((req, res) => { got.push(req.method); const a = answers[req.url]; res.writeHead(a ? 200 : 404).end(JSON.stringify(a ?? {})); }); t.after(() => s.close()); return Number((await listen(s)).split(':')[1]); };
  const one = async (answers) => { const x = await identify('127.0.0.1', { 80: await fake(answers), 8899: 1 }); return [x.driver, x.name]; };
  assert.deepEqual(await one({ '/json/info': { brand: 'WLED', name: 'Desk', leds: { cct: false } } }), ['wled-rgb', 'Desk']);
  assert.deepEqual(await one({ '/api/state': { fw: '1.8.0', mode: 'AUTO' }, '/api/profile': { profile: { name: 'Reef' } } }), ['heliarch', 'Reef']);
  assert.equal((await one({}))[0], null);
  assert.ok(got.every((m) => m === 'GET'));
  assert.equal(await identify('127.0.0.1', { 80: 1, 8899: 1 }), null);
  assert.deepEqual([hostsOf('192.168.1.77/24').length, hostsOf('192.168.1.77/24')[0], hostsOf('192.168.1.77/24').at(-1), hostsOf('10.0.0.5')], [254, '192.168.1.1', '192.168.1.254', ['10.0.0.5']]);
  assert.throws(() => hostsOf('10.0.0.0/8'), /not wider/);
});
test('the driver of the skill works as written, and a bad one is left out', async (t) => {
  const text = readFileSync(new URL('../skills/heliarch-driver/SKILL.md', import.meta.url), 'utf8').match(/```js\n([\s\S]*?)```/)[1], dir = mkdtempSync(`${tmpdir()}/drivers-`), said = [], got = [];
  writeFileSync(`${dir}/my-lamp.mjs`, text); writeFileSync(`${dir}/broken.mjs`, 'export default () => ({ label: 1 })'); writeFileSync(`${dir}/wled.mjs`, text);
  await addFrom(dir, (x) => said.push(x)); t.after(() => { delete DRIVERS['my-lamp']; });
  assert.equal(said.filter((x) => x.includes('not loaded')).length, 2);
  const s = createServer(async (req, res) => { let b = ''; for await (const x of req) b += x; got.push([req.method, req.url, b]); res.end('{"model":"X1"}'); }); t.after(() => s.close());
  const address = await listen(s), m = await manager(t);
  assert.equal((await m.ask('POST', '/api/test', { driver: 'my-lamp', address })).body.found, 'X1');
  const lamp = createLamp({ id: 'mine', name: 'Mine', driver: 'my-lamp', address }, { now: clock().now, log: () => {} });
  await lamp.tick(); assert.match(got.at(-1)[2], /^{"b":\d+,"w":\d+}$/);
});
test('one file is all a type of lamp needs', async (t) => {
  const files = readdirSync(new URL('../commander/drivers/', import.meta.url)).map((f) => f.replace('.mjs', '')).sort();
  assert.deepEqual(Object.keys(DRIVERS).sort(), files);
  const m = await manager(t), { types } = (await m.ask('GET', '/api/lamps')).body;
  assert.deepEqual(types.map((x) => x.id).sort(), ['heliarch', ...files].sort());
  for (const x of types) assert.ok(x.label && x.it && (x.art || x.id === 'heliarch'), x.id);
  for (const f of ['shell.mjs', 'server.mjs', 'lamp.mjs', 'discover.mjs']) assert.doesNotMatch(readFileSync(new URL(`../commander/${f}`, import.meta.url), 'utf8'), /wled|xaqua|kessil/i, `${f} names a brand`);
});

// A lamp that answers as described: `reply` gives the JSON for a method and path, or nothing for a 404.
async function fake(t, reply) {
  const got = [], s = createServer(async (req, res) => { let b = ''; for await (const x of req) b += x; got.push([req.method, req.url, b && JSON.parse(b)]); const a = reply(req.method, req.url, b && JSON.parse(b)); res.writeHead(a ? 200 : 404).end(JSON.stringify(a ?? {})); });
  t.after(() => { s.close(); s.closeAllConnections(); });
  return { got, address: await listen(s) };
}
test('Xaqua: the first connection after a pause may be dropped, the second is not', async (t) => {
  let n = 0, got = '';
  const s = tcp((k) => { k.on('error', () => {}); if (!n++) return k.destroy(); k.on('data', (b) => { got += b; if (/\}\}$/.test(got)) k.end('HTTP/1.1 200 OK\nContent-Length: 2\n\n{}'); }); }); t.after(() => s.close());
  await DRIVERS.xaqua.send(await listen(s), DRIVERS.xaqua.frame({ amber: 1, blue: 2, white: 3 }));
  assert.equal(n, 2); assert.match(got, /"Amber":1,"Blue":2,"White":3,"Power":100/);
  n = -9; const dead = tcp((k) => { n++; k.on('error', () => {}); k.destroy(); }); t.after(() => dead.close());
  await assert.rejects(DRIVERS.xaqua.send(await listen(dead), {})); assert.equal(n, -7, 'two attempts, not more');
});
test('ReefLED: the first generation takes white and blue, the second temperature and intensity', async (t) => {
  const { frame, send, test: ask } = DRIVERS.reefled, levels = { white: 16.4, blue: 22, moon: 3 };
  for (const [model, body] of [['RSLED90', { white: 16, blue: 22, moon: 3 }], ['RSLED115', { kelvin: 14500, intensity: 22, moon: 3 }]]) {
    const { got, address } = await fake(t, (m, url) => (url === '/device-info' ? { hw_model: model, name: `${model}-1` } : url === '/manual' && {})), memory = {};
    assert.equal(await ask(address), `${model}-1`); assert.ok(got.every(([m]) => m === 'GET'));
    await send(address, frame(levels), memory); await send(address, frame(levels), memory);
    assert.deepEqual(got.slice(1), [['GET', '/device-info', ''], ['POST', '/manual', body], ['POST', '/manual', body]]);
  }
  const g2 = (white, blue) => { const { kelvin, intensity } = frame({ white, blue, moon: 0 }).g2; return [kelvin, intensity]; };
  assert.deepEqual([g2(100, 0), g2(0, 100), g2(100, 100), g2(0, 0)[1]], [[8000, 100], [23000, 100], [13500, 100], 0]);
  for (let b = 0; b <= 100; b++) { const [k] = g2(100 - b, b); assert.equal(k % (k < 10000 ? 200 : 500), 0); }
  const pump = await fake(t, (m, url) => url === '/device-info' && { hw_model: 'RSWAVE45' });
  await assert.rejects(ask(pump.address), /not a ReefLED/); await assert.rejects(send(pump.address, frame(levels), {}), /not a ReefLED/);
  assert.ok(pump.got.every(([m]) => m === 'GET'), 'another Red Sea device gets no command');
});
test('AI HD: its schedule is stopped only when it runs, and full is never above 100 %', async (t) => {
  const { frame, send, test: ask, channels } = DRIVERS['ai-hd'], all = (v) => Object.fromEntries(['uv', 'violet', 'royal_blue', 'blue', 'green', 'deep_red', 'white'].map((k) => [k, v]));
  const lamp = async (more = {}, colours = Object.keys(frame(all(0)))) => { let enable = true; return fake(t, (m, url, b) => ({ '/api/identity': { response_code: 0, product: 'Prime HD', firmware: '2.2.0', parent: '', ...more }, '/api/colors': { ...Object.fromEntries(colours.map((c) => [c, 0])), response_code: more.refuse && m === 'POST' ? 4 : 0 }, '/api/schedule/enable': { enable: m === 'PUT' ? (enable = b.enable) : enable, response_code: 0 } })[url]); };
  assert.equal(channels.length, 7);
  assert.deepEqual(frame({ ...all(100), deep_red: 12.34 }), { uv: 1000, violet: 1000, royal: 1000, blue: 1000, green: 1000, deep_red: 123, cool_white: 1000 });
  const { got, address } = await lamp();
  assert.equal(await ask(address), 'Prime HD 2.2.0'); assert.ok(got.every(([m]) => m === 'GET')); got.length = 0;
  await send(address, frame(all(5))); await send(address, frame(all(5)));
  assert.deepEqual(got.map(([m, url]) => `${m} ${url}`), ['GET /api/schedule/enable', 'PUT /api/schedule/enable', 'POST /api/colors', 'GET /api/schedule/enable', 'POST /api/colors']);
  assert.deepEqual(got[1][2], { enable: false });
  await assert.rejects(ask((await lamp({ parent: 'hydra26-1' })).address), /main lamp/);
  await assert.rejects(ask((await lamp({}, ['white', 'blue'])).address), /other channels/);
  await assert.rejects(send((await lamp({ refuse: true })).address, frame(all(5))), /refused/);
});
test('ReefLED and AI HD are recognised on the network', async (t) => {
  const at = async (reply) => Number((await fake(t, reply)).address.split(':')[1]), one = async (reply) => (await identify('127.0.0.1', { 80: await at(reply), 8899: 1 })).driver;
  assert.equal(await one((m, url) => url === '/device-info' && { hw_model: 'RSLED160', name: 'Reef' }), 'reefled');
  const seven = Object.fromEntries(['uv', 'violet', 'royal', 'blue', 'green', 'deep_red', 'cool_white'].map((c) => [c, 0]));
  assert.equal(await one((m, url) => ({ '/api/identity': { response_code: 0, product: 'Prime HD', firmware: '2.2.0', parent: '' }, '/api/colors': { ...seven, response_code: 0 } })[url]), 'ai-hd');
});
test('every sentence of a driver is translated', () => {
  const text = readFileSync(new URL('../web/i18n.mjs', import.meta.url), 'utf8');
  for (const f of ['reefled', 'ai-hd', 'xaqua']) for (const [, said] of readFileSync(new URL(`../commander/drivers/${f}.mjs`, import.meta.url), 'utf8').matchAll(/Error\('([A-Z][^']*\.)'\)/g)) assert.ok(text.includes(`'${said}':`), said);
});
