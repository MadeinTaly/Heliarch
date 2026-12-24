// The day of any device as slots of <day-rhythm>. A slot shows every scheduled output, but remembers in `own` the ones its
// point really sets: the others follow the slot before, and saving gives back the same points.
import { minutes } from '../tools/sim.mjs';

const PULSE = '__s'; // seconds of a pulse that starts with the slot, in a field of its own
const byTime = (a, b) => minutes(a.time) - minutes(b.time), LONGEST = 720;
// A ramp is stored once, as the minutes before the point it arrives at: `arrives`. A slot shows both of its ends, `before` it
// and `after` it towards the next one, in minutes or FULL when it takes the whole slot it leaves. Each slot with levels of its
// own comes with the next one and the minutes between.
export const FULL = 'full';
const told = (minutes, gap) => (minutes && minutes >= Math.min(gap, LONGEST) ? FULL : String(minutes));
function pairs(list, { steady }) {
  const levels = steady.filter((o) => o.type !== 'boolean').map((o) => o.id), some = list.filter((s) => s.own.some((id) => levels.includes(id)));
  return some.length < 2 ? [] : some.map((s, i) => { const next = some[(i + 1) % some.length]; return { s, next, gap: (minutes(next.time) - minutes(s.time) + 1440) % 1440 }; });
}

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
  for (const s of list) { for (const o of pulsed) s.values[o.id + PULSE] ??= 0; s.arrives ??= 0; Object.assign(s.values, { before: '0', after: '0', fx: s.effect?.name ?? '', much: String(s.effect?.intensity ?? 50), fast: String(s.effect?.speed ?? 50) }); }
  for (const { s, next, gap } of pairs(list, { steady })) s.values.after = next.values.before = told(next.arrives, gap);
  return list;
}

export function toSlots(points, kinds) {
  const slots = new Map();
  for (const p of points) {
    const s = slots.get(p.at) ?? { id: `p${p.at.replace(':', '')}`, time: p.at, model: 'set', own: [], arrives: 0, values: {} };
    slots.set(p.at, s);
    if (p.for_s) { for (const id of Object.keys(p.values)) s.values[id + PULSE] = p.for_s; continue; }
    Object.assign(s.values, p.values); s.own.push(...Object.keys(p.values));
    if (p.ramp_min) s.arrives = p.ramp_min;
    for (const k of ['name', 'effect']) if (p[k]) s[k] = p[k];
  }
  return settle([...slots.values()], kinds);
}

export function toPoints(slots, { steady, pulsed }) {
  return [...slots].sort(byTime).flatMap((s) => {
    const values = Object.fromEntries(steady.filter((o) => s.own.includes(o.id)).map((o) => [o.id, s.values[o.id]])), ramp = steady.some((o) => o.id in values && o.type !== 'boolean') && s.arrives;
    const pulses = pulsed.map((o) => [o.id, s.values[o.id + PULSE]]).filter(([, n]) => n > 0);
    return [
      ...(Object.keys(values).length ? [{ at: s.time, values, ...(ramp && { ramp_min: ramp }), ...(s.name && { name: s.name }), ...(s.effect && { effect: s.effect }) }] : []),
      ...pulses.map(([id, n]) => ({ at: s.time, values: { [id]: true }, for_s: n }))
    ];
  });
}

// After an edit: what changed in a slot is now its own; a new slot owns everything it shows. `before` is what the editor was given.
export function adopt(slots, before, kinds) {
  const old = new Map(before.map((s) => [s.id, s])), gaps = new Map(pairs([...before].sort(byTime), kinds).map(({ s, gap }) => [s.id, gap]));
  const list = slots.map((s) => {
    const was = old.get(s.id), ids = kinds.steady.map((o) => o.id), v = s.values, same = was && ['fx', 'much', 'fast'].every((k) => v[k] === was.values[k]), { effect, ...rest } = s;
    return { ...rest, ...(same ? effect && { effect } : v.fx && { effect: { name: v.fx, intensity: Number(v.much), speed: Number(v.fast) } }), values: { ...v }, own: was ? ids.filter((id) => was.own.includes(id) || was.values[id] !== v[id]) : ids };
  }).sort(byTime);
  for (const { s, next, gap } of pairs(list, kinds)) {
    const was = old.get(s.id)?.values, then = old.get(next.id)?.values, moved = gaps.get(s.id) !== gap, all = was?.after === FULL || then?.before === FULL;
    const wish = s.values.after !== (was?.after ?? '0') ? s.values.after : next.values.before !== (then?.before ?? '0') ? next.values.before : all && moved ? FULL : then ? null : '0';
    if (wish !== null) next.arrives = wish === FULL ? Math.min(gap, LONGEST) : Number(wish); // FULL stays the whole slot when its edges move
  }
  return settle(list, kinds);
}
// Makes the timeline as long as the screen allows, `rest` being what stands around it, and longer only when its shortest slot
// could not be read.
export function fit(editor, times, rest) {
  const at = [...new Set(times.map(minutes))].sort((a, b) => a - b), least = Math.min(...at.map((x, i) => (at[(i + 1) % at.length] - x + 1440) % 1440 || 1440));
  editor.style.setProperty('--dr-track-length', `${Math.round(Math.max(280, Math.min(innerHeight - rest, 900), (1440 / least) * 14))}px`);
}
export const pulseKey = (id) => id + PULSE;

// The firmware stores ramps and holds, a profile stores arrivals. `names` gives the output behind each long channel name.
export function fromSteps(list, names) {
  const at = (s) => { const [h, m] = s.Time.split(':').map(Number), t = (h * 60 + m + Math.round(s.DeltaSeconds / 60)) % 1440; return `${String(Math.floor(t / 60)).padStart(2, '0')}:${String(t % 60).padStart(2, '0')}`; }, points = new Map(), keys = Object.entries(names);
  for (const s of list) {
    const flat = keys.every(([k]) => s.From[k] === s.To[k]), after = list.find((x) => x.Time.slice(0, 5) === at(s) && x.Effect)?.Effect;
    points.set(at(s), { at: at(s), values: Object.fromEntries(keys.map(([k, id]) => [id, s.To[k]])), ramp_min: flat ? 0 : Math.min(Math.round(s.DeltaSeconds / 60), 720), ...(after && { effect: after }) });
  }
  return [...points.values()].sort((a, b) => minutes(a.at) - minutes(b.at));
}
