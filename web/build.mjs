import { build } from 'esbuild';
import { buildScene } from '../scene/build.mjs';
import { cpSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';

const root = new URL('..', import.meta.url).pathname, out = `${root}dist`;
rmSync(out, { recursive: true, force: true });
mkdirSync(out);
const profiles = Object.fromEntries(readdirSync(`${root}profiles`).map((f) => [f.replace('.yaml', ''), readFileSync(`${root}profiles/${f}`, 'utf8')]));
await build({ entryPoints: [`${root}web/app.mjs`], bundle: true, minify: !process.env.DEBUG, format: 'esm', outfile: `${out}/app.js`, external: ['./scene/habitat.js'], define: { PROFILES: JSON.stringify(profiles) } });
for (const f of ['index.html', 'style.css', 'fonts']) cpSync(`${root}web/${f}`, `${out}/${f}`, { recursive: true });
mkdirSync(`${out}/app`);
await build({ entryPoints: [`${root}app/main.mjs`], bundle: true, minify: !process.env.DEBUG, format: 'esm', outfile: `${out}/app/app.js` });
mkdirSync(`${out}/commander`);
await build({ entryPoints: [`${root}commander/shell.mjs`], bundle: true, minify: !process.env.DEBUG, format: 'esm', outfile: `${out}/commander/shell.js` });
for (const f of ['index.html', 'shell.css', 'manifest.webmanifest']) cpSync(`${root}commander/${f}`, `${out}/commander/${f}`);
cpSync(`${root}commander/icons`, `${out}/commander`, { recursive: true });
// Its logo is the one of Heliarch with a red star in place of the dot.
const logo = readFileSync(`${root}brand/logo.svg`, 'utf8'), dot = /<circle cx="627" cy="150" r="29" fill="(#E8432F)"\/>/;
if (!dot.test(logo)) throw new Error('brand/logo.svg: the red dot has moved, and Commander puts its star there');
writeFileSync(`${out}/commander/commander.svg`, logo.replace(dot, `<path fill="$1" d="M${Array.from({ length: 10 }, (_, i) => { const r = i % 2 ? 46 : 112, a = i * Math.PI / 5; return `${(627 + r * Math.sin(a)).toFixed(1)} ${(212 - r * Math.cos(a)).toFixed(1)}`; }).join('L')}Z"/>`).replace('aria-label="Heliarch"', 'aria-label="Heliarch Commander"'));
await buildScene(`${out}/scene`);
await build({ entryPoints: [`${root}web/lamp.mjs`], bundle: true, minify: !process.env.DEBUG, format: 'iife', outfile: `${out}/lamp/lamp.js` });
// What the devices themselves load: their page, and the first setup.
for (const [from, to] of [['device', 'device/app'], ['setup', 'setup']]) await build({ entryPoints: [`${root}web/${from}.mjs`], bundle: true, minify: !process.env.DEBUG, format: 'iife', target: 'es2020', outfile: `${out}/${to}.js`, define: { PROFILES: JSON.stringify(profiles) } });
cpSync(`${root}web/lamp/index.html`, `${out}/lamp/index.html`);
for (const f of ['index.html', 'app.css']) cpSync(`${root}app/${f}`, `${out}/app/${f}`);
cpSync(`${root}web/fonts`, `${out}/app/fonts`, { recursive: true });
for (const dir of [out, `${out}/app`]) for (const f of ['icon.svg', 'logo.svg', 'marine.svg', 'discus.svg']) cpSync(`${root}brand/${f}`, `${dir}/${f}`);
for (const f of ['icon-192.png', 'icon-512.png', 'apple-touch-icon.png']) cpSync(`${root}lamp-ui/public/icons/${f}`, `${out}/app/${f}`);
for (const theme of ['marine', 'discus']) cpSync(`${root}brand/${theme}`, `${out}/app/${theme}`, { recursive: true });
cpSync(`${root}profiles`, `${out}/profiles`, { recursive: true });
