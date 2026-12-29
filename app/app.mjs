// The Heliarch app. It knows the contract, not the device: everything on screen comes from GET /api/device.
import { GAP } from '../profile/check.mjs';
import { minutes, season, simulate, yearDay } from '../tools/sim.mjs';
import { HABITATS, habitatOf } from '../scene/habitat-of.mjs';
import { colourOf, css, mix } from '../web/light.mjs';
import { lookButton } from '../scene/look.mjs';
import { habitatState } from '../web/state.mjs';
import { lang, number, setLang, t } from '../web/i18n.mjs';
import { adopt, fit, FULL, parts, pulseKey, toPoints, toSlots } from '../web/day.mjs';
import { door } from '../web/door.mjs';
import { follower } from '../web/drag.mjs';
import { send } from '../web/update.mjs';
import { manage } from './manage.mjs';
import { studio } from './studio.mjs';
import { apart, dress as wear, picker, THEMES, together } from '../web/look.mjs';
import '../lamp-ui/public/js/vendor/dayrhythm.min.js';

const el = (tag, props = {}, ...kids) => { const e = Object.assign(document.createElement(tag), props); e.append(...kids); return e; };
const ICONS = {
  home: '<path d="M4 11 12 4l8 7v9h-5v-6H9v6H4z"/>', colour: '<path d="M6 4v5M6 13v7M12 4v9M12 17v3M18 4v3M18 11v9"/><circle cx="6" cy="11" r="2"/><circle cx="12" cy="15" r="2"/><circle cx="18" cy="9" r="2"/>',
  day: '<path d="M3 19h18M7 19a5 5 0 0 1 10 0M12 7v3M4.5 11.5l2 1.5M19.5 11.5l-2 1.5"/>', device: '<path d="M4 5h16v4H4zM8 13l-1.5 6M12 13v6M16 13l1.5 6"/>',
  options: '<circle cx="12" cy="12" r="3"/><path d="M12 3v3M12 18v3M3 12h3M18 12h3M5.6 5.6l2.1 2.1M16.3 16.3l2.1 2.1M18.4 5.6l-2.1 2.1M7.7 16.3l-2.1 2.1"/>',
  power: '<path d="M12 3v8M6.3 7.3a8 8 0 1 0 11.4 0"/>', photo: '<path d="M4 8h3l2-2.5h6L17 8h3v11H4z"/><circle cx="12" cy="13" r="3.2"/>',
  clouds: '<path d="M7 18h10a4 4 0 0 0 .5-8 6 6 0 0 0-11.4 1.6A3.3 3.3 0 0 0 7 18z"/>', rain: '<path d="M7 14h10a3.6 3.6 0 0 0 .5-7.2A5.6 5.6 0 0 0 6.800 8.300 3 3 0 0 0 7 14zM8.500 17l-1 3M12.500 17l-1 3M16.500 17l-1 3"/>',
  lightning: '<path d="M13 3 5.500 13.500H11L10 21l8-11h-5.500z"/>', storm: '<path d="M7 15a4 4 0 0 1-.9-7.900 6 6 0 0 1 11.400 1A3.500 3.500 0 0 1 17 15M12 12l-2 4h4l-2 4"/>',
  ripple: '<path d="M3 8c3-2.500 6 2.500 9 0s6-2.500 9 0M3 13c3-2.500 6 2.500 9 0s6-2.500 9 0M3 18c3-2.500 6 2.500 9 0s6-2.500 9 0"/>', fog: '<path d="M4 7h12M8 11h12M4 15h13M9 19h9"/>'
};
// Only the fixed drawings above go through innerHTML, never text from a device.
const svg = (inner) => { const s = document.createElementNS('http://www.w3.org/2000/svg', 'svg'); s.setAttribute('viewBox', '0 0 24 24'); s.setAttribute('aria-hidden', 'true'); s.innerHTML = inner; return s; };
const icon = (name) => svg(ICONS[name]);
// Slots wear the light they give, with a veil that keeps the text readable.
const SLOTS = ':host{--dr-tint-opacity:1;--dr-font:Archivo,system-ui,sans-serif;--dr-surface:var(--day);--dr-surface-soft:var(--day-soft);--dr-ink:var(--ink);--dr-muted:var(--muted);--dr-accent:var(--accent);--dr-border:var(--day-line);--dr-now:#e8432f}.dr-root{border-color:transparent!important}.dr-root .dr-button:not(.dr-button-primary,.dr-button-danger){border-color:transparent!important;background:var(--dr-surface-soft)!important}.dr-track-wrap{padding:0!important}.dr-track{clip-path:inset(0 round 4px);isolation:isolate}.dr-slot{border-radius:0!important;border-width:0!important;box-shadow:none!important;color:#fff}.dr-slot-tint{background:var(--flow,var(--bg))!important}.dr-track::before{content:"";position:absolute;inset:0;z-index:1;pointer-events:none;background:linear-gradient(90deg,rgb(var(--veil)/.7),rgb(var(--veil)/.6) 60%,rgb(var(--veil)/.12) 92%)}.dr-track[data-orient=horizontal]::before{background:linear-gradient(rgb(var(--veil)/.6),rgb(var(--veil)/.45) 55%,transparent)}.dr-slot[data-thin] .dr-slot-content{visibility:hidden}.dr-track[data-orient=vertical] .dr-slot[data-short] .dr-slot-content{padding-block:0!important}.dr-track[data-orient=vertical] .dr-slot[data-short] :is(.dr-slot-time,.dr-slot-label){font-size:.75rem!important;line-height:.85rem!important}:has(> .dr-field){display:grid!important;grid-template-columns:repeat(2,minmax(0,1fr));column-gap:.75rem;align-items:end}:has(> .dr-field)>*{grid-column:1/-1}.dr-field:has([id$="-f-before"]),.dr-field:has([id$="-f-after"]),.dr-field:has([id$="-f-much"],[id$="-f-fast"]){grid-column:auto}.block{margin:.9rem 0 .1rem;padding-top:.8rem;border-top:1px solid var(--dr-border);font-size:.95rem;font-weight:620;color:var(--dr-ink)}.dr-dialog:has([id$="-f-fx"] option:is([value=""],[value=moon]):checked) .dr-field:has([id$="-f-much"],[id$="-f-fast"]){display:none}.dr-root{padding:.75rem!important}.dr-slot-content{z-index:3;text-shadow:0 1px 3px rgb(0 10 40/.6)}.dr-track[data-orient=vertical] .dr-slot-content{align-items:flex-start!important;padding:.35rem .8rem!important}.dr-slot-time{color:inherit!important;font-weight:600!important}.dr-slot-model{position:absolute!important;inset:0;width:100%;height:100%;opacity:0}.dr-handle{z-index:4!important}.dr-handle-grip{background:#fff!important}.dr-now-line,.dr-now-badge{background:#e8432f!important}.dr-model-grid{display:none!important}.dr-dialog::backdrop{background:rgb(var(--veil)/.72)!important}.dr-toggle-row{display:flex!important;align-items:center;justify-content:space-between;flex-direction:row-reverse;width:100%}.dr-toggle-row input,input[type=checkbox]{width:1.6rem!important;height:1.6rem!important;margin:0;flex:none;accent-color:var(--accent)}.dr-field:has(input[type=number]) .dr-field-value{display:none!important}input[type=number]{appearance:textfield}.dr-now-badge{color:#0a1230!important;font-weight:700}';
const OUTPUT = new Set(['light', 'uv', 'fan', 'heater', 'cooler', 'pump', 'valve', 'mister', 'other']);
const word = (s) => t((s[0].toUpperCase() + s.slice(1)).replaceAll('_', ' '));
const percent = (v) => number(v, v > 0 && v < 10 ? 1 : 0);
const show = (f, v) => {
  if (v === null || v === undefined) return t('no reading');
  if (f.type === 'boolean') return t(v ? 'on' : 'off');
  if (f.unit === '0/1') return t(f.role === 'leak' ? (v ? 'Water!' : 'Dry') : f.role === 'level' ? (v ? 'Full' : 'Low') : v ? 'Yes' : 'No');
  return `${f.unit === '%' ? percent(v) : number(v)} ${f.unit ?? ''}`.trim();
};
const hhmm = (m) => `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(Math.floor(m % 60)).padStart(2, '0')}`;
const brief = (m) => [m >= 60 && `${Math.floor(m / 60)} h`, m % 60 && `${m % 60} min`].filter(Boolean).join(' ');
const span = (m) => (m >= 60 ? `${Math.floor(m / 60)} h ` : '') + `${Math.round(m % 60)} min`;
function moon(date) {
  const age = (((date - Date.UTC(2000, 0, 6, 18, 14)) / 864e5 / 29.530588853) % 1 + 1) % 1, x = Math.cos(age * 2 * Math.PI) * 11, waxing = age < 0.5;
  return svg(`<circle cx="12" cy="12" r="11" fill="#dfe9ff" fill-opacity=".12"/><path fill="#dfe9ff" d="M12 1A11 11 0 0 ${waxing ? 1 : 0} 12 23A${Math.abs(x).toFixed(2)} 11 0 0 ${(x > 0) === waxing ? 0 : 1} 12 1"/>`);
}

export async function start(root, request, speak = (l) => { setLang(l); location.reload(); }, scenes = "scene/", logo = "logo.svg") {
  const device = await request('GET', '/api/device'), fields = device.fields, by = Object.fromEntries(fields.map((f) => [f.id, f]));
  const outputs = fields.filter((f) => f.access === 'rw' && OUTPUT.has(f.role)), lamps = outputs.filter((f) => f.role === 'light' || f.role === 'uv'), others = outputs.filter((f) => !lamps.includes(f));
  const dimmers = lamps.filter((f) => f.role === 'light' && f.type === 'number'), effects = by.effect?.options.filter((o) => o !== 'none') ?? [];
  const light = ['intensity', 'preset', 'cycle'].map((id) => by[id]).filter(Boolean), limits = fields.filter((f) => f.role === 'threshold');
  const faults = fields.filter((f) => f.role === 'fault'), system = fields.filter((f) => ['rssi', 'uptime', 'est_power'].includes(f.id));
  const readings = fields.filter((f) => f.access === 'r' && !faults.includes(f) && !system.includes(f));
  // Fields of a kind this app does not know still get a control.
  const unknown = fields.filter((f) => f.access === 'rw' && !['mode', 'effect'].includes(f.id) && ![...outputs, ...light, ...limits].includes(f));
  // The tank of the preview: the one of the profile, or the one chosen in the options of this browser.
  const picked = { get: () => { try { return localStorage.getItem(`tank ${device.id}`); } catch { return null; } }, set: (v) => { try { localStorage.setItem(`tank ${device.id}`, v); } catch { /* private window */ } } };
  const tankOf = () => { const x = picked.get(); return x && x !== 'own' ? x : habitatOf({ kind: device.kind, id: device.id, outputs, habitat: device.habitat, tank: device.tank }); };
  Object.assign(device, apart(device.tank)); const look = () => wear(device, logo); look();
  const name = (id) => t(by[id]?.label ?? id), tint = (f) => css(colourOf(f).map((v) => 0.22 + v * 0.78));
  const has = (feature) => device.features?.[feature] !== false;
  let state = null, day = [], saved = '[]', plan = () => ({}), today = plan, drawn = null, phases = [], updates = [], timer, page = 'home';

  const main = el('main'), said = el('p', { className: 'note' }), fault = el('p', { className: 'fault', hidden: true });
  said.setAttribute('role', 'status'); fault.setAttribute('role', 'alert');
  const tabs = [['home', t('Home')], ...(outputs.length ? [['colour', t(lamps.length ? 'Colour' : 'Outputs')], ['day', t('Day')]] : []), ['device', t(lamps.length && !others.length ? 'Lamp' : 'Device')], ['options', t('Options')]]
    .map(([id, label]) => el('button', { type: 'button', id: `tab-${id}`, onclick: () => { open(id, true); scrollTo(0, 0); } }, icon(id), el('span', { textContent: label })));
  main.append(fault);
  root.replaceChildren(main, el('nav', { ariaLabel: t('Sections') }, el('div', {}, ...tabs)));

  async function post(path, body) {
    let ok = true;
    try { await request('POST', path, body); said.textContent = ''; } catch (e) { ok = false; said.textContent = t('Not changed: {0}.', `${e.message}${e.field ? ` (${name(e.field)})` : ''}`); }
    await poll();
    return ok;
  }
  const write = (values, hold_min = 0) => post('/api/fields', { values, hold_min });
  const finger = follower((id, value) => write({ [id]: value }), () => refresh()), drag = (id, value) => finger.drag(id, value);
  const backToDay = () => post('/api/auto', {});
  function effect(id, minutesOn) {
    if (state.fields.effect === id) return write({ effect: 'none' });
    if (['lightning', 'storm'].includes(id) && !confirm(t('This effect can flash the lights. Avoid it near people sensitive to flashing light, or animals that startle.'))) return null;
    return write({ effect: id }, minutesOn);
  }
  // What the lamp behind a gateway does differently, and the colours it turned out not to have.
  function lacks() {
    if (!device.gateway) return [];
    const none = el('p', { className: 'note' });
    updates.push((s) => { none.textContent = s.missing ? t('This lamp does not have: {0}.', s.missing.map(name).join(', ')) : ''; });
    return [el('p', { className: 'note', textContent: [t('Commanded over Bluetooth: a change takes a few seconds to arrive.'), ...(device.gateway.without.includes('effects') ? [t('It has no effects.')] : [])].join(' ') }), none];
  }
  // Protected by the owner, who is not this person: said once, with the way in.
  function visitor() {
    if (!request.signIn) return [];
    const text = el('span'), box = el('div', { className: 'visitor', hidden: true }, text, el('button', { type: 'button', textContent: t('Sign in'), onclick: async () => { await request.signIn(); await poll(); } }));
    updates.push((s) => { box.hidden = s.owner !== false; text.textContent = t(s.access === 'light' ? 'You can change light and effects, for 2 hours at most.' : 'You can look. Only the owner changes things.'); });
    return [box];
  }
  // Off until the owner wants it.
  function access() {
    if (!request.signIn || state?.access === undefined) return [];
    const ways = { open: 'Everyone at home changes everything', light: 'Without password only light and effects, for 2 hours at most', look: 'Without password one can only look' };
    const choose = el('select', { id: 'access', ariaLabel: t('Without password') }, ...Object.entries(ways).map(([value, label]) => el('option', { value, textContent: t(label) }))), note = el('p', { className: 'note' });
    const now = el('input', { type: 'password', autocomplete: 'current-password' }), next = el('input', { type: 'password', autocomplete: 'new-password', minLength: 8, maxLength: 63 }), out = el('button', { type: 'button', className: 'wide soft', textContent: t('Sign out'), onclick: async () => { request.signOut(); await poll(); } });
    note.setAttribute('role', 'status'); choose.value = state.access;
    choose.onchange = async () => {
      // Whoever closes the door must have the key in hand.
      if (choose.value !== 'open' && !await request.signIn()) { choose.value = state.access; return; }
      try { await request('POST', '/api/config', { access: choose.value }); note.textContent = t('Saved.'); } catch (e) { note.textContent = e.message.startsWith('access:') ? t('First choose a password of your own, here below.') : t('Not changed: {0}.', e.message); }
      await poll(); choose.value = state.access;
    };
    const change = el('form', { onsubmit: async (e) => {
      e.preventDefault();
      try { const { token } = await request('POST', '/api/password', { password: next.value }, now.value); request.keep(token); now.value = next.value = ''; note.textContent = t('New password in use.'); } catch (x) { note.textContent = x.status === 401 ? t('Wrong password.') : t('It takes 8 to 63 characters, and not the first one.'); }
    } }, el('label', { className: 'row' }, el('span', { textContent: t('Present password') }), now), el('label', { className: 'row' }, el('span', { textContent: t('New password') }), next), el('button', { className: 'wide soft', textContent: t('Change the password') }));
    updates.push((s) => { out.hidden = s.access === 'open' || !s.owner; });
    return [el('section', { id: 'access-section' }, el('h2', { textContent: t('Who can change things') }), el('div', { className: 'row' }, el('span', { textContent: t('Without password') }), choose), change, el('p', { className: 'note', textContent: t('The first password is heliarch. It is also that of updates and of the access point.') }), out, note)];
  }
  const photo = () => write(Object.fromEntries(dimmers.map((f) => [f.id, typeof device.features?.photo === 'object' ? device.features.photo[f.id] ?? 0 : f.cct_k ? 90 : f.peak_nm < 500 ? 25 : 40])), 3);

  function control(f) {
    const text = el('b'), hand = el('small', { className: 'hand', textContent: t('By hand'), hidden: true }), row = el('div', { className: 'row' }, el('span', { textContent: t(f.label) }));
    let input;
    if (f.type === 'enum') { input = el('select', {}, ...f.options.map((o) => el('option', { value: o, textContent: word(o), disabled: o === 'custom' }))); input.onchange = () => { if (f.id === 'preset' && state.fields.preset === 'custom' && !confirm(t('The day you changed will be lost. To have it back, keep it first from the Day page. Go on?'))) input.value = 'custom'; else write({ [f.id]: input.value }); }; row.append(input); }
    else if (f.type === 'boolean') { input = el('input', { type: 'checkbox', onchange: () => write({ [f.id]: input.checked }) }); input.setAttribute('role', 'switch'); row.append(text, input); }
    else if (f.role === 'threshold') { input = el('input', { type: 'number', min: f.min, max: f.max, step: f.step, onchange: () => write({ [f.id]: Number(input.value) }) }); row.firstChild.append(` (${f.unit})`); row.append(input); }
    else { input = el('input', { type: 'range', min: f.min, max: f.max, step: f.step, oninput: () => { text.textContent = show(f, Number(input.value)); drag(f.id, Number(input.value)); } }); row.append(text, input); if (lamps.includes(f)) input.style.setProperty('--c', tint(f)); }
    row.firstChild.append(hand);
    input.setAttribute('aria-label', t(f.label));
    updates.push((s) => {
      hand.hidden = !(f.id in s.manual);
      if (finger.holds(f.id) || (input.type === 'number' && document.activeElement === input)) return;
      const v = s.fields[f.id];
      if (input.type === 'checkbox') input.checked = v === true; else input.value = v;
      text.textContent = show(f, v);
    });
    return row;
  }
  function vital(f) {
    const value = el('strong');
    updates.push((s) => {
      const v = s.fields[f.id], bad = v === null || (faults.includes(f) && v) || (f.role === 'leak' && v === 1);
      value.className = bad ? 'bad' : '';
      value.textContent = faults.includes(f) ? t(v ? 'Active' : 'Fine') : f.id === 'uptime' ? span(v / 60) : show(f, v);
    });
    return el('div', {}, el('span', { textContent: t(f.label) }), value);
  }
  const part = (title, list, make, cls = 'list') => (list.length ? [el('section', {}, el('h2', { textContent: title }), el('div', { className: cls }, ...list.map(make)))] : []);
  const tile = (id, label, sub, click) => {
    const b = el('button', { type: 'button', onclick: click }, icon(id), el('span', { textContent: label }));
    if (sub) b.append(el('small', { textContent: sub }));
    if (id !== 'photo') updates.push((s) => b.setAttribute('aria-pressed', s.fields.effect === id));
    return b;
  };
  const back = () => { const b = el('button', { type: 'button', id: 'auto', className: 'wide', textContent: t('Return to the day'), onclick: backToDay }); updates.push((s) => { b.hidden = !Object.keys(s.manual).length && s.mode === 'auto'; }); return b; };
  function water() {
    const glow = el('div', { className: 'light' });
    updates.push((s) => { const { rgb } = mix(lamps, s.fields); glow.style.setProperty('--light', lamps.length ? css(rgb.map((v, i) => v * 0.85 + [0.004, 0.01, 0.05][i])) : 'rgb(60 74 140)'); });
    return [glow, el('div', { className: 'shade' })];
  }
  // The habitat in 3D, under the light and the effect of this moment. It loads the first time this page opens, then waits, still, for the next.
  let kept = null;
  function habitat() {
    const tank = tankOf(), room = getComputedStyle(document.documentElement).getPropertyValue('--bg').trim(), key = JSON.stringify([tank, room]);
    if (kept?.key === key) return kept.box;
    const canvas = el('canvas', { role: 'img', ariaLabel: t('Live preview'), title: t('Touch a fish, or the surface to feed them') }), look = el('button', { className: 'look' }), ready = lookButton(look, t), box = el('div', { className: 'habitat' }, canvas, look), still = matchMedia('(prefers-reduced-motion: reduce)').matches, mine = kept = { key, box };
    canvas.addEventListener('webglcontextlost', () => { mine.key = null; }); // the next visit builds it again
    import(`${scenes}habitat.js`).then(({ createHabitat }) => {
      if (kept !== mine) return;
      const view = createHabitat(canvas, { base: scenes, still, compact: true, lively: true, room }), size = new ResizeObserver(() => { if (box.isConnected) view.resize(); }); let last = 0;
      view.setLamps(lamps); view.setHabitat(tank).then(() => ready(view)).catch(() => { mine.key = null; box.hidden = true; }); size.observe(canvas);
      const draw = (now) => {
        if (kept !== mine || box.hidden) { size.disconnect(); view.dispose(); return; }
        requestAnimationFrame(draw);
        if (!box.isConnected || document.hidden || now - last < 32) return;
        last = now; view.set(habitatState(outputs, state?.fields ?? {}, { flashes: effects.includes('lightning') })); view.render(now / 1000);
      };
      requestAnimationFrame(draw);
    }).catch(() => { mine.key = null; box.hidden = true; });
    return box;
  }
  function tankStudio() {
    const keep = async (tank) => { if (!await post('/api/tank', { tank: together(tank, device.icon) })) return false; device.tank = tank; picked.set('own'); return true; };
    const box = studio({ el, t, scenes, lamps, tank: typeof tankOf() === 'object' ? tankOf() : null, start: tankOf(), light: () => habitatState(outputs, state?.fields ?? {}, { flashes: effects.includes('lightning') }), save: device.nickname === undefined ? undefined : keep, choose: picked.set });
    box.addEventListener('close', () => open('colour'));
  }
  // Nickname, theme and icon live in the device: whoever opens it sees the same.
  function identity() {
    if (device.nickname === undefined) return [];
    const change = async (values) => { if (await post('/api/config', values)) { Object.assign(device, values); open('options'); said.textContent = t('Saved.'); } };
    const nick = el('input', { type: 'text', id: 'nickname', maxLength: 16, value: device.nickname, autocomplete: 'off', onchange: () => change({ nickname: nick.value.trim() }) });
    const theme = el('select', { id: 'theme', onchange: () => change({ theme: theme.value }) }, ...Object.entries(THEMES).map(([value, x]) => el('option', { value, textContent: t(x.label) })));
    theme.value = device.theme in THEMES ? device.theme : 'heliarch';
    const icons = picker({ look: device, logo, t, fail: (text) => { said.textContent = text; }, save: async (icon) => { if (await post('/api/tank', { tank: together(device.tank, icon) })) { device.icon = icon; open('options'); said.textContent = t('Saved.'); } } });
    return [el('section', {}, el('h2', { textContent: t('This tank') }), el('div', { className: 'list' }, el('label', { className: 'row' }, el('span', { textContent: t('Nickname') }), nick), el('label', { className: 'row' }, el('span', { textContent: t('Theme') }), theme), el('div', { className: 'row' }, el('span', { textContent: t('Icon') }), icons)))];
  }
  function strip() {
    const canvas = el('canvas'), mark = el('i'), clock = el('span'), bar = el('button', { type: 'button', className: 'strip', ariaLabel: t('The day'), onclick: () => open('day', true) }, canvas, mark, clock);
    requestAnimationFrame(() => drawDay(canvas));
    updates.push((s) => {
      const d = new Date(s.time * 1000), at = ((d.getHours() * 60 + d.getMinutes()) / 1440) * 100;
      mark.style.left = `${at}%`; clock.style.left = `${Math.min(Math.max(at, 6), 94)}%`; clock.textContent = s.time_ok ? hhmm(d.getHours() * 60 + d.getMinutes()) : t('No time');
    });
    return [bar, el('div', { className: 'hours', ariaHidden: 'true' }, ...[0, 6, 12, 18, 24].map((h) => el('span', { textContent: h })))];
  }
  function drawDay(canvas) {
    const w = (canvas.width = canvas.clientWidth || 300), h = (canvas.height = 40), ctx = canvas.getContext('2d');
    for (let x = 0; x < w; x++) { ctx.fillStyle = css(mix(lamps, today((x / w) * 1440)).rgb.map((c, i) => c + [0.0015, 0.003, 0.012][i])); ctx.fillRect(x, 0, 1, h); }
    ctx.fillStyle = 'rgb(255 255 255 / 60%)';
    for (const p of day) if (!p.for_s) ctx.fillRect((minutes(p.at) / 1440) * w, h - 8, 1, 8);
  }

  // Whose tank this is, on every page.
  const brand = () => {
    const { emblem, nick } = look(), tag = nick && el('b', { className: 'nick' }, ...(emblem ? [el('img', { src: emblem, alt: '' })] : []), nick);
    return el('div', { className: 'brand' }, el('img', { src: logo, alt: '' }), 'Heliarch', ...(tag ? [tag] : []));
  };

  // Days kept on the device to come back to. Picking one only shows it in the editor: it runs once it is saved.
  async function keptDays(box) {
    let all; try { all = await request('GET', '/api/days'); } catch { return; } // a device that keeps none
    const mine = all.mine ?? [], name = el('input', { type: 'text', maxLength: 24, required: true, ariaLabel: t('Name'), placeholder: t('Name') });
    const keep = async (list) => { try { await request('POST', '/api/days', { ...all, days: all.days ?? [], mine: list }); said.textContent = ''; await keptDays(box); } catch (e) { said.textContent = t('Not changed: {0}.', e.message); } };
    const row = (d) => el('div', { className: 'pair' }, el('button', { type: 'button', className: 'wide soft', textContent: d.name, onclick: () => { day = structuredClone(d.points); rethink(); open('day', true); } }), el('button', { type: 'button', className: 'drop', textContent: '×', ariaLabel: t('Forget {0}', d.name), onclick: () => confirm(t('Forget {0}?', d.name)) && keep(mine.filter((x) => x !== d)) }));
    box.replaceChildren(el('h2', { textContent: t('Days kept') }), ...mine.map(row), el('form', { className: 'pair', onsubmit: (e) => { e.preventDefault(); const n = name.value.trim(); if (n) keep([...mine.filter((x) => x.name !== n), { name: n, points: day }]); } }, name, el('button', { className: 'wide soft', textContent: t('Keep this day') })));
  }

  const pages = {
    home() {
      const mode = el('p', { className: 'mode' }), title = el('h1'), since = el('p', { className: 'since' }), next = el('p', { className: 'next' }), sky = el('span');
      const power = el('button', { type: 'button', className: 'power', ariaLabel: t('Lights on or off'), hidden: !lamps.length }, icon('power'));
      const dark = (s) => lamps.every((f) => f.id in s.manual && !s.fields[f.id]);
      // Lights only: heaters and pumps have to go on when someone wants the dark.
      power.onclick = () => (dark(state) || state.mode === 'off' ? post('/api/auto', state.mode === 'off' ? {} : { outputs: lamps.map((f) => f.id) }) : write(Object.fromEntries(lamps.map((f) => [f.id, f.type === 'boolean' ? false : 0]))));
      const channels = el('dl', { className: `channels${lamps.length > 3 ? ' many' : ''}` });
      const cell = (label, cls, colour, value) => { const dd = el('dd'), box = el('div', { className: cls }, el('dt', { textContent: label }), dd); box.style.setProperty('--c', colour); updates.push((s) => { const [n, unit] = value(s); dd.replaceChildren(n, el('small', { textContent: unit })); }); channels.append(box); };
      for (const f of lamps) cell(t(f.label), '', tint(f), (s) => (f.type === 'boolean' ? [show(f, s.fields[f.id]), ''] : [percent(s.fields[f.id]), ' %']));
      if (by.est_power) cell(t('Power'), 'watt', '', (s) => [`~${number(s.fields.est_power, 0)}`, ' W']);
      updates.push((s) => {
        const d = new Date(s.time * 1000), m = d.getHours() * 60 + d.getMinutes(), hands = Object.keys(s.manual).length, now = phases.findLast((p) => p.from <= m) ?? phases.at(-1), then = phases.find((p) => p.from > m) ?? phases[0];
        const lit = dimmers.some((f) => s.fields[f.id] > 0), phase = now && (now.name === 'Night' && lit ? 'Moonlight' : now.name);
        mode.textContent = s.mode === 'off' ? t('All off') : s.fields.effect && s.fields.effect !== 'none' ? `${t('Effect')}: ${word(s.fields.effect)}` : hands ? t('By hand') : t(outputs.length ? 'Day in progress' : 'Readings');
        title.textContent = lamps.length && phase ? t(dark(s) ? 'Lights off' : phase) : readings.length ? show(readings[0], s.fields[readings[0].id]) : t(device.name);
        const until = Math.min(...Object.values(s.manual).filter(Boolean));
        since.textContent = !lamps.length ? (readings.length ? t(readings[0].label) : '') : Number.isFinite(until) ? t('until {0}', hhmm(new Date(until * 1000).getHours() * 60 + new Date(until * 1000).getMinutes())) : now && !hands ? t('since {0}', hhmm(now.from)) : '';
        power.setAttribute('aria-pressed', !(dark(s) || s.mode === 'off'));
        next.replaceChildren(...(lamps.length && then && then !== now ? [`${t('At {0} comes', hhmm(then.from))} `, el('b', { textContent: t(then.name) }), `, ${t('in {0}', span((then.from - m + 1440) % 1440))}.`] : lamps.length ? [t('No light schedule.')] : []));
        sky.replaceChildren(...(now?.name === 'Night' ? [moon(d)] : [])); sky.firstChild?.classList.add('moon');
      });
      return [
        el('section', { className: 'tank' }, ...water(), brand(), sky, el('div', { className: 'head' }, el('div', {}, mode, title, since), power), ...(channels.children.length ? [channels] : []), ...(lamps.length ? strip() : [])),
        next, ...visitor(), back(),
        ...(dimmers.length ? [el('div', { className: 'tiles' }, ...['clouds', 'storm'].filter((e) => effects.includes(e)).map((e) => tile(e, word(e), e === 'clouds' ? '30 min' : '20 min', () => effect(e, e === 'clouds' ? 30 : 20))), ...(has('photo') ? [tile('photo', t('Photo light'), '3 min', photo)] : []))] : []),
        el('div', { className: 'vitals' }, ...readings.map(vital), ...(by.rssi ? [vital(by.rssi)] : [])),
        ...(device.interpreted ? [el('p', { className: 'note', textContent: t('A device without Heliarch: commands are translated for it, so some functions are limited.') })] : [])
      ];
    },
    colour: () => [
      el('h1', { className: 'page', textContent: t(lamps.length ? 'Colour' : 'Outputs') }),
      ...(lamps.length ? [...(tankOf() === 'none' || !has('preview') ? [] : [habitat(), el('button', { type: 'button', id: 'studio', className: 'wide soft', textContent: t(device.nickname === undefined ? 'Full screen' : 'Full screen and tank editor'), onclick: tankStudio })]), el('section', { className: 'tank low' }, el('div', {}, ...lamps.map(control)))] : []),
      ...visitor(), back(), ...lacks(),
      ...(effects.length ? [el('section', {}, el('h2', { textContent: t('Effects') }), el('div', { className: 'tiles' }, ...effects.map((e) => tile(e, word(e), '', () => effect(e, 30)))))] : []),
      ...part(t('Other outputs'), others, control)
    ],
    // The day is always edited with <day-rhythm>, whatever the device.
    day() {
      const kinds = parts(day, outputs), editor = el('day-rhythm'), status = el('span', { className: 'note' });
      const save = el('button', { type: 'button', id: 'save', className: 'wide', textContent: t('Save the day'), onclick: async () => { if (await post('/api/schedule', { points: day })) { await loadDay(); open('day', true); said.textContent = t('Saved.'); } } });
      const undo = el('button', { type: 'button', className: 'wide soft', textContent: t('Undo changes'), onclick: () => { day = JSON.parse(saved); rethink(); open('day', true); } }), actions = el('div', { className: 'save', hidden: JSON.stringify(day) === saved }, status, save, undo);
      const title = el('h1', { className: 'page', textContent: t('The day') });
      if (!day.length) return [title, el('p', { className: 'note', textContent: t('This device has no schedule.') })];
      const range = kinds.steady.some((f) => f.type === 'number');
      const fieldsOf = [
        ...kinds.steady.map((f) => (f.type === 'number' ? { key: f.id, type: 'range', label: t(f.label), min: 0, max: 100, step: f.step, unit: '%', default: 0, accent: tint(f) } : { key: f.id, type: 'toggle', label: t(f.label), default: false })),
        ...(range ? [['before', 'Before'], ['after', 'After']].map(([key, label]) => ({ key, type: 'select', label: t(label), default: '0', options: [...new Set([0, 5, 15, 30, 60, 90, 120, 180, 240, ...day.map((x) => x.ramp_min ?? 0)])].sort((a, b) => a - b).map((m) => ({ value: String(m), label: m ? brief(m) : t('No ramp') })).concat({ value: FULL, label: t('Whole slot') }) })) : []),
        ...kinds.pulsed.map((f) => ({ key: pulseKey(f.id), type: 'number', label: t('{0}, pulse (s)', t(f.label)), min: 0, max: 3600, step: 1, default: 0 })),
        ...((effects.length || !device.gateway) && range ? [
          { key: 'fx', type: 'select', label: t('Kind'), default: '', options: [['', t('None')], ...effects.map((e) => [e, word(e)]), ['moon', t('Moonlight')]].map(([value, label]) => ({ value, label })) },
          ...(effects.length ? [['much', 'Strength', ['Light', 'Medium', 'Strong'], (e) => e.intensity], ['fast', 'Speed', ['Slow', 'Normal', 'Quick'], (e) => e.speed]] : []).map(([key, label, words, of]) => ({ key, type: 'select', label: t(label), default: '50', options: [...new Set([30, 50, 80, ...day.flatMap((x) => (x.effect && of(x.effect)) ?? [])])].sort((a, b) => a - b).map((n) => ({ value: String(n), label: [30, 50, 80].includes(n) ? t(words[[30, 50, 80].indexOf(n)]) : `${n}%` })) }))
        ] : [])
      ];
      let slots = toSlots(day, kinds), given = slots; // given: what the editor has, which stays behind while a slot is open
      // What the slot does, in words: the outputs that are on.
      const told = (s) => {
        const on = kinds.steady.filter((f) => s.values[f.id]).map((f) => (f.type === 'number' ? `${t(f.label)} ${percent(s.values[f.id])}%` : t(f.label))), pulses = kinds.pulsed.filter((f) => s.values[pulseKey(f.id)]).map((f) => `${t(f.label)} ${s.values[pulseKey(f.id)]} s`);
        const all = [...on, ...pulses]; return s.name ? t(s.name) : all.length > 2 ? t('{0} outputs on', all.length) : all.join(', ') || t('Off');
      };
      const dress = (list) => list.map((s) => ({ ...s, label: told(s).slice(0, 40) }));
      // A light title above each group of the open slot. The editor rebuilds its fields as it likes, so they are put back when missing.
      const blocks = [[kinds.steady[0]?.id, dimmers.length > 1 ? 'Levels' : 'Level'], ['before', 'Ramp'], [kinds.pulsed[0] && pulseKey(kinds.pulsed[0].id), 'Pulses'], ['fx', 'Effect']];
      const group = () => { for (const [key, title] of blocks) { const field = key && editor.shadowRoot?.querySelector(`[id$="-f-${key}"]`)?.closest('.dr-field'); if (field && !field.previousElementSibling?.matches('.block')) field.before(el('h3', { className: 'block', textContent: t(title) })); } };
      const paint = () => {
        group();
        const track = editor.shadowRoot?.querySelector('.dr-track'); if (!track) return;
        fit(editor, day.map((x) => x.at), main.offsetHeight - track.offsetHeight - actions.offsetHeight);
        const down = track.dataset.orient === 'vertical' ? '180deg' : '90deg'; let from = 0;
        for (const s of track.querySelectorAll('.dr-slot')) {
          const length = parseFloat(s.style.flexGrow) || 0, stops = Array.from({ length: 17 }, (_, i) => css(mix(lamps, plan(Math.min(1439.9, from + (length * i) / 16))).rgb.map((c, k) => c + [0.0015, 0.003, 0.012][k])));
          s.toggleAttribute('data-short', s.offsetHeight < 24); // a smaller line
          s.toggleAttribute('data-thin', down === '180deg' ? s.offsetHeight < 13 : s.offsetWidth < 44); // no room for words: they would fall on those of the next one
          s.style.setProperty('--flow', `linear-gradient(${down}, ${stops.join()})`); from += length;
        }
      };
      editor.config = {
        locale: lang, theme: 'organic', colorScheme: 'dark', timeFormat: '24h', origin: 'midnight', minSlots: 1, maxSlots: 32, minGap: GAP, snap: 5, credits: false, rename: false, spectrum: false, styles: SLOTS,
        clock, messages: { nowLabel: t('Now') }, models: [{ id: 'set', label: t('Levels'), fields: fieldsOf, defaults: Object.fromEntries(fieldsOf.map((f) => [f.key, f.default])), preview: () => 'transparent' }]
      };
      editor.value = dress(slots);
      editor.addEventListener('change', () => {
        slots = adopt(editor.getValue(), given, kinds); day = toPoints(slots, kinds); rethink();
        // Neighbours follow what they inherit; wait for the editor to finish its own update.
        queueMicrotask(() => { if (!editor.editing) { editor.setValue(dress(slots)); given = slots; } paint(); });
        actions.hidden = JSON.stringify(day) === saved;
      });
      editor.addEventListener('slotclose', () => { editor.setValue(dress(slots)); given = slots; paint(); });
      addEventListener('resize', () => editor.isConnected && paint());
      requestAnimationFrame(() => { if (!editor.shadowRoot) return; new MutationObserver(paint).observe(editor.shadowRoot, { childList: true, subtree: true }); paint(); });
      const now = device.year && season(device.year, yearDay(clock())), kept = el('section', { id: 'days' }); keptDays(kept);
      return [title, ...(now ? [el('p', { className: 'note', textContent: t('This is the day as it is written. The season changes it: today the light lasts {0}, at {1}%.', span(now.day_min), percent(now.intensity)) })] : []), editor, actions, kept];
    },
    device: () => [
      el('h1', { className: 'page', textContent: t(device.name) }),
      ...lacks(), ...part(t('Readings'), readings, vital, 'vitals'), ...part(t('Protections'), faults, vital, 'vitals'), ...part(t('Thresholds'), limits, control), ...part(t('State'), system, vital, 'vitals')
    ],
    options() {
      const choose = el('select', { id: 'lang', ariaLabel: t('Language'), onchange: () => speak(choose.value) }, el('option', { value: 'it', textContent: 'Italiano' }), el('option', { value: 'en', textContent: 'English' }));
      choose.value = lang;
      const tank = el('select', { id: 'tank', ariaLabel: t('Tank in the preview'), onchange: () => picked.set(tank.value) }, ...(device.tank ? [el('option', { value: 'own', textContent: t('Your tank') })] : []), ...Object.entries(HABITATS).map(([value, label]) => el('option', { value, textContent: t(label) })));
      tank.value = typeof tankOf() === 'string' ? tankOf() : 'own';
      return [
        el('h1', { className: 'page', textContent: t('Options') }), ...identity(), ...part(t('Light settings'), light, control),
        ...(by.mode ? [...part(t('Device'), [by.mode], control), ...(others.length ? [el('p', { className: 'note', textContent: t('Off mode also stops heaters and pumps.') })] : [])] : []), ...part(t('More'), unknown, control),
        el('div', { className: 'row' }, el('span', { textContent: t('Language') }), choose),
        ...(lamps.length && has('preview') ? [el('div', { className: 'row' }, el('span', { textContent: t('Tank in the preview') }), tank)] : []),
        ...access(), ...manage({ el, t, request, closed: () => Boolean(state?.access) && state.access !== 'open', owner: async () => state?.owner !== false || request.signIn(), drawn: device.nickname !== undefined && lamps.length > 0 && has('preview'), icon: () => device.icon, redrawn: async () => { Object.assign(device, apart((await request('GET', '/api/profile')).profile?.tank)); picked.set('own'); open('options'); } }),
        el('p', { className: 'note', textContent: `${t('{0}, firmware {1}.', device.id, device.fw)} ${t('Based on Heliarch by MadeinTaly, AGPL-3.0.')}` })
      ];
    }
  };
  function open(id, user) {
    page = id; updates = []; said.textContent = '';
    tabs.forEach((b) => (b.id === `tab-${id}` ? b.setAttribute('aria-current', 'page') : b.removeAttribute('aria-current')));
    // The alert stays in the document: inserting it again would announce it again.
    while (fault.nextSibling) fault.nextSibling.remove();
    main.append(...(id === 'home' ? [] : [brand()]), ...pages[id](), said);
    document.title = id === 'home' ? look().title : `${look().title} - ${main.querySelector('h1').textContent}`;
    refresh();
    const title = user && main.querySelector('h1');
    if (title) { title.tabIndex = -1; title.focus({ preventScroll: true }); }
  }
  function refresh() {
    if (!state) return;
    fault.hidden = !state.faults.length;
    const says = { offline: '{0}. The light stays as it was.', ble: '{0}. It goes back to its own schedule by itself. Is its own app open?' };
    const alarm = state.faults.map((x) => t(says[x.id] ?? '{0}. The device has put its outputs in a safe state.', name(`${x.id}_fault`))).join(' ');
    if (fault.textContent !== alarm) fault.textContent = alarm;
    for (const u of updates) u(state);
  }
  const clock = () => (state ? new Date(state.time * 1000) : new Date());
  // Names the parts of the day from the light it produces.
  function rethink() {
    const written = { outputs: lamps.map((f) => ({ id: f.id, role: f.role, type: f.type === 'boolean' ? 'relay' : 'pwm', safe: 0 })), schedule: { points: day } };
    // The editor shows the day as it is written, the rest of the app the one the season makes of it.
    plan = simulate(written); drawn = yearDay(clock()); today = device.year ? simulate({ ...written, year: device.year }, { day: drawn }) : plan;
    const total = Array.from({ length: 1441 }, (_, m) => dimmers.reduce((a, f) => a + today(m % 1440)[f.id], 0)), noon = total.indexOf(Math.max(...total));
    phases = [];
    if (!dimmers.length || !Math.max(...total)) return;
    for (let m = 0; m < 1440; m++) {
      const step = total[m + 1] - total[m], kind = !total[m] && step <= 0 ? 'Night' : step > 1e-9 && m <= noon ? 'Sunrise' : step < -1e-9 && total[m] < total[noon] * 0.7 ? 'Sunset' : phases.at(-1)?.name === 'Sunset' ? 'Sunset' : 'Daylight';
      if (phases.at(-1)?.name !== kind) phases.push({ from: m, name: kind });
    }
    // A plateau in the morning is still sunrise until the day is mostly there.
    phases = phases.map((p) => (p.name === 'Sunrise' || p.name === 'Daylight' ? { ...p, name: total[p.from] < total[noon] * 0.6 && p.from < noon ? 'Sunrise' : 'Daylight' } : p)).filter((p, i, a) => a[i - 1]?.name !== p.name);
    if (phases.length > 1 && phases[0].name === phases.at(-1).name) phases.shift();
  }
  async function loadDay() { day = (await request('GET', '/api/schedule')).points; saved = JSON.stringify(day); rethink(); }
  let preset;
  async function poll() {
    clearTimeout(timer);
    try {
      state = await request('GET', '/api/state');
      if (preset !== undefined && preset !== state.fields.preset && JSON.stringify(day) === saved) { await loadDay(); if (['day', 'home'].includes(page)) open(page); }
      if (device.year && drawn !== yearDay(clock())) { rethink(); if (page === 'home') open(page); }
      preset = state.fields.preset; refresh();
    } catch { said.textContent = t('Cannot reach the device. Trying again.'); }
    if (!document.hidden) timer = setTimeout(poll, 2000);
  }
  document.addEventListener('visibilitychange', () => { if (!document.hidden) poll(); });
  addEventListener('resize', () => document.querySelectorAll('.strip canvas').forEach(drawDay));
  document.documentElement.lang = lang;
  await loadDay(); open('home'); await poll();
  return { poll };
}

let entrance = null;
const way = () => { entrance ??= door({ t }); return entrance; };
// Relative to the page: a device is at the root, but it may also be shown in a folder of another one.
export async function http(method, path, body, password) {
  if (password !== undefined) return send(path, password, body);
  const r = await way().go(path.slice(1), method === 'GET' ? {} : { method, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }), data = await r.json();
  if (!r.ok) throw Object.assign(new Error(data.error), { field: data.field });
  return data;
}
http.signIn = () => way().signIn(); http.signOut = () => way().signOut(); http.keep = (token) => way().keep(token);
