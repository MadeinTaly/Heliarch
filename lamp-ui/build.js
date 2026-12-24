'use strict';
// Genera site/ (index.html con tutte le pagine come <template>, caricato dall'ESP) da viste, public/, src/services e shim.
// `npm run build`; site/ non si committa: si pubblica insieme ad app.js.
const fs = require('fs');
const crypto = require('crypto');
const path = require('path');
const ejs = require('ejs');
const { execFileSync } = require('child_process');

const ROOT = __dirname;
const SRC = path.join(ROOT, 'src');
const OUT = path.join(__dirname, 'site');
const i18n = require(path.join(SRC, 'i18n/it'));
const slotModels = require(path.join(SRC, 'services/slotModels'));

const PAGES = ['home', 'color', 'schedule', 'lampinfo', 'settings', 'logs', 'oscilloscope', 'experimental'];
const DATA = {
  types: slotModels.ASSETS.filter((a) => !a.custom).map((a) => ({
    id: a.id, label: a.label, emoji: a.emoji, group: a.group || null, color: slotModels.resolveColor(a)
  })),
  sm: { fasce: slotModels.FASCE, models: slotModels.ASSETS, presets: slotModels.PRESETS }
};

// Versione per il cache-busting: cambia solo se cambiano gli asset (a capo normalizzati: CRLF o LF, stessa versione).
function assetVersion(dir) {
  const hash = crypto.createHash('md5');
  for (const f of fs.readdirSync(dir, { recursive: true }).sort()) {
    const full = path.join(dir, f);
    if (fs.statSync(full).isFile()) hash.update(fs.readFileSync(full, 'utf8').replace(/\r\n/g, '\n'));
  }
  return hash.digest('hex').slice(0, 8);
}

function transform(html, version) {
  html = html.replace('href="/api/logs/file"', 'href="/log"');
  html = html.replace('<head>', '<head>\n  <script src="/xa-compose.js"></script>\n  <script src="/esp-shim.js"></script>');
  // Asset dal server di ui_url (il loader sostituisce @@BASE@@); link interni = rotte a hash.
  html = html.replace(/(src|href)="\/([\w./-]+\.(?:js|css))"/g, `$1="@@BASE@@$2?v=${version}"`);
  html = html.replace(new RegExp(`href="/(${PAGES.join('|')})"`, 'g'), 'href="#/$1"');
  html = html.replace(/href="\/"/g, 'href="#/"');
  const dead = html.match(/(?:href|action|src)="\/(?!log")[^"]*"|fetch\('\/(?!api)/);
  if (dead) throw new Error('link o risorsa non riscritta: ' + dead[0]);
  return html;
}

// Calcolo della giornata nel browser: i moduli di src/services impacchettati in un require minimo.
function bundle() {
  const defs = ['presets', 'scheduleUtils', 'oscilloscopeHelper', 'timezone', 'slotModels'].map((name) => {
    const src = fs.readFileSync(path.join(SRC, 'services', name + '.js'), 'utf8');
    return `${name}: function (module, exports, require) {\n${src}\n}`;
  }).join(',\n');
  return `(function () {
const defs = {\n${defs}\n}, cache = {};
function req(name) {
  const k = name.replace(/^\\.\\//, '').replace(/\\.js$/, '');
  if (!cache[k]) { if (!defs[k]) throw new Error('modulo non incluso: ' + name); const m = cache[k] = { exports: {} }; defs[k](m, m.exports, req); }
  return cache[k].exports;
}
const sm = req('slotModels'), osc = req('oscilloscopeHelper');
window.XA = {
  composeSchedule: sm.composeSchedule, normalizeSelection: sm.normalizeSelection, defaultSelection: sm.defaultSelection, moonPhase: sm.moonPhase, moonSvg: sm.moonSvg,
  colorAt: osc.colorAt, expectedAt: osc.expectedAt, expBase: osc.expBase, posixTz: req('timezone').posixTz
};
})();
`;
}

async function main() {
  fs.rmSync(OUT, { recursive: true, force: true });
  fs.cpSync(path.join(ROOT, 'public'), OUT, { recursive: true });
  for (const f of ['marine.svg', 'discus.svg', 'marine', 'discus']) fs.cpSync(path.join(ROOT, '../brand', f), path.join(OUT, 'icons', f), { recursive: true });
  fs.copyFileSync(path.join(__dirname, 'esp-shim.js'), path.join(OUT, 'esp-shim.js'));
  fs.writeFileSync(path.join(OUT, 'xa-compose.js'), bundle());
  execFileSync(process.execPath, [require.resolve('tailwindcss/lib/cli.js'), '-c', path.join(__dirname, 'tailwind.config.js'),
    '-i', path.join(__dirname, 'tailwind.css'), '-o', path.join(OUT, 'css/tw.css'), '--minify'], { stdio: 'ignore' });
  await (await import('../scene/build.mjs')).buildScene(path.join(OUT, 'scene'));   // vuole `npm ci` anche nella radice del repo
  const { build } = await import('../node_modules/esbuild/lib/main.js');
  await build({ entryPoints: [path.join(__dirname, 'manage.mjs')], bundle: true, minify: true, format: 'esm', outfile: path.join(OUT, 'js/manage.js') });
  await build({ entryPoints: [path.join(ROOT, '../web/look.mjs')], bundle: true, minify: true, format: 'iife', globalName: 'xaBrand', outfile: path.join(OUT, 'js/brand.js') });
  const html = await ejs.renderFile(path.join(SRC, 'views/index.ejs'), { i18n, pages: PAGES, data: DATA });
  fs.writeFileSync(path.join(OUT, 'index.html'), transform(html, assetVersion(OUT)));
  console.log('site/ generato: ' + PAGES.join(', '));
}

if (require.main === module) main().catch((e) => { console.error(e); process.exit(1); });
module.exports = { bundle };
