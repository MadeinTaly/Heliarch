// The descriptor of a device, served at GET /api/device: what it is and every field it exposes.
import { BLE } from './ble.mjs';
import { expand } from './read.mjs';

export function describe(source) {
  const p = expand(source), pct = { unit: '%', min: 0, max: 100 }, { outputs = [], sensors = [], controls = [], protections = [], presets = [], features = {} } = p;
  const effects = features.effects === false ? undefined : p.effects, cycles = features.cycles === false ? [] : p.cycles ?? [];
  const unitOf = (id) => sensors.find((s) => s.id === id)?.unit;
  const select = (id, label, options) => ({ id, label, type: 'enum', access: 'rw', role: id, options });
  const fields = [
    ...(outputs.length ? [select('mode', 'Mode', ['auto', 'manual', 'off'])] : []),
    ...(outputs.some((o) => o.role === 'light') ? [{ id: 'intensity', label: 'Intensity', type: 'number', access: 'rw', role: 'intensity', ...pct, step: 1 }] : []),
    ...(presets.length ? [select('preset', 'Preset', ['default', ...presets.map((x) => x.id), 'custom'])] : []),
    ...(effects?.length ? [select('effect', 'Effect', ['none', ...effects])] : []),
    ...(cycles.length ? [select('cycle', 'Cycle', ['none', ...cycles.map((x) => x.id)])] : []),
    ...outputs.map((o) => ({ id: o.id, label: o.label, type: o.type === 'relay' ? 'boolean' : 'number', access: 'rw', role: o.role, ...(o.type === 'pwm' && { ...pct, step: features.slider_step ?? 0.1 }), ...Object.fromEntries(['peak_nm', 'cct_k', 'max_w'].filter((k) => o[k]).map((k) => [k, o[k]])) })),
    ...sensors.map((s) => ({ id: s.id, label: s.label, type: 'number', access: 'r', role: s.role, unit: s.unit, min: s.min, max: s.max })),
    ...controls.flatMap((c) => ['low', 'high'].map((k) => ({ id: `${c.id}_${k}`, label: `${c.label}, ${k}`, type: 'number', access: 'rw', role: 'threshold', unit: unitOf(c.sensor), ...c.limits, step: 0.1 }))),
    ...controls.filter((c) => c.night?.low !== undefined).flatMap((c) => ['low', 'high'].map((k) => ({ id: `${c.id}_night_${k}`, label: `${c.label}, night ${k}`, type: 'number', access: 'rw', role: 'threshold', unit: unitOf(c.sensor), ...c.limits, step: 0.1 }))),
    ...protections.map((x) => ({ id: `${x.id}_fault`, label: x.label, type: 'boolean', access: 'r', role: 'fault' })),
    ...(p.ble_gateway ? [{ id: 'ble_fault', label: 'Lamp not reachable over Bluetooth', type: 'boolean', access: 'r', role: 'fault' }] : []),
    ...(outputs.some((o) => o.max_w) ? [{ id: 'est_power', label: 'Estimated power', type: 'number', access: 'r', role: 'power', unit: 'W' }] : []),
    { id: 'rssi', label: 'Wi-Fi signal', type: 'number', access: 'r', role: 'signal', unit: 'dBm' },
    { id: 'uptime', label: 'Uptime', type: 'number', access: 'r', role: 'duration', unit: 's' }
  ];
  return { heliarch: p.heliarch, id: p.id, name: p.name, nickname: p.nickname ?? '', kind: p.kind, theme: p.theme ?? '', ...(p.tank && { tank: p.tank }), ...(p.habitat && { habitat: p.habitat }), ...(p.features && { features }), ...(p.year && { year: p.year }), ...(p.moon && { moon: p.moon }), ...(p.ble_gateway && { gateway: { device: BLE[p.ble_gateway.device].name, without: BLE[p.ble_gateway.device].without } }), fw: '0.0.0', fields };
}
