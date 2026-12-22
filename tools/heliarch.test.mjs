import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { check, describe } from './heliarch.mjs';

const dir = new URL('../profiles/', import.meta.url);
const load = (f) => JSON.parse(readFileSync(new URL(f, dir)));

for (const f of readdirSync(dir)) test(`${f} is valid`, () => assert.deepEqual(check(load(f)), []));

const broken = (name, change, message) => test(name, () => {
  const p = load('freshwater.json');
  change(p);
  assert.match(check(p).join('\n'), message);
});
broken('pin used twice', (p) => { p.outputs[1].pin = p.outputs[0].pin; }, /already used/);
broken('strapping pin', (p) => { p.outputs[0].pin = 9; }, /not safe to use/);
broken('heater without a protection', (p) => { p.protections = []; }, /needs a protection/);
broken('heater on by default', (p) => { p.outputs[3].safe = true; }, /must be off/);
broken('wrong value type', (p) => { p.schedule.points[0].values.co2 = 50; }, /true or false/);
broken('schedule fights a control', (p) => { p.schedule.points[0].values.heater = true; }, /driven by a control/);
broken('threshold outside its limits', (p) => { p.controls[0].high = 40; }, /limits/);
broken('protection that never clears', (p) => { p.protections[0].clear = 30; }, /safe side/);
broken('field id clash', (p) => { p.outputs[0].id = 'mode'; p.schedule.points = [{ at: '10:00', values: { mode: 1 } }]; }, /not unique/);
broken('unknown property', (p) => { p.colour = 1; }, /additional properties/);

test('fields carry what a central system needs', () => {
  const f = Object.fromEntries(describe(load('freshwater.json')).fields.map((x) => [x.id, x]));
  assert.equal(f.co2.type, 'boolean');
  assert.equal(f.water_temp.access, 'r');
  assert.deepEqual([f.heating_low.min, f.heating_low.max, f.heating_low.unit], [18, 28, '°C']);
  assert.equal(f.overheat_fault.role, 'fault');
});
