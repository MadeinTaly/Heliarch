import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { mergeGeometries, mergeVertices } from 'three/addons/utils/BufferGeometryUtils.js';
import { colourOf } from './light.mjs';

const rnd = (i) => { const x = Math.sin(i * 127.1 + 11.7) * 43758.5453; return x - Math.floor(x); };
const CORAL = [0x35d07a, 0xff7a35, 0xd05ac0, 0x4fb4f0, 0xf0d050], LEAF = [0x3f8f2c, 0x63a53a, 0x9a3f34, 0x2f7d46];
const W = 4.4, H = 2.3, D = 2, clock = { value: 0 };
const place = (g, x, y, z, s = 1, ry = 0) => g.applyMatrix4(new THREE.Matrix4().compose(new THREE.Vector3(x, y, z), new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), ry), new THREE.Vector3(s, s, s)));
const plain = (g) => { const n = g.index ? g.toNonIndexed() : g; n.deleteAttribute('uv'); return n; };
const merge = (list) => mergeGeometries(list.map(plain));

// Bends with height above the ground, so plants and soft corals move from the tip.
function swaying(options, amount) {
  const m = new THREE.MeshStandardMaterial({ roughness: 0.75, side: THREE.DoubleSide, ...options });
  m.onBeforeCompile = (s) => {
    s.uniforms.uT = clock;
    s.vertexShader = `uniform float uT;\n${s.vertexShader}`.replace('#include <begin_vertex>', `#include <begin_vertex>
      float up = max(position.y, 0.); transformed.x += sin(uT * .9 + position.x * 3. + position.z * 2.) * up * up * ${amount.toFixed(3)};
      transformed.z += cos(uT * .7 + position.x * 2.) * up * up * ${(amount / 2).toFixed(3)};`);
  };
  return m;
}
function rock(seed, r) {
  const ball = new THREE.IcosahedronGeometry(r, 7); ball.deleteAttribute('uv'); ball.deleteAttribute('normal');
  const g = mergeVertices(ball), p = g.attributes.position, v = new THREE.Vector3();
  for (let i = 0; i < p.count; i++) {
    v.fromBufferAttribute(p, i);
    const n = v.clone().normalize(), k = 1 + 0.2 * Math.sin(n.x * 4 + seed) * Math.cos(n.y * 5 + seed) + 0.1 * Math.sin(n.z * 11 + seed * 2);
    p.setXYZ(i, v.x * k * 1.25, v.y * k * 0.75, v.z * k);
  }
  g.computeVertexNormals();
  return g;
}
const limb = (a, b, r0, r1) => {
  const d = b.clone().sub(a), g = new THREE.CylinderGeometry(r1, r0, d.length(), 7);
  g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), d.clone().normalize()));
  return g.translate(...a.clone().add(b).multiplyScalar(0.5).toArray());
};
function coralShape(seed) {
  const parts = [], kind = seed % 4;
  if (kind === 0) {
    const grow = (a, dir, len, n) => {
      const b = a.clone().addScaledVector(dir, len);
      parts.push(limb(a, b, 0.012 + n * 0.011, 0.01 + n * 0.008));
      if (n) for (let i = 0; i < 3; i++) grow(b, dir.clone().add(new THREE.Vector3(rnd(seed + i + n * 7) - 0.5, 0.25, rnd(seed * 3 + i + n * 5) - 0.5).multiplyScalar(1.3)).normalize(), len * 0.72, n - 1);
      else parts.push(new THREE.SphereGeometry(0.018, 6, 5).translate(...b.toArray()));
    };
    grow(new THREE.Vector3(), new THREE.Vector3(0, 1, 0), 0.19, 3);
  } else if (kind === 1) {
    for (let i = 0; i < 42; i++) {
      const a = i * 2.4, r = 0.035 * Math.sqrt(i), b = new THREE.Vector3(Math.cos(a) * r * 1.5, 0.3 + 0.12 * rnd(i) - r * 0.3, Math.sin(a) * r * 1.5);
      parts.push(limb(new THREE.Vector3(Math.cos(a) * r * 0.6, 0, Math.sin(a) * r * 0.6), b, 0.018, 0.014), new THREE.SphereGeometry(0.028, 7, 6).translate(...b.toArray()));
    }
  } else if (kind === 2) for (let i = 0; i < 4; i++) parts.push(new THREE.SphereGeometry(0.3 - i * 0.045, 20, 8).scale(1, 0.09, 0.8).translate((i % 2 ? 0.07 : -0.07), 0.05 + i * 0.1, 0));
  else parts.push(rock(seed, 0.2).translate(0, 0.1, 0));
  return merge(parts);
}
function blade(x, z, len, seed) {
  const g = new THREE.PlaneGeometry(0.075, len, 2, 8).translate(0, len / 2, 0), p = g.attributes.position;
  for (let i = 0; i < p.count; i++) { const k = p.getY(i) / len; p.setX(i, p.getX(i) * (1 - k * k * 0.9)); p.setZ(i, (rnd(seed) - 0.2) * k * k * len * 0.45); }
  g.computeVertexNormals();
  return place(g, x, 0, z, 1, rnd(seed + 3) * 6.3);
}

export function createScene(canvas) {
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'low-power' });
  renderer.toneMapping = THREE.NeutralToneMapping;
  const scene = new THREE.Scene(), camera = new THREE.PerspectiveCamera(32, 1, 0.1, 60);
  scene.background = new THREE.Color(0x070d26); scene.fog = new THREE.Fog(0x070d26, 11, 22);
  camera.position.set(-1.1, 2.4, 10);
  const orbit = new OrbitControls(camera, canvas);
  Object.assign(orbit, { enableZoom: false, enablePan: false, enableDamping: true, minPolarAngle: 1, maxPolarAngle: 1.68, minAzimuthAngle: -1.1, maxAzimuthAngle: 1.1 });
  orbit.target.set(0.45, 1.7, 0);
  canvas.style.touchAction = 'pan-y'; // a vertical swipe scrolls the page, a horizontal one turns the tank

  const mat = (color, o = {}) => new THREE.MeshStandardMaterial({ color, roughness: 0.85, ...o });
  const mesh = (g, m, x = 0, y = 0, z = 0) => { const o = new THREE.Mesh(g, m); o.position.set(x, y, z); return o; };
  scene.add(new THREE.HemisphereLight(0x8fa3ff, 0x1a1208, 0.75));
  const fill = new THREE.DirectionalLight(0xdfe6ff, 0.45); fill.position.set(-2, 3, 8); scene.add(fill);
  const room = new THREE.DirectionalLight(0xffe8cc, 0); room.position.set(3, 6, 5); scene.add(room);
  const table = mesh(new THREE.BoxGeometry(8.6, 0.16, 3.4), mat(0x3a2c26), 0, -0.1, 0); scene.add(table);
  const sun = new THREE.SpotLight(0xffffff, 0, 0, 0.75, 0.55, 0); sun.position.set(0, 4.1, 0.2); sun.target.position.set(0, 0, 0); scene.add(sun, sun.target);
  const spill = new THREE.PointLight(0xffffff, 0, 9, 1.4); spill.position.set(0, 1.4, 1.9); scene.add(spill);
  const heat = new THREE.PointLight(0xff5a1c, 0, 3.2, 1.2); heat.position.set(1.1, 1.7, 0.2); scene.add(heat);

  const edges = new THREE.LineSegments(new THREE.EdgesGeometry(new THREE.BoxGeometry(W, H, D)), new THREE.LineBasicMaterial({ color: 0x9fb2ff, transparent: true, opacity: 0.55 }));
  edges.position.y = H / 2; scene.add(edges);
  const water = mesh(new THREE.BoxGeometry(W - 0.04, H - 0.22, D - 0.04), new THREE.MeshBasicMaterial({ transparent: true, opacity: 0.16, depthWrite: false }), 0, (H - 0.22) / 2, 0); scene.add(water);
  const beamUniforms = { uC: { value: new THREE.Color() }, uT: clock };
  // Light patterns that water throws on the sand.
  const caustics = mesh(new THREE.PlaneGeometry(W - 0.06, D - 0.06), new THREE.ShaderMaterial({ transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, uniforms: beamUniforms,
    vertexShader: 'varying vec2 p; void main(){ p = position.xy; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.); }',
    fragmentShader: 'varying vec2 p; uniform float uT; uniform vec3 uC; void main(){ vec2 q = p * 5.; float s = 0.; for (int i = 0; i < 4; i++) { float f = float(i); q += vec2(sin(q.y + uT * .5 + f), cos(q.x - uT * .4 + f * 1.7)) * .8; s += .012 / abs(sin(q.x + q.y) * .5 + .02); } gl_FragColor = vec4(uC * min(s, 1.) * .55, 1.); }' }), 0, 0.2, 0);
  caustics.rotation.x = -Math.PI / 2; scene.add(caustics);
  const beams = new THREE.Group(); scene.add(beams);
  const beamMat = new THREE.ShaderMaterial({ transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending, uniforms: beamUniforms,
    vertexShader: 'varying vec2 u; void main(){ u = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.); }',
    fragmentShader: 'varying vec2 u; uniform vec3 uC; void main(){ gl_FragColor = vec4(uC * smoothstep(0.,1.,u.y) * smoothstep(0.,.5,.5-abs(u.x-.5)) * .1, 1.); }' });
  for (let i = 0; i < 7; i++) { const b = mesh(new THREE.PlaneGeometry(0.35 + 0.4 * rnd(i), H - 0.3), beamMat, -1.8 + i * 0.6, H / 2, -0.7 + 1.4 * rnd(i + 4)); b.rotation.z = 0.12 * (rnd(i) - 0.5); beams.add(b); }

  // The lamp stands beside the tank on its own arm, tilted so its LEDs can be seen.
  const stand = new THREE.Group(), lamp = new THREE.Group(), metal = mat(0x55619a, { roughness: 0.5 });
  stand.add(mesh(new THREE.CylinderGeometry(0.045, 0.045, 3.75, 14), metal, 2.75, 1.85, -0.2), mesh(new THREE.CylinderGeometry(0.34, 0.38, 0.07, 28), metal, 2.75, 0.03, -0.2));
  const arm = mesh(new THREE.CylinderGeometry(0.035, 0.035, 1.5, 12), metal, 2.05, 3.7, -0.2); arm.rotation.z = Math.PI / 2; stand.add(arm);
  lamp.position.set(0, 3.55, 0); lamp.rotation.x = -0.5; stand.add(lamp); scene.add(stand);
  lamp.add(mesh(new THREE.BoxGeometry(3.1, 0.16, 1.05), metal), mesh(new THREE.BoxGeometry(2.9, 0.02, 0.86), mat(0x0a0f24), 0, -0.085, 0));
  for (let i = 0; i < 17; i++) lamp.add(mesh(new THREE.BoxGeometry(0.05, 0.12, 0.95), metal, -1.4 + i * 0.175, 0.13, 0));

  const screen = document.createElement('canvas'); screen.width = 512; screen.height = 168;
  const ink = screen.getContext('2d'), picture = new THREE.CanvasTexture(screen); picture.colorSpace = THREE.SRGBColorSpace;
  const display = new THREE.Group(); scene.add(display);
  display.add(mesh(new THREE.BoxGeometry(1.5, 0.56, 0.14), metal), mesh(new THREE.PlaneGeometry(1.4, 0.46), new THREE.MeshBasicMaterial({ map: picture, toneMapped: false }), 0, 0, 0.075));
  display.position.set(3.2, 0.33, 0.75); display.rotation.set(-0.14, -0.3, 0);

  let life = new THREE.Group(), leds = [], glowing = [], fish = [], mist = null, state = null, kind = '';
  const forget = (g) => g.traverse((o) => { o.geometry?.dispose(); o.material?.dispose?.(); });

  function setLamps(lamps) {
    for (const l of leds) { lamp.remove(l.mesh); l.mesh.geometry.dispose(); l.mesh.material.dispose(); }
    stand.visible = lamps.length > 0;
    const cols = 16, rows = 4, spot = new THREE.Matrix4();
    leds = lamps.map((o, k) => {
      const mine = []; for (let i = 0; i < cols * rows; i++) if ((i + Math.floor(i / cols) * 3) % lamps.length === k) mine.push(i);
      const m = new THREE.InstancedMesh(new THREE.SphereGeometry(0.048, 12, 8), new THREE.MeshBasicMaterial({ toneMapped: false }), mine.length);
      mine.forEach((i, n) => m.setMatrixAt(n, spot.makeTranslation(-1.32 + (i % cols) * 0.176, -0.1, -0.31 + Math.floor(i / cols) * 0.207)));
      lamp.add(m);
      return { id: o.id, colour: colourOf(o), mesh: m };
    });
  }

  function setHabitat(k) {
    if (k === kind) return;
    kind = k; scene.remove(life); forget(life);
    life = new THREE.Group(); glowing = []; fish = []; scene.add(life);
    const wet = !['terrarium', 'greenhouse'].includes(k), reef = k === 'marine';
    water.visible = caustics.visible = wet; beams.visible = true;
    const soil = { terrarium: 0xb98552, greenhouse: 0x4a3020, freshwater: 0x57402f }[k] ?? 0xd8c8a8;
    life.add(mesh(new THREE.BoxGeometry(W - 0.05, 0.18, D - 0.05), mat(soil), 0, 0.09, 0));
    const stone = (seed, r, x, y, z, c = 0x6f6478) => life.add(mesh(rock(seed, r), mat(c), x, y, z));
    const plants = (n, tall) => LEAF.forEach((c, j) => {
      const m = mesh(merge(Array.from({ length: n }, (_, i) => { const s = i * 4 + j; return blade((rnd(s) - 0.5) * (W - 0.5), (rnd(s + 50) - 0.6) * (D - 0.7), tall * (0.35 + 0.65 * rnd(s + 90)), s); })), swaying({ color: c }, wet ? 0.05 : 0.012), 0, 0.17, 0);
      life.add(m);
    });
    if (reef) {
      [[1, 0.62, -1.25, 0.4, -0.25], [2, 0.5, -0.45, 0.35, -0.4], [3, 0.7, 1.05, 0.45, -0.3], [4, 0.42, 1.65, 0.3, 0.25], [6, 0.4, -1.75, 0.95, -0.45], [5, 0.36, 0.95, 1.1, -0.4]].forEach((a) => stone(...a));
      const spots = [[-1.3, 0.82, 0], [-0.75, 0.62, 0.05], [-0.3, 0.68, -0.25], [0.75, 0.88, 0.1], [1.3, 0.9, 0], [1.75, 0.55, 0.3], [-1.75, 1.2, -0.3], [0.95, 1.33, -0.3], [-1.75, 0.2, 0.55], [-0.6, 0.2, 0.6], [0.15, 0.2, 0.45], [0.75, 0.2, 0.65], [1.35, 0.2, 0.7]];
      spots.forEach(([x, y, z], i) => {
        const m = swaying({ color: CORAL[i % 5], emissive: CORAL[i % 5], emissiveIntensity: 0 }, i % 4 === 1 ? 0.22 : 0);
        const c = mesh(coralShape(i), m, x, y, z); c.scale.setScalar(0.8 + 0.45 * rnd(i + 8)); c.rotation.y = i; life.add(c); glowing.push(m);
      });
    } else if (k === 'freshwater') { plants(34, 1.6); stone(2, 0.34, 1.2, 0.3, 0.25, 0x54585c); stone(5, 0.24, 0.65, 0.26, 0.5, 0x54585c); }
    else if (k === 'greenhouse') plants(46, 1.35);
    else if (k === 'terrarium') {
      stone(3, 0.75, 1.1, 0.35, -0.1, 0x7c5a48); stone(7, 0.42, -1.4, 0.3, -0.35, 0x7c5a48);
      const log = mesh(new THREE.CylinderGeometry(0.09, 0.14, 2.3, 12), mat(0x5b3d28), -0.9, 0.62, -0.2); log.rotation.set(0.2, 0, 1.15); life.add(log);
      for (let i = 0; i < 5; i++) life.add(mesh(merge(Array.from({ length: 13 }, (_, j) => { const g = new THREE.ConeGeometry(0.035, 0.34, 5).translate(0, 0.17, 0).rotateX(0.25 + 0.7 * rnd(j)); return g.rotateY(j * 2.4); })), mat(0x5f8d5a), -1.8 + 0.62 * i, 0.17, 0.35 + 0.35 * rnd(i)));
      life.add(gecko(mat));
    } else stone(2, 0.4, 0.6, 0.35, 0, 0x54585c);
    if (reef || k === 'freshwater') for (let i = 0; i < 8; i++) {
      const g = new THREE.Group(), m = mat(CORAL[(i * 2 + 1) % 5], { roughness: 0.4 });
      g.add(mesh(new THREE.SphereGeometry(0.1, 14, 10).scale(1.25, 0.7, 0.35), m), mesh(new THREE.ConeGeometry(0.07, 0.12, 4).rotateZ(-Math.PI / 2).scale(1, 1, 0.25), m, -0.16, 0, 0));
      g.scale.setScalar(0.7 + 0.5 * rnd(i)); life.add(g); fish.push(g);
    }
    const drops = new Float32Array(900).map((_, i) => [(rnd(i) - 0.5) * (W - 0.3), rnd(i) * H, (rnd(i) - 0.5) * (D - 0.3)][i % 3]);
    mist = new THREE.Points(new THREE.BufferGeometry().setAttribute('position', new THREE.BufferAttribute(drops, 3)), new THREE.PointsMaterial({ color: 0xcfe0ff, size: 0.022, transparent: true, opacity: 0.8 }));
    mist.visible = false; life.add(mist);
  }

  function resize() {
    const w = canvas.clientWidth, h = canvas.clientHeight;
    if (!w || !h) return;
    renderer.setPixelRatio(Math.min(devicePixelRatio || 1, 1.75)); renderer.setSize(w, h, false);
    camera.aspect = w / h; camera.fov = 32;
    // Step back until lamp, tank and display fit.
    const need = 8.2 / (2 * Math.tan((camera.fov * Math.PI) / 360) * camera.aspect), away = Math.max(9, need);
    camera.position.sub(orbit.target).setLength(away).add(orbit.target);
    scene.fog.near = away + 2; scene.fog.far = away + 13;
    camera.updateProjectionMatrix();
  }

  return {
    setLamps, setHabitat, resize,
    set(s) {
      state = s;
      const c = new THREE.Color(...s.rgb), top = Math.max(...s.rgb, 1e-4), pure = c.clone().multiplyScalar(1 / top);
      sun.color.copy(pure); sun.intensity = s.lamp ? s.level * 5 : 0;
      spill.color.copy(pure); spill.intensity = s.lamp ? s.level * 1.6 : 0;
      room.intensity = s.lamp ? 0 : 0.25 + s.level * 5;
      water.material.color.copy(c).lerp(new THREE.Color(0x1a4a8a), 0.35).multiplyScalar(0.25 + s.level * 0.75);
      beamUniforms.uC.value.copy(c).multiplyScalar(s.lamp ? 1 : 0);
      heat.intensity = s.warm * 5;
      for (const m of glowing) m.emissiveIntensity = s.glow * 0.42;
      for (const l of leds) { const v = s.levels[l.id] ?? 0; l.mesh.material.color.setRGB(...l.colour.map((x) => 0.03 + x * (v ? 0.12 + v ** 0.45 : 0))); }
      if (mist) mist.visible = Boolean(s.mist);
    },
    show(line, small) {
      ink.fillStyle = '#060b20'; ink.fillRect(0, 0, 512, 168);
      ink.textAlign = 'center'; ink.fillStyle = '#F3ECDD'; ink.font = '84px Forum, serif'; ink.fillText(line, 256, 88);
      ink.fillStyle = '#B4C0F6'; ink.font = '34px "Alegreya Sans", sans-serif'; ink.fillText(small, 256, 140);
      picture.needsUpdate = true;
    },
    render(t) {
      clock.value = t; orbit.update();
      fish.forEach((f, i) => {
        const a = t * (0.16 + 0.12 * rnd(i)) + i * 1.3, dir = i % 2 ? 1 : -1;
        f.position.set(Math.cos(a) * 1.75 * dir, 1.25 + 0.55 * (rnd(i + 3) - 0.3) + Math.sin(t * 0.6 + i) * 0.05, Math.sin(a) * 0.62 + 0.15);
        f.rotation.y = Math.atan2(-Math.cos(a) * 0.62, -Math.sin(a) * 1.75 * dir) + Math.sin(t * 6 + i) * 0.12;
      });
      if (mist?.visible) { const p = mist.geometry.attributes.position; for (let i = 0; i < p.count; i++) p.setY(i, (p.getY(i) - 0.012 + H) % H); p.needsUpdate = true; }
      renderer.render(scene, camera);
    }
  };
}

function gecko(mat) {
  const g = new THREE.Group(), skin = mat(0xf2b648, { roughness: 0.6 }), dark = mat(0x3a2418);
  const add = (geo, m, x, y, z) => { const o = new THREE.Mesh(geo, m); o.position.set(x, y, z); g.add(o); };
  add(new THREE.CapsuleGeometry(0.085, 0.36, 6, 14).rotateZ(Math.PI / 2).scale(1, 0.8, 1), skin, 0, 0, 0);
  add(new THREE.SphereGeometry(0.1, 16, 12).scale(1.35, 0.75, 1), skin, -0.36, 0.045, 0);
  const tail = new THREE.CatmullRomCurve3([[0.22, 0, 0], [0.42, -0.01, 0.06], [0.6, -0.04, -0.04], [0.8, -0.1, 0.08]].map((p) => new THREE.Vector3(...p)));
  add(new THREE.TubeGeometry(tail, 20, 0.05, 8), skin, 0, 0, 0);
  for (const [x, z] of [[-0.17, 1], [-0.17, -1], [0.17, 1], [0.17, -1]]) add(limb(new THREE.Vector3(0, 0, 0), new THREE.Vector3(x > 0 ? 0.08 : -0.08, -0.11, z * 0.15), 0.032, 0.022), skin, x, -0.02, z * 0.05);
  for (const z of [1, -1]) add(new THREE.SphereGeometry(0.022, 10, 8), dark, -0.4, 0.09, z * 0.07);
  for (let i = 0; i < 16; i++) add(new THREE.SphereGeometry(0.016, 6, 5), dark, -0.2 + 0.42 * rnd(i), 0.058, 0.09 * (rnd(i + 20) - 0.5));
  g.position.set(1.05, 0.98, 0.12); g.rotation.y = 0.35;
  return g;
}
