// Prints a C++ header for the tests: lamp() is the configuration generated from a profile, BOARD_PINS the chips of boards.json.
import { readFileSync } from 'node:fs';
import { parse } from 'yaml';
import { CHIPS, resolve } from '../../profile/read.mjs';
import { compile } from '../../profile/compile.mjs';
import { simulate } from '../../tools/sim.mjs';

const profile = parse(readFileSync(process.argv[2], 'utf8')), { err, config: c } = compile(profile);
if (err.length) throw new Error(err.join('\n'));
const q = JSON.stringify, list = (a) => `{${a.join(', ')}}`, text = (o, map) => Object.entries(map).map(([k, f]) => `  strcpy(c.${f}, ${q(o[k])});`);
console.log(`#pragma once
#include "core.h"
#include <vector>
inline Config lamp() {
  Config c;
${text(c, { id: 'id', name: 'name', title: 'title', chip: 'chip', maker: 'maker', host: 'host', ap: 'ap', ui_url: 'set.ui_url', ui_ready: 'uiReady', mqtt: 'set.mqtt', ntp: 'ntp', time_url: 'timeUrl', tz: 'set.tz', tz_name: 'set.tz_name' }).join('\n')}
  const char *names[N_NAMES] = {${Object.values(c.names).map(q).join(', ')}};
  for (int i = 0; i < N_NAMES; i++) strcpy(c.names[i], names[i]);
  c.led = ${c.led}; c.set.pwm_hz = ${c.pwm_hz}; c.maxDuty = ${c.max_duty};
  c.n = ${c.lights.length};
${c.lights.map((l, i) => `  c.light[${i}] = Light{${l.pin}, ${q(l.key)}, ${q(l.id)}, ${q(l.label)}, ${l.shade}, ${l.ripple}, ${l.flash}${l.ble || l.min ? `, ${list(l.ble ?? [])}, ${l.min ?? 0}` : ''}};`).join('\n')}
${c.ble ? `  strcpy(c.bleDevice, ${q(c.ble.device)}); strcpy(c.tank, ${q(c.ble.tank ?? '')}); c.holdMin = ${c.ble.hold_min ?? 15};` : ''}
  c.hasTemp = ${!!c.i2c}; c.hasFan = ${!!c.cooling};
${c.i2c ? `  c.sda = ${c.i2c.sda}; c.scl = ${c.i2c.scl}; c.tempAddr = ${c.i2c.temp}; c.crit = ${c.thermal.crit}; c.ok = ${c.thermal.ok}; c.trips = ${c.thermal.trips};` : ''}
${c.cooling ? `  c.fanAddr = ${c.i2c.fan}; c.target = ${c.cooling.target}; c.targetMax = ${c.cooling.max}; c.fanT0 = ${c.cooling.from}; c.fanT1 = ${c.cooling.full}; c.fanMinOn = ${c.cooling.min_on};` : ''}
  c.accWeeks = ${c.acclimation.weeks}; c.accStart = ${c.acclimation.start}; c.nTr = ${c.treatments.length};
${c.treatments.map((t, i) => `  c.tr[${i}] = TrProto{${q(t.id)}, ${t.blackout}, ${t.recovery}, ${t.start}, ${t.cut_h}};`).join('\n')}
  c.nYear = ${c.year?.length ?? 0};
${(c.year ?? []).map((y, i) => `  c.year[${i}] = Season${list(y)};`).join('\n')}
${(c.moon ?? []).map((m, i) => `  c.moon[${i}] = ${m};`).join('\n')}
  c.nDay = ${c.day.length};
${c.day.map(([at, len, a, b], i) => `  c.day[${i}] = Step{${at}, ${len}, ${list(a)}, ${list(b)}};`).join('\n')}
  return c;
}
struct BoardPins { const char *name; int max, pwm; std::vector<int> avoid, inputOnly; };
static const BoardPins BOARD_PINS[] = {
${Object.entries(CHIPS).filter(([k]) => k !== 'esp8266').map(([k, x]) => `  {${q(k)}, ${x.max}, ${x.pwm}, ${list(x.avoid)}, ${list(x.inputOnly)}},`).join('\n')}
};`);
// What the simulator, tools/sim.mjs, says of the same profile without the moon: a day of the year, then every tenth minute.
if (profile.year) {
  const whole = resolve(profile), lights = whole.outputs.filter((o) => o.role === 'light');
  const rows = [0, 14, 60, 100, 171, 172, 250, 340, 364].map((d) => { const at = simulate({ ...whole, moon: undefined }, { day: d }); return `  {${d}, ${list(Array.from({ length: 144 }, (_, i) => list(lights.map((o) => at(i * 10)[o.id]))))}},`; });
  console.log(`struct YearRow { int day; float v[144][${lights.length}]; };\nstatic const YearRow SIMULATED[] = {\n${rows.join('\n')}\n};`);
}
