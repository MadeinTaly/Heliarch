// The types of lamp. Each is one file of drivers/, or of the owner's own folder, and nothing else has to change for it:
// the page, its icon, the languages, the test and the search on the network all read from there.
//   export default ({ call }) => ({
//     label, it, art        shown when adding it: in English, in Italian and as the path of a 24 x 24 icon (the last two optional)
//     channels, every       what the app shows, and the ms between frames, at least
//     frame(values)         from the levels of the day, 0-100 per channel, to what the lamp wants; sends nothing
//     send(address, frame, memory)   memory is an object kept for that lamp
//     test(address)         reads only, says what answered
//     bluetooth, without    for a lamp behind a Bluetooth adapter: the RegExp of its addresses (adapter.mjs), and what it cannot do
//     find: { port, name(address) }   optional, for the search: GET or an equally harmless question
//   })
import { readdirSync } from 'node:fs';
import { request } from 'node:http';
import { resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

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

export const DRIVERS = {};
export async function addFrom(dir, log = console.log) {
  let files = [];
  try { files = readdirSync(dir).filter((f) => f.endsWith('.mjs')).sort(); } catch (e) { if (e.code !== 'ENOENT') throw e; }
  for (const f of files) {
    const id = f.slice(0, -4);
    try {
      if (!/^[a-z][a-z0-9-]*$/.test(id) || id === 'heliarch' || id in DRIVERS) throw new Error('the name of the file is taken, or not lowercase letters, digits and hyphens');
      const d = (await import(pathToFileURL(resolve(dir, f)).href)).default({ call });
      if (typeof d.label !== 'string' || !d.channels?.length || !(d.every >= 200) || ![d.frame, d.send, d.test].every((x) => typeof x === 'function')) throw new Error('it needs label, channels, every (200 ms or more), frame, send and test');
      if (d.art && !/^[a-zA-Z0-9 .,-]+$/.test(d.art)) throw new Error('art is the d of one SVG path');
      DRIVERS[id] = d; log(`driver ${id}: ${d.label}`);
    } catch (e) { log(`driver ${f} not loaded: ${e.message}`); }
  }
}
await addFrom(fileURLToPath(new URL('./drivers/', import.meta.url)), (x) => { if (x.includes('not loaded')) throw new Error(x); });

// An ESP32 with Heliarch needs no driver: its own interface is opened.
export async function esp(address) {
  const s = await call(address, '/api/state');
  if (!s || !('fw' in s)) throw new Error('Something answers, but it is not Heliarch.');
  return s;
}
