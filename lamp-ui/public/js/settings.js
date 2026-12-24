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

  loadSettings();
  loadTime();
  byId('btn-save').onclick = saveSettings;
  byId('btn-test').onclick = testConnection;
  const tank = byId('tank');
  tank.value = localStorage.getItem('xaqua.tank') || 'reef';
  tank.onchange = () => { localStorage.setItem('xaqua.tank', tank.value); showToast('Anteprima cambiata', 'success'); };
  // Configurazione e aggiornamenti pesano (leggono YAML): si scaricano solo qui.
  window.HELIARCH_LANG = 'it';
  import(MANAGE).then((m) => m.mount(byId('st-manage'))).catch((e) => console.warn('Configurazione non disponibile:', e.message));
};
