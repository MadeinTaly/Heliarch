// The page of Commander: the lamps of the house, and the Heliarch app of the one that is open. The app runs in a frame of its
// own: leaving a lamp throws the frame's page away, and with it its polling and its 3D view.
import { lang, t } from '../web/i18n.mjs';

const el = (tag, props = {}, ...kids) => { const e = Object.assign(document.createElement(tag), props); e.append(...kids); return e; };
const svg = (inner) => { const s = document.createElementNS('http://www.w3.org/2000/svg', 'svg'); s.setAttribute('viewBox', '0 0 24 24'); s.setAttribute('aria-hidden', 'true'); s.innerHTML = inner; return s; };
// Only these fixed drawings go through innerHTML.
const STRIP = '<path d="M3 9h18v6H3zM7 12h.01M12 12h.01M17 12h.01M7 18v2M12 18v2M17 18v2"/>', ART = {
  wled: STRIP, 'wled-rgb': STRIP, xaqua: '<path d="M8 3v4M16 3v4M3 7h18v4H3zM6 14l-1.500 6M12 14v6M18 14l1.500 6"/>', kessil: '<path d="M12 2v4M6 13a6 6 0 0 1 12 0zM8 16l-2 5M12 16v5M16 16l2 5"/>',
  add: '<path d="M12 5v14M5 12h14"/>', edit: '<path d="M4 20h4L19 9l-4-4L4 16zM13 7l4 4"/>'
};
const STATES = { day: 'Day in progress', hand: 'By hand', off: 'All off', offline: 'Not reachable', empty: 'Not configured yet', failed: 'Cannot start', checking: 'Checking' }, BAD = ['offline', 'failed'];
const art = (driver) => el('span', { className: 'art' }, driver === 'heliarch' ? el('img', { src: '/logo.svg', alt: '' }) : svg(ART[driver] ?? STRIP));
const stateOf = (l) => el('small', { className: `state${BAD.includes(l.state) ? ' bad' : ''}`, textContent: t(STATES[l.state] ?? l.state) });

const root = document.getElementById('shell'), list = el('ul', { className: 'lamps' }), empty = el('p', { className: 'hint', hidden: true, textContent: t('No lamps yet. Add the first one.') });
const news = el('p', { className: 'state bad', hidden: true }); news.setAttribute('role', 'alert');
const barName = el('b'), barState = el('span'), frame = el('iframe'), away = el('div', { className: 'away', hidden: true });
const back = el('button', { type: 'button', textContent: t('All lamps'), onclick: () => { location.hash = ''; } });
root.append(
  el('main', { className: 'house' }, el('header', { className: 'top' }, el('img', { src: '/logo.svg', alt: '' }), el('h1', { textContent: 'Heliarch Commander' })), news, empty, list),
  el('section', { className: 'stage', ariaLabel: t('Open lamp') }, el('div', { className: 'bar' }, back, el('div', {}, barName, barState)), away, frame)
);
document.documentElement.lang = lang;

let types = [], lamps = [], open = null, loaded = '', loadedAt = 0, timer;
const recall = { get: () => { try { return localStorage.getItem('lamp'); } catch { return null; } }, set: (v) => { try { localStorage.setItem('lamp', v); } catch { /* private window */ } } };

async function ask(method, path, body) {
  const r = await fetch(path, method === 'GET' ? {} : { method, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body ?? {}) }), data = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(data.error ?? `HTTP ${r.status}`);
  return data;
}

// The frame goes to the lamp without adding a step to the history: Back belongs to the list.
function load(path) { if (loaded === path) return; loaded = path; loadedAt = Date.now(); frame.contentWindow.location.replace(path); }
const inside = () => { try { return frame.contentDocument; } catch { return null; } };
const unsaved = () => Boolean(inside()?.querySelector('.save:not([hidden]), progress:not([hidden])'));

function show() {
  const lamp = lamps.find((l) => l.id === open);
  root.classList.toggle('open', Boolean(lamp));
  document.title = lamp ? `${lamp.name} · Heliarch Commander` : 'Heliarch Commander';
  if (!lamp) return load('about:blank');
  barName.textContent = lamp.name; barState.replaceChildren(stateOf(lamp)); frame.title = lamp.name;
  // An ESP32 that is off cannot even open its page. The others are answered by Commander, and say it themselves.
  const gone = BAD.includes(lamp.state) && (lamp.driver === 'heliarch' || lamp.state === 'failed') || lamp.state === 'empty';
  away.hidden = !gone; frame.hidden = gone;
  if (gone) {
    away.replaceChildren(el('h2', { textContent: lamp.name }), el('p', { textContent: t({ empty: 'This device has Heliarch but no configuration. Open its own page to set it up.', failed: 'This lamp cannot start: {0}' }[lamp.state] ?? 'It does not answer. It opens by itself as soon as it is back.', lamp.error ?? '') }),
      ...(lamp.state === 'empty' ? [el('a', { href: `http://${lamp.address}/`, textContent: lamp.address, style: 'color:inherit' })] : []), el('button', { type: 'button', textContent: t('Edit'), onclick: () => edit(lamp) }));
    return load('about:blank');
  }
  // A device that was starting may have answered too late for its page.
  if (loaded.endsWith(`/${lamp.id}/`) && Date.now() - loadedAt > 12000 && inside()?.readyState === 'complete' && !inside().getElementById('app')?.childElementCount) loaded = '';
  load(`/lamps/${lamp.id}/`);
}

function draw() {
  const focus = document.activeElement?.id;
  empty.hidden = lamps.length > 0;
  list.replaceChildren(...lamps.map((l) => {
    const card = el('a', { className: 'card', id: `lamp-${l.id}`, href: `#${l.id}` }, art(l.driver), el('b', { textContent: l.name }), el('small', { textContent: t(types.find((x) => x.id === l.driver)?.label ?? l.driver) }), stateOf(l));
    if (l.id === open) card.setAttribute('aria-current', 'page');
    return el('li', {}, card, el('button', { type: 'button', className: 'gear', id: `edit-${l.id}`, ariaLabel: t('Edit {0}', l.name), onclick: () => edit(l) }, svg(ART.edit)));
  }), el('li', {}, el('button', { type: 'button', className: 'card add', id: 'add', onclick: () => edit(null) }, el('span', { className: 'art' }, svg(ART.add)), el('b', { textContent: t('Add a lamp') }))));
  if (focus) document.getElementById(focus)?.focus();
  show();
}

async function refresh() {
  clearTimeout(timer);
  try {
    const got = await ask('GET', '/api/lamps'), same = JSON.stringify(got) === JSON.stringify({ types, lamps });
    ({ types, lamps } = got); news.hidden = true;
    if (!same) draw(); else show();
  } catch { news.textContent = t('Commander does not answer.'); news.hidden = false; }
  if (!document.hidden) timer = setTimeout(refresh, 5000);
}

// Adds a lamp, or changes the one given.
function edit(lamp) {
  const said = el('p', { className: 'said' }), field = (label, input) => el('label', {}, t(label), input); said.setAttribute('role', 'status');
  const type = el('select', { disabled: Boolean(lamp) }, ...types.map((x) => el('option', { value: x.id, textContent: t(x.label) }))), name = el('input', { required: true, maxLength: 40, value: lamp?.name ?? '', autocomplete: 'off' });
  const address = el('input', { required: true, value: lamp?.address ?? '', placeholder: '192.168.1.50', autocomplete: 'off', spellcheck: false }), warn = el('p', { className: 'hint' });
  const form = el('form'), box = el('dialog', { ariaLabel: lamp ? t('Edit {0}', lamp.name) : t('Add a lamp') }, form), tell = () => { warn.textContent = t(type.value === 'heliarch' ? 'It keeps its own day: Commander only opens it.' : 'As soon as it is added, Commander takes over its light and starts a gentle default day.'); };
  if (lamp) type.value = lamp.driver;
  type.onchange = tell; tell();
  const work = async (button, job) => { button.disabled = true; said.textContent = t('One moment'); try { await job(); } catch (e) { said.textContent = t(e.message); } finally { button.disabled = false; } };
  const test = el('button', { type: 'button', textContent: t('Test the connection'), onclick: () => work(test, async () => { const r = await ask('POST', '/api/test', { driver: type.value, address: address.value }); said.textContent = `${t('Found: {0}.', r.found)} ${r.warning ? t(r.warning) : ''}`; }) });
  const save = el('button', { className: 'main', textContent: t(lamp ? 'Save' : 'Add') }), body = () => ({ name: name.value, driver: type.value, address: address.value });
  form.onsubmit = (e) => { e.preventDefault(); work(save, async () => {
    const { id } = await ask(lamp ? 'PUT' : 'POST', lamp ? `/api/lamps/${lamp.id}` : '/api/lamps', body());
    if (lamp && lamp.address !== address.value.trim()) loaded = '';
    box.close(); await refresh(); if (id) location.hash = id;
  }); };
  const drop = lamp && el('button', { type: 'button', className: 'drop', textContent: t('Remove'), onclick: () => {
    if (!confirm(t(lamp.driver === 'heliarch' ? 'Remove {0} from the list? The device keeps working.' : 'Remove {0}? The day drawn for it is lost, and the light stays as it is now.', lamp.name))) return;
    work(drop, async () => { await ask('DELETE', `/api/lamps/${lamp.id}`); box.close(); if (open === lamp.id) location.hash = ''; await refresh(); });
  } });
  form.append(el('h2', { textContent: lamp ? t('Edit {0}', lamp.name) : t('Add a lamp') }), field('Type', type), field('Name', name), field('Address', address), warn, el('div', { className: 'row' }, test), said,
    el('div', { className: 'row' }, save, el('button', { type: 'button', textContent: t('Cancel'), onclick: () => box.close() }), ...(drop ? [drop] : [])));
  box.onclose = () => { box.remove(); document.getElementById(lamp ? `edit-${lamp.id}` : 'add')?.focus(); };
  document.body.append(box); box.showModal(); (lamp ? name : type).focus();
}

function go() {
  const id = location.hash.slice(1) || null;
  if (id === open) return;
  if (open && unsaved() && !confirm(t('There are changes not saved, or an update in progress. Leave this lamp?'))) { history.replaceState(null, '', `#${open}`); return; }
  const before = open; open = id; if (id) recall.set(id); draw();
  if (!id && before) document.getElementById(`lamp-${before}`)?.focus();
}
addEventListener('hashchange', go);
addEventListener('beforeunload', (e) => { if (unsaved()) e.preventDefault(); });
addEventListener('storage', (e) => { if (e.key === 'lang') location.reload(); });
document.addEventListener('visibilitychange', () => { if (!document.hidden) refresh(); });
if (!location.hash && matchMedia('(min-width: 56rem)').matches && recall.get()) history.replaceState(null, '', `#${recall.get()}`);
open = location.hash.slice(1) || null;
refresh();
