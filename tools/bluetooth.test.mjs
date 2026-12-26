// The Bluetooth lamps of Commander, against pretend lamps and a pretend adapter: no radio is ever touched.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { mkdtempSync, readFileSync, readdirSync } from 'node:fs';
import { createServer } from 'node:http';
import { BlockList } from 'node:net';
import { tmpdir } from 'node:os';
import { local, PLACE } from '../commander/adapter.mjs';
import { adapter, bridge } from '../commander/bluetooth.mjs';
import { DRIVERS } from '../commander/drivers.mjs';
import { createLamp } from '../commander/lamp.mjs';
import { createMobius, decode, encode, find, groupOf, PIPES, program, readAdvert, SERVICE } from '../commander/mobius.mjs';
import { createCommander } from '../commander/server.mjs';
import { BLE } from '../profile/ble.mjs';

const hex = (s) => Buffer.from(s, 'hex'), FULL = [1, 16, 17, 18, 19, 20, 21, 22, 23, 31, 32, 100, 101];
const advert = (tank, model = 195) => { const b = Buffer.alloc(25); b[0] = 2; b[1] = 2; b.writeUInt16LE(model, 2); b.writeUInt16LE(tank, 9); return b; };

// A lamp that answers as described by the reference; `told` is what it shows.
class Lamp {
  constructor(id, tank, rssi, more = {}) { Object.assign(this, { id, tank, rssi, kind: 1, channels: FULL, obeys: true, there: true, opened: 0, orders: [], on: false, in: Buffer.alloc(0), out: [], silent: 0, state: 3 }, more); }
  take(b, last) {
    this.in = Buffer.concat([this.in, b]); if (!last) return;
    const m = this.in; this.in = Buffer.alloc(0); assert.equal(m[1], 0xDE); const f = decode(m); assert.ok(f);
    if (this.silent) { this.silent--; return; }
    const a = f.payload.readUInt16LE(0), one = (v, list) => Buffer.concat([Buffer.from([0]), f.payload.subarray(0, 2), Buffer.from([0, list ? v.length : 1, list ? 1 : v.length]), Buffer.from(v)]);
    let p = Buffer.from([0]);
    if (f.op === 23) p = { 8: () => one([this.kind]), 104: () => one([this.state]), 108: () => one(this.groups ?? [3, 0, 0, 0, 0, 0, 0, 0x20]), 901: () => one(this.channels, true) }[a]();
    else { assert.equal(a, 407); const levels = {}; for (let i = 29; i < f.payload.length; i += 3) levels[f.payload[i]] = f.payload.readUInt16LE(i + 1); assert.deepEqual(Object.keys(levels).map(Number), [...this.channels].sort((x, y) => x - y)); this.orders.push({ to: m[5] >> 2, seconds: f.payload.readUInt16LE(11), levels }); if (this.obeys) this.state = 1; }
    this.out.push(encode(f.op, f.id, p, 0, 0xDF));
  }
}
const radioOf = (lamps, log = { busy: 0, most: 0, searches: 0 }) => ({ log,
  search: async () => { log.searches++; return lamps.filter((l) => l.there).map((l) => ({ id: l.id, data: advert(l.tank), rssi: l.rssi })); },
  open: async (id) => {
    const l = lamps.find((x) => x.id === id); l.opened++; if (!l.there) throw new Error('timeout'); l.on = true; log.most = Math.max(log.most, ++log.busy);
    return { piece: 20, up: () => l.on && l.there, close: async () => { if (l.on) { l.on = false; log.busy--; } }, write: async (b, last) => { if (!l.there) throw new Error('gone'); assert.ok(b.length <= 20); l.take(b, last); }, read: async () => l.out.shift() ?? null };
  } });
const quick = { pause: async () => {} };

test('byte for byte as the reference code', () => {
  assert.deepEqual(encode(23, 3, hex('8503 00ff'.replace(' ', ''))), hex('02de17030000000400850300ffed39'));
  const levels = { 18: 400, 17: 200, 16: 55, 22: 55 };
  assert.deepEqual(encode(24, 7, program(FULL, levels, 900), 62), hex('02de180700f8004400970100013f01000000010084030000000000000000000000000000000001e80310370011c8001290011300001400001500001637001700001f00002000006400006500009fc1'));
  const f = decode(hex('02df17030000001300008503000d010110111213141516171f206465e396')); assert.deepEqual([f.id, [...find(f.payload, 901)]], [3, FULL]);
});
test('the firmware and Commander use the same numbers', () => {
  const c = readFileSync(new URL('../firmware/heliarch/mobius.h', import.meta.url), 'utf8');
  for (const [name, uuid] of [['SERVICE', SERVICE], ['TX_DATA', PIPES.more], ['TX_FINAL', PIPES.last], ['RX_DATA', PIPES.part], ['RX_FINAL', PIPES.end]]) assert.equal(c.match(new RegExp(`${name} = "([^"]+)"`))[1].replaceAll('-', ''), uuid);
});
test('damaged messages and noise are not believed', () => {
  const good = hex('02df17030000001300008503000d010110111213141516171f206465e396');
  for (let i = 0; i < good.length; i++) { const b = Buffer.from(good); b[i] ^= 0x40; assert.equal(decode(b), null); assert.equal(decode(good.subarray(0, i)), null); }
  let x = 7; const dice = () => (x = (x * 48271) % 2147483647);
  for (let i = 0; i < 50000; i++) { const b = Buffer.from(Array.from({ length: dice() % 60 }, () => dice() & 255)); if (i % 2 && b.length > 11) { b[0] = 2; b.writeUInt16LE(b.length - 11, 7); } decode(b); find(b, 901); readAdvert(b); assert.ok(groupOf(b) < 64); }
  assert.deepEqual([readAdvert(advert(0x405F)), readAdvert(advert(0x0A)).tank, readAdvert(undefined)], [{ model: 195, tank: '405F' }, '000A', null]);
});

test('a light is held, and only that of the tank asked for', async () => {
  const mine = new Lamp('a', 0x405F, -80), near = new Lamp('b', 0x1234, -30), radio = radioOf([mine, near]), m = createMobius(radio, quick);
  assert.deepEqual((await m.look()).sort(), ['1234', '405F']); assert.equal(mine.opened + near.opened, 0, 'looking connects to nothing');
  assert.deepEqual((await m.show('405F', { 18: 300 }, 900)).channels, FULL); await m.show('405F', { 18: 310.4 }, 900);
  assert.deepEqual(mine.orders.map((o) => [o.to, o.seconds, o.levels[18], o.levels[1], o.levels[100]]), [[62, 900, 300, 1000, 0], [62, 900, 310, 1000, 0]]);
  assert.deepEqual([mine.opened, near.opened], [1, 0]); await m.close(); assert.equal(radio.log.busy, 0);
});
test('levels never go beyond the limits', () => { const p = program([1, 18, 17], { 18: 5000, 17: -3 }, 60); assert.deepEqual([p.readUInt16LE(30), p.readUInt16LE(33), p.readUInt16LE(36)], [1000, 1000, 0]); });
test('pumps are asked once and never commanded, however many are nearer', async () => {
  const pumps = Array.from({ length: 12 }, (_, i) => new Lamp(`p${i}`, 0x405F, -30 - i, { kind: 4 })), light = new Lamp('l', 0x405F, -90), m = createMobius(radioOf([...pumps, light]), quick);
  await m.show('405F', { 18: 1 }, 900); await m.close(); await m.show('405F', { 18: 2 }, 900); await m.close();
  assert.ok(pumps.every((p) => p.opened === 1 && !p.orders.length)); assert.equal(light.orders.length, 2);
});
test('commands that arrive together wait their turn', async () => {
  const a = new Lamp('a', 0x1111, -50), b = new Lamp('b', 0x2222, -50), radio = radioOf([a, b]), m = createMobius(radio, quick);
  await Promise.all([m.show('1111', { 18: 1 }, 900), m.show('2222', { 18: 2 }, 900), m.look(), m.show('1111', { 18: 3 }, 900)]);
  assert.deepEqual([a.orders.map((o) => o.levels[18]), b.orders.map((o) => o.levels[18]), radio.log.most], [[1, 3], [2], 1]); await m.close();
});
test('what goes wrong is said, and the next command starts afresh', async () => {
  const l = new Lamp('a', 0x405F, -50), radio = radioOf([l]), m = createMobius(radio, quick), show = () => m.show('405F', { 18: 5 }, 900);
  l.there = false; await assert.rejects(show(), /in range/); l.there = true; await show();
  l.there = false; await assert.rejects(show()); assert.equal(radio.log.busy, 0); l.there = true; await show();
  l.silent = 1; await show(); await m.close(); l.silent = 9; await assert.rejects(show(), /does not answer|does not accept/); l.silent = 0; await show(); await m.close();
  l.obeys = false; l.state = 3; await assert.rejects(show(), /own schedule/); l.obeys = true;
  l.groups = [1, 0, 0, 0, 0, 0, 0, 0]; await assert.rejects(show(), /not in a tank/);
});

// The adapter, on a pretend noble.
class Peripheral extends EventEmitter {
  constructor(lamp) { super(); this.lamp = lamp; this.id = lamp.id; this.rssi = lamp.rssi; this.state = 'disconnected'; this.mtu = 23; this.advertisement = { localName: 'MOBIUS', serviceUuids: [], manufacturerData: advert(lamp.tank) }; }
  connectAsync() { this.lamp.opened++; if (!this.lamp.deaf) { this.state = 'connected'; return Promise.resolve(); } this.state = 'connecting'; return new Promise(() => {}); }
  cancelConnect() { this.cancelled = (this.cancelled ?? 0) + 1; this.state = 'disconnected'; }
  async disconnectAsync() { assert.equal(this.state, 'connected', 'disconnecting does not end an attempt'); this.state = 'disconnected'; }
  async discoverSomeServicesAndCharacteristicsAsync() {
    const pipes = Object.fromEntries(Object.entries(PIPES).map(([k, uuid]) => [k, Object.assign(new EventEmitter(), { uuid, subscribeAsync: async () => {} })]));
    for (const k of ['more', 'last']) pipes[k].writeAsync = async (b, quiet) => { assert.equal(quiet, true); this.lamp.take(b, k === 'last'); for (let m; (m = this.lamp.out.shift());) { let i = 0; for (; i + 20 < m.length; i += 20) pipes.part.emit('data', m.subarray(i, i + 20)); pipes.end.emit('data', m.subarray(i)); } };
    return { characteristics: Object.values(pipes) };
  }
}
class Noble extends EventEmitter {
  constructor(lamps) { super(); this.all = lamps.map((l) => new Peripheral(l)); this.scanning = false; }
  async waitForPoweredOnAsync() { if (this.dead) throw new Error('timeout'); }
  async startScanningAsync() { this.scanning = true; for (const p of this.all) this.emit('discover', p); this.emit('discover', { id: 'tv', rssi: -10, advertisement: { localName: 'TV', serviceUuids: ['180f'] } }); this.emit('discover', { id: 'x', rssi: -10 }); }
  async stopScanningAsync() { this.scanning = false; }
}
const fast = (noble) => adapter({ load: async () => noble, listen: 1, pause: async () => {} });
test('through noble: messages in pieces, scan stopped, connection closed', async () => {
  const l = new Lamp('a', 0x405F, -50), noble = new Noble([l]), m = createMobius(fast(noble), quick);
  assert.deepEqual(await m.look(), ['405F']); assert.equal(noble.scanning, false);
  await m.show('405F', { 18: 321 }, 900); assert.equal(l.orders[0].levels[18], 321); await m.close(); assert.equal(noble.all[0].state, 'disconnected');
});
test('a lamp that never answers is given up, and the adapter goes on with the others', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const deaf = new Lamp('a', 0x405F, -30, { deaf: true }), good = new Lamp('b', 0x405F, -60), noble = new Noble([deaf, good]), m = createMobius(fast(noble), quick);
  let done = false; const job = m.show('405F', { 18: 5 }, 900).finally(() => { done = true; });
  for (let i = 0; i < 100 && !done; i++) { t.mock.timers.tick(1000); for (let k = 0; k < 20; k++) await Promise.resolve(); }
  await job; assert.deepEqual([noble.all[0].cancelled, deaf.orders.length, good.orders.length], [1, 0, 1]);
});
test('a scan that never starts does not stop everything', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const noble = new Noble([]); noble.startScanningAsync = () => new Promise(() => {}); let said; fast(noble).search().catch((e) => { said = e.message; });
  for (let i = 0; i < 10 && !said; i++) { t.mock.timers.tick(1000); for (let k = 0; k < 20; k++) await Promise.resolve(); } assert.match(said, /does not work/);
});
test('one command has an end, however many lamps do not answer', async () => {
  let clock = 0; const many = Array.from({ length: 20 }, (_, i) => new Lamp(`x${i}`, 0x405F, -40 - i)), radio = radioOf(many), open = radio.open; radio.open = async (id) => { clock += 12000; await open(id); throw new Error('timeout'); };
  await assert.rejects(createMobius(radio, { ...quick, now: () => clock }).show('405F', { 18: 1 }, 900)); assert.ok(clock <= 60000, `${clock}`);
});
test('no library, no adapter: it is said in words', async () => {
  await assert.rejects(adapter({ load: async () => { throw new Error('ERR_MODULE_NOT_FOUND'); } }).search(), /npm install/);
  const noble = new Noble([]); noble.dead = true; await assert.rejects(fast(noble).search(), /No Bluetooth adapter/);
});

// The adapter over the network, and Commander in front of it.
const listen = (t, handler) => new Promise((ok) => { const s = createServer(handler); t.after(() => { s.close(); s.closeAllConnections(); }); s.listen(0, '127.0.0.1', () => ok(`127.0.0.1:${s.address().port}`)); });
const shared = async (t, lamps) => listen(t, bridge(fast(new Noble(lamps)), { log: () => {} }));
test('the adapter does only its two jobs, and not for a page of the browser', async (t) => {
  const l = new Lamp('a', 0x405F, -50), at = await shared(t, [l]), go = async (method, path, body, headers = {}) => { const r = await fetch(`http://${at}${path}`, { method, headers, body: body && JSON.stringify(body) }); return [r.status, await r.json()]; };
  assert.equal((await go('GET', '/v1/info'))[1].bluetooth, 'heliarch'); assert.equal((await go('POST', '/v1/other', {}))[0], 404);
  assert.equal((await go('POST', '/v1/show', { tank: '405F', levels: { 18: 1 }, seconds: 900 }, { Origin: 'http://example.com' }))[0], 403);
  for (const bad of [{ tank: '405f' }, { tank: '405F', seconds: 1, levels: {} }, { tank: '405F', seconds: 900 }, { tank: '405F', seconds: 900, levels: { 1: 5 } }, { tank: '405F', seconds: 900, levels: { 100: 5 } }, { tank: '405F', seconds: 900, levels: { 18: 1001 } }, { tank: '405F', seconds: 900, levels: { 18: 'x' } }, { tank: '405F', seconds: 1e6, levels: {} }]) assert.match((await go('POST', '/v1/show', bad))[1].error, /not a command/, JSON.stringify(bad));
  assert.equal((await go('POST', '/v1/show', { x: 'y'.repeat(5000) }))[0], 413); assert.equal(l.opened, 0);
});
test('with a key, only who has it is served', async (t) => {
  const l = new Lamp('a', 0x405F, -50), at = await listen(t, bridge(fast(new Noble([l])), { key: 'K', log: () => {} })), d = DRIVERS['ecotech-radion'];
  await assert.rejects(d.test(`${at}/405F`), /key/); process.env.BLUETOOTH_KEY = 'K'; try { assert.equal(await d.test(`${at}/405F`), 'Radion, 405F'); } finally { delete process.env.BLUETOOTH_KEY; }
});
test('a day in Commander reaches the lamp through the adapter, and its limits reach the app', async (t) => {
  const l = new Lamp('a', 0x405F, -50, { channels: [1, 16, 17, 18, 19] }), at = await shared(t, [l]), c = { t: +new Date(2026, 5, 1, 14, 0) }, lamp = createLamp({ id: 'radion', name: 'Radion', driver: 'ecotech-radion', address: `${at}/405F` }, { now: () => new Date(c.t), log: () => {} });
  await lamp.tick(); const n = BLE['ecotech-radion'].channels; assert.deepEqual([l.orders.length, l.orders[0].seconds, l.orders[0].levels[n.royal_blue] > 0], [1, 900, true]);
  c.t += 61000; await lamp.tick(); assert.equal(l.orders.length, 2, 'told again before it forgets');
  lamp.request('POST', '/api/fields', { values: { royal_blue: 12 } }); c.t += 6000; await lamp.tick(); assert.equal(l.orders.at(-1).levels[n.royal_blue], 120);
  const s = lamp.request('GET', '/api/state'), d = lamp.request('GET', '/api/device');
  assert.deepEqual([s.missing, s.fields.ble_fault, d.gateway.without, d.fields.some((f) => f.id === 'effect'), d.fields.some((f) => f.id === 'offline_fault')], [['uv', 'violet', 'red', 'moon'], false, ['effects'], false, false]);
  lamp.stop();
});
test('without the tank nothing is commanded', async (t) => {
  const l = new Lamp('a', 0x405F, -50), at = await shared(t, [l]), d = DRIVERS['ecotech-radion'], lamp = createLamp({ id: 'radion', name: 'Radion', driver: 'ecotech-radion', address: at }, { log: () => {} });
  await lamp.tick(); const s = lamp.request('GET', '/api/state'); assert.deepEqual([l.opened, s.fields.ble_fault, s.faults[0].id], [0, true, 'ble']); lamp.stop();
  await assert.rejects(d.test(at), (e) => e.args[0] === '405F' && e.args[1] === `${at}/405F`); await assert.rejects(d.test(`${at}/1234`), (e) => e.args[1] === `${at}/405F`);
  assert.equal(await d.test(`${at}/405f`), 'Radion, 405F'); assert.equal(l.opened, 0, 'the test only listens'); assert.equal(await d.find.name(at) !== null, true);
});
test('Commander takes the addresses of an adapter only for Bluetooth lamps', async (t) => {
  const home = new BlockList(); home.addSubnet('127.0.0.0', 8); const l = new Lamp('a', 0x405F, -50), at = await shared(t, [l]), c = await createCommander({ dir: mkdtempSync(`${tmpdir()}/commander-`), home, log: () => {} }), here = await listen(t, c.handler); t.after(() => c.close());
  const post = async (path, body) => { const r = await fetch(`http://${here}${path}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }); return [r.status, await r.json()]; };
  const [status, said] = await post('/api/test', { driver: 'ecotech-radion', address: at }); assert.deepEqual([status, said.args], [502, ['405F', `${at}/405F`]]);
  assert.deepEqual(await post('/api/test', { driver: 'ecotech-radion', address: `${at}/405F` }), [200, { found: 'Radion, 405F' }]);
  for (const address of ['usb/40', 'other/405F', '8.8.8.8/405F', '127.0.0.1:0/405F', '']) assert.equal((await post('/api/lamps', { name: 'R', driver: 'ecotech-radion', address }))[0], 400, address);
  assert.equal((await post('/api/lamps', { name: 'W', driver: 'wled', address: 'usb/405F' }))[0], 400);
  assert.equal((await post('/api/lamps', { name: 'R', driver: 'ecotech-radion', address: `${at}/405f` }))[0], 200); assert.equal((await post('/api/lamps', { name: 'R2', driver: 'ecotech-radion', address: `${at}/405F` }))[0], 409);
  assert.equal((await post('/api/lamps', { name: 'R3', driver: 'ecotech-radion', address: 'usb/405F' }))[0], 409, 'the same tank through another adapter');
  assert.equal((await post('/api/lamps', { name: 'R4', driver: 'ecotech-radion', address: at }))[0], 400, 'without the tank'); assert.equal((await post('/api/test', { driver: 'ecotech-radion', address: `${at}/405f` }))[0], 200);
  for (const [text, ok] of [['usb', true], ['USB/405F', true], ['192.168.1.20', true], ['192.168.1.20:9000/12ab', true], ['usb/405FF', false], ['http://x', false]]) assert.equal(PLACE.test(text), ok, text);
});
test('the adapter of this computer is a process of its own, started again when it dies', async () => {
  const made = [], start = () => { const p = new EventEmitter(); made.push(p); return p; };
  const first = local(start), again = local(start); made[0].emit('message', 5001); assert.deepEqual([await first, await again, made.length], [5001, 5001, 1]);
  made[0].emit('exit'); const next = local(start); made[1].emit('message', 5002); assert.equal(await next, 5002);
  made[1].emit('exit'); const failed = local(start); made[2].emit('error', new Error('EAGAIN')); await assert.rejects(failed, /does not work/);
});
test('every sentence is in Italian too', () => {
  const words = readFileSync(new URL('../web/i18n.mjs', import.meta.url), 'utf8');
  for (const f of ['mobius.mjs', 'bluetooth.mjs', 'adapter.mjs', 'drivers/ecotech-radion.mjs']) for (const [, s] of readFileSync(new URL(`../commander/${f}`, import.meta.url), 'utf8').matchAll(/(?:oops|Error)\('([A-Z][^']*[.])'/g)) assert.ok(words.includes(`'${s}':`), s);
  assert.ok(readdirSync(new URL('../commander/drivers', import.meta.url)).includes('ecotech-radion.mjs'));
});
