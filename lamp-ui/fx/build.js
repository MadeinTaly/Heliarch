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

async function build() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'lamp-fx-')), wasm = path.join(dir, 'fx.wasm'), root = path.join(__dirname, '../..'), [cmd, ...pre] = (process.env.ZIG || 'zig').split(' ');
  for (const f of ['core.h', 'settings.h']) fs.copyFileSync(path.join(path.dirname(CORE), f), path.join(dir, f));
  const { compile } = await import('../../profile/compile.mjs'), { parse } = await import('yaml');
  const { lights } = compile(parse(fs.readFileSync(path.join(root, 'profiles/lamp-tc664.yaml'), 'utf8'))).config, list = (k) => `{${lights.map((l) => l[k]).join(', ')}}`;
  fs.writeFileSync(path.join(dir, 'lamp.h'), `static const float SHADE[] = ${list('shade')}, RIPPLE[] = ${list('ripple')};\n`);
  // Senza libc++ (il modulo resta di pochi KB) manca questo solo header, che core.h usa per scorrere liste costanti.
  fs.writeFileSync(path.join(dir, 'initializer_list'), 'namespace std { template <class T> class initializer_list { const T *p; __SIZE_TYPE__ n; constexpr initializer_list(const T *a, __SIZE_TYPE__ b) : p(a), n(b) {} public: constexpr initializer_list() : p(nullptr), n(0) {} constexpr __SIZE_TYPE__ size() const { return n; } constexpr const T *begin() const { return p; } constexpr const T *end() const { return p + n; } }; }\n');
  execFileSync(cmd, [...pre, 'c++', '-target', 'wasm32-wasi', '-mexec-model=reactor', '-O2', '-s', '-std=c++17', '-fno-exceptions', '-nostdlib++', '-I', dir, path.join(__dirname, 'fx.cpp'), '-o', wasm], { stdio: 'inherit' });
  fs.writeFileSync(OUT, `// Generato da fx/build.js. Effetti: ${effectsHash()}\nwindow.XA_FX = '${fs.readFileSync(wasm).toString('base64')}';\n`);
  fs.rmSync(dir, { recursive: true });
}
if (require.main === module) build().catch((e) => { console.error(e); process.exit(1); });
module.exports = { effectsHash, OUT };
