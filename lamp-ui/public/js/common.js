'use strict';
// Helper condivisi da tutte le pagine.

// Registro delle pagine: ogni file fa Pages.<nome> = (ctx) => {...}, avviata da router.js (li' e' descritto ctx).
const Pages = {};

function showToast(message, type = 'success') {
  const colors = { success: 'bg-emerald-700', error: 'bg-red-600', info: 'bg-blue-600' };
  const toast = document.createElement('div');
  toast.className = `toast ${colors[type] || colors.info}`;
  toast.textContent = message;
  const container = document.getElementById('toast-container');
  while (container.children.length >= 3) container.firstChild.remove();
  container.appendChild(toast);
  const close = () => { toast.style.opacity = '0'; toast.style.transform = 'translateX(100%)'; setTimeout(() => toast.remove(), 300); };
  toast.onclick = close;
  setTimeout(close, type === 'error' ? 7000 : 3000);
}

// Watt alla presa: base + canali al 100% + ventola al 100%. Tarati su 19 giorni di letture della presa (12/2026), errore tipico 1 W.
const LAMP_W = { base: 2.5, A: 11, B: 59.1, W: 69.6, fan: 2.6 };
const lampWatts = (c, fanPct) => LAMP_W.base + ((c.Amber || 0) * LAMP_W.A + (c.Blue || 0) * LAMP_W.B + (c.White || 0) * LAMP_W.W + (fanPct || 0) * LAMP_W.fan) / 100;

// Luce di ogni canale al 100%, in sRGB lineare: spettro dei suoi LED per i watt del canale,
// scalato sul totale. Conti e ipotesi in tests/ledColor.test.js; i valori negativi sono colori fuori dallo schermo.
const LED_RGB = { A: [0.048, 0.0142, -0.0026], B: [-0.0848, 0.0268, 0.7223], W: [0.1886, 0.2214, 0.2803] };

// Colore della luce mescolata dai tre canali (0..100), luminosita' in radice (si vede anche il 5%).
function lightRgb(a, b, w) {
  const mix = [0, 1, 2].map((i) => (a * LED_RGB.A[i] + b * LED_RGB.B[i] + w * LED_RGB.W[i]) / 100);
  const low = Math.min(...mix, 0), peak = Math.max(...mix) - low || 1, lum = Math.sqrt(Math.max(a, b, w, 0) / 100);
  return mix.map((v) => Math.round(((v - low) / peak) ** (1 / 2.2) * 255 * lum)).join(' ');
}

// Tinta da anteprima: colore reale dei canali, mai sotto un quarto di luminosita' (se no la luce lunare e' nero). null = spenta.
function lightTint(c) {
  const a = c.Amber || 0, b = c.Blue || 0, w = c.White || 0, peak = Math.max(a, b, w);
  if (peak <= 0) return null;
  const rgb = lightRgb(a / peak * 100, b / peak * 100, w / peak * 100).split(' ').map(Number), f = .25 + .75 * Math.sqrt(peak / 100);
  return `rgb(${rgb.map((v) => Math.round(v * f)).join(' ')})`;
}

const FX_NAMES = { clouds: 'Nuvole', rain: 'Pioggia', lightning: 'Fulmini', storm: 'Temporale', ripple: 'Riflessi', fog: 'Nebbia' };

// Stato termico uguale in Home e in Lampada: tono, nota breve, frase.
function tempState(st) {
  const t = st.Temperature, th = st.thermal || {};
  if (th.lock) return ['danger', 'Blocco termico', 'Blocco termico: lampada spenta, serve lo sblocco'];
  if (th.trip) return ['danger', 'Troppo caldo: luci spente', 'Troppo caldo: protezione attiva'];
  if (th.sensor_lost) return ['warn', 'Sensore muto', 'Sensore di temperatura non risponde'];
  if (t >= 45) return [t >= 60 ? 'danger' : 'warn', 'Calda: ventola in spinta', 'Calda: ventola in spinta'];
  return ['ok', 'Nella norma', 'Temperatura sotto controllo'];
}

const escapeHtml = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

// JSON della risposta; lancia con il messaggio dell'ESP per stato d'errore, `error` o `ok: false`.
async function fetchJson(url, init) {
  const r = await fetch(url, init);
  const d = await r.json().catch(() => ({}));
  if (!r.ok || d.error || d.ok === false) throw new Error(d.error || 'HTTP ' + r.status);
  return d;
}
const postJson = (url, body = {}) => fetchJson(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) })
  .then((d) => { window.dispatchEvent(new Event('xa:changed')); return d; });

// Colore fisso e giornata nuova fermano il ciclo experimental della lampada: si chiede prima.
async function confirmStopsExperimental(what) {
  let active = false;
  try { active = ((window.liveState && window.liveState()) || await fetchJson('/api/home')).status.exp.active; } catch (e) { /* stato ignoto: si procede */ }
  return !active || confirm(`C’è un ciclo experimental attivo (acclimatazione o trattamento): ${what} lo ferma. Continuare?`);
}
