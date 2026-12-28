import { test } from 'node:test';
import assert from 'node:assert/strict';
import { simulate, inNight } from './sim.mjs';

const light = { id: 'w', type: 'pwm', role: 'light', safe: 0 }, pump = { id: 'p', type: 'relay', role: 'pump', safe: false };
const points = [{ at: '10:00', values: { w: 80 }, ramp_min: 60 }, { at: '20:00', values: { w: 0 }, ramp_min: 60 }, { at: '03:00', values: { p: true }, for_s: 120 }];
const p = { outputs: [light, pump], schedule: { points } };

test('ramps end at the point and hold until the next ramp', () => {
  const at = simulate(p);
  assert.deepEqual([0, 540, 570, 600, 900, 1140, 1170, 1200].map((m) => at(m).w), [0, 0, 40, 80, 80, 80, 40, 0]);
});
test('a ramp crosses midnight', () => {
  const at = simulate({ outputs: [light], schedule: { points: [{ at: '00:30', values: { w: 100 }, ramp_min: 60 }, { at: '12:00', values: { w: 0 } }] } });
  assert.deepEqual([at(1410).w, at(0).w, at(30).w], [0, 50, 100]);
});
test('a pulse ends by itself', () => assert.deepEqual([179, 180, 181, 182].map((m) => simulate(p)(m).p), [false, true, true, false]));
test('a preset moves lights only', () => {
  const at = simulate({ ...p, presets: [{ id: 'x', points: [{ at: '10:00', values: { w: 5 } }] }] }, { preset: 'x' });
  assert.deepEqual([at(180).p, at(900).w], [true, 5]);
});
test('the moon is the least light, without a gap at dawn', () => {
  const at = simulate({ ...p, moon: { values: { w: 0.5 } } });
  assert.deepEqual([at(0).w, at(540).w, at(900).w], [0.5, 0.5, 80]);
});
test('the year changes day length and intensity, not the pumps', () => {
  const at = simulate({ ...p, year: [{ on: '01-01', day_min: 330, intensity: 50 }, { on: '07-01', day_min: 660, intensity: 100 }] }, { day: 0 });
  const lit = Array.from({ length: 1440 }, (_, m) => at(m).w >= 4).filter(Boolean).length; // a tenth of 40, the brightest of this season
  assert.ok(Math.abs(lit - 330) <= 2, `lit for ${lit} min`);
  assert.deepEqual([at(870).w, at(180).p], [40, true]);
});
test('a dim light all night does not stop the seasons', () => {
  const moonlit = points.map((x) => (x.at === '20:00' ? { ...x, values: { w: 1 } } : x)), at = simulate({ ...p, schedule: { points: moonlit }, year: [{ on: '01-01', day_min: 330, intensity: 100 }, { on: '07-01', day_min: 660, intensity: 100 }] }, { day: 0 });
  assert.ok(Math.abs(Array.from({ length: 1440 }, (_, m) => at(m).w >= 8).filter(Boolean).length - 330) <= 2); assert.equal(at(0).w, 1);
});
test('night wraps past midnight', () => assert.deepEqual([1300, 100, 600].map((m) => inNight({ from: '20:00', to: '08:00' }, m)), [true, true, false]));
