// Lets the app drive a device that runs firmware/, whose HTTP interface is older than SPEC.md. Same requests, same answers.
import { steps } from '../profile/compile.mjs';
import { describe } from '../profile/describe.mjs';
import { resolve, tidy } from '../profile/read.mjs';
import { withValues } from '../profile/settings.mjs';
import { fromSteps } from '../web/day.mjs';

const hms = (s) => [s / 3600, (s / 60) % 60, s % 60].map((x) => String(Math.floor(x)).padStart(2, '0')).join(':'), long = (id) => id[0].toUpperCase() + id.slice(1);

export async function firmware(ask) {
  const info = await ask('GET', '/api/profile');
  if (!info.profile) throw new Error('not configured');
  const p = resolve(info.profile), lights = p.outputs.filter((o) => o.role === 'light'), key = (o) => o.key ?? o.id, fan = p.outputs.find((o) => o.driver === 'tc664'), probe = p.sensors?.[0], hot = p.protections?.[0];
  const names = Object.fromEntries(lights.map((o) => [long(o.id), o.id])), channel = Object.fromEntries(lights.map((o) => [o.id, key(o)]));
  const device = describe(p), presets = p.presets ?? [];
  device.fw = info.fw; for (const f of device.fields) if (f.id === fan?.id) f.access = 'r';
  // Firmware before 1.7.0 keeps neither: the app then does not offer them.
  const look = await ask('GET', '/api/config').catch(() => ({}));
  for (const k of ['nickname', 'theme']) if (look[k] === undefined) delete device[k]; else device[k] = look[k];
  // The drawing and the icon may have been changed after the profile was imported.
  const tankNow = async () => (look.nickname === undefined ? null : (await ask('GET', '/api/tank').catch(() => ({}))).tank) ?? info.profile.tank;
  device.tank = await tankNow();
  let cycle = 'none', asked = 0, preset = 'default', ran = null;

  const toList = (points) => steps(points, lights).map(([start, delta, from, to]) => {
    const side = (v) => Object.fromEntries(lights.map((o, i) => [long(o.id), v[i]])), at = hms(start), effect = points.find((x) => x.effect && `${x.at}:00` === at)?.effect;
    return { From: side(from), To: side(to), DeltaSeconds: delta, Time: at, ...(effect && { Effect: effect }) };
  });
  const alike = (mine, list) => mine?.length === list.length && mine.every((s, i) => s.Time === list[i].Time && s.DeltaSeconds === list[i].DeltaSeconds && Object.keys(names).every((k) => Math.abs(s.To[k] - list[i].To[k]) < 0.05));
  // The device knows only the day it runs: which one of the profile it is, looked up again when its schedule changes.
  async function chosen(hash) {
    if (hash === undefined || hash !== ran) {
      const { ColorTransitionList: list } = await ask('GET', '/api/schedule');
      preset = [{ id: 'default', points: p.schedule.points }, ...presets].find((x) => alike(toList(x.points), list))?.id ?? 'custom'; ran = hash;
    }
    return preset;
  }
  // The points as they were written, names included, when they still are the day the device runs.
  async function day() {
    const [{ ColorTransitionList: list }, src] = [await ask('GET', '/api/schedule'), await ask('GET', '/api/schedule?src=1').catch(() => ({}))];
    const same = (mine) => alike(mine, list);
    // The device lists its steps without their effects: those are in the text it was sent.
    return [src.day, p.schedule?.points, ...presets.map((x) => x.points)].find((points) => points && same(toList(points))) ?? fromSteps(same(src.ColorTransitionList) ? src.ColorTransitionList : list, names);
  }
  async function state() {
    const s = await ask('GET', '/api/state'), now = new Date(), [h, m, sec] = s.time.split(':').map(Number), v = { rssi: s.rssi, uptime: s.uptime, intensity: s.masterPower, effect: s.effect?.name ?? 'none' };
    now.setHours(h, m, sec, 0); const time = Math.floor(now / 1000), manual = s.mode === 'MANUAL', off = manual && lights.every((o) => !s.base[key(o)]), trip = Boolean(s.thermal?.trip || s.thermal?.lock || (hot && s.thermal?.sensor_lost));
    if (p.cycles?.length && Date.now() - asked > 60000) {
      asked = Date.now(); cycle = 'none';
      if (s.exp?.active) { const x = await ask('GET', '/api/experimental'); cycle = x.treatment?.active ? x.treatment.type : p.cycles.find((c) => c.steps.length === 1)?.id ?? 'none'; }
    }
    if (presets.length) v.preset = await chosen(s.schedule?.hash);
    for (const o of lights) v[o.id] = s.out[key(o)];
    if (fan) v[fan.id] = s.fan.pct < 0 ? null : s.fan.pct;
    if (probe) v[probe.id] = s.temp; if (hot) v[`${hot.id}_fault`] = trip; if (s.ble) v.ble_fault = s.ble.fault;
    v.est_power = Math.round(p.outputs.reduce((a, o) => a + (o.max_w ?? 0) * ((Number(v[o.id]) || 0) / 100) ** (o.role === 'light' ? look.gamma ?? 1 : 1), 0) * 10) / 10; v.cycle = cycle; v.mode = off ? 'off' : manual ? 'manual' : 'auto';
    return { ...(s.ble?.missing?.length && { missing: lights.filter((o) => s.ble.missing.includes(key(o))).map((o) => o.id) }), ...(s.access !== undefined && { access: s.access, owner: s.owner }), id: device.id, fw: s.fw, time, time_ok: s.time_ok, mode: v.mode, fields: Object.fromEntries(device.fields.map((f) => [f.id, v[f.id] ?? null])), manual: manual ? Object.fromEntries(lights.map((o) => [o.id, s.manual_left_s ? time + s.manual_left_s : 0])) : {}, faults: [...(trip ? [{ id: hot.id, since: time, latched: Boolean(s.thermal.lock) }] : []), ...(s.ble?.fault ? [{ id: 'ble', since: time, latched: false }] : [])] };
  }
  async function write({ values, hold_min = 0 }, password) {
    if (values.preset) {
      const points = values.preset === 'default' ? p.schedule.points : presets.find((x) => x.id === values.preset)?.points, wrong = (text) => Object.assign(new Error(text), { field: 'preset' });
      if (!points) throw wrong('value not allowed');
      // A new day ends a running cycle on the device: corals under acclimation would get the full light at once.
      if ((await ask('GET', '/api/state')).exp?.active) throw wrong('a cycle is running, stop it first');
      await ask('POST', '/api/schedule', { ColorTransitionList: toList(points), day: points });
    }
    const color = Object.fromEntries(Object.entries(values).filter(([id]) => id in channel).map(([id, x]) => [channel[id], x]));
    // keep_exp: a cycle goes on underneath. Ended by a finger on a slider, it would leave corals under acclimation in the full light.
    if (Object.keys(color).length) await ask('POST', '/api/color', { ...color, hold_min, fade_ms: 300, keep_exp: true });
    if ('intensity' in values) await ask('POST', '/api/config', { masterPower: values.intensity });
    if (values.effect) await (values.effect === 'none' ? ask('POST', '/api/effect/stop', {}) : ask('POST', '/api/effect', { name: values.effect, duration_s: (hold_min || 120) * 60 }));
    if (values.mode) await (values.mode === 'auto' ? ask('POST', '/api/auto', {}) : ask('POST', '/api/color', { ...(values.mode === 'off' && Object.fromEntries(lights.map((o) => [key(o), 0]))), keep_exp: true, fade_ms: 800 }));
    if (values.cycle) {
      asked = 0; const c = p.cycles.find((x) => x.id === values.cycle), one = c?.steps.length === 1;
      if (!c || !one) await ask('POST', '/api/experimental/acclimation', { active: false }, password);
      if (!c || one) await ask('POST', '/api/experimental/treatment', { active: false }, password);
      if (c) await ask('POST', `/api/experimental/${one ? 'acclimation' : 'treatment'}`, { active: true, apply: true, ...(!one && { type: c.id }) });
    }
    return { ok: true };
  }
  const routes = {
    'GET /api/device': () => device, 'GET /api/state': state, 'POST /api/fields': write, 'POST /api/auto': () => ask('POST', '/api/auto', {}),
    'GET /api/schedule': async () => ({ points: await day() }),
    'POST /api/schedule': ({ points }) => ask('POST', '/api/schedule', { ColorTransitionList: toList(points), day: points }),
    // The profile as it was imported, with what has changed since: the day, the drawing and the settings of profile/settings.mjs.
    'GET /api/profile': async () => {
      // A preset is not written over the day of the profile: that is where `default` goes back to.
      const [live, tank] = [await ask('GET', '/api/config'), await tankNow()], other = presets.length && !['default', 'custom'].includes(await chosen()), { tank: imported, ...bare } = tidy(info.profile);
      return { ...await ask('GET', '/api/profile'), profile: withValues({ ...bare, ...(Object.keys(tank ?? {}).length && { tank }), schedule: { points: other ? p.schedule.points : await day() } }, live) };
    }
  };
  const go = (method, path, body, password) => (routes[`${method} ${path}`] ? routes[`${method} ${path}`](body, password) : ask(method, path, body, password));
  return Object.assign(go, { signIn: ask.signIn, signOut: ask.signOut, keep: ask.keep });
}
