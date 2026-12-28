// Step 1. A profile as it was written becomes the full one: every light an output, every default filled in, every label a GPIO.
import data from '../boards.json' with { type: 'json' };
import { can } from './ble.mjs';

// boards.json. avoid: flash, USB and strapping pins. adc: ADC1 only, because ADC2 does not work reliably with Wi-Fi on.
// pwm: LEDC channels, or a sensible number of software ones on esp8266, where 17 stands for A0.
export const { chips: CHIPS, boards: BOARDS } = data;

// The short way to describe a light: a pin and a colour for each channel. Everything else has a sensible value, and the day
// can be left out, to be drawn in the app.
export const COLOURS = { red: 625, orange: 605, amber: 590, green: 525, cyan: 500, blue: 465, 'royal blue': 450, violet: 420, 'warm white': '3000K', white: '6500K', 'cold white': '10000K' };
export const CYCLES = [{ id: 'acclimation', label: 'Acclimation', steps: [{ days: 28, from: 50, to: 100 }] }, { id: 'blackout', label: 'Algae blackout', steps: [{ days: 3, from: 0, to: 0 }, { days: 7, from: 30, to: 100 }] }];
// What the lights share, said once in `lamp`. A light may still say otherwise, where the firmware can do it.
const SHARED = ['freq_hz', 'gamma', 'max_duty'], isLight = (o) => o.role === 'light', pick = (o, keys) => Object.fromEntries(keys.filter((k) => o?.[k] !== undefined).map((k) => [k, o[k]]));
// The older ways to say the same thing: `relay` on its own, and what the lights share repeated on each of them.
export function tidy({ relay, ...p }) {
  const list = p.channels ? 'channels' : 'outputs', mine = (o) => list === 'channels' || isLight(o), lights = (p[list] ?? []).filter(mine), same = SHARED.filter((k) => lights.length && lights[0][k] !== undefined && lights.every((o) => o[k] === lights[0][k]));
  if (!relay && !same.length) return p;
  return { ...p, lamp: { ...p.lamp, ...pick(lights[0], same), ...(relay && { relay }) }, ...(same.length && { [list]: p[list].map((o) => (mine(o) ? Object.fromEntries(Object.entries(o).filter(([k]) => !same.includes(k))) : o)) }) };
}
export function expand(source) {
  if (!source || typeof source !== 'object') return source;
  const p = channelsToOutputs(source.relay ? tidy(source) : source), shared = pick(p.lamp, SHARED);
  return Object.keys(shared).length && Array.isArray(p.outputs) ? { ...p, outputs: p.outputs.map((o) => (isLight(o) ? { ...shared, ...o } : o)) } : p;
}
function channelsToOutputs(p) {
  if (!Array.isArray(p.channels)) return p;
  const { channels, outputs = [], ...rest } = p, taken = new Set(outputs.map((o) => o.id));
  const lights = channels.map(({ pin, color, name, ...more }) => {
    const text = String(color), light = COLOURS[text] ?? text, kelvin = /^\d+K$/.test(light), label = name ?? text[0].toUpperCase() + text.slice(1);
    const base = (name ?? (/^\d/.test(text) ? `${kelvin ? 'white' : 'light'}_${text}` : text)).toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^[^a-z]+|_+$/g, '') || 'light';
    let id = base; for (let i = 2; taken.has(id); i++) id = `${base}_${i}`;
    taken.add(id);
    return { id, label, type: 'pwm', role: 'light', pin, safe: 0, [kelvin ? 'cct_k' : 'peak_nm']: parseInt(light, 10), ...more };
  });
  const all = (v) => Object.fromEntries(lights.map((o) => [o.id, v]));
  return {
    schedule: { points: [{ at: '10:00', name: 'Sunrise', values: all(10), ramp_min: 30 }, { at: '12:00', name: 'Daylight', values: all(50), ramp_min: 120 }, { at: '18:00', name: 'Afternoon', values: all(50) }, { at: '20:00', name: 'Sunset', values: all(10), ramp_min: 120 }, { at: '21:00', name: 'Night', values: all(0), ramp_min: 45 }] },
    ...(can(p, 'effects') && { effects: ['clouds', 'rain', 'lightning', 'storm', 'ripple', 'fog'] }),
    cycles: CYCLES,
    ...rest, outputs: [...lights, ...outputs]
  };
}

// Fills in the chip and turns the labels printed on the board into GPIO numbers.
export function resolve(source) {
  const p = expand(source);
  const board = BOARDS[p.board?.model];
  if (!board) return p;
  const gpio = (x) => Object.fromEntries(Object.entries(x).map(([k, v]) => [k, ['pin', 'sda', 'scl', 'oe', 'led'].includes(k) ? board.labels?.[v] ?? v : v]));
  const q = { ...p, board: gpio({ chip: board.chip, ...p.board }) };
  for (const k of ['expanders', 'outputs', 'sensors', 'watch', 'buttons']) if (p[k]) q[k] = p[k].map(gpio);
  if (p.lamp?.relay) q.lamp = { ...p.lamp, relay: gpio(p.lamp.relay) };
  return q;
}
