// check: validates profiles. describe: prints the descriptor served at GET /api/device.
import { readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import Ajv from 'ajv';

const schema = JSON.parse(readFileSync(new URL('../profile.schema.json', import.meta.url)));
const valid = new Ajv({ allErrors: true, allowUnionTypes: true }).compile(schema);

// Pins to avoid: flash, USB and strapping. Output pins also exclude the input-only ones.
const CHIPS = {
  esp32: { max: 39, avoid: [0, 1, 2, 3, 5, 6, 7, 8, 9, 10, 11, 12, 15, 20, 24, 28, 29, 30, 31], inputOnly: [34, 35, 36, 37, 38, 39] },
  esp32c3: { max: 21, avoid: [2, 8, 9, 11, 12, 13, 14, 15, 16, 17, 18, 19], inputOnly: [] },
  esp32s3: { max: 48, avoid: [0, 3, 19, 20, 22, 23, 24, 25, 26, 27, 28, 29, 30, 31, 32, 45, 46], inputOnly: [] }
};

export function check(p) {
  if (!valid(p)) return valid.errors.map((e) => `${e.instancePath || '/'} ${e.message}`);
  const err = [], { outputs, sensors = [], controls = [], protections = [], schedule, year = [] } = p;
  const out = new Map(outputs.map((o) => [o.id, o])), sens = new Map(sensors.map((s) => [s.id, s]));
  const chip = CHIPS[p.board.chip], used = new Map();

  const usePin = (pin, who, { output = false, shared = '' } = {}) => {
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

  for (const o of outputs) { usePin(o.pin, o.id, { output: true }); checkValue(o.id, o.safe, `${o.id}.safe`); }
  for (const s of sensors) {
    const i2c = s.sda !== undefined && s.scl !== undefined;
    if (i2c === (s.pin !== undefined)) err.push(`${s.id}: give either pin, or sda and scl`);
    if (s.pin !== undefined) usePin(s.pin, s.id);
    if (i2c) { usePin(s.sda, s.id, { output: true, shared: 'SDA' }); usePin(s.scl, s.id, { output: true, shared: 'SCL' }); }
    if (s.min >= s.max) err.push(`${s.id}: min must be below max`);
  }
  const driven = new Set();
  for (const c of controls) {
    if (!sens.has(c.sensor)) err.push(`${c.id}: unknown sensor "${c.sensor}"`);
    if (!out.has(c.output)) err.push(`${c.id}: unknown output "${c.output}"`);
    if (driven.has(c.output)) err.push(`${c.id}: "${c.output}" already has a control`);
    driven.add(c.output);
    if (out.get(c.output)?.type === 'pwm' && c.on_value === undefined) err.push(`${c.id}: a pwm output needs on_value`);
    if (!(c.limits.min <= c.low && c.low < c.high && c.high <= c.limits.max)) err.push(`${c.id}: expected limits.min <= low < high <= limits.max`);
  }
  for (const x of protections) {
    if (!sens.has(x.sensor)) err.push(`${x.id}: unknown sensor "${x.sensor}"`);
    if (x.above !== undefined ? x.clear >= x.above : x.clear <= x.below) err.push(`${x.id}: clear must be on the safe side of the limit`);
    for (const [id, v] of Object.entries(x.force)) checkValue(id, v, x.id);
  }
  for (const o of outputs.filter((o) => o.role === 'heater')) {
    if (o.safe) err.push(`${o.id}: a heater must be off when safe`);
    if (!protections.some((x) => x.above !== undefined && !x.force[o.id] && o.id in x.force)) err.push(`${o.id}: a heater needs a protection that turns it off`);
  }
  const times = new Set();
  for (const pt of schedule?.points ?? []) {
    if (times.has(pt.at)) err.push(`schedule: two points at ${pt.at}`);
    times.add(pt.at);
    for (const [id, v] of Object.entries(pt.values)) {
      checkValue(id, v, `schedule ${pt.at}`);
      if (driven.has(id)) err.push(`schedule ${pt.at}: "${id}" is driven by a control`);
    }
  }
  if (year.length && !schedule) err.push('year: needs a schedule');
  if (new Set(year.map((y) => y.on)).size !== year.length) err.push('year: repeated date');

  const ids = describe(p).fields.map((f) => f.id);
  for (const id of new Set(ids.filter((x, i) => ids.indexOf(x) !== i))) err.push(`field id "${id}" is not unique`);
  return err;
}

export function describe(p) {
  const pct = { unit: '%', min: 0, max: 100 }, { sensors = [], controls = [], protections = [] } = p;
  const unitOf = (id) => sensors.find((s) => s.id === id)?.unit;
  const fields = [
    { id: 'mode', label: 'Mode', type: 'enum', access: 'rw', role: 'mode', options: ['auto', 'manual', 'off'] },
    ...(p.outputs.some((o) => o.role === 'light') ? [{ id: 'intensity', label: 'Intensity', type: 'number', access: 'rw', role: 'intensity', ...pct, step: 1 }] : []),
    ...p.outputs.map((o) => ({ id: o.id, label: o.label, type: o.type === 'relay' ? 'boolean' : 'number', access: 'rw', role: o.role, ...(o.type === 'pwm' && { ...pct, step: 0.1 }) })),
    ...sensors.map((s) => ({ id: s.id, label: s.label, type: 'number', access: 'r', role: s.role, unit: s.unit, min: s.min, max: s.max })),
    ...controls.flatMap((c) => ['low', 'high'].map((k) => ({ id: `${c.id}_${k}`, label: `${c.label}, ${k}`, type: 'number', access: 'rw', role: 'threshold', unit: unitOf(c.sensor), ...c.limits, step: 0.1 }))),
    ...protections.map((x) => ({ id: `${x.id}_fault`, label: x.label, type: 'boolean', access: 'r', role: 'fault' })),
    { id: 'rssi', label: 'Wi-Fi signal', type: 'number', access: 'r', role: 'signal', unit: 'dBm' },
    { id: 'uptime', label: 'Uptime', type: 'number', access: 'r', role: 'duration', unit: 's' }
  ];
  return { heliarch: p.heliarch, id: p.id, name: p.name, kind: p.kind, fw: '0.0.0', fields };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const [cmd, ...files] = process.argv.slice(2);
  if (!['check', 'describe'].includes(cmd) || !files.length) { console.error('usage: heliarch.mjs check|describe <profile.json>...'); process.exit(2); }
  for (const f of files) {
    let p, err;
    try { p = JSON.parse(readFileSync(f)); err = check(p); } catch (e) { err = [e.message]; }
    if (err.length) { console.error(`${f}\n  ${err.join('\n  ')}`); process.exitCode = 1; }
    else console.log(cmd === 'check' ? `${f}: ok, ${describe(p).fields.length} fields` : JSON.stringify(describe(p), null, 2));
  }
}
