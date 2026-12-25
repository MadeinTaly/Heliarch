// The app served from here, its requests answered by an ESP32 that runs Heliarch. The day stays in the device.
import { request } from 'node:http';
import { appServer } from '../tools/app-server.mjs';

const files = appServer(null), KEEP = ['content-type', 'content-length', 'authorization'];
const pick = (headers) => Object.fromEntries(KEEP.filter((k) => headers[k]).map((k) => [k, headers[k]]));

export const proxy = (address) => (req, res) => {
  const { pathname } = new URL(req.url, 'http://localhost'), api = pathname.startsWith('/api/'), [hostname, port = 80] = address.split(':');
  const fail = (status, error) => (res.headersSent ? res.destroy() : res.writeHead(status, { 'Content-Type': 'application/json' }).end(JSON.stringify({ error })));
  if (!api && pathname !== '/update') return files(req, res);
  // Without this another web page could send commands to the lamp through the browser.
  if (api && req.method === 'POST' && !req.headers['content-type']?.startsWith('application/json')) return fail(415, 'send application/json');
  const up = request({ hostname, port, path: req.url, method: req.method, headers: pick(req.headers), timeout: 15000 }, (r) => { res.writeHead(r.statusCode, pick(r.headers)); r.pipe(res); });
  up.on('timeout', () => up.destroy(new Error('timeout'))).on('error', () => fail(502, 'the lamp does not answer'));
  req.pipe(up);
};
