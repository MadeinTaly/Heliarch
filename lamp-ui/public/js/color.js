'use strict';
// Pagina Colore: canali, luce per foto, effetti.

Pages.color = function ({ byId, signal }) {
  // Barre con zoom sui decimali: setSlider(k, v) e' l'unico modo di cambiarle da codice.
  const fineSet = {};
  ['amber', 'blue', 'white'].forEach(k => { fineSet[k] = fineRange(byId('slider-' + k), byId('fine-' + k)); });
  const showLamp = lightView(byId('cl-lamp')), showFxLight = lightView(byId('fx-stage'));
  function setSlider(k, v) { fineSet[k](v); updatePreview(); }
  function updatePreview() {
    const a = +byId('slider-amber').value;
    const b = +byId('slider-blue').value;
    const w = +byId('slider-white').value;

    Object.entries({ amber: a, blue: b, white: w }).forEach(([k, v]) => { byId('val-' + k).textContent = String(v).replace('.', ',') + '%'; });

    const tank = byId('cl-tank'), c = { Amber: a, Blue: b, White: w }, light = lightTint(c);
    showLamp(c); showFxLight(stageBase());
    byId('cl-watt').textContent = `Con questi livelli: circa ${Math.round(lampWatts(c))} W`;
    if (light) { tank.style.setProperty('--hm-light', light); delete tank.dataset.off; } else tank.dataset.off = '';
    if (byId('live-mode').checked && userMoved) queueLive();
  }

  // In tempo reale: un invio alla volta, sempre l'ultimo valore; il primo chiede se fermare l'experimental.
  let userMoved = false, sending = false, again = false, liveOk = null;
  async function queueLive() {
    if (sending) { again = true; return; }
    if (liveOk === null) liveOk = await confirmStopsExperimental('un colore fisso');
    if (!liveOk) { byId('live-mode').checked = false; liveOk = null; return; }
    sending = true;
    try { await postJson('/api/color', { Amber: +byId('slider-amber').value, Blue: +byId('slider-blue').value, White: +byId('slider-white').value, fadeMs: 250 }); }
    catch (e) { showToast('Errore: ' + e.message, 'error'); }
    sending = false;
    if (again) { again = false; queueLive(); }
  }

  async function applyColor() {
    if (!(await confirmStopsExperimental('un colore fisso'))) return;
    const btn = byId('btn-apply'), label = btn.textContent;
    btn.disabled = true;
    btn.textContent = 'Invio…';
    try {
      await postJson('/api/color', {
        Amber: +byId('slider-amber').value,
        Blue:  +byId('slider-blue').value,
        White: +byId('slider-white').value
      });
      showToast('Colore applicato', 'success');
    } catch(e) {
      showToast('Colore non applicato: ' + e.message, 'error');
    } finally {
      btn.disabled = false;
      btn.textContent = label;
    }
  }

  // Meno blu e piu' bianco/ambra: la fotocamera bilancia il bianco senza dominante blu. Poi la lampada torna da sola alla giornata.
  const PHOTO = { Amber: 60, Blue: 30, White: 100, holdMin: 3 };
  async function photoLight() {
    try { await postJson('/api/color', PHOTO); showToast('Luce foto per 3 minuti, poi torna la giornata', 'success'); }
    catch (e) { showToast('Errore: ' + e.message, 'error'); }
  }
  async function backToSchedule() {
    try { await postJson('/api/color/auto'); showToast('Torna alla giornata', 'success'); }
    catch (e) { showToast('Errore: ' + e.message, 'error'); }
  }
  byId('fx-buttons').addEventListener('click', async (ev) => {
    const btn = ev.target.closest('[data-fx]');
    if (!btn) return;
    chooseFx(btn.dataset.fx === chosen ? null : btn.dataset.fx);   // un secondo tocco lo toglie
  });
  // Scelto un effetto si vede prima qui, sul colore delle barre; alla lampada va solo con "Avvia sulla lampada".
  const FXL = { clouds: 'Nuvole', rain: 'Pioggia', lightning: 'Fulmini', storm: 'Temporale', ripple: 'Riflessi', fog: 'Nebbia' };
  let chosen = null, lampFx = null, expOn = false;   // niente di scelto: si vede l'effetto in corso sulla lampada, o acqua calma
  function chooseFx(name) {
    chosen = name;
    byId('fx-buttons').querySelectorAll('[data-fx]').forEach((b) => b.setAttribute('aria-pressed', b.dataset.fx === name));
    syncStage();
  }
  function syncStage() {
    byId('fx-hint').textContent = chosen ? 'Anteprima: ' + FXL[chosen] + (chosen === 'storm' ? ', accorciato a 90 secondi' : '')
      : lampFx ? 'In corso: ' + FXL[lampFx.name] : 'Nessun effetto';
    byId('btn-fx-go').disabled = !chosen || expOn;
  }
  // A lampada quasi spenta non si vedrebbe niente: luce di mezzogiorno.
  function stageBase() {
    const c = { Amber: +byId('slider-amber').value, Blue: +byId('slider-blue').value, White: +byId('slider-white').value };
    return Math.max(c.Amber, c.Blue, c.White) < 10 ? { Amber: 38, Blue: 100, White: 58 } : c;
  }
  showFxLight(stageBase());
  syncStage();
  effectSource(() => chosen ? { name: chosen, base: stageBase(), intensity: +byId('fx-intensity').value, speed: +byId('fx-speed').value, short: true } : lampFx)
    .then((play) => { showFxLight.play(play); return show3d(play); }).catch(() => { byId('fx-stage-box').hidden = true; });
  // La vasca in 3D prende il posto di quella piatta solo quando e' pronta.
  function show3d(play) {
    const flat = byId('fx-stage'), tank = byId('fx-habitat');
    tank.hidden = false; tank.style.opacity = 0;
    return window.habitatView(tank, (t) => {
      const fx = play(t), c = stageBase();
      return { light: fx ? fx.light : [c.Amber / 100, c.Blue / 100, c.White / 100], flash: fx ? fx.flash : 0, effect: (chosen || (lampFx && lampFx.name)) ?? 'none' };
    }).then(() => { flat.hidden = true; tank.style.opacity = ''; }).catch((e) => { console.warn('Vasca 3D non disponibile:', e.message); tank.hidden = true; });
  }
  byId('btn-fx-go').addEventListener('click', async () => {
    try {
      await postJson('/api/effect', {
        name: chosen,
        intensity: +byId('fx-intensity').value,
        speed: +byId('fx-speed').value,
        durationMin: +byId('fx-duration').value
      });
      showToast('Effetto avviato', 'success');
    } catch (e) { showToast('Errore: ' + e.message, 'error'); }
  });
  async function stopEffect() {
    try { await postJson('/api/effect/stop'); }
    catch (e) { showToast('Errore: ' + e.message, 'error'); }
  }

  // Carica colore attuale
  fetchJson('/api/color').then(c => {
    setSlider('amber', c.Amber); setSlider('blue', c.Blue); setSlider('white', c.White);
  }).catch(() => {});

  byId('btn-apply').onclick = applyColor;
  byId('btn-photo').onclick = photoLight;
  byId('btn-auto').onclick = backToSchedule;
  byId('btn-fx-stop').onclick = stopEffect;
  ['amber', 'blue', 'white'].forEach((k) => byId('slider-' + k).addEventListener('input', () => { userMoved = true; updatePreview(); }));
  const live = byId('live-mode');
  live.checked = localStorage.getItem('xaqua.liveColor') === '1';
  const syncLive = () => { byId('btn-apply').hidden = live.checked; };
  live.onchange = () => { localStorage.setItem('xaqua.liveColor', live.checked ? '1' : '0'); syncLive(); };
  syncLive();
  function showFx(st) {
    const fx = st && st.effect && !st.effect.stopping ? st.effect : null;
    byId('btn-fx-stop').hidden = !fx || fx.source !== 'manual';
    byId('fx-status').textContent = !fx ? 'Sulla lampada: nessun effetto' : `Sulla lampada: ${FXL[fx.name] || fx.name}` + (fx.source === 'schedule' ? ' (dalla giornata: si ferma da solo a fine fascia)' : '');
  }
  function showState(d) {
    const st = d.status, manual = !!st && st.mode === 'MANUAL';
    showFx(st);
    const exp = !!st && !!st.exp && st.exp.active;
    expOn = exp; lampFx = runningEffect(d);
    syncStage();
    if (exp) byId('fx-status').textContent = 'Ciclo experimental attivo: qui vedi solo l\'anteprima, sulla lampada niente effetti finché non finisce.';
    byId('fx-old').hidden = !st || !st.fw || st.fw.localeCompare('1.3.0', undefined, { numeric: true }) >= 0;
    byId('btn-auto').hidden = !manual;
    byId('cl-mode').textContent = !st ? 'Lampada non raggiungibile' : d.lampOff ? 'La lampada è spenta'
      : !manual ? 'La lampada segue la giornata' : st.manualLeftS > 0 ? `Colore fisso ancora per ${Math.ceil(st.manualLeftS / 60)} min` : 'Colore fisso attivo';
  }
  window.addEventListener('xa:state', (e) => showState(e.detail), { signal });
  if (window.liveState && window.liveState()) showState(window.liveState());
  initTypePicker(byId, (k, v) => { userMoved = true; setSlider(k, v); });
};
