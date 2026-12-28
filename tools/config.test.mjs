import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { parse } from 'yaml';
import { check, GAP } from '../profile/check.mjs';
import { compile, header } from '../profile/compile.mjs';
import { describe } from '../profile/describe.mjs';
import { resolve, tidy } from '../profile/read.mjs';
import { values } from '../profile/settings.mjs';
import { fromYaml, lampSlots, ORDER, readTank, toYaml } from '../profile/yaml.mjs';
import { season, simulate, yearDay } from './sim.mjs';
import { createDevice } from './device.mjs';
import { adopt, FULL, parts, toPoints, toSlots } from '../web/day.mjs';
import { newer, tooOld } from '../web/update.mjs';
import { firmware } from '../app/firmware.mjs';

const schema = JSON.parse(readFileSync(new URL('../profile.schema.json', import.meta.url), 'utf8'));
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
test('a ramp has two ends, and a whole one follows the edges of its slot', () => {
  const fields = [{ id: 'sun', type: 'number' }], points = [{ at: '09:00', values: { sun: 100 }, ramp_min: 30, effect: { name: 'clouds', intensity: 40, speed: 20 } }, { at: '16:00', values: { sun: 60 } }, { at: '18:00', values: { sun: 0 }, ramp_min: 200 }], kinds = parts(points, fields), slots = toSlots(points, kinds);
  assert.deepEqual(slots.map(({ values: v }) => [v.before, v.after, v.fx, v.much]), [['30', '0', 'clouds', '40'], ['0', FULL, '', '50'], [FULL, '30', '', '50']]);
  assert.deepEqual(toPoints(adopt(slots, slots, kinds), kinds), points); // also a ramp longer than its slot stays as it was written
  const edit = (at, values, more = {}) => adopt(slots.map((s) => (s.time === at ? { ...s, ...more, values: { ...s.values, ...values } } : s)), slots, kinds), ramps = (list) => toPoints(list, kinds).map((p) => [p.at, p.ramp_min ?? 0]);
  assert.deepEqual(ramps(edit('09:00', { after: '45' })), [['09:00', 30], ['16:00', 45], ['18:00', 200]]);
  assert.deepEqual(ramps(edit('16:00', { before: FULL })), [['09:00', 30], ['16:00', 420], ['18:00', 200]]);
  assert.deepEqual(ramps(edit('16:00', { after: '0' })), [['09:00', 30], ['16:00', 0], ['18:00', 0]]);
  assert.deepEqual(ramps(edit('18:00', {}, { time: '19:00' })), [['09:00', 30], ['16:00', 0], ['19:00', 180]]);
  const added = adopt([...slots, { id: 'new', time: '17:00', model: 'set', values: { sun: 30, before: '0', after: '0', fx: '', much: '50', fast: '50' } }], slots, kinds); assert.deepEqual(ramps(added).slice(1), [['16:00', 0], ['17:00', 60], ['18:00', 60]]); // the whole of what is left of the slot
  const later = adopt([...slots, { id: 'new', time: '12:00', model: 'set', values: { sun: 30, before: '0', after: '60', fx: '', much: '50', fast: '50' } }], slots, kinds); assert.deepEqual(ramps(later).slice(0, 3), [['09:00', 30], ['12:00', 0], ['16:00', 60]]);
  assert.deepEqual(ramps(adopt(slots.filter((s) => s.time !== '16:00'), slots, kinds)), [['09:00', 30], ['18:00', 540]]);
  assert.deepEqual([toPoints(edit('09:00', { much: '80' }), kinds)[0].effect,  toPoints(edit('16:00', { fx: 'rain' }), kinds)[1].effect, toPoints(edit('09:00', { fx: '' }), kinds)[0].effect], [{ name: 'clouds', intensity: 80, speed: 20 }, { name: 'rain', intensity: 50, speed: 50 }, undefined]);
  // A slot left open: the editor still has the old ramp of the next one, and nothing already edited may be lost.
  const twice = edit('09:00', { after: '45', sun: 80 }); assert.deepEqual([ramps(twice)[1], toPoints(twice, kinds)[0].values.sun], [['16:00', 45], 80]);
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
test('what the lights share is said once, and the older ways still work', () => {
  const p = (more, line = {}) => ({ heliarch: 1, id: 'mine', name: 'Mine', kind: 'marine', board: { chip: 'esp32' }, channels: [{ pin: 19, color: 'white', ...line }, { pin: 18, color: 'blue', ...line }], ...more });
  const relay = { pin: 12, active_low: true }, lamp = { freq_hz: 19531, gamma: 2.45, relay }, now = p({ lamp }), before = p({ relay }, { freq_hz: 19531, gamma: 2.45 });
  for (const x of [now, before]) { const { errors, body } = fromYaml(toYaml(x)); assert.deepEqual([errors, body.config.relay, body.config.pwm_hz, body.config.gamma, body.profile.lamp, body.profile.channels], [[], { pin: 12, low: true }, 19531, 2.45, lamp, now.channels]); }
  assert.deepEqual(compile(before).config, compile(now).config);
  for (const [pin, why] of [[19, /already used/], [34, /input only/], ['IO12', /no pin labelled/]]) assert.match(check(p({ lamp: { relay: { pin } } })).join(), why);
  assert.match(check(p({ relay: { pin: 12 }, lamp: { relay: { pin: 13 } } })).join(), /relay is written twice/);
  const mixed = p(); mixed.channels[0].gamma = 2; assert.match(compile(mixed).err.join(), /same gamma: say it once, in lamp/); assert.deepEqual(tidy(mixed), mixed);
  assert.match(check({ ...parse(text('unlit-vivarium.yaml')), lamp: { gamma: 2 } }).join(), /needs a light/);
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
test('the export knows every section of the schema, in the same order', () => assert.deepEqual(ORDER, Object.entries(schema.properties).filter(([, x]) => !x.deprecated).map(([k]) => k)));
test('a tank comes alone or inside a profile', () => {
  for (const f of readdirSync(new URL('../skills/heliarch-tank/examples', import.meta.url))) assert.deepEqual(readTank(readFileSync(new URL(`../skills/heliarch-tank/examples/${f}`, import.meta.url), 'utf8')).errors, []);
  for (const [text, why] of [['id: x', /missing/], ['tank: {decor: [{what: sofa, at: [0, 0]}]}', /what/], ['tank: {decor: [{what: log, at: [2, 0]}]}', /at/], ['tank: {fish: [{kind: clown, colors: ["#ffffff"]}]}', /fish/], ['tank: [', /./]]) assert.match(readTank(text).errors.join(), why);
});
test('no example, demo or preset has points too close to read', () => {
  const all = [...files.map((f) => [f, load(f).points]), ...JSON.parse(readFileSync(new URL('../web/demos.json', import.meta.url), 'utf8')).map((d) => [d.id, d.points])], minute = (at) => Number(at.slice(0, 2)) * 60 + Number(at.slice(3));
  for (const [name, points] of all) { const at = [...new Set(points.map((x) => minute(x.at)))].sort((a, b) => a - b); at.forEach((x, i) => at.length > 1 && assert.ok((at[(i + 1) % at.length] - x + 1440) % 1440 >= GAP, `${name} at ${x}`)); }
});
test('every setting in use comes back in the export, where the profile keeps it', async () => {
  const { ask } = board('lamp-tc664.yaml'), live = { gamma: 2, effects_enabled: false, pwm_hz: 1200, mqtt: 'mqtt://broker', ui_url: 'https://a.b/', tz: 'CET-1', tz_name: 'Europe/Rome', access: 'look', nickname: 'Reef', theme: 'marine' };
  const go = await firmware(async (m, path, b) => (path === '/api/config' ? live : path === '/api/tank' ? { tank: null } : ask(m, path, b))), { profile } = await go('GET', '/api/profile');
  assert.deepEqual([check(profile), values(profile), profile.lamp], [[], live, { freq_hz: 1200, gamma: 2, max_duty: 95 }]);
  assert.deepEqual(Object.fromEntries(Object.keys(live).map((k) => [k, compile(profile).config[k]])), live);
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
  assert.deepEqual(calls.at(-1), ['POST', '/api/color', { [key(second)]: 30, hold_min: 5, fade_ms: 300, keep_exp: true }]);
  const s = await go('GET', '/api/state'); assert.deepEqual([s.fields[first.id], s.mode, s.faults], [40, 'auto', []]);
});
test('seasons, moon and min_duty reach the firmware, which must know them', () => {
  const p = parse(text('planted-seasons.yaml')), { config } = compile(p), { year, moon, channels: [white, ...others], ...plain } = p, { min_duty, ...bare } = white;
  assert.deepEqual([config.v, config.year, config.moon, config.lights.map((l) => l.min)], [2, [[78, 660, 90], [171, 720, 100], [264, 660, 90], [354, 540, 75]], [0, 0, 2], [4, undefined, undefined]]);
  // Anything else still goes to firmware of before.
  assert.equal(compile({ ...plain, channels: [bare, ...others] }).config.v, 1);
  assert.deepEqual([['1.9.1', true], ['1.10.0', false], ['1.11.2', false]].map(([fw]) => tooOld(config, fw)), [true, false, false]); assert.equal(tooOld({ v: 1 }, '1.6.0'), false);
  assert.match(check({ ...p, channels: [{ ...white, min_duty: 60 }, ...others] }).join(), /min_duty/);
  assert.match(check({ ...p, lamp: { max_duty: 50 }, channels: [{ ...white, min_duty: 50 }, ...others] }).join(), /min_duty must be below max_duty/);
  const { errors, body } = fromYaml(toYaml(p)); assert.deepEqual([errors, body.config.year, body.profile.year], [[], config.year, year]);
});
test('a light without cycles is accepted, and none is offered', () => {
  const p = resolve(parse(text('reef-simple.yaml'))); delete p.cycles;
  assert.deepEqual([compile(p).err, describe(p).fields.some((f) => f.id === 'cycle')], [[], false]);
});
test('the days of the profile are chosen from the app, also on firmware that knows only one', async () => {
  const { profile, calls, ask } = board('planted-seasons.yaml'); let cycle = false;
  const go = await firmware(async (m, path, b) => (path === '/api/state' ? { ...await ask(m, path, b), exp: { active: cycle } } : path === '/api/experimental' ? {} : ask(m, path, b)));
  const now = async () => (await go('GET', '/api/state')).fields.preset, set = (preset) => go('POST', '/api/fields', { values: { preset } }), points = async () => (await go('GET', '/api/schedule')).points;
  assert.deepEqual((await go('GET', '/api/device')).fields.find((f) => f.id === 'preset').options, ['default', 'siesta', 'custom']);
  assert.equal(await now(), 'default'); await set('siesta');
  assert.deepEqual([await now(), await points()], ['siesta', profile.presets[0].points]);
  // The export keeps the day of the profile, or `default` would have nowhere to go back to.
  assert.deepEqual((await go('GET', '/api/profile')).profile.schedule.points, profile.schedule.points);
  const mine = structuredClone(profile.schedule.points); mine[1].values.white = 33; await go('POST', '/api/schedule', { points: mine });
  assert.equal(await now(), 'custom'); assert.deepEqual((await go('GET', '/api/profile')).profile.schedule.points, mine);
  await assert.rejects(set('custom'), { field: 'preset' }); cycle = true; const sent = calls.length;
  await assert.rejects(set('default'), /cycle is running/); assert.ok(!calls.slice(sent).some(([, path, b]) => path === '/api/schedule' && b));
  cycle = false; await set('default'); assert.equal(await now(), 'default');
});
test('a device keeps days for later, up to what fits its memory', () => {
  const d = createDevice(parse(text('planted-seasons.yaml'))), mine = [{ name: 'Holiday', points: d.request('GET', '/api/schedule').points }];
  assert.deepEqual(d.request('GET', '/api/days'), { days: [] }); d.request('POST', '/api/days', { days: [], mine }); assert.deepEqual(d.request('GET', '/api/days').mine, mine);
  assert.throws(() => d.request('POST', '/api/days', { days: [], mine: Array(12).fill(mine[0]) }), /too many/); assert.throws(() => d.request('POST', '/api/days', { mine }), /required/);
});
test('the app is told of the seasons, and a day of the year is the same every year', () => {
  const { year, moon } = createDevice(parse(text('planted-seasons.yaml'))).request('GET', '/api/device'); assert.deepEqual([year.length, moon.values], [4, { blue: 2 }]);
  assert.deepEqual([new Date(2028, 2, 1), new Date(2027, 2, 1), new Date(2027, 11, 31)].map(yearDay), [59, 59, 364]); assert.deepEqual(season(year, 354), { day_min: 540, intensity: 75 });
});
test('the whole profiles in the guides are valid, and their links lead somewhere', () => {
  const root = new URL('../', import.meta.url), read = (f) => readFileSync(new URL(f, root), 'utf8'), guides = ['README.md', 'SPEC.md', 'GENERATE.md', 'CHANGELOG.md', 'CONTRIBUTING.md', 'firmware/README.md', ...readdirSync(new URL('docs', root)).filter((f) => f.endsWith('.md')).map((f) => `docs/${f}`), ...readdirSync(new URL('references', root)).map((f) => `references/${f}`)];
  const slug = (h) => h.trim().toLowerCase().replace(/[^\p{L}\p{N}\s_-]/gu, '').replace(/\s/g, '-'), anchors = (f) => read(f).split('\n').filter((l) => /^#+ /.test(l)).map((l) => slug(l.replace(/^#+ /, '')));
  let whole = 0;
  for (const f of guides) {
    for (const [, yaml] of read(f).matchAll(/```yaml\n([\s\S]*?)```/g)) if (yaml.startsWith('heliarch: 1')) { whole++; assert.deepEqual(fromYaml(yaml).errors, [], f); }
    for (const [, link] of read(f).matchAll(/\]\(([^)\s]+)\)/g)) {
      if (/^[a-z]+:/.test(link)) continue;
      const [path, hash] = link.split('#'), to = path ? new URL(path, new URL(f, root)) : new URL(f, root); assert.ok(existsSync(to), `${f}: ${link}`);
      if (hash) assert.ok(anchors(to.pathname.slice(root.pathname.length)).includes(hash), `${f}: ${link}`);
    }
  }
  assert.ok(whole >= 2);
});
test('what is compiled in stays readable by firmware from before', () => {
  const { text: h } = header(parse(text('planted-seasons.yaml'))), stored = JSON.parse(h.match(/P_CONFIG R"json\((.*)\)json"/)[1]);
  assert.deepEqual([stored.v, stored.year.length], [1, 4]);
});
