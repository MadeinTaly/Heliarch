// What the schedule asks for at a given minute, before controls and protections. Rules: SPEC.md, sections 3 and 4.
const DAY = 1440;
const mod = (x) => ((x % DAY) + DAY) % DAY;
export const minutes = (hhmm) => Number(hhmm.slice(0, 2)) * 60 + Number(hhmm.slice(3));
// Day of the year from 0, the same every year: 29 February counts as 1 March.
export const dayOfYear = (mmdd) => (Date.UTC(2001, mmdd.slice(0, 2) - 1, mmdd.slice(3)) - Date.UTC(2001, 0, 1)) / 864e5;

export const yearDay = (date) => dayOfYear(`${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`);

export function inNight(night, minute) {
  const a = minutes(night.from), b = minutes(night.to);
  return a < b ? minute >= a && minute < b : minute >= a || minute < b;
}

function follow(points, id, minute, off) {
  const own = points.filter((p) => id in p.values).map((p) => ({ ...p, t: minutes(p.at), v: p.values[id] }));
  if (own.some((p) => p.for_s && mod(minute - p.t) < p.for_s / 60)) return true;
  const steady = own.filter((p) => !p.for_s).sort((a, b) => a.t - b.t);
  if (!steady.length) return off;
  const last = steady.reduce((a, b) => (mod(minute - b.t) < mod(minute - a.t) ? b : a));
  const next = steady[(steady.indexOf(last) + 1) % steady.length];
  if (typeof last.v === 'boolean') return last.v;
  const gap = mod(next.t - last.t) || DAY, ramp = Math.min(next.ramp_min ?? 0, gap), left = gap - mod(minute - last.t);
  return ramp && left < ramp ? next.v + (last.v - next.v) * (left / ramp) : last.v;
}

// The longest run of minutes with a light on: what `year` stretches.
function litWindow(at) {
  const lit = Array.from({ length: DAY }, (_, m) => at(m)), dark = lit.indexOf(false);
  let best = null;
  if (dark < 0) return null;
  for (let i = 1, start = null; i <= DAY; i++) {
    if (lit[(dark + i) % DAY]) start ??= i;
    else if (start !== null) { if (!best || i - start > best.len) best = { from: mod(dark + start), len: i - start }; start = null; }
  }
  return best;
}

export function season(year, day) {
  const list = year.map((y) => ({ ...y, d: dayOfYear(y.on) })).sort((a, b) => a.d - b.d);
  const i = list.findLastIndex((y) => y.d <= day), a = list.at(i), b = list[(i + 1) % list.length];
  const wrap = (x) => (x + 365) % 365, k = wrap(day - a.d) / (wrap(b.d - a.d) || 365);
  return { day_min: a.day_min + (b.day_min - a.day_min) * k, intensity: a.intensity + (b.intensity - a.intensity) * k };
}

// Returns minute => { output id: value }. Outputs held by a control are left out: they depend on a sensor.
export function simulate(p, { preset = 'default', day = null } = {}) {
  const held = new Set((p.controls ?? []).map((c) => c.output)), points = p.schedule?.points ?? [];
  const lightPoints = p.presets?.find((x) => x.id === preset)?.points ?? points;
  const outputs = (p.outputs ?? []).filter((o) => !held.has(o.id)), off = (o) => (o.type === 'relay' ? false : 0);
  const isSky = (o) => o.role === 'light' || o.role === 'uv';
  const base = (o, m) => follow(o.role === 'light' ? lightPoints : points, o.id, m, points.some((x) => o.id in x.values) ? off(o) : o.role === 'light' ? off(o) : o.safe);
  const lights = outputs.filter((o) => o.role === 'light');
  const now = p.year && day !== null ? season(p.year, day) : null;
  // Moonlight is not day: a minute counts from a tenth of the brightest one, and from 2 %.
  const levels = now ? Array.from({ length: DAY }, (_, m) => Math.max(...lights.map((o) => Number(base(o, m)) * (o.type === 'relay' ? 100 : 1)))) : [], least = Math.max(2, levels.reduce((a, x) => Math.max(a, x), 0) / 10);
  const win = now && litWindow((m) => levels[m] >= least);
  const warp = (m) => {
    if (!win) return m;
    const mid = win.from + win.len / 2, d = mod(m - mid + DAY / 2) - DAY / 2, half = now.day_min / 2;
    const scaled = Math.abs(d) < half ? d * (win.len / now.day_min) : Math.sign(d || 1) * (win.len / 2 + (Math.abs(d) - half) * ((DAY - win.len) / Math.max(DAY - now.day_min, 1)));
    return mod(mid + scaled);
  };
  return (minute) => {
    const v = Object.fromEntries(outputs.map((o) => [o.id, base(o, isSky(o) ? warp(minute) : minute)]));
    if (now) for (const o of lights) if (o.type === 'pwm') v[o.id] *= now.intensity / 100;
    for (const [id, least] of Object.entries(p.moon?.values ?? {})) v[id] = Math.max(Number(v[id]), least);
    return v;
  };
}
