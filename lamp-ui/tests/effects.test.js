'use strict';
const fs = require('fs');
const { effectsHash, OUT } = require('../fx/build');

test('anteprima effetti: compilata dagli stessi effetti del firmware', async () => {
  const src = fs.readFileSync(OUT, 'utf8');
  expect(src).toContain(effectsHash());   // se fallisce: npm run build:fx
  const win = {};
  new Function('window', src)(win);
  const { instance } = await WebAssembly.instantiate(Buffer.from(win.XA_FX, 'base64'), {});
  const x = instance.exports, at = (id, ms) => [...new Float32Array(x.memory.buffer, x.fx(id, 38, 100, 58, 1, ms, 50, 50, 90000), 4)];
  expect(at(3, 0).slice(0, 3).map((v) => Math.round(v * 100))).toEqual([38, 100, 58]);
  expect(at(3, 43000)[2]).toBeLessThan(0.4);   // meta' temporale: buio
});
