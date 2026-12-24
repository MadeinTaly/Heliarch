'use strict';
// Oscilloscopio: colore della lampada vs valore atteso dalla giornata. Un campione al minuto, grafico con gli ultimi 40.

Pages.oscilloscope = function ({ byId: $, every, signal }) {
  const HISTORY_SIZE = 40;
  const POLL_INTERVAL = 60000;
  const COLORS = { A: '#e0962f', B: '#4a86e8', W: '#93a3a8' };

  let history = [];
  const canvas = $('osc-canvas'), ctx = canvas.getContext('2d');

  function resizeCanvas() {
    const rect = canvas.getBoundingClientRect();
    canvas.width = rect.width * (window.devicePixelRatio || 1);
    canvas.height = rect.height * (window.devicePixelRatio || 1);
    ctx.scale(window.devicePixelRatio || 1, window.devicePixelRatio || 1);
  }

  function drawGraph() {
    canvas.parentElement.hidden = history.length < 2;
    if (history.length < 2) return;
    resizeCanvas();  // gli stili possono arrivare dopo l'apertura della pagina
    const dpr = window.devicePixelRatio || 1, w = canvas.width / dpr, h = canvas.height / dpr;
    const css = getComputedStyle(document.documentElement);
    const left = 40, right = w - 8, top = 10, bottom = h - 10;
    const x = (i) => left + i / (HISTORY_SIZE - 1) * (right - left), y = (v) => bottom - v / 100 * (bottom - top);

    ctx.font = '12px Archivo, system-ui, sans-serif';
    ctx.textAlign = 'right';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = css.getPropertyValue('--app-muted');
    ctx.strokeStyle = css.getPropertyValue('--app-border');
    for (let v = 0; v <= 100; v += 25) {
      ctx.fillText(v + '%', left - 8, y(v));
      ctx.beginPath(); ctx.moveTo(left, y(v)); ctx.lineTo(right, y(v)); ctx.stroke();
    }

    const series = (key, ch) => {
      ctx.beginPath();
      let pen = false;  // campioni senza valore atteso (effetto in corso): la linea si interrompe
      history.forEach((s, i) => {
        if (!s[key]) { pen = false; return; }
        if (pen) ctx.lineTo(x(i), y(s[key][ch])); else ctx.moveTo(x(i), y(s[key][ch]));
        pen = true;
      });
      ctx.stroke();
    };
    ctx.lineWidth = 2;
    ctx.lineJoin = 'round';
    Object.entries(COLORS).forEach(([ch, color]) => {
      ctx.strokeStyle = color;
      ctx.globalAlpha = .55; ctx.setLineDash([5, 4]); series('expected', ch);
      ctx.globalAlpha = 1; ctx.setLineDash([]); series('current', ch);
    });
  }

  const pct = (v) => String(v).replace('.', ',') + '%';
  function updateUI(sample) {
    const time = /\d{2}:\d{2}:\d{2}/.exec(sample.lampTime || '');
    if (time) $('osc-time').textContent = time[0];
    $('osc-dev').textContent = sample.deviation.toFixed(1).replace('.', ',') + ' punti';
    $('osc-badge').dataset.tone = sample.ok ? 'ok' : 'danger';
    $('osc-ok-text').textContent = sample.effect ? 'Effetto in corso: nessun confronto' : sample.manual ? 'Lampada in manuale o spenta: nessun confronto' : sample.ok ? 'La lampada segue la giornata' : 'La lampada è fuori tolleranza';
    [['am', 'A'], ['bl', 'B'], ['wh', 'W']].forEach(([id, ch]) => {
      $(`osc-${id}-real`).textContent = pct(sample.current[ch]);
      $(`osc-${id}-exp`).textContent = sample.expected ? pct(sample.expected[ch]) : '—';
    });
    $('osc-count').textContent = history.length;
  }

  async function sample() {
    if (!$('osc-running').checked) return;

    try {
      const tol = parseInt($('osc-tol').value, 10);
      const r = await fetch(`/api/oscilloscope/sample?tol=${Number.isNaN(tol) ? 8 : tol}`);
      const data = await r.json();  // niente fetchJson: ok = false qui vuol dire "fuori tolleranza"
      if (!r.ok) throw new Error(data.error);

      history = [...history, data].slice(-HISTORY_SIZE);
      updateUI(data);
      drawGraph();
    } catch (e) {
      $('osc-badge').dataset.tone = 'danger';
      $('osc-ok-text').textContent = 'Lampada non raggiungibile';
    }
  }

  window.addEventListener('resize', drawGraph, { signal });
  $('osc-running').onchange = sample;
  $('osc-tol').onchange = sample;
  sample();
  every(sample, POLL_INTERVAL);
};
