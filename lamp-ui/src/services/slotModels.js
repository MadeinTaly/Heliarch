'use strict';

// Schedule a slot: una giornata = lista di slot { ora, asset }. L'ASSET e' un colore FISSO
// (le tabelle dell'app originale, presets.js): assegnato a qualunque ora da' sempre lo
// stesso punto. Tra uno slot e il successivo l'ESP rampa; da notte/spento verso il
// giorno si tiene il buio e si salta (vedi pointsToSchedule), come nell'app.
// Serializzato in ColorTransitionList (formato legacy accettato dall'ESP, una sola POST).

const { SCHEDULE } = require('./presets');
const { bandForTime } = require('./scheduleUtils');

// --- Fasce di default: quelle dell'app originale, fotoperiodo accorciato a ~10 h (10:00-20:00) ---
const FASCE = [
  { key: 'alba',       label: 'Alba',       defTime: '10:00' },
  { key: 'mattina',    label: 'Mattina',    defTime: '11:00' },
  { key: 'picco',      label: 'Picco',      defTime: '13:00' },
  { key: 'pomeriggio', label: 'Pomeriggio', defTime: '17:00' },
  { key: 'tramonto',   label: 'Tramonto',   defTime: '19:00' },
  { key: 'sera',       label: 'Sera',       defTime: '20:00' },
  { key: 'notturna',   label: 'Notte',      defTime: '22:00' },
  { key: 'notte',      label: 'Notte fonda', defTime: '00:00' }
];

// --- Asset: id -> cella FISSA della tabella { band, condition } (righe/colonne del CSV dell'app) ---
// Solo i tipi dei 6 preset (sereno e nuvoloso). hold: spento tiene il buio fino allo slot dopo.
const DAY_ASSETS = [
  ['alba', 'sunrise', 'Alba', '🌅'], ['mattina', 'morning', 'Mattina', '🌤️'], ['picco', 'day', 'Picco', '☀️'],
  ['pomeriggio', 'afternoon', 'Pomeriggio', '🌞'], ['tramonto', 'sunset', 'Tramonto', '🌇']
];
const WEATHER = [['', 'clear', '', ''], ['-nuvoloso', 'cloudy', ' nuvoloso', '⛅']];
const ASSETS = [];
DAY_ASSETS.forEach(([id, band, label, emoji]) => WEATHER.forEach(([sfx, condition, lsfx, esfx]) =>
  ASSETS.push({ id: id + sfx, label: label + lsfx, emoji: emoji + esfx, band, condition })));
ASSETS.push({ id: 'spento', label: 'Spento', emoji: '⚫', off: true, hold: true });

// Asset EXTRA: colore fisso A, B, W ed eventuale effetto dell'ESP per tutto lo slot (gruppo = divisore nel picker).
const EXTRA = [
  ['Effetti', 'day', [
    ['fx-nuvole-lente', 'Nuvole lente', '☁️', 48, 80, 56, { name: 'clouds', intensity: 45, speed: 20 }],
    ['fx-nuvole-veloci', 'Nuvole veloci', '🌬️', 48, 80, 56, { name: 'clouds', intensity: 50, speed: 85 }],
    ['fx-pioggia', 'Pioggia', '🌧️', 9, 45, 23, { name: 'rain', intensity: 50, speed: 50 }],
    ['fx-fulmini', 'Fulmini', '⚡', 4, 35, 11, { name: 'lightning', intensity: 50, speed: 50 }],
    ['fx-temporale', 'Temporale', '⛈️', 3, 30, 6, { name: 'storm', intensity: 60, speed: 50 }],
    ['fx-riflessi', 'Riflessi', '〰️', 36, 90, 81, { name: 'ripple', intensity: 35, speed: 50 }],
    ['fx-nebbia', 'Nebbia', '🌫️', 12, 36, 24, { name: 'fog', intensity: 40, speed: 30 }]]],
  // Utopya: B = indaco 420 nm, il blu 450 nm utile alla fotosintesi viene dal bianco; ambra (LED a fosfori) rende poco e scalda.
  ['Optimal', 'day', [
    ['optimal-alba', 'Optimal alba', '🌅', 0, 60, 20],
    ['optimal-mattina', 'Optimal mattina', '🌤️', 10, 100, 50],
    ['optimal-picco', 'Optimal picco', '☀️', 60, 100, 80],
    ['optimal-pomeriggio', 'Optimal pomeriggio', '🌞', 30, 100, 50]]]
];
EXTRA.forEach(([group, band, rows]) => rows.forEach(([id, label, emoji, A, B, W, fx]) =>
  ASSETS.push({ id, label, emoji, band, group, color: { A, B, W }, ...(fx && { fx }) })));

// Notte standard dei preset: Moonlight con fade temporizzato (entrata 30', uscita 30' = rampa d'alba).
ASSETS.push({ id: 'moonlight-sfumata', label: 'Moonlight (sfumata)', emoji: '🌙', band: 'night', group: 'Notte',
  color: { A: 0, B: 0.3, W: 0 }, fade: { I: 30, O: 30 } });
// Luna vera: l'ESP scala lo slot per la fase di stanotte (piena = tutta la notte, nuova = buio). Max = blu 0,3%.
ASSETS.push({ id: 'fase-lunare', label: 'Fase lunare', emoji: '🌗', band: 'night', group: 'Notte',
  color: { A: 0, B: 0.3, W: 0 }, fade: { I: 30, O: 30 }, fx: { name: 'moon' } });
// Altre lune sfumate a intensità diverse (blu sotto l'1%).
[0.2, 0.4, 0.6, 0.8, 1].forEach(B => ASSETS.push({ id: `moonlight-${String(B).replace('.', '')}`, label: `Moonlight ${String(B).replace('.', ',')}%`,
  emoji: '🌙', band: 'night', group: 'Notte', color: { A: 0, B, W: 0 }, fade: { I: 30, O: 30 } }));

// Slot ritoccato a mano: il colore sta nello slot (selection[i].color), non nell'asset.
ASSETS.push({ id: 'custom', label: 'Custom', emoji: '🎨', band: 'day', custom: true });

// Colore fisso degli asset di tabella.
ASSETS.forEach((a) => { if (!a.color && !a.off && !a.custom) a.color = { ...SCHEDULE[a.band][a.condition] }; });

// --- Preset: orari e asset di ogni fascia ---
// Tutti: dopo il tramonto la Fase lunare, un'ora dopo, fino alla rampa d'alba.
const DAY_KEYS = DAY_ASSETS.map(([id]) => id);
const DAY_TIMES = Object.fromEntries(FASCE.filter(f => DAY_KEYS.includes(f.key)).map(f => [f.key, f.defTime]));
const CLEAR = Object.fromEntries(DAY_KEYS.map(k => [k, k]));
const CLOUDY = Object.fromEntries(DAY_KEYS.map(k => [k, k + '-nuvoloso']));
const preset = (id, name, emoji, sel, times) => ({ id, name, emoji,
  sel: { ...sel, notte: 'fase-lunare' }, times: { ...DAY_TIMES, ...times, notte: '20:00' } });
const PRESETS = [
  preset('intermedia', 'Barriera intermedia', '🪸', CLEAR),
  preset('profonda', 'Barriera profonda', '🐚', CLOUDY),
  preset('plenilunio', 'Notte di plenilunio', '🌕', { ...CLEAR, pomeriggio: 'pomeriggio-nuvoloso' }),
  // ~12 h di luce (08:30-20:30), 9 h utili, 5 h di picco: Acropora cresce di piu' con fotoperiodi lunghi, Stylophora soffre sotto le 8 h.
  preset('optimal', 'Optimal', '🎯',
    { alba: 'optimal-alba', mattina: 'optimal-mattina', picco: 'optimal-picco', pomeriggio: 'optimal-pomeriggio', tramonto: 'tramonto' },
    { alba: '09:00', mattina: '10:00', picco: '12:00' })
];

const ZERO = { Amber: 0, Blue: 0, White: 0 };

function assetById(id) { return ASSETS.find(a => a.id === id) || null; }
// Canali a 0.1: sotto l'1% serve per la luce lunare.
const round1 = v => Math.round(v * 10) / 10;
function clamp100(v) { return Math.max(0, Math.min(100, round1(v))); }

// Tipi tolti (vecchi salvataggi): il tipo base della fascia oraria, Moonlight di notte.
const BAND_ASSET = { sunrise: 'alba', morning: 'mattina', day: 'picco', afternoon: 'pomeriggio', sunset: 'tramonto', evening: 'tramonto' };
function normalizeModelId(modelId, time) {
  if (assetById(modelId)) return modelId;
  if (modelId === 'off') return 'spento';
  const band = bandForTime(time);
  if (band === 'night' || band === 'latenight') return 'moonlight-sfumata';
  return (BAND_ASSET[band] || 'picco') + (/nuvol|piov|acquazz/.test(String(modelId)) ? '-nuvoloso' : '');
}
const pct = v => Math.max(0, Math.min(100, Math.round(Number(v) || 0)));
const FX_NAMES = ['clouds', 'rain', 'lightning', 'storm', 'ripple', 'fog', 'moon'];
function cleanColor(c) {
  c = c && typeof c === 'object' ? c : {};
  // Vecchi salvataggi con Power (P): intensita' fusa nei canali.
  const k = c.P == null ? 1 : pct(c.P) / 100;
  const ch = v => clamp100(Number(v) || 0);
  const out = { A: ch(c.A * k), B: ch(c.B * k), W: ch(c.W * k) };
  // F fade si/no (assente = tiene solo a fine giornata); T temporizzata: I/O minuti di rampa in entrata/uscita.
  if (typeof c.F === 'boolean') out.F = c.F;
  if (typeof c.T === 'boolean') out.T = c.T;
  for (const k of ['I', 'O']) if (c[k] != null) out[k] = Math.max(0, Math.min(1440, Math.round(Number(c[k]) || 0)));
  // X effetto (nome noto, altrimenti nessuno) con XI intensità e XS velocità 0..100.
  if (FX_NAMES.includes(c.X)) Object.assign(out, { X: c.X, XI: pct(c.XI ?? 50), XS: pct(c.XS ?? 50) });
  return out;
}
function normalizeSelection(selection) {
  return (Array.isArray(selection) ? selection : []).filter(s => s && typeof s === 'object')
    .map(s => {
      const out = { ...s, modelId: normalizeModelId(s.modelId, s.time) };
      if (out.modelId === 'custom') out.color = cleanColor(s.color); else delete out.color;
      return out;
    });
}

function timeToSec(t) { const [h, m, s = 0] = String(t).split(':').map(Number); return h * 3600 + m * 60 + s; }
function secToTime(sec) {
  sec = ((Math.round(sec) % 86400) + 86400) % 86400;
  const h = Math.floor(sec / 3600), m = Math.floor((sec % 3600) / 60), s = sec % 60;
  const p = (n) => String(n).padStart(2, '0');
  return `${p(h)}:${p(m)}:${p(s)}`;
}

/** Colore fisso di un asset: non dipende dall'ora. */
function resolveColor(asset) {
  const c = asset && !asset.off && asset.color;
  return c ? { Amber: c.A, Blue: c.B, White: c.W } : { ...ZERO };
}

// Slot normalizzato -> punto per pointsToSchedule. hold: true = tiene, false = sfuma, null = sfuma salvo
// l'ultimo slot (che tiene fino al mattino). inSec/outSec = rampe temporizzate (outSec null = automatica).
function slotPoint(s) {
  const asset = assetById(s.modelId), sec = timeToSec(s.time || '12:00');
  if (asset.custom) {
    const c = s.color, explicit = typeof c.F === 'boolean', timed = c.F && c.T;
    return { sec, color: resolveColor({ color: c }), hold: explicit ? !c.F : null, explicit,
      fx: c.X ? { name: c.X, intensity: c.XI, speed: c.XS } : null,
      inSec: timed ? (c.I || 0) * 60 : 0, outSec: timed ? (c.O || 0) * 60 : null };
  }
  const { fade, fx = null } = asset;
  return { sec, color: resolveColor(asset), hold: fade ? false : asset.hold || null, fx,
    inSec: fade ? fade.I * 60 : 0, outSec: fade ? fade.O * 60 : null };
}

/**
 * Compone gli slot in una ColorTransitionList.
 * @param {Array} selection [{ fascia, modelId (id asset), time:'HH:MM', color? (solo custom) }]
 */
function composeSchedule(selection) {
  if (!Array.isArray(selection) || !selection.length) return { Period: 86400, Steps: 0, ColorTransitionList: [] };
  const points = normalizeSelection(selection).map(slotPoint);
  if (new Set(points.map(p => p.sec)).size !== points.length) throw invalid('Orari duplicati');
  const sch = pointsToSchedule(points);
  if (sch.Steps > MAX_STEPS) throw invalid(`Troppe fasce: la giornata genera ${sch.Steps} step, max ${MAX_STEPS}`);
  if (fxWindows(sch.ColorTransitionList) > MAX_FX) throw invalid(`Troppi effetti: max ${MAX_FX} finestre`);
  return sch;
}

// Limiti di apiSchedulePost nel firmware: oltre MAX_STEPS rifiuta, oltre MAX_FX finestre le scarta in silenzio.
const MAX_STEPS = 64, MAX_FX = 32;
function invalid(msg) { const e = new Error(msg); e.status = 400; return e; }
// Come il firmware: step consecutivi e contigui con lo stesso effetto = una finestra.
function fxWindows(list) {
  let n = 0, last = null;
  for (const st of list) {
    const e = st.Effect;
    if (!e) continue;
    const start = timeToSec(st.Time);
    const k = `${e.name}|${e.intensity ?? 50}|${e.speed ?? 50}`;
    if (last && last.k === k && last.end % 86400 === start) last.end += st.DeltaSeconds;
    else { n++; last = { k, end: start + st.DeltaSeconds }; }
  }
  return n;
}

// Ogni slot = [rampa in entrata] + colore fermo + [rampa in uscita]. Tra due slot c'e' UNA rampa
// A->B da (fine A - uscita A) a (inizio B + entrata B); senza rampa il firmware salta di colpo.
const DAWN_SEC = 30 * 60;  // rampa d'alba di default (uscita dello slot notturno)
function pointsToSchedule(points) {
  const sorted = [...points].sort((a, b) => a.sec - b.sec);
  const n = sorted.length;
  const dur = sorted.map((p, i) => { const d = sorted[(i + 1) % n].sec - p.sec; return d <= 0 ? d + 86400 : d; });
  const inS = sorted.map((p, i) => Math.min(p.inSec || 0, dur[i]));
  const outS = sorted.map((p, i) => {
    const nxt = sorted[(i + 1) % n], room = dur[i] - inS[i];
    if (p.outSec != null) return Math.min(p.outSec, room);
    // Notte -> giorno: tieni il colore notturno e sali verso l'alba negli ultimi DAWN_SEC prima dello slot
    // del mattino (niente salto). Fade spento esplicito = salto netto. Notte -> notte: rampa su tutto lo slot.
    const holds = p.hold === true || (i === n - 1 && p.hold !== false);
    if (!holds) return room;
    if (p.explicit) return 0;
    return nxt.hold ? room : Math.min(DAWN_SEC, room);
  });
  const c100 = (c) => ({ Amber: clamp100(c.Amber), Blue: clamp100(c.Blue), White: clamp100(c.White) });
  const list = [];
  const push = (start, len, from, to, fx) => {
    if (len <= 0) return;
    const ct = { From: c100(from), To: c100(to), DeltaSeconds: len, Time: secToTime(start) };
    if (fx) ct.Effect = { ...fx };
    list.push(ct);
  };
  for (let i = 0; i < n; i++) {
    const p = sorted[i], nxt = sorted[(i + 1) % n], end = p.sec + dur[i];
    push(p.sec + inS[i], dur[i] - inS[i] - outS[i], p.color, p.color, p.fx);
    // Effetto dello slot in cui la rampa parte: senza uscita parte all'inizio dello slot dopo.
    // La luna vale solo sulla tenuta: nelle rampe il colore e' quello pieno dello slot.
    const rfx = outS[i] > 0 ? p.fx : nxt.fx;
    push(end - outS[i], outS[i] + inS[(i + 1) % n], p.color, nxt.color, rfx && rfx.name !== 'moon' ? rfx : null);
  }
  return { Period: 86400, Steps: list.length, ColorTransitionList: list };
}

function defaultSelection() {
  const { sel, times } = PRESETS[0];
  return Object.keys(sel).map(k => ({ fascia: k, modelId: sel[k], time: times[k] }));
}

// Luna di adesso, 0..1 del ciclo (0 = nuova, 0,5 = piena): stesso calcolo di moonAge in firmware/heliarch/core.h.
const SYNODIC = 29.530588853;
const moonPhase = (ms) => { const d = ((ms / 1000 - 947182440) / 86400) % SYNODIC; return (d < 0 ? d + SYNODIC : d) / SYNODIC; };
// Disegno della luna come si vede dall'emisfero nord: crescente illuminata a destra, calante a sinistra.
function moonSvg(phase) {
  const right = phase < 0.5, k = Math.cos(2 * Math.PI * phase), rx = Math.abs(9 * k).toFixed(2);
  return '<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="9" fill="currentColor" fill-opacity=".22"/>' +
    `<path fill="currentColor" d="M12 3A9 9 0 0 ${right ? 1 : 0} 12 21A${rx} 9 0 0 ${right === k > 0 ? 0 : 1} 12 3Z"/></svg>`;
}

module.exports = {
  FASCE, ASSETS, PRESETS,
  resolveColor, composeSchedule, defaultSelection, normalizeSelection,
  assetById, MAX_STEPS, moonPhase, moonSvg
};
