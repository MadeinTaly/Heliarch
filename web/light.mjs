// From LEDs to the colour an eye would see. All colours here are linear RGB.
const lobe = (x, mu, a, b) => Math.exp(-0.5 * ((x - mu) * (x < mu ? a : b)) ** 2);

// CIE 1931 fit by Wyman, Sloan and Shirley (2013).
function wavelength(nm) {
  const w = Math.max(nm, 400);
  const x = 1.056 * lobe(w, 599.8, 0.0264, 0.0323) + 0.362 * lobe(w, 442, 0.0624, 0.0374) - 0.065 * lobe(w, 501.1, 0.049, 0.0382);
  const y = 0.821 * lobe(w, 568.8, 0.0213, 0.0247) + 0.286 * lobe(w, 530.9, 0.0613, 0.0322);
  const z = 1.217 * lobe(w, 437, 0.0845, 0.0278) + 0.681 * lobe(w, 459, 0.0385, 0.0725);
  return [3.2406 * x - 1.5372 * y - 0.4986 * z, -0.9689 * x + 1.8758 * y + 0.0415 * z, 0.0557 * x - 0.204 * y + 1.057 * z];
}
// Tanner Helland's black body fit.
function temperature(k) {
  const t = Math.min(k, 20000) / 100, clip = (v) => Math.min(Math.max(v / 255, 0), 1) ** 2.2;
  return [t <= 66 ? 255 : 329.7 * (t - 60) ** -0.1332, t <= 66 ? 99.47 * Math.log(t) - 161.12 : 288.12 * (t - 60) ** -0.0755, t >= 66 ? 255 : t <= 19 ? 0 : 138.52 * Math.log(t - 10) - 305.04].map(clip);
}
export function colourOf(o) {
  const c = o.role === 'uv' ? [0.55, 0.6, 1] : o.peak_nm ? wavelength(o.peak_nm) : temperature(o.cct_k ?? 5500);
  const low = Math.min(...c, 0), top = Math.max(...c) - low;
  return c.map((v) => (v - low) / top);
}
const share = (o, v) => (v === true ? 1 : (Number(v) || 0) / 100) * (o.max_w ?? 20) * (o.role === 'uv' ? 0.25 : 1);

// Light in the habitat: brightness follows the eye, so 1 % is dim but visible.
export function mix(lamps, values) {
  const sum = [0, 0, 0];
  let full = 0, blue = 0;
  for (const o of lamps) {
    const s = share(o, values[o.id]), c = colourOf(o);
    full += share(o, 100);
    if (o.peak_nm && o.peak_nm < 500) blue += s;
    c.forEach((v, i) => { sum[i] += v * s; });
  }
  const top = Math.max(...sum);
  if (!top) return { rgb: [0, 0, 0], level: 0, glow: 0 };
  const level = Math.min(top / full, 1) ** 0.4;
  return { rgb: sum.map((v) => (v / top) * level), level, glow: Math.min(blue / full, 1) ** 0.5 };
}
export const css = (rgb, a = 1) => `rgba(${rgb.map((v) => Math.round(255 * Math.min(Math.max(v, 0), 1) ** (1 / 2.2))).join()},${a})`;
