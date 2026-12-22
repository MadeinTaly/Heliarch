/* global PROFILES */
import { parse } from 'yaml';
import { check, describe, BOARDS } from '../tools/core.mjs';
import { createDevice } from '../tools/device.mjs';
import { colourOf, css, mix } from './light.mjs';
import { isLamp } from './lamp.mjs';
import { createScene } from './scene.mjs';
import { lang, setLang, t, translate } from './i18n.mjs';

translate(document);
const $ = (id) => document.getElementById(id);
const el = (tag, text = '', cls = '') => Object.assign(document.createElement(tag), { textContent: text, className: cls });
const still = matchMedia('(prefers-reduced-motion: reduce)').matches;
const hhmm = (m) => `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(Math.floor(m) % 60).padStart(2, '0')}`;
let profile, raw, device, app = null, at, minute = 0, playing = null, live = true, stage = null;
// The device's clock: the browser's own, or the moment chosen on the strip.
const clock = () => { const d = new Date(); if (!live) d.setHours(0, minute, 0, 0); return d; };

const lamps = () => (profile.outputs ?? []).filter((o) => o.role === 'light' || o.role === 'uv');
const controlOf = (o) => profile.controls?.find((c) => c.output === o.id);
function sceneState() {
  const has = lamps().length > 0, v = device.values(), m = mix(lamps(), v);
  // Without a lamp the room itself has a day.
  const room = minute > 360 && minute < 1140 ? Math.sin(((minute - 360) / 780) * Math.PI) : 0;
  const heater = (profile.outputs ?? []).find((o) => o.role === 'heater');
  return {
    lamp: has, ...(has ? m : { rgb: [room, room * 0.95, room * 0.85], level: room, glow: 0 }),
    levels: Object.fromEntries(lamps().map((o) => [o.id, v[o.id] === true ? 1 : (Number(v[o.id]) || 0) / 100])),
    warm: profile.kind === 'terrarium' && heater && v[heater.id] ? 1 : 0,
    // A pulse of seconds would be invisible at this speed: show it for ten minutes.
    mist: (profile.outputs ?? []).some((o) => o.role === 'mister' && (v[o.id] === true || [3, 6, 9].some((d) => at((minute - d + 1440) % 1440)[o.id] === true)))
  };
}

function fit(canvas) {
  const k = Math.min(devicePixelRatio || 1, 2), w = canvas.clientWidth, h = canvas.clientHeight;
  if (canvas.width !== Math.round(w * k) || canvas.height !== Math.round(h * k)) { canvas.width = Math.round(w * k); canvas.height = Math.round(h * k); }
  const ctx = canvas.getContext('2d');
  ctx.setTransform(k, 0, 0, k, 0, 0);
  return [ctx, w, h];
}
function paintStrip() {
  const [ctx, w, h] = fit($('strip')), sky = 62, day = Array.from({ length: 481 }, (_, i) => at((i * 3) % 1440));
  ctx.fillStyle = '#060B20'; ctx.fillRect(0, 0, w, h);
  day.forEach((v, i) => { ctx.fillStyle = css(mix(lamps(), v).rgb.map((c, k) => c + [0.004, 0.007, 0.02][k])); ctx.fillRect((i / 480) * w, 0, w / 480 + 1, sky); });
  ctx.fillStyle = '#1A2966';
  for (const x of [6, 12, 18]) ctx.fillRect((x / 24) * w, sky, 1, h);
  for (const o of profile.outputs ?? []) {
    if (controlOf(o)) continue;
    ctx.strokeStyle = tone(o); ctx.lineWidth = 2; ctx.beginPath();
    day.forEach((v, i) => { const n = v[o.id] === true ? 100 : Number(v[o.id]) || 0; ctx.lineTo((i / 480) * w, h - 5 - (n / 100) * (h - sky - 14)); });
    ctx.stroke();
  }
}
const tone = (o) => (o.role === 'light' || o.role === 'uv' ? css(colourOf(o).map((v) => 0.25 + v * 0.75)) : '#F3ECDD');

function showNow() {
  const now = clock();
  $('time').value = minute; $('time').setAttribute('aria-valuetext', hhmm(minute));
  $('live').hidden = live;
  stage?.show(live ? now.toLocaleTimeString('en-GB') : hhmm(minute), live ? now.toLocaleDateString(lang === 'it' ? 'it' : 'en-GB', { weekday: 'short', day: 'numeric', month: 'long', year: 'numeric' }) : t('Preview'));
  stage?.set(sceneState());
}

function showWiring() {
  const labels = BOARDS[raw.board.model]?.labels ?? {}, body = $('wiring');
  const name = (n) => { const l = Object.keys(labels).find((k) => labels[k] === n); return l === 'A0' ? l : l ? `${l} (GPIO${n})` : `GPIO${n}`; };
  const row = (...cells) => { const tr = el('tr'); tr.append(...cells.map((c) => el('td', c))); body.append(tr); };
  body.replaceChildren();
  for (const x of profile.expanders ?? []) row(`${x.driver.toUpperCase()} ${x.id}`, `SDA ${name(x.sda)}, SCL ${name(x.scl)}, OE ${name(x.oe)}`, t('10 kΩ from OE to 3.3 V'));
  for (const o of profile.outputs ?? []) row(t(o.label), o.pin === undefined ? t('{0}, channel {1}', o.expander, o.channel) : name(o.pin), o.note ?? (o.cutoff && t(o.cutoff)) ?? (o.pin !== undefined && o.type === 'pwm' && o.role === 'light' ? t('Verify output with control signal disconnected') : o.active_low ? t('Active low') : ''));
  for (const s of profile.sensors ?? []) row(t(s.label), s.pin === undefined ? `SDA ${name(s.sda)}, SCL ${name(s.scl)}, ${s.address ?? ''}` : name(s.pin), s.driver === 'ds18b20' ? t('4.7 kΩ to 3.3 V') : t(s.driver));
  $('fields').textContent = describe(profile).fields.map((f) => f.id).join(', ');
}

function verdict(errors) {
  const box = $('verdict'), open = ($('yaml').value.match(/# CONFIRM/g) ?? []).length;
  box.className = errors.length ? 'bad' : '';
  if (errors.length) {
    const ul = el('ul');
    ul.append(...errors.slice(0, 8).map((e) => el('li', e)));
    box.replaceChildren(el('p', t('Invalid profile. The simulator is still running the last valid version.')), ul);
  } else {
    const board = BOARDS[profile.board.model]?.name ?? profile.board.chip;
    box.replaceChildren(el('p', `${t('Validated for {0}.', board)} ${open ? t('Values to confirm: {0}. Do not connect any load.', open) : t('Pins, limits and protections are consistent.')}`));
  }
}

function read() {
  let p, errors;
  try { p = parse($('yaml').value, { maxAliasCount: 20 }); errors = check(p); } catch (e) { errors = [e.message.split('\n')[0]]; }
  if (!errors.length) {
    raw = p; device = createDevice(p, { now: clock, day: () => (p.year ? Number($('year').value) : null) }); profile = device.profile;
    $('yearBox').hidden = !p.year?.length;
    $('unplug').replaceChildren(new Option(t('All connected'), ''), ...(p.sensors ?? []).map((x) => new Option(t('{0} unplugged', t(x.label)), x.id)));
    $('unplugBox').hidden = !p.sensors?.length;
    showWiring(); app = null; if ($('frame').src) $('frame').src = page(); stage?.setLamps(lamps()); stage?.setHabitat(profile.kind); refresh();
  }
  verdict(errors);
}
const page = () => (isLamp(profile) ? 'lamp/' : 'app/');
function refresh() {
  const day = Number($('year').value);
  $('yearOut').textContent = new Date(Date.UTC(2001, 0, 1 + day)).toLocaleDateString(lang, { day: 'numeric', month: 'long', timeZone: 'UTC' });
  at = device.plan();
  paintStrip(); showNow();
}
let told = 0;
const goTo = (m) => { const before = minute; minute = ((Math.round(m) % 1440) + 1440) % 1440; showNow(); if (minute !== before && Date.now() - told > 150) { told = Date.now(); app?.poll(); } };
// The lamp's clock is the browser's.
function tick() { if (live && device) { const d = new Date(); goTo(d.getHours() * 60 + d.getMinutes()); } }
setInterval(tick, 1000);

function play(from, to, ms) {
  live = false; playing = { from, to, ms, start: performance.now() };
  $('play').textContent = t('Pause');
}
function stop() { playing = null; $('play').textContent = t('Play the day'); }

const today = () => { const d = new Date(); return Math.min(Math.round((Date.UTC(2001, d.getMonth(), d.getDate()) - Date.UTC(2001, 0, 1)) / 864e5), 364); };
let visible = true;
new IntersectionObserver(([e]) => { visible = e.isIntersecting; }).observe($('scene'));
function frame(now) {
  if (playing) {
    const k = Math.min((now - playing.start) / playing.ms, 1);
    goTo(playing.from + (playing.to - playing.from) * Math.max(k, 0));
    if (k === 1) stop();
  }
  if (visible && !(small.matches && document.querySelector('.stage').dataset.view === 'app')) stage?.render(still ? 0 : now / 1000);
  requestAnimationFrame(frame);
}

const pipe = async (bytes, stream) => new Uint8Array(await new Response(new Blob([bytes]).stream().pipeThrough(stream)).arrayBuffer());
const pack = async (s) => btoa(String.fromCharCode(...await pipe(new TextEncoder().encode(s), new CompressionStream('deflate-raw')))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
async function unpack(s) {
  const text = new TextDecoder().decode(await pipe(Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0)), new DecompressionStream('deflate-raw')));
  if (text.length > 100000) throw new Error('too long');
  return text;
}
async function copy(text, done) {
  try { await navigator.clipboard.writeText(text); $('said').textContent = done; } catch { $('said').textContent = t('The browser blocked the clipboard. Allow it, or select and copy the profile by hand.'); }
}

// The app in the frame talks to this instead of the network.
window.heliarch = {
  async request(method, path, body) { const r = device.request(method, path, body); if (method === 'POST') refresh(); return r; },
  ready(a) { app = a; },
  speak: (l) => speak(l),
  plan: (m) => at(m), clock,
  untouched: () => $('yaml').value === PROFILES.marine
};
const SIZES = { phone: [375, 740], tablet: [1000, 720], computer: [1280, 760] };
const small = matchMedia('(max-width: 62rem)');
function dress() {
  const kind = small.matches ? 'phone' : document.querySelector('[name=kind]:checked').value, [w, h] = SIZES[kind], box = $('gadget');
  document.querySelector('.stage').dataset.kind = box.dataset.kind = kind;
  if (small.matches) for (const e of [$('frame'), box]) e.removeAttribute('style');
  else {
    const pad = getComputedStyle(box.parentElement), room = box.parentElement.clientWidth - parseFloat(pad.paddingLeft) - parseFloat(pad.paddingRight);
    const k = Math.min(1, room / (w + 28), Math.max(innerHeight - 270, 430) / (h + 28));
    Object.assign($('frame').style, { width: `${w}px`, height: `${h}px`, transform: `scale(${k})` });
    Object.assign(box.style, { width: `${w * k + 20}px`, height: `${h * k + (kind === 'computer' ? 28 : 20)}px` });
  }
  stage?.resize();
}
for (const r of document.querySelectorAll('[name=kind]')) r.onchange = dress;
// On a phone the app and the tank take turns.
function view(name) {
  document.querySelector('.stage').dataset.view = name;
  $('show-app').setAttribute('aria-pressed', name === 'app'); $('show-tank').setAttribute('aria-pressed', name === 'tank');
  dress();
}
$('show-app').onclick = () => view('app'); $('show-tank').onclick = () => view('tank');
// Reload with the profile in the address, so that edits survive.
const speak = async (l) => { setLang(l); history.replaceState(null, '', `${location.pathname}#p=${await pack($('yaml').value)}`); location.reload(); };
$('lang').value = lang; $('lang').onchange = () => speak($('lang').value);

$('example').append(...Object.entries(PROFILES).sort(([a], [b]) => (b === 'marine') - (a === 'marine')).map(([id, y]) => new Option(t(parse(y).name), id)));
$('example').onchange = () => { $('yaml').value = PROFILES[$('example').value]; history.replaceState(null, '', location.pathname); read(); };
let typing;
$('yaml').oninput = () => { clearTimeout(typing); typing = setTimeout(read, 250); };
$('time').oninput = () => { stop(); live = false; goTo(Number($('time').value)); };
$('year').oninput = refresh;
$('unplug').onchange = () => { device.unplug($('unplug').value); showNow(); app?.poll(); };
$('play').onclick = () => (playing ? stop() : play(minute, minute + 1440, 24000));
$('live').onclick = () => { stop(); live = true; $('year').value = today(); refresh(); tick(); };
$('share').onclick = async () => { const url = `${location.origin}${location.pathname}#p=${await pack($('yaml').value)}`; history.replaceState(null, '', url); copy(url, t('Link copied. It contains the whole profile.')); };
$('save').onclick = () => { const a = Object.assign(document.createElement('a'), { href: URL.createObjectURL(new Blob([$('yaml').value])), download: `${raw.id}.yaml` }); a.click(); URL.revokeObjectURL(a.href); };
$('prompt').onclick = () => copy(`Use the heliarch skill to build the controller for this profile: firmware, web page and tests. Ask me about anything marked CONFIRM and about the wiring before writing code.\n\n\`\`\`yaml\n${$('yaml').value.trim()}\n\`\`\`\n`, t('Prompt copied. Paste it in Claude Code, with the skill installed.'));
addEventListener('resize', () => { if (at) paintStrip(); dress(); });
await document.fonts.load('84px Forum').catch(() => {});
try { stage = createScene($('scene')); } catch (e) { console.error(e); stage = null; $('scene').hidden = true; $('no3d').hidden = false; }

$('year').value = today();
$('example').value = 'marine';
$('yaml').value = PROFILES.marine;
read();
$('frame').src = page();
if (location.hash.startsWith('#p=')) {
  try { $('yaml').value = await unpack(location.hash.slice(3)); read(); } catch { $('said').textContent = t('This link is damaged, so the page shows an example instead.'); }
}
dress(); tick();
// Effects move by themselves.
setInterval(() => { if (visible) stage?.set(sceneState()); }, 120);
requestAnimationFrame(frame);
