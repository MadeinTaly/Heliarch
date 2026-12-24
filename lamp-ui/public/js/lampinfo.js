'use strict';
// Pagina Lampada: stato del controller, ventola, failsafe, storico temperatura e luci.

Pages.lampinfo = function ({ byId, every }) {
  const RESET_REASONS = { 1: 'Accensione', 2: 'Reset esterno', 3: 'Riavvio software', 4: 'Panic', 5: 'Watchdog interrupt', 6: 'Watchdog task', 7: 'Watchdog', 8: 'Deep sleep', 9: 'Brownout' };

  let crit = 60;  // soglia del failsafe, letta dalla lampada

  function setText(id, text) { byId(id).textContent = text; }
  function fxLabel(e) { const n = e && (e.name || e); return n ? FX_NAMES[n] || n : 'Nessuno'; }
  function fmtNum(v, d, unit) { return typeof v === 'number' ? v.toFixed(d).replace('.', ',') + (unit || '') : '—'; }

  function fmtDuration(sec) {
    if (typeof sec !== 'number') return '—';
    const d = Math.floor(sec / 86400), h = Math.floor(sec % 86400 / 3600), m = Math.floor(sec % 3600 / 60);
    return d > 0 ? d + ' g ' + h + ' h' : h > 0 ? h + ' h ' + m + ' min' : m + ' min ' + (sec % 60) + ' s';
  }

  function renderStatus(data) {
    if (data.ip) {
      byId('esp-link').href = 'http://' + data.ip + '/';
      byId('esp-log-link').href = 'http://' + data.ip + '/log';
    }
    const st = data.status;
    if (!st) {
      setText('thermal-state', 'Lampada non raggiungibile');
      setText('thermal-limits', 'I valori qui sotto sono gli ultimi letti.');
      byId('lp-thermal').dataset.tone = 'danger';
      return;
    }
    const cool = st.cooling || {}, fan = st.fan || {}, th = st.thermal;

    setText('esp-fw', st.fw || '—');
    setText('esp-mode', st.mode === 'MANUAL'
      ? 'Colore manuale' + (st.manualLeftS > 0 ? ', ancora per ' + fmtDuration(st.manualLeftS) : '')
      : st.mode === 'AUTO' ? 'Giornata' : (st.mode || '—'));
    setText('esp-effect', fxLabel(st.effect));
    setText('esp-schedule', st.schedule ? st.schedule.steps + ' punti (' + st.schedule.hash + ')' : '—');
    setText('esp-uptime', fmtDuration(st.uptime));
    setText('esp-rssi', typeof st.rssi === 'number' ? st.rssi + ' dBm' : '—');
    setText('esp-reset', st.resetReason === undefined ? '—' : (RESET_REASONS[st.resetReason] || 'Codice ' + st.resetReason));

    setText('stat-temp', fmtNum(st.Temperature, 1, ' °C'));
    setText('stat-fan', typeof st.FanPct === 'number' ? (st.FanPct ? st.FanPct + '%' : 'Ferma') : '—');
    setText('stat-fan-rpm', fmtNum(st.FanSpeed, 0, ' al minuto'));
    setText('stat-time', data.time || '—');

    const modeEl = byId('fan-mode'), marginEl = byId('fan-margin');
    if (fan.mode && document.activeElement !== modeEl) modeEl.value = fan.mode;
    if (typeof fan.margin === 'number' && document.activeElement !== marginEl) { marginEl.value = fan.margin; setText('fan-margin-val', fan.margin + '%'); }
    byId('fan-margin-box').hidden = modeEl.value !== 'margin';
    setText('fan-need', typeof fan.need === 'number'
      ? 'Minimo calcolato ' + fan.need + '%.' + (typeof fan.forced === 'number' ? ' Forzata al ' + fan.forced + '% per la taratura.' : '') + (fan.mode === 'auto' ? ' In automatico si ferma quando non serve.' : '')
      : '');
    setText('cool-state', cool.calibrated ? 'Fatta' : 'Da fare');
    setText('cool-quality', cool.quality >= 0 ? cool.quality + '%' : '—');
    setText('cool-k', Object.entries(cool.k || {}).filter(([, v]) => v !== null).map(([lv, v]) => lv + '%: ' + fmtNum(v, 1)).join('; ') || '—');
    setText('cool-amb', fmtNum(cool.t_amb, 1, ' °C'));

    const stateEl = byId('thermal-state');
    if (!th) { stateEl.textContent = 'Protezione termica: stato non disponibile'; }
    else {
      if (typeof th.crit === 'number') crit = th.crit;
      [byId('lp-thermal').dataset.tone, , stateEl.textContent] = tempState(st);
      setText('thermal-limits', 'La protezione scatta a ' + fmtNum(th.crit, 0, ' °C') + ' e rientra sotto ' + fmtNum(th.ok, 0, ' °C') + '.');
    }
    byId('btn-unlock').hidden = !(th && th.lock);
  }

  // fresh = lettura vera dall'ESP (apertura pagina, dopo un'azione); altrimenti basta la cache dello shim.
  async function loadLampInfo(fresh) {
    try { renderStatus(await fetchJson(fresh ? '/api/lampinfo' : '/api/home')); }
    catch (e) { showToast('Errore caricamento info', 'error'); }
  }

  async function saveFan() {
    const mode = byId('fan-mode').value;
    byId('fan-margin-box').hidden = mode !== 'margin';
    try {
      await postJson('/api/fan', { mode, margin: Number(byId('fan-margin').value) });
      showToast('Ventola impostata', 'success');
      await loadLampInfo(true);
    } catch(e) { showToast('Errore: ' + e.message, 'error'); }
  }

  async function unlockThermal() {
    if (!confirm("Sbloccare la protezione termica? Controlla prima che la ventola giri.")) return;
    try {
      await postJson('/api/thermal/unlock', {});
      showToast('Protezione sbloccata', 'success');
      await loadLampInfo(true);
    } catch(e) { showToast('Errore: ' + e.message, 'error'); }
  }

  async function loadHistory() {
    try {
      const data = await fetchJson('/api/lampstatus/history');
      tz = data.timezone;
      drawTemperature(data);
      drawLight(data.samples);
    } catch (e) { console.warn('storico non disponibile', e); }
  }

  let tz;  // fuso della lampada, dallo storico
  const hhmm = (at) => new Date(at).toLocaleTimeString('it-IT', { hour: '2-digit', minute: '2-digit', timeZone: tz });

  // Tacche a ore intere della lampada; oltre un giorno e mezzo, una per ogni mezzanotte col nome del giorno.
  function timeTicks(from, to, most) {
    const f = new Intl.DateTimeFormat('it-IT', { weekday: 'short', hour: '2-digit', minute: '2-digit', hourCycle: 'h23', timeZone: tz }), hours = (to - from) / 36e5, all = [];
    for (let at = Math.ceil(from / 9e5) * 9e5; at <= to; at += 9e5) {
      const p = Object.fromEntries(f.formatToParts(at).map((x) => [x.type, x.value]));
      if (p.minute === '00') all.push({ at, hour: +p.hour, day: p.weekday });
    }
    if (hours > 36) return all.filter((t) => t.hour === 0).map((t) => ({ at: t.at, label: t.day }));
    const every = [1, 2, 3, 6].find((n) => hours / n <= most) || 12, some = all.filter((t) => t.hour % every === 0);
    return some.length > 1 ? some.map((t) => ({ at: t.at, label: t.hour + ':00' })) : [from, to].map((at) => ({ at, label: hhmm(at) }));
  }

  // Assi, griglia ed etichette (valori a sinistra, ore in basso). Ritorna ctx, bordi e scale x(istante), y(valore).
  function chartFrame(id, samples, { min, max, step, unit }) {
    const canvas = byId(id), rect = canvas.getBoundingClientRect(), ctx = canvas.getContext('2d');
    const css = getComputedStyle(document.documentElement), dpr = window.devicePixelRatio || 1;
    canvas.width = rect.width * dpr;
    canvas.height = rect.height * dpr;
    ctx.scale(dpr, dpr);
    const left = 44, right = rect.width - 1, top = 10, bottom = rect.height - 26;
    const from = samples[0].at, span = Math.max(1, samples[samples.length - 1].at - from);
    const x = (at) => left + (at - from) / span * (right - left);
    const y = (v) => bottom - ((v - min) / (max - min)) * (bottom - top);

    ctx.font = '12px Archivo, system-ui, sans-serif';
    ctx.fillStyle = css.getPropertyValue('--app-muted');
    ctx.strokeStyle = css.getPropertyValue('--app-border');
    ctx.textAlign = 'right';
    ctx.textBaseline = 'middle';
    for (let v = min; v <= max; v += step) {
      ctx.fillText(v + unit, left - 8, y(v));
      ctx.beginPath();
      ctx.moveTo(left, y(v)); ctx.lineTo(right, y(v));
      ctx.stroke();
    }

    ctx.textBaseline = 'top';
    ctx.textAlign = 'center';
    for (const { at, label } of timeTicks(from, from + span, rect.width < 500 ? 4 : 8)) {
      const half = ctx.measureText(label).width / 2;
      ctx.beginPath();
      ctx.moveTo(x(at), top); ctx.lineTo(x(at), bottom);
      ctx.stroke();
      ctx.fillText(label, Math.min(Math.max(x(at), left + half), right - half), bottom + 9);
    }
    return { ctx, left, right, x, y };
  }
  function drawLine(ctx, color, points) {
    ctx.strokeStyle = color;
    ctx.lineWidth = 2;
    ctx.lineJoin = 'round';
    ctx.beginPath();
    points.forEach(([x, y, gap]) => gap ? ctx.moveTo(x, y) : ctx.lineTo(x, y));
    ctx.stroke();
  }

  // Buco di oltre 30 minuti (lampada spenta, nessuno collegato): la linea si interrompe.
  const gapAt = (samples, i) => i > 0 && samples[i].at - samples[i - 1].at > 18e5;

  function drawTemperature({ samples: all, stats }) {
    const samples = all.filter((s) => typeof s.tempC === 'number');
    byId('chart-no-data').hidden = samples.length > 0;
    if (!samples.length) return;

    const temp = stats.temperature, span = stats.spanMinutes, hours = Math.floor(span / 60);
    ['min', 'avg', 'max'].forEach((k) => setText('stat-temp-' + k, fmtNum(temp[k], 1, ' °C')));
    setText('chart-span', hours >= 48 ? 'Ultimi ' + Math.round(hours / 24) + ' giorni.' : 'Ultime letture: ' + (hours > 0 ? hours + ' h ' : '') + (span % 60) + ' min.');

    const step = [1, 2, 5, 10].find((n) => (temp.max - temp.min) / n <= 5) || 20, min = Math.floor(temp.min / step) * step, max = Math.max(Math.ceil(temp.max / step) * step, min + step);
    const { ctx, left, right, x, y } = chartFrame('tempChart', samples, { min, max, step, unit: '°' });
    if (crit <= max) {
      ctx.setLineDash([5, 5]);
      drawLine(ctx, '#d9534a', [[left, y(crit)], [right, y(crit)]]);
      ctx.setLineDash([]);
    }
    drawLine(ctx, '#e0962f', samples.map((s, i) => [x(s.at), y(s.tempC), gapAt(samples, i)]));
  }

  const LIGHT_COLORS = { Amber: '#e0962f', Blue: '#4a86e8', White: '#93a3a8' };
  function drawLight(samples) {
    byId('light-no-data').hidden = samples.length > 0;
    if (!samples.length) return;
    const { ctx, x, y } = chartFrame('lightChart', samples, { min: 0, max: 100, step: 25, unit: '%' });
    Object.entries(LIGHT_COLORS).forEach(([ch, color]) => drawLine(ctx, color, samples.map((s, i) => [x(s.at), y(s.color[ch]), gapAt(samples, i)])));

    // Modo ed effetti spiegano gli scarti dalla schedule: non sono guasti.
    const last = samples[samples.length - 1], at = ' alle ' + hhmm(last.at);
    setText('light-drift', last.mode && last.mode !== 'AUTO' ? 'Colore manuale' + at + ': la lampada non segue la giornata.'
      : last.effect ? 'Effetto ' + fxLabel(last.effect) + at + ': i canali variano rispetto alla giornata.' : '');
  }

  loadLampInfo(true);
  loadHistory();
  every(() => { loadLampInfo(false); loadHistory(); }, 60000);

  byId('fan-mode').onchange = saveFan;
  byId('fan-margin').onchange = saveFan;
  byId('fan-margin').oninput = (e) => setText('fan-margin-val', e.target.value + '%');
  byId('btn-unlock').onclick = unlockThermal;
};
