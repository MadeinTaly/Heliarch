'use strict';
// Pagina Schedule: colla tra <day-rhythm> (libreria dayrhythm) e le API della lampada.
// Ogni slot ha un ASSET = colore fisso (tabelle dell'app originale), che non dipende dall'ora.
// Ritoccando i cursori di uno slot diventa 'custom': il colore viaggia nello slot (values -> color).
// Il bottone Applica e' della pagina: change -> dirty, click -> POST /api/schedule/compose.
Pages.schedule = function (ctx) {
  var SM = window.PAGE_DATA.sm, ASSETS = SM.models;
  var $ = ctx.byId, el = $('sm-timeline');

  var assetOf = function (id) { return ASSETS.find(function (a) { return a.id === id; }); };
  var toSlot = function (t, mid, id, label, values) { return { id: id, time: t, model: mid, label: label || undefined, values: values || undefined }; };
  var KEYS = [['A', 'Ambra', '#f59e0b'], ['B', 'Blu', '#3b82f6'], ['W', 'Bianco', '#9ca3af']];
  var FIELDS = KEYS.map(function (k) {
    return { key: k[0], type: 'range', label: k[1], min: 0, max: 100, step: 0.1, unit: '%', default: 0, accent: k[2] };
  }).concat([{ key: 'F', type: 'toggle', label: 'Dissolvenza', default: true },
    { key: 'T', type: 'toggle', label: 'Temporizzata', default: false },
    { key: 'I', type: 'number', label: 'Entrata', min: 0, max: 720, step: 5, default: 0 },
    { key: 'O', type: 'number', label: 'Uscita', min: 0, max: 1440, step: 5, default: 0 },
    { key: 'X', type: 'select', label: 'Tipo', default: '', options: [['', 'Nessuno'], ['clouds', 'Nuvole'], ['rain', 'Pioggia'],
      ['lightning', 'Fulmini'], ['storm', 'Temporale'], ['ripple', 'Riflessi'], ['fog', 'Nebbia'], ['moon', 'Fase lunare']].map(function (o) { return { value: o[0], label: o[1] }; }) },
    { key: 'XI', type: 'range', label: 'Forza', min: 0, max: 100, step: 1, unit: '%', default: 50 },
    { key: 'XS', type: 'range', label: 'Velocità', min: 0, max: 100, step: 1, unit: '%', default: 50 }]);
  // F, T, I e O sono i campi salvati nelle giornate; a schermo diventano due scelte, le rampe all'inizio e alla fine (rampField).
  // La libreria non ha campi condizionali: li disegna la pagina e li nasconde lei.
  // Sezioni richiudibili (Colore, Dissolvenza, Effetto): l'intestazione sta sopra il primo campo del gruppo;
  // chiusa mostra un riassunto. Lo stato resta tra un dialog e l'altro.
  var GROUP = { A: 'col', B: 'col', W: 'col', I: 'fade', X: 'fx', XI: 'fx', XS: 'fx' };
  var HEAD = { A: ['col', 'Colore'], I: ['fade', 'Rampa'], X: ['fx', 'Effetto'] };
  var closed = { col: false, fade: false, fx: false };
  function withHead(row, k) {
    if (!HEAD[k]) return row;
    var g = HEAD[k][0], wrap = document.createElement('div'), h = document.createElement('button');
    var name = document.createElement('span'), sum = document.createElement('span');
    h.type = 'button'; h.className = 'sm-head'; h.dataset.g = g; name.textContent = HEAD[k][1]; sum.className = 'sm-sum';
    h.append(name, sum);
    h.onclick = function () { closed[g] = !closed[g]; syncFade(h); };
    wrap.append(h, row);
    return wrap;
  }
  function syncFade(node) {
    var root = node.getRootNode(), q = function (k) { return root.querySelector('.sm-fade-' + k); };
    var x = q('X'), fx = x && x.querySelector('select');
    var vis = { A: 1, B: 1, W: 1, I: 1, X: 1, XI: fx && fx.value, XS: fx && fx.value };
    Object.keys(vis).forEach(function (k) {
      var n = q(k), w = n && (HEAD[k] ? n : n.closest('.dr-field') || n);
      if (w) w.style.display = vis[k] && !closed[GROUP[k]] ? '' : 'none';
    });
    var val = function (k) { var n = q(k); return n ? n.querySelector('.sm-val').textContent : ''; };
    var sum = { col: val('A') + ' ' + val('B') + ' ' + val('W'),
      fade: q('I') ? Array.prototype.map.call(q('I').querySelectorAll('select'), function (s) { return s.options[s.selectedIndex].text; }).join(' / ') : '',
      fx: fx ? fx.options[fx.selectedIndex].text : '' };
    Array.prototype.forEach.call(root.querySelectorAll('.sm-head'), function (h) {
      var g = h.dataset.g;
      h.setAttribute('aria-expanded', !closed[g]);
      h.querySelector('.sm-sum').textContent = closed[g] ? sum[g] : '';
    });
  }
  // Effetto: select + intensità/velocità (visibili solo con un effetto scelto, vedi syncFade).
  function fxField(ctx) {
    var k = ctx.field.key, row = document.createElement('label'), txt = document.createElement('span'), inp;
    row.className = 'sm-fade sm-fade-' + k + (k === 'X' ? '' : ' sm-fade-sub'); txt.textContent = ctx.field.label;
    if (k === 'X') {
      inp = document.createElement('select');
      ctx.field.options.forEach(function (o) { var op = document.createElement('option'); op.value = o.value; op.textContent = o.label; inp.append(op); });
      inp.value = ctx.value; inp.onchange = function () { ctx.set(inp.value, true); syncFade(row); };
      row.append(txt, inp);
    } else {
      var out = document.createElement('span');
      inp = document.createElement('input'); inp.type = 'range'; inp.min = 0; inp.max = 100; inp.step = 1; inp.value = ctx.value; out.textContent = ctx.value + '%';
      inp.oninput = function () { out.textContent = ctx.set(inp.value, false) + '%'; };
      inp.onchange = function () { inp.value = ctx.set(inp.value, true); out.textContent = inp.value + '%'; };
      row.append(txt, inp, out);
    }
    setTimeout(function () { syncFade(row); });
    return withHead(row, k);
  }
  // Canale colore: barra + tastino "0,1" per lo zoom sui decimali (fine-range.js).
  var pctTxt = function (v) { return String(v).replace('.', ',') + '%'; };
  function channelField(ctx) {
    var row = document.createElement('div'), txt = document.createElement('span'), out = document.createElement('span');
    var inp = document.createElement('input'), btn = document.createElement('button');
    row.className = 'sm-fade sm-ch sm-fade-' + ctx.field.key; out.className = 'sm-val'; txt.textContent = ctx.field.label; btn.className = 'sm-fine';
    inp.type = 'range'; inp.style.accentColor = ctx.field.accent; inp.setAttribute('aria-label', ctx.field.label);
    out.textContent = pctTxt(Number(ctx.value) || 0);
    inp.oninput = function () { out.textContent = pctTxt(ctx.set(inp.value, false)); };
    inp.onchange = function () { out.textContent = pctTxt(ctx.set(inp.value, true)); };
    btn.setAttribute('aria-label', ctx.field.label + ': regola i decimali');
    var fr = window.fineRange(inp, btn, Number(ctx.value) || 0);
    row.append(txt, fr.box, out, btn);
    setTimeout(function () { syncFade(row); });
    return withHead(row, ctx.field.key);
  }
  function fadeField(ctx) {
    var k = ctx.field.key; if (k === 'X' || k === 'XI' || k === 'XS') return fxField(ctx);
    if (k === 'A' || k === 'B' || k === 'W') return channelField(ctx);
    return 'FTIO'.indexOf(k) < 0 ? null : rampField(ctx);
  }
  // Le due rampe della fascia: nessuna, tot minuti, o tutta la fascia (solo in uscita, verso la prossima).
  var saved = {};
  function rampField(ctx) {
    var k = ctx.field.key, gone = document.createElement('span'); saved[k] = ctx; gone.hidden = true;
    if (k !== 'O') return gone;   // l'ultimo dei quattro li disegna tutti
    var v = function (x) { return saved[x].value; }, on = !!v('F'), timed = on && !!v('T');
    var first = timed ? Number(v('I')) || 0 : 0, last = !on ? 0 : !timed || Number(v('O')) >= 1440 ? 'full' : Number(v('O')) || 0;
    var row = document.createElement('div'); row.className = 'sm-ramps sm-fade-I';
    var name = function (m) { return !m ? 'Nessuna' : m === 'full' ? 'Tutta la fascia' : [m >= 60 && Math.floor(m / 60) + ' h', m % 60 && m % 60 + ' min'].filter(Boolean).join(' '); };
    var pick = function (label, now, extra) {
      var box = document.createElement('label'), sel = document.createElement('select'), list = [0, 5, 15, 30, 60, 90, 120, 180, 240];
      if (now !== 'full' && list.indexOf(now) < 0) list.push(now);
      list.sort(function (a, b) { return a - b; }).concat(extra).forEach(function (m) { sel.append(new Option(name(m), m)); });
      sel.value = now; sel.setAttribute('aria-label', 'Rampa ' + label.toLowerCase()); sel.onchange = save; box.append(label, sel); row.append(box);
      return sel;
    };
    var a = pick('Inizio', first, []), b = pick('Fine', last, ['full']);
    function save() {
      var full = b.value === 'full', in_ = Number(a.value), out = full ? 1440 : Number(b.value), any = full || in_ > 0 || out > 0;
      var now = { T: any && !(full && !in_), F: any, I: in_, O: full && !in_ ? 0 : out };
      // Senza T una fascia uguale a un tipo pronto torna quel tipo e perde i minuti: T si accende per prima e si spegne per ultima.
      (now.T ? ['T', 'F', 'I', 'O'] : ['I', 'O', 'F', 'T']).forEach(function (k) { saved[k].set(now[k], true); }); syncFade(row);
    }
    setTimeout(function () { syncFade(row); });
    return withHead(row, 'I');
  }

  function assetColor(a) {
    if (!a || a.off || a.custom) return null;
    var c = a.color;
    var fd = a.fade;
    return c ? { A: c.A, B: c.B, W: c.W, F: fd ? true : !a.hold, T: !!fd, I: fd ? fd.I : 0, O: fd ? fd.O : 0,
      X: a.fx ? a.fx.name : '', XI: a.fx ? a.fx.intensity : 50, XS: a.fx ? a.fx.speed : 50 } : null;
  }
  // Stesso colore della striscia sopra la curva: somma dei canali dello slot.
  function slotRgb(c) {
    return c ? rgb({ Amber: +c.A || 0, Blue: +c.B || 0, White: +c.W || 0 }) : '#1a1a1a';
  }
  // Anteprima: custom dal colore dello slot, gli altri dal colore fisso dell'asset.
  function previewCss(values, model) {
    return model.id === 'custom' ? slotRgb(values) : slotRgb(assetColor(assetOf(model.id)));
  }

  // La libreria non raggruppa i tipi: il primo di ogni categoria extra ha una classe e,
  // quando il picker si apre, gli si mette davanti un divisore a tutta riga (shadow DOM).
  // Custom in testa: senza gruppo, in coda finirebbe sotto l'ultimo divisore.
  function buildModels() {
    var groupOf = {};
    var ordered = ASSETS.filter(function (a) { return a.custom; }).concat(ASSETS.filter(function (a) { return !a.custom; }));
    return ordered.map(function (a) {
      var m = { id: a.id, label: a.label, off: !!a.off, preview: previewCss };
      if (a.fx && a.fx.name === 'moon') m.icon = XA.moonSvg(XA.moonPhase(Date.now()));   // la luna di stanotte
      if (!a.off) { m.fields = xaLook.has('effects') ? FIELDS : FIELDS.filter(function (f) { return f.key[0] !== 'X'; }); m.defaults = assetColor(a) || { A: 0, B: 60, W: 18, F: true, T: false, I: 0, O: 0, X: '', XI: 50, XS: 50 }; }
      if (a.group && !groupOf[a.group]) { groupOf[a.group] = a.id; m.classes = 'sm-grp'; }
      return m;
    });
  }
  var sameColor = function (v, c) {
    return !!c && !!v.F === c.F && !v.T && KEYS.every(function (k) { return Number(v[k[0]]) === c[k[0]]; }) &&
      (v.X || '') === c.X && (!c.X || (Number(v.XI) === c.XI && Number(v.XS) === c.XS));
  };
  // Custom che torna uguale a un tipo esistente (colore + fade) = quel tipo.
  var assetMatching = function (v) {
    return ASSETS.find(function (a) { return !a.custom && !a.off && sameColor(v, assetColor(a)); });
  };
  var styles = ':host{--dr-tint-opacity:1}' +
    // Niente contorni: i comandi si staccano per il tono della superficie.
    '.dr-root{border-color:transparent!important}.dr-root .dr-button:not(.dr-button-primary,.dr-button-danger),.dr-root .dr-preset{border-color:transparent!important;background:var(--dr-surface-soft)!important}' +
    // Preset e giornate salvate: una riga ciascuno che scorre, cosi' curva e fasce restano in vista.
    '.dr-root .dr-presets{flex-wrap:nowrap}.dr-presets-group{flex-wrap:nowrap!important;overflow-x:auto;scrollbar-width:none;padding:3px 1.5rem 3px 3px;margin:0 -3px;-webkit-mask:linear-gradient(90deg,#000 calc(100% - 1.5rem),transparent);mask:linear-gradient(90deg,#000 calc(100% - 1.5rem),transparent)}.dr-presets-group>*{flex-shrink:0}.dr-preset-row{flex-wrap:nowrap!important}' +
    '@container dr (max-width:420px){.dr-toolbar .dr-button{padding-inline:.7rem!important;font-size:.8em!important}}' +
    // Un solo cielo continuo: gli angoli appena arrotondati sono della colonna, non delle fasce.
    '.dr-track{clip-path:inset(0 round 4px);isolation:isolate}.dr-slot{border-radius:0!important;color:#fff}.dr-slot:not([data-invalid]){border-width:0!important;box-shadow:none!important}' +
    '.dr-slot-tint{background:var(--sm-flow,var(--dr-slot-color))!important}' +
    // Notte: stelle, che spariscono con la luce e verso i bordi della fascia.
    '.dr-slot-tint::after{content:"";position:absolute;inset:0;opacity:calc(1 - var(--sm-lum,1)*4);background:radial-gradient(circle at 22px 51px,#fff 0 .6px,transparent 1.3px) 0 0/173px 139px,radial-gradient(circle at 96px 78px,#cfe0ff 0 .9px,transparent 1.8px) 0 0/211px 167px,radial-gradient(circle at 48px 22px,#9fb8e8 0 .6px,transparent 1.3px) 0 0/127px 109px,radial-gradient(circle at 61px 97px,#b9ccf5 0 .5px,transparent 1.2px) 0 0/89px 131px;' +
    '-webkit-mask:linear-gradient(transparent,#000 3rem calc(100% - 3rem),transparent);mask:linear-gradient(transparent,#000 3rem calc(100% - 3rem),transparent)}' +
    // Chiarori che scorrono piano su tutta la giornata; in overlay la notte resta buia.
    '.dr-track::after{content:"";position:absolute;inset:0;z-index:1;pointer-events:none;mix-blend-mode:overlay;background:radial-gradient(42% 17% at 34% 40%,rgb(255 255 255/.32),transparent),radial-gradient(38% 15% at 66% 60%,rgb(255 255 255/.26),transparent);animation:sm-drift 13s ease-in-out infinite alternate}' +
    '@keyframes sm-drift{from{transform:translate(-9%,-5%)}to{transform:translate(9%,5%)}}@media (prefers-reduced-motion:reduce){.dr-track::after{animation:none}}' +
    // Testo sempre bianco: il velo scuro sotto lo tiene leggibile anche a mezzogiorno.
    '.dr-slot-content{z-index:3;text-shadow:0 1px 3px rgb(0 10 40/.55)}.dr-track::before{content:"";position:absolute;inset:0;z-index:1;pointer-events:none;background:linear-gradient(90deg,rgb(0 12 44/.46),rgb(0 12 44/.36) 50%,transparent 85%)}.dr-track[data-orient=horizontal]::before{background:linear-gradient(rgb(0 12 44/.46) 30%,transparent 80%)}' +
    '.dr-track[data-orient=vertical] .dr-slot-content{align-items:flex-start!important;padding:.35rem .8rem!important}.dr-track[data-orient=vertical] :is(.dr-slot-time,.dr-slot-label){line-height:1.35rem}' +
    '.dr-slot-tail .dr-slot-time{opacity:.6}' +
    // Fasce corte: riga piccola, e niente scritta dove non ci sta. Vedi fit().
    '.dr-track[data-orient=vertical] .dr-slot[data-short] .dr-slot-content{padding-block:0!important}.dr-track[data-orient=vertical] .dr-slot[data-short] :is(.dr-slot-time,.dr-slot-label){font-size:.75rem!important;line-height:.85rem!important}.dr-slot[data-thin] .dr-slot-content{visibility:hidden}' +
    '.sm-curve{display:block}@media (max-width:1023px){.dr-root{padding:.75rem!important;gap:.5rem!important}.dr-presets,.dr-toolbar{margin:0!important}.dr-presets>.dr-presets-label:first-child,.dr-presets-group>.dr-presets-label:first-child:not(:only-child){display:none!important}:host(:not([data-curve])) .sm-curve,:host([data-curve]) .dr-track-wrap{display:none!important}}' +
    '.dr-slot-icon svg{width:2.1rem!important;height:2.1rem!important;color:#f4f1e4;filter:drop-shadow(0 0 5px rgb(190 210 255/.75)) drop-shadow(0 0 16px rgb(130 165 255/.6))}' +
    '.dr-handle{z-index:4!important}.dr-handle-grip{background:#fff!important}.dr-track[data-orient=vertical] .dr-handle-grip{height:3px!important}.dr-track .dr-slot-model{padding-block:0!important}' +
    // La linea passa sotto testi e luna.
    '.dr-now-line{background:#e8432f!important}.dr-now-badge{background:#e8432f!important;color:#0a1230!important;font-weight:700}' +
    '.dr-track[data-orient=vertical] .dr-now-line .dr-now-badge{inset:50% 4rem auto auto;transform:translateY(-50%)}.dr-track[data-orient=horizontal] .dr-now-line .dr-now-badge{top:auto;bottom:.4rem}' +
    '.dr-slot-time{color:inherit!important;font-weight:600!important}.dr-presets-label:has(+.dr-presets-group>.dr-presets-label:only-child),.dr-presets-group:has(>.dr-presets-label:only-child){display:none!important}' +   // nessuna giornata salvata: niente riga vuota
    '.dr-track-wrap{padding:0!important}.dr-track[data-orient=horizontal] .dr-slot-content{padding-inline:.1rem!important}' +
    '.sm-divider{grid-column:1/-1;margin-top:.8rem;padding-bottom:.25rem;border-bottom:1px solid currentColor;' +
    'opacity:.65;font-size:.75rem;font-weight:600}' +
    '.sm-fade{display:flex;align-items:center;gap:.7rem;min-height:2.5rem}.sm-fade-sub{padding-left:1.4rem}' +
    '.sm-fade input[type=checkbox]{width:1.5rem;height:1.5rem;margin:0;flex:none;accent-color:var(--dr-accent)}' +
    '.sm-ramps{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:.75rem}.sm-ramps label{display:grid;gap:.25rem;font-size:.85em}.sm-ramps select{height:2.5rem;min-width:0;font:inherit;font-size:1rem}.sm-head{border-bottom:0!important;border-top:1px solid var(--dr-border)!important;margin-top:.6rem!important;padding-top:.6rem!important;font-weight:620!important}' +
    '.sm-fade select{flex:1;min-width:0;height:2.3rem;font:inherit}.sm-fade input[type=range]{flex:1;min-width:0}' +
    '.sm-fade-X span:first-child,.sm-fade-XI span:first-child,.sm-fade-XS span:first-child{min-width:5.5rem}' +
    '.sm-ch>span:first-child{min-width:4rem}.sm-ch input{flex:1;min-width:0}.sm-ch>span:nth-child(3){min-width:3.2rem;text-align:end}' +
    '.sm-head{display:flex;align-items:center;gap:.6rem;width:100%;margin:.4rem 0 .2rem;padding:.35rem 0;border:0;' +
    'border-bottom:1px solid var(--dr-border);background:none;color:inherit;font:inherit;font-weight:600;cursor:pointer;text-align:start}' +
    '.sm-head::before{content:"▾";transition:transform .15s}.sm-head[aria-expanded=false]::before{transform:rotate(-90deg)}' +
    '.sm-sum{margin-inline-start:auto;font-weight:400;font-size:.8rem;opacity:.6}' +
    '.fr{flex:1;min-width:0;display:flex;flex-direction:column}.fr input{width:100%;margin:0}.fr-ticks{height:7px;margin:2px 8px 0;opacity:.6;background:linear-gradient(90deg,currentColor 1px,transparent 1px) 0 0/calc((100% - 1px) / var(--n)) 100% repeat-x}.fr-scale{display:flex;justify-content:space-between;font-size:.75rem;font-variant-numeric:tabular-nums;opacity:.7;margin:1px 4px 0}' +
    '.sm-fine{flex:none;font:inherit;font-size:.75rem;min-height:1.75rem;padding:.15rem .4rem;border:1px solid currentColor;border-radius:.4rem;' +
    'background:none;color:inherit;opacity:.8;cursor:pointer}.sm-fine[aria-pressed=true]{opacity:1;background:var(--dr-accent);border-color:var(--dr-accent);color:var(--dr-surface)}';
  function addDividers(root) {
    Array.prototype.forEach.call(root.querySelectorAll('.dr-model-option.sm-grp'), function (b) {
      var prev = b.previousElementSibling;
      if (prev && prev.classList.contains('sm-divider')) return;
      var a = assetOf(b.dataset.model), d = document.createElement('div');
      d.className = 'sm-divider'; d.setAttribute('role', 'presentation'); d.textContent = a ? a.group : '';
      b.parentNode.insertBefore(d, b);
    });
  }

  // ---- conversioni fasce/selection <-> slot ----
  var fasciaLabel = {}; SM.fasce.forEach(function (f) { fasciaLabel[f.key] = f.label; });
  var customColor = function (s) { return s.model === 'custom' ? s.values : undefined; };
  // Custom salvati prima del Fade: la composizione li fa sfumare, tranne l'ultimo slot che tiene.
  function withFade(slots) {
    var last = slots.reduce(function (m, s) { return !m || s.time > m.time ? s : m; }, null);
    slots.forEach(function (s) { if (s.values && typeof s.values.F !== 'boolean') s.values.F = s !== last; });
    return slots;
  }
  function selToSlots(sel) { return withFade(sel.map(function (s, i) { return toSlot(s.time, s.modelId, s.fascia || 's' + i, fasciaLabel[s.fascia], s.color); })); }
  var toSelection = function () { return el.getValue().map(function (s) { return { fascia: s.id, modelId: s.model, time: s.time, color: customColor(s) }; }); };
  var presetSlots = function (p) { return function () { return SM.fasce.filter(function (f) { return p.sel[f.key]; }).map(function (f) {
    return toSlot((p.times && p.times[f.key]) || f.defTime, p.sel[f.key], f.key, f.label); }); }; };
  var toDay = function (d) { return { id: d.id, name: d.name, slots: withFade(d.fasce.map(function (f, i) { return toSlot(f.time, f.modelId, 'd' + i, f.label, f.color); })) }; };
  var storage = {
    list: function () { return fetchJson('/api/schedule/daypresets').then(function (d) { return (d.presets || []).map(toDay); }); },
    save: function (day) {
      var fasce = day.slots.map(function (s) { return { label: s.label || '', time: s.time, modelId: s.model, color: customColor(s) }; });
      return postJson('/api/schedule/daypresets', { name: day.name, fasce: fasce }).then(function (d) {
        return { id: d.id, name: day.name, slots: day.slots }; });
    },
    remove: function (id) { return fetchJson('/api/schedule/daypresets/' + encodeURIComponent(id), { method: 'DELETE' }); }
  };

  var cfg = {
    locale: 'it', theme: window.DR_THEME_OVERPRINT || 'organic', timeFormat: '24h', minSlots: 2, snap: 5, minGap: 30, credits: false,
    origin: 'midnight', styles: styles, renderers: { field: fadeField },
    messages: { nowLabel: 'Adesso', title: 'Il ritmo della luce', presetsLabel: 'Preset', daysLabel: 'Le mie giornate' },
    models: buildModels(), storage: storage,
    presets: SM.presets.map(function (p) { return { id: p.id, label: p.name, group: p.group, slots: presetSlots(p) }; })
  };
  el.config = cfg;

  if (el.shadowRoot) new MutationObserver(function () { addDividers(el.shadowRoot); paintSlots(); fit(); var sp = el.shadowRoot.querySelector('.dr-spectrum'); if (sp && sp.style.display !== 'none') redrawCurve(); }).observe(el.shadowRoot, { childList: true, subtree: true });

  el.addEventListener('change', function (e) {
    setDirty(true);
    var d = e.detail || {};
    if (d.source !== 'values' || !d.id) return;
    var s = el.getValue().filter(function (x) { return x.id === d.id; })[0];
    if (!s || !s.values) return;
    var v = s.values;
    if (s.model === 'custom') {
      var a = assetMatching(v);
      if (a) queueMicrotask(function () { el.updateSlot(d.id, { model: a.id, values: v }); });
      return;
    }
    if (sameColor(v, assetColor(assetOf(s.model)))) return;
    queueMicrotask(function () { el.updateSlot(d.id, { model: 'custom', values: v }); });
  });
  // ---- anteprima a curve (barra colore + Ambra/Blu/Bianco, cursore sull'ora della lampada) ----
  var curve = $('sm-curve');
  function rgb(c) { return 'rgb(' + lightRgb(c.Amber, c.Blue, c.White) + ')'; }
  // Ora della lampada (da /api/home) che avanza col clock locale; senza, quella del browser.
  var lampClock = null;
  function lampSec() {
    if (lampClock) return (lampClock.sec + (Date.now() - lampClock.at) / 1000) % 86400;
    var n = new Date(); return n.getHours() * 3600 + n.getMinutes() * 60 + n.getSeconds();
  }
  // Ogni fascia prende la luce vera della sua durata: le rampe sfumano da una fascia all'altra invece di blocchi piatti.
  var flowList = null;
  function paintSlots() {
    var track = flowList && el.shadowRoot && el.shadowRoot.querySelector('.dr-track');
    if (!track) return;
    var from = 0, dir = track.dataset.orient === 'vertical' ? '180deg' : '90deg';
    track.querySelectorAll('.dr-slot').forEach(function (s) {
      var len = parseFloat(s.style.flexGrow) || 0, stops = [];   // minuti; i pezzi sono in ordine da mezzanotte
      var at = function (k) { return window.XA.colorAt(flowList, Math.min(86399, (from + len * k) * 60)); };
      for (var i = 0; i <= 16; i++) stops.push(rgb(at(i / 16)));
      var mid = at(.5);
      s.style.setProperty('--sm-flow', 'linear-gradient(' + dir + ',' + stops.join(',') + ')');
      s.style.setProperty('--sm-lum', Math.sqrt(Math.max(mid.Amber, mid.Blue, mid.White) / 100).toFixed(2));
      from += len;
    });
  }
  var hoverX = null;
  function drawCurve() {
    if (!el.getValue) return;
    var list;
    try { list = window.XA.composeSchedule(toSelection()).ColorTransitionList; } catch (e) { return; }
    flowList = list; paintSlots();
    // al posto della striscia colori di dayrhythm (.dr-spectrum, nello shadow DOM)
    var sp = el.shadowRoot && el.shadowRoot.querySelector('.dr-spectrum');
    if (sp) {
      sp.style.display = 'none';
      if (curve.previousSibling !== sp) sp.parentNode.insertBefore(curve, sp.nextSibling);
      curve.style.cssText = 'width:100%;height:152px;border-radius:14px;background:#0e1840;margin:.25rem 0 1.25rem';
    }
    curve.hidden = false;
    var dpr = window.devicePixelRatio || 1, w = curve.width = curve.clientWidth * dpr, full = curve.height = 152 * dpr, h = 130 * dpr, g = curve.getContext('2d');
    g.clearRect(0, 0, w, full);
    var cols = [];
    for (var x = 0; x < w; x++) { cols[x] = window.XA.colorAt(list, x / w * 86400); g.fillStyle = rgb(cols[x]); g.fillRect(x, 0, 1, h * .32); }
    [['Amber', '#f2a541'], ['Blue', '#6f86f0'], ['White', '#f3ecdd']].forEach(function (ch) {
      g.strokeStyle = ch[1]; g.lineWidth = 2 * dpr; g.lineJoin = 'round'; g.beginPath();
      for (var x = 0; x < w; x += 2) { var c = cols[x], y = h - 4 - c[ch[0]] / 100 * h * .6; x ? g.lineTo(x, y) : g.moveTo(x, y); }
      g.stroke();
    });
    var nx = lampSec() / 86400 * w;
    // Sotto, le ore; quella della lampada in rosso, e le altre le lasciano il posto.
    var clock = function (sec) { var m = Math.floor(sec / 60); return String(Math.floor(m / 60)).padStart(2, '0') + ':' + String(m % 60).padStart(2, '0'); };
    var hourAt = function (x, text) { var half = g.measureText(text).width / 2; g.fillText(text, Math.min(Math.max(x, half + 8 * dpr), w - half - 8 * dpr), h + 15 * dpr); };
    g.textAlign = 'center'; g.font = (12 * dpr) + 'px Archivo,system-ui,sans-serif'; g.fillStyle = '#a9b3d6';
    [0, 6, 12, 18, 24].forEach(function (t) { if (Math.abs(t / 24 * w - nx) > 38 * dpr) hourAt(t / 24 * w, String(t)); });
    g.fillStyle = '#e8432f'; g.fillRect(nx - dpr, 0, 2 * dpr, h);
    g.fillStyle = '#ff8a7d'; g.font = '600 ' + g.font; hourAt(nx, clock(lampSec())); g.textAlign = 'left';
    if (hoverX != null) {
      var hx = Math.max(0, Math.min(w - 1, Math.round(hoverX * dpr))), hc = cols[hx], min = Math.floor(hx / w * 1440);
      var label = clock(min * 60) +
        '  Ambra ' + Math.round(hc.Amber) + '  Blu ' + Math.round(hc.Blue) + '  Bianco ' + Math.round(hc.White);
      g.fillStyle = '#ffffffaa'; g.fillRect(hx, 0, 1 * dpr, h);
      g.font = (12 * dpr) + 'px Archivo,system-ui,sans-serif';
      var tw = g.measureText(label).width + 12 * dpr, tx = Math.min(Math.max(hx - tw / 2, 0), w - tw), ty = h * .36;
      g.fillStyle = '#0a1230ee'; g.fillRect(tx, ty, tw, 20 * dpr);
      g.fillStyle = '#f3ecdd'; g.fillText(label, tx + 6 * dpr, ty + 14 * dpr);
    }
  }
  var onHover = function (e) { var r = curve.getBoundingClientRect(); hoverX = e.clientX - r.left; drawCurve(); };
  curve.addEventListener('pointermove', onHover);
  curve.addEventListener('pointerdown', onHover);
  curve.addEventListener('pointerleave', function (e) { if (e.pointerType === 'mouse') { hoverX = null; drawCurve(); } });
  var curveT = null;
  // Le fasce lunghe quanto lo schermo permette; di piu' solo se la piu' corta non si leggerebbe. Come fit() in web/day.mjs.
  function fit() {
    var track = el.shadowRoot && el.shadowRoot.querySelector('.dr-track'), content = document.querySelector('.app-content');
    if (!track || !track.offsetHeight || track.dataset.orient !== 'vertical') return;
    var at = el.getValue().map(function (s) { return +s.time.slice(0, 2) * 60 + +s.time.slice(3, 5); }).sort(function (a, b) { return a - b; });
    var least = Math.min.apply(null, at.map(function (x, i) { return (at[(i + 1) % at.length] - x + 1440) % 1440 || 1440; }));
    var rest = content.offsetHeight + parseFloat(getComputedStyle(document.getElementById('main-content')).paddingBottom) - track.offsetHeight;
    var length = Math.round(Math.max(280, Math.min(window.innerHeight - rest, 900), 1440 / least * 14));
    el.style.setProperty('--dr-track-length', length + 'px');
    el.shadowRoot.querySelectorAll('.dr-slot').forEach(function (s) { s.toggleAttribute('data-short', s.offsetHeight < 24); s.toggleAttribute('data-thin', s.offsetHeight < 13); });
  }
  // Sul telefono il bottone sta accanto al marchio, e se ne va con la pagina.
  var view = $('sm-view'); document.getElementById('tank-tag').append(view); ctx.signal.addEventListener('abort', function () { view.remove(); });
  view.onclick = function () { var on = el.toggleAttribute('data-curve'); this.textContent = on ? 'Fasce' : 'Curva'; this.setAttribute('aria-pressed', on); redrawCurve(); if (!on) fit(); };
  var redrawCurve = function () { clearTimeout(curveT); curveT = setTimeout(drawCurve, 120); };
  el.addEventListener('change', redrawCurve);
  window.addEventListener('resize', function () { redrawCurve(); fit(); }, { signal: ctx.signal });
  // Gli avvisi in alto arrivano dopo e tolgono posto alle fasce.
  var bar = new ResizeObserver(fit); bar.observe(document.getElementById('live-bar')); ctx.signal.addEventListener('abort', function () { bar.disconnect(); });
  ctx.every(drawCurve, 60000);
  setTimeout(drawCurve, 800);

  el.addEventListener('error', function (e) { $('sm-status').textContent = 'Errore: ' + ((e.detail.error && e.detail.error.message) || e.detail.source); });

  // ---- apply bar ----
  var dirty = false;
  ctx.unsaved = function () { return dirty; };
  function setDirty(v) {
    dirty = v;
    $('sm-dirty').hidden = !dirty;
    if (dirty) $('sm-status').textContent = '';
  }
  $('sm-apply').onclick = async function () {
    var btn = $('sm-apply'), st = $('sm-status');
    if (!(await confirmStopsExperimental('applicare la giornata'))) return;
    btn.disabled = true; st.textContent = 'Invio…';
    try {
      var sent = toSelection(), d = await postJson('/api/schedule/compose', { selection: sent });
      setDirty(JSON.stringify(toSelection()) !== JSON.stringify(sent));  // modifiche fatte durante l'invio
      st.textContent = 'Applicata alle ' + new Date().toTimeString().slice(0, 5) + (d.warning ? '. ' + d.warning : '');
    } catch (e) { st.textContent = 'Non applicata: ' + e.message; }
    btn.disabled = false;
  };

  // ---- avvio ----
  el.value = presetSlots(SM.presets[0])();
  fetchJson('/api/schedule/reels').then(function (d) {
    el.setValue(selToSlots(d.selection));
    redrawCurve();
  }).catch(function () {});
  fetchJson('/api/home').then(function (d) {
    if (!d.time) return;
    el.syncClock(d.time);
    var m = /(\d{2}):(\d{2}):(\d{2})/.exec(d.time);
    if (m) { lampClock = { sec: +m[1] * 3600 + +m[2] * 60 + +m[3], at: Date.now() }; redrawCurve(); }
  }).catch(function () {});
};
