// The Heliarch app. It knows the contract, not the device: everything on screen comes from GET /api/device.
import { minutes, simulate } from '../tools/sim.mjs';
import { colourOf, css, mix } from '../web/light.mjs';

const el = (tag, props = {}, ...kids) => { const e = Object.assign(document.createElement(tag), props); e.append(...kids); return e; };
const OUTPUT = new Set(['light', 'uv', 'fan', 'heater', 'cooler', 'pump', 'valve', 'mister', 'other']);
const word = (s) => (s[0].toUpperCase() + s.slice(1)).replaceAll('_', ' ');
const show = (f, v) => {
  if (v === null || v === undefined) return 'no reading';
  if (f.type === 'boolean') return v ? 'on' : 'off';
  if (f.type === 'enum') return word(v);
  if (f.unit === '0/1') return f.role === 'leak' ? (v ? 'Water!' : 'Dry') : f.role === 'level' ? (v ? 'Full' : 'Low') : v ? 'Yes' : 'No';
  const n = f.unit === '%' && v >= 1 ? Math.round(v) : Math.round(v * 10) / 10;
  return `${n} ${f.unit ?? ''}`.trim();
};

export async function start(root, request) {
  const device = await request('GET', '/api/device'), fields = device.fields, by = Object.fromEntries(fields.map((f) => [f.id, f]));
  const outputs = fields.filter((f) => f.access === 'rw' && OUTPUT.has(f.role)), lamps = outputs.filter((f) => f.role === 'light' || f.role === 'uv');
  const settings = fields.filter((f) => ['intensity', 'preset', 'effect', 'cycle'].includes(f.id)), limits = fields.filter((f) => f.role === 'threshold');
  const isFault = (f) => f.role === 'fault', system = new Set(['rssi', 'uptime', 'est_power']);
  const readings = fields.filter((f) => f.access === 'r' && !isFault(f) && !system.has(f.id));
  // Fields of a kind this app does not know still get a control or a reading.
  const other = fields.filter((f) => f.access === 'rw' && f.id !== 'mode' && ![...outputs, ...settings, ...limits].includes(f));
  let state = null, day = [], saved = '[]', rows = [], held = null, timer, page = 'now';

  const clock = el('div', { className: 'clock' }), status = el('p'), fault = el('div', { className: 'fault', hidden: true });
  fault.setAttribute('role', 'alert');
  const canvas = el('canvas'), marker = el('i'), sky = el('div', { className: 'sky', hidden: !lamps.length }, canvas, marker);
  const main = el('main'), said = el('p', { className: 'note' });
  said.setAttribute('role', 'status');
  const tabs = [['now', 'Now'], ...(day && outputs.length ? [['day', 'Day']] : []), ['device', 'Device']].map(([id, name]) => el('button', { type: 'button', textContent: name, id: `tab-${id}`, onclick: () => open(id) }));
  root.replaceChildren(el('header', { className: 'top' }, el('div', {}, el('h1', { textContent: device.name }), status), clock), fault, sky, main, el('nav', { ariaLabel: 'Sections' }, ...tabs));

  async function post(path, body) {
    try { await request('POST', path, body); said.textContent = ''; } catch (e) { said.textContent = `Not changed: ${e.message}${e.field ? ` (${by[e.field]?.label ?? e.field})` : ''}.`; }
    await poll();
  }
  // While a finger drags, send at most eight times a second and leave the control alone.
  let wait = null;
  const send = (id, value) => { held = id; clearTimeout(wait); wait = setTimeout(async () => { await post('/api/fields', { values: { [id]: value } }); held = null; refresh(); }, 120); };

  function control(f) {
    const label = el('span', { textContent: f.label }), row = el('div', { className: 'row' }, label);
    let input;
    if (f.type === 'enum') {
      input = el('select', {}, ...f.options.map((o) => el('option', { value: o, textContent: word(o), disabled: o === 'custom' })));
      input.onchange = () => {
        if (['lightning', 'storm'].includes(input.value) && !confirm('This effect flashes the lights. Do not use it near people sensitive to flashing light, or animals that startle.')) { refresh(); return; }
        send(f.id, input.value);
      };
      row.append(input);
    } else if (f.type === 'boolean') { input = el('input', { type: 'checkbox', onchange: () => send(f.id, input.checked) }); row.append(input, el('b')); }
    else if (f.role === 'threshold') { input = el('input', { type: 'number', min: f.min, max: f.max, step: f.step, onchange: () => send(f.id, Number(input.value)) }); label.textContent = `${f.label} (${f.unit})`; row.append(input); }
    else { input = el('input', { type: 'range', min: f.min, max: f.max, step: 1, oninput: () => { row.lastChild.textContent = show(f, Number(input.value)); send(f.id, Number(input.value)); } }); row.append(input, el('b')); }
    input.setAttribute('aria-label', f.label);
    if (f.peak_nm || f.cct_k) input.style.accentColor = css(colourOf(f).map((v) => 0.25 + v * 0.75));
    else input.style.accentColor = '#F2A541';
    rows.push({ f, row, input });
    return row;
  }
  const reading = (f) => { const b = el('b'); rows.push({ f, value: b }); return el('div', { className: 'reading' }, b, el('span', { textContent: f.label })); };
  const section = (title, list, make, cls = '') => (list.length ? [el('h2', { textContent: title }), el('div', { className: cls }, ...list.map(make))] : []);

  const pages = {
    now: () => [
      ...(readings.length ? [el('div', { className: 'readings', style: 'margin-top:1.25rem' }, ...readings.map(reading))] : []),
      ...section(lamps.length ? 'Light and outputs' : 'Outputs', outputs, control, 'two'),
      ...(outputs.length ? [el('button', { type: 'button', id: 'auto', className: 'go', textContent: 'Return to the schedule', onclick: () => post('/api/auto', {}) })] : []),
      ...section('Mood', settings, control, 'two')
    ],
    day: () => {
      const list = el('div'), save = el('button', { type: 'button', className: 'go', textContent: 'Save the day', onclick: async () => { await post('/api/schedule', { points: day }); if (!said.textContent) { await loadDay(); open('day'); said.textContent = 'Saved.'; } } });
      const undo = el('button', { type: 'button', textContent: 'Undo changes', onclick: () => { day = JSON.parse(saved); open('day'); drawSky(); } });
      const touched = () => { const same = JSON.stringify(day) === saved; save.disabled = undo.disabled = same; drawSky(); };
      for (const p of [...day].sort((a, b) => a.at.localeCompare(b.at))) {
        const dot = el('i'), at = el('b', { textContent: p.at }), about = el('span');
        const label = () => {
          at.textContent = p.at; dot.style.background = css(mix(lamps, p.values).rgb);
          const names = Object.entries(p.values).filter(([, v]) => v).map(([id]) => by[id]?.label ?? id);
          about.textContent = p.for_s ? `${names.join(', ')} for ${p.for_s} s` : names.length > 2 ? `${names.length} outputs on` : names.join(', ') || 'Off';
          touched();
        };
        const time = el('input', { type: 'time', value: p.at, ariaLabel: 'Time', onchange: () => { if (time.value) { p.at = time.value; label(); } } });
        const kids = [el('div', { className: 'row' }, el('span', { textContent: 'Time' }), time)];
        for (const [id, v] of Object.entries(p.values)) {
          const f = by[id], b = el('b', { textContent: show(f, v) }), relay = f.type === 'boolean';
          const input = el('input', relay ? { type: 'checkbox', checked: v, disabled: Boolean(p.for_s) } : { type: 'range', min: 0, max: 100, step: 1, value: v });
          input.setAttribute('aria-label', f.label);
          input.oninput = () => { p.values[id] = relay ? input.checked : Number(input.value); b.textContent = show(f, p.values[id]); label(); };
          kids.push(el('div', { className: 'row' }, el('span', { textContent: f.label }), input, b));
        }
        if (!p.for_s && Object.keys(p.values).some((id) => by[id].type === 'number')) {
          const b = el('b', { textContent: `${p.ramp_min ?? 0} min` }), input = el('input', { type: 'range', min: 0, max: 240, step: 5, value: p.ramp_min ?? 0, ariaLabel: 'Ramp', oninput: () => { p.ramp_min = Number(input.value); b.textContent = `${p.ramp_min} min`; label(); } });
          kids.push(el('div', { className: 'row' }, el('span', { textContent: 'Ramp' }), input, b));
        }
        list.append(el('details', {}, el('summary', {}, dot, at, about), el('div', {}, ...kids))); label();
      }
      return [el('h2', { textContent: 'The day' }), el('p', { className: 'note', textContent: day.length ? 'Each point says what the outputs reach at that time. Changes run after you save.' : 'This device has no schedule.' }), list, ...(day.length ? [el('div', { className: 'bar' }, save, undo)] : [])];
    },
    device: () => [
      ...(by.mode ? section('Mode', [by.mode], control) : []),
      ...section('Thresholds', limits, control, 'two'), ...section('More', other, control),
      ...section('Protections', fields.filter(isFault), reading, 'readings'),
      ...section('State', fields.filter((f) => system.has(f.id)), reading, 'readings'),
      el('p', { className: 'note', textContent: `${device.id}, firmware ${device.fw}. Based on Heliarch by MadeinTaly, CC BY 4.0.` })
    ]
  };
  function open(id) {
    page = id; rows = []; said.textContent = '';
    tabs.forEach((t) => (t.id === `tab-${id}` ? t.setAttribute('aria-current', 'page') : t.removeAttribute('aria-current')));
    main.replaceChildren(...pages[id](), said);
    refresh();
  }

  function refresh() {
    if (!state) return;
    const v = state.fields, now = new Date(state.time * 1000), byHand = Object.keys(state.manual).length;
    clock.textContent = state.time_ok ? now.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' }) : 'No time';
    marker.style.left = `${((now.getHours() * 60 + now.getMinutes()) / 1440) * 100}%`;
    status.textContent = !outputs.length ? 'Reading its sensors' : state.mode === 'off' ? 'Everything is off' : byHand ? `${byHand} by hand` : 'Following the day';
    fault.hidden = !state.faults.length;
    fault.textContent = state.faults.map((x) => `${by[`${x.id}_fault`]?.label ?? x.id}. The device has put its outputs in a safe state.`).join(' ');
    for (const { f, row, input, value } of rows) {
      const x = v[f.id];
      if (value) { value.textContent = isFault(f) ? (x ? 'Active' : 'Fine') : f.id === 'uptime' ? `${Math.floor(x / 3600)} h ${Math.floor((x % 3600) / 60)} min` : show(f, x); continue; }
      row.classList.toggle('held', f.id in state.manual);
      if (held === f.id || (input.type === 'number' && document.activeElement === input)) continue;
      if (input.type === 'checkbox') input.checked = x === true; else input.value = x;
      if (row.lastChild.tagName === 'B') row.lastChild.textContent = show(f, x);
    }
    const auto = document.getElementById('auto');
    if (auto) auto.hidden = !byHand && state.mode === 'auto';
  }
  function drawSky() {
    const w = (canvas.width = canvas.clientWidth || 300), h = (canvas.height = 1), ctx = canvas.getContext('2d');
    if (!lamps.length) return;
    const at = simulate({ outputs: lamps.map((f) => ({ id: f.id, role: f.role, type: f.type === 'boolean' ? 'relay' : 'pwm', safe: 0 })), schedule: { points: day.filter((p) => minutes(p.at) >= 0) } });
    for (let x = 0; x < w; x++) { ctx.fillStyle = css(mix(lamps, at((x / w) * 1440)).rgb.map((c, i) => c + [0.006, 0.01, 0.03][i])); ctx.fillRect(x, 0, 1, h); }
  }
  async function loadDay() { day = (await request('GET', '/api/schedule')).points; saved = JSON.stringify(day); drawSky(); }
  let preset;
  async function poll() {
    clearTimeout(timer);
    try {
      state = await request('GET', '/api/state');
      if (preset !== undefined && preset !== state.fields.preset && JSON.stringify(day) === saved) { await loadDay(); if (page === 'day') open('day'); }
      preset = state.fields.preset;
      root.classList.remove('lost'); refresh();
    } catch { status.textContent = 'Cannot reach the device. Trying again.'; }
    if (!document.hidden) timer = setTimeout(poll, 2000);
  }
  document.addEventListener('visibilitychange', () => { if (!document.hidden) poll(); });
  addEventListener('resize', drawSky);
  await loadDay(); open('now'); await poll();
  return { poll, loadDay };
}

async function http(method, path, body) {
  const headers = { 'Content-Type': 'application/json' }, token = localStorage.getItem('token');
  if (token) headers.Authorization = `Bearer ${token}`;
  const r = await fetch(path, method === 'GET' ? {} : { method, headers, body: JSON.stringify(body) }), data = await r.json();
  if (r.status === 401) { const t = prompt('This device asks for its access token'); if (t) localStorage.setItem('token', t); }
  if (!r.ok) throw Object.assign(new Error(data.error), { field: data.field });
  return data;
}
// The playground hosts this same page and answers in place of a device.
const host = window !== window.parent && window.frameElement ? window.parent.heliarch : null;
start(document.getElementById('app'), host ? host.request : http).then((app) => host?.ready(app));
