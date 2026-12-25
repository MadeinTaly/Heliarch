// npm run discover [-- 192.168.1.0/24] : lamps of the home network that Commander can open. It only reads.
import { connect, isIPv4 } from 'node:net';
import { networkInterfaces } from 'node:os';
import { pathToFileURL } from 'node:url';
import { call, DRIVERS, esp } from './drivers.mjs';

const answers = (host, port, ms = 700) => new Promise((ok) => { const s = connect({ host, port }), end = (v) => { s.destroy(); ok(v); }; s.setTimeout(ms, () => end(false)).on('connect', () => end(true)).on('error', () => end(false)); });
// Every driver says how it is recognised (`find`). A device that is none of these is left alone.
// `ports` lets the tests use others.
export async function identify(host, ports = {}) {
  const kinds = [['heliarch', { port: 80, name: async (a) => { await esp(a); return (await call(a, '/api/profile').catch(() => null))?.profile?.name ?? 'Heliarch'; } }], ...Object.entries(DRIVERS).filter(([, d]) => d.find).map(([id, d]) => [id, d.find])];
  let web = null;
  for (const port of new Set(kinds.map(([, f]) => f.port))) {
    const real = ports[port] ?? port, address = real === 80 ? host : `${host}:${real}`;
    if (!await answers(host, real)) continue;
    for (const [driver, f] of kinds) if (f.port === port) { const name = await f.name(address).catch(() => null); if (name) return { address: port === 80 ? address : ports[port] ? address : host, driver, name }; }
    if (port === 80) web = { address, driver: null, name: 'something with a web page' };
  }
  return web;
}
export function hostsOf(range) {
  const [ip, bits = '32'] = range.split('/'), n = Number(bits);
  if (!isIPv4(ip) || !(n >= 22 && n <= 32)) throw new Error('give a range such as 192.168.1.0/24, not wider than /22');
  const size = 2 ** (32 - n), first = Math.floor(ip.split('.').reduce((a, b) => a * 256 + Number(b), 0) / size) * size;
  return Array.from({ length: size }, (_, i) => first + i).filter((_, i) => size < 4 || (i > 0 && i < size - 1)).map((v) => [24, 16, 8, 0].map((s) => Math.floor(v / 2 ** s) % 256).join('.'));
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  const mine = Object.values(networkInterfaces()).flat().find((a) => a.family === 'IPv4' && !a.internal), range = process.argv[2] ?? (mine && `${mine.address}/24`);
  if (!range) throw new Error('no network found: give the range, for example 192.168.1.0/24');
  console.log(`Looking in ${range}, reading only.`);
  const hosts = hostsOf(range), found = [];
  await Promise.all(Array.from({ length: 24 }, async () => { for (let h; (h = hosts.shift());) { const x = await identify(h); if (x) found.push(x); } }));
  for (const x of found.filter((f) => f.driver)) console.log(`${x.address.padEnd(16)} ${x.driver.padEnd(9)} ${x.name}`);
  const rest = found.filter((f) => !f.driver);
  if (rest.length) console.log(`Not recognised, with a web page: ${rest.map((x) => x.address).join(', ')}`);
  if (!found.length) console.log('Nothing found.');
}
