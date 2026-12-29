// Step 2. What is wrong with a profile, in words: first the schema, then what a schema cannot say. An empty list means it is fine.
import Ajv from 'ajv';
import schema from '../profile.schema.json' with { type: 'json' };
import { describe } from './describe.mjs';
import { BLE, bleList, can } from './ble.mjs';
import { BOARDS, CHIPS, expand, resolve } from './read.mjs';

const ajv = new Ajv({ allErrors: true, allowUnionTypes: true }), valid = ajv.compile(schema), drawn = ajv.compile(schema.properties.tank);
const reasons = (v) => v.errors.map((e) => `${e.instancePath || '/'} ${e.message}`);
export const checkTank = (tank) => (drawn(tank) ? [] : reasons(drawn));

// Minutes between two points of a day. Closer ones cannot be read or touched on a timeline: a fast change is a ramp, a short one a pulse.
export const GAP = 30;

export function check(profile) {
  // First as it was written, then in full: a short form can hide a mistake that only shows once it is spelled out.
  for (const read of [(x) => x, expand]) if (!valid(read(profile))) return reasons(valid);
  if (profile.relay && profile.lamp?.relay) return ['relay is written twice: keep the one in lamp'];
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
  // A lamp over Bluetooth: no pins, and nothing that needs them moves its light.
  if (p.ble_gateway) {
    const { device } = p.ble_gateway, known = BLE[device].channels, told = outputs.filter((o) => o.ble !== undefined).flatMap(bleList);
    if (['esp8266', 'esp32s2'].includes(p.board.chip)) err.push(`board: ${p.board.chip} has no Bluetooth, the gateway needs it`);
    if (outputs.some((o) => o.ble === undefined || o.role !== 'light' || o.type !== 'pwm' || o.safe)) err.push('outputs: through the gateway every output is a light of the lamp, with ble instead of pin, off when safe');
    for (const c of told) if (!Object.hasOwn(known, c)) err.push(`ble: ${device} has no "${c}", use ${Object.keys(known).join(', ')}`);
    if (new Set(told).size !== told.length) err.push('ble: the same colour is in two channels');
    if (p.lamp || outputs.some((o) => ['freq_hz', 'gamma', 'max_duty', 'min_duty'].some((k) => o[k] !== undefined))) err.push('lamp: a lamp over Bluetooth has its own LED drivers, leave out frequency, curve and relay');
    if (effects?.length && !can(p, 'effects')) err.push(`effects: ${device} cannot do them, leave them out`);
  } else if (outputs.some((o) => o.ble !== undefined)) err.push('ble: say which lamp, in ble_gateway.device');
  for (const o of outputs) {
    checkValue(o.id, o.safe, `${o.id}.safe`);
    if (o.ble !== undefined) continue;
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
  for (const o of outputs) if (o.min_duty >= (o.max_duty ?? 100)) err.push(`${o.id}: min_duty must be below max_duty`);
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
  if (p.lamp?.relay) {
    const { pin } = p.lamp.relay;
    if (typeof pin === 'string') err.push(`lamp.relay: no pin labelled ${pin}`);
    else if (board && !board.pins.includes(pin)) err.push(`lamp.relay: GPIO${pin} is not available on ${p.board.model}`);
    if (chip.inputOnly.includes(pin)) err.push(`lamp.relay: GPIO${pin} is input only`);
    if (used.has(pin)) err.push(`lamp.relay: GPIO${pin} is already used`);
    used.set(pin, 'relay');
  }
  if (p.lamp && !outputs.some((o) => o.role === 'light')) err.push('lamp: needs a light');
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
  for (const [id, v] of Object.entries(typeof p.features?.photo === 'object' ? p.features.photo : {})) {
    checkValue(id, v, 'features.photo');
    if (!isLight(id)) err.push(`features.photo: "${id}" is not a light`);
  }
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
