'use strict';
// Pagina Colore: popup "Scegli un tipo" -> carica i valori del tipo negli slider (poi Applica).
function initTypePicker($, setSlider) {
  var TYPES = window.PAGE_DATA.types;
  var dlg = $('type-dialog'), grid = $('type-grid'), loaded = $('color-loaded'), opener = $('btn-types');

  function tile(t) {
    var b = document.createElement('button');
    b.type = 'button'; b.dataset.id = t.id;
    b.className = 'cl-tile';
    var sw = document.createElement('span');
    sw.style.background = lightTint(t.color || {}) || '#0a1230';
    var name = document.createElement('span'), c = t.color || {}, levels = document.createElement('small'); name.textContent = t.label;
    levels.className = 'now-ch lp-legend';
    [['a', 'Ambra ', c.Amber], ['b', 'Blu ', c.Blue], ['w', 'Bianco ', c.White]].forEach(function (k) {
      var i = document.createElement('i'), who = document.createElement('span'); who.className = 'sr-only'; who.textContent = k[1];
      i.className = 'ch-' + k[0]; i.append(who, String(k[2] || 0).replace('.', ',')); levels.append(i);
    });
    name.append(levels);
    b.append(sw, name);
    return b;
  }
  function list(items) {
    var g = document.createElement('div'); g.className = 'cl-tiles';
    items.forEach(function (t) { g.appendChild(tile(t)); });
    return g;
  }
  var order = [], by = {};
  TYPES.forEach(function (t) { if (t.group && !by[t.group]) { by[t.group] = []; order.push(t.group); } if (t.group) by[t.group].push(t); });
  grid.appendChild(list(TYPES.filter(function (t) { return !t.group; })));
  order.forEach(function (g) {
    var h = document.createElement('h3'); h.textContent = g;
    grid.append(h, list(by[g]));
  });

  opener.addEventListener('click', function () { dlg.showModal(); });
  $('type-close').addEventListener('click', function () { dlg.close(); });
  dlg.addEventListener('click', function (e) { if (e.target === dlg) dlg.close(); });
  grid.addEventListener('click', function (e) {
    var b = e.target.closest('button[data-id]'); if (!b) return;
    var t = TYPES.find(function (x) { return x.id === b.dataset.id; }), c = t.color || {};
    setSlider('amber', c.Amber); setSlider('blue', c.Blue); setSlider('white', c.White);
    loaded.textContent = t.label + ($('live-mode').checked ? ' inviato alla lampada' : ' pronto: premi Applica colore');
    dlg.close();
  });
  ['amber', 'blue', 'white'].forEach(function (k) { $('slider-' + k).addEventListener('input', function () { loaded.textContent = ''; }); });
}
