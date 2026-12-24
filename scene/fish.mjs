import * as THREE from 'three';
import { habitatMaterial } from './materials.mjs';

// A species is a side view: an outline (x from nose to tail, half heights above and below), fins and the paint.
// The body is lofted from the outline, the fins are flat, and both take their colour from the same drawing.
const TANG = { thick: 0.2, top: [[0, 0], [0.06, 0.03], [0.14, 0.09], [0.24, 0.22], [0.42, 0.29], [0.62, 0.24], [0.78, 0.07], [0.84, 0.045]], low: [[0, 0.02], [0.06, 0.05], [0.14, 0.1], [0.24, 0.21], [0.42, 0.28], [0.62, 0.23], [0.78, 0.07], [0.84, 0.045]], eye: [0.17, 0.075, 0.021],
  fins: [[[0.2, 0.16], [0.28, 0.36], [0.45, 0.47], [0.62, 0.45], [0.76, 0.3], [0.8, 0.05]], [[0.36, -0.24], [0.5, -0.42], [0.66, -0.4], [0.76, -0.25], [0.8, -0.05]], [[0.24, -0.18], [0.29, -0.34], [0.35, -0.24]], [[0.82, 0.045], [0.94, 0.2], [1, 0.21], [0.965, 0], [1, -0.21], [0.94, -0.2], [0.82, -0.045]]] };
const OVAL = { thick: 0.3, top: [[0, 0], [0.05, 0.07], [0.16, 0.17], [0.36, 0.22], [0.58, 0.19], [0.75, 0.08], [0.82, 0.055]], low: [[0, 0.02], [0.05, 0.07], [0.16, 0.16], [0.36, 0.21], [0.58, 0.18], [0.75, 0.08], [0.82, 0.055]], eye: [0.12, 0.05, 0.024],
  fins: [[[0.2, 0.18], [0.32, 0.29], [0.6, 0.31], [0.76, 0.2], [0.77, 0.07]], [[0.42, -0.2], [0.58, -0.3], [0.75, -0.2], [0.77, -0.07]], [[0.26, -0.18], [0.33, -0.32], [0.37, -0.2]], [[0.8, 0.055], [0.92, 0.14], [1, 0.12], [1, -0.12], [0.92, -0.14], [0.8, -0.055]]] };
const SLIM = { thick: 0.42, top: [[0, 0], [0.05, 0.055], [0.18, 0.1], [0.4, 0.11], [0.65, 0.085], [0.8, 0.055]], low: [[0, 0.015], [0.05, 0.05], [0.18, 0.09], [0.4, 0.1], [0.65, 0.08], [0.8, 0.055]], eye: [0.085, 0.028, 0.02] };
const FORK = { thick: 0.33, top: [[0, 0], [0.06, 0.075], [0.2, 0.155], [0.39, 0.175], [0.61, 0.11], [0.75, 0.05], [0.79, 0.045]], low: [[0, 0.02], [0.06, 0.075], [0.2, 0.145], [0.39, 0.165], [0.61, 0.105], [0.75, 0.05], [0.79, 0.045]], eye: [0.1, 0.032, 0.025],
  fins: [[[0.22, 0.14], [0.3, 0.26], [0.58, 0.23], [0.69, 0.07]], [[0.45, -0.14], [0.58, -0.24], [0.69, -0.06]], [[0.26, -0.13], [0.36, -0.25], [0.38, -0.14]], [[0.77, 0.045], [1, 0.22], [0.87, 0], [1, -0.22], [0.77, -0.045]]] };
const SPECIES = {
  clown: { size: 0.27, thick: 0.44, eye: [0.095, 0.045, 0.026], iris: '#c8641a', top: [[0, 0.02], [0.05, 0.11], [0.18, 0.2], [0.38, 0.235], [0.6, 0.17], [0.76, 0.085], [0.82, 0.08]], low: [[0, 0.02], [0.05, 0.09], [0.18, 0.17], [0.38, 0.2], [0.6, 0.15], [0.76, 0.08], [0.82, 0.08]],
    fins: [[[0.22, 0.18], [0.3, 0.3], [0.42, 0.29], [0.48, 0.25], [0.6, 0.31], [0.7, 0.25], [0.73, 0.09]], [[0.5, -0.15], [0.58, -0.28], [0.68, -0.24], [0.73, -0.08]], [[0.3, -0.16], [0.36, -0.31], [0.44, -0.18]], [[0.79, 0.07], [0.9, 0.17], [0.99, 0.13], [1, 0], [0.99, -0.13], [0.9, -0.17], [0.79, -0.07]]],
    paint(b) { b.body('#f07818', '#ff8a24', '#ffa848'); for (const [x, a, k] of [[0.21, 0.05, 0.02], [0.47, 0.058, 0.045], [0.77, 0.032, 0.004]]) { b.bar(x, a + 0.013, k, '#140a06'); b.bar(x, a, k, '#fdfcf8'); } b.edge('#140a06'); } },
  yellow: { ...TANG, size: 0.36, iris: '#e8c020', paint(b) { b.body('#f5cf00', '#ffe11c', '#ffe95a'); b.bar(0.81, 0.012, 0, '#fffdf0'); } },
  purple: { ...TANG, size: 0.36, iris: '#e0a030', paint(b) { b.body('#3a1e9c', '#5a34d0', '#4526b0'); b.dots('#241068', 0.2); b.tail('#ffd21a'); } },
  hippo: { ...OVAL, size: 0.42, thick: 0.26, iris: '#1a2a6a', paint(b) { b.body('#1646e4', '#2f6cff', '#2458ee'); b.shape('#060a1c', [[0.12, 0.09], [0.3, 0.24], [0.6, 0.22], [0.8, 0.05], [0.8, -0.05], [0.64, -0.05], [0.56, -0.13], [0.4, -0.11], [0.26, 0.02]]); b.shape('#2f6cff', [[0.33, 0.06], [0.42, 0.12], [0.56, 0.1], [0.62, 0.02], [0.5, -0.05], [0.38, -0.03]]); b.tail('#ffd61a'); b.edge('#060a1c'); } },
  flame: { ...OVAL, size: 0.25, iris: '#ffb020', paint(b) { b.body('#e83a10', '#ff5a1a', '#ff8a3a'); for (const x of [0.3, 0.41, 0.52, 0.62]) b.bar(x, 0.011, 0.01, '#1a0608', 0.75); b.hem('#2a1aa8'); } },
  copperband: { size: 0.36, thick: 0.2, eye: [0.27, 0.06, 0.022], iris: '#d8842a', top: [[0, 0.008], [0.14, 0.022], [0.24, 0.11], [0.4, 0.25], [0.58, 0.25], [0.76, 0.1], [0.83, 0.055]], low: [[0, 0.012], [0.14, 0.025], [0.24, 0.09], [0.4, 0.23], [0.58, 0.24], [0.76, 0.1], [0.83, 0.055]],
    fins: [[[0.34, 0.2], [0.48, 0.36], [0.68, 0.38], [0.8, 0.22], [0.79, 0.07]], [[0.42, -0.22], [0.56, -0.35], [0.74, -0.32], [0.79, -0.07]], [[0.36, -0.2], [0.39, -0.34], [0.45, -0.22]], [[0.81, 0.055], [0.93, 0.13], [1, 0.12], [1, -0.12], [0.93, -0.13], [0.81, -0.055]]],
    paint(b) { b.body('#dfe4ea', '#ffffff', '#eef0f4'); for (const x of [0.27, 0.42, 0.57, 0.73]) { b.bar(x, 0.03, 0.02, '#4a2408'); b.bar(x, 0.024, 0.02, '#f08a1e'); } b.spot(0.7, 0.2, 0.028, '#0a0a12', '#8ab4ff'); } },
  foxface: { ...OVAL, size: 0.38, thick: 0.28, iris: '#141414', paint(b) { b.body('#f2c800', '#ffde1e', '#ffe75a'); b.shape('#fbfbf6', [[-0.02, 0.12], [0.2, 0.26], [0.32, 0.05], [0.24, -0.28], [-0.02, -0.12]]); b.shape('#17120e', [[-0.02, 0.03], [0.12, 0.09], [0.24, 0.26], [0.16, 0.26], [0.04, 0.12]]); b.shape('#17120e', [[0.02, -0.03], [0.12, -0.08], [0.34, -0.24], [0.22, -0.28], [0.08, -0.14]]); b.spot(0.62, 0.08, 0.03, '#17120e'); } },
  chromis: { ...FORK, size: 0.19, iris: '#dff6ff', shine: [0.2, 0.9, 0.8], paint(b) { b.body('#3cb8a0', '#7ce8cc', '#dcfff2'); } },
  anthias: { ...FORK, size: 0.23, iris: '#8a50e8', shine: [0.9, 0.35, 0.7], paint(b) { b.body('#ff6a34', '#ff8450', '#ffc4a4'); b.line([[0.06, 0], [0.28, -0.07]], '#a060ea', 0.014); b.hem('#c060e0'); } },
  cardinal: { ...FORK, size: 0.22, iris: '#e8ecf4', shine: [0.6, 0.7, 0.9], fins: [[[0.3, 0.15], [0.42, 0.42], [0.46, 0.3], [0.44, 0.16]], [[0.52, 0.13], [0.72, 0.36], [0.68, 0.08]], [[0.48, -0.13], [0.7, -0.36], [0.68, -0.06]], [[0.28, -0.13], [0.42, -0.4], [0.42, -0.14]], [[0.77, 0.045], [1, 0.24], [0.87, 0], [1, -0.24], [0.77, -0.045]]],
    paint(b) { b.body('#b8bcc8', '#eceef4', '#ffffff'); b.dots('#ffffff', 0.5); for (const [x, w] of [[0.1, 0.02], [0.32, 0.03], [0.55, 0.026]]) b.bar(x, w, 0, '#0c0c14'); } },
  gramma: { ...SLIM, size: 0.21, iris: '#ffe060', fins: [[[0.2, 0.09], [0.34, 0.19], [0.66, 0.18], [0.74, 0.07]], [[0.44, -0.09], [0.6, -0.18], [0.74, -0.07]], [[0.24, -0.08], [0.34, -0.22], [0.36, -0.09]], [[0.78, 0.055], [0.95, 0.12], [1, 0], [0.95, -0.12], [0.78, -0.055]]], paint(b) { b.body('#7a22d8', '#9c38ee', '#b860ff'); b.fade(0.42, 0.6, '#ffc21e'); } },
  sixline: { ...SLIM, size: 0.2, iris: '#ff5a3a', fins: [[[0.2, 0.09], [0.3, 0.16], [0.7, 0.15], [0.76, 0.06]], [[0.45, -0.09], [0.55, -0.15], [0.74, -0.13], [0.76, -0.06]], [[0.78, 0.055], [0.95, 0.1], [1, 0], [0.95, -0.1], [0.78, -0.055]]], paint(b) { b.body('#d8661e', '#f08a34', '#ffb060'); for (let i = 0; i < 6; i++) b.line([[0.1, 0.075 - i * 0.03], [0.78, 0.05 - i * 0.02]], '#3a2ad8', 0.0085); b.tail('#3aa070'); } },
  firefish: { ...SLIM, size: 0.25, iris: '#141420', fins: [[[0.2, 0.08], [0.25, 0.42], [0.28, 0.2], [0.33, 0.1]], [[0.36, 0.1], [0.5, 0.17], [0.74, 0.14], [0.76, 0.055]], [[0.44, -0.09], [0.58, -0.16], [0.74, -0.13], [0.76, -0.055]], [[0.78, 0.055], [0.96, 0.11], [1, 0], [0.96, -0.11], [0.78, -0.055]]], paint(b) { b.body('#f2ead8', '#fffaf0', '#ffffff'); b.fade(0.42, 0.72, '#e0281a'); b.shape('#ffe27a', [[-0.02, 0.08], [0.12, 0.08], [0.1, -0.07], [-0.02, -0.07]]); b.edge('#4a0c10'); } },
  tetra: { ...FORK, size: 0.14, iris: '#e8f4ff', shine: [0.1, 0.8, 1], paint(b) { b.body('#35543f', '#c8d4d0', '#f2f6f2'); b.shape('#ee1c28', [[0.4, 0], [0.8, 0], [0.8, -0.06], [0.42, -0.1]]); b.line([[0.05, 0.05], [0.76, 0.03]], '#26dcff', 0.05); } }
};

const SIZE = 512;
function brush(c, s, chance) {
  const X = (x) => x * SIZE, Y = (y) => (0.5 - y) * SIZE, trace = (pts) => { const q = new THREE.SplineCurve(pts.map((p) => new THREE.Vector2(...p))).getPoints(pts.length * 6); c.beginPath(); q.forEach((p, i) => c[i ? 'lineTo' : 'moveTo'](X(p.x), Y(p.y))); };
  const outline = () => { c.beginPath(); s.top.forEach(([x, y]) => c.lineTo(X(x), Y(y))); [...s.low].reverse().forEach(([x, y]) => c.lineTo(X(x), Y(-y))); c.closePath(); };
  const b = {
    body(dark, mid, pale) { const g = c.createLinearGradient(0, Y(0.26), 0, Y(-0.26)); g.addColorStop(0, dark); g.addColorStop(0.5, mid); g.addColorStop(1, pale); c.fillStyle = g; c.fillRect(0, 0, SIZE, SIZE); },
    bar(x, half, bulge, colour, reach = 1) { c.fillStyle = colour; c.beginPath(); c.moveTo(X(x - half), Y(0.5 * reach)); c.quadraticCurveTo(X(x - half - bulge), Y(0), X(x - half), Y(-0.5 * reach)); c.lineTo(X(x + half), Y(-0.5 * reach)); c.quadraticCurveTo(X(x + half + bulge), Y(0), X(x + half), Y(0.5 * reach)); c.fill(); },
    shape(colour, pts) { trace([...pts, pts[0]]); c.fillStyle = colour; c.fill(); }, line(pts, colour, w) { trace(pts); c.strokeStyle = colour; c.lineWidth = w * SIZE; c.lineCap = 'round'; c.stroke(); },
    tail(colour) { c.fillStyle = colour; c.beginPath(); c.moveTo(X(0.79), Y(0)); c.lineTo(X(0.9), Y(0.3)); c.lineTo(SIZE, Y(0.3)); c.lineTo(SIZE, Y(-0.3)); c.lineTo(X(0.9), Y(-0.3)); c.fill(); },
    fade(x0, x1, colour) { const g = c.createLinearGradient(X(x0), 0, X(x1), 0); g.addColorStop(0, `${colour}00`); g.addColorStop(1, colour); c.fillStyle = g; c.fillRect(X(x0), 0, SIZE, SIZE); },
    dots(colour, a) { c.fillStyle = colour; c.globalAlpha = a; for (let i = 0; i < 260; i++) { c.beginPath(); c.arc(chance() * SIZE, chance() * SIZE, 1 + chance() * 2.4, 0, 7); c.fill(); } c.globalAlpha = 1; },
    spot(x, y, r, colour, ring) { if (ring) { c.fillStyle = ring; c.beginPath(); c.arc(X(x), Y(y), r * 1.3 * SIZE, 0, 7); c.fill(); } c.fillStyle = colour; c.beginPath(); c.arc(X(x), Y(y), r * SIZE, 0, 7); c.fill(); },
    edge(colour) { c.strokeStyle = colour; c.lineWidth = 0.026 * SIZE; for (const f of s.fins) { trace([...f]); c.stroke(); } }, hem(colour) { c.strokeStyle = colour; c.lineWidth = 0.035 * SIZE; for (const f of s.fins.slice(0, 2)) { trace(f.slice(Math.floor(f.length / 2))); c.stroke(); } }
  };
  s.paint(b);
  // Fin rays, then the body over them: scales, gill cover, mouth and the shade under the belly.
  c.save(); c.beginPath(); c.rect(0, 0, SIZE, SIZE); s.top.forEach(([x, y]) => c.lineTo(X(x), Y(y))); [...s.low].reverse().forEach(([x, y]) => c.lineTo(X(x), Y(-y))); c.clip('evenodd');
  for (let i = 0; i < 90; i++) { const x = i / 90, tail = x > 0.8; c.strokeStyle = i % 2 ? 'rgba(0,0,0,.2)' : 'rgba(255,255,255,.2)'; c.lineWidth = 2; c.beginPath(); if (tail) { const y = ((i - 72) / 18 - 0.5) * 0.5; c.moveTo(X(0.8), Y(y * 0.2)); c.lineTo(SIZE, Y(y)); } else { c.moveTo(X(x), Y(0.02)); c.lineTo(X(x + 0.13), Y(0.5)); c.moveTo(X(x), Y(-0.02)); c.lineTo(X(x + 0.13), Y(-0.5)); } c.stroke(); }
  c.restore(); c.save(); outline(); c.clip();
  const step = s.size < 0.2 ? 17 : 12; for (let row = 0, y = 0; y < SIZE; y += step * 0.5, row++) for (let x = (row % 2) * step * 0.5; x < SIZE * 0.86; x += step) { if (x < SIZE * 0.2) continue; c.strokeStyle = 'rgba(0,0,0,.13)'; c.lineWidth = 1.2; c.beginPath(); c.arc(x, y, step * 0.52, 1.9, 4.4); c.stroke(); c.strokeStyle = 'rgba(255,255,255,.13)'; c.beginPath(); c.arc(x + 1.5, y, step * 0.5, 1.9, 4.4); c.stroke(); }
  const shade = c.createLinearGradient(0, Y(0.3), 0, Y(-0.3)); shade.addColorStop(0, 'rgba(0,0,20,.28)'); shade.addColorStop(0.35, 'rgba(0,0,0,0)'); shade.addColorStop(1, 'rgba(255,255,255,.1)'); c.fillStyle = shade; c.fillRect(0, 0, SIZE, SIZE);
  const [ex, ey, er] = s.eye; c.strokeStyle = 'rgba(0,0,0,.32)'; c.lineWidth = 3; c.beginPath(); c.arc(X(ex + 0.02), Y(ey - 0.05), 0.115 * SIZE, -0.95, 1.05); c.stroke(); c.beginPath(); c.moveTo(X(0), Y(-0.004)); c.quadraticCurveTo(X(0.025), Y(-0.012), X(0.045), Y(-0.026)); c.stroke(); c.restore();
  for (const [k, f] of [[1.55, 'rgba(0,0,0,.35)'], [1.35, s.iris], [0.8, '#040508']]) { c.fillStyle = f; c.beginPath(); c.arc(X(ex), Y(ey), er * k * SIZE, 0, 7); c.fill(); }
}

const along = (list, x) => { let i = 1; while (i < list.length - 1 && list[i][0] < x) i++; const [a, b] = [list[i - 1], list[i]], k = Math.min(Math.max((x - a[0]) / (b[0] - a[0]), 0), 1); return a[1] + (b[1] - a[1]) * (k * k * (3 - 2 * k) * 0.5 + k * 0.5); };
function build({ top, low, thick, fins, eye: [ex, ey, er] }) {
  const pos = [], uv = [], flap = [], idx = [], N = 26, M = 16, end = top.at(-1)[0], add = (x, y, z, f = 0) => { pos.push(0.5 - x, y, z); uv.push(x, 0.5 + y); flap.push(f); return pos.length / 3 - 1; };
  const girth = (x) => ((along(top, x) + along(low, x)) / 2) * thick * (1 + 0.55 * (1 - x));
  for (let i = 0; i <= N; i++) { const x = end * (i / N) ** 1.25, a = along(top, x), b = along(low, x), mid = (a - b) / 2, r = (a + b) / 2, z = girth(x); for (let j = 0; j <= M; j++) { const t = (j / M) * 2 * Math.PI; add(x, mid + r * Math.cos(t), z * Math.sin(t) * (0.82 + 0.18 * Math.abs(Math.sin(t)))); } }
  for (let i = 0; i < N; i++) for (let j = 0; j < M; j++) { const a = i * (M + 1) + j, b = a + M + 1; idx.push(a, a + 1, b, b, a + 1, b + 1); }
  for (const f of fins) { const g = new THREE.ShapeGeometry(new THREE.Shape(new THREE.SplineCurve(f.map((p) => new THREE.Vector2(...p))).getPoints(f.length * 4))), s = pos.length / 3, p = g.attributes.position; for (let i = 0; i < p.count; i++) add(p.getX(i), p.getY(i), 0); for (const i of g.index.array) idx.push(s + i); }
  for (const side of [1, -1]) {
    const z = girth(0.32) * 0.92, s = add(0.29, -0.04, side * z); add(0.4, 0.045, side * (z + 0.05), side); add(0.45, -0.03, side * (z + 0.085), side); add(0.41, -0.1, side * (z + 0.05), side); idx.push(s, s + 1, s + 2, s, s + 2, s + 3);
    const ball = new THREE.SphereGeometry(er * 1.45, 12, 8), p = ball.attributes.position, e = pos.length / 3, w = girth(ex) * 0.86; for (let i = 0; i < p.count; i++) add(ex + p.getX(i), ey + p.getY(i), side * w + p.getZ(i) * 0.75); for (const i of ball.index.array) idx.push(e + i);
  }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); g.setAttribute('aFlap', new THREE.Float32BufferAttribute(flap, 1)); g.setIndex(idx); g.computeVertexNormals(); return g;
}

// `list` says who lives here and where; `chance` makes each visitor's fish their own: size, shade, pace and route.
export function makeFish(U, list, chance = Math.random) {
  const group = new THREE.Group(), all = [], o = new THREE.Object3D(), here = new THREE.Vector3(), next = new THREE.Vector3(), tone = new THREE.Color();
  for (const { kind, count = 1, home, range, pace = 1 } of list) {
    const s = SPECIES[kind], canvas = document.createElement('canvas'); canvas.width = canvas.height = SIZE; brush(canvas.getContext('2d'), s, chance);
    const map = new THREE.CanvasTexture(canvas), g = build(s), [r, q, b] = s.shine ?? [0.5, 0.6, 0.9], many = count > 3; map.colorSpace = THREE.SRGBColorSpace; map.anisotropy = 4;
    const each = Array.from({ length: count }, (_, i) => ({ at: (many ? i * (0.1 + chance() * 0.12) : chance() * 6.28), beat: chance() * 6.28, size: s.size * (0.84 + chance() * 0.32), pace: pace * (many ? 0.97 + chance() * 0.06 : 0.75 + chance() * 0.5), wide: 0.7 + chance() * 0.3, off: [chance() - 0.5, chance() - 0.5, chance() - 0.5], bob: 1.7 + chance() * 1.4 }));
    g.setAttribute('aPhase', new THREE.InstancedBufferAttribute(new Float32Array(each.map((e) => e.beat)), 1));
    // The swimming wave grows from head to tail; the side fins scull; the flanks shimmer at a grazing angle.
    const m = habitatMaterial(U, { map, side: THREE.DoubleSide, roughness: 0.32 }, { wet: true, paint: 'glow = diffuseColor.rgb * uLight * .16;', vertex: 'float back = .5 - position.x; transformed.z += sin(uT * 7. + aPhase - back * 5.) * back * back * .15 + aFlap * .05 * sin(uT * 9. + aPhase * 2.); transformed.x -= abs(aFlap) * .02 * sin(uT * 9. + aPhase * 2.);', bumps: `glow += vec3(${r}, ${q}, ${b}) * uLight * pow(1. - abs(normal.z), 2.5) * .5;` }), before = m.onBeforeCompile;
    m.onBeforeCompile = (x) => { before(x); x.vertexShader = `attribute float aPhase, aFlap;\n${x.vertexShader}`; };
    const mesh = new THREE.InstancedMesh(g, m, count); mesh.frustumCulled = false; each.forEach((_, i) => mesh.setColorAt(i, tone.setHSL(chance(), 0.25, 0.9 + chance() * 0.08))); group.add(mesh); all.push({ mesh, each, home, range, many });
  }
  const path = ({ home, range, many }, e, t, out) => { const a = t * 0.11 * e.pace + e.at, k = many ? 1 : 0.4; return out.set(home[0] + Math.sin(a) * range[0] * (many ? 1 : e.wide) + e.off[0] * 0.34 * k * Math.min(1, range[0]), home[1] + Math.sin(a * e.bob) * range[1] + e.off[1] * 0.36 * k * Math.min(1, range[1] * 4), home[2] + Math.sin(a * 2 + e.off[2]) * range[2] * (many ? 0.8 : e.wide) + e.off[2] * 0.3 * k * Math.min(1, range[2] * 3)); };
  return { group, swim(t) {
    for (const f of all) { f.each.forEach((e, i) => { path(f, e, t, here); path(f, e, t + 0.4, next); const dx = next.x - here.x, dz = next.z - here.z; o.position.copy(here); o.rotation.set(0, Math.atan2(-dz, dx), Math.atan2(next.y - here.y, Math.hypot(dx, dz) + 0.05) * 0.5); o.scale.setScalar(e.size); o.updateMatrix(); f.mesh.setMatrixAt(i, o.matrix); }); f.mesh.instanceMatrix.needsUpdate = true; }
  } };
}

// Who shares a reef: a pair of clownfish by their anemone, one or two shoals, a few large swimmers, small ones among the rocks.
export function reefFish(chance = Math.random) {
  const draw = (from, n) => { const left = [...from]; return Array.from({ length: n }, () => left.splice(Math.floor(chance() * left.length), 1)[0]); }, near = (v, r) => v + (chance() - 0.5) * r;
  const tang = chance() < 0.5 ? 'yellow' : 'purple', big = draw([tang, 'hippo', 'copperband', 'foxface', 'flame'], 3 + Math.floor(chance() * 2)), shoals = draw(['chromis', 'anthias', 'cardinal'], 1 + Math.floor(chance() * 2)), small = draw(['gramma', 'sixline', 'firefish'], 2);
  return [{ kind: 'clown', count: 2, home: [-0.05, 0.6, -0.16], range: [0.22, 0.05, 0.12], pace: 3 },
    ...big.map((kind, i) => ({ kind, home: [near(0.1, 0.4), 0.95 + i * 0.2, near(0.15, 0.3)], range: [1.45, 0.14, 0.34], pace: near(1.05, 0.3) })),
    ...shoals.map((kind, i) => ({ kind, count: 5 + Math.floor(chance() * 5), home: [near(0.25, 0.5), i ? 1.2 : 1.55, i ? -0.35 : -0.2], range: [1.25, 0.12, 0.25], pace: near(0.95, 0.2) })),
    ...small.map((kind, i) => ({ kind, home: i ? [near(0.62, 0.3), 0.62, 0.5] : [near(-0.5, 0.3), 0.55, 0.45], range: [0.3, 0.05, 0.08], pace: 2 }))];
}
