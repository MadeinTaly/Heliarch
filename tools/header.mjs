// Turns a profile into the configuration the firmware reads at boot, or says what the firmware cannot do yet.
// The device gets it once with the first flash (profile.h), and later from the app, when a profile is imported.
import { resolve } from './core.mjs';

const DAY = 86400, NAMES = { light: 'Light', temperature: 'Temperature', fan_rpm: 'Fan speed', fan: 'Fan', cooling: 'Cooling health', rssi: 'Wi-Fi signal', mode: 'Mode', effect: 'Effect', output: 'Light output', log: 'Last event', overheat: 'Overheating', lock: 'Thermal lock', fan_mode: 'Fan mode', fan_margin: 'Fan margin', auto: 'Back to schedule' };
const EFFECTS = ['clouds', 'rain', 'lightning', 'storm', 'ripple', 'fog'];

// How each kind of light reacts to weather: clouds take more amber than blue, and a flash is mostly cold light.
const tint = (o) => o.peak_nm >= 560 ? { shade: 1.12, ripple: 0.8, flash: 20 } : o.peak_nm <= 500 ? { shade: 0.68, ripple: 0.5, flash: 100 } : { shade: 1, ripple: 1, flash: 100 };

export function steps(points, lights) {
  const sec = (at) => at.split(':').reduce((m, x) => m * 60 + +x, 0) * 60;
  const p = [...points].sort((a, b) => sec(a.at) - sec(b.at)), n = p.length, out = [];
  const col = (x) => lights.map((o) => x.values[o.id]);
  const ramp = p.map((x, i) => Math.min((x.ramp_min ?? 0) * 60, n === 1 ? DAY : (sec(x.at) - sec(p[(i + n - 1) % n].at) + DAY) % DAY));
  for (let i = 0; i < n; i++) {
    const at = sec(p[i].at), next = (i + 1) % n, hold = (n === 1 ? DAY : (sec(p[next].at) - at + DAY) % DAY) - ramp[next];
    if (ramp[i]) out.push([(at - ramp[i] + DAY) % DAY, ramp[i], col(p[(i + n - 1) % n]), col(p[i])]);
    if (hold) out.push([at, hold, col(p[i]), col(p[i])]);
  }
  return out;
}

// The reef lamp with three channels has an interface of its own; every other device gets the app, built from its profile.
const UI = { lamp: ['https://madeintaly.github.io/Heliarch-ui/', 'XAQUA_OK'], app: ['https://madeintaly.github.io/Heliarch/device/', 'HELIARCH_OK'] };

export function compile(profile) {
  const p = resolve(profile), err = [], { outputs = [], sensors = [], protections = [], cycles = [], watch = [], cooling } = p, f = p.firmware ?? {};
  const no = (bad, what) => bad && err.push(`firmware: ${what}`);
  for (const k of ['expanders', 'controls', 'year', 'moon']) no(p[k]?.length || (k === 'moon' && p.moon), `${k} not supported yet`);
  no(p.board.chip === 'esp8266', 'esp8266 not supported yet');
  const lights = outputs.filter((o) => o.role === 'light'), rest = outputs.filter((o) => o.role !== 'light'), fan = rest.find((o) => o.driver === 'tc664');
  no(!lights.length, 'needs at least one light');
  no(lights.some((o) => o.type !== 'pwm' || o.pin === undefined || o.active_low || o.safe), 'lights must be active-high pwm pins that are off when safe');
  no(lights.some((o) => o.min_duty), 'min_duty not supported yet');
  no(new Set(lights.map((o) => o.gamma ?? 1)).size > 1, 'all lights need the same gamma');
  no(new Set(lights.map((o) => o.freq_hz ?? 1000)).size > 1 || new Set(lights.map((o) => o.max_duty ?? 100)).size > 1, 'all lights need the same freq_hz and max_duty');
  no(lights.some((o) => (o.freq_hz ?? 1000) < 100 || o.freq_hz > 40000), 'freq_hz goes from 100 to 40000');
  no(rest.some((o) => o !== fan), 'the only other output supported is a tc664 fan');
  const temp = sensors.find((s) => s.driver === 'tcn75a'), hot = protections[0];
  no(sensors.some((s) => s !== temp), 'the only sensor supported is one tcn75a');
  no(!!temp !== (protections.length === 1), 'a temperature sensor needs exactly one protection, and a protection needs the sensor');
  if (hot) no(hot.sensor !== temp?.id || hot.above === undefined || !hot.on_stale || lights.some((o) => hot.force[o.id] !== 0) || (fan && hot.force[fan.id] !== 100), 'the protection must watch the sensor with above and on_stale, and force lights to 0 and the fan to 100');
  no(!!fan !== !!cooling || (fan && (!temp || cooling.sensor !== temp.id || cooling.output !== fan.id)), 'a tc664 fan needs a tcn75a and a cooling section that joins them');
  no(fan && (fan.sda !== temp?.sda || fan.scl !== temp?.scl), 'fan and sensor must share one I2C bus');
  if (cooling) no(cooling.target > cooling.max_target || cooling.full < cooling.from + 2 || cooling.max_target >= hot?.above, 'cooling: expected target <= max_target < protection, and full at least 2 above from');
  no(p.effects && EFFECTS.some((e) => !p.effects.includes(e)), 'effects come all together');
  const keys = lights.map((o) => o.key ?? o.id);
  no(new Set(keys.map((k) => k.toLowerCase())).size !== keys.length, 'light keys must differ, ignoring case');
  no(lights.length > 8, 'at most 8 lights');
  const pts = p.schedule?.points ?? [];
  no(pts.length > 32, 'at most 32 schedule points');
  no(!pts.length || [pts, ...(p.presets ?? []).map((x) => x.points)].flat().some((x) => x.for_s || Object.keys(x.values).length !== lights.length || lights.some((o) => typeof x.values[o.id] !== 'number')), 'every schedule point must name every light and nothing else');
  // A cycle of one step is the acclimation; blackout then recovery is a treatment.
  const acc = cycles.filter((c) => c.steps.length === 1), tr = cycles.filter((c) => c.steps.length === 2);
  no(acc.length !== 1 || acc[0].steps[0].days % 7 || acc[0].steps[0].days > 182 || acc[0].steps[0].from < 5 || acc[0].steps[0].to !== 100, 'needs one acclimation cycle: a single step of 1 to 26 whole weeks, from at least 5 to 100');
  no(tr.length + acc.length !== cycles.length || !tr.length || tr.some(({ steps: [a, b] }) => a.from || a.to || a.shorter_min || b.to !== 100 || (b.shorter_min ?? 0) % 60), 'needs at least one treatment cycle: a step at 0, then one up to 100 with shorter_min in whole hours');
  if (err.length) return { err };

  const sec = (at) => at.split(':').reduce((m, x) => m * 60 + +x, 0) * 60, sorted = [...pts].sort((a, b) => sec(a.at) - sec(b.at));
  const ui = UI[keys.join() === 'A,B,W' && fan ? 'lamp' : 'app'];
  const config = {
    v: 1, id: f.topic ?? p.id.replaceAll('-', '_').slice(0, 15), name: p.name, title: f.title ?? p.name, ...(p.nickname && { nickname: p.nickname }), ...(p.theme && { theme: p.theme }), chip: p.board.chip, maker: f.maker ?? 'Heliarch', host: f.hostname ?? p.id, ap: f.access_point ?? p.id,
    ui_url: f.ui_url ?? ui[0], ui_ready: f.ui_ready ?? ui[1], mqtt: f.mqtt ?? '', ntp: f.ntp ?? 'time.cloudflare.com', time_url: f.time_url ?? '', tz: f.timezone?.rule ?? 'UTC0', tz_name: f.timezone?.name ?? 'UTC',
    led: p.board.led ?? -1, pwm_hz: lights[0].freq_hz ?? 1000, max_duty: lights[0].max_duty ?? 100, ...((lights[0].gamma ?? 1) !== 1 && { gamma: lights[0].gamma }),
    ...(p.relay && { relay: { pin: p.relay.pin, low: !!p.relay.active_low } }),
    lights: lights.map((o, i) => ({ pin: o.pin, key: keys[i], id: o.id[0].toUpperCase() + o.id.slice(1), label: o.label, shade: tint(o).shade, ripple: tint(o).ripple, flash: (o.flash ?? tint(o).flash) / 100 })),
    ...(temp && { i2c: { sda: temp.sda, scl: temp.scl, temp: Number(temp.address ?? 0x48), ...(fan && { fan: Number(fan.address) }) }, thermal: { crit: hot.above, ok: hot.clear, trips: hot.latch_after ?? 1000000 } }),
    ...(cooling && { cooling: { target: cooling.target, max: cooling.max_target, from: cooling.from, full: cooling.full, min_on: fan.min_on ?? 35 } }),
    watch: watch.map((w) => ({ pin: w.pin, analog: w.read === 'analog' })),
    buttons: (p.buttons ?? []).map((b) => b.pin),
    acclimation: { weeks: acc[0].steps[0].days / 7, start: acc[0].steps[0].from },
    treatments: tr.map(({ id, steps: [a, b] }) => ({ id, blackout: a.days, recovery: b.days, start: b.from, cut_h: (b.shorter_min ?? 0) / 60 })),
    names: { ...NAMES, ...f.names },
    day: steps(pts, lights),
    fx: sorted.flatMap((x, i) => (x.effect ? [[sec(x.at), (sec(sorted[(i + 1) % sorted.length].at) - sec(x.at) + DAY) % DAY || DAY, x.effect.name, x.effect.intensity ?? 50, x.effect.speed ?? 50]] : []))
  };
  // Never stored with the profile, and never read back.
  const secrets = { ...(f.wifi?.ssid && { ssid: f.wifi.ssid, pass: f.wifi.password }), ...(f.password && { password: f.password }) };
  return { err, config, secrets };
}

export function header(profile) {
  const { err, config, secrets } = compile(profile);
  if (err.length) return { err };
  const { firmware: { password, wifi, ...firmware } = {}, ...rest } = profile, kept = { ...rest, ...(Object.keys(firmware).length && { firmware }) };
  const raw = (x) => `R"json(${JSON.stringify(x)})json"`, macro = (k, v) => `#ifndef ${k}\n#define ${k} ${JSON.stringify(v)}\n#endif`;
  return { err, text: `// Generated from the profile by tools/heliarch.mjs: do not edit. The first boot copies it into the device's memory, which wins from then on.
#pragma once
${[macro('WIFI_SSID', secrets.ssid ?? ''), macro('WIFI_PASS', secrets.pass ?? ''), ...(secrets.password ? [macro('AP_PASS', secrets.password)] : [])].join('\n')}
#define P_CONFIG ${raw(config)}
#define P_PROFILE ${raw(kept)}
` };
}
