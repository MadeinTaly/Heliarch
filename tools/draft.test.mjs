import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { parse } from 'yaml';
import { chipOf, draft, fromWled, lasts, LONGEST, most, pinsOf, place, RUNS, SHORTEST, slug, STARTS } from '../profile/draft.mjs';
import { BOARDS, COLOURS } from '../profile/read.mjs';
import { fromYaml, toYaml } from '../profile/yaml.mjs';

const form = (habitat, board, more) => ({ name: 'Vasca nuova', habitat, board, lights: place(STARTS[habitat].lights.map(([color, level]) => ({ color, level })), board), on: '10:00', off: '21:00', fade: 60, ...more });
const good = (f) => { const { errors, body } = fromYaml(toYaml(draft(f))); assert.deepEqual(errors, []); return body.config; };
const boards = [...Object.keys(BOARDS).map((model) => ({ model })), ...RUNS.map((chip) => ({ chip }))].filter((b) => RUNS.includes(chipOf(b)));

test('every habitat on every board is a profile the firmware takes', () => { for (const b of boards) for (const h of Object.keys(STARTS)) good(form(h, b)); });
test('as many lights as the board can drive, all of the same colour', () => {
  for (const b of boards) { const lights = place(Array.from({ length: 9 }, () => ({ color: 'white', level: 50 })), b); assert.equal(lights.length, most(b)); assert.equal(good(form('reef', b, { lights })).lights.length, most(b)); }
});
test('every colour is known', () => { for (const color of Object.keys(COLOURS)) good(form('planted', { chip: 'esp32' }, { lights: [{ pin: 4, color, level: 1 }] })); });
test('any day between the shortest and the longest, over midnight too', () => {
  for (const [on, off] of [['10:00', '11:30'], ['22:00', '06:00'], ['00:00', '23:30'], ['23:59', '01:29']]) for (const fade of [30, 60, 180]) {
    const d = lasts({ on, off }); assert.ok(d >= SHORTEST && d <= LONGEST); good(form('reef', { chip: 'esp32c3' }, { on, off, fade }));
  }
});
test('a new board keeps the pins it has and moves the others', () => {
  const c3 = { model: 'xiao-esp32c3' }, pins = pinsOf(c3).map((x) => x.pin), moved = place([{ pin: 4, color: 'white' }, { pin: 19, color: 'red' }, { pin: 4, color: 'blue' }], c3);
  assert.equal(moved[0].pin, 4); assert.equal(new Set(moved.map((l) => l.pin)).size, 3); assert.ok(moved.every((l) => pins.includes(l.pin)));
});
test('the name becomes an id', () => { for (const [n, id] of [['Vasca nuova', 'vasca-nuova'], ['Più luce!', 'piu-luce'], ['3 pesci', 'pesci'], ['', 'my-light'], ['水槽', 'my-light'], ['a'.repeat(50), 'a'.repeat(31)]]) assert.equal(slug(n), id); });

const wled = (ins, more) => ({ hw: { led: { ins }, btn: { ins: [{ type: 2, pin: [0] }, { type: 0, pin: [-1] }] }, relay: { pin: 12, rev: false }, ...more } }), two = [{ type: 42, pin: [19, 18], rev: false, freq: 19531 }];
test('a WLED backup gives pins, relay, frequency and button', () => {
  const got = fromWled(wled(two), 'reef');
  assert.deepEqual(got, { lights: [{ pin: 19, color: 'cold white' }, { pin: 18, color: 'royal blue' }], board: { model: 'domraem-pwm5' }, buttons: [{ pin: 0 }], lamp: { freq_hz: 19531, relay: { pin: 12 } } });
  const c = good(form('reef', got.board, { ...got, lights: got.lights.map((l) => ({ ...l, level: 30 })) }));
  assert.deepEqual([c.lights.map((l) => l.pin), c.relay, c.pwm_hz, c.buttons], [[19, 18], { pin: 12, low: false }, 19531, [0]]);
  assert.equal(fromWled(wled(two, { relay: { pin: 12, rev: true } }), 'reef').lamp.relay.active_low, true);
  assert.equal(fromWled(wled(two, { relay: { pin: -1 } }), 'planted').lamp.relay, undefined);
  assert.equal(fromWled(wled(two), 'planted').lights[0].color, 'warm white');
});
test('what Heliarch cannot drive is said, not guessed', () => {
  for (const x of [null, {}, [], { hw: { led: { ins: [] } } }, wled([{ type: 22, pin: [16] }]), wled([...two, { type: 22, pin: [16] }]), wled([{ ...two[0], rev: true }]), wled([{ type: 42, pin: [19] }]), wled([null]), wled([{ type: 'toString', pin: [1] }])]) assert.ok(fromWled(x, 'reef').error);
});
test('nothing but the wiring leaves the WLED backup', () => assert.doesNotMatch(toYaml(draft(form('reef', { model: 'domraem-pwm5' }, fromWled({ ...wled(two), nw: { ins: [{ ssid: 'secret-net' }] } }, 'reef')))), /secret/));
test('pins are written as printed on the board', () => assert.equal(parse(toYaml(draft(form('reef', { model: 'domraem-pwm5' })))).channels[0].pin, 'IO19'));
test('every sentence of the configurator is in Italian too', () => {
  const read = (f) => readFileSync(new URL(`../${f}`, import.meta.url), 'utf8'), words = read('web/i18n.mjs'), page = read('web/index.html'), part = page.slice(page.indexOf('id="configure"'), page.indexOf('id="guide"'));
  const said = [...[...part.matchAll(/data-t>([^<]+)</g)].map((m) => m[1]), ...[...read('web/configure.mjs').matchAll(/\bt\('([^']+)'/g)].map((m) => m[1]), ...[...read('profile/draft.mjs').matchAll(/error: '([^']+)'/g)].map((m) => m[1]), ...Object.keys(COLOURS).map((c) => c[0].toUpperCase() + c.slice(1))];
  assert.ok(said.length > 40);
  for (const s of said) assert.ok(words.includes(`'${s}': `) || words.includes(` ${s}: `), s);
});
