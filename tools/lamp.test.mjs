import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { parse } from 'yaml';
import { createDevice } from './device.mjs';
import { createLamp, isLamp, toPoints } from '../web/lamp.mjs';

const load = (f) => parse(readFileSync(new URL(`../profiles/${f}`, import.meta.url), 'utf8'));
const LIST = [
  { From: { Amber: 0, Blue: 0, White: 0 }, To: { Amber: 10, Blue: 100, White: 50 }, DeltaSeconds: 7200, Time: '08:00:00' },
  { From: { Amber: 10, Blue: 100, White: 50 }, To: { Amber: 10, Blue: 100, White: 50 }, DeltaSeconds: 28800, Time: '10:00:00' },
  { From: { Amber: 10, Blue: 100, White: 50 }, To: { Amber: 0, Blue: 0, White: 0 }, DeltaSeconds: 7200, Time: '18:00:00' }
];
function make(hour = 9, seed) {
  const clock = () => new Date(2026, 5, 21, hour), device = createDevice(load('marine.yaml'), { now: clock });
  return { device, lamp: createLamp({ request: async (...a) => device.request(...a), plan: (m) => device.plan()(m), clock, seed }) };
}

test('only the three-channel lamp runs the lamp interface', () => {
  assert.equal(isLamp(load('marine.yaml')), true);
  for (const f of ['reef-8ch.yaml', 'terrarium.yaml', 'monitor.yaml']) assert.equal(isLamp(load(f)), false);
});
test('a day sent by the interface drives the device', async () => {
  const { device, lamp } = make();
  await lamp('POST', '/api/schedule', { ColorTransitionList: LIST });
  assert.equal(device.plan()(540).blue, 50);
  assert.equal(device.plan()(900).blue, 100);
  assert.equal((await lamp('GET', '/api/state')).base.B, 50);
  assert.deepEqual((await lamp('GET', '/api/schedule')).ColorTransitionList, LIST);
  assert.equal(toPoints(LIST).length, 3);
});
test('without a stored day the schedule of the profile is shown', async () => {
  const { device, lamp } = make();
  const list = (await lamp('GET', '/api/schedule')).ColorTransitionList;
  assert.equal(list.reduce((a, s) => a + s.DeltaSeconds, 0), 86400);
  assert.equal(list.find((s) => s.Time === '12:00:00').From.Blue, device.plan()(720).blue);
});
test('colour, power off, automatic', async () => {
  const { lamp } = make(13);
  let s = await lamp('POST', '/api/color', { A: 5, B: 6, W: 7, hold_min: 3 });
  assert.deepEqual([s.mode, s.out, s.manual_left_s], ['MANUAL', { A: 5, B: 6, W: 7 }, 180]);
  s = await lamp('POST', '/api/auto');
  assert.equal(s.mode, 'AUTO');
  assert.equal(s.out.B, 100);
});
test('experimental cycles dim the light and refuse effects', async () => {
  const { lamp } = make(13);
  const r = await lamp('POST', '/api/experimental/acclimation', { active: true, startPct: 40 });
  assert.equal(r.summary.factorPct, 40);
  assert.equal((await lamp('GET', '/api/state')).out.B, 40);
  await assert.rejects(lamp('POST', '/api/effect', { name: 'clouds' }), { status: 409 });
  await lamp('POST', '/api/experimental/treatment', { active: true });
  assert.equal((await lamp('GET', '/api/state')).out.B, 0);
});
test('a lost probe is reported', async () => {
  const { device, lamp } = make(13);
  device.unplug('heatsink_temp');
  const s = await lamp('GET', '/api/state');
  assert.deepEqual([s.temp, s.thermal.sensor_lost, s.out.B, s.fan.pct], [null, true, 0, 100]);
});
