// Turns a profile into firmware/heliarch/profile.h, or says what the firmware cannot do yet.
import { resolve } from './core.mjs';

const DAY = 86400, NAMES = { light: 'Light', temperature: 'Temperature', fan_rpm: 'Fan speed', fan: 'Fan', cooling: 'Cooling health', rssi: 'Wi-Fi signal', mode: 'Mode', effect: 'Effect', output: 'Light output', log: 'Last event', overheat: 'Overheating', lock: 'Thermal lock', fan_mode: 'Fan mode', fan_margin: 'Fan margin', auto: 'Back to schedule' };
const MACRO = { light: 'LIGHT', temperature: 'TEMP', fan_rpm: 'FAN_RPM', fan: 'FAN', cooling: 'COOLING', rssi: 'RSSI', mode: 'MODE', effect: 'EFFECT', output: 'OUTPUT', log: 'LOG', overheat: 'TRIP', lock: 'LOCK', fan_mode: 'FAN_MODE', fan_margin: 'FAN_MARGIN', auto: 'AUTO' };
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

export function header(profile) {
  const p = resolve(profile), err = [], { outputs = [], sensors = [], protections = [], cycles = [], watch = [], cooling } = p, f = p.firmware ?? {};
  const no = (bad, what) => bad && err.push(`firmware: ${what}`);
  for (const k of ['expanders', 'controls', 'year', 'presets', 'moon']) no(p[k]?.length || (k === 'moon' && p.moon), `${k} not supported yet`);
  no(p.board.chip === 'esp8266', 'esp8266 not supported yet');
  const lights = outputs.filter((o) => o.role === 'light'), rest = outputs.filter((o) => o.role !== 'light'), fan = rest.find((o) => o.driver === 'tc664');
  no(!lights.length, 'needs at least one light');
  no(lights.some((o) => o.type !== 'pwm' || o.pin === undefined || o.active_low || o.safe), 'lights must be active-high pwm pins that are off when safe');
  no(lights.some((o) => o.gamma || o.min_duty), 'gamma and min_duty not supported yet');
  no(new Set(lights.map((o) => o.freq_hz ?? 1000)).size > 1 || new Set(lights.map((o) => o.max_duty ?? 100)).size > 1, 'all lights need the same freq_hz and max_duty');
  no(lights.some((o) => (o.freq_hz ?? 1000) < 100 || o.freq_hz > 4800), 'freq_hz goes from 100 to 4800');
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
  const pts = p.schedule?.points ?? [];
  no(pts.length > 32, 'at most 32 schedule points');
  no(!pts.length || pts.some((x) => x.for_s || Object.keys(x.values).length !== lights.length || lights.some((o) => typeof x.values[o.id] !== 'number')), 'every schedule point must name every light and nothing else');
  // A cycle of one step is the acclimation; blackout then recovery is a treatment.
  const acc = cycles.filter((c) => c.steps.length === 1), tr = cycles.filter((c) => c.steps.length === 2);
  no(acc.length !== 1 || acc[0].steps[0].days % 7 || acc[0].steps[0].days > 182 || acc[0].steps[0].from < 5 || acc[0].steps[0].to !== 100, 'needs one acclimation cycle: a single step of 1 to 26 whole weeks, from at least 5 to 100');
  no(tr.length + acc.length !== cycles.length || !tr.length || tr.some(({ steps: [a, b] }) => a.from || a.to || a.shorter_min || b.to !== 100 || (b.shorter_min ?? 0) % 60), 'needs at least one treatment cycle: a step at 0, then one up to 100 with shorter_min in whole hours');
  if (err.length) return { err };

  const q = (x) => JSON.stringify(String(x)), fl = (x) => `${Number.isInteger(x) ? `${x}.0` : x}f`, arr = (a, fn = fl) => `{${a.map(fn).join(', ')}}`;
  const id = f.topic ?? p.id.replaceAll('-', '_').slice(0, 15), day = steps(pts, lights), { rule, name } = f.timezone ?? { rule: 'UTC0', name: 'UTC' };
  const text = `// Generated from the profile by tools/heliarch.mjs: do not edit.
#pragma once
#include <stdint.h>
#define P_TOPIC ${q(id)}
#define P_NAME ${q(p.name)}
#define P_TITLE ${q(f.title ?? p.name)}
#define P_CHIP ${q(p.board.chip.toUpperCase().replace(/^(ESP32)(.+)/, '$1-$2'))}
#define P_MAKER ${q(f.maker ?? 'Heliarch')}
#define P_HOST ${q(f.hostname ?? p.id)}
#define P_AP ${q(f.access_point ?? p.id)}
#define P_UI_URL ${q(f.ui_url ?? '')}
#define P_UI_READY ${q(f.ui_ready ?? 'HELIARCH_OK')}
#define P_MQTT ${q(f.mqtt ?? '')}
#define P_NTP ${q(f.ntp ?? 'time.cloudflare.com')}
#define P_TIME_URL ${q(f.time_url ?? '')}
#define P_TZ_RULE ${q(rule)}
#define P_TZ_NAME ${q(name)}
${[['WIFI_SSID', f.wifi?.ssid ?? ''], ['WIFI_PASS', f.wifi?.password ?? ''], ...(f.password ? [['AP_PASS', f.password]] : [])].map(([k, v]) => `#ifndef ${k}\n#define ${k} ${q(v)}\n#endif`).join('\n')}
#define P_KEYS_JS ${q(JSON.stringify(lights.map((o, i) => [keys[i], o.label])))}
${Object.entries(NAMES).map(([k, v]) => `#define L_${MACRO[k]} ${q(f.names?.[k] ?? v)}`).join('\n')}

static const int NCH = ${lights.length};
static const int CH[NCH] = ${arr(lights.map((o) => o.pin), String)};
static const char *const CH_KEY[NCH] = ${arr(keys, q)};
static const char *const CH_LONG[NCH] = ${arr(lights.map((o) => o.id[0].toUpperCase() + o.id.slice(1)), q)};
static const char *const CH_LABEL[NCH] = ${arr(lights.map((o) => o.label), q)};
static const float CH_SHADE[NCH] = ${arr(lights.map((o) => tint(o).shade))};
static const float CH_RIPPLE[NCH] = ${arr(lights.map((o) => tint(o).ripple))};
static const float CH_FLASH[NCH] = ${arr(lights.map((o) => (o.flash ?? tint(o).flash) / 100))};
static const int PWM_HZ = ${lights[0].freq_hz ?? 1000}, MAX_DUTY_PCT = ${lights[0].max_duty ?? 100}, BOARD_LED = ${p.board.led ?? -1};

static const bool HAS_TEMP = ${!!temp}, HAS_FAN = ${!!fan};
static const int I2C_SDA = ${temp?.sda ?? -1}, I2C_SCL = ${temp?.scl ?? -1}, TEMP_ADDR = ${temp ? temp.address ?? '0x48' : -1}, TC664 = ${fan?.address ?? -1};
static const float TH_CRIT = ${fl(hot?.above ?? 60)}, TH_OK = ${fl(hot?.clear ?? 45)};
static const int THERM_LOCK_TRIPS = ${hot?.latch_after ?? 1000000};
static const float TARGET_DEF = ${fl(cooling?.target ?? 40)}, TARGET_MAX = ${fl(cooling?.max_target ?? 45)}, FAN_T0 = ${fl(cooling?.from ?? 35)}, FAN_T1 = ${fl(cooling?.full ?? 45)};
static const int FAN_SPIN_MIN = ${fan?.min_on ?? 35};

struct Watch { int pin; bool analog; };
static const int NWATCH = ${watch.length};
static const Watch WATCH[NWATCH + 1] = {${watch.map((w) => `{${w.pin}, ${w.read === 'analog'}}, `).join('')}{-1, false}};

static const int ACC_WEEKS = ${acc[0].steps[0].days / 7}, ACC_START = ${acc[0].steps[0].from};
struct TrProto { int blackout, recovery, recStartPct, cutH; };
static const int NTR = ${tr.length};
static const TrProto TR_PROTO[NTR] = {${tr.map(({ steps: [a, b] }) => `{${a.days}, ${b.days}, ${b.from}, ${(b.shorter_min ?? 0) / 60}}`).join(', ')}};
static const char *const TRN[NTR] = ${arr(tr.map((c) => c.id), q)};

struct Step { uint32_t start, delta; float from[NCH], to[NCH]; };
static const int DEFAULT_N = ${day.length};
static const Step DEFAULT_STEPS[DEFAULT_N] = {
${day.map(([s, d, a, b]) => `  {${s}, ${d}, ${arr(a)}, ${arr(b)}},`).join('\n')}
};
`;
  return { err, text };
}
