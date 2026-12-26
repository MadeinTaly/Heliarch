// Commander as an app: offered while it is not installed, in the way each browser allows, and never insisted on.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { offer, seen, watch } from '../commander/install.mjs';

const read = (f) => readFileSync(new URL(`../${f}`, import.meta.url), 'utf8'), UA = { android: 'Mozilla/5.0 (Linux; Android 15) Chrome/143 Mobile Safari/537.36', iphone: 'Mozilla/5.0 (iPhone; CPU iPhone OS 19_0 like Mac OS X) Safari', ipad: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15) Safari', mac: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15) Safari', linux: 'Mozilla/5.0 (X11; Linux x86_64) Firefox/146.0' };
function browser(ua, { standalone = false, touch = 0, store = new Map() } = {}) {
  const w = new EventTarget(); return Object.assign(w, { store, navigator: { userAgent: UA[ua], maxTouchPoints: touch }, matchMedia: (q) => ({ matches: standalone && q.includes('standalone') }), localStorage: { getItem: (k) => store.get(k) ?? null, setItem: (k, v) => store.set(k, v) } });
}
const ready = (w, outcome) => { const e = new Event('beforeinstallprompt', { cancelable: true }); e.asked = 0; e.prompt = async () => { e.asked++; }; e.userChoice = Promise.resolve({ outcome }); w.dispatchEvent(e); return e; };

test('each browser is offered what it can do', () => {
  const way = (ua, o) => watch(() => {}, browser(ua, o)).banner();
  assert.deepEqual([way('android'), way('iphone'), way('ipad', { touch: 5 }), way('mac'), way('linux')], ['menu', 'share', 'share', null, null]);
  for (const ua of ['android', 'iphone', 'linux']) assert.equal(way(ua, { standalone: true }), null, `${ua}, already the app`); assert.equal(seen(Object.assign(browser('iphone'), { navigator: { userAgent: UA.iphone, standalone: true } })).standalone, true);
  assert.equal(offer({ prompt: {}, ios: false, mobile: true }), 'button');
});
test('one touch installs, then it is not offered any more', async () => {
  const w = browser('linux'); let drawn = 0; const app = watch(() => drawn++, w); assert.equal(app.banner(), null); const e = ready(w, 'accepted'); assert.deepEqual([app.banner(), e.defaultPrevented, drawn], ['button', true, 1]);
  await app.install(); await app.install(); assert.deepEqual([e.asked, app.banner(), app.link()], [1, null, null]); assert.equal(watch(() => {}, browser('android', { store: w.store })).banner(), null, 'also the next time');
});
test('installed from the menu of the browser counts too', () => { const w = browser('android'), app = watch(() => {}, w); w.dispatchEvent(new Event('appinstalled')); assert.deepEqual([app.banner(), app.link()], [null, null]); });
test('who closes it is left alone, and finds it at the bottom', async () => {
  const w = browser('android'), app = watch(() => {}, w); app.close(); assert.deepEqual([app.banner(), app.link()], [null, 'menu']); const again = watch(() => {}, browser('android', { store: w.store })); assert.deepEqual([again.banner(), again.link()], [null, 'menu']);
  const no = browser('linux'), other = watch(() => {}, no); ready(no, 'dismissed'); await other.install(); assert.equal(other.banner(), null, 'the prompt works once'); ready(no); assert.equal(other.banner(), 'button');
});
test('removed from the phone, it can be installed again', () => { const w = browser('android', { store: new Map([['app', 'installed']]) }), app = watch(() => {}, w); assert.equal(app.link(), null); ready(w); assert.equal(app.link(), 'button'); });
test('no storage, no fall', () => { const w = browser('android'); w.localStorage = { getItem() { throw new Error('private'); }, setItem() { throw new Error('private'); } }; const app = watch(() => {}, w); assert.equal(app.banner(), 'menu'); app.close(); });
test('the manifest and its pictures are what they say, and the server gives them', () => {
  const m = JSON.parse(read('commander/manifest.webmanifest')), server = read('commander/server.mjs'); assert.deepEqual([m.name, m.start_url, m.scope, m.display], ['Heliarch Commander', '/', '/', 'standalone']); assert.ok(server.includes("'/manifest.webmanifest'"));
  for (const { src, sizes, type } of m.icons) { const png = readFileSync(new URL(`../commander/icons${src}`, import.meta.url)); assert.equal(type, 'image/png'); assert.equal(`${png.readUInt32BE(16)}x${png.readUInt32BE(20)}`, sizes); assert.ok(server.includes(sizes.split('x')[0])); }
  const page = read('commander/index.html'); for (const x of ['rel="manifest"', 'apple-touch-icon']) assert.ok(page.includes(x));
});
test('what the banner says is in Italian too', () => { const words = read('web/i18n.mjs'), shell = read('commander/shell.mjs'); for (const [, s] of shell.slice(shell.indexOf('const HOW'), shell.indexOf('let asked')).matchAll(/'([A-Z][a-z][^']{3,})'/g)) assert.ok(words.includes(`'${s}':`) || words.includes(` ${s}:`), s); });
