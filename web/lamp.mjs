// Runs the interface of the reef lamp, unchanged, against the simulated device.
// The interface talks to its own firmware (/api/state, /api/color...): this answers in its place.
const KEYS = { A: 'amber', B: 'blue', W: 'white' }, NAMES = { Amber: 'amber', Blue: 'blue', White: 'white' };
const DAY = 1440, BLACKOUT = 3, TREATMENT = { cyano: 10, dino: 14 };
const r1 = (v) => Math.round(v * 10) / 10;
const two = (n) => String(n).padStart(2, '0');
const hhmm = (m) => `${two(Math.floor(m / 60))}:${two(Math.floor(m % 60))}`;
const letters = (v) => Object.fromEntries(Object.entries(KEYS).map(([k, id]) => [k, r1(Number(v[id]) || 0)]));
const names = (v) => Object.fromEntries(Object.entries(NAMES).map(([k, id]) => [k, r1(Number(v[id]) || 0)]));
const fail = (status, error) => Object.assign(new Error(error), { status });

export const isLamp = (profile) => {
  const lights = (profile.outputs ?? []).filter((o) => o.role === 'light' || o.role === 'uv');
  return lights.length === 3 && Object.values(NAMES).every((id) => lights.some((o) => o.id === id && o.type === 'pwm')) && ['clouds', 'rain', 'lightning', 'storm', 'ripple', 'fog'].every((e) => profile.effects?.includes(e));
};

// The lamp stores ramps, a profile stores arrival times.
export function toPoints(list) {
  const points = new Map();
  for (const s of list) {
    const [h, m] = s.Time.split(':').map(Number), minutes = Math.round(s.DeltaSeconds / 60), still = Object.keys(NAMES).every((k) => s.From[k] === s.To[k]);
    points.set(hhmm((h * 60 + m + minutes) % DAY), { at: hhmm((h * 60 + m + minutes) % DAY), values: Object.fromEntries(Object.entries(NAMES).map(([k, id]) => [id, s.To[k]])), ramp_min: still ? 0 : Math.min(minutes, 720) });
  }
  return [...points.values()];
}
export function toList(points, plan) {
  const at = (p) => Number(p.at.slice(0, 2)) * 60 + Number(p.at.slice(3));
  const marks = [...new Set(points.flatMap((p) => [at(p), (at(p) - (p.ramp_min ?? 0) + DAY) % DAY]))].sort((a, b) => a - b);
  if (!marks.length) marks.push(0);
  return marks.map((m, i) => {
    const length = (marks[(i + 1) % marks.length] - m + DAY) % DAY || DAY;
    return { From: names(plan(m)), To: names(plan((m + length - 0.01) % DAY)), DeltaSeconds: length * 60, Time: `${hhmm(m)}:00` };
  });
}

export function createLamp({ request, plan, clock, seed = () => null }) {
  let list = null, days = { days: [] }, master = 100, tz = Intl.DateTimeFormat().resolvedOptions().timeZone, started = Date.now(), log = [], effect = null, version = 1;
  const fan = { mode: 'auto', margin: 0, target: 40 }, acc = { active: false, weeks: 4, startPct: 50, day: 1 }, tr = { active: false, type: 'cyano', day: 1 };
  const send = (path, body) => request('POST', path, body);
  function note(text) { const d = clock(); log.push(`${two(d.getDate())}/${two(d.getMonth() + 1)} ${d.toTimeString().slice(0, 8)} ${text}`); }

  const acclimation = () => { const totalDays = acc.weeks * 7, currentDay = Math.min(acc.day, totalDays); return { active: acc.active, weeks: acc.weeks, startPct: acc.startPct, totalDays, currentDay, factorPct: Math.round(acc.startPct + (100 - acc.startPct) * ((currentDay - 1) / (totalDays - 1))) }; };
  const treatment = () => { const totalDays = TREATMENT[tr.type], left = totalDays - BLACKOUT, k = (tr.day - BLACKOUT) / left; return { active: tr.active, type: tr.type, totalDays, currentDay: Math.min(tr.day, totalDays), phase: k <= 0 ? 'blackout' : k <= 1 ? 'recovery' : 'done', factorPct: Math.round(Math.min(Math.max(k, 0), 1) * 100), cutMin: 0 }; };
  const factor = () => (tr.active ? treatment().factorPct : acc.active ? acclimation().factorPct : 100);
  const dim = () => send('/api/fields', { values: { intensity: Math.round((master * factor()) / 100) } });

  async function state() {
    const s = await request('GET', '/api/state'), v = s.fields, d = clock(), manual = 'amber' in s.manual || 'blue' in s.manual || 'white' in s.manual, until = s.manual.blue ?? 0;
    if (effect && v.effect === 'none') effect = null;
    const minute = d.getHours() * 60 + d.getMinutes(), pct = Math.round(v.fan ?? 0), hot = Boolean(v.overheat_fault), planned = plan(minute);
    const base = manual ? v : Object.fromEntries(Object.values(NAMES).map((id) => [id, (planned[id] * factor()) / 100]));
    return {
      fw: '1.4.0', mode: manual ? 'MANUAL' : 'AUTO', time: d.toTimeString().slice(0, 8), time_ok: true, base: letters(base), out: letters(v), masterPower: master,
      effect: effect && { ...effect, remaining_s: effect.ends ? Math.max(Math.round((effect.ends - d) / 1000), 0) : -1, source: 'manual', stopping: false },
      temp: v.heatsink_temp == null ? null : r1(v.heatsink_temp), thermal: { trip: hot, lock: false, sensor_lost: v.heatsink_temp == null, crit: 60, ok: 45 },
      cooling: { calibrated: true, k: { 0: 48, 35: 21, 50: 17.5, 75: 16, 100: 14.5 }, target: fan.target, t_amb: 22, k_live: null, quality: 100 },
      fan: { pct, rpm: pct * 15, mode: fan.mode, margin: fan.margin, need: pct, need_temp: 0, need_light: pct, need_model: 0, t0: 48, t1: 56, boost: 0 },
      schedule: { steps: schedule().length, hash: version }, uptime: Math.floor((Date.now() - started) / 1000), rssi: v.rssi ?? -58, heap: 130000, reset_reason: 1,
      exp: { active: acc.active || tr.active, factor: factor(), cut_min: 0 }, manual_left_s: manual && until ? Math.max(Math.round(until - d / 1000), 0) : 0
    };
  }
  const schedule = () => list ?? [];
  async function apply(l) { await send('/api/schedule', { points: toPoints(l) }); list = l; version++; }
  async function ready() {
    if (list) return;
    const start = seed();
    if (start) { days = { days: [], reel: { selection: start.selection } }; await apply(start.list); } else list = toList((await request('GET', '/api/schedule')).points, plan);
    note('avvio, lampada simulata');
  }

  // Three days, one sample every ten minutes, as the lamp keeps them.
  function history() {
    const end = Math.floor(Date.now() / 600000) * 600;
    return Array.from({ length: 432 }, (_, i) => {
      const at = end - (431 - i) * 600, d = new Date(at * 1000), v = letters(plan(d.getHours() * 60 + d.getMinutes())), light = (v.A + v.B + v.W) / 300;
      return { at, ...v, temp: r1(24 + 17 * light + Math.sin(i / 9)), rpm: light > 0.3 ? Math.round(1500 * light) : 0, mode: 'AUTO', effect: null };
    });
  }
  const cycle = (c, summary) => async (b) => {
    for (const k of ['active', 'weeks', 'startPct', 'type', 'day']) if (b[k] !== undefined && (k in c)) c[k] = b[k];
    if (c.active) await send('/api/auto', {});
    await dim(); note(`ciclo ${c === acc ? 'acclimatazione' : 'trattamento'} ${c.active ? 'attivo' : 'fermo'}`);
    return { ok: true, summary: summary(), ...(b.apply && { applied: { steps: schedule().length } }) };
  };
  const routes = {
    'GET /api/state': state,
    'GET /api/schedule': () => ({ Period: 86400, Steps: schedule().length, hash: version, ColorTransitionList: schedule() }),
    'POST /api/schedule': async (b) => { await apply(b.ColorTransitionList); note(`giornata nuova, ${schedule().length} passi`); return { ok: true }; },
    'GET /api/days': () => days,
    'POST /api/days': (b) => { days = b; return { ok: true }; },
    'POST /api/color': async (b) => {
      const now = letters((await request('GET', '/api/state')).fields);
      if (!b.keep_exp && (acc.active || tr.active)) { acc.active = tr.active = false; await dim(); }
      await send('/api/fields', { values: Object.fromEntries(Object.entries(KEYS).map(([k, id]) => [id, b[k] ?? now[k]])), hold_min: b.hold_min ?? 0 });
      note(`manuale A${b.A ?? now.A} B${b.B ?? now.B} W${b.W ?? now.W}`);
      return state();
    },
    'POST /api/auto': async () => { await send('/api/auto', {}); note('giornata ripresa'); return state(); },
    'POST /api/effect': async (b) => {
      if (acc.active || tr.active) throw fail(409, 'experimental attivo: niente effetti');
      await send('/api/fields', { values: { effect: b.name }, hold_min: b.duration_s ? b.duration_s / 60 : 10080 });
      effect = { name: b.name, intensity: b.intensity ?? 50, speed: b.speed ?? 50, ends: b.duration_s ? +clock() + b.duration_s * 1000 : 0 };
      note(`effetto ${b.name}`);
      return state();
    },
    'POST /api/effect/stop': async () => { await send('/api/fields', { values: { effect: 'none' } }); effect = null; return state(); },
    'POST /api/fan': (b) => { for (const k of ['mode', 'margin', 'target']) if (b[k] !== undefined) fan[k] = b[k]; return state(); },
    'POST /api/thermal/unlock': state,
    'GET /api/config': () => ({ masterPower: master, tz_name: tz, ui_url: 'https://madeintaly.github.io/Heliarch-ui/' }),
    'POST /api/config': async (b) => { if (b.masterPower !== undefined) { master = b.masterPower; await dim(); } if (b.tz_name) tz = b.tz_name; return { ok: true }; },
    'POST /api/time': () => ({ ok: true }),
    'GET /api/experimental': () => ({ acclimation: acclimation(), treatment: treatment() }),
    'POST /api/experimental/acclimation': cycle(acc, acclimation),
    'POST /api/experimental/treatment': cycle(tr, treatment),
    'GET /api/history': (b, q) => { const samples = history(); return { seq: 432, next: 432, samples: samples.slice(Number(q.get('since')) || 0) }; },
    'GET /api/log': (b, q) => ({ seq: log.length, lines: log.map((t, s) => ({ s, t })).slice(Number(q.get('since')) || 0) })
  };
  return async (method, url, body = {}) => {
    const u = new URL(url, 'http://lamp'), route = routes[`${method} ${u.pathname}`];
    if (!route) throw fail(404, 'non trovato');
    await ready();
    return structuredClone(await route(body, u.searchParams));
  };
}

const host = globalThis.window?.parent !== globalThis.window && globalThis.window?.frameElement ? window.parent.heliarch : null;
if (host) {
  const seed = () => host.untouched() && { selection: window.XA.defaultSelection(), list: window.XA.composeSchedule(window.XA.defaultSelection()).ColorTransitionList };
  const lamp = createLamp({ ...host, seed }), real = window.fetch.bind(window);
  try { localStorage.setItem('xaqua.installHidden', '1'); } catch { /* the invitation to install just shows up */ }
  window.fetch = (input, init = {}) => {
    if (typeof input !== 'string' || !input.startsWith('/api/')) return real(input, init);
    // The interface announces the time before its own code has loaded.
    if (input === '/api/time') return Promise.resolve(new Response('{"ok":true}'));
    const reply = (status, data) => new Response(JSON.stringify(data), { status, headers: { 'Content-Type': 'application/json' } });
    return lamp(init.method ?? 'GET', input, init.body ? JSON.parse(init.body) : undefined).then((d) => reply(200, d), (e) => reply(e.status ?? 500, { error: e.message }));
  };
  host.ready({ poll: () => window.dispatchEvent(new Event('xa:changed')) });
}
