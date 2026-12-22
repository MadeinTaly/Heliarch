import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { parse } from 'yaml';
import { createDevice } from './device.mjs';

const dir = new URL('../profiles/', import.meta.url), load = (f) => parse(readFileSync(new URL(f, dir), 'utf8'));
const noon = () => new Date(2026, 5, 1, 14, 0), make = (f, now = noon) => createDevice(load(f), { now });
const fields = (d) => d.request('GET', '/api/state').fields;

for (const f of readdirSync(dir)) test(`${f}: the state has a value for every field`, () => {
  const d = make(f), s = fields(d);
  assert.deepEqual(Object.keys(s), d.request('GET', '/api/device').fields.map((x) => x.id));
  assert.ok(Object.values(s).every((v) => v !== undefined && !Number.isNaN(v)));
});
test('a wrong field stops the whole write', () => {
  const d = make('reef-8ch.yaml'), before = fields(d).white;
  assert.throws(() => d.request('POST', '/api/fields', { values: { white: 3, blue: 300 } }), /not allowed/);
  assert.throws(() => d.request('POST', '/api/fields', { values: { leak: 0 } }), /read only/);
  assert.equal(fields(d).white, before);
});
test('a manual hold expires', () => {
  let t = noon();
  const d = make('reef-8ch.yaml', () => t), before = fields(d).white;
  d.request('POST', '/api/fields', { values: { white: 3 }, hold_min: 30 });
  assert.equal(fields(d).white, 3);
  t = new Date(+t + 31 * 60000);
  assert.equal(fields(d).white, before);
});
test('a dark lamp is cold and its fan still', () => {
  const d = make('marine.yaml', () => new Date(2026, 5, 21, 2));
  assert.ok(fields(d).heatsink_temp < 25);
  assert.equal(fields(d).fan, 0);
});
test('an effect stops by itself', () => {
  let t = noon();
  const d = make('reef-8ch.yaml', () => t);
  d.request('POST', '/api/fields', { values: { effect: 'clouds' }, hold_min: 30 });
  assert.equal(fields(d).effect, 'clouds');
  t = new Date(+t + 31 * 60000);
  assert.equal(fields(d).effect, 'none');
});
test('a protection beats a manual command', () => {
  const d = make('reef-8ch.yaml');
  d.request('POST', '/api/fields', { values: { white: 90 } });
  d.unplug('heatsink_temp');
  assert.deepEqual([fields(d).white, fields(d).heatsink_temp, fields(d).overheat_fault], [0, null, true]);
  d.unplug(null);
  assert.equal(fields(d).white, 90);
});
test('a preset keeps the dosing pump, an edit makes it custom', () => {
  const d = make('reef-8ch.yaml');
  d.request('POST', '/api/fields', { values: { preset: 'blue_evening' } });
  const { points } = d.request('GET', '/api/schedule');
  assert.ok(points.some((p) => p.for_s && p.values.doser));
  assert.equal(fields(d).uv_a, 0);
  points.find((p) => p.values.royal).values.royal = 12;
  d.request('POST', '/api/schedule', { points });
  assert.equal(fields(d).preset, 'custom');
});
test('thresholds cannot cross', () => assert.throws(() => make('d1-mini.yaml').request('POST', '/api/fields', { values: { heating_low: 27 } }), /below high/));
test('off means safe', () => {
  const d = make('marine.yaml');
  d.request('POST', '/api/fields', { values: { mode: 'off' } });
  assert.deepEqual([fields(d).white, fields(d).fan], [0, 100]);
});
