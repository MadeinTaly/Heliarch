'use strict';

/**
 * Converte un orario HH:MM nella banda canonica.
 * Banda = fascia di durata variabile che raggruppa orari simili.
 */
function bandForTime(hhmm) {
  if (!hhmm || typeof hhmm !== 'string') return null;
  const [h, m] = hhmm.split(':').map(Number);
  if (isNaN(h) || isNaN(m)) return null;
  if (h < 0 || h > 23 || m < 0 || m > 59) return null;
  const mins = h * 60 + m;

  // Intervalli bandie: [start_mins, end_mins) → banda
  // Allineati ai preset dell'app originale: alba 09:00 = sunrise, 10:00 = morning, 11:00 = day.
  if (mins >= 5 * 60 && mins < 10 * 60) return 'sunrise';
  if (mins >= 10 * 60 && mins < 11 * 60) return 'morning';
  if (mins >= 11 * 60 && mins < 16 * 60) return 'day';
  if (mins >= 16 * 60 && mins < 19 * 60) return 'afternoon';
  if (mins >= 19 * 60 && mins < 20 * 60) return 'sunset';
  if (mins >= 20 * 60 && mins < 22 * 60) return 'evening';
  if (mins >= 22 * 60 || mins < 2 * 60) return 'night';
  if (mins >= 2 * 60 && mins < 5 * 60) return 'latenight';
  return null;
}

module.exports = { bandForTime };
