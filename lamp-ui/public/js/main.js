'use strict';
// Navigazione: riquadro "adesso" della sidebar (modo, canali, luce) e interruttore della lampada, da 'xa:state' di livebar.js.

(function () {
  const $ = (sel) => document.querySelector(sel);
  const num = (v) => { v = Math.max(0, Math.min(100, v || 0)); return v >= 10 ? Math.round(v) : String(v).replace('.', ','); };
  let heldUntil = 0;  // dopo un clic l'interruttore non si fa riscrivere da una lettura vecchia

  window.addEventListener('xa:state', ({ detail: d }) => {
    const st = d.status, now = $('.app-now');
    if (!now) return;
    now.dataset.state = !st ? 'offline' : d.lampOff ? 'off' : 'on';
    $('.now-mode').textContent = !st ? 'Non raggiungibile' : d.lampOff ? 'Spenta' : st.mode === 'MANUAL' ? 'Colore manuale'
      : st.exp && st.exp.active ? 'Ciclo experimental' : 'Giornata';
    const c = d.color || {};
    $('.now-ch .ch-a .now-v').textContent = st ? num(c.Amber) : '—';
    $('.now-ch .ch-b .now-v').textContent = st ? num(c.Blue) : '—';
    $('.now-ch .ch-w .now-v').textContent = st ? num(c.White) : '—';
    now.style.setProperty('--now-light', (st && !d.lampOff && lightTint(c)) || 'transparent');
    $('#power-toggle').disabled = !st;
    if (st && Date.now() > heldUntil) $('#power-toggle').checked = !d.lampOff;
  });

  window.togglePower = function (on) {
    const sw = $('#power-toggle');
    if (sw) sw.checked = on;
    heldUntil = Date.now() + 3000;
    postJson('/api/power', { on })
      .then(() => showToast(on ? 'Lampada accesa' : 'Lampada spenta', 'success'))
      .catch((e) => { if (sw) sw.checked = !on; showToast('Errore: ' + e.message, 'error'); });
  };
})();
