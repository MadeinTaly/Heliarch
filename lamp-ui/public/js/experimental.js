'use strict';
// Sezione Experimental: acclimatazione coralli e trattamenti alghe. Il ciclo lo conta e lo applica l'ESP.

Pages.experimental = function ({ byId }) {
  const BLACKOUT_DAYS = 3;  // cianobatteri e dinoflagellati
  const box = byId('exp-cycles');
  let cycles = {};          // { acclimation, treatment }: riassunti dell'ESP
  const dayEdit = {};       // editor del giorno aperto, per ciclo
  const notes = {};         // esito dell'ultimo comando, per ciclo

  function el(tag, cls, html) {
    const e = document.createElement(tag);
    if (cls) e.className = cls;
    if (html != null) e.innerHTML = html;
    return e;
  }
  function showError(message) { box.replaceChildren(el('p', 'pg-note', escapeHtml(message))); }

  async function load() {
    try { cycles = await fetchJson('/api/experimental'); } catch (e) { return showError('Lampada non raggiungibile (' + e.message + ')'); }
    if (!cycles.acclimation) return showError('Lampada non raggiungibile');
    render();
  }
  async function save(kind, body) {
    try {
      const d = await postJson('/api/experimental/' + kind, body), c = cycles[kind] = d.summary || cycles[kind];
      notes[kind] = d.applied ? `Applicato: luce al ${c.factorPct}%, giorno ${c.currentDay} di ${c.totalDays}` : '';
    } catch (e) { notes[kind] = 'Non applicato: ' + e.message; }
    render();
  }

  function render() {
    const controls = () => [...box.querySelectorAll('button, input, select')], focused = controls().indexOf(document.activeElement);
    box.replaceChildren(acclimationCard());
    if (cycles.treatment) box.append(treatmentCard());
    if (focused >= 0) controls()[focused]?.focus({ preventScroll: true });  // la tastiera resta dov'era
  }

  // ---- pezzi comuni ai due cicli ----
  function cardHeader(kind, title) {
    const c = cycles[kind], head = el('div', 'ex-head'), left = el('div'), chk = el('input', 'app-switch');
    left.append(el('h2', '', title), el('p', 'pg-note', c.active ? `Giorno ${c.currentDay} di ${c.totalDays}, luce al ${c.factorPct}%` : `Non attivo, dura ${c.totalDays} giorni`));
    chk.type = 'checkbox'; chk.checked = c.active;
    chk.setAttribute('role', 'switch'); chk.setAttribute('aria-label', title);
    chk.onchange = () => save(kind, { active: chk.checked });
    head.append(left, chk);
    return head;
  }

  function dayEditor(kind) {
    const { currentDay, totalDays } = cycles[kind];
    if (!dayEdit[kind]) {
      const open = el('button', 'pg-chip', 'Cambia giorno');
      open.type = 'button';
      open.onclick = () => { dayEdit[kind] = true; render(); };
      return open;
    }
    const row = el('div', 'ex-day'), label = el('label', '', 'Riparti dal giorno'), inp = el('input', 'input'), ok = el('button', 'pg-chip', 'Imposta');
    inp.type = 'number'; inp.min = 1; inp.max = totalDays; inp.value = currentDay;
    ok.type = 'button';
    ok.onclick = () => {
      dayEdit[kind] = false;
      save(kind, { day: Math.max(1, Math.min(totalDays, parseInt(inp.value, 10) || 1)) });
    };
    label.append(inp);
    row.append(label, ok);
    return row;
  }

  function applyControls(kind) {
    const row = el('div', 'pg-chips'), btn = el('button', 'pg-main', cycles[kind].active ? 'Applica ora' : 'Avvia il ciclo'), status = el('p', 'pg-note', escapeHtml(notes[kind]));
    btn.type = 'button'; status.setAttribute('role', 'status');
    btn.onclick = () => { btn.disabled = true; status.textContent = 'Invio…'; save(kind, { active: true, apply: true }); };
    row.append(btn, dayEditor(kind));
    return [row, status];
  }

  function field(text, control, out) {
    const row = el('label', 'pg-field');
    row.append(el('span', 'ex-label', text), control);
    if (out) row.append(out);
    return row;
  }

  // ---- cicli ----
  function acclimationCard() {
    const c = cycles.acclimation, card = el('section', 'pg-sec');
    const bar = el('div', 'ex-bar', `<span style="width:${c.factorPct}%"></span>`);

    const select = el('select', 'input', [2, 3, 4, 6, 8, 10, 12].map((w) => `<option value="${w}"${w === c.weeks ? ' selected' : ''}>${w} settimane</option>`).join(''));
    select.onchange = () => save('acclimation', { weeks: parseInt(select.value, 10) });
    const range = el('input'), out = el('output', '', c.startPct + '%');
    range.type = 'range'; range.min = 5; range.max = 100; range.step = 5; range.value = c.startPct;
    range.oninput = () => { out.textContent = range.value + '%'; };
    range.onchange = () => save('acclimation', { startPct: parseInt(range.value, 10) });

    card.append(cardHeader('acclimation', 'Acclimatazione dei coralli'), ...(c.active ? [bar] : []),
      el('p', 'pg-note', 'Per coralli o lampada nuovi: la luce parte ridotta e sale poco alla volta fino al 100%.'),
      field('Durata', select), field('Si parte da', range, out), ...applyControls('acclimation'));
    return card;
  }

  const PHASES = { blackout: 'Buio totale', recovery: 'La luce risale', done: 'Trattamento finito' };
  function treatmentCard() {
    const c = cycles.treatment, card = el('section', 'pg-sec');
    const type = el('select', 'input', '<option value="cyano">Cianobatteri</option><option value="dino">Dinoflagellati</option>');
    type.value = c.type || 'cyano';
    type.disabled = c.active;
    type.onchange = () => save('treatment', { type: type.value });
    card.append(cardHeader('treatment', 'Trattamento delle alghe'), phaseDays(c),
      el('p', 'pg-note', `${BLACKOUT_DAYS} giorni di buio totale, poi ${c.totalDays - BLACKOUT_DAYS} in cui la luce risale.`));
    if (c.active) card.append(el('p', '', `<b>${PHASES[c.phase] || PHASES.done}</b>`));
    if (cycles.acclimation.active && c.active) card.append(el('p', 'pg-note', 'Finché dura il trattamento, l’acclimatazione resta in attesa.'));
    card.append(field('Contro', type), ...applyControls('treatment'));
    return card;
  }

  // Un tasto per giorno, scuro nel buio e via via piu' chiaro nella risalita: si tocca per ripartire da li'.
  function phaseDays(c) {
    const row = el('div', 'ex-days');
    for (let day = 1; day <= c.totalDays; day++) {
      const b = el('button', '', String(day));
      b.type = 'button';
      b.style.setProperty('--k', Math.max(0, (day - BLACKOUT_DAYS) / (c.totalDays - BLACKOUT_DAYS)) * 100 + '%');
      if (day - BLACKOUT_DAYS > (c.totalDays - BLACKOUT_DAYS) / 2) b.dataset.light = '';
      if (c.active && day === c.currentDay) b.setAttribute('aria-current', 'step');
      b.setAttribute('aria-label', `Riparti dal giorno ${day}`);
      b.onclick = () => save('treatment', { day });
      row.append(b);
    }
    return row;
  }

  load();
};
