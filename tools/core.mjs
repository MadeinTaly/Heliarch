// Shared by the command line and the playground.
import Ajv from 'ajv';
import schema from '../profile.schema.json' with { type: 'json' };
import data from '../boards.json' with { type: 'json' };

const ajv = new Ajv({ allErrors: true, allowUnionTypes: true }), valid = ajv.compile(schema), drawn = ajv.compile(schema.properties.tank);
const reasons = (v) => v.errors.map((e) => `${e.instancePath || '/'} ${e.message}`);
export const checkTank = (tank) => (drawn(tank) ? [] : reasons(drawn));

// boards.json. avoid: flash, USB and strapping pins. adc: ADC1 only, because ADC2 does not work reliably with Wi-Fi on.
// pwm: LEDC channels, or a sensible number of software ones on esp8266, where 17 stands for A0.
export const { chips: CHIPS, boards: BOARDS } = data;

// Minutes between two points of a day. Closer ones cannot be read or touched on a timeline: a fast change is a ramp, a short one a pulse.
export const GAP = 30;

// The short way to describe a light: a pin and a colour for each channel. Everything else has a sensible value, and the day
// can be left out, to be drawn in the app.
export const COLOURS = { red: 625, orange: 605, amber: 590, green: 525, cyan: 500, blue: 465, 'royal blue': 450, violet: 420, 'warm white': '3000K', white: '6500K', 'cold white': '10000K' };
export function expand(p) {
  if (!Array.isArray(p?.channels)) return p;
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
    effects: ['clouds', 'rain', 'lightning', 'storm', 'ripple', 'fog'],
    cycles: [{ id: 'acclimation', label: 'Acclimation', steps: [{ days: 28, from: 50, to: 100 }] }, { id: 'blackout', label: 'Algae blackout', steps: [{ days: 3, from: 0, to: 0 }, { days: 7, from: 30, to: 100 }] }],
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
  if (p.relay) q.relay = gpio(p.relay);
  return q;
}

export function check(profile) {
  for (const x of profile?.channels ? [profile, expand(profile)] : [profile]) if (!valid(x)) return reasons(valid);
  const p = resolve(profile), board = BOARDS[p.board.model];
  const err = [], { outputs = [], expanders = [], sensors = [], controls = [], protections = [], schedule, presets = [], effects, moon, year = [] } = p;
  const out = new Map(outputs.map((o) => [o.id, o])), sens = new Map(sensors.map((s) => [s.id, s]));
  const chip = CHIPS[p.board.chip], used = new Map();
  if (board && board.chip !== p.board.chip) err.push(`board: ${p.board.model} has an ${board.chip}`);

  const usePin = (pin, who, { output = false, shared = '' } = {}) => {
    if (typeof pin === 'string') return err.push(`${who}: no pin labelled ${pin}${board ? ` on ${p.board.model}` : ', labels need board.model'}`);
    if (board && !board.pins.includes(pin)) err.push(`${who}: GPIO${pin} is not available on ${p.board.model}`);
    if (pin > chip.max || chip.avoid.includes(pin)) err.push(`${who}: GPIO${pin} is not safe to use on ${p.board.chip}`);
    if (output && chip.inputOnly.includes(pin)) err.push(`${who}: GPIO${pin} is input only`);
    if (used.has(pin) && !(shared && used.get(pin) === shared)) err.push(`${who}: GPIO${pin} is already used`);
    used.set(pin, shared || who);
  };
  const checkValue = (id, v, who) => {
    const o = out.get(id);
    if (!o) return err.push(`${who}: unknown output "${id}"`);
    const ok = o.type === 'relay' ? typeof v === 'boolean' : typeof v === 'number' && v >= 0 && v <= 100;
    if (!ok) err.push(`${who}: "${id}" needs ${o.type === 'relay' ? 'true or false' : 'a number from 0 to 100'}`);
  };

  const is8266 = p.board.chip === 'esp8266', analog = ['adc', 'ntc'];
  const exp = new Map(expanders.map((x) => [x.id, x])), channels = new Set();
  for (const x of expanders) {
    usePin(x.sda, x.id, { output: true, shared: 'SDA' });
    usePin(x.scl, x.id, { output: true, shared: 'SCL' });
    usePin(x.oe, x.id, { output: true });
    if ([...expanders.filter((y) => y !== x), ...sensors].some((y) => y.address && Number(y.address) === Number(x.address))) err.push(`${x.id}: address ${x.address} is already used`);
  }
  for (const o of outputs) {
    checkValue(o.id, o.safe, `${o.id}.safe`);
    if (o.pin !== undefined) {
      usePin(o.pin, o.id, { output: true });
      // GPIO16 is high while an esp8266 boots.
      if (is8266 && o.pin === 16 && !(o.type === 'relay' && o.active_low)) err.push(`${o.id}: GPIO16 on esp8266 only suits an active_low relay`);
      continue;
    }
    if (o.driver) {
      usePin(o.sda, o.id, { output: true, shared: 'SDA' });
      usePin(o.scl, o.id, { output: true, shared: 'SCL' });
      continue;
    }
    if (!exp.has(o.expander)) err.push(`${o.id}: unknown expander "${o.expander}"`);
    const ch = `${o.expander}/${o.channel}`;
    if (channels.has(ch)) err.push(`${o.id}: channel ${ch} is already used`);
    channels.add(ch);
    // OE is the only thing that stops an expander when the ESP32 crashes, and it can only pull outputs low.
    if (o.safe || o.active_low) err.push(`${o.id}: an expander output must be off when safe and active high`);
    if (o.freq_hz) err.push(`${o.id}: freq_hz needs a pin, an expander has one frequency for all channels`);
  }
  const pwmPins = outputs.filter((o) => o.type === 'pwm' && o.pin !== undefined).length;
  if (pwmPins > chip.pwm) err.push(`outputs: ${pwmPins} pwm pins, ${p.board.chip} has ${chip.pwm} channels; use an expander`);
  for (const s of sensors) {
    const i2c = s.sda !== undefined && s.scl !== undefined;
    if (i2c === (s.pin !== undefined)) err.push(`${s.id}: give either pin, or sda and scl`);
    if (s.pin !== undefined) usePin(s.pin, s.id, { shared: s.driver === 'ds18b20' && s.rom ? '1-Wire' : '' });
    if (analog.includes(s.driver) && !(s.pin >= chip.adc[0] && s.pin <= chip.adc[1])) err.push(`${s.id}: an analog sensor needs ${is8266 ? 'A0' : `GPIO${chip.adc[0]} to GPIO${chip.adc[1]}`} on ${p.board.chip}`);
    if (is8266 && ((s.pin === 17 && !analog.includes(s.driver)) || s.pin === 16 || s.sda === 16 || s.scl === 16)) err.push(`${s.id}: GPIO${s.pin ?? 16} on esp8266 does not suit this sensor`);
    if (i2c) { usePin(s.sda, s.id, { output: true, shared: 'SDA' }); usePin(s.scl, s.id, { output: true, shared: 'SCL' }); }
    if (s.min >= s.max) err.push(`${s.id}: min must be below max`);
  }
  // Watched pins are never driven, so strapping pins are fine here.
  for (const w of p.watch ?? []) if (used.has(w.pin)) err.push(`watch: GPIO${w.pin} is already used`);
  for (const b of p.buttons ?? []) {
    if (typeof b.pin === 'string') err.push(`buttons: no pin labelled ${b.pin}`);
    else if (board && !board.pins.includes(b.pin)) err.push(`buttons: GPIO${b.pin} is not available on ${p.board.model}`);
    if (used.has(b.pin)) err.push(`buttons: GPIO${b.pin} is already used`);
    used.set(b.pin, 'buttons');
  }
  // Strapping pins are fine: a board that wires its relay to one is made for it.
  if (p.relay) {
    const { pin } = p.relay;
    if (typeof pin === 'string') err.push(`relay: no pin labelled ${pin}`);
    else if (board && !board.pins.includes(pin)) err.push(`relay: GPIO${pin} is not available on ${p.board.model}`);
    if (chip.inputOnly.includes(pin)) err.push(`relay: GPIO${pin} is input only`);
    if (used.has(pin)) err.push(`relay: GPIO${pin} is already used`);
    used.set(pin, 'relay');
  }
  if (p.board.led !== undefined && used.has(p.board.led)) err.push(`board.led: GPIO${p.board.led} is already used`);
  if (p.cooling && !(sens.has(p.cooling.sensor) && out.has(p.cooling.output))) err.push('cooling: unknown sensor or output');
  const roms = sensors.map((s) => s.rom).filter(Boolean);
  if (new Set(roms).size !== roms.length) err.push('sensors: repeated rom');
  const driven = new Set();
  for (const c of controls) {
    if (!sens.has(c.sensor)) err.push(`${c.id}: unknown sensor "${c.sensor}"`);
    if (!out.has(c.output)) err.push(`${c.id}: unknown output "${c.output}"`);
    if (driven.has(c.output)) err.push(`${c.id}: "${c.output}" already has a control`);
    driven.add(c.output);
    if (out.get(c.output)?.type === 'pwm' && c.on_value === undefined) err.push(`${c.id}: a pwm output needs on_value`);
    if (!(c.limits.min <= c.low && c.low < c.high && c.high <= c.limits.max)) err.push(`${c.id}: expected limits.min <= low < high <= limits.max`);
    if (c.night?.from === c.night?.to && c.night) err.push(`${c.id}: night starts and ends at the same time`);
    if (c.night?.low !== undefined && !(c.limits.min <= c.night.low && c.night.low < c.night.high && c.night.high <= c.limits.max)) err.push(`${c.id}: night thresholds must be ordered and inside limits`);
  }
  for (const x of protections) {
    if (!sens.has(x.sensor)) err.push(`${x.id}: unknown sensor "${x.sensor}"`);
    if (x.above !== undefined ? x.clear >= x.above : x.clear <= x.below) err.push(`${x.id}: clear must be on the safe side of the limit`);
    for (const [id, v] of Object.entries(x.force)) checkValue(id, v, x.id);
  }
  for (const o of outputs.filter((o) => o.role === 'heater')) {
    if (o.safe) err.push(`${o.id}: a heater must be off when safe`);
    if (!protections.some((x) => x.above !== undefined && x.on_stale && !x.force[o.id] && o.id in x.force)) err.push(`${o.id}: a heater needs a protection with on_stale that turns it off`);
    if (!o.cutoff) err.push(`${o.id}: name in cutoff the independent device that stops this heater`);
  }
  const checkPoints = (points, who, lightsOnly) => {
    const times = new Set(), clock = [...new Set(points.map((x) => x.at))].sort(), minute = (at) => Number(at.slice(0, 2)) * 60 + Number(at.slice(3));
    clock.forEach((at, i) => { const next = clock[(i + 1) % clock.length], gap = (minute(next) - minute(at) + 1440) % 1440; if (clock.length > 1 && gap < GAP) err.push(`${who}: ${at} and ${next} are less than ${GAP} minutes apart; use one point with ramp_min, or for_s for a pulse`); });
    for (const pt of points) {
      const at = `${who} ${pt.at}`;
      if (pt.effect && pt.effect.name !== 'moon' && !effects?.includes(pt.effect.name)) err.push(`${at}: effect "${pt.effect.name}" is not among the effects`);
      for (const [id, v] of Object.entries(pt.values)) {
        if (times.has(`${pt.at} ${id}`)) err.push(`${who}: two points at ${pt.at} for "${id}"`);
        times.add(`${pt.at} ${id}`);
        checkValue(id, v, at);
        if (driven.has(id)) err.push(`${at}: "${id}" is driven by a control`);
        if (lightsOnly && !isLight(id)) err.push(`${at}: "${id}" is not a light`);
        if (pt.for_s && v !== true) err.push(`${at}: for_s only works with relays set to true`);
        if (pt.for_s > out.get(id)?.max_on_s) err.push(`${at}: for_s is above max_on_s of "${id}"`);
      }
    }
  };
  const isLight = (id) => out.get(id)?.role === 'light', hasLight = outputs.some((o) => o.role === 'light');
  checkPoints(schedule?.points ?? [], 'schedule');
  for (const x of presets) checkPoints(x.points, `preset ${x.id}`, true);
  for (const [name, list] of [['presets', presets], ['cycles', p.cycles ?? []]]) {
    const names = ['none', 'custom', 'default', ...list.map((x) => x.id)];
    if (new Set(names).size !== names.length) err.push(`${name}: repeated or reserved id`);
    if (list.length && !(hasLight && schedule)) err.push(`${name}: need a light and a schedule`);
  }
  if (effects && !outputs.some((o) => o.role === 'light' && o.type === 'pwm')) err.push('effects: need a pwm light');
  for (const [id, v] of Object.entries(moon?.values ?? {})) {
    checkValue(id, v, 'moon');
    if (!isLight(id)) err.push(`moon: "${id}" is not a light`);
  }
  if (year.length && !schedule) err.push('year: needs a schedule');
  if (new Set(year.map((y) => y.on)).size !== year.length) err.push('year: repeated date');

  const ids = describe(p).fields.map((f) => f.id);
  for (const id of new Set(ids.filter((x, i) => ids.indexOf(x) !== i))) err.push(`field id "${id}" is not unique`);
  return err;
}

export function describe(source) {
  const p = expand(source), pct = { unit: '%', min: 0, max: 100 }, { outputs = [], sensors = [], controls = [], protections = [], presets = [], effects, cycles = [] } = p;
  const unitOf = (id) => sensors.find((s) => s.id === id)?.unit;
  const select = (id, label, options) => ({ id, label, type: 'enum', access: 'rw', role: id, options });
  const fields = [
    ...(outputs.length ? [select('mode', 'Mode', ['auto', 'manual', 'off'])] : []),
    ...(outputs.some((o) => o.role === 'light') ? [{ id: 'intensity', label: 'Intensity', type: 'number', access: 'rw', role: 'intensity', ...pct, step: 1 }] : []),
    ...(presets.length ? [select('preset', 'Preset', ['default', ...presets.map((x) => x.id), 'custom'])] : []),
    ...(effects ? [select('effect', 'Effect', ['none', ...effects])] : []),
    ...(cycles.length ? [select('cycle', 'Cycle', ['none', ...cycles.map((x) => x.id)])] : []),
    ...outputs.map((o) => ({ id: o.id, label: o.label, type: o.type === 'relay' ? 'boolean' : 'number', access: 'rw', role: o.role, ...(o.type === 'pwm' && { ...pct, step: 0.1 }), ...Object.fromEntries(['peak_nm', 'cct_k', 'max_w'].filter((k) => o[k]).map((k) => [k, o[k]])) })),
    ...sensors.map((s) => ({ id: s.id, label: s.label, type: 'number', access: 'r', role: s.role, unit: s.unit, min: s.min, max: s.max })),
    ...controls.flatMap((c) => ['low', 'high'].map((k) => ({ id: `${c.id}_${k}`, label: `${c.label}, ${k}`, type: 'number', access: 'rw', role: 'threshold', unit: unitOf(c.sensor), ...c.limits, step: 0.1 }))),
    ...controls.filter((c) => c.night?.low !== undefined).flatMap((c) => ['low', 'high'].map((k) => ({ id: `${c.id}_night_${k}`, label: `${c.label}, night ${k}`, type: 'number', access: 'rw', role: 'threshold', unit: unitOf(c.sensor), ...c.limits, step: 0.1 }))),
    ...protections.map((x) => ({ id: `${x.id}_fault`, label: x.label, type: 'boolean', access: 'r', role: 'fault' })),
    ...(outputs.some((o) => o.max_w) ? [{ id: 'est_power', label: 'Estimated power', type: 'number', access: 'r', role: 'power', unit: 'W' }] : []),
    { id: 'rssi', label: 'Wi-Fi signal', type: 'number', access: 'r', role: 'signal', unit: 'dBm' },
    { id: 'uptime', label: 'Uptime', type: 'number', access: 'r', role: 'duration', unit: 's' }
  ];
  return { heliarch: p.heliarch, id: p.id, name: p.name, nickname: p.nickname ?? '', kind: p.kind, theme: p.theme ?? '', ...(p.tank && { tank: p.tank }), ...(p.habitat && { habitat: p.habitat }), fw: '0.0.0', fields };
}
