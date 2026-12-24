import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { parse } from 'yaml';
import { habitatOf } from '../scene/habitat-of.mjs';
import { habitatState } from '../web/state.mjs';
import { check } from './core.mjs';

const load = (id) => parse(readFileSync(new URL(`../profiles/${id}.yaml`, import.meta.url), 'utf8')), demos = JSON.parse(readFileSync(new URL('../web/demos.json', import.meta.url), 'utf8'));

test('each kind of profile gets its habitat', () => assert.deepEqual(['marine', 'freshwater', 'terrarium', 'leopard-gecko', 'rainforest', 'greenhouse'].map((id) => habitatOf(load(id))), ['reef', 'planted', 'desert', 'gecko', 'rainforest', 'greenhouse']));
test('a device without light is lit by the room', () => assert.deepEqual([habitatState([], {}, { room: 0.5 }).lamp, habitatState([], {}, { room: 0.5 }).level], [false, 0.5]));
test('a storm flashes only where lightning is allowed', () => {
  const real = performance.now, seen = (flashes) => Array.from({ length: 600 }, (_, i) => { performance.now = () => i * 100; return habitatState([], { effect: 'storm' }, { flashes }).flash; });
  try { assert.ok(Math.max(...seen(true)) > 0.5); assert.equal(Math.max(...seen(false)), 0); } finally { performance.now = real; }
});
for (const d of demos) test(`demo ${d.id} fits its profile`, () => {
  const p = load(d.profile);
  assert.deepEqual(check({ ...p, schedule: { points: d.points } }), []);
  for (const e of d.events) { assert.ok(!e.effect || (p.effects?.includes(e.effect) && e.min > 0), `${e.effect} at ${e.at}`); assert.ok(e.note.en && e.note.it); }
  assert.ok(d.sources.length > 0);
});
