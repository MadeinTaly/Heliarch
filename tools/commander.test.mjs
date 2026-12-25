import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { createServer as tcp } from 'node:net';
import { readFileSync } from 'node:fs';
import { parse } from 'yaml';
import { DRIVERS } from '../commander/drivers.mjs';
import { createLamp } from '../commander/lamp.mjs';
import { proxy } from '../commander/proxy.mjs';

const { lamps: [reef, strip, xaqua] } = parse(readFileSync(new URL('../commander/lamps.example.yaml', import.meta.url), 'utf8'));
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
  assert.throws(() => createLamp({ ...strip, channels: [strip.channels[0]] }), /needs the channels/);
  const d = createLamp(strip).request('GET', '/api/device');
  assert.ok(!d.fields.some((f) => ['rssi', 'cycle'].includes(f.id)));
});

test('an ESP32 with Heliarch answers through Commander, and only its interface does', async (t) => {
  const got = [], esp = createServer(async (req, res) => { let b = ''; for await (const x of req) b += x; got.push([req.method, req.url, req.headers.authorization, b]); res.writeHead(req.url === '/api/device' ? 404 : 200, { 'Content-Type': 'application/json' }).end('{"fw":"1"}'); });
  const front = createServer(proxy(await listen(esp))), url = `http://${await listen(front)}`; t.after(() => { esp.close(); front.close(); });
  assert.equal((await fetch(`${url}/api/device`)).status, 404);
  assert.deepEqual(await (await fetch(`${url}/api/state?x=1`)).json(), { fw: '1' });
  await fetch(`${url}/api/color`, { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: 'Basic eA==' }, body: '{"B":1}' });
  assert.deepEqual(got.at(-1), ['POST', '/api/color', 'Basic eA==', '{"B":1}']);
  const n = got.length; assert.equal((await fetch(`${url}/api/color`, { method: 'POST', body: 'x' })).status, 415); assert.equal((await fetch(`${url}/wifi`)).status, 404); assert.equal(got.length, n);
  esp.close(); esp.closeAllConnections(); assert.equal((await fetch(`${url}/api/state`)).status, 502);
  assert.equal(reef.driver, 'heliarch');
});
test('every lamp of the example is accepted', () => {
  const { lamps } = parse(readFileSync(new URL('../commander/lamps.example.yaml', import.meta.url), 'utf8'));
  for (const l of lamps.filter((x) => x.driver !== 'heliarch')) assert.ok(createLamp(l).request('GET', '/api/device').fields.length);
  assert.deepEqual([...new Set(lamps.map((l) => l.driver))].sort(), ['heliarch', ...Object.keys(DRIVERS)].sort());
});
