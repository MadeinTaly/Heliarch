import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { parse } from 'yaml';
import { firmware } from '../app/firmware.mjs';
import { check } from '../profile/check.mjs';
import { compile, header } from '../profile/compile.mjs';
import { describe } from '../profile/describe.mjs';
import { BLE, can, fits, forChip } from '../profile/ble.mjs';
import { BOARDS } from '../profile/read.mjs';
import { fromYaml, toYaml } from '../profile/yaml.mjs';
import { createDevice } from '../tools/device.mjs';
import { available } from '../web/update.mjs';

const text = readFileSync(new URL('../profiles/ecotech-radion.yaml', import.meta.url), 'utf8'), radion = (change = () => {}) => { const p = parse(text); change(p); return p; };
const wrong = (change, why) => assert.match(check(radion(change)).join('\n'), why);

test('a Radion is a profile without pins, imported like the others', () => {
  const { errors, body } = fromYaml(text), { config } = body;
  assert.deepEqual(errors, []);
  assert.equal(config.chip, 'esp32-ble'); assert.ok(config.lights.every((l) => l.pin === -1));
  assert.deepEqual(config.lights.map((l) => l.ble), [[21], [23], [18], [17], [19], [20], [16, 22], [30, 31, 32]]);
  assert.deepEqual(config.ble, { device: 'ecotech-radion', hold_min: 15 }); assert.equal(config.day.reduce((n, s) => n + s[1], 0), 86400);
  assert.match(header(radion()).text, /#define P_CONFIG .*esp32-ble/);
});
test('on the first setup the sample fits the chip it is on, and never a device on wires', () => {
  for (const chip of ['esp32-ble', 'esp32s3-ble', 'esp32c3-ble']) assert.equal(fromYaml(forChip(text, chip)).body.config.chip, chip);
  const reef = readFileSync(new URL('../profiles/reef-simple.yaml', import.meta.url), 'utf8');
  assert.equal(forChip(text, 'esp32s3'), text); for (const chip of ['esp32c3', 'esp32-ble']) assert.equal(forChip(reef, chip), reef);
});
test('the blocks of the profile decide what the complete image becomes', () => {
  const chip = (file, board) => { const p = parse(readFileSync(new URL(`../profiles/${file}.yaml`, import.meta.url), 'utf8')); if (board) p.board = board; return compile(p).config.chip; };
  assert.deepEqual([chip('ecotech-radion'), chip('reef-simple')], ['esp32-ble', 'esp32c3']);
  assert.ok(fits(chip('reef-simple'), 'esp32c3-ble') && fits(chip('reef-simple'), 'esp32c3') && fits(chip('ecotech-radion'), 'esp32-ble'));
  assert.ok(!fits(chip('ecotech-radion'), 'esp32') && !fits(chip('reef-simple'), 'esp32-ble') && !fits(chip('ecotech-radion'), 'esp32s3-ble'));
});
test('its tank travels in capitals, and the export gives the same configuration back', () => {
  const p = radion((x) => { Object.assign(x.ble_gateway, { tank: '405f', hold_min: 30 }); });
  assert.deepEqual(check(p), []); assert.deepEqual(compile(p).config.ble, { device: 'ecotech-radion', tank: '405F', hold_min: 30 });
  assert.deepEqual(compile(parse(toYaml(p))).config, compile(p).config);
});
test('a day left out is a plain one, without effects', () => {
  const p = radion((x) => { delete x.schedule; delete x.cycles; });
  assert.deepEqual([check(p), compile(p).err], [[], []]); assert.ok(!describe(p).fields.some((f) => f.id === 'effect'));
});
test('what a Radion cannot have is refused, with the reason', () => {
  wrong((p) => { p.channels[0].pin = 4; }, /exactly one/);
  wrong((p) => { delete p.channels[0].ble; }, /exactly one/);
  wrong((p) => { p.channels[0] = { pin: 4, color: 'red' }; }, /every output is a light of the lamp/);
  wrong((p) => { p.channels[0].ble = 'pink'; }, /has no "pink"/);
  wrong((p) => { p.channels[0].ble = 'violet'; }, /same colour/);
  wrong((p) => { p.lamp = { freq_hz: 1000 }; }, /its own LED drivers/);
  wrong((p) => { p.lamp = { relay: { pin: 4 } }; }, /its own LED drivers/);
  wrong((p) => { p.ble_gateway.tank = 'mine'; }, /tank/);
  wrong((p) => { p.ble_gateway.hold_min = 4; }, /hold_min/);
  wrong((p) => { p.effects = ['clouds']; }, /cannot do them/);
  wrong((p) => { p.board = { model: 'lolin-s2-mini' }; }, /no Bluetooth/);
  const reef = parse(readFileSync(new URL('../profiles/reef-simple.yaml', import.meta.url), 'utf8'));
  assert.equal(compile(reef).config.chip, 'esp32c3'); assert.ok(compile(reef).config.lights.every((l) => !l.ble && l.pin >= 0));
  wrong((p) => { delete p.ble_gateway; }, /ble_gateway.device/); wrong((p) => { p.ble_gateway.device = 'other'; }, /ble_gateway/); wrong((p) => { p.ble_gateway = {}; }, /device/);
});
test('the numbers of the colours are unique, and never those of brightness or weather', () => {
  for (const { channels } of Object.values(BLE)) { const n = Object.values(channels); assert.equal(new Set(n).size, n.length); assert.ok(n.every((x) => x >= 16 && x < 100)); }
});
test('schema, firmware and README know every device of ble.json', () => {
  const read = (f) => readFileSync(new URL(`../${f}`, import.meta.url), 'utf8'), names = Object.keys(BLE);
  assert.deepEqual(JSON.parse(read('profile.schema.json')).properties.ble_gateway.properties.device.enum, names);
  assert.deepEqual([...read('firmware/heliarch/core.h').match(/BLE_DEVICES\[\] = \{(.*?)\}/)[1].matchAll(/"(.*?)"/g)].map((m) => m[1]), names);
  for (const n of names) { assert.ok(read('README.md').includes(`\`${n}\``), n); assert.equal(parse(read(`profiles/${n}.yaml`)).ble_gateway.device, n); }
});
test('the app shows a lamp out of reach', async () => {
  const profile = radion(), { config } = compile(profile), out = Object.fromEntries(config.lights.map((l) => [l.key, 5]));
  const app = async (fault) => { const ask = await firmware(async (method, path) => ({ '/api/profile': { fw: '1.8.0', chip: config.chip, profile }, '/api/config': { nickname: '', theme: '', gamma: 1 }, '/api/tank': { tank: null },
    '/api/state': { time: '12:00:00', time_ok: true, mode: 'AUTO', base: out, out, masterPower: 100, fan: {}, ble: { state: 'fault', fault } } })[path]); return ask('GET', '/api/state'); };
  const [bad, good] = [await app(true), await app(false)];
  assert.deepEqual([bad.fields.ble_fault, bad.faults[0].id, good.fields.ble_fault, good.faults.length], [true, 'ble', false, 0]);
  assert.equal(createDevice(profile).request('GET', '/api/state').fields.ble_fault, false);
});
test('an update is offered only to its own kind of device', async () => {
  const dir = mkdtempSync(`${tmpdir()}/release-`); for (const k of ['esp32', 'esp32-ble', 'esp32c3']) writeFileSync(`${dir}/heliarch-9.0.0-${k}.bin`, Buffer.from([0xe9, k.length]));
  execFileSync(process.execPath, [new URL('./release.mjs', import.meta.url).pathname, dir, '9.0.0', 'x']);
  const get = async () => new Response(readFileSync(`${dir}/latest.json`)), file = async (chip) => (await available({ fw: '1.8.0', chip }, get))?.file.split('/').at(-1);
  assert.deepEqual([await file('esp32'), await file('esp32-ble'), await file('esp32c3-ble')], ['heliarch-9.0.0-esp32.bin', 'heliarch-9.0.0-esp32-ble.bin', undefined]);
});

// Every device of the catalogue on every board with Bluetooth, one colour at a time and all it can take.
for (const [device, { channels, without }] of Object.entries(BLE)) test(`${device} works on every board with Bluetooth, colour by colour`, () => {
  const names = Object.keys(channels), make = (model, list, more = {}) => ({ heliarch: 1, id: 'mine', name: 'Mine', kind: 'marine', board: { model }, ble_gateway: { device }, channels: list, ...more });
  assert.ok(Array.isArray(without) && without.every((x) => ['effects'].includes(x)));
  for (const [model, { chip }] of Object.entries(BOARDS)) {
    const p = make(model, names.slice(0, 8).map((ble) => ({ ble, color: 'blue', name: ble.replaceAll('_', ' ') })));
    if (['esp8266', 'esp32s2'].includes(chip)) { assert.match(check(p).join(), /no Bluetooth/); continue; }
    assert.deepEqual([check(p), compile(p).err, compile(p).config.chip], [[], [], `${chip}-ble`], model);
  }
  for (const ble of names) assert.deepEqual(compile(make('esp32-devkitc', [{ ble, color: 'blue' }])).config.lights[0].ble, [channels[ble]]);
  for (const [n, bad] of [[4, false], [5, true]]) assert.equal(check(make('esp32-devkitc', [{ ble: names.slice(0, n), color: 'blue' }])).length > 0, bad);
  assert.match(compile(make('esp32-devkitc', names.slice(0, 9).map((ble) => ({ ble, color: 'blue', name: ble })))).err.join(), /at most 8/);
  const p = make('esp32-devkitc', [{ ble: names[0], color: 'blue' }]); assert.equal(can(p, 'effects'), !without.includes('effects')); assert.equal(compile(p).config.effects_enabled, can(p, 'effects'));
});
test('a device on wires can do everything', () => { const p = parse(readFileSync(new URL('../profiles/reef-simple.yaml', import.meta.url), 'utf8')); p.effects = ['clouds']; assert.ok(can(p, 'effects') && !describe(p).gateway && describe(p).fields.some((f) => f.id === 'effect')); });

// A stand-in for the gateway: it keeps the day and the last command, and answers like firmware/.
function gateway(ble = {}) {
  const profile = radion(), { config } = compile(profile), names = config.lights.map((l) => l.id), calls = [], clock = (s) => new Date(s * 1000).toISOString().slice(11, 19), side = (v) => Object.fromEntries(names.map((n, i) => [n, v[i]]));
  let list = config.day.map(([s, d, a, b]) => ({ From: side(a), To: side(b), DeltaSeconds: d, Time: clock(s) })), src = {}, out = Object.fromEntries(config.lights.map((l) => [l.key, 0])), mode = 'AUTO';
  const answers = {
    'GET /api/profile': () => ({ configured: true, fw: '1.8.0', chip: config.chip, revert: false, profile }), 'GET /api/schedule': () => ({ ColorTransitionList: list }), 'GET /api/schedule?src=1': () => src, 'GET /api/tank': () => ({ tank: null }),
    'POST /api/schedule': (b) => { list = b.ColorTransitionList; src = b; }, 'GET /api/config': () => ({ nickname: '', theme: '', gamma: 1, tz: 'UTC0', tz_name: 'UTC', mqtt: '', ui_url: config.ui_url }), 'POST /api/color': ({ hold_min, fade_ms, keep_exp, ...c }) => { out = { ...out, ...c }; mode = 'MANUAL'; }, 'POST /api/auto': () => { mode = 'AUTO'; },
    'GET /api/state': () => ({ fw: '1.8.0', time: '12:00:00', time_ok: true, mode, base: out, out, masterPower: 100, effect: null, temp: null, fan: { pct: -1 }, thermal: {}, uptime: 5, rssi: -60, exp: { active: false }, manual_left_s: 0, ble: { state: 'ok', fault: false, missing: [], ...ble } })
  };
  return { profile, calls, ask: async (method, path, body) => { calls.push([method, path, body]); return structuredClone(answers[`${method} ${path}`]?.(body) ?? { ok: true }); } };
}
test('the app drives the gateway: day, levels by hand, off and back', async () => {
  const { profile, calls, ask } = gateway(), go = await firmware(ask), device = await go('GET', '/api/device');
  assert.deepEqual([device.gateway.without, device.fields.some((f) => f.id === 'effect'), device.fields.filter((f) => f.role === 'light').length], [['effects'], false, 8]);
  assert.deepEqual((await go('GET', '/api/schedule')).points, profile.schedule.points);
  const points = structuredClone(profile.schedule.points); points[1].values.royal_blue = 44; points[1].ramp_min = 45; await go('POST', '/api/schedule', { points });
  assert.deepEqual((await go('GET', '/api/schedule')).points, points); assert.deepEqual(check((await go('GET', '/api/profile')).profile), []);
  await go('POST', '/api/fields', { values: { royal_blue: 12 } }); assert.deepEqual(calls.at(-1), ['POST', '/api/color', { royal_blue: 12, hold_min: 0, fade_ms: 300, keep_exp: true }]);
  let s = await go('GET', '/api/state'); assert.deepEqual([s.mode, s.fields.royal_blue, s.missing], ['manual', 12, undefined]);
  await go('POST', '/api/fields', { values: { mode: 'off' } }); s = await go('GET', '/api/state'); assert.equal(s.mode, 'off');
  await go('POST', '/api/auto', {}); s = await go('GET', '/api/state'); assert.equal(s.mode, 'auto');
});
test('the app says which colours the lamp turned out not to have', async () => {
  const go = await firmware(gateway({ missing: ['uv', 'moon'] }).ask); assert.deepEqual((await go('GET', '/api/state')).missing, ['uv', 'moon']);
});
test('every new sentence is in Italian too', () => {
  const read = (f) => readFileSync(new URL(`../${f}`, import.meta.url), 'utf8'), words = read('web/i18n.mjs');
  for (const s of ['Lamp not reachable over Bluetooth', 'This lamp does not have: {0}.', 'It has no effects.', 'Commanded over Bluetooth: a change takes a few seconds to arrive.', '{0}. It goes back to its own schedule by itself. Is its own app open?']) { assert.ok(words.includes(`'${s}':`), s); assert.ok((read('app/app.mjs') + read('profile/describe.mjs')).includes(s), s); }
});
