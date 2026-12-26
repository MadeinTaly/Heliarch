import * as THREE from 'three';
import { makeFish, reefFish } from './fish.mjs';
import { habitatMaterial, rnd } from './materials.mjs';
import { geometryOf, ground, keepIn, lander } from './parts.mjs';

const hex = (c) => new THREE.Color(c);
// Living colours: skin, growing tips, and what glows under blue light.
const SKIN = {
  lilac: [0x5a4a86, 0xc9b2ff, 0x3a2a90], teal: [0x1f7a68, 0xb8ffe0, 0x0e9a6a], rose: [0xb8436e, 0xffc2d8, 0xa01a48], azure: [0x2f58b8, 0xa6e4ff, 0x1a50d8], lime: [0x6f8f2a, 0xe8ff9a, 0x4aa010],
  gold: [0xa8742a, 0xffe6a0, 0x9a5a08], rust: [0xa83c1c, 0xffa070, 0xc02c08], plum: [0x6e2f66, 0xf0a8ff, 0x7a1a90], moss: [0x3f6f38, 0xc6f5a0, 0x1c8a20], blush: [0xc77a5a, 0xfff0d8, 0xa03c20], mint: [0x3fae90, 0xe0fff0, 0x10b088]
};
// scan, x, z, size, turn, skin. Height and tilt come from the rock underneath.
const ROCKS = [['roccia1', -1.35, -0.3, 1.35, 0.4, 0], ['roccia3', -0.72, -0.42, 1.15, 2.1, 0], ['roccia2', -1.78, 0.12, 0.8, 1.2, 0], ['roccia4', -0.85, 0.22, 0.85, 0.2, 0], ['roccia2', -1.28, -0.38, 0.95, 3.6, 0.52],
  ['roccia1', 1.35, -0.4, 1.1, 2.9, 0], ['roccia4', 0.92, -0.12, 0.85, 1.7, 0], ['roccia2', 1.75, 0.08, 0.72, 0.4, 0], ['roccia3', 1.42, -0.42, 0.85, 4.4, 0.32]];
const CORALS = [['tavola', -1.42, -0.32, 0.98, 0.5, 'teal'], ['cespo', -0.78, -0.3, 0.74, 1.1, 'lilac'], ['rami', -1.95, -0.02, 0.62, 2.2, 'azure'], ['dita', -1.12, 0.3, 0.55, 0.3, 'rose'], ['foglio', -0.5, 0.18, 0.6, 5.6, 'rust'], ['bolle', -1.68, 0.48, 0.34, 1, 'moss'], ['cervello', -0.86, 0.5, 0.5, 2.4, 'mint'], ['crosta', -1.72, 0.2, 0.5, 2, 'plum'], ['dita', -0.52, -0.12, 0.46, 2.2, 'gold'], ['corno', -1.15, -0.5, 0.7, 3, 'azure'], ['ventaglio', -1.9, -0.45, 0.6, 1, 'blush'], ['rami', -1.02, 0.02, 0.44, 4, 'lime'],
  ['corno', 1.28, -0.45, 0.95, 0.9, 'gold'], ['ventaglio', 0.86, -0.34, 0.6, 3.1, 'lime'], ['cespo', 1.72, -0.15, 0.58, 4, 'rose'], ['crosta', 1.1, 0.16, 0.5, 0.6, 'plum'], ['dita', 1.62, 0.3, 0.42, 5, 'azure'], ['foglio', 0.72, 0.1, 0.42, 1.6, 'plum'],
  ['disco', 0.06, 0.5, 0.3, 0.4, 'rust'], ['disco', 0.36, 0.66, 0.24, 2, 'lime'], ['cervello', 1.22, 0.56, 0.44, 5, 'blush'], ['rami', 1.98, -0.42, 0.55, 2, 'teal'], ['crosta', 1.62, -0.42, 0.55, 3, 'moss'], ['dita', 1.02, -0.1, 0.4, 1, 'blush'], ['tavola', 1.72, -0.62, 0.62, 2, 'plum']];

export const livePaint = `{ float n = noise3(vO * 5.5) * .6 + noise3(vO * 15.) * .4, m = noise3(vW * 2.1 + 9.);
  vec3 c = mix(vec3(.36, .32, .3), vec3(.7, .64, .57), vBake.r * .6 + n * .4); c = mix(c, vec3(.52, .2, .44), smoothstep(.46, .64, m) * .75); c = mix(c, vec3(.66, .3, .46), smoothstep(.62, .76, n) * .5); c = mix(c, vec3(.3, .4, .18), smoothstep(.6, .78, noise3(vW * 3.3 + 31.)) * .5); diffuseColor.rgb = c * (.55 + .45 * ao); }`;
const POLYPS = 'normal = rough(normal, vO * 46., .55);';
// A brain coral keeps its green in the valleys, not on the ridges.
const VALLEYS = 'float valley = 1. - smoothstep(.2, .6, vBake.r); diffuseColor.rgb = mix(vBase * .75, vTip * .5, valley); glow = vFluo * uBlue * (.15 + valley) * ao;';
const flesh = (U, brain) => habitatMaterial(U, { roughness: brain ? 0.55 : 0.62 }, { wet: true, baked: true, living: true, bumps: POLYPS, ...(brain && { paint: VALLEYS }) });
// One coral for each colour: from it come the skin, the growing tips and the glow.
export function coral(U, geometry, colours, brain = false) {
  const m = new THREE.InstancedMesh(geometry, flesh(U, brain), colours.length), all = [[], [], []];
  for (const c of colours) { const base = hex(c), { h, s, l } = base.getHSL({}); [base.clone().multiplyScalar(0.55), new THREE.Color().setHSL(h, Math.min(s + 0.15, 1), Math.min(l + 0.28, 0.9)), new THREE.Color().setHSL(h, 0.9, 0.3)].forEach((x, k) => all[k].push(...x.toArray())); }
  ['aBase', 'aTip', 'aFluo'].forEach((a, k) => geometry.setAttribute(a, new THREE.InstancedBufferAttribute(new Float32Array(all[k]), 3)));
  return m;
}

export async function reef({ U, models, base, W, D, chance }) {
  const [scans, map] = await Promise.all([models('reef'), new THREE.TextureLoader().loadAsync(`${base}models/sand.webp`)]), group = new THREE.Group(), spot = new THREE.Object3D(), solid = [];
  const geometry = (id) => geometryOf(scans[id]);

  const stone = habitatMaterial(U, { roughness: 0.95 }, { wet: true, baked: true, paint: livePaint, bumps: 'normal = rough(rough(normal, vO * 15., .5), vO * 44., .45);' });
  for (const [id, x, z, s, ry, y] of ROCKS) { const m = new THREE.Mesh(geometry(id), stone); m.position.set(x, y - 0.02, z); m.rotation.y = ry; m.scale.set(s, s * 0.82, s); m.updateMatrixWorld(); group.add(m); solid.push(m); }

  const bed = (x, z) => 0.15 + 0.03 * Math.sin(x * 1.7 + 1) * Math.cos(z * 2.2) - 0.045 * (z + 0.2) + 0.012 * Math.sin(x * 7 + z * 5);
  group.add(ground(U, { W, D, height: bed, map, repeat: 1.1, wet: true, paint: 'diffuseColor.rgb = pow(diffuseColor.rgb, vec3(.62)) * vec3(1.02, 1., .96);', bumps: 'normal = rough(normal, vW * 40., .3);' }));

  const byScan = {}, up = new THREE.Vector3(0, 1, 0), lean = new THREE.Quaternion(), land = lander(solid, bed);
  for (const c of CORALS) (byScan[c[0]] ??= []).push(c);
  const skin = flesh(U, false), brain = flesh(U, true);
  for (const [id, list] of Object.entries(byScan)) {
    const g = geometry(id), m = new THREE.InstancedMesh(g, id === 'cervello' ? brain : skin, list.length), colours = [[], [], []];
    list.forEach(([, x, z, s, ry, tone], i) => {
      const { y, n } = land(x, z); const squat = id === 'cervello' ? 0.62 : 1; spot.position.set(x, y - (id === 'cervello' ? 0.2 : 0.045) * s, z); spot.quaternion.identity().slerp(lean.setFromUnitVectors(up, n), 0.35); spot.rotateY(ry); spot.scale.set(s, s * squat, s); spot.updateMatrix(); m.setMatrixAt(i, keepIn([g], spot.matrix, W, D));
      SKIN[tone].forEach((c, k) => colours[k].push(...hex(c).toArray()));
    });
    ['aBase', 'aTip', 'aFluo'].forEach((a, k) => g.setAttribute(a, new THREE.InstancedBufferAttribute(new Float32Array(colours[k]), 3)));
    group.add(m);
  }

  // Euphyllia and an anemone: tentacles that follow the current and glow at the tip.
  const tentacle = (length, bulb) => { const g = new THREE.LatheGeometry([[0, 0], [0.5, 0], [0.46, 0.35], [0.4, 0.75], [bulb, 0.88], [bulb * 0.96, 0.97], [bulb * 0.5, 1.03], [0, 1.05]].map(([r, y]) => new THREE.Vector2(r * 0.032, y * length)), 7); return g; };
  const soft = (x, z, r, count, length, bulb, base, tip, glow) => {
    const g = tentacle(length, bulb), m = new THREE.InstancedMesh(g, habitatMaterial(U, { roughness: 0.4 }, { wet: true, sway: 0.5, stiff: 1.35, head: 'uniform float uLen;', paint: `float k = smoothstep(.6, .95, vO.y / ${length.toFixed(3)}); diffuseColor.rgb = mix(${vec(base)} * (.35 + .65 * smoothstep(0., .6, vO.y / ${length.toFixed(3)})), ${vec(tip)}, k); glow = ${vec(glow)} * uBlue * (.12 + 1.1 * k);`.replace('uniform float uLen;', '') }), count), { y } = land(x, z);
    for (let i = 0; i < count; i++) { const a = i * 2.39996, k = Math.sqrt((i + 0.5) / count), d = k * r; spot.position.set(x + Math.cos(a) * d, y + 0.09 * r * 6 * (1 - k * k) - 0.02, z + Math.sin(a) * d * 0.85); spot.rotation.set(Math.sin(a) * k * 0.85 + (rnd(i) - 0.5) * 0.35, rnd(i + 5) * 6, -Math.cos(a) * k * 0.85 + (rnd(i + 9) - 0.5) * 0.35); spot.scale.setScalar(0.8 + 0.4 * rnd(i + 3)); spot.updateMatrix(); m.setMatrixAt(i, spot.matrix); }
    group.add(m);
  };
  soft(0.42, 0.12, 0.17, 95, 0.2, 0.62, 0x8a6a2a, 0xfff0a0, 0xb08a10); soft(-0.22, 0.42, 0.15, 80, 0.15, 0.8, 0x2a6a3a, 0xb8ffb0, 0x18a838); soft(1.95, 0.42, 0.14, 70, 0.17, 0.6, 0x4a3a8a, 0xc8b8ff, 0x3a28c0);
  soft(-0.05, -0.3, 0.22, 120, 0.25, 0.7, 0x7a4a5a, 0xf0a8c8, 0x8a2050);

  const fish = makeFish(U, reefFish(chance), chance);
  group.add(fish.group); fish.group.traverse((o) => { o.userData.shade = false; });
  return { group, wet: true, step: fish.swim, touch: fish.touch };
}
const vec = (c) => `vec3(${hex(c).toArray().map((v) => v.toFixed(3)).join()})`;
