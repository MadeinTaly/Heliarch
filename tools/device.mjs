// A pretend device: same API as a real one (SPEC.md, section 5), with invented readings. For the playground and for UI work.
import { check, checkTank } from '../profile/check.mjs';
import { describe } from '../profile/describe.mjs';
import { resolve } from '../profile/read.mjs';
import { withValues } from '../profile/settings.mjs';
import { inNight, simulate } from './sim.mjs';

const fail = (error, field) => Object.assign(new Error(error), { field, status: 400 });
const minuteOf = (d) => d.getHours() * 60 + d.getMinutes() + d.getSeconds() / 60;
const DIM = { clouds: [0.45, 5], rain: [0.4, 3], lightning: [0.6, 4], storm: [0.65, 3], ripple: [0.12, 0.7], fog: [0.35, 9] };

export function createDevice(source, { now = () => new Date(), day = () => null } = {}) {
  const profile = resolve(source), { outputs = [], sensors = [], controls = [], protections = [], presets = [], cycles = [] } = profile;
  let tank = null, days = { days: [] }; const changed = {}; // settings written since it was loaded
  const device = describe(profile), field = new Map(device.fields.map((f) => [f.id, f])), started = Date.now();
  const thresholds = {}, unplugged = new Set(), tripped = new Map();
  const isLight = (id) => outputs.find((o) => o.id === id)?.role === 'light';
  let points = profile.schedule?.points ?? [], effectEnds = 0, manual = {}, set = { mode: 'auto', intensity: 100, preset: 'default', effect: 'none', cycle: 'none' };
  for (const c of controls) Object.assign(thresholds, { [`${c.id}_low`]: c.low, [`${c.id}_high`]: c.high }, c.night?.low !== undefined && { [`${c.id}_night_low`]: c.night.low, [`${c.id}_night_high`]: c.night.high });

  const plan = () => simulate({ ...profile, schedule: { points } }, { day: day() });
  const lightsOnly = (list, keep) => list.map((p) => ({ ...p, values: Object.fromEntries(Object.entries(p.values).filter(([id]) => isLight(id) === keep)) })).filter((p) => Object.keys(p.values).length);

  // Readings wander between the thresholds, as they would with the control at work.
  function loop(c, minute, light) {
    if (c.sensor.includes('heatsink')) { const value = 22 + 24 * light + Math.sin(minute / 90); return { value, on: value > thresholds[`${c.id}_low`] }; }
    const night = c.night && inNight(c.night, minute), key = night ? `${c.id}_night` : c.id;
    if (night && c.night.low === undefined) return { value: c.limits.min + 1, on: false };
    const low = thresholds[`${key}_low`], high = thresholds[`${key}_high`], phase = (minute / 40) % 1;
    if (sensors.find((s) => s.id === c.sensor).unit === '0/1') { const on = phase < 0.08; return { value: Number(on === (c.action === 'lower')), on }; }
    const up = phase < 0.5, value = low + (high - low) * (up ? phase * 2 : 2 - phase * 2);
    return { value, on: up === (c.action === 'raise') };
  }
  function reading(s, minute, light) {
    if (unplugged.has(s.id)) return null;
    const c = controls.find((x) => x.sensor === s.id), wave = Math.sin(minute / 90);
    if (c) return loop(c, minute, light).value;
    if (s.unit === '0/1') return 0;
    if (s.role === 'temperature') return s.id.includes('heatsink') ? 27 + 18 * light + wave : 25.2 + 0.3 * wave;
    return { humidity: 55 + 6 * wave, ph: (profile.kind === 'marine' ? 8.15 : 6.9) + 0.08 * wave, salinity: 35 }[s.role] ?? (s.min + s.max) / 2;
  }

  function values() {
    const time = now(), minute = minuteOf(time), at = plan()(minute), v = {};
    for (const [id, until] of Object.entries(manual)) if (until.until && until.until * 1000 <= time) delete manual[id];
    if (time / 1000 >= effectEnds) set.effect = 'none';
    const step = cycles.find((c) => c.id === set.cycle)?.steps[0], [depth, pace] = DIM[set.effect] ?? [0, 1], t = Date.now() / 1000 / pace;
    const sky = 1 - depth * (0.5 + 0.3 * Math.sin(t) + 0.2 * Math.sin(t * 2.3 + 1));
    for (const o of outputs) {
      const c = controls.find((x) => x.output === o.id);
      if (set.mode === 'off') v[o.id] = o.safe;
      else if (o.id in manual) v[o.id] = manual[o.id].value;
      else if (c) continue;
      else v[o.id] = o.role === 'light' && o.type === 'pwm' ? at[o.id] * (set.intensity / 100) * (step ? step.from / 100 : 1) * sky : at[o.id];
    }
    const lamps = outputs.filter((o) => o.role === 'light'), light = lamps.reduce((a, o) => a + Number(v[o.id]) / 100, 0) / (lamps.length || 1);
    for (const c of controls) if (!(c.output in v)) { const o = outputs.find((x) => x.id === c.output), { on } = loop(c, minute, light); v[o.id] = unplugged.has(c.sensor) ? o.safe : o.type === 'relay' ? on : on ? c.on_value : 0; }
    for (const s of sensors) { const x = reading(s, minute, light); v[s.id] = x === null ? null : Math.round(x * 100) / 100; }
    for (const x of protections) {
      const r = v[x.sensor], trip = r === null ? Boolean(x.on_stale) : x.above !== undefined ? r > x.above : r < x.below;
      if (trip) { if (!tripped.has(x.id)) tripped.set(x.id, Math.floor(time / 1000)); } else tripped.delete(x.id);
      v[`${x.id}_fault`] = trip;
      if (trip) Object.assign(v, x.force);
    }
    return v;
  }

  function state() {
    const v = values(), all = { ...set, ...thresholds, ...v, rssi: -58, ble_fault: false, uptime: Math.floor((Date.now() - started) / 1000) };
    all.est_power = Math.round(outputs.reduce((a, o) => a + (o.max_w ?? 0) * (v[o.id] === true ? 1 : Number(v[o.id]) / 100), 0) * 10) / 10;
    return {
      id: device.id, fw: device.fw, time: Math.floor(now() / 1000), time_ok: true, mode: set.mode,
      fields: Object.fromEntries(device.fields.map((f) => [f.id, all[f.id]])),
      manual: Object.fromEntries(Object.entries(manual).map(([id, m]) => [id, m.until])),
      faults: [...tripped].map(([id, since]) => ({ id, since, latched: false }))
    };
  }

  function write({ values: wanted, hold_min: hold = 0 }) {
    if (!wanted || typeof wanted !== 'object') throw fail('values is missing');
    for (const [id, x] of Object.entries(wanted)) {
      const f = field.get(id);
      if (!f) throw fail('unknown field', id);
      if (f.access !== 'rw') throw fail('read only', id);
      if (f.type === 'enum' ? !f.options.includes(x) || x === 'custom' : f.type === 'boolean' ? typeof x !== 'boolean' : !(Number.isFinite(x) && x >= f.min && x <= f.max)) throw fail('value not allowed', id);
    }
    const next = { ...thresholds, ...wanted };
    for (const id of Object.keys(thresholds)) if (id.endsWith('_low') && next[id] >= next[id.replace(/_low$/, '_high')]) throw fail('low must stay below high', id);
    const present = wanted.mode === 'manual' ? values() : {};
    for (const o of outputs) if (o.id in present) manual[o.id] = { value: present[o.id], until: 0 };
    for (const [id, x] of Object.entries(wanted)) {
      if (id in thresholds) thresholds[id] = x;
      else if (id in set) { set[id] = x; if (id === 'effect') effectEnds = now() / 1000 + (hold || 120) * 60; }
      else manual[id] = { value: x, until: hold ? Math.floor(now() / 1000) + hold * 60 : 0 };
    }
    if (wanted.preset) {
      const base = profile.schedule.points, chosen = presets.find((p) => p.id === wanted.preset);
      points = chosen ? [...lightsOnly(base, false), ...chosen.points] : base;
    }
  }

  // The profile as it runs now: with the day and the thresholds changed since it was loaded.
  function current() {
    const { firmware: { wifi, password, ...firmware } = {}, ...rest } = source, at = (c, k) => thresholds[`${c.id}_${k}`];
    return withValues({
      ...rest, ...(Object.keys(device.tank ?? {}).length && { tank: device.tank }), ...(profile.schedule && { schedule: { points: presets.some((x) => x.id === set.preset) ? profile.schedule.points : points } }), ...(Object.keys(firmware).length && { firmware }),
      ...(controls.length && { controls: source.controls.map((c) => ({ ...c, low: at(c, 'low'), high: at(c, 'high'), ...(c.night && { night: { ...c.night, ...(c.night.low !== undefined && { low: at(c, 'night_low'), high: at(c, 'night_high') }) } }) })) })
    }, changed);
  }
  const routes = {
    'GET /api/device': () => device,
    'GET /api/state': state,
    'GET /api/schedule': () => ({ points }),
    'GET /api/profile': () => ({ configured: true, simulated: true, fw: device.fw, chip: profile.board.chip, revert: false, profile: current() }),
    'POST /api/config': (b) => {
      const error = check(withValues(source, b))[0];
      if (error) throw fail(error);
      Object.assign(changed, b); for (const k of ['nickname', 'theme']) device[k] = b[k] ?? device[k];
      return { ok: true };
    },
    'GET /api/tank': () => ({ tank: tank ?? null }),
    'POST /api/tank': (b) => { const error = b.tank && checkTank(b.tank)[0]; if (error) throw fail(error); tank = b.tank; device.tank = tank ?? source.tank; return { ok: true }; },
    'GET /api/days': () => days,
    'POST /api/days': (b) => { if (!Array.isArray(b.days)) throw fail('{days:[...]} required'); if (JSON.stringify(b).length > 3800) throw fail('too many saved days (max ~3.8 KB)'); days = b; return { ok: true }; },
    'POST /api/fields': (b) => { write(b); return { ok: true }; },
    'POST /api/auto': (b) => {
      if (b.outputs) for (const id of b.outputs) delete manual[id]; else { manual = {}; set.mode = 'auto'; }
      return { ok: true };
    },
    'POST /api/schedule': (b) => {
      const error = check({ ...source, schedule: { points: b.points } })[0];
      if (error) throw fail(error);
      if (presets.length && JSON.stringify(lightsOnly(points, true)) !== JSON.stringify(lightsOnly(b.points, true))) set.preset = 'custom';
      points = b.points;
      return { ok: true };
    }
  };
  return {
    profile, plan, values,
    unplug(id) { unplugged.clear(); if (id) unplugged.add(id); },
    request(method, path, body = {}) {
      const route = routes[`${method} ${path}`];
      if (!route) throw Object.assign(fail('not found'), { status: 404 });
      return structuredClone(route(body));
    }
  };
}
