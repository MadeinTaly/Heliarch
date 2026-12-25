// npm run commander -- my-lamps.yaml : one Heliarch app for every lamp of the house. PORT lists them, the next ports are the lamps.
import { createServer } from 'node:http';
import { mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { parse } from 'yaml';
import { appServer } from '../tools/app-server.mjs';
import { createLamp } from './lamp.mjs';
import { proxy } from './proxy.mjs';

const { lamps = [] } = parse(readFileSync(process.argv[2] ?? 'commander/lamps.example.yaml', 'utf8')) ?? {};
const dir = process.env.DATA ?? 'commander/data', host = process.env.HOST ?? '127.0.0.1', first = Number(process.env.PORT ?? 8790);
mkdirSync(dir, { recursive: true });
if (new Set(lamps.map((l) => l.id)).size !== lamps.length || !lamps.every((l) => /^[a-z][a-z0-9-]*$/.test(l.id))) throw new Error('every lamp needs its own id: lowercase letters, digits and hyphens');

// shortcut: a port for each lamp, because the app asks for /api from the root; a path for each when the app takes a base address.
lamps.forEach((config, i) => {
  const port = first + 1 + i, open = (handler) => createServer(handler).listen(port, host, () => console.log(`${config.name ?? config.id}: http://${host}:${port}`));
  if (config.driver === 'heliarch') { if (!config.address) throw new Error(`${config.id}: address is missing`); return open(proxy(config.address)); }
  const file = `${dir}/${config.id}.json`;
  let saved;
  try { saved = JSON.parse(readFileSync(file, 'utf8')); } catch (e) { if (e.code !== 'ENOENT') throw new Error(`${file}: ${e.message}`); }
  // Written aside and renamed: a power cut never leaves half a day.
  const lamp = createLamp(config, { saved, save: (p) => { writeFileSync(`${file}.new`, JSON.stringify(p)); renameSync(`${file}.new`, file); } });
  setInterval(lamp.tick, 1000);
  open(appServer(lamp));
});

const files = appServer(null), safe = (x) => String(x).replace(/[&<>"']/g, (c) => `&#${c.charCodeAt()};`);
createServer((req, res) => {
  if (/^\/fonts\/[\w-]+\.woff2$/.test(req.url)) return files(req, res);
  if (req.url !== '/') return res.writeHead(404).end();
  let name = '127.0.0.1';
  try { name = new URL(`http://${req.headers.host}`).hostname; } catch { /* a browser always sends a good one */ }
  res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' }).end(`<!doctype html><html lang="en"><meta name="viewport" content="width=device-width"><title>Heliarch Commander</title>
<style>@font-face{font-family:Archivo;src:url(/fonts/archivo.woff2);font-weight:100 900}body{margin:0 auto;max-width:34rem;padding:2rem 1rem;background:#0b1130;color:#f4eee0;font:1.1rem Archivo,system-ui,sans-serif}a{display:block;margin:.75rem 0;padding:1rem 1.25rem;border-radius:1rem;background:#1b2659;color:inherit;text-decoration:none}a:hover,a:focus-visible{background:#2a3880}small{display:block;color:#b9c3ee}</style>
<h1>Heliarch Commander</h1>${lamps.map((l, i) => `<a href="http://${safe(name)}:${first + 1 + i}/">${safe(l.name ?? l.id)}<small>${safe(l.driver)}</small></a>`).join('')}</html>`);
}).listen(first, host, () => console.log(`Heliarch Commander: http://${host}:${first}`));
