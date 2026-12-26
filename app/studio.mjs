// The tank in full screen: a screensaver under the light the lamp gives now, and the panel to put fish, corals and plants in it.
import { checkTank } from '../profile/check.mjs';
import { HABITATS } from '../scene/habitat-of.mjs';

const kind = (kind, label, color, cm, count = 1) => [label, color, { kind, cm, count }], own = (label, shape, cm, count, colors, more = {}) => [label, colors[0], { shape, cm, count, colors, ...more }];
export const FISH = [
  kind('clown', 'Clownfish', '#ff7a1c', 8, 2), kind('hippo', 'Blue tang', '#2458e8', 16), kind('yellow', 'Yellow tang', '#ffd400', 15), kind('purple', 'Purple tang', '#6a3fd0', 16), kind('flame', 'Flame angel', '#f0401c', 9),
  kind('copperband', 'Copperband', '#f0a030', 14), kind('foxface', 'Foxface', '#ffcf1a', 16), kind('chromis', 'Chromis', '#5fd0c0', 6, 6), kind('anthias', 'Anthias', '#ff7a90', 8, 5), kind('cardinal', 'Cardinalfish', '#c8c8c0', 6, 3),
  kind('gramma', 'Royal gramma', '#a03cc8', 7), kind('sixline', 'Sixline wrasse', '#b04a80', 7), kind('firefish', 'Firefish', '#f0603c', 7, 2), kind('tetra', 'Neon tetra', '#28b4ff', 4, 12),
  own('Red discus', 'disc', 16, 2, ['#ff6a2c', '#e8431a', '#ffb27a'], { eye: '#ffd23c' }), own('Blue discus', 'disc', 16, 2, ['#5fa8d8', '#3a70b0'], { marks: [{ type: 'bars', color: '#2a4668', count: 7 }] }), own('Angelfish', 'angel', 12, 2, ['#d8d8d0'], { marks: [{ type: 'bars', color: '#20242c', count: 3 }] }),
  own('Goldfish', 'fancy', 14, 1, ['#ff8a2c', '#f0641c', '#ffd8a8']), own('Corydoras', 'cory', 6, 5, ['#b89a78', '#6a5440'], { level: 'bottom' }),
  kind('pigeon', 'Orange discus', '#ff8a26', 16, 2), kind('cobalt', 'Cobalt discus', '#4cb4dc', 16, 2), kind('ruby', 'Ruby discus', '#f2461c', 16, 2), kind('scalare', 'Scalare', '#e8ecee', 13, 2), kind('rummy', 'Rummy-nose tetra', '#e8201c', 5, 10), kind('silver', 'Silver tetra', '#9fb8c8', 5, 10)
];
export const DECOR = [
  ['Live rock', 'live-rock', 34], ['Stone', 'stone', 22], ['Boulder', 'boulder', 26], ['Slab', 'slab', 24], ['Branch', 'branch', 50], ['Log', 'log', 50], ['Grass', 'grass', 40], ['Carpet', 'carpet', 5], ['Broad leaves', 'broadleaf', 24], ['Large leaves', 'leafy', 26], ['Fern', 'fern', 20], ['Pot', 'pot', 16],
  ['Table coral', 'coral-table', 26, '#7ad0a0'], ['Bush coral', 'coral-bush', 18, '#a080f0'], ['Horn coral', 'coral-horn', 18, '#f0a0c8'], ['Finger coral', 'coral-finger', 16, '#60c8f0'], ['Branching coral', 'coral-branch', 20, '#c07ad8'], ['Fan coral', 'coral-fan', 22, '#f07850'], ['Plate coral', 'coral-plate', 22, '#e0a040'],
  ['Brain coral', 'coral-brain', 16, '#70d060'], ['Disc coral', 'coral-disc', 12, '#f06080'], ['Crust coral', 'coral-crust', 18, '#d060c0'], ['Bubble coral', 'coral-bubble', 14, '#a0e0c0'], ['Column coral', 'coral-column', 20, '#c0a060']
];
const rock = (x, z, cm) => ({ what: 'live-rock', at: [x, z], cm });
export const STARTS = {
  Reef: { width_cm: 100, ground: { kind: 'sand', color: '#e8dcc0', cm: 4 }, decor: [rock(-0.5, -0.4, 42), rock(-0.2, -0.5, 34), rock(0.55, -0.4, 38)], fish: [FISH[0][2], FISH[2][2]] },
  Planted: { width_cm: 100, water: 'green', ground: { kind: 'soil', cm: 6 }, decor: [{ what: 'branch', at: [0.2, -0.2], cm: 50 }, { what: 'grass', at: [-0.7, -0.6], cm: 42 }, { what: 'carpet', at: [0.3, 0.5], spread_cm: 40 }], fish: [FISH[13][2]] },
  Discus: { width_cm: 120, water: 'tea', back: '#14181a', ground: { kind: 'sand', color: '#8a7358', cm: 4 }, decor: [{ what: 'branch', at: [0.25, -0.25], cm: 62, lean: 38 }], fish: [FISH[14][2], FISH[15][2]] },
  Goldfish: { width_cm: 100, ground: { kind: 'sand', color: '#d8c8a0', cm: 4 }, decor: [{ what: 'stone', at: [-0.5, -0.4] }], fish: [FISH[17][2]] }
};
const same = (a, b) => { const bare = ({ count, cm, level, ...x }) => JSON.stringify(x); return bare(a) === bare(b); };
const clone = (x) => JSON.parse(JSON.stringify(x));

// `light()` is the state of the scene now. `save(tank)` is missing when the device cannot keep a drawing.
export function studio({ el, t, scenes, lamps, tank: first, start, light, save, choose }) {
  let tank = first ? clone(first) : null, shown = tank ?? start, view = null, wait, lock = null, idle, busy = false;
  const canvas = el('canvas'), panel = el('aside'), said = el('p', { className: 'note' }), box = el('dialog', { className: 'studio', ariaLabel: t('Your tank') }, canvas, panel); said.setAttribute('role', 'status');
  const button = (label, onclick, props = {}) => el('button', { type: 'button', textContent: t(label), onclick, ...props });
  const paint = () => view?.setHabitat(shown).catch(() => { said.textContent = t('This tank cannot be drawn.'); });
  const change = (edit) => { const next = clone(tank); edit(next); const [error] = checkTank(next); if (error) { said.textContent = error; return; } said.textContent = ''; tank = shown = next; clearTimeout(wait); wait = setTimeout(paint, 250); draw(); };
  const fit = () => view?.resize(box.classList.contains('calm') || innerWidth < 720 ? 0 : panel.offsetWidth);

  const line = (label, colour, count, less, more) => { const dot = el('i'); dot.style.background = colour; return el('div', { className: 'pick' }, dot, el('span', { textContent: t(label) }), el('button', { type: 'button', textContent: '−', ariaLabel: t('Fewer: {0}', t(label)), disabled: !count, onclick: less }), el('b', { textContent: count }), el('button', { type: 'button', textContent: '+', ariaLabel: t('More: {0}', t(label)), onclick: more })); };
  const fold = (label, open, ...kids) => { const d = el('details', { open }, el('summary', { textContent: t(label) }), ...kids); d.dataset.fold = label; return d; };
  const slide = (label, value, min, max, step, set) => el('label', { className: 'slide' }, t(label), el('input', { type: 'range', min, max, step, value, onchange: (e) => set(Number(e.target.value)) }));
  function draw() {
    const kept = Object.fromEntries([...panel.querySelectorAll('details')].map((d) => [d.dataset.fold, d.open])), top = panel.scrollTop, open = (k, or) => kept[k] ?? or, parts = [];
    parts.push(el('div', { className: 'pair' }, button('Full screen', calm), button('Close', () => box.close())));
    if (save) {
      parts.push(fold('Start from', open('Start from', !tank), el('div', { className: 'chips' }, ...Object.entries(STARTS).map(([k, v]) => button(k, () => { tank = shown = clone(v); paint(); draw(); })))));
      parts.push(fold('Ready scenes', open('Ready scenes', !tank), el('p', { className: 'note', textContent: t('Terrariums are ready made for now: their animals cannot be changed yet.') }), el('div', { className: 'chips' }, ...Object.entries(HABITATS).filter(([k]) => k !== 'none').map(([k, label]) => button(label, () => { tank = null; shown = k; paint(); draw(); })))));
      if (tank) {
        const fish = tank.fish ?? [], decor = tank.decor ?? [];
        parts.push(fold('Fish', open('Fish', true), ...FISH.map(([label, colour, f]) => { const i = fish.findIndex((x) => same(x, f)), n = i < 0 ? 0 : fish[i].count ?? 1; return line(label, colour, n, () => change((x) => { if (n > 1) x.fish[i].count = n - 1; else x.fish.splice(i, 1); }), () => change((x) => { if (i < 0) (x.fish ??= []).push({ ...clone(f), count: 1 }); else x.fish[i].count = Math.min(30, n + 1); })); })));
        parts.push(fold('Rocks, plants and corals', open('Rocks, plants and corals', false), el('div', { className: 'chips' }, ...DECOR.map(([label, what, cm, color]) => button(label, () => change((x) => { const n = (x.decor ??= []).length; x.decor.push({ what, at: [Math.round(Math.sin(n * 2.4) * 70) / 100, Math.round(Math.cos(n * 1.7) * 50) / 100], cm, ...(color && { color }) }); }))))));
        parts.push(fold('In the tank', open('In the tank', false), ...decor.map((d, i) => { const label = DECOR.find((x) => x[1] === d.what)?.[0] ?? d.what; return el('fieldset', {}, el('legend', { textContent: `${i + 1}. ${t(label)}` }), slide('Left, right', d.at[0], -1, 1, 0.05, (v) => change((x) => { x.decor[i].at[0] = v; })), slide('Back, front', d.at[1], -1, 1, 0.05, (v) => change((x) => { x.decor[i].at[1] = v; })), slide('Size', d.cm ?? 25, 4, 80, 1, (v) => change((x) => { x.decor[i].cm = v; })), button('Remove it', () => change((x) => { x.decor.splice(i, 1); }))); })));
        parts.push(fold('Water and background', open('Water and background', false), el('div', { className: 'chips' }, ...[['clear', 'Clear'], ['green', 'Green'], ['tea', 'Amber water']].map(([k, label]) => button(label, () => change((x) => { x.water = k; }), { ariaPressed: String((tank.water ?? 'clear') === k) }))),
          el('label', { className: 'slide' }, t('Background'), el('input', { type: 'color', value: tank.back ?? '#0a2a50', onchange: (e) => change((x) => { x.back = e.target.value; }) })), el('label', { className: 'slide' }, t('Sand'), el('input', { type: 'color', value: tank.ground?.color ?? '#d8c8a0', onchange: (e) => change((x) => { x.ground = { ...x.ground, color: e.target.value }; }) }))));
      }
      parts.push(button('Save this tank', async () => { if (busy) return; busy = true; const ok = tank ? await save(tank) : (choose(shown), true); busy = false; said.textContent = t(ok ? 'Saved.' : 'Not saved.'); }, { className: 'wide' }), said);
    }
    panel.replaceChildren(...parts); panel.scrollTop = top;
  }

  // Screensaver: only the tank. A touch or a key brings the panel back. Browsers keep the screen on only over HTTPS.
  async function calm() {
    box.classList.add('calm'); fit();
    await box.requestFullscreen?.().catch(() => {});
    try { lock = await navigator.wakeLock?.request('screen'); } catch { /* the phone decides */ }
    canvas.onclick = wake;
  }
  function wake() { box.classList.remove('calm'); canvas.onclick = null; lock?.release(); lock = null; if (document.fullscreenElement) document.exitFullscreen(); fit(); }
  box.addEventListener('keydown', (e) => { if (box.classList.contains('calm')) { e.preventDefault(); wake(); } });
  const left = () => { if (!document.fullscreenElement && box.classList.contains('calm')) wake(); };
  document.addEventListener('fullscreenchange', left); addEventListener('resize', fit);
  box.onclose = () => { clearTimeout(wait); lock?.release(); document.removeEventListener('fullscreenchange', left); removeEventListener('resize', fit); box.remove(); };

  document.body.append(box); draw(); box.showModal();
  import(`${scenes}habitat.js`).then(({ createHabitat }) => {
    if (!box.isConnected) return;
    view = createHabitat(canvas, { base: scenes, lively: true, still: matchMedia('(prefers-reduced-motion: reduce)').matches }); view.setLamps(lamps); paint(); fit(); let last = 0;
    const frame = (now) => { if (!box.isConnected) return view.dispose(); requestAnimationFrame(frame); if (document.hidden || now - last < 32) return; last = now; view.set(light()); view.render(now / 1000); };
    requestAnimationFrame(frame);
  }).catch(() => { said.textContent = t('This browser cannot draw the 3D view.'); if (!save) panel.append(said); });
  return box;
}
