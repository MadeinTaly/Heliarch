'use strict';
// Barra di stato in cima a ogni pagina: connessione, failsafe termico, modo, effetto. Unica lettura periodica dello stato:
// ogni risposta esce come evento 'xa:state' (detail = /api/home), cosi' interruttore e pagine non interrogano la lampada per conto loro.

(function () {
  const bar = document.getElementById('live-bar');
  const FX = { clouds: 'Nuvole', rain: 'Pioggia', lightning: 'Fulmini', storm: 'Temporale', ripple: 'Riflessi', fog: 'Nebbia' };
  const mins = (s) => { const m = Math.max(1, Math.round(s / 60)); return m >= 60 ? Math.floor(m / 60) + ' h ' + m % 60 + ' min' : m + ' min'; };
  let last = null, busy = false, lastAt = 0;

  function chip(tone, text, action) {
    const el = document.createElement('div');
    el.className = 'live-chip live-' + tone;
    const t = document.createElement('span'); t.textContent = text; el.append(t);
    if (action) {
      const b = document.createElement('button'); b.type = 'button'; b.className = 'live-action'; b.textContent = action.label;
      b.onclick = async () => {
        b.disabled = true;
        try { await postJson(action.url, action.body || {}); showToast(action.done, 'success'); }
        catch (e) { showToast('Errore: ' + e.message, 'error'); }
        finally { b.disabled = false; }
      };
      el.append(b);
    }
    return el;
  }

  function render(d) {
    const st = d && d.status, chips = [];
    if (!st) chips.push(chip('danger', 'Lampada non raggiungibile: riprovo ogni pochi secondi'));
    else {
      const th = st.thermal || {};
      if (th.lock) chips.push(chip('danger', 'Blocco termico: luci spente finché non sblocchi', { label: 'Sblocca', url: '/api/thermal/unlock', done: 'Blocco rimosso' }));
      else if (th.trip) chips.push(chip('danger', `Troppo caldo${st.Temperature != null ? ' (' + st.Temperature.toFixed(1) + ' °C)' : ''}: luci spente, ventola al 100%`));
      else if (th.sensor_lost) chips.push(chip('warn', 'Sensore temperatura muto: luci limitate al 50%, ventola al 100%'));
      if (!st.timeOk) chips.push(chip('warn', 'Ora della lampada assente: la giornata segue l\'orologio interno'));
      if (d.lampOff) chips.push(chip('muted', 'Lampada spenta', { label: 'Accendi', url: '/api/power', body: { on: true }, done: 'Lampada accesa' }));
      else if (st.mode === 'MANUAL') chips.push(chip('info', 'Colore manuale' + (st.manualLeftS > 0 ? ', torna alla giornata tra ' + mins(st.manualLeftS) : ''), { label: 'Torna alla giornata', url: '/api/color/auto', done: 'Giornata ripresa' }));
      else if (st.exp && st.exp.active) chips.push(chip('accent', `Ciclo experimental: luce ${st.exp.factor}%` + (st.exp.cut_min ? `, fotoperiodo −${st.exp.cut_min} min` : '')));

      const fx = st.effect;
      if (fx) chips.push(chip('accent', `Effetto ${FX[fx.name] || fx.name}${fx.source === 'schedule' ? ' (dalla giornata)' : ''}${fx.stopping ? ', in uscita' : fx.remaining_s > 0 ? ', ' + mins(fx.remaining_s) : ''}`,
        fx.source === 'manual' && !fx.stopping ? { label: 'Ferma', url: '/api/effect/stop', done: 'Effetto in uscita' } : null));
    }
    // In home modo ed effetto stanno gia' nella pagina: qui solo gli allarmi.
    const home = !location.hash || location.hash === '#/';
    const show = home ? chips.filter((c) => /live-(danger|warn)/.test(c.className)) : chips;
    // Nodi riusati: la regione non si rilegge a ogni giro e il tasto non perde il fuoco.
    const sig = (el) => el.className + (el.querySelector('button')?.textContent || '');
    show.forEach((c, i) => {
      const old = bar.children[i];
      if (!old) bar.append(c);
      else if (sig(old) !== sig(c)) old.replaceWith(c);
      else if (old.firstChild.textContent !== c.firstChild.textContent) old.firstChild.textContent = c.firstChild.textContent;
    });
    while (bar.children.length > show.length) bar.lastChild.remove();
    bar.hidden = !show.length;
  }

  async function poll(fresh) {
    if (busy) return;
    busy = true; lastAt = Date.now();
    let d;
    try { d = await fetchJson(fresh ? '/api/home?fresh=1' : '/api/home'); } catch (e) { d = { status: null }; }
    busy = false;
    last = d;
    render(d);
    window.dispatchEvent(new CustomEvent('xa:state', { detail: d }));
  }
  window.liveState = () => last;

  // Dopo un comando lo stato si rilegge subito (al massimo una volta al secondo: le barre in tempo reale mandano spesso).
  let pending = null;
  window.addEventListener('xa:changed', () => {
    if (pending) return;
    pending = setTimeout(() => { pending = null; poll(true); }, Math.max(300, 1000 - (Date.now() - lastAt)));
  });
  window.addEventListener('hashchange', () => { if (last) render(last); });
  document.addEventListener('visibilitychange', () => { if (!document.hidden) poll(true); });
  setInterval(() => { if (!document.hidden) poll(); }, 5000);
  poll();
})();
