// The password of a device: off until the owner wants it, asked only when needed, never kept in the browser.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { parse } from 'yaml';
import { firmware } from '../app/firmware.mjs';
import { check } from '../profile/check.mjs';
import { compile, header } from '../profile/compile.mjs';
import { withValues } from '../profile/settings.mjs';
import { fromYaml, toYaml } from '../profile/yaml.mjs';
import { door } from '../web/door.mjs';

const read = (f) => readFileSync(new URL(`../${f}`, import.meta.url), 'utf8'), load = (f, more) => { const p = parse(read(`profiles/${f}.yaml`)); if (more) p.firmware = { ...p.firmware, ...more }; return p; };

test('a profile that says nothing is open, as before', () => {
  for (const f of ['reef-simple', 'domraem-pwm5', 'lamp-tc664', 'ecotech-radion']) assert.equal(compile(load(f)).config.access, 'open', f);
  assert.equal(header(load('reef-simple')).err.length, 0); assert.ok(!toYaml(withValues(load('reef-simple'), { access: 'open' })).includes('access'));
});
test('light and look go through the profile and back, the password apart', () => {
  for (const access of ['light', 'look']) {
    const p = load('reef-simple', { access, password: 'my-own-password' }); assert.deepEqual(check(p), []);
    const { body } = fromYaml(toYaml(p)); assert.deepEqual([body.config.access, body.secrets.password, JSON.stringify([body.config, body.profile]).includes('my-own')], [access, 'my-own-password', false]);
    assert.equal(withValues(load('reef-simple'), { access }).firmware.access, access);
  }
  assert.match(check(load('reef-simple', { access: 'none' })).join(), /access/);
});
test('an image compiled with a closed door needs a key of its own', () => {
  assert.match(header(load('reef-simple', { access: 'look' })).err.join(), /password of your own/); assert.match(header(load('reef-simple', { access: 'look', password: 'heliarch' })).err.join(), /password of your own/);
  assert.equal(header(load('reef-simple', { access: 'look', password: 'my-own-password' })).err.length, 0);
});
test('a protected reef lamp gets the app that can ask', () => { assert.match(compile(load('lamp-tc664')).config.ui_url, /Heliarch-ui/); assert.match(compile(load('lamp-tc664', { access: 'look' })).config.ui_url, /Heliarch\/device/); });

// A device with a password, as firmware/ answers.
function device(password = 'my-own-password') {
  const d = { token: 'T1', calls: [], seen: [] };
  d.fetch = async (at, { method = 'GET', headers = {}, body } = {}) => {
    const path = at.startsWith('/') ? at : `/${at}`; d.calls.push(`${method} ${path}`); d.seen.push(JSON.stringify([path, headers, body]));
    const say = (status, x) => new Response(JSON.stringify(x), { status });
    if (path === '/api/login') return d.old ? say(404, {}) : d.slow ? say(429, {}) : JSON.parse(body).password === password ? say(200, { token: d.token }) : say(401, {});
    return method === 'GET' || headers.Authorization === `Bearer ${d.token}` ? say(200, { ok: true }) : say(401, { error: 'password required' });
  };
  return d;
}
const store = (seed = {}) => { const m = new Map(Object.entries(seed)); return { m, getItem: (k) => m.get(k) ?? null, setItem: (k, v) => m.set(k, v), removeItem: (k) => m.delete(k) }; };
const typing = (...words) => { const f = async ({ enter }) => { f.asked++; for (const w of words) { if (w === null) return false; try { await enter(w); return true; } catch (e) { f.said.push(e.message); } } return false; }; f.asked = 0; f.said = []; return f; };
const enter = (d, type, s = store(), key = 'token /') => ({ s, ...door({ t: (x) => x, ask: d.fetch, key, store: s, type }) }), post = { method: 'POST', body: '{}' };

test('looking never asks; changing asks once, then goes on by itself', async () => {
  const d = device(), type = typing('wrong', 'my-own-password'), e = enter(d, type);
  assert.equal((await e.go('/api/state')).status, 200); assert.equal(type.asked, 0);
  assert.equal((await e.go('/api/color', post)).status, 200); await e.go('/api/color', post); assert.deepEqual([type.asked, type.said], [1, ['Wrong password.']]);
  assert.deepEqual([...e.s.m], [['token /', 'T1']], 'the token is kept, the password is not');
});
test('many refusals together open one window', async () => {
  const d = device(), type = typing('my-own-password'), e = enter(d, type), all = await Promise.all(Array.from({ length: 6 }, () => e.go('/api/color', post)));
  assert.ok(all.every((r) => r.status === 200)); assert.equal(type.asked, 1);
});
test('who gives up is refused, and can try again', async () => {
  const d = device(), type = typing(null), e = enter(d, type); assert.equal((await e.go('/api/color', post)).status, 401); await e.go('/api/color', post); assert.equal(type.asked, 2); assert.equal(e.s.m.size, 0);
});
test('a changed password closes the old browsers', async () => {
  const d = device(), type = typing('my-own-password'), e = enter(d, type, store({ 'token /': 'T1' })); await e.go('/api/color', post); assert.equal(type.asked, 0);
  d.token = 'T2'; assert.equal((await e.go('/api/color', post)).status, 200); assert.deepEqual([type.asked, e.s.m.get('token /')], [1, 'T2']);
  e.signOut(); assert.deepEqual([e.inside(), e.s.m.size], [false, 0]);
});
test('two doors one behind the other are both asked, by name, each password at its own address', async () => {
  const d = device(), s = store({ k: 'OLD' }); let outer = false; const names = [], typed = [], both = async (path, o) => { if (path === '/api/login') { typed.push(['commander', JSON.parse(o.body).password]); outer = true; return new Response('{"ok":true}'); } if (path === 'api/login') typed.push(['lamp', JSON.parse(o.body).password]); return !outer && o?.method === 'POST' ? new Response('{"error":"x","whose":"Commander","door":"/api/login"}', { status: 401 }) : d.fetch(path, o); };
  const words = ['of-commander', 'my-own-password'], e = door({ t: (x) => x, ask: both, key: 'k', store: s, type: async ({ enter, whose }) => { names.push(whose); if (whose) assert.equal(s.m.get('k'), 'OLD', 'the token of the lamp is not touched'); await enter(words.shift()); return true; } });
  assert.equal((await e.go('api/color', post)).status, 200); assert.deepEqual([names, typed, s.m.get('k')], [['Commander', undefined], [['commander', 'of-commander'], ['lamp', 'my-own-password']], 'T1']);
  const away = []; const evil = door({ t: (x) => x, ask: async (p) => { away.push(p); return p.includes('login') ? new Response('{"token":"x"}') : new Response('{"door":"//evil.example/x"}', { status: 401 }); }, key: 'z', store: store(), type: async ({ enter }) => { await enter('w'); return true; } }); await evil.go('api/color', post); assert.ok(away.every((p) => p.startsWith('api/')), 'never to another site');
  let n = 0; const never = door({ t: (x) => x, ask: async (p) => (p.endsWith('login') ? new Response('{"token":"x"}') : new Response('{}', { status: 401 })), key: 'k', store: store(), type: async ({ enter }) => { n++; await enter('x'); return true; } }); assert.equal((await never.go('api/color', post)).status, 401); assert.equal(n, 2);
});
test('each device has its own token', async () => {
  const s = store(), a = device(), b = device(); b.token = 'B'; await enter(a, typing('my-own-password'), s, 'token /lamps/a/').go('/api/color', post); await enter(b, typing('my-own-password'), s, 'token /lamps/b/').go('/api/color', post);
  assert.deepEqual([s.m.get('token /lamps/a/'), s.m.get('token /lamps/b/')], ['T1', 'B']); assert.ok(b.seen.every((x) => !x.includes('T1')));
});
test('a device that knows only tokens takes what is typed; one that is asked too often says so; no storage, no fall', async () => {
  const d = device(); d.old = true; const e = enter(d, typing('T1')); assert.equal((await e.go('/api/color', post)).status, 200);
  const slow = device(), type = typing('my-own-password'); slow.slow = true; await enter(slow, type).go('/api/color', post); assert.match(type.said[0], /Too many/);
  const broken = { getItem() { throw new Error('private'); }, setItem() { throw new Error('private'); }, removeItem() { throw new Error('private'); } }; assert.equal((await enter(device(), typing('my-own-password'), broken).go('/api/color', post)).status, 200);
});
test('the app knows whether it is a guest, and an older firmware says nothing', async () => {
  const profile = load('reef-simple'), { config } = compile(profile), out = Object.fromEntries(config.lights.map((l) => [l.key, 5]));
  const state = async (more) => { const go = await firmware(async (m, path) => ({ '/api/profile': { fw: '1.8.0', chip: config.chip, profile }, '/api/config': { nickname: '', theme: '', gamma: 1 }, '/api/tank': { tank: null }, '/api/state': { time: '12:00:00', time_ok: true, mode: 'AUTO', base: out, out, masterPower: 100, fan: {}, ...more } })[path]); return go('GET', '/api/state'); };
  const guest = await state({ access: 'look', owner: false }), old = await state({}); assert.deepEqual([guest.access, guest.owner, 'access' in old], ['look', false, false]);
});
test('every new sentence is in Italian too', () => {
  const words = read('web/i18n.mjs'), app = read('app/app.mjs'), part = app.slice(app.indexOf('function visitor()'), app.indexOf('const photo =')) + read('web/door.mjs');
  for (const [, s] of part.matchAll(/'([A-Z][^'\n]{3,})'/g)) if (!['POST'].includes(s) && /[a-z]/.test(s) && !s.startsWith('Content') && !s.startsWith('Authorization')) assert.ok(words.includes(`'${s}':`) || new RegExp(`[ ,{]${s}:`).test(words), s);
});
