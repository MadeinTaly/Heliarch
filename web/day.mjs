// The day of any device as slots of <day-rhythm>. A slot shows every scheduled output, but remembers in `own` the ones its
// point really sets: the others follow the slot before, and saving gives back the same points.
import { minutes } from '../tools/sim.mjs';

const PULSE = '__s'; // seconds of a pulse that starts with the slot, in a field of its own
const byTime = (a, b) => minutes(a.time) - minutes(b.time);

export function parts(points, outputs) {
  const named = (f) => outputs.filter((o) => points.some((p) => o.id in p.values && Boolean(p.for_s) === f));
  return { steady: named(false), pulsed: named(true) };
}

// Fills what a slot does not set itself with the value it inherits.
export function settle(slots, { steady, pulsed }) {
  const list = [...slots].sort(byTime);
  for (const o of steady) {
    const i = list.findLastIndex((s) => s.own.includes(o.id));
    let v = i < 0 ? (o.type === 'boolean' ? false : 0) : list[i].values[o.id];
    for (const s of list) if (s.own.includes(o.id)) v = s.values[o.id]; else s.values = { ...s.values, [o.id]: v };
  }
  for (const s of list) for (const o of pulsed) s.values[o.id + PULSE] ??= 0;
  return list;
}

export function toSlots(points, kinds) {
  const slots = new Map();
  for (const p of points) {
    const s = slots.get(p.at) ?? { id: `p${p.at.replace(':', '')}`, time: p.at, model: 'set', own: [], values: { ramp: 0 } };
    slots.set(p.at, s);
    if (p.for_s) { for (const id of Object.keys(p.values)) s.values[id + PULSE] = p.for_s; continue; }
    Object.assign(s.values, p.values); s.own.push(...Object.keys(p.values));
    if (p.ramp_min) s.values.ramp = p.ramp_min;
    for (const k of ['name', 'effect']) if (p[k]) s[k] = p[k];
  }
  return settle([...slots.values()], kinds);
}

export function toPoints(slots, { steady, pulsed }) {
  return [...slots].sort(byTime).flatMap((s) => {
    const values = Object.fromEntries(steady.filter((o) => s.own.includes(o.id)).map((o) => [o.id, s.values[o.id]])), ramp = steady.some((o) => o.id in values && o.type !== 'boolean') && s.values.ramp;
    const pulses = pulsed.map((o) => [o.id, s.values[o.id + PULSE]]).filter(([, n]) => n > 0);
    return [
      ...(Object.keys(values).length ? [{ at: s.time, values, ...(ramp && { ramp_min: ramp }), ...(s.name && { name: s.name }), ...(s.effect && { effect: s.effect }) }] : []),
      ...pulses.map(([id, n]) => ({ at: s.time, values: { [id]: true }, for_s: n }))
    ];
  });
}

// After an edit: what changed in a slot is now its own; a new slot owns everything it shows.
export function adopt(slots, before, kinds) {
  const old = new Map(before.map((s) => [s.id, s]));
  return settle(slots.map((s) => {
    const was = old.get(s.id), ids = kinds.steady.map((o) => o.id);
    return { ...s, values: { ...s.values }, own: was ? ids.filter((id) => was.own.includes(id) || was.values[id] !== s.values[id]) : ids };
  }), kinds);
}
export const pulseKey = (id) => id + PULSE;

// The firmware stores ramps and holds, a profile stores arrivals. `names` gives the output behind each long channel name.
export function fromSteps(list, names) {
  const at = (s) => { const [h, m] = s.Time.split(':').map(Number), t = (h * 60 + m + Math.round(s.DeltaSeconds / 60)) % 1440; return `${String(Math.floor(t / 60)).padStart(2, '0')}:${String(t % 60).padStart(2, '0')}`; }, points = new Map(), keys = Object.entries(names);
  for (const s of list) {
    const flat = keys.every(([k]) => s.From[k] === s.To[k]), after = list.find((x) => x.Time.slice(0, 5) === at(s) && x.Effect)?.Effect;
    points.set(at(s), { at: at(s), values: Object.fromEntries(keys.map(([k, id]) => [id, s.To[k]])), ramp_min: flat ? 0 : Math.min(Math.round(s.DeltaSeconds / 60), 720), ...(after && { effect: after }) });
  }
  // A hold that ends where the next ramp starts needs a point of its own only if the values change there.
  return [...points.values()];
}
