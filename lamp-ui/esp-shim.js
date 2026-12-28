'use strict';
// Livello dati dell'interfaccia: intercetta fetch('/api/...') delle pagine e lo traduce in chiamate
// all'API dell'ESP (stessa origine) o in calcoli locali.
(function (root) {
  const DAYS_MAX = 3800;           // limite di /api/days sull'ESP
  const HIST_EVERY_MS = 10 * 60 * 1000, HIST_MAX = 432;
  const EFFECTS = ['clouds', 'rain', 'lightning', 'storm', 'ripple', 'fog'];
  const num = (v) => typeof v === 'number' && Number.isFinite(v) ? v : null;
  const clampInt = (v, lo, hi) => Math.max(lo, Math.min(hi, Math.round(Number(v) || 0)));
  const r1 = (v) => Math.round(v * 10) / 10;
  const clamp1 = (v) => Math.max(0, Math.min(100, r1(Number(v) || 0)));
  const toColor = (c) => ({ Amber: r1(c.A || 0), Blue: r1(c.B || 0), White: r1(c.W || 0) });
  class HttpError extends Error { constructor(status, msg) { super(msg); this.status = status; } }

  // Spenta = colore manuale senza luce (come fa POST /api/power con on=false). Si guarda il colore prima dell'intensita' generale.
  const lampOffOf = (st) => { const o = st.base || st.out || {}; return st.mode === 'MANUAL' && !(o.A > 0 || o.B > 0 || o.W > 0); };

  function statusOf(st) {
    const fan = st.fan || {};
    return {
      Temperature: num(st.temp), FanSpeed: fan.rpm >= 0 ? fan.rpm : null, FanPct: fan.pct >= 0 ? fan.pct : null,
      thermal: st.thermal || null, effect: st.effect || null, cooling: st.cooling || null, fan: st.fan || null,
      fw: st.fw, mode: st.mode, uptime: st.uptime, rssi: st.rssi, resetReason: st.reset_reason,
      manualLeftS: st.manual_left_s, master: num(st.masterPower), schedule: st.schedule || null, time: st.time || null, timeOk: !!st.time_ok, exp: st.exp || null
    };
  }

  const LEVEL_RANK = { debug: 0, info: 1, warn: 2, error: 3 };
  // Italiano fino al firmware 1.5.0, poi inglese.
  const levelOf = (t) => /errore?\b|fallit|failed|guasto|faulty|panic|brownout|watchdog|perso|\blost\b/i.test(t) ? 'error'
    : /failsafe|sicurezza|troppo|\btoo\b|rollback|scartat|dropped|termic|thermal/i.test(t) ? 'warn' : 'info';
  function stamp(m, now) {
    const d = new Date(new Date(now).getFullYear(), +m[2] - 1, +m[1], +m[3], +m[4], +m[5]);
    if (d.getTime() > now + 864e5) d.setFullYear(d.getFullYear() - 1);
    return d.getTime();
  }
  // Le righe dell'ESP portano "GG/MM HH:MM:SS " davanti; senza, ereditano l'ora della riga prima (o della prima datata).
  function mapLogs(lines, level, now) {
    const parsed = lines.map((l) => ({ m: /^(\d\d)\/(\d\d) (\d\d):(\d\d):(\d\d) (.*)$/.exec(l.t), t: l.t }));
    const first = parsed.find((l) => l.m);
    let ts = first ? stamp(first.m, now) : now;
    const min = LEVEL_RANK[level] || 0;
    return parsed.map(({ m, t }) => {
      if (m) ts = stamp(m, now);
      const msg = m ? m[6] : t;
      return { ts, level: levelOf(msg), tag: 'esp', msg };
    }).filter((e) => LEVEL_RANK[e.level] >= min);
  }

  function createShim(env) {
    const { XA, store, host } = env;
    const now = env.now || (() => Date.now());
    let chain = Promise.resolve(), cache = null, schedCache = null, espHist = [], histNext = 0;
    // L'ESP ha un solo thread HTTP: una richiesta alla volta.
    const call = (method, path, body) => {
      const task = () => env.esp(method, path, body);
      const next = chain.then(task, task);
      chain = next.catch(() => {});
      return next;
    };
    const send = (method, path, body) => { cache = null; schedCache = null; return call(method, path, body); };
    // Più pagine/poll chiedono lo stato insieme: una lettura vale per 4 s.
    const getState = (fresh) => {
      if (!fresh && cache && now() - cache.at < 4000) return cache.p;
      const p = call('GET', '/api/state').then((st) => { noteSample(st); return st; });
      cache = { at: now(), p };
      p.catch(() => { if (cache && cache.p === p) cache = null; });
      return p;
    };

    // Storico temperatura/ventola/luci: lo tiene l'ESP (dal firmware 1.4.0 lo riprende da MQTT dopo un riavvio).
    // Quello raccolto da questo browser copre i firmware vecchi. Si mostrano gli ultimi 3 giorni.
    function noteSample(st) {
      const h = store.get('hist', []), last = h[h.length - 1];
      if (last && now() - last.at < HIST_EVERY_MS) return;
      h.push({ at: now(), tempC: num(st.temp), fan: st.fan && st.fan.rpm >= 0 ? st.fan.rpm : null, color: toColor(st.out || {}), mode: st.mode, effect: st.effect || null });
      store.set('hist', h.slice(-HIST_MAX));
    }
    let lampTz;
    async function history() {
      let samples = store.get('hist', []);
      try {
        // A pagine; dopo la prima volta si chiedono solo i campioni nuovi.
        for (let r, i = 0; i < 20 && (!r || r.next < r.seq); i++) {
          r = await call('GET', '/api/history?since=' + histNext);
          if (r.seq < histNext) { histNext = 0; r = null; continue; }  // l'ESP si e' riavviato
          // dopo un riavvio, o quando arriva lo storico da MQTT, i campioni tornano da capo: niente doppioni
          if (r.samples.length) espHist = espHist.filter((s) => s.at < r.samples[0].at * 1000);
          espHist.push(...r.samples.map((s) => ({ at: s.at * 1000, tempC: num(s.temp), fan: s.rpm >= 0 ? s.rpm : null, color: toColor(s), mode: s.mode, effect: s.effect || null })));
          espHist = espHist.slice(-HIST_MAX);
          histNext = r.next;
        }
      } catch (e) { /* firmware prima della 1.2.1: solo lo storico del browser */ }
      if (espHist.length) samples = [...samples.filter((s) => s.at < espHist[0].at), ...espHist].slice(-HIST_MAX);
      samples = samples.filter((s) => s.at > now() - HIST_MAX * HIST_EVERY_MS);
      if (!lampTz) try { lampTz = (await call('GET', '/api/config')).tz_name; } catch (e) { /* senza: fuso del browser */ }
      const range = (k) => { const v = samples.map((s) => s[k]).filter(Number.isFinite); return v.length ? { min: Math.min(...v), max: Math.max(...v), avg: v.reduce((a, b) => a + b, 0) / v.length } : null; };
      const th = { timezone: lampTz };
      if (!samples.length) return { samples, ...th };
      return { samples, ...th, stats: { temperature: range('tempC'), fan: range('fan'), sampleCount: samples.length, spanMinutes: Math.round((now() - samples[0].at) / 60000) } };
    }

    // Giornate salvate + ultima selezione dell'editor stanno nello stesso documento di /api/days.
    const loadDays = async () => { const d = await call('GET', '/api/days'); return { days: Array.isArray(d && d.days) ? d.days : [], reel: d && d.reel, mine: d && d.mine }; };
    async function saveDays(doc) {
      const body = JSON.stringify({ days: doc.days, ...(doc.reel && { reel: doc.reel }), ...(doc.mine && { mine: doc.mine }) });
      if (new TextEncoder().encode(body).length > DAYS_MAX) throw new HttpError(400, 'Spazio esaurito sull\'ESP (max ~3,8 KB tra giornate salvate e ultima selezione): elimina una giornata');
      await send('POST', '/api/days', JSON.parse(body));
    }

    const home = async (fresh) => {
      try {
        const st = await getState(fresh);
        return { status: statusOf(st), color: toColor(st.out || {}), base: toColor(st.base || st.out || {}), time: st.time || null, at: now(), ip: host, lampOff: lampOffOf(st) };
      } catch (e) {
        return { status: null, color: null, time: null, at: now(), ip: host, lampOff: false };
      }
    };

    async function compose(body) {
      const selection = XA.normalizeSelection(body.selection);
      if (!selection.length) return { ok: false, error: 'Selezione vuota' };
      const schedule = XA.composeSchedule(selection);
      if (!schedule.ColorTransitionList.length) return { ok: false, error: 'Composizione vuota' };
      const st = await getState(true);
      await send('POST', '/api/schedule', { ColorTransitionList: schedule.ColorTransitionList });
      todayCache = null;
      // Applicare una giornata annulla il colore manuale.
      if (st.mode === 'MANUAL') await send('POST', '/api/auto', {});
      const out = { ok: true, steps: schedule.Steps, selection };
      try { const doc = await loadDays(); doc.reel = { selection }; await saveDays(doc); }
      catch (e) { out.warning = 'Giornata applicata, ma la selezione non e\' stata salvata: ' + e.message; }
      return out;
    }

    async function postDayPreset({ name, fasce }) {
      if (!name || typeof name !== 'string') return { ok: false, error: 'Nome mancante' };
      if (!Array.isArray(fasce) || fasce.length < 2) return { ok: false, error: 'Minimo 2 fasce' };
      const reTime = /^([01]\d|2[0-3]):([0-5]\d)$/, clean = [];
      for (const f of fasce) {
        if (!f || !reTime.test(f.time) || !f.modelId) return { ok: false, error: 'Fascia non valida' };
        const [norm] = XA.normalizeSelection([{ modelId: String(f.modelId), time: f.time, color: f.color }]);
        const fascia = { label: String(f.label || '').slice(0, 24), time: f.time, modelId: norm.modelId };
        if (norm.color) fascia.color = norm.color;
        clean.push(fascia);
      }
      if (new Set(clean.map((f) => f.time)).size !== clean.length) return { ok: false, error: 'Orari duplicati' };
      const id = 'dp-' + now().toString(36), doc = await loadDays();
      doc.days.push({ id, name: name.slice(0, 40), fasce: clean });
      await saveDays(doc);
      return { ok: true, id };
    }

    async function oscSample(tol) {
      const st = await getState(), m = /(\d{2}):(\d{2}):(\d{2})/.exec(st.time || '');
      if (!m) throw new HttpError(500, 'Impossibile leggere l\'ora della lampada');
      if (!schedCache || now() - schedCache.at > 60000) schedCache = { at: now(), list: (await call('GET', '/api/schedule')).ColorTransitionList || [] };
      const eb = XA.expBase(st), k = eb ? 1 : (num(st.masterPower) ?? 100) / 100;
      const e = eb || XA.expectedAt(schedCache.list, +m[1] * 3600 + +m[2] * 60 + +m[3]);
      const cur = toColor(st.out || {});
      if (st.effect || st.mode === 'MANUAL') return { lampTime: st.time, current: { A: cur.Amber, B: cur.Blue, W: cur.White }, expected: null, deviation: 0, ok: true, effect: st.effect ? st.effect.name : null, manual: st.mode === 'MANUAL' };
      const expected = e && { Amber: r1(e.Amber * k), Blue: r1(e.Blue * k), White: r1(e.White * k) };
      const deviation = expected ? Math.max(...['Amber', 'Blue', 'White'].map((k) => Math.abs(cur[k] - expected[k]))) : 0;
      const L = (c) => ({ A: c.Amber, B: c.Blue, W: c.White });
      return { lampTime: st.time, current: L(cur), expected: expected && L(expected), deviation, ok: !expected || deviation <= tol };
    }

    // Giornata di oggi per la home: lista dell'ESP + fasce dell'editor (nomi), letti al massimo ogni minuto.
    let todayCache = null;
    async function today() {
      if (!todayCache || now() - todayCache.at > 60000) {
        const list = (await call('GET', '/api/schedule')).ColorTransitionList || [];
        let selection = [];
        try { const { reel } = await loadDays(); selection = (reel && Array.isArray(reel.selection)) ? XA.normalizeSelection(reel.selection) : []; } catch (e) { /* solo colori */ }
        todayCache = { at: now(), list, selection };
      }
      return { list: todayCache.list, selection: todayCache.selection };
    }

    function postFan({ mode, margin }) {
      const out = {};
      if (mode !== undefined) {
        if (mode !== 'auto' && mode !== 'margin') throw new HttpError(400, 'modo ventola non valido (auto|margin)');
        out.mode = mode;
      }
      if (margin !== undefined) {
        const m = Number(margin);
        if (!Number.isInteger(m) || m < 0 || m > 60) throw new HttpError(400, 'margine ventola non valido (0-60)');
        out.margin = m;
      }
      if (!Object.keys(out).length) throw new HttpError(400, 'serve mode e/o margin');
      return send('POST', '/api/fan', out);
    }

    async function getReels() {
      const { reel } = await loadDays();
      let sel = reel && reel.selection;
      // Prima di salvare una selezione: giornata inviata dalla vecchia interfaccia semplificata ({slots:[{t,id}]}).
      if (!Array.isArray(sel) || !sel.length) {
        try { sel = (await call('GET', '/api/schedule?src=1')).slots.map((x) => ({ modelId: x.id, time: x.t })); }
        catch (e) { sel = []; }
      }
      return { selection: XA.normalizeSelection(sel.length ? sel : XA.defaultSelection()) };
    }

    // Soprannome, tema e icona stanno nella lampada (firmware 1.7.0): chi la apre vede la stessa cosa. L'icona sta con la vasca, in tank.
    async function getLook() {
      const { nickname, theme } = await call('GET', '/api/config'); if (nickname === undefined) return {};
      const [now, { profile }] = [(await call('GET', '/api/tank')).tank, await call('GET', '/api/profile')], { icon = '', ...tank } = now ?? profile?.tank ?? {};
      return { nickname, theme, icon, tank: Object.keys(tank).length ? tank : null, features: profile?.features };
    }
    async function postLook({ nickname, theme, icon }) {
      if (icon === undefined) await send('POST', '/api/config', { nickname, theme });
      else await send('POST', '/api/tank', { tank: { ...(await getLook()).tank, ...(icon && { icon }) } });
      return OK;
    }
    async function getSettings() {
      let powerScale = 100, uiUrl = '', timezone, fanTarget;
      try { const cfg = await call('GET', '/api/config'); powerScale = Math.round(cfg.masterPower); uiUrl = cfg.ui_url || ''; timezone = cfg.tz_name; } catch (e) { /* ESP giu': mostra 100 */ }
      try { const t = (await getState(true)).cooling; if (t && Number.isFinite(t.target)) fanTarget = Math.round(t.target); } catch (e) { /* senza valore la pagina nasconde il campo */ }
      return { device: { ip: host, uiUrl, timezone }, powerScale, fanTarget };
    }
    async function postSettings({ device = {}, powerScale, fanTarget }) {
      const tz = device.timezone && { tz: XA.posixTz(device.timezone), tz_name: device.timezone };  // prima degli invii: puo' lanciare
      // L'ESP valida (http(s)://.../) e rifiuta con 400: l'errore arriva alla pagina.
      if (device.uiUrl) await send('POST', '/api/config', { ui_url: device.uiUrl });
      if (tz) { await send('POST', '/api/config', tz); lampTz = device.timezone; }
      if (powerScale !== undefined) {
        const ps = Number(powerScale);
        await send('POST', '/api/config', { masterPower: Number.isFinite(ps) ? clampInt(ps, 0, 100) : 100 });
      }
      if (fanTarget !== undefined) {
        const t = Number(fanTarget);
        if (!Number.isInteger(t) || t < 30 || t > 45) throw new HttpError(400, 'temperatura obiettivo non valida (30-45)');
        await send('POST', '/api/fan', { target: t });
      }
      return OK;
    }

    const OK = { ok: true };
    const DAY_PRESETS = '/api/schedule/daypresets';
    // 'METODO /percorso' -> (body, query) => JSON della risposta.
    const routes = {
      'GET /api/ping': () => getState().then(() => ({ online: true, at: now(), error: null }), (e) => ({ online: false, at: null, error: e.message })),
      'GET /api/home': (b, q) => home(q.has('fresh')),
      'GET /api/lampinfo': () => home(true),
      'GET /api/today': today,
      'GET /api/lampstatus/history': () => history(),

      'GET /api/color': async () => { const st = await getState(); return toColor(st.base || st.out || {}); },
      'POST /api/color': async (b) => {
        const hold = Math.round(Number(b.holdMin)), fade = Number(b.fadeMs);
        await send('POST', '/api/color', { A: clamp1(b.Amber), B: clamp1(b.Blue), W: clamp1(b.White), ...(hold > 0 && { hold_min: Math.min(hold, 1440) }), ...(Number.isFinite(fade) && fade >= 0 && { fade_ms: clampInt(fade, 0, 600000) }) });
        return OK;
      },
      'POST /api/color/auto': async () => { await send('POST', '/api/auto', {}); return OK; },
      'GET /api/power': async () => ({ lampOff: lampOffOf(await getState()) }),
      'POST /api/power': async ({ on }) => {
        if (on) await send('POST', '/api/auto', {});
        else await send('POST', '/api/color', { A: 0, B: 0, W: 0, hold_min: 0, keep_exp: true });  // spegnere non ferma il ciclo experimental
        return { ok: true, lampOff: !on };
      },
      'POST /api/effect': (b) => {
        if (!EFFECTS.includes(b.name)) throw new HttpError(400, 'effetto sconosciuto');
        const pct = (v) => Number.isFinite(Number(v)) ? clampInt(v, 0, 100) : 50;
        return send('POST', '/api/effect', { name: b.name, intensity: pct(b.intensity), speed: pct(b.speed), duration_s: clampInt(b.durationMin, 0, 10080) * 60 });
      },
      'POST /api/effect/stop': async () => { await send('POST', '/api/effect/stop', {}); return OK; },
      'POST /api/fan': postFan,
      'POST /api/thermal/unlock': () => send('POST', '/api/thermal/unlock', {}),

      'GET /api/schedule/reels': getReels,
      'POST /api/schedule/compose': compose,
      [`GET ${DAY_PRESETS}`]: async () => ({ presets: (await loadDays()).days.map((d) => ({ ...d, fasce: XA.normalizeSelection(d.fasce) })) }),
      [`POST ${DAY_PRESETS}`]: postDayPreset,

      'GET /api/look': getLook,
      'POST /api/look': postLook,
      'GET /api/settings': getSettings,
      'POST /api/settings': postSettings,
      'POST /api/settings/test-connection': () => getState(true).then(() => ({ ok: true, connected: true }), (e) => ({ ok: false, connected: false, error: e.message })),

      'GET /api/logs': async (b, q) => {
        let since = store.get('logSince', 0), r = await call('GET', '/api/log?since=' + since);
        if (since && r.seq < since) { store.set('logSince', 0); r = await call('GET', '/api/log?since=0'); }
        return { logs: mapLogs(r.lines || [], q.get('level') || '', now()) };
      },
      'POST /api/logs/clear': async () => { store.set('logSince', (await call('GET', '/api/log?since=999999999')).seq); return OK; },
      'GET /api/oscilloscope/sample': (b, q) => oscSample(clampInt(q.get('tol') ?? 8, 0, 100)),

      // Cicli experimental: li conta e li applica l'ESP.
      'GET /api/experimental': () => call('GET', '/api/experimental'),
      'POST /api/experimental/acclimation': (b) => send('POST', '/api/experimental/acclimation', b),
      'POST /api/experimental/treatment': (b) => send('POST', '/api/experimental/treatment', b)
    };

    async function deleteDay(id) {
      const doc = await loadDays();
      doc.days = doc.days.filter((d) => d.id !== id);
      await saveDays(doc);
      return OK;
    }

    // Ritorna il JSON della risposta; lancia HttpError per gli stati d'errore.
    async function handle(method, url, body) {
      const u = new URL(url, 'http://x'), p = u.pathname;
      if (method === 'DELETE' && p.startsWith(DAY_PRESETS + '/')) return deleteDay(decodeURIComponent(p.slice(DAY_PRESETS.length + 1)));
      const route = routes[method + ' ' + p];
      if (!route) throw new HttpError(404, 'non disponibile sull\'ESP: ' + method + ' ' + p);
      return route(body || {}, u.searchParams);
    }

    return { handle };
  }

  const api = { createShim, statusOf, lampOffOf, mapLogs, HttpError };
  if (typeof module !== 'undefined' && module.exports) { module.exports = api; return; }

  // ---- browser: installa il wrapper di fetch ----
  const nativeFetch = root.fetch.bind(root);
  root.xaFetch = nativeFetch;   // per configurazione e aggiornamenti, che parlano con l'ESP senza traduzioni
  const store = {
    get: (k, d) => { try { const v = root.localStorage.getItem('xaqua.' + k); return v === null ? d : JSON.parse(v); } catch (e) { return d; } },
    set: (k, v) => { try { root.localStorage.setItem('xaqua.' + k, JSON.stringify(v)); } catch (e) { /* quota */ } }
  };
  async function esp(method, path, body) {
    const ctrl = new AbortController(), timer = setTimeout(() => ctrl.abort(), 8000);
    try {
      const r = await nativeFetch(path, { method, signal: ctrl.signal, ...(body !== undefined && { headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }) });
      const text = await r.text();
      let j = null;
      try { j = text.trim() ? JSON.parse(text) : null; } catch (e) { throw new HttpError(502, 'risposta non JSON dall\'ESP'); }
      if (!r.ok) throw new HttpError(r.status, (j && j.error) || 'HTTP ' + r.status);
      return j;
    } catch (e) {
      throw e instanceof HttpError ? e : new HttpError(502, e.name === 'AbortError' ? 'timeout' : (e.message || 'ESP non raggiungibile'));
    } finally { clearTimeout(timer); }
  }
  const shim = createShim({ esp, XA: root.XA, store, host: root.location.host });
  root.fetch = function (input, init) {
    const url = typeof input === 'string' ? input : input && input.url;
    if (typeof url !== 'string' || !url.startsWith('/api')) return nativeFetch(input, init);
    const method = ((init && init.method) || 'GET').toUpperCase();
    let body; try { body = init && typeof init.body === 'string' ? JSON.parse(init.body) : undefined; } catch (e) { body = undefined; }
    const reply = (status, j) => new Response(JSON.stringify(j), { status, headers: { 'Content-Type': 'application/json' } });
    return shim.handle(method, url, body).then((j) => reply(200, j), (e) => reply(e.status || 500, { error: e.message }));
  };
})(typeof window !== 'undefined' ? window : globalThis);
