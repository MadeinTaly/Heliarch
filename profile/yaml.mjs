// The profile as a file: a device exports what it is doing now, and takes a whole new configuration from a YAML.
import { Document, parse, visit } from 'yaml';
import zones from '../lamp-ui/src/services/timezone.js';
import { check, checkTank } from './check.mjs';
import { compile } from './compile.mjs';
import { resolve, tidy } from './read.mjs';

const at = (x) => Number(x.at.slice(0, 2)) * 60 + Number(x.at.slice(3)), byTime = (a, b) => at(a) - at(b);

// The slots of the lamp's day editor. In a profile the ramp belongs to the point it reaches, in the editor to the slot it leaves.
export function lampSlots(points, keys) {
  const list = [...points].sort(byTime);
  return list.map((x, i) => {
    const out = list[(i + 1) % list.length].ramp_min ?? 0, { name, intensity = 50, speed = 50 } = x.effect ?? {};
    const color = { ...Object.fromEntries(Object.entries(keys).map(([k, id]) => [k, x.values[id]])), F: out > 0, T: out > 0, I: 0, O: out, ...(name && { X: name, XI: intensity, XS: speed }) };
    return { time: x.at, modelId: 'custom', color, ...(x.name && { label: x.name }) };
  });
}

// text -> { errors } or { profile, body }: what POST /api/profile takes. Passwords travel apart and are never read back.
export function fromYaml(text, { runs = true } = {}) {
  let source, errors;
  try { source = parse(text, { maxAliasCount: 20 }); errors = check(source); } catch (e) { return { errors: [e.message.split('\n')[0]] }; }
  if (errors.length) return { errors };
  const { firmware: { wifi, password, ...firmware } = {}, ...rest } = source, profile = { ...rest, ...(Object.keys(firmware).length && { firmware }) };
  if (!runs) return { errors, profile };
  const { err, config, secrets } = compile(source);
  if (err.length) return { errors: err };
  // A profile that does not name its time zone takes the one of who imports it: in UTC the day would be hours off.
  if (!firmware.timezone) { try { config.tz_name = Intl.DateTimeFormat().resolvedOptions().timeZone; config.tz = zones.posixTz(config.tz_name); } catch { Object.assign(config, { tz: 'UTC0', tz_name: 'UTC' }); } }
  const whole = resolve(source), keys = Object.fromEntries(whole.outputs.filter((o) => o.role === 'light').map((o) => [o.key ?? o.id, o.id]));
  const days = { days: (source.presets ?? []).map((x) => ({ id: x.id, name: x.label, fasce: lampSlots(x.points, keys).map(({ label = '', ...s }) => ({ label, ...s })) })), reel: { selection: lampSlots(whole.schedule.points, keys) } };
  return { errors, profile, body: { config, profile, days, ...(Object.keys(secrets).length && { secrets }) } };
}

// The day alone: a file with only these keys goes over the configuration a device has. What it does not name stays as it is.
export const DAY = ['schedule', 'presets', 'effects', 'moon', 'year', 'cycles'];
export const isDay = (source) => { const keys = Object.keys(source ?? {}); return keys.length > 0 && typeof source === 'object' && keys.every((k) => DAY.includes(k)); };
export const dayOf = (profile) => Object.fromEntries(DAY.filter((k) => profile[k] !== undefined).map((k) => [k, profile[k]]));
// text of a day + profile of the device -> text of the whole; any other text comes back as it is.
export function overDay(text, profile) {
  let source; try { source = parse(text, { maxAliasCount: 20 }); } catch { return text; }
  return isDay(source) ? toYaml({ ...profile, ...source }) : text;
}

// The drawing alone, from a file that holds only `tank` or from a whole profile.
export function readTank(text) {
  let tank; try { tank = parse(text)?.tank; } catch (e) { return { errors: [e.message] }; }
  if (!tank) return { errors: ['tank: missing'] };
  const errors = checkTank(tank);
  return errors.length || new TextEncoder().encode(JSON.stringify(tank)).length <= 6144 ? { errors, tank } : { errors: ['tank: larger than 6 KB'] };
}

// Every exported file reads in the same order: who it is, how it looks, what is wired, what it does, how it connects.
export const ORDER = ['$schema', 'heliarch', 'id', 'name', 'nickname', 'kind', 'habitat', 'tank', 'theme', 'board', 'ble_gateway', 'channels', 'outputs', 'lamp', 'expanders', 'sensors', 'cooling', 'controls', 'protections', 'buttons', 'watch', 'schedule', 'presets', 'features', 'effects', 'moon', 'year', 'cycles', 'firmware'];

// One line for each output, sensor and point, as in the example profiles.
export function toYaml(source) {
  const profile = Object.fromEntries(Object.entries(tidy(source)).sort(([a], [b]) => ORDER.indexOf(a) - ORDER.indexOf(b))), doc = new Document(profile);
  doc.commentBefore = isDay(profile) ? ' The day alone, exported by the device. Import it on any lamp with channels of the same names: pins and network stay as they are.' : ' yaml-language-server: $schema=https://raw.githubusercontent.com/MadeinTaly/Heliarch/main/profile.schema.json\n Exported by the device. Wi-Fi and passwords are left out.';
  const inline = (...path) => { const list = doc.getIn(path); for (const x of list?.items ?? []) (x.value ?? x).flow = true; };
  for (const k of ['channels', 'buttons', 'outputs', 'sensors', 'controls', 'protections', 'year', 'cycles', 'expanders', 'watch']) inline(k);
  for (const k of ['board', 'ble_gateway', 'lamp', 'cooling', 'moon', 'effects']) { const x = doc.get(k); if (x) x.flow = true; }
  inline('tank', 'decor'); inline('tank', 'fish'); const soil = doc.getIn(['tank', 'ground']); if (soil) soil.flow = true;
  inline('schedule', 'points'); (profile.presets ?? []).forEach((_, i) => inline('presets', i, 'points'));
  // Older YAML readers take a bare 10:00 for a number.
  visit(doc, { Pair: (_, x) => { if (['at', 'on', 'from', 'to'].includes(x.key?.value) && typeof x.value?.value === 'string') x.value.type = 'QUOTE_DOUBLE'; } });
  return doc.toString({ lineWidth: 0 });
}
