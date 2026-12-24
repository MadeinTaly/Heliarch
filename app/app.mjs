// The Heliarch app. It knows the contract, not the device: everything on screen comes from GET /api/device.
import { minutes, simulate } from '../tools/sim.mjs';
import { habitatOf } from '../scene/habitat-of.mjs';
import { colourOf, css, mix } from '../web/light.mjs';
import { habitatState } from '../web/state.mjs';
import { lang, number, setLang, t } from '../web/i18n.mjs';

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
const span = (m) => (m >= 60 ? `${Math.floor(m / 60)} h ` : '') + `${Math.round(m % 60)} min`;
function moon(date) {
  const age = (((date - Date.UTC(2000, 0, 6, 18, 14)) / 864e5 / 29.530588853) % 1 + 1) % 1, x = Math.cos(age * 2 * Math.PI) * 11, waxing = age < 0.5;
  return svg(`<circle cx="12" cy="12" r="11" fill="#dfe9ff" fill-opacity=".12"/><path fill="#dfe9ff" d="M12 1A11 11 0 0 ${waxing ? 1 : 0} 12 23A${Math.abs(x).toFixed(2)} 11 0 0 ${(x > 0) === waxing ? 0 : 1} 12 1"/>`);
}

export async function start(root, request, speak = (l) => { setLang(l); location.reload(); }, scenes = 'scene/') {
  const device = await request('GET', '/api/device'), fields = device.fields, by = Object.fromEntries(fields.map((f) => [f.id, f]));
  const outputs = fields.filter((f) => f.access === 'rw' && OUTPUT.has(f.role)), lamps = outputs.filter((f) => f.role === 'light' || f.role === 'uv'), others = outputs.filter((f) => !lamps.includes(f));
  const dimmers = lamps.filter((f) => f.role === 'light' && f.type === 'number'), effects = by.effect?.options.filter((o) => o !== 'none') ?? [];
  const light = ['intensity', 'preset', 'cycle'].map((id) => by[id]).filter(Boolean), limits = fields.filter((f) => f.role === 'threshold');
  const faults = fields.filter((f) => f.role === 'fault'), system = fields.filter((f) => ['rssi', 'uptime', 'est_power'].includes(f.id));
  const readings = fields.filter((f) => f.access === 'r' && !faults.includes(f) && !system.includes(f));
  // Fields of a kind this app does not know still get a control.
  const unknown = fields.filter((f) => f.access === 'rw' && !['mode', 'effect'].includes(f.id) && ![...outputs, ...light, ...limits].includes(f));
  const name = (id) => t(by[id]?.label ?? id), tint = (f) => css(colourOf(f).map((v) => 0.22 + v * 0.78));
  let state = null, day = [], saved = '[]', plan = () => ({}), phases = [], updates = [], held = null, timer, page = 'home';

  const main = el('main'), said = el('p', { className: 'note' }), fault = el('p', { className: 'fault', hidden: true });
  said.setAttribute('role', 'status'); fault.setAttribute('role', 'alert');
  const tabs = [['home', t('Home')], ...(outputs.length ? [['colour', t(lamps.length ? 'Colour' : 'Outputs')], ['day', t('Day')]] : []), ['device', t(lamps.length ? 'Lamp' : 'Device')], ['options', t('Options')]]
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
  // While a finger drags, send at most eight times a second and leave the control alone.
  let wait = null;
  const drag = (id, value) => { if (held && held !== id) return write({ [id]: value }); held = id; clearTimeout(wait); wait = setTimeout(async () => { await write({ [id]: value }); held = null; refresh(); }, 120); };
  const backToDay = () => post('/api/auto', {});
  function effect(id, minutesOn) {
    if (state.fields.effect === id) return write({ effect: 'none' });
    if (['lightning', 'storm'].includes(id) && !confirm(t('This effect can flash the lights. Avoid it near people sensitive to flashing light, or animals that startle.'))) return null;
    return write({ effect: id }, minutesOn);
  }
  const photo = () => write(Object.fromEntries(dimmers.map((f) => [f.id, f.cct_k ? 90 : f.peak_nm < 500 ? 25 : 40])), 3);

  function control(f) {
    const text = el('b'), hand = el('small', { className: 'hand', textContent: t('By hand'), hidden: true }), row = el('div', { className: 'row' }, el('span', { textContent: t(f.label) }));
    let input;
    if (f.type === 'enum') { input = el('select', {}, ...f.options.map((o) => el('option', { value: o, textContent: word(o), disabled: o === 'custom' }))); input.onchange = () => write({ [f.id]: input.value }); row.append(input); }
    else if (f.type === 'boolean') { input = el('input', { type: 'checkbox', onchange: () => write({ [f.id]: input.checked }) }); input.setAttribute('role', 'switch'); row.append(text, input); }
    else if (f.role === 'threshold') { input = el('input', { type: 'number', min: f.min, max: f.max, step: f.step, onchange: () => write({ [f.id]: Number(input.value) }) }); row.firstChild.append(` (${f.unit})`); row.append(input); }
    else { input = el('input', { type: 'range', min: f.min, max: f.max, step: 1, oninput: () => { text.textContent = show(f, Number(input.value)); drag(f.id, Number(input.value)); } }); row.append(text, input); if (lamps.includes(f)) input.style.setProperty('--c', tint(f)); }
    row.firstChild.append(hand);
    input.setAttribute('aria-label', t(f.label));
    updates.push((s) => {
      hand.hidden = !(f.id in s.manual);
      if (held === f.id || (input.type === 'number' && document.activeElement === input)) return;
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
  // The habitat in 3D, under the light and the effect of this moment. It loads only when this page is open.
  function habitat() {
    const canvas = el('canvas'), box = el('div', { className: 'habitat', role: 'img', ariaLabel: t('Live preview') }, canvas), still = matchMedia('(prefers-reduced-motion: reduce)').matches;
    import(`${scenes}habitat.js`).then(({ createHabitat }) => {
      if (!box.isConnected) return;
      const view = createHabitat(canvas, { base: scenes, still, compact: true }), size = new ResizeObserver(() => view.resize()); let last = 0;
      view.setLamps(lamps); view.setHabitat(habitatOf({ kind: device.kind, id: device.id, outputs })).catch(() => { box.hidden = true; }); size.observe(canvas);
      const draw = (now) => {
        if (!box.isConnected || box.hidden) { size.disconnect(); view.dispose(); return; }
        requestAnimationFrame(draw);
        if (document.hidden || now - last < 32) return;
        last = now; view.set(habitatState(outputs, state?.fields ?? {}, { flashes: effects.includes('lightning') })); view.render(now / 1000);
      };
      requestAnimationFrame(draw);
    }).catch(() => { box.hidden = true; });
    return box;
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
    for (let x = 0; x < w; x++) { ctx.fillStyle = css(mix(lamps, plan((x / w) * 1440)).rgb.map((c, i) => c + [0.0015, 0.003, 0.012][i])); ctx.fillRect(x, 0, 1, h); }
    ctx.fillStyle = 'rgb(255 255 255 / 60%)';
    for (const p of day) if (!p.for_s) ctx.fillRect((minutes(p.at) / 1440) * w, h - 8, 1, 8);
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
      const brand = el('div', { className: 'brand' }, el('img', { src: 'logo.svg', alt: '' }), 'Heliarch');
      return [
        el('section', { className: 'tank' }, ...water(), brand, sky, el('div', { className: 'head' }, el('div', {}, mode, title, since), power), ...(channels.children.length ? [channels] : []), ...(lamps.length ? strip() : [])),
        next, back(),
        ...(dimmers.length ? [el('div', { className: 'tiles' }, ...['clouds', 'storm'].filter((e) => effects.includes(e)).map((e) => tile(e, word(e), e === 'clouds' ? '30 min' : '20 min', () => effect(e, e === 'clouds' ? 30 : 20))), tile('photo', t('Photo light'), '3 min', photo))] : []),
        el('div', { className: 'vitals' }, ...readings.map(vital), ...(by.rssi ? [vital(by.rssi)] : []))
      ];
    },
    colour: () => [
      el('h1', { className: 'page', textContent: t(lamps.length ? 'Colour' : 'Outputs') }),
      ...(lamps.length ? [habitat(), el('section', { className: 'tank low' }, el('div', {}, ...lamps.map(control)))] : []),
      el('p', { className: 'note', textContent: t('Manual values remain active until you return to the day.') }), back(),
      ...(effects.length ? [el('section', {}, el('h2', { textContent: t('Effects') }), el('p', { className: 'note', style: 'margin-bottom:.7rem', textContent: t('Effects apply to lighting only and end automatically.') }), el('div', { className: 'tiles' }, ...effects.map((e) => tile(e, word(e), '', () => effect(e, 30)))))] : []),
      ...part(t('Other outputs'), others, control)
    ],
    day() {
      const list = el('div'), save = el('button', { type: 'button', id: 'save', className: 'wide', textContent: t('Save the day'), onclick: async () => { if (await post('/api/schedule', { points: day })) { await loadDay(); open('day', true); said.textContent = t('Saved.'); } } });
      const undo = el('button', { type: 'button', className: 'wide soft', textContent: t('Undo changes'), onclick: () => { day = JSON.parse(saved); rethink(); open('day', true); } }), bar = strip(), actions = el('div', { className: 'save' }, save, undo);
      const touched = () => { actions.hidden = JSON.stringify(day) === saved; rethink(); drawDay(bar[0].firstChild); };
      for (const p of [...day].sort((a, b) => a.at.localeCompare(b.at))) {
        const dot = el('i'), at = el('b'), about = el('span');
        const label = () => {
          at.textContent = p.at; const lit = lamps.some((f) => p.values[f.id]);
          dot.className = lit ? '' : 'off';
          dot.style.background = lit ? css(mix(lamps, p.values).rgb) : '';
          const names = Object.entries(p.values).filter(([, v]) => v).map(([id]) => name(id));
          about.textContent = p.for_s ? t('{0} for {1} s', names.join(', '), p.for_s) : names.length > 2 ? t('{0} outputs on', names.length) : names.join(', ') || t('Off');
        };
        const change = () => { label(); touched(); }, line = (text, input, value) => { input.setAttribute('aria-label', text); return el('div', { className: 'row' }, el('span', { textContent: text }), ...(value ? [value] : []), input); };
        const time = el('input', { type: 'time', value: p.at, onchange: () => { if (time.value) { p.at = time.value; change(); } } }), kids = [line(t('Time'), time)];
        for (const [id, v] of Object.entries(p.values)) {
          const f = by[id], b = el('b', { textContent: show(f, v) }), relay = f.type === 'boolean', input = el('input', relay ? { type: 'checkbox', checked: v, disabled: Boolean(p.for_s) } : { type: 'range', min: 0, max: 100, step: 1, value: v });
          if (lamps.includes(f)) input.style.setProperty('--c', tint(f));
          input.oninput = () => { p.values[id] = relay ? input.checked : Number(input.value); b.textContent = show(f, p.values[id]); change(); };
          kids.push(line(name(id), input, b));
        }
        if (!p.for_s && Object.keys(p.values).some((id) => by[id].type === 'number')) {
          const b = el('b', { textContent: `${p.ramp_min ?? 0} min` }), input = el('input', { type: 'range', min: 0, max: 240, step: 5, value: p.ramp_min ?? 0, oninput: () => { p.ramp_min = Number(input.value); b.textContent = `${p.ramp_min} min`; change(); } });
          kids.push(line(t('Ramp'), input, b));
        }
        list.append(el('details', {}, el('summary', {}, dot, at, about), el('div', {}, ...kids))); label();
      }
      actions.hidden = JSON.stringify(day) === saved;
      return [el('h1', { className: 'page', textContent: t('The day') }), ...(lamps.length ? [el('div', { style: 'display:grid;gap:1.4rem;padding-top:1rem' }, ...bar)] : []), el('p', { className: 'note', textContent: t(day.length ? 'Each point sets the output levels for that time. Changes apply after saving.' : 'This device has no schedule.') }), list, ...(day.length ? [actions] : [])];
    },
    device: () => [
      el('h1', { className: 'page', textContent: t(device.name) }),
      ...part(t('Readings'), readings, vital, 'vitals'), ...part(t('Protections'), faults, vital, 'vitals'), ...part(t('Thresholds'), limits, control), ...part(t('State'), system, vital, 'vitals')
    ],
    options() {
      const choose = el('select', { id: 'lang', ariaLabel: t('Language'), onchange: () => speak(choose.value) }, el('option', { value: 'it', textContent: 'Italiano' }), el('option', { value: 'en', textContent: 'English' }));
      choose.value = lang;
      return [
        el('h1', { className: 'page', textContent: t('Options') }), ...part(t('Light settings'), light, control),
        ...(by.mode ? [...part(t('Device'), [by.mode], control), el('p', { className: 'note', textContent: t('Off mode also stops heaters and pumps.') })] : []), ...part(t('More'), unknown, control),
        el('div', { className: 'row' }, el('span', { textContent: t('Language') }), choose),
        el('p', { className: 'note', textContent: `${t('{0}, firmware {1}.', device.id, device.fw)} ${t('Based on Heliarch by MadeinTaly, AGPL-3.0.')}` })
      ];
    }
  };
  function open(id, user) {
    page = id; updates = []; said.textContent = '';
    tabs.forEach((b) => (b.id === `tab-${id}` ? b.setAttribute('aria-current', 'page') : b.removeAttribute('aria-current')));
    // The alert stays in the document: inserting it again would announce it again.
    while (fault.nextSibling) fault.nextSibling.remove();
    main.append(...pages[id](), said);
    refresh();
    const title = user && main.querySelector('h1');
    if (title) { title.tabIndex = -1; title.focus({ preventScroll: true }); }
  }
  function refresh() {
    if (!state) return;
    fault.hidden = !state.faults.length;
    const alarm = state.faults.map((x) => t('{0}. The device has put its outputs in a safe state.', name(`${x.id}_fault`))).join(' ');
    if (fault.textContent !== alarm) fault.textContent = alarm;
    for (const u of updates) u(state);
  }
  // Names the parts of the day from the light it produces.
  function rethink() {
    plan = simulate({ outputs: lamps.map((f) => ({ id: f.id, role: f.role, type: f.type === 'boolean' ? 'relay' : 'pwm', safe: 0 })), schedule: { points: day } });
    const total = Array.from({ length: 1441 }, (_, m) => dimmers.reduce((a, f) => a + plan(m % 1440)[f.id], 0)), noon = total.indexOf(Math.max(...total));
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

async function http(method, path, body) {
  const headers = { 'Content-Type': 'application/json' }, token = localStorage.getItem('token');
  if (token) headers.Authorization = `Bearer ${token}`;
  const r = await fetch(path, method === 'GET' ? {} : { method, headers, body: JSON.stringify(body) }), data = await r.json();
  if (r.status === 401) { const code = prompt(t('This device asks for its access token')); if (code) localStorage.setItem('token', code); }
  if (!r.ok) throw Object.assign(new Error(data.error), { field: data.field });
  return data;
}
// The playground hosts this same page and answers in place of a device.
const host = window !== window.parent && window.frameElement ? window.parent.heliarch : null;
start(document.getElementById('app'), host ? host.request : http, host?.speak, new URL(host ? '../scene/' : 'scene/', location.href).href).then((app) => host?.ready(app));
