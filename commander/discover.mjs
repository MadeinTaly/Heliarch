// npm run discover [-- 192.168.1.0/24] : lamps of the home network that Commander can open. It only reads.
import { connect, isIPv4 } from 'node:net';
import { networkInterfaces } from 'node:os';
import { pathToFileURL } from 'node:url';
import { probe } from './ap700.mjs';
import { call } from './drivers.mjs';

const answers = (host, port, ms = 700) => new Promise((ok) => { const s = connect({ host, port }), end = (v) => { s.destroy(); ok(v); }; s.setTimeout(ms, () => end(false)).on('connect', () => end(true)).on('error', () => end(false)); });
const got = (address, path) => call(address, path, undefined, { timeout: 2000 }).catch(() => null);

// Asks with GET only: a device that is none of these is left alone. A Xaqua with its original firmware answers to POST only,
// so it is not looked for: it shows as unknown, and its test in Commander tells.
export async function identify(host, web = 80, kessil = 8899) {
  if (await answers(host, web)) {
    const address = web === 80 ? host : `${host}:${web}`, info = await got(address, '/json/info');
    if (info?.brand === 'WLED') return { address, driver: info.leds?.cct ? 'wled' : 'wled-rgb', name: info.name ?? 'WLED' };
    const state = await got(address, '/api/state');
    if (state && 'fw' in state && 'mode' in state) return { address, driver: 'heliarch', name: (await got(address, '/api/profile'))?.profile?.name ?? 'Heliarch' };
    return { address, driver: null, name: 'something with a web page' };
  }
  const address = kessil === 8899 ? host : `${host}:${kessil}`;
  if (await answers(host, kessil) && await probe(address).then(() => true, () => false)) return { address, driver: 'kessil', name: 'Kessil AP700' };
  return null;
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
