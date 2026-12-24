// One table, profile/settings.mjs: the schema, the header of the firmware and the export must agree with it.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { SETTINGS, settingsHeader, usual, values, withValues } from '../profile/settings.mjs';
import { parse } from 'yaml';
import { check, checkTank } from '../profile/check.mjs';
import { compile } from '../profile/compile.mjs';
import { describe } from '../profile/describe.mjs';
import { fromYaml, toYaml } from '../profile/yaml.mjs';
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
  const p = parse(file('profiles/reef-simple.yaml')), ids = (x) => describe(x).fields.map((f) => f.id), off = { ...p, features: { effects: false, cycles: false, photo: false } };
  assert.ok(['effect', 'cycle'].every((id) => ids(p).includes(id))); assert.ok(!['effect', 'cycle'].some((id) => ids(off).includes(id)));
  assert.deepEqual(describe(off).features, off.features); assert.deepEqual(check(off), []); assert.match(check({ ...p, features: { day: false } }).join(), /features/);
  assert.deepEqual([compile(p), compile(off)].map((c) => (c.config ?? c).effects_enabled), [true, false]);
  assert.deepEqual(fromYaml(toYaml(off)).profile.features, off.features);
});
