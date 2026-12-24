// npm run device -- my-device.yaml : the app at http://127.0.0.1:8787 with a pretend device behind it.
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { parse } from 'yaml';
import { check } from '../profile/check.mjs';
import { createDevice } from './device.mjs';

const read = parse(await readFile(process.argv[2] ?? 'profiles/reef-8ch.yaml', 'utf8'));
// A file with only a drawing gets a device to be seen on.
const profile = read.tank && !read.board ? { ...parse(await readFile(new URL('../profiles/reef-simple.yaml', import.meta.url), 'utf8')), ...read } : read, errors = check(profile);
if (errors.length) { console.error(errors.join('\n')); process.exit(1); }
const device = createDevice(profile), port = Number(process.env.PORT ?? 8787);
const TYPES = { svg: 'image/svg+xml', png: 'image/png' }, files = { '/': ['index.html', 'text/html'], '/app.js': ['app.js', 'text/javascript'], '/app.css': ['app.css', 'text/css'] };
createServer(async (req, res) => {
  const { pathname } = new URL(req.url, 'http://localhost'), json = (status, body) => res.writeHead(status, { 'Content-Type': 'application/json' }).end(JSON.stringify(body));
  try {
    if (!pathname.startsWith('/api/')) {
      const file = files[pathname] ?? (/^\/(\w+\/)?[\w-]+\.(svg|png)$/.test(pathname) ? [pathname.slice(1), TYPES[pathname.split('.').pop()]] : /^\/fonts\/[\w-]+\.woff2$/.test(pathname) ? [pathname.slice(1), 'font/woff2'] : /^\/scene\/[\w/-]+\.(js|glb|webp)$/.test(pathname) ? [`..${pathname}`, { js: 'text/javascript', glb: 'model/gltf-binary', webp: 'image/webp' }[pathname.split('.').pop()]] : null);
      if (!file) return json(404, { error: 'not found' });
      return res.writeHead(200, { 'Content-Type': file[1] }).end(await readFile(new URL(`../dist/app/${file[0]}`, import.meta.url)));
    }
    let text = '';
    if (req.method === 'POST') {
      if (!req.headers['content-type']?.startsWith('application/json')) return json(415, { error: 'send application/json' });
      for await (const part of req) if ((text += part).length > 65536) return json(413, { error: 'too large' });
    }
    json(200, device.request(req.method, pathname, text ? JSON.parse(text) : {}));
  } catch (e) { json(e.status ?? 400, { error: e.message, field: e.field }); }
}).listen(port, '127.0.0.1', () => console.log(`http://127.0.0.1:${port}`));
