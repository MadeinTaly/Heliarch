'use strict';
// Da dove vengono i numeri di LED_RGB (public/js/common.js): spettro dei LED -> occhio (CIE 1931) -> sRGB lineare.
// Noti: watt di ogni canale (LAMP_W, misurati alla presa).
// Ipotesi: blu a 470 nm (i 420 nm pubblicati sono del primo modello, 2016, e verrebbero viola), bianco freddo e ambra a fosfori, rese tipiche.
const fs = require('fs');
const path = require('path');
const src = fs.readFileSync(path.join(__dirname, '../public/js/common.js'), 'utf8');
const { LED_RGB, LAMP_W, lightRgb, lampWatts } = new Function(src + '; return { LED_RGB, LAMP_W, lightRgb, lampWatts };')();

const lobe = (l, m, a, b) => Math.exp(-0.5 * ((l - m) * (l < m ? a : b)) ** 2);   // Wyman 2013
const eye = (l) => [
  1.056 * lobe(l, 599.8, 0.0264, 0.0323) + 0.362 * lobe(l, 442, 0.0624, 0.0374) - 0.065 * lobe(l, 501.1, 0.049, 0.0382),
  0.821 * lobe(l, 568.8, 0.0213, 0.0247) + 0.286 * lobe(l, 530.9, 0.0613, 0.0322),
  1.217 * lobe(l, 437, 0.0845, 0.0278) + 0.681 * lobe(l, 459, 0.0385, 0.0725)
];
const nm = Array.from({ length: 401 }, (_, i) => 380 + i);
const line = (m, width) => (l) => Math.exp(-4 * Math.LN2 * ((l - m) / width) ** 2);
const xyz = (s) => [0, 1, 2].map((i) => nm.reduce((t, l) => t + eye(l)[i] * s(l), 0));
const linear = ([x, y, z]) => [3.2406 * x - 1.5372 * y - 0.4986 * z, -0.9689 * x + 1.8758 * y + 0.0415 * z, 0.0557 * x - 0.204 * y + 1.057 * z];
const watts = (s, w) => { const t = nm.reduce((a, l) => a + s(l), 0); return (l) => s(l) * w / t; };
const lumens = (s, f) => { const y = xyz(s)[1] * 683; return (l) => s(l) * f / y; };

test('LED_RGB = somma degli spettri dei LED', () => {
  const white = (l) => line(450, 22)(l) + 0.42 * line(555, 125)(l);
  const ch = [lumens(line(597, 80), LAMP_W.A * 70), watts(line(470, 22), LAMP_W.B * 0.52), lumens(white, LAMP_W.W * 120)].map((s) => linear(xyz(s)));
  const full = Math.max(...[0, 1, 2].map((i) => ch[0][i] + ch[1][i] + ch[2][i]));
  ['A', 'B', 'W'].forEach((k, c) => LED_RGB[k].forEach((v, i) => expect(v).toBeCloseTo(ch[c][i] / full, 3)));
});

test('miscela: blu puro blu, ambra calda, tutto acceso azzurro', () => {
  expect(lightRgb(0, 100, 0)).toBe('0 104 255');
  const [r, g, b] = lightRgb(100, 0, 0).split(' ').map(Number);
  expect(r).toBeGreaterThan(g); expect(g).toBeGreaterThan(b);
  expect(lightRgb(100, 100, 100)).toBe('108 139 255');
  expect(lightRgb(0, 0, 0)).toBe('0 0 0');
});

test('consumo: vicino alle letture vere della presa', () => {
  const w = (Amber, Blue, White, fan) => lampWatts({ Amber, Blue, White }, fan);
  expect(w(0, 0, 0, 0)).toBeCloseTo(2.5);
  expect(Math.abs(w(60, 100, 80, 50) - 124.2)).toBeLessThan(3);
  expect(Math.abs(w(30, 100, 50, 40) - 101.8)).toBeLessThan(3);
  expect(Math.abs(w(0, 20, 0, 0) - 17.1)).toBeLessThan(3);
});
