'use strict';

const {
  FASCE, ASSETS, PRESETS,
  resolveColor, composeSchedule, defaultSelection, normalizeSelection, assetById
} = require('../src/services/slotModels');

const sumDelta = (sch) => sch.ColorTransitionList.reduce((a, ct) => a + ct.DeltaSeconds, 0);
const fromAt = (sch, hhmm) => sch.ColorTransitionList.find((ct) => ct.Time.endsWith(hhmm + ':00')).From;

describe('slotModels — asset', () => {
  test('id unici', () => {
    expect(new Set(ASSETS.map((a) => a.id)).size).toBe(ASSETS.length);
  });

  test('ogni preset usa asset esistenti, con un orario per ogni fascia usata', () => {
    PRESETS.forEach((p) => Object.keys(p.sel).forEach((k) => {
      expect(assetById(p.sel[k])).not.toBeNull();
      expect(p.times[k]).toMatch(/^\d{2}:\d{2}$/);
    }));
  });

  test('ogni preset compone una giornata chiusa (86400s)', () => {
    PRESETS.forEach((p) => {
      const sel = Object.keys(p.sel).map((k) => ({ fascia: k, modelId: p.sel[k], time: p.times[k] }));
      expect(sumDelta(composeSchedule(sel))).toBe(86400);
    });
  });

  test('tutti i preset: dopo il tramonto la Fase lunare fino all alba, luna solo sulla tenuta', () => {
    const moon = { Amber: 0, Blue: 0.3, White: 0 };
    const min = (t) => { const [h, m] = t.split(':').map(Number); return h * 60 + m; };
    PRESETS.forEach((p) => {
      expect(p.sel.notte).toBe('fase-lunare');
      expect(p.sel.sera).toBeUndefined();
      expect(p.sel.notturna).toBeUndefined();
      expect(min(p.times.notte) - min(p.times.tramonto)).toBe(60);
      const list = composeSchedule(Object.keys(p.sel).map((k) => ({ fascia: k, modelId: p.sel[k], time: p.times[k] }))).ColorTransitionList;
      expect(list.reduce((t, ct) => t + ct.DeltaSeconds, 0)).toBe(86400);
      const hold = list.find((ct) => JSON.stringify(ct.From) === JSON.stringify(moon) && JSON.stringify(ct.To) === JSON.stringify(moon));
      expect(hold).toBeTruthy();
      expect(hold.Effect).toEqual({ name: 'moon' });
      expect(list.filter((ct) => ct.Effect && ct.Effect.name === 'moon')).toEqual([hold]);
      const dawn = list.find((ct) => JSON.stringify(ct.From) === JSON.stringify(moon) && ct.To.Blue > 1);
      expect(dawn.DeltaSeconds).toBe(1800);  // uscita 30' nella rampa d'alba
    });
  });

  test('ogni asset non spento ha un colore fisso (novilunio = buio)', () => {
    ASSETS.filter((a) => !a.off && !a.custom && a.condition !== 'moonless').forEach((a) => {
      expect(resolveColor(a)).not.toEqual({ Amber: 0, Blue: 0, White: 0 });
    });
  });

  test('asset extra: solo effetti + Moonlight; solo i 6 preset base', () => {
    const extra = ASSETS.filter((a) => a.group);
    expect(extra.every((a) => a.fx || a.id.startsWith('moonlight-') || a.id.startsWith('optimal-'))).toBe(true);
    expect(PRESETS.map((p) => p.id)).toEqual(['intermedia', 'profonda', 'plenilunio', 'optimal']);
  });

  test('spento -> tutto 0', () => {
    expect(resolveColor(assetById('spento'))).toEqual({ Amber: 0, Blue: 0, White: 0 });
  });

  test('colori di tabella: profilo intermedio', () => {
    expect(resolveColor(assetById('picco')).White).toBe(80);
  });
});

describe('slotModels — un asset vale uguale a qualunque ora', () => {
  test('"picco" alle 07:00 e alle 23:00 = stesso punto', () => {
    const sel = (t) => [{ modelId: 'picco', time: t }, { modelId: 'spento', time: t === '07:00' ? '12:00' : '03:00' }];
    expect(fromAt(composeSchedule(sel('07:00')), '07:00'))
      .toEqual(fromAt(composeSchedule(sel('23:00')), '23:00'));
  });

  test('"alba" spostata alle 13:00 resta il colore alba', () => {
    const sch = composeSchedule([{ modelId: 'alba', time: '13:00' }, { modelId: 'spento', time: '20:00' }]);
    expect(fromAt(sch, '13:00')).toEqual({ Amber: 0, Blue: 100, White: 0 });
  });
});

describe('slotModels — composeSchedule', () => {
  test('default selection -> 7 step, Period 86400, somma 86400, Time HH:MM:SS', () => {
    const sch = composeSchedule(defaultSelection());
    expect(sch.Period).toBe(86400);
    expect(sch.Steps).toBe(7);  // 5 fasce diurne + Moonlight tenuta + rampa d'alba
    expect(sumDelta(sch)).toBe(86400);
    sch.ColorTransitionList.forEach((ct) => expect(ct.Time).toMatch(/^\d{2}:\d{2}:\d{2}$/));
  });

  test('To = From dello step successivo, tranne notte -> alba che tiene il buio', () => {
    const list = composeSchedule(defaultSelection()).ColorTransitionList;
    list.forEach((ct, i) => {
      const next = list[(i + 1) % list.length];
      if (ct.Time.endsWith('00:00:00')) expect(ct.To).toEqual(ct.From);
      else expect(ct.To).toEqual(next.From);
    });
  });

  test('spento in mezzo alla giornata: buio tenuto fino allo slot dopo', () => {
    const sch = composeSchedule(defaultSelection().map((s) => (s.fascia === 'picco' ? { ...s, modelId: 'spento' } : s)));
    const ct = sch.ColorTransitionList.find((x) => x.Time.includes('13:00'));
    expect(ct.From).toEqual({ Amber: 0, Blue: 0, White: 0 });
    expect(ct.To).toEqual(ct.From);
  });

  test('selezione vuota -> schedule vuoto', () => {
    const sch = composeSchedule([]);
    expect(sch.Steps).toBe(0);
    expect(sch.ColorTransitionList).toEqual([]);
  });

  test('orari non ordinati -> step ordinati', () => {
    const sch = composeSchedule([
      { modelId: 'novilunio', time: '22:00' }, { modelId: 'alba', time: '06:30' }, { modelId: 'picco', time: '12:00' }
    ]);
    const times = sch.ColorTransitionList.map((ct) => ct.Time.slice(13));
    expect(times).toEqual([...times].sort());
  });
});

describe('slotModels — selezioni del vecchio modello', () => {
  test('convertite nell\'asset che davano a quell\'ora', () => {
    expect(normalizeSelection([
      { modelId: 'sereno', time: '07:30' }, { modelId: 'nuvoloso', time: '12:30' }, { modelId: 'eclissi', time: '19:00' },
      { modelId: 'plenilunio', time: '22:00' }, { modelId: 'auto', time: '23:00' }, { modelId: 'off', time: '12:00' }
    ]).map((s) => s.modelId)).toEqual(['alba', 'picco-nuvoloso', 'tramonto', 'moonlight-sfumata', 'moonlight-sfumata', 'spento']);
  });

  test('asset già validi restano invariati', () => {
    expect(normalizeSelection([{ modelId: 'picco-nuvoloso', time: '03:00' }])[0].modelId).toBe('picco-nuvoloso');
  });
});

// Preset 'intermedia' = app originale, 'profonda' = stessi slot in colonna cloudy:
// colore raggiunto a ogni orario [A,B,W] (intensita' dell'app originale gia' fusa nei canali), rampa tra fasce, notte buia tenuta fino all'alba.
describe('slotModels — preset = app originale (giorno)', () => {
  // Alba..pomeriggio = app originale; tramonto a metà intensità, notte Moonlight sfumata.
  const TIMES = ['10:00', '11:00', '13:00', '17:00'];
  const APK = {
    intermedia: [[0,100,0],[0,100,20],[100,100,80],[50,100,20],[5,25,3]],
    profonda:   [[0,80,0],[0,80,16],[80,80,64],[40,80,16],[4,20,2]]
  };
  const arr = (c) => [c.Amber, c.Blue, c.White];
  Object.keys(APK).forEach((id) => {
    test(id, () => {
      const p = PRESETS.find((x) => x.id === id);
      const list = composeSchedule(Object.keys(p.sel).map((k) => ({ fascia: k, modelId: p.sel[k], time: p.times[k] }))).ColorTransitionList;
      TIMES.forEach((hhmm, i) => {
        const ct = list.find((x) => x.Time === hhmm + ':00');
        expect(arr(ct.From)).toEqual(APK[id][i]);
        expect(arr(ct.To)).toEqual(APK[id][i + 1]);
      });
    });
  });
});

describe('slot custom', () => {
  const sm = require('../src/services/slotModels');
  const sel = [
    { fascia: 'picco', modelId: 'custom', time: '11:00', color: { A: 300, B: '50', W: -5, P: 80 } },
    { fascia: 'notte', modelId: 'spento', time: '22:00', color: { A: 9 } }
  ];

  test('normalizeSelection: colore solo sui custom, valori 0..100', () => {
    const [c, off] = sm.normalizeSelection(sel);
    expect(c.color).toEqual({ A: 100, B: 40, W: 0 });  // P legacy fuso nei canali (A 300 -> 100, 50 * 0.8)
    expect(off.color).toBeUndefined();
  });

  test('composeSchedule usa il colore dello slot', () => {
    const step = sm.composeSchedule(sel).ColorTransitionList[0];
    expect(step.From).toEqual({ Amber: 100, Blue: 40, White: 0 });
  });

  test('notte custom come ultimo slot: tiene il suo colore fino al mattino, niente rampa notturna', () => {
    const night = sm.composeSchedule([
      { fascia: 'alba', modelId: 'alba', time: '07:30' },
      { fascia: 'notturna', modelId: 'custom', time: '22:00', color: { A: 0, B: 3, W: 0 } }
    ]).ColorTransitionList[1];
    expect(night.To).toEqual(night.From);
  });

  test('Fade sullo slot custom: false tiene anche a metà giornata, true sfuma anche a fine giornata', () => {
    const sel = (F1, F2) => sm.composeSchedule([
      { fascia: 'alba', modelId: 'custom', time: '08:00', color: { A: 0, B: 100, W: 20, F: F1 } },
      { fascia: 'notturna', modelId: 'custom', time: '22:00', color: { A: 0, B: 3, W: 0, F: F2 } }
    ]).ColorTransitionList;
    const [day, night] = sel(false, true);
    expect(day.To).toEqual(day.From);
    expect(night.To).toEqual(day.From);
    expect(sm.normalizeSelection([{ modelId: 'custom', color: { F: 'x' } }])[0].color.F).toBeUndefined();
  });

  test('Fade temporizzata: uscita 30 sulla notte + entrata 30 su alba = una rampa 07:00-08:00, resto fermo', () => {
    const list = sm.composeSchedule([
      { fascia: 'alba', modelId: 'custom', time: '07:30', color: { A: 0, B: 100, W: 20, F: true, T: true, I: 30, O: 0 } },
      { fascia: 'notte', modelId: 'custom', time: '22:00', color: { A: 0, B: 3, W: 0, F: true, T: true, I: 0, O: 30 } }
    ]).ColorTransitionList;
    const t = list.map(s => [s.Time.slice(-8), s.DeltaSeconds, s.From.Blue, s.To.Blue]);
    expect(t).toEqual([
      ['08:00:00', 14 * 3600, 100, 100], // alba ferma fino alle 22
      ['22:00:00', 9 * 3600, 3, 3],      // notte ferma
      ['07:00:00', 3600, 3, 100]         // rampa a cavallo delle 07:30
    ]);
    expect(list.reduce((a, s) => a + s.DeltaSeconds, 0)).toBe(86400);
  });

  test('Fade temporizzata: minuti oltre la durata dello slot vengono tagliati', () => {
    const list = sm.composeSchedule([
      { fascia: 'a', modelId: 'custom', time: '10:00', color: { A: 0, B: 100, W: 0, F: true, T: true, I: 0, O: 999 } },
      { fascia: 'b', modelId: 'spento', time: '10:20' }
    ]).ColorTransitionList;
    expect(list[0]).toMatchObject({ DeltaSeconds: 1200, Time: '10:00:00' });
    expect(list.reduce((a, s) => a + s.DeltaSeconds, 0)).toBe(86400);
  });
});

describe('slot con effetto', () => {
  const sm = require('../src/services/slotModels');
  const fxOf = (list) => list.map((s) => s.Effect && s.Effect.name);
  const sum = (list) => list.reduce((a, s) => a + s.DeltaSeconds, 0);

  test('asset Effetti: fx valido', () => {
    const fx = sm.ASSETS.filter((a) => a.group === 'Effetti');
    expect(fx.length).toBe(7);
    fx.forEach((a) => {
      expect(['clouds', 'rain', 'lightning', 'storm', 'ripple', 'fog']).toContain(a.fx.name);
    });
  });

  test('gli step dello slot con effetto (tenuta e rampa) hanno Effect, gli altri no', () => {
    const list = sm.composeSchedule([
      { fascia: 'a', modelId: 'picco', time: '08:00' },
      { fascia: 'b', modelId: 'fx-pioggia', time: '12:00' },
      { fascia: 'c', modelId: 'spento', time: '20:00' }
    ]).ColorTransitionList;
    const by = (t) => list.find((s) => s.Time.endsWith(t + ':00'));
    expect(by('08:00').Effect).toBeUndefined();
    expect(by('12:00').Effect).toEqual({ name: 'rain', intensity: 50, speed: 50 });
    expect(by('20:00').Effect).toBeUndefined();
    expect(sum(list)).toBe(86400);
  });

  test('slot con effetto e Fade spento: step di tenuta con Effect fino allo slot dopo', () => {
    const list = sm.composeSchedule([
      { fascia: 'a', modelId: 'custom', time: '08:00', color: { A: 0, B: 50, W: 0, F: false, X: 'fog', XI: 40, XS: 30 } },
      { fascia: 'b', modelId: 'spento', time: '12:00' }
    ]).ColorTransitionList;
    expect(list[0]).toMatchObject({ DeltaSeconds: 4 * 3600, Effect: { name: 'fog', intensity: 40, speed: 30 } });
    expect(list.slice(1).every((s) => !s.Effect)).toBe(true);
  });

  test('slot adiacenti con lo stesso effetto: step consecutivi con Effect identico', () => {
    const list = sm.composeSchedule([
      { fascia: 'a', modelId: 'fx-nuvole-lente', time: '09:00' },
      { fascia: 'b', modelId: 'fx-nuvole-lente', time: '12:00' },
      { fascia: 'c', modelId: 'spento', time: '15:00' }
    ]).ColorTransitionList;
    const fx = list.filter((s) => s.Effect);
    expect(fx.length).toBeGreaterThan(1);
    fx.forEach((s) => expect(s.Effect).toEqual(fx[0].Effect));
    expect(sum(list)).toBe(86400);
  });

  test('rampa temporizzata in entrata su slot con effetto: la rampa che parte nel suo span ha Effect', () => {
    const list = sm.composeSchedule([
      { fascia: 'a', modelId: 'custom', time: '06:00', color: { A: 0, B: 0, W: 0, F: false } },  // Fade spento: niente rampa d'alba
      { fascia: 'b', modelId: 'custom', time: '08:00', color: { A: 0, B: 100, W: 0, F: true, T: true, I: 30, O: 0, X: 'storm', XI: 60, XS: 50 } }
    ]).ColorTransitionList;
    const ramp = list.find((s) => s.Time.endsWith('08:00:00') && s.From.Blue === 0 && s.To.Blue === 100);
    expect(ramp.Effect.name).toBe('storm');
    expect(fxOf(list).filter(Boolean).length).toBe(list.filter((s) => s.Time >= '08:00:00').length);
    expect(sum(list)).toBe(86400);
  });

  test('custom: X/XI/XS restano in normalizeSelection, nome ignoto scartato, valori 0..100', () => {
    const [ok, bad, hi] = sm.normalizeSelection([
      { modelId: 'custom', color: { A: 0, B: 0, W: 0, X: 'rain', XI: 30, XS: 70 } },
      { modelId: 'custom', color: { X: 'laser', XI: 30, XS: 70 } },
      { modelId: 'custom', color: { X: 'clouds', XI: 999, XS: -4 } }
    ]);
    expect(ok.color).toMatchObject({ X: 'rain', XI: 30, XS: 70 });
    expect(bad.color).toEqual({ A: 0, B: 0, W: 0 });
    expect(hi.color).toMatchObject({ X: 'clouds', XI: 100, XS: 0 });
  });

  test('senza effetto nessuno step ha la chiave Effect (salvo la luna della Fase lunare)', () => {
    const list = sm.composeSchedule(sm.defaultSelection()).ColorTransitionList;
    list.filter((s) => !(s.Effect && s.Effect.name === 'moon')).forEach((s) => expect(s).not.toHaveProperty('Effect'));
  });
});

describe('slotModels — limiti firmware', () => {
  const p2 = (n) => String(n).padStart(2, '0');
  // 48 fasce ogni 30' con fade temporizzato: hold + rampa = 2 step a fascia.
  const many = (n, color = { F: true, T: true, I: 5, O: 5 }) => Array.from({ length: n }, (_, i) => ({
    modelId: 'custom', time: `${p2(Math.floor(i / 2))}:${i % 2 ? '30' : '00'}`, color: { A: i % 2 ? 0 : 50, B: 50, W: 50, ...color }
  }));
  const sm = require('../src/services/slotModels');

  test('oltre 64 step: errore 400 invece di una lista che l\'ESP rifiuta', () => {
    let err;
    try { composeSchedule(many(48)); } catch (e) { err = e; }
    expect(err.status).toBe(400);
    expect(err.message).toMatch(/Troppe fasce: .* max 64/);
  });

  test('entro il limite: step <= 64', () => {
    expect(composeSchedule(many(30)).Steps).toBeLessThanOrEqual(sm.MAX_STEPS);
  });

  test('oltre 32 finestre effetto: errore 400', () => {
    // effetti alternati: ogni step e' una finestra nuova
    const sel = many(33, { X: 'rain' }).map((s, i) => ({ ...s, color: { ...s.color, X: i % 2 ? 'rain' : 'fog' } }));
    let err;
    try { composeSchedule(sel); } catch (e) { err = e; }
    expect(err && err.message).toMatch(/Troppi effetti/);
  });

  test('orari duplicati: errore 400, niente giornata da 48 h', () => {
    expect(() => composeSchedule([{ modelId: 'alba', time: '10:00' }, { modelId: 'picco', time: '10:00' }])).toThrow('Orari duplicati');
  });
});

test('luna: fase alle date note e lato illuminato', () => {
  const sm = require('../src/services/slotModels'), at = (iso) => sm.moonPhase(Date.parse(iso));
  expect(Math.abs(at('2024-01-25T17:54Z') - 0.5)).toBeLessThan(0.03);                      // piena
  expect(Math.abs(((at('2024-01-11T11:57Z') + 0.5) % 1) - 0.5)).toBeLessThan(0.03);        // nuova
  expect(sm.moonSvg(0.1)).toMatch(/A9 9 0 0 1 12 21A7\.28 9 0 0 0 12 3Z/);    // falce crescente: a destra
  expect(sm.moonSvg(0.4)).toMatch(/A9 9 0 0 1 12 21A7\.28 9 0 0 1 12 3Z/);    // gibbosa crescente
  expect(sm.moonSvg(0.6)).toMatch(/A9 9 0 0 0 12 21A7\.28 9 0 0 0 12 3Z/);    // gibbosa calante
  expect(sm.moonSvg(0.9)).toMatch(/A9 9 0 0 0 12 21A7\.28 9 0 0 1 12 3Z/);    // falce calante: a sinistra
});
