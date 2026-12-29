// One table, profile/settings.mjs: the schema, the header of the firmware and the export must agree with it.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { SETTINGS, settingsHeader, usual, values, withValues } from '../profile/settings.mjs';
import { parse } from 'yaml';
import { check, checkTank } from '../profile/check.mjs';
import { compile } from '../profile/compile.mjs';
import { describe } from '../profile/describe.mjs';
import { dayOf, fromYaml, isDay, overDay, toYaml } from '../profile/yaml.mjs';
import { habitatOf } from '../scene/habitat-of.mjs';
import { apart, emblemOf, EMBLEMS, together } from '../web/look.mjs';

const file = (f) => readFileSync(new URL(`../${f}`, import.meta.url), 'utf8'), schema = JSON.parse(file('profile.schema.json'));
const inSchema = (at) => at.split('.').reduce((s, k) => s.properties[k], schema);

test('settings.h is the table (npm run settings)', () => assert.equal(file('firmware/heliarch/settings.h'), settingsHeader()));
test('names are unique and fit the memory of the device', () => {
  for (const k of ['id', 'nvs', 'at']) { const all = SETTINGS.map((s) => s[k]).filter(Boolean); assert.equal(new Set(all).size, all.length, k); }
  for (const s of SETTINGS) assert.ok(s.nvs.length <= 15, s.nvs);
});
for (const s of SETTINGS.filter((x) => x.at)) test(`${s.at} has the same limits in the schema`, () => {
  const x = inSchema(s.at); assert.ok(x, `${s.at} is not in the schema`);
  if (s.min !== undefined) assert.deepEqual([x.minimum, x.maximum, x.type], [s.min, s.max, s.type === 'whole' ? 'integer' : 'number']);
  if (x.maxLength) assert.ok(x.maxLength * 4 <= s.size, 'four bytes for each character');
});
test('what is back to usual leaves the profile, the time zone stays', () => {
  const p = { id: 'x', nickname: 'Reef', lamp: { gamma: 2, max_duty: 95 }, firmware: { mqtt: 'mqtt://a' } };
  assert.deepEqual(withValues(p, { ...usual() }), { id: 'x', lamp: { max_duty: 95 }, firmware: { timezone: { rule: 'UTC0', name: 'UTC' } } });
  assert.deepEqual(withValues(p, {}), p); assert.equal(values(p).gamma, 2);
  // A light that says it on its own would contradict the value in use, and the export could not be imported again.
  const own = { outputs: [{ id: 'a', role: 'light', freq_hz: 1000 }, { id: 'b', role: 'light' }, { id: 'fan', role: 'cooling', freq_hz: 25000 }] };
  assert.deepEqual(withValues(own, { pwm_hz: 4000 }), { outputs: [{ id: 'a', role: 'light' }, { id: 'b', role: 'light' }, { id: 'fan', role: 'cooling', freq_hz: 25000 }], lamp: { freq_hz: 4000 } });
});
test('every emblem has its app icon', () => {
  for (const k of Object.keys(EMBLEMS)) for (const f of [`${k}.svg`, ...['icon.svg', 'icon-192.png', 'icon-512.png', 'apple-touch-icon.png'].map((x) => `${k}/${x}`)]) assert.ok(existsSync(new URL(`../brand/${f}`, import.meta.url)), f);
});
test('the icon: that of the theme unless chosen, only pictures as data, next to the drawing of the tank', () => {
  const mine = 'data:image/webp;base64,UklGRg==';
  assert.deepEqual([{ theme: 'discus' }, { theme: 'discus', icon: 'marine' }, { theme: 'discus', icon: 'none' }, { icon: mine }, { theme: 'marine', icon: 'javascript:alert(1)' }, { icon: 'data:image/svg+xml;base64,AA==' }, { theme: 'heliarch' }].map(emblemOf), ['discus', 'marine', null, mine, 'marine', null, null]);
  assert.deepEqual(apart({ icon: mine }), { icon: mine, tank: undefined }); assert.deepEqual(apart(null), { icon: '', tank: undefined });
  assert.deepEqual(together(apart({ water: 'tea', icon: mine }).tank, 'none'), { water: 'tea', icon: 'none' }); assert.deepEqual(together({ water: 'tea' }, ''), { water: 'tea' });
  assert.equal(habitatOf({ kind: 'marine', tank: { icon: mine } }), 'reef'); assert.deepEqual(checkTank({ icon: mine }), []); assert.equal(checkTank({ icon: 'https://x/y.png' }).length, 1);
});
test('features: off in the profile, gone from the app and stopped in the lamp', () => {
  const p = { ...parse(file('profiles/reef-simple.yaml')), effects: ['clouds'] }, ids = (x) => describe(x).fields.map((f) => f.id), off = { ...p, features: { effects: false, cycles: false, photo: false } };
  assert.ok(['effect', 'cycle'].every((id) => ids(p).includes(id))); assert.ok(!['effect', 'cycle'].some((id) => ids(off).includes(id)));
  assert.deepEqual(describe(off).features, off.features); assert.deepEqual(check(off), []); assert.match(check({ ...p, features: { day: false } }).join(), /features/);
  assert.deepEqual([compile(p), compile(off)].map((c) => (c.config ?? c).effects_enabled), [true, false]);
  assert.deepEqual(fromYaml(toYaml(off)).profile.features, off.features);
});

test('the sliders move by 0.1 whatever the number of channels, or by what the profile says', () => {
  const colours = ['red', 'green', 'blue', 'white', 'cyan'], step = (n, features) => describe({ channels: colours.slice(0, n).map((color, pin) => ({ pin, color })), ...(features && { features }) }).fields.filter((f) => f.role === 'light').map((f) => f.step);
  for (const n of [1, 2, 3, 5]) { assert.deepEqual(step(n), Array(n).fill(0.1)); assert.deepEqual(step(n, { slider_step: 1 }), Array(n).fill(1)); }
  assert.doesNotMatch(file('app/app.mjs'), /type: 'range'[^}]*step: [\d(l]/);
});

test('weather: all of it for a file that says nothing, as always; otherwise only what it lists, or none', () => {
  const lamp = (more) => ({ heliarch: 1, id: 'my-light', name: 'x', kind: 'marine', board: { chip: 'esp32' }, channels: [{ pin: 18, color: 'white' }], ...more }), options = (p) => describe(p).fields.find((f) => f.id === 'effect')?.options;
  assert.deepEqual([options(lamp()).length, compile(lamp()).config.effects], [7, undefined]);
  const none = lamp({ effects: [] }); assert.deepEqual([check(none), options(none), compile(none).config.effects], [[], undefined, []]); assert.deepEqual(parse(toYaml(none)).effects, []);
  assert.deepEqual([options(lamp({ effects: ['clouds', 'fog'] })), compile(lamp({ effects: ['clouds', 'fog'] })).config.effects], [['none', 'clouds', 'fog'], ['clouds', 'fog']]);
  const night = lamp({ effects: [], schedule: { points: [{ at: '10:00', values: { white: 50 } }, { at: '20:00', values: { white: 0.3 }, effect: { name: 'moon' } }] } });
  assert.deepEqual(check(night), []); assert.equal(compile(night).config.fx[0][2], 'moon');
});
test('each channel says how weather moves it, how bright it is in pictures, and one kind of cycle is enough', () => {
  const p = { heliarch: 1, id: 'my-light', name: 'x', kind: 'marine', board: { chip: 'esp32' }, channels: [{ pin: 18, color: 'white', shade: 50, ripple: 0, flash: 10 }, { pin: 19, color: 'blue' }], features: { photo: { white: 70 } } };
  const [white, blue] = compile(p).config.lights; assert.deepEqual([white.shade, white.ripple, white.flash, blue.shade], [0.5, 0, 0.1, 0.68]);
  assert.deepEqual(check(p), []); assert.deepEqual(describe(p).features.photo, { white: 70 });
  assert.match(check({ ...p, features: { photo: { green: 70 } } }).join(), /not a light/);
  for (const steps of [[{ days: 28, from: 30, to: 100 }], [{ days: 3, from: 0, to: 0 }, { days: 7, from: 40, to: 100 }]]) { const q = { ...p, cycles: [{ id: 'mine', label: 'Mine', steps }] }; assert.deepEqual(compile(q).err, []); assert.deepEqual(describe(q).fields.find((f) => f.id === 'cycle').options, ['none', 'mine']); }
});

test('a file with the day alone changes the day and nothing else', () => {
  const mine = parse(file('profiles/domraem-white.yaml')), other = { ...mine, id: 'other', board: { chip: 'esp32' }, channels: [{ pin: 4, color: 'white' }], lamp: { freq_hz: 1000 }, buttons: [], moon: { values: { white: 1 } }, firmware: { mqtt: 'mqtt://broker' } };
  mine.schedule.points[0].values.white = 42; mine.presets = [{ id: 'short', label: 'Short', points: mine.schedule.points }];
  const text = toYaml(dayOf(mine)); assert.ok(isDay(parse(text)) && !/pin|board|mqtt/.test(text.replace(/^#.*$/gm, '')));
  const { errors, profile, body } = fromYaml(overDay(text, other)); assert.deepEqual(errors, []);
  assert.deepEqual([profile.schedule.points[0].values.white, profile.presets[0].id, profile.id, profile.channels, profile.moon, body.config.mqtt], [42, 'short', 'other', other.channels, other.moon, 'mqtt://broker']);
  // channels with other names: refused, not guessed
  assert.ok(fromYaml(overDay(text, { ...other, moon: undefined, channels: [{ pin: 4, color: 'blue' }] })).errors.length);
  const all = toYaml(other); assert.equal(overDay(all, mine), all); assert.ok(!isDay(null) && !isDay({}) && !isDay('text') && !isDay({ schedule: {}, board: {} }));
});
