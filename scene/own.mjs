// A tank described by its keeper: the `tank` section of a profile. Sizes are in cm, places go from -1 to 1 (left to right, back to front).
import * as THREE from 'three';
import { makeFish, ownSpecies } from './fish.mjs';
import { habitatMaterial, rnd } from './materials.mjs';
import { blades, geometryOf, ground, keepIn, lander } from './parts.mjs';
import { coral, livePaint } from './reef.mjs';

// what: [file, piece]. Several pieces = a different one each time, so that two stones are never the same.
const SCANS = {
  stone: ['forest', 'sasso', 'sasso2'], boulder: ['desert', 'masso'], slab: ['desert', 'lastra'], 'live-rock': ['reef', 'roccia1', 'roccia3', 'roccia2', 'roccia4'],
  branch: ['forest', 'ramo'], log: ['forest', 'tronco'], fern: ['forest', 'felce2', 'felce'], broadleaf: ['forest', 'anturio'], leafy: ['forest', 'calathea'],
  'coral-table': ['reef', 'tavola'], 'coral-bush': ['reef', 'cespo'], 'coral-horn': ['reef', 'corno'], 'coral-finger': ['reef', 'dita'], 'coral-branch': ['reef', 'rami'], 'coral-fan': ['reef', 'ventaglio'], 'coral-plate': ['reef', 'foglio'], 'coral-brain': ['reef', 'cervello'], 'coral-disc': ['reef', 'disco'], 'coral-crust': ['reef', 'crosta'], 'coral-bubble': ['reef', 'bolle'], 'coral-column': ['reef', 'colonna']
};
const SOLID = new Set(['stone', 'boulder', 'slab', 'live-rock', 'branch', 'log', 'pot']), PLANT = new Set(['fern', 'broadleaf', 'leafy']);
const CM = { grass: 40, carpet: 5, stone: 22, boulder: 26, slab: 24, 'live-rock': 28, branch: 45, log: 50, pot: 16 };
const TINT = 'diffuseColor.rgb = diffuse * (dot(sampledDiffuseColor.rgb, vec3(.3, .6, .1)) * 2.6 + .06);';
const lively = 'glow = diffuseColor.rgb * uLight * .1 * ao;', rgb = (c) => `vec3(${new THREE.Color(c).toArray().map((v) => v.toFixed(4)).join()})`;
const shades = (c, spread = 0.09) => [-spread, 0, spread].map((d) => new THREE.Color(c).offsetHSL(d * 0.12, 0, d));

export async function own({ U, models, base, chance, W, H, D }, tank) {
  const { width_cm: wide = 100, ground: soil = {}, decor = [], fish = [] } = tank, unit = W / wide;
  const files = [...new Set(decor.map((d) => SCANS[d.what]?.[0]).filter(Boolean))], [map, ...sets] = await Promise.all([new THREE.TextureLoader().loadAsync(`${base}models/${soil.kind === 'soil' ? 'litter' : 'sand'}.webp`), ...files.map(models)]);
  const scans = Object.fromEntries(files.map((f, i) => [f, sets[i]])), group = new THREE.Group(), solid = [], spot = new THREE.Object3D();
  const deep = (soil.cm ?? 5) * unit, bed = (x, z) => deep * (1 + 0.22 * Math.sin(x * 1.1 + 1) - 0.35 * z + 0.06 * Math.sin(x * 6 + z * 5));
  group.add(ground(U, { W, D, height: bed, map, repeat: 1.1, wet: true, bumps: 'normal = rough(normal, vW * 36., .3);', paint: soil.color ? `diffuseColor.rgb = ${rgb(soil.color)} * (.35 + 1.1 * dot(diffuseColor.rgb, vec3(.3, .6, .1)));` : 'diffuseColor.rgb = pow(diffuseColor.rgb, vec3(.7));' }));

  const land = lander(solid, bed), plain = (color, o = {}) => habitatMaterial(U, { color, roughness: 0.85, ...o }, { wet: true, bumps: 'normal = rough(normal, vO * 26., .3);' });
  const pieces = (d, i) => { const [file, ...ids] = SCANS[d.what], list = []; scans[file][ids[i % ids.length]].traverse((o) => { if (o.isMesh) list.push(o); }); return list; };
  // Puts a thing where it was asked, as big as it was asked, and never through the glass.
  function place(meshes, d, i, { sink = 0.06, squash = 1 } = {}) {
    const box = new THREE.Box3(), [px, pz] = d.at, x = px * (W / 2 - 0.12), z = pz * (D / 2 - 0.12);
    for (const m of meshes) { m.geometry.computeBoundingBox(); box.union(m.geometry.boundingBox); }
    const side = box.getSize(new THREE.Vector3()), big = Math.max(side.x, side.y, side.z), s = Math.min((d.cm ?? CM[d.what] ?? 18) * unit, H * 0.98) / big;
    spot.position.set(x, land(x, z).y - (box.min.y + side.y * sink) * s, z); spot.rotation.set(0, THREE.MathUtils.degToRad(d.turn ?? Math.round(rnd(i + 2) * 360)), THREE.MathUtils.degToRad(d.lean ?? 0)); spot.scale.set(s, s * squash, s); spot.updateMatrix();
    const at = keepIn(meshes.map((m) => m.geometry), spot.matrix, W, D);
    for (const m of meshes) { m.applyMatrix4(at); m.updateMatrixWorld(); m.userData.decor = i; group.add(m); if (SOLID.has(d.what)) solid.push(m); }
  }

  const things = decor.map((d, i) => [d, i]), hard = things.filter(([d]) => SOLID.has(d.what)), soft = things.filter(([d]) => !SOLID.has(d.what));
  for (const [d, i] of [...hard, ...soft]) {
    if (d.what === 'grass' || d.what === 'carpet') {
      const low = d.what === 'carpet', r = ((d.spread_cm ?? (low ? 40 : 18)) * unit) / 2, tall = Math.min((d.cm ?? CM[d.what]) * unit, H * 0.92), [px, pz] = d.at, count = Math.round(Math.min(low ? 900 : 150, (low ? 900 : 260) * r));
      const spread = (n) => { const a = n * 2.39996, k = Math.sqrt((n + 0.5) / count) * r, x = THREE.MathUtils.clamp(px * (W / 2 - 0.12) + Math.cos(a) * k, -W / 2 + 0.08, W / 2 - 0.08), z = THREE.MathUtils.clamp(pz * (D / 2 - 0.12) + Math.sin(a) * k * (low ? 0.7 : 0.6), -D / 2 + 0.08, D / 2 - 0.08); return [x, bed(x, z) - 0.02, z]; }; // it roots in the ground, never on what stands there
      const m = blades(U, { count, tall, wide: low ? 0.024 : 0.055, wet: true, sway: low ? 0.02 : 0.15 / Math.max(tall, 0.6), colours: shades(d.color ?? (low ? '#7cbf38' : '#6aa832')), place: spread }); m.userData.decor = i; group.add(m);
    } else if (d.what === 'pot') {
      const profile = [[0, 0], [0.24, 0], [0.42, 0.22], [0.46, 0.5], [0.34, 0.78], [0.24, 0.86], [0.3, 0.98], [0.25, 0.98], [0.19, 0.86], [0.3, 0.7]].map(([r, y]) => new THREE.Vector2(r, y));
      place([new THREE.Mesh(new THREE.LatheGeometry(profile, 32), plain(d.color ?? '#b9643c', { side: THREE.DoubleSide }))], d, i, { sink: 0.04 });
    } else if (d.what.startsWith('coral-')) {
      const g = geometryOf(pieces(d, i)[0]), brain = d.what === 'coral-brain', m = coral(U, g, [d.color ?? '#c07ad8'], brain); m.setMatrixAt(0, new THREE.Matrix4()); place([m], d, i, { sink: brain ? 0.25 : 0.08, squash: brain ? 0.7 : 1 });
    } else {
      const live = d.what === 'live-rock', plant = PLANT.has(d.what);
      place(pieces(d, i).map((o) => new THREE.Mesh(geometryOf(o), habitatMaterial(U, { map: live ? null : o.material.map, ...(d.color && { color: d.color }), roughness: plant ? 0.6 : 0.95, ...(plant && { alphaTest: 0.45, side: THREE.DoubleSide }) },
        { wet: true, baked: true, sway: plant ? 0.1 : 0, stiff: 1.4, bumps: plant ? '' : 'normal = rough(normal, vO * 38., .35);', paint: `${live ? livePaint : d.color ? TINT : plant ? 'diffuseColor.rgb *= 1.35;' : ''} ${plant ? lively : ''}` }))), d, i, { sink: plant ? 0.02 : 0.08 });
    }
  }

  // Everyone keeps to a depth, and turns before the glass.
  const list = fish.map((f, i) => {
    const species = ownSpecies(f, unit), half = species.size * 0.5, y = { top: 1.62, middle: 1.08, bottom: 0.42 }[f.level ?? 'middle'], count = f.count ?? 1, z = ((i * 0.37) % 0.7) - 0.3;
    return { species, count, seed: i + 1, start: i * 2.4, home: [0, THREE.MathUtils.clamp(y, deep + half * 0.7 + 0.2, H - 0.32 - half * 0.7), z], range: [Math.max(W / 2 - half - 0.3, 0.3), f.level === 'bottom' ? 0.03 : 0.13, Math.max(D / 2 - 0.42 - Math.abs(z), 0.1)], pace: species.size > 0.4 ? 0.7 : 1 };
  });
  const swimmers = makeFish(U, list, chance); group.add(swimmers.group); swimmers.group.traverse((o) => { o.userData.shade = false; });
  return { group, wet: true, water: tank.water, back: tank.back, stand: tank.stand, step: swimmers.swim, touch: swimmers.touch };
}
