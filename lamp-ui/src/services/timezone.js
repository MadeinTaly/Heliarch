'use strict';

// L'ESP non ha il database dei fusi: vuole la regola POSIX (es. "<+01>-1<+02>,M3.5.0/2,M10.5.0/3"),
// che qui si ricava dai dati del browser.

const DAY_MS = 86400e3, YEARS = 5;

// Scostamento da UTC in minuti, a un dato istante.
function offsetReader(timeZone) {
  const fmt = new Intl.DateTimeFormat('en-US', { timeZone, hourCycle: 'h23', year: 'numeric', month: 'numeric', day: 'numeric', hour: 'numeric', minute: 'numeric' });
  return (ms) => {
    const p = Object.fromEntries(fmt.formatToParts(ms).map((x) => [x.type, +x.value]));
    return Math.round((Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute) - ms) / 60e3);
  };
}

// Cambi d'ora di un anno: { from, to, wall } con wall = ora locale (prima del cambio) letta come UTC.
function transitions(offsetAt, year) {
  const out = [], end = Date.UTC(year + 1, 0, 1);
  for (let t = Date.UTC(year, 0, 1), from = offsetAt(t); t < end; t += DAY_MS) {
    const to = offsetAt(t + DAY_MS);
    if (to === from) continue;
    let lo = t, hi = t + DAY_MS;
    while (hi - lo > 60e3) { const mid = lo + Math.floor((hi - lo) / 120e3) * 60e3; if (offsetAt(mid) === from) lo = mid; else hi = mid; }
    out.push({ from, to, wall: new Date(hi + from * 60e3) });
    from = to;
  }
  return out;
}

const hm = (min) => Math.floor(min / 60) + (min % 60 ? ':' + String(min % 60).padStart(2, '0') : '');
const zoneName = (off) => `<${off < 0 ? '-' : '+'}${String(Math.floor(Math.abs(off) / 60)).padStart(2, '0')}${Math.abs(off) % 60 ? String(Math.abs(off) % 60).padStart(2, '0') : ''}>`;

// "Mm.s.g/ora" valida per tutti gli anni osservati; null se il cambio non segue una regola fissa.
function rule(walls) {
  const key = (d) => [d.getUTCMonth() + 1, d.getUTCDay(), d.getUTCHours() * 60 + d.getUTCMinutes()].join();
  if (new Set(walls.map(key)).size !== 1) return null;
  const isLast = (d) => new Date(+d + 7 * DAY_MS).getUTCMonth() !== d.getUTCMonth();
  const weeks = new Set(walls.map((d) => Math.ceil(d.getUTCDate() / 7)));
  const week = walls.every(isLast) ? 5 : weeks.size === 1 ? [...weeks][0] : null;
  const d = walls[0];
  return week && `M${d.getUTCMonth() + 1}.${week}.${d.getUTCDay()}/${hm(d.getUTCHours() * 60 + d.getUTCMinutes())}`;
}

/** Regola POSIX di un fuso IANA. Lancia se il fuso non esiste o se la sua ora legale non segue una regola fissa. */
function posixTz(timeZone, year = new Date().getFullYear()) {
  const offsetAt = offsetReader(timeZone), changes = [];
  for (let y = year; y < year + YEARS; y++) changes.push(...transitions(offsetAt, y));
  // Il segno POSIX e' rovesciato: est di Greenwich = negativo.
  const std = changes.length ? Math.min(...changes.map((c) => c.to)) : offsetAt(Date.UTC(year, 0, 1));
  const base = zoneName(std) + (std > 0 ? '-' : '') + hm(Math.abs(std));
  if (!changes.length) return base;

  const dst = Math.max(...changes.map((c) => c.to));
  const on = changes.filter((c) => c.to === dst), off = changes.filter((c) => c.to === std);
  const start = on.length === YEARS && rule(on.map((c) => c.wall)), stop = off.length === YEARS && rule(off.map((c) => c.wall));
  if (!start || !stop || changes.length !== 2 * YEARS) throw new Error('Ora legale di ' + timeZone + ' irregolare: fuso non supportato dalla lampada');
  return `${base}${zoneName(dst)}${dst - std === 60 ? '' : (dst > 0 ? '-' : '') + hm(Math.abs(dst))},${start},${stop}`;
}

module.exports = { posixTz };
