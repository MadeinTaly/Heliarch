// A day in one strip: above the light an eye would see, below the level of each output.
import { colourOf, css, mix } from './light.mjs';

export const isLight = (o) => o.role === 'light' || o.role === 'uv';
export const tone = (o) => (isLight(o) ? css(colourOf(o).map((v) => 0.25 + v * 0.75)) : '#c9c4ba');
function fit(canvas) {
  const k = Math.min(devicePixelRatio || 1, 2), w = canvas.clientWidth, h = canvas.clientHeight;
  if (canvas.width !== Math.round(w * k) || canvas.height !== Math.round(h * k)) { canvas.width = Math.round(w * k); canvas.height = Math.round(h * k); }
  const ctx = canvas.getContext('2d');
  ctx.setTransform(k, 0, 0, k, 0, 0);
  return [ctx, w, h];
}
export function paintDay(canvas, at, outputs) {
  const [ctx, w, h] = fit(canvas), sky = Math.round(h * 0.52), day = Array.from({ length: 481 }, (_, i) => at((i * 3) % 1440)), lamps = outputs.filter(isLight);
  ctx.fillStyle = '#0d1636'; ctx.fillRect(0, 0, w, h);
  day.forEach((v, i) => { ctx.fillStyle = css(mix(lamps, v).rgb.map((c, k) => c + [0.004, 0.007, 0.02][k])); ctx.fillRect((i / 480) * w, 0, w / 480 + 1, sky); });
  ctx.fillStyle = '#26346b';
  for (const x of [6, 12, 18]) ctx.fillRect((x / 24) * w, sky, 1, h);
  for (const o of outputs) {
    ctx.strokeStyle = tone(o); ctx.lineWidth = 1.75; ctx.lineJoin = 'round'; ctx.beginPath();
    day.forEach((v, i) => { const n = v[o.id] === true ? 100 : Number(v[o.id]) || 0; ctx.lineTo((i / 480) * w, h - 5 - (n / 100) * (h - sky - 14)); });
    ctx.stroke();
  }
}
