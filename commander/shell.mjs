// The page of Commander: the lamps of the house, and the Heliarch app of the one that is open. The app runs in a frame of its
// own: leaving a lamp throws the frame's page away, and with it its polling and its 3D view.
import { lang, t } from '../web/i18n.mjs';
import { watch } from './install.mjs';

const el = (tag, props = {}, ...kids) => { const e = Object.assign(document.createElement(tag), props); e.append(...kids); return e; };
const svg = (...kids) => { const s = document.createElementNS('http://www.w3.org/2000/svg', 'svg'); s.setAttribute('viewBox', '0 0 24 24'); s.setAttribute('aria-hidden', 'true'); s.append(...kids); return s; };
const path = (d) => { const p = document.createElementNS('http://www.w3.org/2000/svg', 'path'); p.setAttribute('d', d); return svg(p); };
const PLUS = 'M12 5v14M5 12h14', PENCIL = 'M4 20h4L19 9l-4-4L4 16zM13 7l4 4', LAMP = 'M3 7h18v4H3zM6 14l-1.5 6M12 14v6M18 14l1.5 6';
const STATES = { day: 'Day in progress', hand: 'By hand', off: 'All off', offline: 'Not reachable', empty: 'Not configured yet', failed: 'Cannot start', checking: 'Checking' }, BAD = ['offline', 'failed'];
const art = (driver) => el('span', { className: 'art' }, driver === 'heliarch' ? el('img', { src: '/logo.svg', alt: '' }) : path(typeOf(driver).art ?? LAMP));
const stateOf = (l) => el('small', { className: `state${BAD.includes(l.state) ? ' bad' : ''}`, textContent: t(STATES[l.state] ?? l.state) });

const root = document.getElementById('shell'), list = el('ul', { className: 'lamps' }), empty = el('p', { className: 'hint', hidden: true, textContent: t('No lamps yet. Add the first one.') });
const news = el('p', { className: 'state bad', hidden: true }); news.setAttribute('role', 'alert');
const visitorText = el('span'), visitor = el('p', { className: 'visitor', hidden: true }, visitorText, el('button', { type: 'button', id: 'enter', textContent: t('Sign in'), onclick: () => signIn() }));
const keys = el('button', { type: 'button', id: 'keys', className: 'keys', textContent: t('Who can change things'), onclick: () => guard() });
const HOW = { button: 'Keep Commander at hand, as an app.', share: 'Keep Commander at hand, as an app: touch Share, then Add to Home Screen.', menu: 'Keep Commander at hand, as an app: open the menu of the browser, then Add to Home screen.' };
const appText = el('span'), appGo = el('button', { type: 'button', id: 'install', textContent: t('Install'), onclick: () => app.install() });
const banner = el('p', { className: 'banner', hidden: true }, el('img', { src: '/commander-192.png', alt: '' }), appText, appGo, el('button', { type: 'button', className: 'shut', ariaLabel: t('Close'), onclick: () => { asked = false; app.close(); } }, path('M6 6l12 12M18 6L6 18')));
const appLink = el('button', { type: 'button', id: 'app', className: 'keys', textContent: t('Install as an app'), hidden: true, onclick: () => { if (app.link() === 'button') app.install(); else { asked = true; offered(); banner.scrollIntoView({ block: 'nearest' }); } } });
let asked = false; // from the link: the way to do it is shown again
const app = watch(() => offered());
function offered() { const way = app.banner() ?? (asked ? app.link() : null); banner.hidden = !way; appLink.hidden = !app.link() || Boolean(way); if (way) { appText.textContent = t(HOW[way]); appGo.hidden = way !== 'button'; } }
const barName = el('b'), barState = el('span'), frame = el('iframe'), away = el('div', { className: 'away', hidden: true });
const back = el('button', { type: 'button', textContent: t('All lamps'), onclick: () => { location.hash = ''; } });
root.append(
  el('main', { className: 'house' }, el('header', { className: 'top' }, el('img', { src: '/commander.svg', alt: '' }), el('h1', { textContent: 'Heliarch Commander' })), banner, news, visitor, empty, list, el('div', { className: 'foot' }, keys, appLink)),
  el('section', { className: 'stage', ariaLabel: t('Open lamp') }, el('div', { className: 'bar' }, back, el('div', {}, barName, barState)), away, frame)
);
document.documentElement.lang = lang; offered();

const typeOf = (id) => types.find((x) => x.id === id) ?? { label: id }, labelOf = (x) => (lang === 'it' && x.it) || x.label;
let types = [], lamps = [], access = 'open', closed = false, owner = true, open = null, loaded = '', loadedAt = 0, timer;
const recall = { get: () => { try { return localStorage.getItem('lamp'); } catch { return null; } }, set: (v) => { try { localStorage.setItem('lamp', v); } catch { /* private window */ } } };

async function ask(method, path, body) {
  const r = await fetch(path, method === 'GET' ? {} : { method, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body ?? {}) }), data = await r.json().catch(() => ({}));
  if (!r.ok) throw Object.assign(new Error(data.error ?? `HTTP ${r.status}`), { args: data.args ?? [] });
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
    const card = el('a', { className: 'card', id: `lamp-${l.id}`, href: `#${l.id}` }, art(l.driver), el('b', { textContent: l.name }), el('small', { textContent: labelOf(typeOf(l.driver)) }), stateOf(l));
    if (l.id === open) card.setAttribute('aria-current', 'page');
    return el('li', {}, card, ...(owner ? [el('button', { type: 'button', className: 'gear', id: `edit-${l.id}`, ariaLabel: t('Edit {0}', l.name), onclick: () => edit(l) }, path(PENCIL))] : []));
  }), ...(owner ? [el('li', {}, el('button', { type: 'button', className: 'card add', id: 'add', onclick: () => edit(null) }, el('span', { className: 'art' }, path(PLUS)), el('b', { textContent: t('Add a lamp') })))] : []));
  if (focus) document.getElementById(focus)?.focus();
  show();
}

async function refresh() {
  clearTimeout(timer);
  try {
    const got = await ask('GET', '/api/lamps'), same = JSON.stringify(got) === JSON.stringify({ types, lamps, access, protected: closed, owner });
    ({ types, lamps, access, protected: closed, owner } = got); news.hidden = true;
    visitor.hidden = owner; keys.hidden = !owner; visitorText.textContent = t(access === 'light' ? 'You can change light and effects, for 2 hours at most.' : 'You can look. Only the owner changes things.');
    if (!same) draw(); else show();
  } catch { news.textContent = t('Commander does not answer.'); news.hidden = false; }
  if (!document.hidden) timer = setTimeout(refresh, 5000);
}

// The windows of the password. Nothing of it stays in the page: the browser keeps a cookie that no script can read.
function sheet(title, fields, action, run) {
  const said = el('p', { className: 'said' }), save = el('button', { className: 'main', textContent: action }), form = el('form', {}, el('h2', { textContent: title }), ...fields, said, el('div', { className: 'row' }, save, el('button', { type: 'button', textContent: t('Cancel'), onclick: () => box.close() }))), box = el('dialog', { ariaLabel: title }, form);
  said.setAttribute('role', 'alert'); box.onclose = () => box.remove();
  form.onsubmit = async (e) => { e.preventDefault(); save.disabled = true; try { await run(); box.close(); loaded = ''; await refresh(); show(); } catch (x) { said.textContent = t(x.message, ...(x.args ?? [])); } finally { save.disabled = false; } };
  document.body.append(box); box.showModal();
}
const secret = (label, autocomplete, more) => { const input = el('input', { type: 'password', autocomplete, ...more }); return [input, el('label', {}, t(label), input)]; };
function signIn() {
  const [word, row] = secret('Password', 'current-password', { required: true });
  sheet(t('Sign in'), [row], t('Sign in'), () => ask('POST', '/api/login', { password: word.value }));
}
function guard() {
  const ways = { open: 'Everyone at home changes everything', light: 'Without password only light and effects, for 2 hours at most', look: 'Without password one can only look' };
  const choose = el('select', { id: 'access' }, ...Object.entries(ways).map(([value, label]) => el('option', { value, textContent: t(label) }))); choose.value = access;
  const [now, nowRow] = secret('Present password', 'current-password', { required: closed }), [next, nextRow] = secret('New password', 'new-password', { minLength: 8 });
  const out = el('button', { type: 'button', textContent: t('Sign out'), onclick: async (e) => { await ask('POST', '/api/logout'); e.target.closest('dialog').close(); loaded = ''; await refresh(); show(); } });
  sheet(t('Who can change things'), [el('label', {}, t('Without password'), choose), ...(closed ? [nowRow] : []), nextRow, el('p', { className: 'hint', textContent: t(closed ? 'Leave the new password empty to keep the present one.' : 'A password is needed only to protect. Lamps with Heliarch have one of their own.') }), ...(closed && access !== 'open' ? [el('div', { className: 'row' }, out)] : [])], t('Save'),
    () => ask('PUT', '/api/access', { access: choose.value, ...(next.value && { password: next.value }), ...(closed && { now: now.value }) }));
}

// Adds a lamp, or changes the one given.
function edit(lamp) {
  const said = el('p', { className: 'said' }), field = (label, input) => el('label', {}, t(label), input); said.setAttribute('role', 'status');
  const type = el('select', { disabled: Boolean(lamp) }, ...types.map((x) => el('option', { value: x.id, textContent: labelOf(x) }))), name = el('input', { required: true, maxLength: 40, value: lamp?.name ?? '', autocomplete: 'off' });
  const address = el('input', { required: true, value: lamp?.address ?? '', placeholder: '192.168.1.50', autocomplete: 'off', spellcheck: false }), warn = el('p', { className: 'hint' });
  const form = el('form'), box = el('dialog', { ariaLabel: lamp ? t('Edit {0}', lamp.name) : t('Add a lamp') }, form), tell = () => { const near = typeOf(type.value).bluetooth; address.placeholder = near ? 'usb/405F' : '192.168.1.50'; warn.textContent = [...(near ? [t('The adapter of this computer is usb; for one on another computer, its address. Test the connection to find the tank.')] : []), t(type.value === 'heliarch' ? 'It keeps its own day: Commander only opens it.' : 'As soon as it is added, Commander takes over its light and starts a gentle default day.')].join(' '); };
  if (lamp) type.value = lamp.driver;
  type.onchange = tell; tell();
  const work = async (button, job) => { button.disabled = true; said.textContent = t('One moment'); try { await job(); } catch (e) { said.textContent = t(e.message, ...(e.args ?? [])); } finally { button.disabled = false; } };
  const test = el('button', { type: 'button', textContent: t('Test the connection'), onclick: () => work(test, async () => { const r = await ask('POST', '/api/test', { driver: type.value, address: address.value }); said.textContent = `${t('Found: {0}.', r.found)} ${r.warning ? t(r.warning) : ''}`; }) });
  const save = el('button', { className: 'main', textContent: t(lamp ? 'Save' : 'Add') }), body = () => ({ name: name.value, driver: type.value, address: address.value });
  form.onsubmit = (e) => { e.preventDefault(); work(save, async () => {
    const { id } = await ask(lamp ? 'PUT' : 'POST', lamp ? `/api/lamps/${lamp.id}` : '/api/lamps', body());
    if (lamp && lamp.address !== address.value.trim()) loaded = '';
    box.close(); await refresh(); if (id) location.hash = id;
  }); };
  const drop = lamp && el('button', { type: 'button', className: 'drop', textContent: t('Remove'), onclick: () => {
    if (!confirm(t(lamp.driver === 'heliarch' ? 'Remove {0} from the list? The device keeps working.' : typeOf(lamp.driver).bluetooth ? 'Remove {0}? The day drawn for it is lost, and within 15 minutes the lamp goes back to its own schedule.' : 'Remove {0}? The day drawn for it is lost, and the light stays as it is now.', lamp.name))) return;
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
