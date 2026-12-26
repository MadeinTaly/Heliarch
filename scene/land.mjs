import * as THREE from 'three';
import { makeFish } from './fish.mjs';
import { habitatMaterial, rnd } from './materials.mjs';
import { blades, geometryOf, ground, keepIn, lander } from './parts.mjs';

const texture = (base, name) => new THREE.TextureLoader().loadAsync(`${base}models/${name}.webp`);
const MOSS = 'float up = smoothstep(.1, .75, normalize(cross(dFdx(vW), dFdy(vW))).y); float m = smoothstep(.38, .62, noise3(vW * 5.) * .55 + up * .5); diffuseColor.rgb = mix(diffuseColor.rgb * .8, vec3(.075, .14, .025) * (.6 + .9 * noise3(vW * 45.)), m * .92);';

async function landscape({ U, models, base, W, H, D }, { set, wet = false, soil, height, repeat, backdrop, solids, plants = [], animal, soilPaint = '' }) {
  const [scans, map, animals] = await Promise.all([models(set), texture(base, soil), animal && models('animals')]), group = new THREE.Group(), solid = [], spot = new THREE.Object3D(), lean = new THREE.Quaternion(), up = new THREE.Vector3(0, 1, 0);
  group.add(ground(U, { W, D, height, map, repeat, wet, paint: soilPaint, bumps: 'normal = rough(normal, vW * 34., .35);' }));
  if (backdrop) { // a carved wall, as keepers build them
    const g = new THREE.PlaneGeometry(W - 0.04, H - 0.05, 130, 64), p = g.attributes.position, hill = (x, y) => Math.sin(x * 2.3 + Math.sin(y * 3.1)) * 0.5 + Math.sin(y * 5.2 + x * 1.4) * 0.3 + Math.sin(x * 7.1 + y * 3.7) * 0.16 + Math.sin(x * 13 - y * 11) * 0.07;
    for (let i = 0; i < p.count; i++) p.setZ(i, backdrop.depth * (0.5 + 0.5 * hill(p.getX(i), p.getY(i)))); g.computeVertexNormals();
    const m = new THREE.Mesh(g, habitatMaterial(U, { roughness: 1 }, { paint: backdrop.paint, bumps: 'normal = rough(rough(normal, vW * vec3(7., 17., 7.), .55), vW * 40., .4);' })); m.position.set(0, (H - 0.05) / 2, -D / 2 + 0.02); group.add(m);
  }
  const land = lander(solid, height), meshes = (id) => { const list = []; scans[id].traverse((o) => { if (o.isMesh) list.push(o); }); return list; };
  for (const { id, at: [x, y, z], turn = [0, 0, 0], size, moss } of solids) for (const o of meshes(id)) {
    const m = new THREE.Mesh(geometryOf(o), habitatMaterial(U, { map: o.material.map, roughness: 0.95 }, { wet, baked: true, paint: moss ? MOSS : '', bumps: 'normal = rough(normal, vO * 38., .35);' }));
    m.position.set(x, y ?? land(x, z).y - 0.05, z); m.rotation.set(...turn); m.scale.set(...[size].flat().length === 3 ? size : [size, size, size]); m.updateMatrixWorld(); group.add(m); solid.push(m);
  }
  for (const { id, list, sway = 0.05 } of plants) for (const [k, o] of meshes(id).entries()) {
    const parts = meshes(id).map(geometryOf), m = new THREE.InstancedMesh(parts[k], habitatMaterial(U, { map: o.material.map, alphaTest: 0.45, side: THREE.DoubleSide, roughness: 0.6 }, { wet, baked: true, sway, stiff: 1.4, paint: 'diffuseColor.rgb *= 1.35; glow = diffuseColor.rgb * uLight * .1 * ao;' }), list.length);
    list.forEach(([x, z, s, ry = 0, y = null, tilt = 0], i) => { spot.position.set(x, y ?? land(x, z).y - 0.02, z); spot.rotation.set(tilt, ry, 0); spot.scale.setScalar(s); spot.updateMatrix(); m.setMatrixAt(i, keepIn(parts, spot.matrix, W, D)); }); group.add(m);
  }
  if (animal) for (const [id, x, z, s, ry, y = null] of animal) {
    const g = geometryOf(animals[id]); g.setAttribute('color', g.attributes.bake); g.deleteAttribute('bake');
    // It breathes and looks around: enough to be alive, not a distraction.
    const m = new THREE.Mesh(g, habitatMaterial(U, { roughness: 0.55 }, { wet, head: 'varying vec4 vSkin;', paint: 'diffuseColor.rgb = pow(vSkin.rgb, vec3(2.2)); ao = vSkin.a;', bumps: 'normal = rough(normal, vO * 40., .22);', vertex: `vSkin = color; { float neck = smoothstep(.42, .72, position.x), a = neck * .28 * sin(uT * .23 + ${x.toFixed(2)}) * smoothstep(-.2, .5, sin(uT * .11)); vec3 q = transformed - vec3(.5, .24, 0.); transformed = vec3(q.x * cos(a) + q.z * sin(a), q.y, -q.x * sin(a) + q.z * cos(a)) + vec3(.5, .24, 0.); float chest = smoothstep(.55, .1, abs(position.x)); transformed.y += normal.y * chest * .006 * sin(uT * 1.7); transformed.z += normal.z * chest * .008 * sin(uT * 1.7); }` })), before = m.material.onBeforeCompile;
    m.material.onBeforeCompile = (q) => { before(q); q.vertexShader = `attribute vec4 color; varying vec4 vSkin;\n${q.vertexShader}`; };
    const { y: h, n } = land(x, z); m.position.set(x, y ?? h - 0.01, z); m.quaternion.identity().slerp(lean.setFromUnitVectors(up, n), 0.25); m.rotateY(ry); m.scale.setScalar(s); group.add(m);
  }
  return { group, land, wet };
}

const dunes = (x, z) => 0.17 + 0.05 * Math.sin(x * 1.3 + 0.6) * Math.cos(z * 1.6) - 0.05 * (z + 0.1) + 0.014 * Math.sin(x * 5 + z * 3);
const SANDSTONE = '{ vec3 w = vW + .22 * vec3(noise3(vW * 2.7 + 5.), noise3(vW * 3.3), 0.); float l = w.y * 9. + noise3(w * 1.6) * 2.4, s = noise3(vec3(l, w.x * .5, 3.)) * .7 + noise3(vec3(l * 2.7, w.x * 1.3, 7.)) * .3, n = noise3(w * 13.) * .6 + noise3(w * 29.) * .4; diffuseColor.rgb = mix(vec3(.36, .17, .085), vec3(.66, .41, .23), s * .75 + n * .3) * (.62 + .3 * n); ao = .7 + .3 * noise3(vW * 3.); }';
const arid = (animal) => (k) => landscape(k, { set: 'desert', soil: 'sand', height: dunes, repeat: 1.2, soilPaint: 'diffuseColor.rgb = diffuseColor.rgb * vec3(1.15, .72, .43) * (.85 + .3 * noise3(vW * 5.));', backdrop: { depth: 0.26, paint: SANDSTONE },
  solids: [{ id: 'masso', at: [1.25, 0.02, -0.22], turn: [0, 0.7, 0], size: [1.15, 0.85, 1] }, { id: 'lastra', at: [1.05, null, -0.08], turn: [0.05, 0.35, -0.05], size: [1.55, 1, 1.25] }, { id: 'scaglia', at: [0.35, 0.08, -0.35], turn: [0, 1.1, 0], size: 0.75 }, { id: 'masso', at: [-1.7, 0, -0.5], turn: [0, 2.6, 0], size: [0.95, 1.05, 0.8] }, { id: 'lastra', at: [-1.55, null, -0.42], turn: [0, 2.2, 0.1], size: 0.95 },
    { id: 'scaglia', at: [1.95, 0.06, 0.55], turn: [0, 0.2, 0], size: 0.42 }, { id: 'scaglia', at: [-0.4, 0.1, 0.55], turn: [0, 2.4, 0], size: 0.3 }, { id: 'ramo', at: [-0.62, 0.02, -0.18], turn: [0.25, 0.5, -0.95], size: 1.55 }, { id: 'tronco', at: [-1.95, 0.24, 0.42], turn: [0, 0.35, -1.45], size: 1.25 }],
  plants: [{ id: 'succulenta', sway: 0.004, list: [[-1.05, 0.35, 0.42, 0.4], [-1.32, 0.12, 0.3, 2], [0.1, 0.05, 0.34, 1.2], [1.85, 0.22, 0.36, 4], [0.52, 0.5, 0.24, 5.2], [-0.12, -0.5, 0.4, 3]] }], animal });
export const desert = arid([['pogona', 1.12, 0, 0.5, 2.75]]);
export const gecko = arid([['geco', 0.12, 0.42, 0.5, 2.7]]);

const floor = (x, z) => 0.2 + 0.09 * Math.sin(x * 1.2 + 2.2) - 0.09 * (z + 0.1) + 0.03 * Math.sin(x * 3.7 + z * 4);
const BARK = '{ vec3 w = vW + .3 * vec3(noise3(vW * 3.1), noise3(vW * 3.7 + 9.), 0.); float n = noise3(w * vec3(11., 2.2, 9.)) * .6 + noise3(w * vec3(27., 6., 20.)) * .4, q = noise3(w * 2.6) * .55 + noise3(w * 7.3 + 4.) * .3 + noise3(w * 19.) * .15; diffuseColor.rgb = mix(vec3(.05, .032, .02), vec3(.17, .105, .06), n); diffuseColor.rgb = mix(diffuseColor.rgb, vec3(.05, .1, .02) * (.45 + 1.1 * noise3(w * 31.)), smoothstep(.47, .56, q)); ao = .65 + .35 * noise3(vW * 3.); }';
const forest = (animal) => async (k) => {
  const { W, D } = k, l = await landscape(k, { set: 'forest', soil: 'litter', height: floor, repeat: 1.35, backdrop: { depth: 0.3, paint: BARK },
    solids: [{ id: 'sasso', at: [-1.35, 0.05, -0.15], turn: [0, 0.6, 0], size: 1, moss: true }, { id: 'sasso2', at: [1.5, 0.05, -0.3], turn: [0, 2, 0], size: [1, 0.75, 0.9], moss: true }, { id: 'sasso', at: [0.55, 0.08, 0.32], turn: [0, 3, 0], size: 0.5, moss: true }, { id: 'tronco', at: [-1.9, 0.42, -0.3], turn: [0.2, 0.1, -1.12], size: [2.8, 2.6, 2.8], moss: true }, { id: 'ramo', at: [1.05, 0.12, -0.4], turn: [0, 2.6, 0.35], size: 1.75, moss: true }],
    plants: [{ id: 'felce', list: [[-1.75, 0.4, 0.95, 0.3], [0.05, -0.45, 1.15, 2], [1.9, 0.3, 0.8, 4], [-1.1, -0.72, 0.9, 1.4, 1.35, 0.6], [1.75, -0.7, 0.85, 5, 1.2, 0.6]] }, { id: 'felce2', list: [[-0.62, 0.25, 0.75, 1], [1.05, 0.15, 0.7, 3.2], [0.35, -0.75, 0.8, 0.5, 1.45, 0.7]] }, { id: 'calathea', list: [[-0.35, -0.42, 1.2, 0.6], [1.95, -0.2, 0.95, 2.2], [-2, 0, 0.8, 4.2]] }, { id: 'anturio', list: [[0.72, -0.5, 1.15, 1.2], [-1.25, 0.55, 0.6, 2.6], [1.45, 0.5, 0.62, 4.4]] }], animal });
  l.group.add(blades(k.U, { count: 420, tall: 0.12, wide: 0.02, wet: false, sway: 0.01, colours: [0x4c7a1e, 0x6a9a2a, 0x3a6418], place: (i) => { const x = (rnd(i) - 0.5) * (W - 0.3), z = (rnd(i + 70) - 0.35) * (D - 0.5); return [x, l.land(x, z).y - 0.01, z]; } }));
  return l;
};
export const rainforest = forest([['rana', 0.52, 0.34, 0.52, 2.5], ['rana', -1.18, 0.1, 0.42, 5.6]]);
export const crested = forest([['ciliato', -0.75, -0.2, 0.56, 3.2, null]]);

export async function planted(k) {
  const { U, W, D } = k, bed = (x, z) => 0.18 + 0.05 * Math.sin(x * 1.1 + 1) - 0.12 * z, l = await landscape(k, { set: 'forest', wet: true, soil: 'sand', height: bed, repeat: 1.1, soilPaint: 'diffuseColor.rgb *= vec3(.62, .52, .42);',
    solids: [{ id: 'sasso', at: [0.85, 0.06, -0.1], turn: [0, 0.5, 0], size: [1.15, 1.25, 1], moss: true }, { id: 'sasso2', at: [1.55, 0.05, 0.1], turn: [0, 1.4, 0], size: 0.7, moss: true }, { id: 'sasso', at: [0.3, 0.1, 0.32], turn: [0, 2.8, 0], size: 0.5, moss: true }, { id: 'ramo', at: [0.75, 0.42, -0.25], turn: [0.1, 0.7, 0.7], size: 1.55 }, { id: 'ramo', at: [1.3, 0.3, -0.35], turn: [0.2, 2.8, -0.5], size: 1.25 }],
    plants: [{ id: 'anturio', sway: 0.12, list: [[0.5, 0.05, 0.6, 1], [1.2, 0.35, 0.5, 3], [-1.3, 0.1, 0.95, 2]] }, { id: 'felce2', sway: 0.12, list: [[1, -0.25, 0.65, 0], [1.75, -0.25, 0.75, 2]] }] });
  const spread = (i, x0, x1, z0, z1) => { const x = x0 + (x1 - x0) * rnd(i * 1.7), z = z0 + (z1 - z0) * rnd(i * 2.3 + 40); return [x, l.land(x, z).y - 0.02, z]; };
  l.group.add(blades(U, { count: 300, tall: 1.35, wide: 0.055, wet: true, sway: 0.16, colours: [0x5f9a2c, 0x7fb83a, 0x4a8428], place: (i) => spread(i, -W / 2 + 0.15, -0.55, -D / 2 + 0.15, -0.1) }), blades(U, { count: 160, tall: 0.95, wide: 0.07, wet: true, sway: 0.13, colours: [0xa8443a, 0xc0604a, 0x8a3030], place: (i) => spread(i, -0.7, 0.1, -D / 2 + 0.15, -0.35) }),
    blades(U, { count: 1500, tall: 0.12, wide: 0.022, wet: true, sway: 0.02, colours: [0x6fae30, 0x8cc83e, 0x5a9426], place: (i) => spread(i, -W / 2 + 0.1, W / 2 - 0.1, -0.1, D / 2 - 0.1) }));
  const fish = makeFish(U, [{ kind: 'tetra', count: 18, home: [-0.2, 1.05, 0.2], range: [1.2, 0.22, 0.3], pace: 0.9 }], k.chance); l.group.add(fish.group); fish.group.traverse((o) => { o.userData.shade = false; });
  return { ...l, step: fish.swim, touch: fish.touch };
}
export async function greenhouse(k) {
  const { U, W, D } = k, bed = (x, z) => 0.34 + 0.02 * Math.sin(x * 6) * Math.cos(z * 5), l = await landscape(k, { set: 'forest', soil: 'litter', height: bed, repeat: 0.8, soilPaint: 'diffuseColor.rgb = diffuseColor.rgb * vec3(.5, .4, .32);', solids: [],
    plants: [{ id: 'calathea', list: [[-1.7, -0.35, 1.25, 0], [-0.6, -0.4, 1.35, 2], [0.55, -0.35, 1.3, 4], [1.65, -0.35, 1.2, 1]] }, { id: 'anturio', list: [[-1.15, 0.2, 0.85, 1], [0, 0.18, 0.9, 3], [1.15, 0.2, 0.85, 5]] }, { id: 'felce', list: [[-1.75, 0.55, 0.6, 1], [0.6, 0.6, 0.55, 2], [1.85, 0.5, 0.6, 3], [-0.6, 0.6, 0.55, 4]] }] });
  l.group.add(blades(U, { count: 260, tall: 0.1, wide: 0.02, wet: false, sway: 0.01, colours: [0x6fae30, 0x8cc83e], place: (i) => { const x = (rnd(i) - 0.5) * (W - 0.3), z = (rnd(i + 70) - 0.5) * (D - 0.3); return [x, bed(x, z), z]; } }));
  return l;
}
