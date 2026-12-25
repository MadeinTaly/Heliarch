// How to talk to lamps that keep their own firmware. A driver turns the levels of the day (0-100 per channel) into one frame.
//   channels: what the app shows, the ids are those of `frame`   every: ms between frames, at least
//   send(address, frame, memory): memory is an object kept for that lamp   test(address): reads only, says what answered
import { readdirSync } from 'node:fs';
import { request } from 'node:http';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { probe as probeKessil, send as sendKessil } from './ap700.mjs';

export function call(address, path, body, options = {}) {
  const [hostname, port = 80] = address.split(':'), text = body && JSON.stringify(body);
  return new Promise((done, fail) => {
    const headers = { Connection: 'close', ...(text && { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(text) }) };
    const req = request({ hostname, port, path, method: text ? 'POST' : 'GET', timeout: 5000, ...options, headers }, (res) => {
      let got = '';
      res.setEncoding('utf8').on('data', (d) => { if ((got += d).length > 262144) req.destroy(new Error('answer too long')); }).on('error', fail).on('end', () => {
        if (res.statusCode >= 300) return fail(new Error(`HTTP ${res.statusCode}`));
        try { done(JSON.parse(got)); } catch { done(null); }
      });
    });
    req.on('timeout', () => req.destroy(new Error('timeout'))).on('error', fail).end(text);
  });
}
const fail = (message) => { throw new Error(message); };
const white = { color: 'cold white', name: 'White' }, blue = { color: 'royal blue', name: 'Blue' }, share = (x) => Math.round(x * 2.55);
async function wled(address, adjustable) {
  const { brand, name, ver, leds } = await call(address, '/json/info') ?? {};
  if (brand !== 'WLED') fail('Something answers, but it is not WLED.');
  if (Boolean(leds?.cct) !== adjustable) fail(adjustable ? 'This WLED has no adjustable white: choose the colour strip.' : 'This WLED has an adjustable white: choose that type.');
  return `${name ?? 'WLED'} ${ver ?? ''}`.trim();
}

export const DRIVERS = {
  // Brightness is the sum of the two, cct their ratio (0 warm, 255 blue).
  wled: {
    label: 'WLED, adjustable white', channels: [white, blue], every: 1000,
    frame({ white, blue }) {
      const total = white + blue, bri = share(Math.min(100, total));
      return { on: bri > 0, bri, transition: 10, seg: [{ id: 0, fx: 0, cct: total ? Math.round(blue / total * 255) : 0, col: [[0, 0, 0, 255]] }] };
    },
    send: (address, frame) => call(address, '/json/state', frame), test: (address) => wled(address, true)
  },
  // Brightness is the strongest of the three, so that dim colours keep their shade.
  'wled-rgb': {
    label: 'WLED, colour strip', channels: [{ color: 'red', name: 'Red' }, { color: 'green', name: 'Green' }, { color: 'blue', name: 'Blue' }], every: 1000,
    frame({ red, green, blue }) {
      const top = Math.max(red, green, blue), bri = share(top);
      return { on: bri > 0, bri, transition: 10, seg: [{ id: 0, fx: 0, col: [[red, green, blue].map((v) => (top ? Math.round(v / top * 255) : 0))] }] };
    },
    send: (address, frame) => call(address, '/json/state', frame), test: (address) => wled(address, false)
  },
  // Xaqua with its original firmware: one connection at a time, not in bursts, and answers that are not valid HTTP.
  xaqua: {
    label: 'Xaqua, original firmware', channels: [{ color: 'amber', name: 'Amber' }, blue, { color: '10000K', name: 'White' }], every: 5000,
    frame: ({ amber, blue, white }) => ({ token: '1234', cs: { Amber: Math.round(amber), Blue: Math.round(blue), White: Math.round(white), Power: 100 } }),
    send: (address, frame) => call(address, '/SetColorSchema/', frame, { insecureHTTPParser: true }),
    async test(address) {
      const { GetLampInfoResult: lamp } = await call(address, '/GetLampInfo/', { token: '1234' }, { insecureHTTPParser: true }) ?? {};
      return lamp ? `${lamp.Name || 'Xaqua'} ${lamp.FW_rev ?? ''}`.trim() : fail('Something answers, but it is not a Xaqua lamp.');
    }
  },
  // Brightness is the sum of the two, the colour goes from the whitest to the deepest of its blues.
  kessil: {
    label: 'Kessil AP700 (experimental)', channels: [{ color: '15000K', name: 'White' }, blue], every: 2000,
    frame({ white, blue }) { const total = white + blue; return { percent: Math.round(Math.min(100, total) * 10) / 10, blue: total ? Math.round(blue / total * 1000) / 1000 : 0 }; },
    send: sendKessil, test: async (address) => { await probeKessil(address); return 'AP700'; }
  }
};

// Drivers of your own: every .mjs file of the folder, named after its type. See skills/heliarch-driver.
//   export default ({ call }) => ({ label, channels, every, frame, send, test })
export async function addFrom(dir, log = console.log) {
  let files = [];
  try { files = readdirSync(dir).filter((f) => f.endsWith('.mjs')); } catch (e) { if (e.code !== 'ENOENT') throw e; }
  for (const f of files) {
    const id = f.slice(0, -4);
    try {
      if (!/^[a-z][a-z0-9-]*$/.test(id) || id === 'heliarch' || id in DRIVERS) throw new Error('the name of the file is taken, or not lowercase letters, digits and hyphens');
      const d = (await import(pathToFileURL(resolve(dir, f)).href)).default({ call });
      if (typeof d.label !== 'string' || !d.channels?.length || !(d.every >= 200) || ![d.frame, d.send, d.test].every((x) => typeof x === 'function')) throw new Error('it needs label, channels, every (200 ms or more), frame, send and test');
      DRIVERS[id] = d; log(`driver ${id}: ${d.label}`);
    } catch (e) { log(`driver ${f} not loaded: ${e.message}`); }
  }
}

// An ESP32 with Heliarch needs no driver: its own interface is opened.
export async function esp(address) {
  const s = await call(address, '/api/state');
  if (!s || !('fw' in s)) fail('Something answers, but it is not Heliarch.');
  return s;
}
