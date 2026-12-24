'use strict';
// Pagina Impostazioni.
const MANAGE = document.currentScript.src.replace('settings.js', 'manage.js');

Pages.settings = function ({ byId }) {
  async function loadSettings() {
    try {
      const { device, powerScale, fanTarget } = await fetchJson('/api/settings');
      byId('device-ip').value = device.ip;
      byId('ui-url').value = device.uiUrl;
      fillTimezones(device.timezone);
      byId('power-scale').value = powerScale;
      byId('power-scale-val').textContent = powerScale + '%';
      if (fanTarget !== undefined) {
        byId('fan-target').value = fanTarget;
        byId('fan-target-val').textContent = fanTarget + ' °C';
        byId('fan-target-card').hidden = false;
      }
    } catch (e) { showToast('Errore caricamento impostazioni', 'error'); }
  }

  async function saveSettings() {
    const btn = byId('btn-save'), label = btn.textContent;
    btn.disabled = true;
    btn.textContent = 'Salvo…';
    try {
      await postJson('/api/settings', {
        device: { uiUrl: byId('ui-url').value.trim(), timezone: byId('tz-select').disabled ? undefined : byId('tz-select').value },
        powerScale: parseInt(byId('power-scale').value),
        fanTarget: byId('fan-target-card').hidden ? undefined : parseInt(byId('fan-target').value)
      });
      showToast('Impostazioni salvate', 'success');
      loadTime();
    } catch (e) { showToast(e.message, 'error'); }
    finally { btn.disabled = false; btn.textContent = label; }
  }

  async function testConnection() {
    const btn = byId('btn-test'), result = byId('test-result');
    const show = (text, color) => { result.textContent = text; result.dataset.tone = color; };
    btn.disabled = true;
    show('Provo…', '');
    try { await postJson('/api/settings/test-connection'); show('Connessa', 'ok'); }
    catch (e) { show('Non raggiungibile', 'danger'); }
    finally { btn.disabled = false; }
  }

  // Fuso assente = firmware precedente alla 1.1.0, che ha l'ora italiana fissa.
  function fillTimezones(current) {
    const sel = byId('tz-select'), zones = Intl.supportedValuesOf('timeZone'), shown = current || 'Europe/Rome';
    if (!zones.includes(shown)) zones.unshift(shown);
    sel.replaceChildren(...zones.map((z) => new Option(z)));
    sel.value = shown;
    sel.disabled = !current;
    byId('tz-old-fw').hidden = !!current;
  }

  function loadTime() {
    fetchJson('/api/home?fresh=1').then((d) => { if (d.time) byId('firmware-time').textContent = d.time; }).catch(() => {});
  }

  // Questa vasca: ogni scelta parte subito, senza Salva.
  const ICON = { Icon: 'Icona', 'Blue tang': 'Pesce chirurgo', 'Your picture': 'La tua immagine', 'This picture cannot be used.': 'Questa immagine non si può usare.' };
  function showLook(look) {
    if (look.nickname === undefined) return;
    byId('look-card').hidden = false;
    byId('nickname').value = look.nickname;
    byId('theme').value = look.theme || 'heliarch';
    byId('icon').replaceChildren(xaLook.picker((k) => ICON[k] ?? k, (icon) => setLook({ icon }), (text) => showToast(text, 'error')));
  }
  const setLook = (values) => postJson('/api/look', values).then(xaLook.load).then((look) => { showLook(look); showToast('Salvato', 'success'); }).catch((e) => showToast(e.message, 'error'));
  byId('nickname').onchange = (e) => setLook({ nickname: e.target.value.trim() });
  byId('theme').onchange = (e) => setLook({ theme: e.target.value });
  xaLook.load().then((look) => { showLook(look); showTank(); }).catch(() => {});

  loadSettings();
  loadTime();
  byId('btn-save').onclick = saveSettings;
  byId('btn-test').onclick = testConnection;
  const tank = byId('tank');
  const showTank = () => { byId('tank-own').hidden = !xaLook.tank(); tank.value = localStorage.getItem('xaqua.tank') || 'own'; if (tank.value === 'own' && !xaLook.tank()) tank.value = 'reef'; };
  showTank();
  tank.onchange = () => { localStorage.setItem('xaqua.tank', tank.value); showToast('Anteprima cambiata', 'success'); };
  // Configurazione e aggiornamenti pesano (leggono YAML): si scaricano solo qui.
  window.HELIARCH_LANG = 'it';
  import(MANAGE).then((m) => m.mount(byId('st-manage'), () => { localStorage.setItem('xaqua.tank', 'own'); return xaLook.load().then(showTank); })).catch((e) => console.warn('Configurazione non disponibile:', e.message));
};
