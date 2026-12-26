'use strict';
// La vasca in 3D con la luce e gli effetti della lampada. Si scarica solo quando serve; se non parte resta la luce di lightview.js.
(function () {
  const BASE = new URL('../scene/', document.currentScript.src).href;
  const LAMPS = [{ id: 'A', role: 'light', peak_nm: 597, max_w: 11 }, { id: 'B', role: 'light', peak_nm: 470, max_w: 60 }, { id: 'W', role: 'light', cct_k: 10000, max_w: 70 }];

  const WORDS = { 'See the whole tank': 'Guarda tutta la vasca', 'See it from in the water': 'Guarda da dentro l\'acqua' };

  // now(t) -> { light: [ambra, blu, bianco] 0..1, flash, effect }
  window.habitatView = async function (canvas, now, button) {
    const picked = localStorage.getItem('xaqua.tank'), chosen = picked && picked !== 'own' ? picked : xaLook.tank() ?? 'reef';
    if (chosen === 'none') throw new Error('nessuna vasca scelta');   // resta la luce di lightview.js
    const { createHabitat, mix, lookButton } = await import(BASE + 'habitat.js');
    const still = matchMedia('(prefers-reduced-motion: reduce)').matches, view = createHabitat(canvas, { base: BASE, still, compact: true, lively: true, room: getComputedStyle(document.body).getPropertyValue('--deep').trim() });
    const size = new ResizeObserver(() => view.resize());
    let last = 0, seen = true;
    const io = new IntersectionObserver((e) => { seen = e[e.length - 1].isIntersecting; });
    view.setLamps(LAMPS);
    try { await view.setHabitat(chosen); } catch (e) { view.dispose(); throw e; }
    lookButton?.(button, (k) => WORDS[k])(view);   // manca se il browser ha ancora in cache la scena di prima
    size.observe(canvas); io.observe(canvas);
    requestAnimationFrame(function draw(t) {
      if (!canvas.isConnected) { size.disconnect(); io.disconnect(); view.dispose(); return; }
      requestAnimationFrame(draw);
      if (!seen || document.hidden || t - last < 32) return;
      last = t;
      const { light, flash, effect } = now(t), [A, B, W] = light;
      view.set({ lamp: true, ...mix(LAMPS, { A: A * 100, B: B * 100, W: W * 100 }), levels: { A, B, W }, flash, effect });
      view.render(t / 1000);
    });
  };
})();
