// What the 3D habitat needs to know, from the fields of a device.
import { mix } from './light.mjs';

const on = (v) => v === true || Number(v) > 0;
// Flashes come in short groups, never faster than three a second.
function flash(t) { const slot = Math.floor(t / 5.3), k = Math.abs(Math.sin(slot * 91.7) * 4375.5) % 1, at = (t % 5.3) - 1 - k * 2.6; return k < 0.35 || at < 0 ? 0 : Math.exp(-at * 9) + (at > 0.42 ? 0.6 * Math.exp(-(at - 0.42) * 8) : 0); }

export function habitatState(outputs, v, { room = 0, flashes = false } = {}) {
  const lamps = outputs.filter((o) => o.role === 'light' || o.role === 'uv'), has = lamps.length > 0, fogger = (o) => /fog/.test(o.id), effect = v.effect ?? 'none';
  return {
    lamp: has, ...(has ? mix(lamps, v) : { rgb: [room, room * 0.95, room * 0.85], level: room, glow: 0 }), effect, 
    // A storm flashes only on devices that have lightning: some keepers leave it out on purpose.
    flash: effect === 'lightning' || (effect === 'storm' && flashes) ? flash(performance.now() / 1000) : 0,
    levels: Object.fromEntries(lamps.map((o) => [o.id, v[o.id] === true ? 1 : (Number(v[o.id]) || 0) / 100])),
    warm: outputs.some((o) => o.role === 'heater' && on(v[o.id])) ? 1 : 0,
    mist: outputs.some((o) => o.role === 'mister' && !fogger(o) && on(v[o.id])), fog: outputs.some((o) => o.role === 'mister' && fogger(o) && on(v[o.id]))
  };
}
