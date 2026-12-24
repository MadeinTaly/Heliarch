import { test } from 'node:test';
import assert from 'node:assert/strict';
import { compile, header, steps } from '../profile/compile.mjs';
import { check } from '../profile/check.mjs';

const lights = [{ id: 'a' }, { id: 'b' }];
const profile = () => ({
  heliarch: 1, id: 'two-lights', name: 'Two lights', kind: 'freshwater', board: { model: 'esp32-c3-supermini' },
  outputs: [
    { id: 'warm', label: 'Warm', type: 'pwm', role: 'light', pin: 0, safe: 0, peak_nm: 600 },
    { id: 'cold', label: 'Cold', type: 'pwm', role: 'light', pin: 1, safe: 0, cct_k: 6500 }
  ],
  schedule: { points: [{ at: '09:00', values: { warm: 20, cold: 80 }, ramp_min: 60 }, { at: '21:00', values: { warm: 0, cold: 0 }, ramp_min: 60 }] },
  cycles: [{ id: 'start', label: 'Start', steps: [{ days: 14, from: 50, to: 100 }] }, { id: 'algae', label: 'Algae', steps: [{ days: 3, from: 0, to: 0 }, { days: 4, from: 0, to: 100 }] }]
});

test('points become ramps and holds that cover the whole day', () => {
  const s = steps([{ at: '21:00', values: { a: 0, b: 0 }, ramp_min: 60 }, { at: '00:30', values: { a: 5, b: 0 }, ramp_min: 60 }, { at: '09:00', values: { a: 9, b: 1 } }], lights);
  assert.equal(s.reduce((n, x) => n + x[1], 0), 86400);
  assert.deepEqual(s[0], [84600, 3600, [0, 0], [5, 0]]);
  assert.deepEqual(steps([{ at: '08:00', values: { a: 1, b: 2 } }], lights), [[28800, 86400, [1, 2], [1, 2]]]);
});

test('a light without sensor or fan is enough', () => {
  const p = profile();
  assert.deepEqual(check(p), []);
  const { err, config } = compile(p);
  assert.deepEqual(err, []);
  assert.deepEqual(config.lights.map((o) => [o.pin, o.key, o.id]), [[0, 'warm', 'Warm'], [1, 'cold', 'Cold']]);
  assert.ok(!config.i2c && !config.thermal && !config.cooling);
  assert.equal(config.day.reduce((n, x) => n + x[1], 0), 86400);
});

test('Wi-Fi comes from the profile, quotes included', () => {
  const p = profile();
  p.firmware = { password: 'portal-pass', wifi: { ssid: 'My "net"', password: 'a\\b"c d12' } };
  assert.deepEqual(check(p), []);
  const { text } = header(p);
  assert.ok(text.includes('#define WIFI_SSID "My \\"net\\""\n') && text.includes('#define WIFI_PASS "a\\\\b\\"c d12"\n') && text.includes('#define AP_PASS "portal-pass"\n'));
  const stored = text.slice(text.indexOf('#define P_CONFIG'));
  assert.ok(!stored.includes('portal-pass') && !stored.includes('My ') && !stored.includes('d12'));
  p.firmware.wifi.password = 'short';
  assert.match(check(p).join(), /password/);
});

for (const [name, change, message] of [
  ['a relay', (p) => { p.outputs.push({ id: 'pump', label: 'Pump', type: 'relay', role: 'pump', pin: 3, safe: false }); }, /only other output/],
  ['a preset that forgets a light', (p) => { p.presets = [{ id: 'x', label: 'X', points: [{ at: '09:00', values: { warm: 1 } }] }]; }, /every light/],
  ['a point that forgets a light', (p) => { delete p.schedule.points[0].values.cold; }, /every light/]
]) test(`the firmware refuses ${name}`, () => { const p = profile(); change(p); assert.match(header(p).err.join('\n'), message); });
