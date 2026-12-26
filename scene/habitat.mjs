// A tank in a quiet room, lit only by its own lamp. The page says what the outputs do, this draws it.
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import { colourOf, mix } from '../web/light.mjs';
import { causticNet, FLAT, shader, uniforms } from './materials.mjs';
import { crested, desert, gecko, greenhouse, planted, rainforest } from './land.mjs';
import { own } from './own.mjs';
import { reef } from './reef.mjs';

export { mix };
export { portrait } from './fish.mjs';
export { lookButton } from './look.mjs'; // for pages that are not built with this one
export const W = 4.4, H = 2.15, D = 1.9, LEVEL = 1.98;
const BUILD = { none: async () => ({ group: new THREE.Group(), wet: false }), reef, planted, desert, gecko, rainforest, crested, greenhouse };
// Water by colour: clear, green with algae, or stained by leaves and wood as in the Amazon.
const WATER = { clear: [0.012, 0.075, 0.17], green: [0.02, 0.1, 0.06], tea: [0.07, 0.036, 0.011] };

export function createHabitat(canvas, { base = 'scene/', still = false, compact = false, chance = Math.random, inside = false, drift = false, lively = false, room: paper = '#0a1230' } = {}) {
  const ROOM = new THREE.Color(paper), stand = { value: new THREE.Color() }, back = { value: new THREE.Vector4() };
  const U = uniforms(), net = causticNet(U), renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'low-power' });
  renderer.toneMapping = THREE.NeutralToneMapping; renderer.toneMappingExposure = 1.3;
  renderer.shadowMap.enabled = true; renderer.shadowMap.type = THREE.PCFShadowMap; renderer.shadowMap.autoUpdate = false;
  const scene = new THREE.Scene(), camera = new THREE.PerspectiveCamera(27, 1, 0.1, 60);
  scene.background = ROOM;
  const orbit = new OrbitControls(camera, canvas), aim = new THREE.Vector3(0, compact ? 1.02 : 1.42, 0);
  Object.assign(orbit, { enableZoom: false, enablePan: false, enableDamping: true, minPolarAngle: 1.2, maxPolarAngle: 1.62, minAzimuthAngle: -0.75, maxAzimuthAngle: 0.75 });
  orbit.target.copy(aim); camera.position.set(-1.1, aim.y + 0.42, 10);
  canvas.style.touchAction = 'pan-y'; // a vertical swipe scrolls the page, a horizontal one turns the tank

  const mesh = (g, m, x = 0, y = 0, z = 0, parent = scene) => { const o = new THREE.Mesh(g, m); o.position.set(x, y, z); parent.add(o); return o; };
  const dull = (color, o = {}) => new THREE.MeshStandardMaterial({ color, roughness: 0.9, ...o });

  // Light: the lamp above, what the water scatters back, and a trace of the room.
  const sun = new THREE.DirectionalLight(0xffffff, 0); sun.position.set(0.5, 6, 1.3); sun.castShadow = true;
  sun.shadow.mapSize.set(1024, 1024); sun.shadow.radius = 5; sun.shadow.bias = -0.0008; sun.shadow.normalBias = 0.02;
  Object.assign(sun.shadow.camera, { left: -2.6, right: 2.6, top: 1.9, bottom: -1.9, near: 1, far: 8 });
  const bounce = new THREE.HemisphereLight(0xffffff, 0xffffff, 0), room = new THREE.AmbientLight(0x8ea2e8, 0.05), heat = new THREE.SpotLight(0xffa050, 0, 4, 0.5, 0.75, 1); heat.position.set(1.12, 2.45, 0.02); heat.target.position.set(1.05, 0.5, 0);
  scene.add(sun, sun.target, bounce, room, heat, heat.target);

  // The wall and the furniture show the spill, so a change of colour is read at a glance even with the tank in shade.
  const wall = mesh(new THREE.PlaneGeometry(40, 18), new THREE.ShaderMaterial({ uniforms: { ...U, uRoom: { value: ROOM } }, depthWrite: false, vertexShader: FLAT,
    fragmentShader: `uniform vec3 uLight, uRoom; varying vec3 vW; varying vec2 vU; float h(vec2 p){ return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }
      void main(){ vec2 p = vW.xy - vec2(0., 1.75); float a = exp(-dot(p * vec2(.3, .5), p * vec2(.3, .5))), b = exp(-dot(p * vec2(.16, .22), p * vec2(.16, .22)));
      vec3 c = uRoom + uLight * (.2 * a + .05 * b); c *= mix(.72, 1., smoothstep(-1.1, .1, vW.y)); gl_FragColor = vec4(c + (h(gl_FragCoord.xy) - .5) / 255., 1.); #include <colorspace_fragment>
    }`.replace('gl_FragColor = vec4(c + (h(gl_FragCoord.xy) - .5) / 255., 1.); #include <colorspace_fragment>', 'gl_FragColor = vec4(c, 1.);\n#include <colorspace_fragment>\ngl_FragColor.rgb += (h(gl_FragCoord.xy) - .5) / 255.;') }), 0, 3, -3.2);
  wall.renderOrder = -2;
  const white = new THREE.ShaderMaterial({ uniforms: { ...U, uStand: stand }, vertexShader: 'varying vec3 vN, vW; void main(){ vN = normal; vec4 w = modelMatrix * vec4(position, 1.); vW = w.xyz; gl_Position = projectionMatrix * viewMatrix * w; }',
    fragmentShader: `uniform vec3 uLight, uStand; varying vec3 vN, vW; void main(){ float up = max(vN.y, 0.); vec3 c = uStand * (vec3(.045, .055, .1) + uLight * (.1 + .42 * up) * exp(-dot(vW.xy * vec2(.28, .55), vW.xy * vec2(.28, .55)))); gl_FragColor = vec4(c, 1.);
    #include <colorspace_fragment>
    }` }), cabinet = new THREE.Group(); scene.add(cabinet);
  mesh(new THREE.BoxGeometry(W + 0.3, 0.09, D + 0.24), white, 0, -0.055, 0, cabinet); mesh(new THREE.BoxGeometry(W + 0.18, 3, D + 0.12), white, 0, -1.62, 0, cabinet);
  for (const x of [-0.76, 0.76]) mesh(new THREE.BoxGeometry(0.012, 3, 0.01), dull(0x30364e), x, -1.62, D / 2 + 0.065, cabinet);

  // Rimless glass: only its polished edges and one reflection can be seen.
  const edge = new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.32 }), t = 0.022;
  const bar = (w, h, d, x, y, z) => mesh(new THREE.BoxGeometry(w, h, d), edge, x, y, z, cabinet); // glass and furniture come and go together
  for (const x of [-W / 2, W / 2]) { bar(t, H, t, x, H / 2, D / 2); bar(t, H, t, x, H / 2, -D / 2); bar(t, t, D, x, H, 0); bar(t, t * 0.6, D, x, 0.012, 0); }
  bar(W, t, t, 0, H, D / 2); bar(W, t, t, 0, H, -D / 2); bar(W, t * 0.6, t, 0, 0.012, D / 2);
  const glass = mesh(new THREE.PlaneGeometry(W, H), shader(U, FLAT, 'void main(){ float d = vU.x * 1.5 + vU.y; float a = smoothstep(.42, .5, d) * smoothstep(.74, .62, d) + .6 * smoothstep(.8, .83, d) * smoothstep(.9, .86, d); gl_FragColor = vec4(vec3(.8, .87, 1.), a * .035 * smoothstep(0., .9, vU.y)); }'), 0, H / 2, D / 2 + 0.012, cabinet);
  glass.renderOrder = 9;
  // The back is painted. The sides are clear: a veil of water from inside, a faint reflection from outside.
  const pane = (o) => new THREE.ShaderMaterial({ uniforms: { ...U, uBack: back }, vertexShader: FLAT, fragmentShader: `uniform vec4 uBack; uniform vec3 uWater, uLight; varying vec2 vU; varying vec3 vW;
    void main(){ float y = clamp(vW.y / 2., 0., 1.); vec3 c = uWater * (.3 + .95 * pow(y, 1.6)) + uLight * .1 * pow(y, 5.); c *= .72 + .38 * smoothstep(-.95, .95, vW.z); float a = 1.;
    ${o.transparent ? 'if ((cameraPosition.x - vW.x) * vW.x > 0.) { float d = vU.x * .9 + vU.y; c = vec3(.8, .87, 1.) * uLight; a = .02 + .035 * smoothstep(.5, .6, d) * smoothstep(.95, .8, d); } else a = .62;' : 'c = mix(c, uBack.rgb * (uLight * (.12 + .5 * y) + .012) + uWater * .25, uBack.a);'}
    gl_FragColor = vec4(c, a);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
    }`, ...o }), clear = pane({ transparent: true, depthWrite: false, side: THREE.DoubleSide }), solid = pane({ side: THREE.DoubleSide });
  const panes = [mesh(new THREE.PlaneGeometry(W, LEVEL), pane({}), 0, LEVEL / 2, -D / 2 + 0.004), ...[-1, 1].map((k) => { const m = mesh(new THREE.PlaneGeometry(D, LEVEL), clear, k * (W / 2 - 0.004), LEVEL / 2, 0); m.rotation.y = Math.PI / 2; return m; })];

  // Water: the surface seen from below, shafts of light, specks that give it depth.
  const water = new THREE.Group(); scene.add(water);
  const top = mesh(new THREE.PlaneGeometry(W - 0.04, D - 0.04), shader(U, FLAT, `uniform float uRain;
    void main(){ vec2 p = vW.xz * 3.; float n = noise3(vec3(p * .9, uT * .5)) + .5 * noise3(vec3(p * 2.3 + 4., uT * .8)); float c = caustic(vW.xz * 1.5 + n * .35 * uWave);
      float r = 0.; for (int i = 0; i < 3; i++) { float k = float(i); vec2 g = vW.xz * 2.6 + k * 3.7, id = floor(g); float s = hash3(vec3(id, k)), a = fract(uT * (.9 + .3 * s) + s); r += smoothstep(.07, 0., abs(length(fract(g) - .3 - .4 * s) - a * .42)) * (1. - a); }
      gl_FragColor = vec4(uLight * (.34 + .55 * c * (.6 + .4 * uWave) + 1.4 * r * uRain) + uWater * .4, .82); 
      #include <tonemapping_fragment>
      #include <colorspace_fragment>
    }`, { side: THREE.DoubleSide, uniforms: { ...U, uRain: (U.uRain = { value: 0 }) } }), 0, LEVEL, 0, water);
  top.rotation.x = -Math.PI / 2; top.renderOrder = 3;
  const brim = shader(U, FLAT, 'void main(){ gl_FragColor = vec4(uLight * .9 + .06, .6); }', { side: THREE.DoubleSide });
  mesh(new THREE.PlaneGeometry(W - 0.03, 0.02), brim, 0, LEVEL, D / 2 + 0.004, water).renderOrder = 8;
  for (const k of [-1, 1]) { const m = mesh(new THREE.PlaneGeometry(D - 0.03, 0.02), brim, k * (W / 2 + 0.004), LEVEL, 0, water); m.rotation.y = Math.PI / 2; m.renderOrder = 8; }
  const shafts = new THREE.Group(); water.add(shafts);
  const shaft = shader(U, FLAT, 'void main(){ float x = vW.x * 2.1 + vW.z * 3. - (1. - vU.y) * .5; float s = noise3(vec3(x, uT * .13, vW.z * 9.)) * noise3(vec3(x * 2.7 + 7., uT * .21, vW.z)); s = smoothstep(.18, .62, s); gl_FragColor = vec4(uLight * s * pow(vU.y, 1.3) * smoothstep(0., .12, vU.x) * smoothstep(1., .88, vU.x) * .34 * uCaustic, 1.); }', { blending: THREE.AdditiveBlending, side: THREE.DoubleSide });
  for (const z of [-0.6, -0.15, 0.3, 0.7]) mesh(new THREE.PlaneGeometry(W - 0.08, LEVEL - 0.05), shaft, 0, LEVEL / 2, z, shafts).renderOrder = 5;
  const specks = new THREE.Points(new THREE.BufferGeometry().setAttribute('position', new THREE.BufferAttribute(new Float32Array(420).map((_, i) => (Math.abs(Math.sin(i * 91.7 + 3) * 4375.5) % 1 - (i % 3 === 1 ? 0 : 0.5)) * [W - 0.2, LEVEL - 0.1, D - 0.2][i % 3]), 3)),
    shader(U, 'uniform float uT; varying vec3 vW; varying vec2 vU; void main(){ vec3 p = position; p.x += sin(uT * .2 + p.y * 4.) * .12; p.y += sin(uT * .13 + p.x * 3.) * .1; vW = p; vU = vec2(0.); vec4 v = modelViewMatrix * vec4(p, 1.); gl_PointSize = 17. / -v.z; gl_Position = projectionMatrix * v; }', 'void main(){ gl_FragColor = vec4(uLight * .5, smoothstep(.5, .1, length(gl_PointCoord - .5)) * .3); }', { blending: THREE.AdditiveBlending }));
  specks.renderOrder = 6; water.add(specks);

  // Air: fog that hangs over the ground, and rain or misting that falls through it.
  const air = new THREE.Group(); scene.add(air); U.uFog = { value: 0 }; U.uFall = { value: 0 };
  const bank = shader(U, FLAT, `uniform float uFog; void main(){ vec2 p = vec2(vW.x * .8 + vW.z * 2.3, vW.y * 1.5); float n = noise3(vec3(p + vec2(uT * .06, -uT * .012), uT * .05)) * .62 + noise3(vec3(p * 2.7 + vec2(-uT * .05, 0.), uT * .08 + 5.)) * .38;
    float a = smoothstep(.3, .78, n) * exp(-vW.y * 1.15) * smoothstep(0., .14, vU.x) * smoothstep(1., .86, vU.x) * smoothstep(0., .1, vU.y); gl_FragColor = vec4((uLight * .85 + .035) * vec3(.9, .96, 1.), a * uFog * .55);
    #include <colorspace_fragment>
    }`, { side: THREE.DoubleSide });
  for (const z of [-0.7, -0.35, 0, 0.32, 0.62, 0.86]) mesh(new THREE.PlaneGeometry(W - 0.06, H - 0.1), bank, 0, (H - 0.1) / 2, z, air).renderOrder = 5;
  const lines = new Float32Array(260 * 6), end = new Float32Array(260 * 2); for (let i = 0; i < 260; i++) { const r = (k) => Math.abs(Math.sin(i * 12.9 + k * 78.2) * 43758.5) % 1, x = (r(1) - 0.5) * (W - 0.2), y = r(2) * H, z = (r(3) - 0.5) * (D - 0.2); lines.set([x, y, z, x, y, z], i * 6); end.set([0, 1], i * 2); }
  const drops = new THREE.LineSegments(new THREE.BufferGeometry().setAttribute('position', new THREE.BufferAttribute(lines, 3)).setAttribute('end', new THREE.BufferAttribute(end, 1)),
    shader(U, `uniform float uT; attribute float end; varying float vA; varying vec3 vW; varying vec2 vU; void main(){ vec3 p = position; vW = p; vU = vec2(0.); p.y = mod(p.y - uT * (1.7 + fract(p.x * 7.3) * .8), ${H.toFixed(2)}); p.y = min(p.y + end * .085, ${H.toFixed(2)}); vA = end; gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.); }`, 'uniform float uFall; varying float vA; void main(){ gl_FragColor = vec4(uLight * .8 + .1, vA * .5 * uFall); }', { blending: THREE.AdditiveBlending }));
  drops.renderOrder = 6; drops.frustumCulled = false; air.add(drops);

  // The basking lamp, for the habitats that warm a stone.
  const dome = new THREE.Group(), bulb = new THREE.MeshBasicMaterial({ color: 0x1a1410 }); dome.position.set(1.12, 2.5, 0.02); scene.add(dome);
  mesh(new THREE.CylinderGeometry(0.075, 0.24, 0.26, 32, 1, true), dull(0xe6e8f0, { side: THREE.DoubleSide, roughness: 0.4 }), 0, 0, 0, dome); mesh(new THREE.CylinderGeometry(0.075, 0.075, 0.12, 24), dull(0x2a2f42), 0, 0.18, 0, dome); mesh(new THREE.CylinderGeometry(0.005, 0.005, 4), dull(0x8d94ad), 0, 2.2, 0, dome); mesh(new THREE.SphereGeometry(0.125, 24, 14), bulb, 0, -0.07, 0, dome);
  const cone = mesh(new THREE.CylinderGeometry(0.2, 0.78, 1.55, 40, 1, true), shader(U, 'varying vec3 vW; varying vec2 vU; void main(){ vU = uv; vW = normalize(normalMatrix * normal); gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.); }', 'uniform float uHeat; void main(){ gl_FragColor = vec4(vec3(1., .55, .24) * pow(abs(vW.z), 2.) * pow(vU.y, 1.4) * .22 * uHeat, 1.); }', { blending: THREE.AdditiveBlending, side: THREE.DoubleSide, uniforms: { ...U, uHeat: (U.uHeat = { value: 0 }) } }), 0, -0.9, 0, dome); cone.renderOrder = 7;

  // The lamp: a slim bar on two cables. Its diodes are the channels of the profile, in their real colours.
  const lamp = new THREE.Group(); lamp.position.set(0, 2.98, 0); scene.add(lamp);
  mesh(new THREE.BoxGeometry(2.9, 0.075, 0.92), dull(0xe6e8f0, { roughness: 0.45, emissive: 0x8ea2e8, emissiveIntensity: 0.06 }), 0, 0, 0, lamp);
  mesh(new THREE.BoxGeometry(2.78, 0.012, 0.82), dull(0x10131f, { roughness: 0.35 }), 0, -0.04, 0, lamp);
  for (const x of [-1.15, 1.15]) mesh(new THREE.CylinderGeometry(0.005, 0.005, 4), dull(0x8d94ad), x, 2, 0, lamp);
  const halo = mesh(new THREE.PlaneGeometry(4.6, 1.5), shader(U, FLAT, 'void main(){ vec2 p = (vU - vec2(.5, .62)) * vec2(2., 3.4); gl_FragColor = vec4(uLight * max(exp(-dot(p, p) * 3.2) - .045, 0.) * .5, 1.); }', { blending: THREE.AdditiveBlending }), 0, 2.72, 0.5); halo.renderOrder = 10;
  let leds = [];
  function setLamps(lamps) {
    for (const l of leds) { lamp.remove(l.mesh); l.mesh.dispose(); l.mesh.geometry.dispose(); l.mesh.material.dispose(); }
    lamp.visible = halo.visible = lamps.length > 0;
    const cols = 24, rows = 5, spot = new THREE.Matrix4();
    leds = lamps.map((o, k) => {
      const mine = Array.from({ length: cols * rows }, (_, i) => i).filter((i) => (i + Math.floor(i / cols) * 5) % lamps.length === k);
      const m = new THREE.InstancedMesh(new THREE.CircleGeometry(0.03, 14).rotateX(Math.PI / 2), new THREE.MeshBasicMaterial({ toneMapped: false }), mine.length);
      mine.forEach((i, n) => m.setMatrixAt(n, spot.makeTranslation(-1.29 + (i % cols) * 0.112, -0.05, -0.31 + Math.floor(i / cols) * 0.155)));
      lamp.add(m); return { id: o.id, colour: colourOf(o), mesh: m };
    });
  }

  const loader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder), cache = {};
  const models = (name) => (cache[name] ??= loader.loadAsync(`${base}models/${name}.glb`).then((g) => Object.fromEntries(g.scene.children.map((o) => [o.name, o]))).catch((e) => { delete cache[name]; throw e; }));
  let life = null, name = '', state = null, seenState = '', dirty = true, before = 0, rest = 0, slow = 0, scale = 1, cover = 0;
  orbit.addEventListener('change', () => { dirty = true; });
  // The name of a habitat, or the `tank` a keeper has described.
  async function setHabitat(wanted) {
    const next = typeof wanted === 'string' ? wanted : JSON.stringify(wanted);
    if (next === name) return;
    const previous = name; name = next; let set;
    try { set = await (next === wanted ? BUILD[next] : own)({ U, models, base, chance, W, H, D }, wanted); } catch (e) { if (name === next) name = previous; throw e; }
    if (next !== name) return; // another habitat was chosen while this one loaded
    if (life) { scene.remove(life.group); life.group.traverse((o) => { if (o.isInstancedMesh) o.dispose(); o.geometry?.dispose(); for (const m of [o.material].flat()) { m?.map?.dispose(); m?.dispose?.(); } }); }
    life = set; stand.value.set(set.stand ?? '#eceef6'); back.value.set(...new THREE.Color(set.back ?? '#000000').toArray(), set.back ? 1 : 0); scene.add(life.group); life.group.traverse((o) => { if (o.isMesh && o.userData.shade !== false) o.castShadow = o.receiveShadow = true; });
    cabinet.visible = name !== 'none'; water.visible = life.wet; air.visible = !life.wet && cabinet.visible; dome.visible = heat.visible = ['desert', 'gecko'].includes(name); for (const p of panes) p.visible = life.wet; U.uBox.value.set(W / 2, H / 2, D / 2); renderer.shadowMap.needsUpdate = true; dirty = true; seenState = ''; if (state) set3(state); frame(); mark();
  }

  const tint = new THREE.Color(), pure = new THREE.Color();
  function set3(s) {
    const key = JSON.stringify(s); if (key === seenState) return;
    seenState = key; dirty = true; state = s; const wet = life?.wet ?? true, fx = s.effect ?? 'none', storm = fx === 'storm', rain = fx === 'rain' || storm;
    const flash = still ? 0 : s.flash ?? 0, level = s.level, peak = Math.max(...s.rgb, 1e-4);
    pure.setRGB(...s.rgb.map((v) => v / peak)); tint.copy(pure).multiplyScalar(level).add(new THREE.Color(0.75, 0.85, 1).multiplyScalar(flash * 0.9));
    U.uLight.value.copy(tint); U.uBlue.value = s.glow * 0.62; U.uWave.value = fx === 'ripple' ? 2.2 : storm ? 1.9 : rain ? 1.4 : 1; U.uRain.value = rain ? 1 : 0;
    U.uCaustic.value = fx === 'fog' ? 0.1 : fx === 'clouds' ? 0.35 : storm ? 0.45 : rain ? 0.4 : fx === 'ripple' ? 1.35 : 0.85; U.uWind.value = storm ? 1.9 : 1;
    U.uHaze.value = wet ? (fx === 'fog' ? 1.5 : 0.62) : fx === 'fog' || s.fog ? 0.9 : 0.1;
    if (wet) U.uWater.value.setRGB(...WATER[life?.water ?? 'clear']).multiply(new THREE.Color(0.5 + pure.r * 0.7, 0.4 + pure.g * 0.9, 0.35 + pure.b * 0.8)).multiplyScalar(0.05 + level * 1.15 + flash * 0.6); else U.uWater.value.copy(tint).multiplyScalar(0.2);
    sun.color.copy(tint.r + tint.g + tint.b ? tint : pure).multiplyScalar(1 / Math.max(tint.r, tint.g, tint.b, 1e-4)); sun.intensity = (s.lamp ? 1 : 0.5) * (level * 5.2 + flash * 5);
    bounce.color.copy(sun.color).lerp(new THREE.Color(0x6f9cff), wet ? 0.35 : 0); bounce.groundColor.copy(bounce.color).multiplyScalar(0.5); bounce.intensity = (level + flash) * (wet ? 1.9 : 1.15);
    room.intensity = 0.07 + (s.room ?? 0) * 0.5; heat.intensity = (s.warm ?? 0) * 8; U.uHeat.value = s.warm ?? 0; bulb.color.setRGB(...(s.warm ? [1.6, 1.1, 0.7] : [0.06, 0.05, 0.045]));
    U.uFog.value = s.fog || fx === 'fog' ? 1 : storm ? 0.45 : s.mist ? 0.55 : 0; U.uFall.value = s.mist || rain ? 1 : 0;
    edge.color.copy(sun.color).lerp(new THREE.Color(0xbfd4ff), 0.4).multiplyScalar(0.12 + level * 0.9);
    for (const l of leds) { const v = s.levels[l.id] ?? 0; l.mesh.material.color.setRGB(...l.colour.map((x) => 0.02 + (x * 0.8 + 0.2) * (v ? 0.1 + v ** 0.45 : 0))); }
    life?.set?.(s);
  }

  // `right`: the strip on the right that something else covers, so the tank stays centred in what is left.
  function resize(right = 0) { cover = right; fit(); }
  // Seen from inside: the water fills the screen and the eye slides along it. A terrarium has no such view.
  const LENS = Math.tan((36 * Math.PI) / 360); let within = false, held = false, slack = 0, pan = 0, page = null, clock = 0;
  function frame() {
    const now = inside && Boolean(life?.wet); if (now !== within) { within = now; zoom = 1; steer(); camera.fov = now ? 36 : 27; if (!now) { camera.up.set(0, 1, 0); orbit.target.copy(aim); camera.position.set(-1.1, aim.y + 0.42, 10); } }
    cabinet.visible = name !== 'none' && !within; lamp.visible = halo.visible = leds.length > 0 && !within; panes[1].material = panes[2].material = within ? solid : clear; fit();
  }
  function glide(time) {
    const dt = Math.min(Math.max(time - clock, 0), 0.1), to = page === null ? Math.sin(time * 0.045) : (page * 2 - 1) * 0.85 + Math.sin(time * 0.12) * 0.1; clock = time;
    pan += (to - pan) * (1 - Math.exp(-dt * 2.5)); camera.position.set(pan * slack, camera.position.y, camera.position.z); camera.position.y = 1.06 + (still ? 0 : Math.sin(time * 0.17) * 0.025); camera.rotation.set(0, 0, 0);
  }
  // Two fingers enlarge the picture and slide it; enlarged, one finger or the mouse slides it too. At its own size the tank turns as before.
  let zoom = 1, ox = 0, oy = 0, pinched = -1e9; const fingers = new Map(), middle = () => { const [a, b = a] = [...fingers.values()]; return [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2, Math.hypot(a[0] - b[0], a[1] - b[1])]; };
  function steer() { orbit.enabled = !within && !held && zoom === 1; canvas.style.touchAction = zoom === 1 ? 'pan-y' : 'none'; }
  function enlarge(k, from, to = from) {
    const r = canvas.getBoundingClientRect(), cx = r.left + (r.width - (within ? 0 : cover)) / 2, cy = r.top + r.height / 2, was = zoom; zoom = THREE.MathUtils.clamp(zoom * k, 1, within ? 3 : 5);
    ox = ((from[0] - cx + ox) / was) * zoom - (to[0] - cx); oy = ((from[1] - cy + oy) / was) * zoom - (to[1] - cy); steer(); lens();
  }
  canvas.addEventListener('pointerdown', (e) => { if (e.isPrimary) fingers.clear(); fingers.set(e.pointerId, [e.clientX, e.clientY]); });
  canvas.addEventListener('pointermove', (e) => {
    if (!fingers.has(e.pointerId) || held) return; const [x, y, far] = middle(), at = fingers.get(e.pointerId); if (fingers.size === 1 && zoom === 1) { fingers.set(e.pointerId, [e.clientX, e.clientY]); return; }
    fingers.set(e.pointerId, [e.clientX, e.clientY]); const next = middle(); if (fingers.size > 2) return;
    if (fingers.size === 2) { pinched = performance.now(); enlarge(far > 20 ? next[2] / far : 1, [x, y], next); } else enlarge(1, at, [e.clientX, e.clientY]);
  });
  for (const end of ['pointerup', 'pointercancel']) canvas.addEventListener(end, (e) => { if (fingers.size > 1) pinched = performance.now(); fingers.delete(e.pointerId); if (zoom > 1 && zoom < 1.06) { zoom = 1; steer(); lens(); } });
  for (const kind of ['touchstart', 'touchmove']) canvas.addEventListener(kind, (e) => { if (e.touches.length > 1 && e.cancelable) e.preventDefault(); }, { passive: false }); // or the page would scroll
  // A trackpad pinch comes with ctrl. The bare wheel is of the page, unless the tank fills it.
  canvas.addEventListener('wheel', (e) => { if (!e.ctrlKey && canvas.clientHeight < innerHeight * 0.95) return; e.preventDefault(); enlarge(Math.exp(-Math.max(-60, Math.min(60, e.deltaY)) * (e.ctrlKey ? 0.012 : 0.004)), [e.clientX, e.clientY]); }, { passive: false });
  // What is under a point of the page, and moving it.
  const ray = new THREE.Raycaster(), flat = new THREE.Plane(new THREE.Vector3(0, 0, 1), -0.15), outline = new THREE.Box3Helper(new THREE.Box3(), 0xffc46a); let chosen = -1; outline.visible = false; scene.add(outline);
  const point = (x, y) => { const r = canvas.getBoundingClientRect(); camera.updateMatrixWorld(); ray.setFromCamera(new THREE.Vector2(((x - r.left) / r.width) * 2 - 1, 1 - ((y - r.top) / r.height) * 2), camera); return ray; };
  const parts = (i) => life?.group.children.filter((m) => m.userData.decor === i) ?? [];
  function mark() { outline.box.makeEmpty(); for (const m of parts(chosen)) outline.box.expandByObject(m, true); outline.visible = !outline.box.isEmpty(); dirty = true; }
  function touch(x, y) { const spot = point(x, y).ray.intersectPlane(flat, new THREE.Vector3()); if (performance.now() - pinched < 350) return null; return spot && Math.abs(spot.x) < (within ? W : W / 2) && spot.y > 0 && spot.y < (within ? 9 : H + 0.35) ? life?.touch?.(ray.ray, spot) ?? null : null; }
  // A tap, not the end of a turn of the tank.
  if (lively) { let down = null; canvas.addEventListener('pointerdown', (e) => { down = e.isPrimary ? [e.clientX, e.clientY] : null; }); canvas.addEventListener('click', (e) => { if (down && Math.hypot(e.clientX - down[0], e.clientY - down[1]) < 8) touch(e.clientX, e.clientY); }); }
  function pick(x, y) { return point(x, y).intersectObjects(life?.group.children.filter((m) => m.userData.decor !== undefined) ?? [], false)[0]?.object.userData.decor ?? -1; }
  // `at` is a place of the tank, -1 to 1; the answer is where the thing went, after as many pixels.
  function move(i, at, dx, dy) {
    const half = [W / 2 - 0.12, D / 2 - 0.12], per = (2 * Math.tan((camera.fov * Math.PI) / 360) * (camera.position.z - at[1] * half[1])) / canvas.clientHeight / zoom, near = (v) => Math.round(THREE.MathUtils.clamp(v, -1, 1) * 100) / 100;
    const to = [near(at[0] + (dx * per) / half[0]), near(at[1] + (dy * per * 3) / half[1])];
    for (const m of parts(i)) { m.userData.home ??= m.position.clone(); m.position.set(m.userData.home.x + (to[0] - at[0]) * half[0], m.userData.home.y, m.userData.home.z + (to[1] - at[1]) * half[1]); m.updateMatrixWorld(); }
    renderer.shadowMap.needsUpdate = true; mark(); return to;
  }
  // The part of the picture that is seen: moving it costs nothing, so a pinch stays smooth.
  function lens() {
    const right = within ? 0 : cover, w = canvas.clientWidth, h = canvas.clientHeight;
    const roomX = ((zoom - 1) * (w - right)) / 2, roomY = ((zoom - 1) * h) / 2; ox = THREE.MathUtils.clamp(ox, -roomX, roomX); oy = THREE.MathUtils.clamp(oy, -roomY, roomY); camera.zoom = zoom; camera.setViewOffset(w - right, h, ox, oy, w, h); dirty = true;
  }
  function fit() {
    const right = within ? 0 : cover; // the water goes on behind whatever covers it
    const w = canvas.clientWidth, h = canvas.clientHeight; if (!w || !h) return;
    dirty = true; renderer.setPixelRatio(Math.min(devicePixelRatio || 1, compact ? 1.6 : 2) * scale); renderer.setSize(w, h, false); camera.aspect = (w - right) / h; lens();
    if (within) {
      const front = Math.min(1.7, (W - 0.3) / camera.aspect); slack = Math.max(0, (W - front * camera.aspect) / 2 - 0.12); // the glass in front is the frame: no corner of the room can be seen
      camera.position.z = D / 2 + front / 2 / LENS; camera.updateProjectionMatrix(); return;
    }
    // Step back until the tank fits both ways, with the lamp unless the view is compact.
    const half = Math.tan((camera.fov * Math.PI) / 360), away = Math.max((compact ? 2.5 : 3.55) / 2 / half, (W + 0.55) / 2 / (half * camera.aspect)) + D / 2;
    camera.position.sub(orbit.target).setLength(away).add(orbit.target); camera.updateProjectionMatrix();
  }
  return {
    setLamps(lamps) { setLamps(lamps); frame(); seenState = ''; if (state) set3(state); }, setHabitat, resize, set: set3, get wet() { return Boolean(life?.wet); }, touch, pick, move,
    choose(i) { chosen = i; mark(); }, setInside(on) { inside = on; zoom = 1; steer(); frame(); }, turning(on) { held = !on; steer(); }, get zoomed() { return zoom > 1; },
    // Where the home screen of a phone has been swiped to, 0 to 1; null lets the eye wander.
    look(x) { page = x; },
    render(time) {
      if (within) { if (!still || dirty) glide(time); } else { orbit.autoRotate = drift && !still; orbit.autoRotateSpeed = 0.5 * Math.cos(time * 0.13); orbit.update(); }
      const now = performance.now(); if (now < rest || (still && !dirty)) return;
      // A slow device gets fewer pixels, then fewer frames: the page around must stay quick. Pauses we chose do not count.
      if (!still) {
        const gap = now - Math.max(before, rest), late = gap < 4000 && gap; before = now; slow = late > 60 ? slow + 1 : Math.max(0, slow - 1);
        if (slow > 8 && scale > 0.5) { scale *= 0.75; slow = 0; fit(); }
        rest = slow > 4 && late > 150 ? now + late : 0;
      }
      dirty = false;
      U.uT.value = still ? 40 : time; life?.step?.(U.uT.value); if (life?.wet) net.draw(renderer); renderer.render(scene, camera);
    },
    dispose() { orbit.dispose(); net.dispose(); renderer.dispose(); renderer.forceContextLoss(); }
  };
}
