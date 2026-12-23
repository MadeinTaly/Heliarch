'use strict';

/**
 * Colore interpolato (non arrotondato) di una ColorTransitionList a daySec secondi dalla mezzanotte; null = lista vuota.
 * Come scheduleAt del firmware: step attivo piu' recente; altrimenti To dell'ultimo step finito.
 */
function colorAt(colorTransitionList, daySec) {
  daySec = ((daySec % 86400) + 86400) % 86400;
  let best = null, bestOff = Infinity, last = null, since = Infinity;
  for (const ct of colorTransitionList || []) {
    // Time "HH:MM:SS" o "date - HH:MM:SS"
    const m = ct.Time && String(ct.Time).match(/(\d{1,2}):(\d{2})(?::(\d{2}))?\s*$/);
    if (!m) continue;
    const start = +m[1] * 3600 + +m[2] * 60 + +(m[3] || 0), len = ct.DeltaSeconds;
    const off = (daySec - start + 86400) % 86400;
    if (len && (off < len || len >= 86400) && off < bestOff) { best = ct; bestOff = off; }
    const ended = (daySec - (start + len) % 86400 + 86400) % 86400;
    if (ended < since) { since = ended; last = ct; }
  }
  if (!best) return last && last.To;
  const k = bestOff / Math.min(best.DeltaSeconds, 86400);
  const lerp = (n) => best.From[n] + (best.To[n] - best.From[n]) * k;
  return { Amber: lerp('Amber'), Blue: lerp('Blue'), White: lerp('White') };
}

/** Colore atteso a interi, per il confronto con la lampada. */
function expectedAt(colorTransitionList, daySec) {
  const c = colorAt(colorTransitionList, daySec);
  return c && { Amber: Math.round(c.Amber), Blue: Math.round(c.Blue), White: Math.round(c.White) };
}

// Ciclo experimental attivo: l'atteso e' la base dell'ESP (schedule gia' scalata e col fotoperiodo
// accorciato) x masterPower, non la lastSchedule piena. Accetta lo stato ESP grezzo.
// out dell'ESP e' gia' moltiplicato per masterPower: l'atteso va scalato allo stesso modo.
const masterK = (st) => (st && typeof st.masterPower === 'number' ? st.masterPower : 100) / 100;
function expBase(st) {
  if (!st || !st.exp || !st.exp.active || !st.base) return null;
  const k = masterK(st);
  return { Amber: (st.base.A || 0) * k, Blue: (st.base.B || 0) * k, White: (st.base.W || 0) * k };
}

module.exports = { colorAt, expectedAt, expBase };
