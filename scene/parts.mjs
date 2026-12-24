import * as THREE from 'three';
import { habitatMaterial, rnd } from './materials.mjs';

// Compressed positions are small integers: floats survive being moved and scaled.
export function geometryOf(node) {
  const g = node.geometry.clone();
  for (const k of ['position', 'normal', 'uv']) { const a = g.attributes[k]; if (a) { const f = new Float32Array(a.count * a.itemSize); for (let i = 0; i < a.count; i++) for (let j = 0; j < a.itemSize; j++) f[i * a.itemSize + j] = a.getComponent(i, j); g.setAttribute(k, new THREE.BufferAttribute(f, a.itemSize)); } }
  if (g.attributes.color) { g.setAttribute('bake', g.attributes.color); g.deleteAttribute('color'); }
  node.updateWorldMatrix(true, false); return g.applyMatrix4(node.matrixWorld);
}
export function ground(U, { W, D, height, map = null, repeat = 3, wet = false, paint = '', bumps = '', roughness = 1 }) {
  const group = new THREE.Group(), g = new THREE.PlaneGeometry(W - 0.05, D - 0.05, 110, 48).rotateX(-Math.PI / 2), p = g.attributes.position, uv = g.attributes.uv;
  if (map) { map.wrapS = map.wrapT = THREE.RepeatWrapping; map.colorSpace = THREE.SRGBColorSpace; map.anisotropy = 4; }
  for (let i = 0; i < p.count; i++) { p.setY(i, height(p.getX(i), p.getZ(i))); uv.setXY(i, p.getX(i) / repeat, p.getZ(i) / repeat); }
  g.computeVertexNormals(); const m = habitatMaterial(U, { map, roughness }, { wet, paint, bumps }); group.add(new THREE.Mesh(g, m));
  // The cut of the soil against the glass, on the three sides that can be seen.
  const cut = habitatMaterial(U, { map, roughness }, { wet, paint: `${paint} diffuseColor.rgb *= .55 + .45 * smoothstep(0., .2, vW.y);` }), x = W / 2 - 0.025, z = D / 2 - 0.026;
  for (const [length, turn, at] of [[W - 0.05, 0, (s) => [s, z]], [D - 0.05, Math.PI / 2, (s) => [x, -s]], [D - 0.05, -Math.PI / 2, (s) => [-x, s]]]) {
    const c = new THREE.PlaneGeometry(length, 1, 110, 1), q = c.attributes.position, v = c.attributes.uv;
    for (let i = 0; i < q.count; i++) { const s = q.getX(i); q.setY(i, q.getY(i) > 0 ? height(...at(s)) : 0.004); v.setXY(i, s / repeat, q.getY(i) / repeat); }
    const side = new THREE.Mesh(c, cut), [px, pz] = at(0); side.position.set(px, 0, pz); side.rotation.y = turn; group.add(side);
  }
  return group;
}
// The glass is clear on every side: what sticks out of it is moved in by as much.
export function keepIn(parts, matrix, W, D, gap = 0.03) {
  const box = new THREE.Box3(), v = new THREE.Vector3(), e = matrix.elements;
  for (const g of parts) for (let p = g.attributes.position, i = 0; i < p.count; i++) box.expandByPoint(v.fromBufferAttribute(p, i).applyMatrix4(matrix));
  for (const [axis, half] of [['x', W / 2 - gap], ['z', D / 2 - gap]]) e[axis === 'x' ? 12 : 14] += Math.max(0, -half - box.min[axis]) - Math.max(0, box.max[axis] - half);
  return matrix;
}
// Finds the height and the slope under a point, on whatever has been laid so far.
export function lander(solid, height, top = 1.9) {
  const ray = new THREE.Raycaster(), from = new THREE.Vector3(), down = new THREE.Vector3(0, -1, 0), up = new THREE.Vector3(0, 1, 0);
  return (x, z) => { ray.set(from.set(x, top, z), down); const hit = ray.intersectObjects(solid)[0], y = height(x, z); return hit && hit.point.y > y ? { y: hit.point.y, n: hit.face.normal.clone().transformDirection(hit.object.matrixWorld) } : { y, n: up }; };
}
export function blades(U, { count, place, tall, wide, colours, wet, sway }) {
  const g = new THREE.PlaneGeometry(wide, 1, 2, 7).translate(0, 0.5, 0), p = g.attributes.position; for (let i = 0; i < p.count; i++) { const y = p.getY(i); p.setX(i, p.getX(i) * (1 - y * y * 0.88)); p.setZ(i, y * y * 0.16 + Math.abs(p.getX(i)) * 0.5); } g.computeVertexNormals();
  const m = new THREE.InstancedMesh(g, habitatMaterial(U, { side: THREE.DoubleSide, roughness: 0.55 }, { wet, sway, stiff: 1.8, paint: 'diffuseColor.rgb *= .45 + .75 * vO.y; ao = .45 + .55 * vO.y; glow = diffuseColor.rgb * uLight * .12;' }), count), o = new THREE.Object3D();
  for (let i = 0; i < count; i++) { const [x, y, z] = place(i); o.position.set(x, y, z); o.rotation.set(0, rnd(i + 3) * 6.3, (rnd(i + 8) - 0.5) * 0.3); o.scale.set(1, tall * (0.55 + 0.6 * rnd(i + 5)), 1); o.updateMatrix(); m.setMatrixAt(i, o.matrix); m.setColorAt(i, new THREE.Color(colours[Math.floor(rnd(i + 21) * colours.length)])); }
  return m;
}
