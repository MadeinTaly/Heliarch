// npm run bluetooth : lends the Bluetooth adapter of this computer to Commander, from here or from another computer of the house.
// Commander starts it by itself for a lamp whose address begins with `usb`. It is a process of its own: a radio that crashes takes only itself away.
// Like Commander it has no login, and answers only to the home network. It can do two things: say which tanks are around, and hold a light.
import { createServer } from 'node:http';
import { isIP } from 'node:net';
import { pathToFileURL } from 'node:url';
import { createMobius, PIPES, SERVICE } from './mobius.mjs';

const oops = (message, ...args) => Object.assign(new Error(message), { args }), plain = (uuid) => uuid.replaceAll('-', '').toLowerCase();
const within = (ms, job, message) => { let timer; return Promise.race([job, new Promise((_, no) => { timer = setTimeout(() => no(oops(message)), ms); })]).finally(() => clearTimeout(timer)); };

// The radio that mobius.mjs asks for, made of noble. `load` lets the tests put a pretend one.
export function adapter({ load = async () => (await import('@stoprocent/noble')).default, listen = 6000, pause = (ms) => new Promise((ok) => setTimeout(ok, ms)) } = {}) {
  let noble; const seen = new Map();
  async function ready() {
    if (!noble) {
      try { noble = await load(); } catch { throw oops('Bluetooth is not installed on that computer: npm install @stoprocent/noble.'); }
      noble.on('discover', (p) => seen.set(p.id, p));
    }
    try { await noble.waitForPoweredOnAsync(5000); } catch { throw oops('No Bluetooth adapter answers on that computer.'); }
  }
  return {
    async search() {
      await ready(); seen.clear();
      await within(5000, noble.startScanningAsync([], true), 'The Bluetooth adapter does not work.');
      try { await pause(listen); } finally { await within(5000, noble.stopScanningAsync(), 'The Bluetooth adapter does not work.'); }
      return [...seen.values()].filter((p) => p.advertisement?.localName === 'MOBIUS' || p.advertisement?.serviceUuids?.some((u) => plain(u) === SERVICE)).map((p) => ({ id: p.id, data: p.advertisement.manufacturerData, rssi: p.rssi }));
    },
    async open(id) {
      await ready();
      const p = seen.get(id), whole = [], waiting = []; let coming = [];
      if (!p) throw oops('No Radion of this tank in range. Is the Mobius app open?');
      const close = async () => { for (const w of waiting.splice(0)) w(null); 
        // An attempt still open must be cancelled: disconnecting does not end it, and the adapter would wait for that lamp for ever.
        if (p.state === 'connecting') p.cancelConnect(); else if (p.state === 'connected') await within(5000, p.disconnectAsync(), 'The lamp does not answer.').catch(() => {}); };
      try {
        await within(12000, p.connectAsync(), 'The lamp does not answer.');
        const { characteristics } = await within(10000, p.discoverSomeServicesAndCharacteristicsAsync([SERVICE], Object.values(PIPES)), 'The lamp does not answer.');
        const pipe = Object.fromEntries(Object.entries(PIPES).map(([k, uuid]) => [k, characteristics.find((c) => plain(c.uuid) === uuid)]));
        if (Object.values(pipe).some((c) => !c)) throw oops('Something answers, but it is not a Radion.');
        pipe.part.on('data', (b) => { coming.push(b); if (coming.length > 200) coming = []; });
        pipe.end.on('data', (b) => { const m = Buffer.concat([...coming, b]); coming = []; const w = waiting.shift(); if (w) w(m); else if (whole.push(m) > 16) whole.shift(); });
        for (const c of [pipe.part, pipe.end]) await within(5000, c.subscribeAsync(), 'The lamp does not answer.');
        return {
          piece: Math.max(20, (p.mtu ?? 23) - 3), up: () => p.state === 'connected', close,
          write: (b, last) => within(5000, (last ? pipe.last : pipe.more).writeAsync(b, true), 'The lamp does not answer.'),
          read: (ms) => (whole.length ? Promise.resolve(whole.shift()) : p.state !== 'connected' ? Promise.resolve(null) : new Promise((ok) => {
            const done = (m) => { clearTimeout(timer); const i = waiting.indexOf(done); if (i >= 0) waiting.splice(i, 1); ok(m); }, timer = setTimeout(() => done(null), ms); waiting.push(done);
          }))
        };
      } catch (e) { await close(); throw e; }
    }
  };
}

const HOME = /^(::ffff:)?(127\.|10\.|192\.168\.|169\.254\.|172\.(1[6-9]|2\d|3[01])\.)|^::1$/;
export function bridge(radio, { log = console.log, key = process.env.BLUETOOTH_KEY } = {}) {
  const lamps = createMobius(radio);
  const jobs = {
    'GET /v1/info': () => ({ bluetooth: 'heliarch', devices: ['ecotech-radion'] }),
    'POST /v1/look': async () => ({ tanks: await lamps.look() }),
    'POST /v1/show': ({ tank, levels, seconds }) => {
      if (!/^[0-9A-F]{4}$/.test(tank ?? '') || !Number.isInteger(seconds) || seconds < 60 || seconds > 10800 || !levels || typeof levels !== 'object' || Object.entries(levels).some(([c, v]) => !/^[1-9]\d$/.test(c) || !(v >= 0 && v <= 1000))) throw oops('This is not a command for a lamp.');
      return lamps.show(tank, levels, seconds);
    }
  };
  return async (req, res) => {
    const say = (status, body) => res.writeHead(status, { 'Content-Type': 'application/json' }).end(JSON.stringify(body));
    try {
      const job = jobs[`${req.method} ${req.url}`];
      // No page of a browser has business here: not from another site, nor through a name that points at this computer.
      const host = (req.headers.host ?? '').replace(/:\d+$/, '').replace(/^\[|\]$/g, '');
      if (!HOME.test(req.socket.remoteAddress ?? '') || req.headers.origin || !(isIP(host) || host === 'localhost')) return say(403, { error: 'not from here' });
      if (!job) return say(404, { error: 'not found' });
      let text = ''; for await (const b of req) if ((text += b).length > 4096) return say(413, { error: 'too long' });
      const { key: given, ...body } = text ? JSON.parse(text) : {};
      if (key && req.method === 'POST' && given !== key) throw oops('The key of the Bluetooth adapter is not the right one.');
      say(200, await job(body));
    } catch (e) { if (!e.args) log(`bluetooth: ${e.message}`); say(200, { error: e.args ? e.message : 'The Bluetooth adapter does not work.', args: e.args ?? [] }); }
  };
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  const { BLUETOOTH_HOST: host = '0.0.0.0', BLUETOOTH_PORT: port = '8791' } = process.env, server = createServer(bridge(adapter()));
  server.listen(Number(port), host, () => { if (process.send) process.send(server.address().port); else console.log(`Bluetooth adapter for Heliarch Commander: port ${server.address().port}. In Commander give the address of this computer.`); });
  process.on('disconnect', () => process.exit()); // Commander has gone
}
