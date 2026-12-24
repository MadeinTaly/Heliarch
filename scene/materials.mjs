import * as THREE from 'three';

// Smooth noise with its slope, computed once: a single lookup replaces dozens of operations per pixel.
function noiseVolume() {
  const N = 64, C = 8, data = new Uint8Array(N ** 3 * 4), v = new Float32Array(N ** 3), cells = Float32Array.from({ length: C ** 3 }, (_, i) => rnd(i * 1.37 + 5));
  const low = [], high = [], mixed = []; for (let i = 0; i < N; i++) { const p = (i * C) / N, k = p % 1; low.push(Math.floor(p)); high.push((Math.floor(p) + 1) % C); mixed.push(k * k * k * (k * (k * 6 - 15) + 10)); }
  const between = (a, b, k) => a + (b - a) * k, row = (y, z, x) => between(cells[low[x] + C * (y + C * z)], cells[high[x] + C * (y + C * z)], mixed[x]);
  for (let z = 0, i = 0; z < N; z++) for (let y = 0; y < N; y++) for (let x = 0; x < N; x++, i++) v[i] = between(between(row(low[y], low[z], x), row(high[y], low[z], x), mixed[y]), between(row(low[y], high[z], x), row(high[y], high[z], x), mixed[y]), mixed[z]);
  const wrap = N - 1, at = (x, y, z) => v[(x & wrap) + N * ((y & wrap) + N * (z & wrap))], slope = (d) => 127.5 + Math.max(-1, Math.min(1, d * 2)) * 127.5;
  for (let z = 0, i = 0; z < N; z++) for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) { data[i++] = at(x, y, z) * 255; data[i++] = slope(at(x + 1, y, z) - at(x - 1, y, z)); data[i++] = slope(at(x, y + 1, z) - at(x, y - 1, z)); data[i++] = slope(at(x, y, z + 1) - at(x, y, z - 1)); }
  const t = new THREE.Data3DTexture(data, N, N, N); t.format = THREE.RGBAFormat; t.minFilter = t.magFilter = THREE.LinearFilter; t.wrapS = t.wrapT = t.wrapR = THREE.RepeatWrapping; t.needsUpdate = true; return t;
}
export const rnd = (i) => { const x = Math.sin(i * 127.1 + 11.7) * 43758.5453; return x - Math.floor(x); };

// Shared by every material of a habitat, so one write moves the whole tank.
let volume;
export const uniforms = () => ({
  uT: { value: 0 }, uLight: { value: new THREE.Color() }, uWater: { value: new THREE.Color() }, uBlue: { value: 0 },
  uCaustic: { value: 1 }, uWave: { value: 1 }, uHaze: { value: 0.35 }, uBox: { value: new THREE.Vector3(1, 1, 1) }, uWind: { value: 1 }, uNoise: { value: (volume ??= noiseVolume()) }, uNet: { value: null }
});

const HEAD = `
precision highp sampler3D; uniform sampler3D uNoise; uniform sampler2D uNet;
uniform float uT, uBlue, uCaustic, uWave, uHaze; uniform vec3 uLight, uWater, uBox; // uBox: half the inside of the tank, standing on y = 0
varying vec3 vW, vO;
float hash3(vec3 p){ p = fract(p * vec3(.1031, .1030, .0973)); p += dot(p, p.yxz + 33.33); return fract((p.x + p.y) * p.z); }
// Turned, so that the grid of the noise never lines up with a wall.
const mat3 TURN = mat3(.36, .48, -.8, -.8, .6, 0., .48, .64, .6);
float noise3(vec3 p){ return texture(uNoise, TURN * p / 8.).r; }
// How far the light travels inside the tank before it leaves towards the eye, through whichever pane that is.
float inside(vec3 p){ vec3 v = normalize(cameraPosition - p), t = (uBox - sign(v) * (p - vec3(0., uBox.y, 0.))) / max(abs(v), 1e-4); return max(min(t.x, min(t.y, t.z)), 0.); }
float caustic(vec2 p){ return texture2D(uNet, p * .16).r * 2.2; }
// Relief from the slope of the noise. It fades where a grain gets smaller than a pixel, or it would shimmer.
vec3 rough(vec3 n, vec3 p, float k){ vec3 g = mat3(viewMatrix) * (((texture(uNoise, TURN * p / 8.).gba * 2. - 1.) * 2.) * TURN);
  k *= 1. - smoothstep(.25, .9, length(fwidth(p))); return normalize(n - k * (g - dot(g, n) * n)); }
`;

// Adds to a standard material what a habitat needs: baked occlusion, sway, caustics, fluorescence and the haze of the water.
export function habitatMaterial(U, options = {}, { wet = false, baked = false, living = false, sway = 0, stiff = 1, paint = '', bumps = '', vertex = '', head = '' } = {}) {
  const m = new THREE.MeshStandardMaterial({ roughness: 0.8, metalness: 0, ...options });
  m.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, U);
    s.vertexShader = `uniform float uT, uWind; varying vec3 vW, vO; ${baked ? 'attribute vec4 bake; varying vec3 vBake;' : ''} ${living ? 'attribute vec3 aBase, aTip, aFluo; varying vec3 vBase, vTip, vFluo;' : ''}\n${s.vertexShader}`
      .replace('#include <begin_vertex>', `#include <begin_vertex>
        vO = position; ${baked ? 'vBake = bake.rgb;' : ''} ${living ? 'vBase = aBase; vTip = aTip; vFluo = aFluo;' : ''} ${vertex}
        ${sway ? `{ vec3 o = vec3(0.);
          #ifdef USE_INSTANCING
          o = instanceMatrix[3].xyz;
          #endif
          float up = pow(max(position.y, 0.), ${stiff.toFixed(2)}) * ${sway.toFixed(4)} * uWind;
          transformed.x += (sin(uT * .9 + o.x * 2.1 + o.z * 1.7 + position.y * 1.5) + .4 * sin(uT * 2.1 + o.z * 5.)) * up; transformed.z += cos(uT * .7 + o.x * 3.1 + position.y) * up * .7; }` : ''}`)
      .replace('#include <project_vertex>', `#include <project_vertex>
        { vec4 w = vec4(transformed, 1.);
        #ifdef USE_INSTANCING
        w = instanceMatrix * w;
        #endif
        vW = (modelMatrix * w).xyz; }`);
    s.fragmentShader = `${HEAD}${baked ? 'varying vec3 vBake;' : ''} ${living ? 'varying vec3 vBase, vTip, vFluo;' : ''}\n${head}\n${s.fragmentShader}`
      .replace('#include <color_fragment>', `#include <color_fragment>
        float ao = ${baked ? 'vBake.g' : '1.'}; vec3 glow = vec3(0.);
        ${living ? `{ float k = smoothstep(.25, .95, vBake.b); diffuseColor.rgb = mix(vBase * (.45 + .75 * vBake.r), vTip, k * .85); glow = vFluo * uBlue * ao * (.25 + .75 * vBake.r) * (.55 + .6 * k); }` : ''}
        ${paint}`)
      .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>\n${bumps}`)
      .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\ntotalEmissiveRadiance += glow;')
      .replace('#include <aomap_fragment>', `#include <aomap_fragment>
        reflectedLight.indirectDiffuse *= ao * ao; reflectedLight.directDiffuse *= .35 + .65 * ao; reflectedLight.directSpecular *= ao;
        ${wet ? 'reflectedLight.directDiffuse *= mix(1., .72 + 1.9 * caustic(vW.xz * 2.3 + vW.y * vec2(.5, .2)), uCaustic);' : ''}`)
      .replace('#include <opaque_fragment>', `#include <opaque_fragment>
        { float d = min(inside(vW) / (2. * uBox.z), 1.3); gl_FragColor.rgb = mix(gl_FragColor.rgb, uWater, 1. - exp(-d * uHaze * ${wet ? '1.' : '.35'})); }`);
  };
  m.customProgramCacheKey = () => [wet, baked, living, sway, stiff, paint, bumps, vertex, head].join('|');
  return m;
}

export const shader = (U, vertex, fragment, options = {}) => new THREE.ShaderMaterial({ uniforms: U, transparent: true, depthWrite: false, vertexShader: vertex, fragmentShader: HEAD.replace('varying vec3 vW, vO;', 'varying vec3 vW; varying vec2 vU;') + fragment, ...options });
export const FLAT = 'varying vec3 vW; varying vec2 vU; void main(){ vU = uv; vec4 w = modelMatrix * vec4(position, 1.); vW = w.xyz; gl_Position = projectionMatrix * viewMatrix * w; }';

// Waves focus the light into a moving net. It is drawn small, once per frame, and every wet surface reads it.
export function causticNet(U) {
  const target = new THREE.WebGLRenderTarget(256, 256, { wrapS: THREE.RepeatWrapping, wrapT: THREE.RepeatWrapping, generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter, depthBuffer: false }), scene = new THREE.Scene(), camera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1); U.uNet.value = target.texture;
  scene.add(new THREE.Mesh(new THREE.PlaneGeometry(2, 2), new THREE.ShaderMaterial({ uniforms: { uT: U.uT }, depthTest: false, vertexShader: 'varying vec2 u; void main(){ u = uv; gl_Position = vec4(position.xy, 0., 1.); }',
    fragmentShader: `uniform float uT; varying vec2 u; void main(){ vec2 p = mod(u * 12.56637, 6.283185) - 250., i = p; float t = uT * .32 + 23., c = 1.;
      for (int n = 0; n < 4; n++) { float q = t * (1. - 3.5 / float(n + 1)); i = p + vec2(cos(q - i.x) + sin(q + i.y), sin(q - i.y) + cos(q + i.x)); c += 1. / length(vec2(p.x / (sin(i.x + q) / .005), p.y / (cos(i.y + q) / .005))); }
      c = 1.17 - pow(c / 4., 1.4); gl_FragColor = vec4(vec3(clamp(pow(abs(c), 8.), 0., 1.)), 1.); }` })));
  return { draw(renderer) { renderer.setRenderTarget(target); renderer.render(scene, camera); renderer.setRenderTarget(null); }, dispose: () => target.dispose() };
}
