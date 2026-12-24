import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { parse } from 'yaml';
import { check } from '../profile/check.mjs';
import { describe } from '../profile/describe.mjs';
import { resolve } from '../profile/read.mjs';

const dir = new URL('../profiles/', import.meta.url);
const load = (f) => parse(readFileSync(new URL(f, dir), 'utf8'));

for (const f of readdirSync(dir)) test(`${f} is valid`, () => assert.deepEqual(check(load(f)), []));

const broken = (name, change, message, file = 'freshwater.yaml') => test(name, () => {
  const p = load(file);
  change(p);
  assert.match(check(p).join('\n'), message);
});
broken('pin used twice', (p) => { p.outputs[1].pin = p.outputs[0].pin; }, /already used/);
broken('points too close', (p) => { const [a] = p.schedule.points; p.schedule.points.push({ ...a, at: `${a.at.slice(0, 3)}${String((Number(a.at.slice(3)) + 25) % 60).padStart(2, '0')}` }); }, /less than 30 minutes apart/);
broken('strapping pin', (p) => { p.outputs[0].pin = 9; }, /not safe to use/);
broken('heater without a protection', (p) => { p.protections = []; }, /needs a protection/);
broken('heater that ignores a dead sensor', (p) => { delete p.protections[0].on_stale; }, /on_stale/);
broken('heater without an independent cut-off', (p) => { delete p.outputs[3].cutoff; }, /cutoff/);
broken('shared 1-Wire pin without rom', (p) => { p.sensors.push({ ...p.sensors[0], id: 'second' }); }, /already used/);
broken('heater on by default', (p) => { p.outputs[3].safe = true; }, /must be off/);
broken('wrong value type', (p) => { p.schedule.points[0].values.co2 = 50; }, /true or false/);
broken('schedule fights a control', (p) => { p.schedule.points[0].values.heater = true; }, /driven by a control/);
broken('threshold outside its limits', (p) => { p.controls[0].high = 40; }, /limits/);
broken('protection that never clears', (p) => { p.protections[0].clear = 30; }, /safe side/);
broken('field id clash', (p) => { p.outputs[0].id = 'mode'; p.schedule.points = [{ at: '10:00', values: { mode: 1 } }]; }, /not unique/);
broken('too many pwm pins', (p) => { p.outputs = [0, 1, 3, 4, 5, 6, 7].map((pin) => ({ id: `l${pin}`, label: 'L', type: 'pwm', role: 'light', pin, safe: 0 })); }, /6 channels/, 'marine.yaml');
broken('adc on ADC2', (p) => { p.sensors[2].pin = 10; }, /GPIO0 to GPIO4/, 'greenhouse.yaml');
broken('expander channel used twice', (p) => { p.outputs[1].channel = 0; }, /channel leds\/0/, 'reef-8ch.yaml');
broken('expander output not off when safe', (p) => { p.outputs[0].safe = 10; }, /off when safe/, 'reef-8ch.yaml');
broken('pulse longer than max_on_s', (p) => { p.schedule.points[0].for_s = 61; }, /max_on_s/, 'reef-8ch.yaml');
broken('pulse on a dimmer', (p) => { p.schedule.points[1].for_s = 5; }, /only works with relays/, 'reef-8ch.yaml');
broken('preset that moves a pump', (p) => { p.presets[0].points[0].values = { doser: true }; }, /not a light/, 'reef-8ch.yaml');
broken('night outside limits', (p) => { p.controls[0].night.low = 5; }, /night thresholds/, 'unlit-vivarium.yaml');
broken('moon on a fan', (p) => { p.moon.values = { fan: 1 }; }, /not a light/, 'marine.yaml');
broken('nothing to drive or read', (p) => { delete p.sensors; }, /outputs/, 'monitor.yaml');
broken('label the board does not have', (p) => { p.outputs[0].pin = 'D9'; }, /no pin labelled D9/, 'd1-mini.yaml');
broken('label without a model', (p) => { p.outputs[0].pin = 'D1'; }, /need board.model/);
broken('pin not brought out', (p) => { p.board = { model: 'xiao-esp32c3' }; p.outputs[0].pin = 0; }, /not available/);
broken('model and chip disagree', (p) => { p.board.chip = 'esp32'; }, /has an esp8266/, 'd1-mini.yaml');
broken('esp8266 strapping pin by label', (p) => { p.outputs[0].pin = 'D8'; }, /not safe to use/, 'd1-mini.yaml');
broken('esp8266 GPIO16 high at boot', (p) => { p.outputs[1].pin = 'D0'; }, /active_low/, 'd1-mini.yaml');
broken('esp8266 digital probe on A0', (p) => { p.sensors[0].pin = 'A0'; }, /does not suit/, 'd1-mini.yaml');
broken('unknown property', (p) => { p.colour = 1; }, /additional properties/);

test('fields carry what a central system needs', () => {
  const f = Object.fromEntries(describe(load('freshwater.yaml')).fields.map((x) => [x.id, x]));
  assert.equal(f.co2.type, 'boolean');
  assert.equal(f.water_temp.access, 'r');
  assert.deepEqual([f.heating_low.min, f.heating_low.max, f.heating_low.unit], [18, 28, '°C']);
  assert.equal(f.overheat_fault.role, 'fault');
});

test('probes with a rom share a 1-Wire pin', () => {
  const p = load('freshwater.yaml');
  p.sensors[0].rom = '28ff641e8216c3a1';
  p.sensors.push({ ...p.sensors[0], id: 'second', rom: '28ff641e8216c3a2' });
  assert.deepEqual(check(p), []);
});

test('features that are absent leave no fields', () => {
  assert.deepEqual(describe(load('monitor.yaml')).fields.map((f) => f.id), ['water_temp', 'leak', 'rssi', 'uptime']);
  const ids = describe(load('unlit-vivarium.yaml')).fields.map((f) => f.id);
  assert.ok(ids.includes('heating_night_low') && !ids.includes('intensity') && !ids.includes('effect'));
});

test('labels become GPIO numbers', () => {
  const p = resolve(load('d1-mini.yaml'));
  assert.deepEqual([p.board.chip, p.outputs[0].pin, p.sensors[0].pin], ['esp8266', 14, 4]);
});

test('every board knows its chip, and its labels lead to its pins', () => {
  const { chips, boards } = JSON.parse(readFileSync(new URL('../boards.json', import.meta.url)));
  for (const [id, b] of Object.entries(boards)) {
    assert.ok(chips[b.chip], id);
    for (const n of Object.values(b.labels ?? {})) assert.ok(b.pins.includes(n), `${id} GPIO${n}`);
    assert.ok(b.pins.filter((n) => !chips[b.chip].avoid.includes(n)).length >= 6, `${id} has too few pins`);
  }
});
