'use strict';
// Log dell'ESP: righe colorate per livello, filtro, svuota, auto-refresh.

Pages.logs = function ({ byId: $, every }) {
  function el(tag, cls, html) { var e = document.createElement(tag); if (cls) e.className = cls; if (html != null) e.innerHTML = html; return e; }

  var FILTERS = [
    { key: '', label: 'Tutti' },
    { key: 'info', label: 'Da info in su' },
    { key: 'warn', label: 'Avvisi ed errori' },
    { key: 'error', label: 'Solo errori' }
  ];
  var active = '';

  var LEVEL = { debug: 'Debug', info: 'Info', warn: 'Avviso', error: 'Errore' };

  function hhmmss(ts) { try { return new Date(ts).toTimeString().slice(0, 8); } catch (e) { return ''; } }

  function render(logs) {
    var list = $('log-list'); list.innerHTML = '';
    $('log-empty').hidden = !!logs.length;
    // più recenti in cima
    logs.slice().reverse().forEach(function (e) {
      var row = el('div', 'lg-row');
      row.dataset.level = e.level;
      row.append(el('time', '', hhmmss(e.ts)), el('b', '', LEVEL[e.level] || LEVEL.info), el('span', '', escapeHtml(e.msg)));
      list.appendChild(row);
    });
  }

  function load() {
    var q = active ? ('?level=' + active) : '';
    fetchJson('/api/logs' + q).then(function (d) { render(d.logs || []); }).catch(function () {});
  }

  function renderFilters() {
    var box = $('log-filters'); box.innerHTML = '';
    FILTERS.forEach(function (f) {
      var b = el('button', 'pg-chip', f.label);
      b.type = 'button'; b.setAttribute('aria-pressed', f.key === active);
      b.onclick = function () { active = f.key; renderFilters(); load(); };
      box.appendChild(b);
    });
  }

  renderFilters();
  load();
  $('log-clear').onclick = function () {
    postJson('/api/logs/clear').then(load, function (e) { showToast('Errore: ' + e.message, 'error'); });
  };
  every(function () { if ($('log-auto').checked) load(); }, 4000);
};
