'use strict';
// Compila fx.cpp in public/js/vendor/effects.js. ZIG = comando di zig, se non e' nel PATH.
const fs = require('fs'), os = require('os'), path = require('path'), crypto = require('crypto');
const { execFileSync } = require('child_process');

const CORE = path.join(__dirname, '../../firmware/heliarch/core.h');
const OUT = path.join(__dirname, '../public/js/vendor/effects.js');
// Solo la parte degli effetti: il resto del file puo' cambiare senza ricompilare.
const effectsHash = () => {
  const s = fs.readFileSync(CORE, 'utf8').replace(/\r\n/g, '\n');
  return crypto.createHash('md5').update(s.slice(s.indexOf('// ---------- effects'), s.indexOf('// ---------- fan'))).digest('hex');
};

if (require.main === module) {
  // core.h vuole il profilo della lampada accanto a se'
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'lamp-fx-')), wasm = path.join(dir, 'fx.wasm'), root = path.join(__dirname, '../..'), [cmd, ...pre] = (process.env.ZIG || 'zig').split(' ');
  fs.copyFileSync(CORE, path.join(dir, 'core.h'));
  fs.writeFileSync(path.join(dir, 'profile.h'), execFileSync(process.execPath, [path.join(root, 'tools/heliarch.mjs'), 'header', path.join(root, 'profiles/lamp-tc664.yaml')]));
  execFileSync(cmd, [...pre, 'c++', '-target', 'wasm32-wasi', '-mexec-model=reactor', '-O2', '-s', '-std=c++17', '-fno-exceptions', '-nostdlib++', '-I', dir, path.join(__dirname, 'fx.cpp'), '-o', wasm], { stdio: 'inherit' });
  fs.writeFileSync(OUT, `// Generato da fx/build.js. Effetti: ${effectsHash()}\nwindow.XA_FX = '${fs.readFileSync(wasm).toString('base64')}';\n`);
  fs.rmSync(dir, { recursive: true });
}
module.exports = { effectsHash, OUT };
