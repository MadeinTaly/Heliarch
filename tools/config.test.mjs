import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { parse } from 'yaml';
import { check, describe, GAP, resolve } from './core.mjs';
import { simulate } from './sim.mjs';
import { fromYaml, ORDER, readTank, toYaml, toSlots as lampSlots } from '../web/config.mjs';
import { createDevice } from './device.mjs';
import { adopt, parts, toPoints, toSlots } from '../web/day.mjs';
import { newer } from '../web/update.mjs';
import { firmware } from '../app/firmware.mjs';
import { compile } from './header.mjs';

const text = (f) => readFileSync(new URL(`../profiles/${f}`, import.meta.url), 'utf8'), files = readdirSync(new URL('../profiles', import.meta.url));
const load = (f) => { const p = resolve(parse(text(f))), fields = describe(p).fields, points = p.schedule?.points ?? []; return { p, points, kinds: parts(points, fields) }; };
const order = (list) => [...list].sort((a, b) => a.at.localeCompare(b.at));

for (const f of files) {
  test(`${f} survives export and import`, () => { const back = fromYaml(toYaml(parse(text(f))), { runs: false }); assert.deepEqual(back.errors, []); assert.deepEqual(back.profile, parse(text(f))); });
  test(`the day of ${f} survives the editor`, () => { const { points, kinds } = load(f); assert.deepEqual(toPoints(toSlots(points, kinds), kinds), order(points)); });
}
test('a slot shows what the slots before it have set', () => {
  const fields = [{ id: 'sun', type: 'number' }, { id: 'uvb', type: 'boolean' }, { id: 'mist', type: 'boolean' }], points = [{ at: '08:00', values: { sun: 60 }, ramp_min: 30 }, { at: '10:00', values: { uvb: true } }, { at: '10:00', values: { mist: true }, for_s: 20 }, { at: '16:00', values: { uvb: false } }, { at: '20:00', values: { sun: 0 } }];
  const kinds = parts(points, fields), slots = toSlots(points, kinds);
  assert.deepEqual(slots.map((s) => [s.values.sun, s.values.uvb, s.values.mist__s]), [[60, false, 0], [60, true, 20], [60, false, 0], [0, false, 0]]);
  // Raising the morning raises what follows, up to the slot that sets its own value.
  const edited = adopt(slots.map((s) => (s.time === '08:00' ? { ...s, values: { ...s.values, sun: 80 } } : s)), slots, kinds);
  assert.deepEqual(edited.map((s) => s.values.sun), [80, 80, 80, 0]);
  assert.deepEqual(toPoints(edited, kinds)[0], { at: '08:00', values: { sun: 80 }, ramp_min: 30 });
  assert.deepEqual(toPoints(edited, kinds).slice(1), order(points).slice(1));
});
test('two points may share a minute only for different outputs', () => {
  const p = parse(text('terrarium.yaml')), id = Object.keys(p.schedule.points[0].values)[0];
  p.schedule.points.push({ ...p.schedule.points[0], values: { [id]: p.schedule.points[0].values[id] } });
  assert.match(check(p).join(), /two points at/);
});
test('passwords leave the profile before it is stored', () => {
  const p = parse(text('lamp-tc664.yaml')); p.firmware = { password: 'portal-pass', wifi: { ssid: 'net', password: 'network-pass' }, title: 'Lamp' };
  p.presets = [{ id: 'dim', label: 'Dim', points: p.schedule.points }]; p.schedule.points[2].effect = { name: 'clouds', intensity: 40 };
  const { errors, body } = fromYaml(toYaml(p));
  assert.deepEqual(errors, []);
  assert.doesNotMatch(JSON.stringify([body.config, body.profile, body.days]), /portal-pass|network-pass/);
  assert.deepEqual(body.secrets, { ssid: 'net', pass: 'network-pass', password: 'portal-pass' });
  assert.deepEqual(body.config.fx, [[13 * 3600, 4 * 3600, 'clouds', 40, 50]]);
  assert.equal(body.days.days[0].fasce.length, 6);
});
test('the slots of the lamp editor carry the ramp that follows', () => {
  const [a, b] = lampSlots([{ at: '20:00', values: { blue: 0 }, ramp_min: 45 }, { at: '08:00', values: { blue: 90 }, ramp_min: 60, name: 'Noon' }], { B: 'blue' });
  assert.deepEqual([a.time, a.label, a.color], ['08:00', 'Noon', { B: 90, F: true, T: true, I: 0, O: 45 }]);
  assert.equal(b.color.O, 60);
});
test('a channel is a pin and a colour', () => {
  const p = { heliarch: 1, id: 'mine', name: 'Mine', kind: 'marine', board: { chip: 'esp32' }, channels: [{ pin: 19, color: 'red' }, { pin: 18, color: 'red' }, { pin: 17, color: '660nm' }, { pin: 16, color: '4000K', name: 'Daylight 2' }] };
  assert.deepEqual(check(p), []);
  const whole = resolve(p), { errors, body } = fromYaml(toYaml(p));
  assert.deepEqual(whole.outputs.map((o) => [o.id, o.pin, o.peak_nm ?? o.cct_k]), [['red', 19, 625], ['red_2', 18, 625], ['light_660nm', 17, 660], ['daylight_2', 16, 4000]]);
  assert.deepEqual([errors, body.config.lights.length, body.profile.channels], [[], 4, p.channels]);
  for (const [bad, why] of [[{ pin: 19, color: 'pink' }, /color/], [{ pin: 6, color: 'red' }, /not safe/], [{ pin: 34, color: 'red' }, /input only/]]) assert.match(check({ ...p, channels: [bad] }).join(), why);
});
test('a relay feeds the lights', () => {
  const p = { heliarch: 1, id: 'mine', name: 'Mine', kind: 'marine', board: { chip: 'esp32' }, channels: [{ pin: 19, color: 'white', freq_hz: 19531 }], relay: { pin: 12, active_low: true } };
  const { errors, body } = fromYaml(toYaml(p));
  assert.deepEqual([errors, body.config.relay, body.config.pwm_hz, body.profile.relay], [[], { pin: 12, low: true }, 19531, p.relay]);
  for (const [pin, why] of [[19, /already used/], [34, /input only/], ['IO12', /no pin labelled/]]) assert.match(check({ ...p, relay: { pin } }).join(), why);
});
test('nickname, theme and tank change on the device and come back in the export', async () => {
  const p = { heliarch: 1, firmware: { mqtt: 'mqtt://broker' }, board: { chip: 'esp32' }, channels: [{ pin: 19, color: 'white' }], kind: 'freshwater', name: 'Mine', id: 'mine' }, d = createDevice(p), tank = { decor: [{ what: 'branch', at: [0, 0] }] };
  assert.deepEqual([d.request('GET', '/api/device').nickname, d.request('GET', '/api/device').theme], ['', '']);
  d.request('POST', '/api/config', { nickname: 'Fresh', theme: 'discus' }); d.request('POST', '/api/tank', { tank });
  const { profile } = d.request('GET', '/api/profile'); assert.deepEqual([profile.nickname, profile.theme, profile.tank], ['Fresh', 'discus', tank]);
  assert.deepEqual(Object.keys(parse(toYaml(profile))).filter((k) => k !== 'schedule'), ['heliarch', 'id', 'name', 'nickname', 'kind', 'tank', 'theme', 'board', 'channels', 'firmware']);
  assert.deepEqual(fromYaml(toYaml(profile)).body.config.nickname, 'Fresh');
  d.request('POST', '/api/config', { nickname: '' }); d.request('POST', '/api/tank', { tank: null }); assert.deepEqual(['nickname', 'tank'].map((k) => k in d.request('GET', '/api/profile').profile), [false, false]);
  for (const bad of [{ nickname: 'x'.repeat(17) }, { nickname: 'a"b' }, { theme: 'pink' }]) assert.throws(() => d.request('POST', '/api/config', bad));
  assert.throws(() => d.request('POST', '/api/tank', { tank: { fish: [{ shape: 'whale' }] } }));
});
test('the export knows every section of the schema', () => assert.deepEqual([...ORDER].sort(), Object.keys(JSON.parse(readFileSync(new URL('../profile.schema.json', import.meta.url), 'utf8')).properties).sort()));
test('a tank comes alone or inside a profile', () => {
  for (const f of readdirSync(new URL('../skills/heliarch-tank/examples', import.meta.url))) assert.deepEqual(readTank(readFileSync(new URL(`../skills/heliarch-tank/examples/${f}`, import.meta.url), 'utf8')).errors, []);
  for (const [text, why] of [['id: x', /missing/], ['tank: {decor: [{what: sofa, at: [0, 0]}]}', /what/], ['tank: {decor: [{what: log, at: [2, 0]}]}', /at/], ['tank: {fish: [{kind: clown, colors: ["#ffffff"]}]}', /fish/], ['tank: [', /./]]) assert.match(readTank(text).errors.join(), why);
});
test('no example, demo or preset has points too close to read', () => {
  const all = [...files.map((f) => [f, load(f).points]), ...JSON.parse(readFileSync(new URL('../web/demos.json', import.meta.url), 'utf8')).map((d) => [d.id, d.points])], minute = (at) => Number(at.slice(0, 2)) * 60 + Number(at.slice(3));
  for (const [name, points] of all) { const at = [...new Set(points.map((x) => minute(x.at)))].sort((a, b) => a - b); at.forEach((x, i) => at.length > 1 && assert.ok((at[(i + 1) % at.length] - x + 1440) % 1440 >= GAP, `${name} at ${x}`)); }
});
test('the curve of the lights goes in with the YAML and comes back in the export', async () => {
  const p = parse(text('domraem-pwm5.yaml')); for (const c of p.channels) c.gamma = 2.45;
  assert.deepEqual([check(p), fromYaml(toYaml(p)).body.config.gamma, compile(parse(text('domraem-pwm5.yaml'))).config.gamma], [[], 2.45, undefined]);
  p.channels[0].gamma = 1; assert.match(compile(p).err.join(), /same gamma/);
  const { ask } = board('lamp-tc664.yaml'), go = await firmware(async (m, path, b) => (path === '/api/config' ? { ...await ask(m, path, b), gamma: 2 } : ask(m, path, b)));
  const { profile } = await go('GET', '/api/profile'); assert.deepEqual([profile.outputs.map((o) => o.gamma), check(profile)], [[2, 2, 2, undefined], []]);
});
test('a device older than nicknames does not offer them', async () => {
  const { ask } = board('domraem-pwm5.yaml'), old = await (await firmware(ask))('GET', '/api/device'); assert.equal(old.nickname, undefined);
  const now = await firmware(async (m, path, b) => (path === '/api/config' ? { ...await ask(m, path, b), nickname: 'Fresh', theme: 'discus' } : path === '/api/tank' ? { tank: { water: 'tea' } } : ask(m, path, b)));
  assert.deepEqual((({ nickname, theme, tank }) => [nickname, theme, tank])(await now('GET', '/api/device')), ['Fresh', 'discus', { water: 'tea' }]);
  const { profile } = await now('GET', '/api/profile'); assert.deepEqual([profile.nickname, profile.tank, check(profile)], ['Fresh', { water: 'tea' }, []]);
});
test('versions compare as numbers', () => assert.deepEqual([newer('1.10.0', '1.9.9'), newer('1.6.0', '1.6.0'), newer('1.5.9', '1.6.0'), newer('2.0.0', '1.9.0')], [true, false, false, true]));

// A stand-in for a device that runs firmware/: it keeps the steps and the text of the last schedule, nothing more.
function board(file) {
  const profile = parse(text(file)), { config } = compile(profile), names = config.lights.map((o) => o.id), calls = [];
  const clock = (s) => new Date(s * 1000).toISOString().slice(11, 19), side = (v) => Object.fromEntries(names.map((n, i) => [n, v[i]]));
  let list = config.day.map(([s, d, a, b]) => ({ From: side(a), To: side(b), DeltaSeconds: d, Time: clock(s) })), src = {};
  const zero = Object.fromEntries(config.lights.map((o) => [o.key, 0])), answers = {
    'GET /api/profile': () => ({ configured: true, fw: '1.6.0', chip: config.chip, revert: true, profile }), 'GET /api/schedule': () => ({ ColorTransitionList: list.map(({ Effect, ...s }) => s) }), 'GET /api/schedule?src=1': () => src,
    'POST /api/schedule': (b) => { list = b.ColorTransitionList; src = b; return { ok: true }; }, 'GET /api/config': () => ({ ui_url: config.ui_url, mqtt: '', tz: 'UTC0', tz_name: 'UTC' }),
    'GET /api/state': () => ({ fw: '1.6.0', time: '12:00:00', time_ok: true, mode: 'AUTO', base: zero, out: { ...zero, [config.lights[0].key]: 40 }, masterPower: 100, effect: null, temp: null, fan: { pct: -1 }, thermal: {}, uptime: 5, rssi: -60, exp: { active: false }, manual_left_s: 0 })
  };
  return { profile, calls, ask: async (method, path, body) => { calls.push([method, path, body]); return structuredClone(answers[`${method} ${path}`]?.(body) ?? { ok: true }); } };
}
for (const file of ['domraem-pwm5.yaml', 'lamp-tc664.yaml']) test(`the app drives ${file} through the firmware`, async () => {
  const { profile: source, calls, ask } = board(file), profile = resolve(source), go = await firmware(ask), day = async () => (await go('GET', '/api/schedule')).points;
  assert.deepEqual(await day(), profile.schedule.points);
  const points = structuredClone(profile.schedule.points); points[1].values[Object.keys(points[1].values)[0]] = 7; points[1].name = 'Mine'; points[2].effect = { name: 'rain', intensity: 30, speed: 50 };
  await go('POST', '/api/schedule', { points }); assert.deepEqual(await day(), points);
  assert.deepEqual(check((await go('GET', '/api/profile')).profile), []);
  // A day sent by another client has no points, only steps: the effects on them must not be lost.
  const steps = (await ask('GET', '/api/schedule')).ColorTransitionList, held = steps.findIndex((s) => Object.keys(s.To).every((k) => s.From[k] === s.To[k])); steps[held].Effect = { name: 'moon' };
  await ask('POST', '/api/schedule', { ColorTransitionList: steps }); assert.deepEqual((await day()).filter((x) => x.effect).map((x) => [`${x.at}:00`, x.effect.name]), [[steps[held].Time, 'moon']]);
  const [first, second] = profile.outputs, key = (o) => o.key ?? o.id; await go('POST', '/api/fields', { values: { [second.id]: 30 }, hold_min: 5 });
  assert.deepEqual(calls.at(-1), ['POST', '/api/color', { [key(second)]: 30, hold_min: 5, fade_ms: 300 }]);
  const s = await go('GET', '/api/state'); assert.deepEqual([s.fields[first.id], s.mode, s.faults], [40, 'auto', []]);
});
