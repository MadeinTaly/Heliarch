'use strict';

const { bundle } = require('../build');
const { createShim, mapLogs } = require('../esp-shim');
const sm = require('../src/services/slotModels');

const win = {};
new Function('window', bundle())(win);
const XA = win.XA;

const STATE = {
  fw: 'x', mode: 'AUTO', time: '12:00:00', time_ok: true, out: { A: 4.6, B: 66.1, W: 4.6 }, effect: null,
  temp: 21.5, thermal: { lock: false }, cooling: null, fan: { pct: 44, rpm: 1400, mode: 'auto', margin: 0, need: 40 }, schedule: { steps: 9, hash: 1 }, uptime: 5, rssi: -50, reset_reason: 3, manual_left_s: 0
};

function setup(over = {}) {
  const calls = [], mem = {}, kv = {};
  let state = { ...STATE, ...over.state };
  let days = { days: [] };
  const esp = async (method, path, body) => {
    calls.push([method, path, body]);
    if (path === '/api/state') return state;
    if (path === '/api/days') { if (method === 'POST') days = body; return method === 'GET' ? days : { ok: true }; }
    if (path === '/api/schedule?src=1') return over.src || {};
    if (path === '/api/log?since=0') return { seq: 2, lines: [{ s: 0, t: '+0s boot' }, { s: 1, t: '02/12 19:26:41 errore I2C' }] };
    if (path.startsWith('/api/history')) {
      if (!over.history) throw new Error('404');
      const i = Math.min(+path.split('since=')[1], over.history.length), next = Math.min(i + 40, over.history.length);
      return { seq: over.history.length, next, samples: over.history.slice(i, next) };
    }
    return { ok: true };
  };
  const store = { get: (k, d) => (k in kv ? kv[k] : d), set: (k, v) => { kv[k] = v; } };
  const shim = createShim({ esp, XA, store, host: '1.2.3.4' });
  return { shim, calls, setState: (s) => { state = { ...state, ...s }; }, mem };
}
const posts = (calls) => calls.filter((c) => c[0] === 'POST');

describe('bundle browser = moduli del server', () => {
  test('composeSchedule uguale per ogni preset', () => {
    sm.PRESETS.forEach((p) => {
      const sel = Object.keys(p.sel).map((k) => ({ fascia: k, modelId: p.sel[k], time: p.times[k] }));
      expect(XA.composeSchedule(sel)).toEqual(sm.composeSchedule(sel));
    });
  });
  test('tipi tolti e normalizeSelection', () => {
    const sel = [{ modelId: 'picco-meteo', time: '11:00' }, { modelId: 'luna', time: '21:00' }];
    expect(XA.composeSchedule(sel)).toEqual(sm.composeSchedule(sel));
    expect(XA.normalizeSelection([{ modelId: 'off', time: '03:00' }])).toEqual(sm.normalizeSelection([{ modelId: 'off', time: '03:00' }]));
  });
});

describe('esp-shim', () => {
  test('storico: dall\'ESP, preceduto da quello del browser piu\' vecchio', async () => {
    const { shim, setState } = setup({ history: [{ at: 4e9, A: 1.5, B: 20, W: 3, temp: 30.5, rpm: 900, mode: 'AUTO', effect: null }] });
    await shim.handle('GET', '/api/home');
    setState({ temp: 25 });
    const { samples, stats } = await shim.handle('GET', '/api/lampstatus/history');
    expect(samples.map((s) => s.tempC)).toEqual([21.5, 30.5]);
    expect(samples[1]).toMatchObject({ at: 4e12, color: { Amber: 1.5, Blue: 20, White: 3 }, fan: 900 });
    expect(stats.temperature.max).toBe(30.5);
  });
  test('storico: pagine unite, poi solo i campioni nuovi, e di nuovo da capo dopo un riavvio', async () => {
    const row = (i) => ({ at: 4e9 + i * 600, A: 0, B: 0, W: 0, temp: 30, rpm: 0, mode: 'AUTO', effect: null });
    const history = Array.from({ length: 95 }, (_, i) => row(i)), { shim, calls } = setup({ history });
    const asked = () => calls.splice(0).filter((c) => c[1].startsWith('/api/history')).map((c) => +c[1].split('since=')[1]);
    expect((await shim.handle('GET', '/api/lampstatus/history')).samples.map((s) => s.at)).toEqual(history.map((s) => s.at * 1000));
    expect(asked()).toEqual([0, 40, 80]);
    history.push(row(95));
    expect((await shim.handle('GET', '/api/lampstatus/history')).samples).toHaveLength(96);
    expect(asked()).toEqual([95]);
    history.splice(0, 96, row(97));
    expect((await shim.handle('GET', '/api/lampstatus/history')).samples).toHaveLength(97);
    expect(asked()).toEqual([96, 0]);
  });
  test('storico: senza /api/history (firmware vecchio) resta quello del browser', async () => {
    const { shim } = setup();
    await shim.handle('GET', '/api/home');
    expect((await shim.handle('GET', '/api/lampstatus/history')).samples).toHaveLength(1);
  });

  test('/api/home riproduce la forma del server', async () => {
    const { shim } = setup();
    const h = await shim.handle('GET', '/api/home');
    expect(h.color).toEqual({ Amber: 4.6, Blue: 66.1, White: 4.6 });
    expect(h.status).toMatchObject({ Temperature: 21.5, FanSpeed: 1400, FanPct: 44, mode: 'AUTO', uptime: 5, resetReason: 3 });
    expect(h).toMatchObject({ time: '12:00:00', ip: '1.2.3.4', lampOff: false });
  });

  test('lampOff = manuale senza luce', async () => {
    const { shim } = setup({ state: { mode: 'MANUAL', out: { A: 0, B: 0, W: 0 } } });
    expect((await shim.handle('GET', '/api/power')).lampOff).toBe(true);
  });

  test('intensita\' a 0 su un colore manuale non e\' lampada spenta', async () => {
    const { shim } = setup({ state: { mode: 'MANUAL', base: { A: 10, B: 0, W: 0 }, out: { A: 0, B: 0, W: 0 } } });
    expect((await shim.handle('GET', '/api/power')).lampOff).toBe(false);
  });

  test('temporale senza durata: 0 esplicito, se no l\'ESP lo ferma dopo 20 minuti', async () => {
    const { shim, calls } = setup();
    await shim.handle('POST', '/api/effect', { name: 'storm', intensity: 50, speed: 50, durationMin: 0 });
    expect(posts(calls)[0][2].duration_s).toBe(0);
  });

  test('oscilloscopio: in manuale nessun confronto', async () => {
    const { shim } = setup({ state: { mode: 'MANUAL' } });
    expect(await shim.handle('GET', '/api/oscilloscope/sample?tol=0')).toMatchObject({ ok: true, expected: null, manual: true });
  });

  test('colore, auto, effetto, ventola, power verso l\'ESP', async () => {
    const { shim, calls } = setup();
    await shim.handle('POST', '/api/color', { Amber: 10, Blue: '20', White: 300 });
    await shim.handle('POST', '/api/color/auto', {});
    await shim.handle('POST', '/api/effect', { name: 'rain', intensity: 30, speed: 40, durationMin: 30 });
    await shim.handle('POST', '/api/fan', { mode: 'margin', margin: 45 });
    await shim.handle('POST', '/api/power', { on: false });
    await shim.handle('POST', '/api/power', { on: true });
    expect(posts(calls)).toEqual([
      ['POST', '/api/color', { A: 10, B: 20, W: 100 }],
      ['POST', '/api/auto', {}],
      ['POST', '/api/effect', { name: 'rain', intensity: 30, speed: 40, duration_s: 1800 }],
      ['POST', '/api/fan', { mode: 'margin', margin: 45 }],
      ['POST', '/api/color', { A: 0, B: 0, W: 0, hold_min: 0, keep_exp: true }],
      ['POST', '/api/auto', {}]
    ]);
    await expect(shim.handle('POST', '/api/effect', { name: 'boh' })).rejects.toMatchObject({ status: 400 });
  });

  test('compose: schedule = quella del server, selezione salvata, nessun auto se AUTO', async () => {
    const { shim, calls } = setup();
    const selection = sm.defaultSelection();
    const r = await shim.handle('POST', '/api/schedule/compose', { selection });
    expect(r).toMatchObject({ ok: true, steps: sm.composeSchedule(selection).Steps });
    const [sched, days] = posts(calls);
    expect(sched[1]).toBe('/api/schedule');
    expect(sched[2]).toEqual({ ColorTransitionList: sm.composeSchedule(selection).ColorTransitionList });
    expect(days[1]).toBe('/api/days');
    expect(days[2].reel.selection).toEqual(sm.normalizeSelection(selection));
    expect(calls.some((c) => c[1] === '/api/auto')).toBe(false);
    expect((await shim.handle('GET', '/api/schedule/reels')).selection).toEqual(sm.normalizeSelection(selection));
  });

  test('compose rifiutato (orari duplicati, >64 step): 400, niente invio', async () => {
    const { shim, calls } = setup();
    await expect(shim.handle('POST', '/api/schedule/compose', { selection: [{ modelId: 'alba', time: '10:00' }, { modelId: 'picco', time: '10:00' }] }))
      .rejects.toMatchObject({ status: 400, message: 'Orari duplicati' });
    const p2 = (n) => String(n).padStart(2, '0');
    const many = Array.from({ length: 48 }, (_, i) => ({ modelId: 'custom', time: `${p2(Math.floor(i / 2))}:${i % 2 ? '30' : '00'}`,
      color: { A: i % 2 ? 0 : 50, B: 50, W: 50, F: true, T: true, I: 5, O: 5 } }));
    await expect(shim.handle('POST', '/api/schedule/compose', { selection: many })).rejects.toMatchObject({ status: 400, message: expect.stringMatching(/Troppe fasce/) });
    expect(posts(calls)).toEqual([]);
  });

  test('GET /api/color = base (prima del master), non out', async () => {
    const { shim } = setup({ state: { masterPower: 50, base: { A: 10, B: 80, W: 20 }, out: { A: 5, B: 40, W: 10 } } });
    expect(await shim.handle('GET', '/api/color')).toEqual({ Amber: 10, Blue: 80, White: 20 });
  });

  test('oscilloscopio: atteso scalato per masterPower', async () => {
    const { shim } = setup({ state: { masterPower: 50, out: { A: 20, B: 40, W: 10 } } });
    const orig = XA.expectedAt;
    XA.expectedAt = () => ({ Amber: 40, Blue: 80, White: 20 });
    try {
      const r = await shim.handle('GET', '/api/oscilloscope/sample?tol=8');
      expect(r.expected).toEqual({ A: 20, B: 40, W: 10 });
      expect(r.ok).toBe(true);
    } finally { XA.expectedAt = orig; }
  });

  test('compose con lampada in MANUAL: poi torna AUTO', async () => {
    const { shim, calls } = setup({ state: { mode: 'MANUAL' } });
    await shim.handle('POST', '/api/schedule/compose', { selection: sm.defaultSelection() });
    expect(posts(calls).map((c) => c[1])).toEqual(['/api/schedule', '/api/auto', '/api/days']);
  });

  test('giornate salvate: salva, elenca, elimina, limite 3,8 KB', async () => {
    const { shim } = setup();
    const fasce = [{ label: 'A', time: '08:00', modelId: 'alba' }, { label: 'B', time: '20:00', modelId: 'spento' }];
    const { id } = await shim.handle('POST', '/api/schedule/daypresets', { name: 'Estate', fasce });
    expect((await shim.handle('GET', '/api/schedule/daypresets')).presets).toEqual([{ id, name: 'Estate', fasce }]);
    expect(await shim.handle('POST', '/api/schedule/daypresets', { name: 'x', fasce: [fasce[0]] })).toMatchObject({ ok: false });
    await shim.handle('DELETE', '/api/schedule/daypresets/' + id);
    expect((await shim.handle('GET', '/api/schedule/daypresets')).presets).toEqual([]);
    const many = Array.from({ length: 40 }, (_, i) => ({ label: 'x'.repeat(20), time: String(i % 24).padStart(2, '0') + ':' + (i < 24 ? '00' : '30'), modelId: 'alba' }));
    let err;
    for (let i = 0; i < 6 && !err; i++) await shim.handle('POST', '/api/schedule/daypresets', { name: 'g' + i, fasce: many }).catch((e) => { err = e; });
    expect(err).toMatchObject({ status: 400 });
  });

  test('reels senza selezione salvata: giornata della vecchia interfaccia, poi default', async () => {
    const { shim } = setup({ src: { slots: [{ t: '07:30', id: 'fx-nebbia', ramp: 0 }, { t: '23:30', id: 'spento', ramp: 0 }] } });
    expect((await shim.handle('GET', '/api/schedule/reels')).selection).toEqual([{ modelId: 'fx-nebbia', time: '07:30' }, { modelId: 'spento', time: '23:30' }]);
    expect((await setup().shim.handle('GET', '/api/schedule/reels')).selection).toEqual(sm.normalizeSelection(sm.defaultSelection()));
  });

  test('fuso: regola POSIX all\'ESP; firmware senza tz_name = fuso non impostabile', async () => {
    const { shim, calls } = setup();
    await shim.handle('POST', '/api/settings', { device: { timezone: 'Asia/Tokyo' } });
    expect(posts(calls)).toEqual([['POST', '/api/config', { tz: '<+09>-9', tz_name: 'Asia/Tokyo' }]]);
    expect((await shim.handle('GET', '/api/settings')).device.timezone).toBeUndefined();
  });

  test('soprannome, tema e vasca: dalla lampada, o niente con un firmware che non li conosce', async () => {
    const { shim, calls } = setup();
    expect(await shim.handle('GET', '/api/look')).toEqual({});
    await shim.handle('POST', '/api/look', { nickname: 'Marine' });
    expect(posts(calls)).toEqual([['POST', '/api/config', { nickname: 'Marine', theme: undefined }]]);
    await shim.handle('POST', '/api/look', { icon: 'discus' });
    expect(posts(calls)[1]).toEqual(['POST', '/api/tank', { tank: { icon: 'discus' } }]);
  });

  test('log dell\'ESP -> voci con ora e livello; endpoint sconosciuto = 404', async () => {
    const { shim } = setup();
    const { logs } = await shim.handle('GET', '/api/logs');
    expect(logs.map((l) => l.level)).toEqual(['info', 'error']);
    expect(logs[0].ts).toBe(logs[1].ts);
    expect((await shim.handle('GET', '/api/logs?level=error')).logs).toHaveLength(1);
    await expect(shim.handle('POST', '/api/wled/x/state', {})).rejects.toMatchObject({ status: 404 });
    expect(mapLogs([], '', 0)).toEqual([]);
  });
});

test('livelli dei log: stessi in italiano (fino alla 1.5.0) e in inglese', () => {
  const level = (t) => mapLogs([{ t }], '', 0)[0].level;
  for (const t of ['OTA errore 1', 'OTA error 1', 'update web fallito', 'web update failed']) expect(level(t)).toBe('error');
  for (const t of ['blocco termico rimosso a mano', 'thermal lock released by hand', 'schedule corrotta, scartata', 'corrupt schedule, dropped']) expect(level(t)).toBe('warn');
  for (const t of ['ventola spenta (bisogno 0)', 'fan off (need 0)']) expect(level(t)).toBe('info');
});
