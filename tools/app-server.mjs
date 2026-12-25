// The HTTP side of a device: the app from dist/app, and the contract (SPEC.md, section 5) answered by `device.request`.
import { readFile } from 'node:fs/promises';

const TYPES = { svg: 'image/svg+xml', png: 'image/png' }, files = { '/': ['index.html', 'text/html'], '/app.js': ['app.js', 'text/javascript'], '/app.css': ['app.css', 'text/css'] };
export const appServer = (device) => async (req, res) => {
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
};
