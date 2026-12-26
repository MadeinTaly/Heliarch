// Every lamp of the house behind one address: the page that lists them, their app under /lamps/<id>/, and the list itself.
import { randomBytes } from 'node:crypto';
import { mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { BlockList, isIP, isIPv4 } from 'node:net';
import { appServer } from '../tools/app-server.mjs';
import { DRIVERS, esp } from './drivers.mjs';
import { cookie, createAccess, GUEST, refused } from './access.mjs';
import { stop } from './adapter.mjs';
import { createLamp } from './lamp.mjs';
import { proxy } from './proxy.mjs';

const HOME = new BlockList();
for (const [net, bits] of [['10.0.0.0', 8], ['172.16.0.0', 12], ['192.168.0.0', 16], ['169.254.0.0', 16]]) HOME.addSubnet(net, bits);
const PAGE = { '/commander.svg': ['commander.svg', 'image/svg+xml'], '/': ['index.html', 'text/html; charset=utf-8'], '/shell.js': ['shell.js', 'text/javascript'], '/shell.css': ['shell.css', 'text/css'], '/manifest.webmanifest': ['manifest.webmanifest', 'application/manifest+json'], ...Object.fromEntries([180, 192, 512].map((n) => [`/commander-${n}.png`, [`commander-${n}.png`, 'image/png']])) };
const oops = (status, message, args) => Object.assign(new Error(message), { status, args });

export async function createCommander({ dir, access: first, imported = [], hosts = [], home = HOME, now, log = console.log }) {
  const TYPES = [{ id: 'heliarch', label: 'ESP32 with Heliarch', it: 'ESP32 con Heliarch' }, ...Object.entries(DRIVERS).map(([id, { label, it, art, bluetooth }]) => ({ id, label, it, art, bluetooth: Boolean(bluetooth) }))];
  const listFile = `${dir}/_lamps.json`, dayFile = (id) => `${dir}/${id}.json`, lamps = new Map();
  mkdirSync(dir, { recursive: true });
  // Written aside and renamed: a power cut never leaves half a file.
  const write = (file, data) => { writeFileSync(`${file}.new`, JSON.stringify(data, null, 1), { mode: 0o600 }); renameSync(`${file}.new`, file); };
  const read = (file) => { try { return JSON.parse(readFileSync(file, 'utf8')); } catch (e) { if (e.code === 'ENOENT') return undefined; throw new Error(`${file}: ${e.message}`); } };

  const accessFile = `${dir}/_access.json`, access = await createAccess({ store: { read: () => read(accessFile), write: (data) => write(accessFile, data) }, first, log });

  function mount(config) {
    const x = { config, state: 'checking', misses: 0, askedAt: 0 };
    if (config.driver === 'heliarch') x.handler = proxy(config.address);
    else try {
      x.lamp = createLamp(config, { saved: read(dayFile(config.id)), save: (p) => write(dayFile(config.id), p), now, log });
      x.handler = appServer(x.lamp); x.timer = setInterval(x.lamp.tick, 1000); x.lamp.tick();
    } catch (e) { // one lamp with a bad file does not stop the others
      log(`${config.name}: ${e.message}`); x.state = 'failed'; x.error = e.message;
      x.handler = (req, res) => res.writeHead(503, { 'Content-Type': 'application/json' }).end(JSON.stringify({ error: e.message }));
    }
    lamps.set(config.id, x);
  }
  function unmount(id) { const x = lamps.get(id); clearInterval(x.timer); x.lamp?.stop(); lamps.delete(id); }
  const keep = (configs) => write(listFile, { lamps: configs });

  // An ESP32 is asked for its state when someone is looking at the list, not more than every 5 s.
  async function look(x) {
    if (Date.now() - x.askedAt < 5000) return;
    x.askedAt = Date.now();
    try {
      const s = await esp(x.config.address), mode = String(s.mode).toLowerCase();
      x.misses = 0; x.state = s.configured === false ? 'empty' : mode === 'off' ? 'off' : mode === 'manual' || Object.keys(s.manual ?? {}).length ? 'hand' : 'day';
    } catch { if (++x.misses > 1 || x.state === 'checking') x.state = 'offline'; }
  }
  const shown = (x) => ({ id: x.config.id, name: x.config.name, driver: x.config.driver, address: x.config.address, state: x.lamp?.status() ?? x.state, error: x.error });

  const nameOf = (v) => { const name = typeof v === 'string' ? v.trim() : ''; if (!name || name.length > 40) throw oops(400, 'Give it a name of up to 40 characters.'); return name; };
  function addressOf(v, driver, but, trying = false) {
    const whole = typeof v === 'string' ? v.trim() : '', place = DRIVERS[driver]?.bluetooth, parts = place && whole.match(place);
    if (place && !parts) throw oops(400, 'Write usb for the adapter of this computer, or the address of another one, then the tank: usb/405F.');
    if (place && !parts[2] && !trying) throw oops(400, 'Write the tank after the address, for example usb/405F: the test finds it.');
    const address = parts ? [parts[1].toLowerCase(), parts[2]?.toUpperCase()].filter(Boolean).join('/') : whole, [ip, port, more] = (parts ? parts[1] : whole).split(':');
    if (parts && ip.toLowerCase() === 'usb') return free(address, but);
    if (!isIPv4(ip) || more !== undefined || (port !== undefined && !(/^\d{1,5}$/.test(port) && port > 0 && port < 65536))) throw oops(400, 'Write the address as four numbers, for example 192.168.1.50.');
    if (!home.check(ip)) throw oops(400, 'Only addresses of the home network are accepted.');
    return free(address, but);
  }
  function free(address, but) {
    // The same tank through two adapters is still the same lamps.
    const tank = (x) => (DRIVERS[x.driver]?.bluetooth ? x.address.split('/')[1] : undefined), mine = address.split('/')[1];
    if ([...lamps.values()].some((x) => x.config.id !== but && (x.config.address === address || (mine && tank(x.config) === mine)))) throw oops(409, 'Another lamp already has this address.');
    return address;
  }
  const typeOf = (v) => { if (!TYPES.some((x) => x.id === v)) throw oops(400, 'Choose the type of lamp.'); return v; };
  const configs = () => [...lamps.values()].map((x) => x.config);
  const find = (id) => lamps.get(id) ?? (() => { throw oops(404, 'This lamp is no longer in the list.'); })();

  const api = {
    'GET lamps': (_, __, req) => { for (const x of lamps.values()) if (x.config.driver === 'heliarch') look(x); return { types: TYPES, lamps: [...lamps.values()].map(shown), access: access.access, protected: access.protected, owner: access.owner(req) }; },
    'POST lamps': ({ name, driver, address }) => {
      const config = { id: `l${randomBytes(4).toString('hex')}`, name: nameOf(name), driver: typeOf(driver), address: addressOf(address, driver) };
      keep([...configs(), config]); mount(config);
      return { id: config.id };
    },
    'PUT lamps': ({ name, address }, id) => {
      const x = find(id), next = { ...x.config, name: nameOf(name), address: address === x.config.address ? address : addressOf(address, x.config.driver, id) }, moved = next.address !== x.config.address;
      keep(configs().map((c) => (c.id === id ? next : c)));
      // Restarted only for a new address: a new name must not lose the levels set by hand.
      if (moved) { const order = configs().map((c) => (c.id === id ? next : c)); unmount(id); mount(next); const all = new Map(lamps); lamps.clear(); for (const c of order) lamps.set(c.id, all.get(c.id)); } else Object.assign(x.config, next);
      return { ok: true };
    },
    'DELETE lamps': (_, id) => { find(id); keep(configs().filter((c) => c.id !== id)); unmount(id); rmSync(dayFile(id), { force: true }); return { ok: true }; },
    // Reads only. A lamp already in the list is not disturbed by a second connection.
    'POST test': async ({ driver, address: typed }) => {
      const address = typeof typed === 'string' ? typed.trim().replace(/^usb/i, 'usb').replace(/\/\w+$/, (tank) => tank.toUpperCase()) : '';
      const known = [...lamps.values()].find((x) => x.lamp && x.config.address === address && x.config.driver === driver);
      if (known) { if (known.lamp.status() === 'offline') throw oops(502, 'It does not answer.'); return { found: known.config.name }; }
      typeOf(driver); const at = addressOf(address, driver, [...lamps.values()].find((x) => x.config.address === address)?.config.id, true);
      try {
        if (driver !== 'heliarch') return { found: await DRIVERS[driver].test(at) };
        const s = await esp(at);
        return s.configured === false ? { found: `Heliarch ${s.fw}`, warning: 'It has no configuration yet.' } : { found: `Heliarch ${s.fw}` };
      } catch (e) { // a whole sentence comes from the driver, the rest from the network
        throw oops(502, !e.code && /^[A-Z].*\.$/.test(e.message) ? e.message : 'It does not answer.', e.args);
      }
    }
  };

  // A page of another site could have its own name point here (DNS rebinding): only names of a home network are served.
  function known(host) {
    let name; try { name = new URL(`http://${host}`).hostname; } catch { return false; }
    return Boolean(isIP(name.replace(/^\[|\]$/g, ''))) || !name.includes('.') || /\.(local|lan|home\.arpa)$/.test(name) || hosts.includes(name);
  }
  const from = (req) => req.socket.remoteAddress ?? '';
  async function bodyOf(req) {
    let text = '', body; for await (const part of req) if ((text += part).length > 4096) throw oops(413, 'too large');
    try { body = text ? JSON.parse(text) : {}; } catch { throw oops(400, 'not JSON'); }
    return body && typeof body === 'object' ? body : {};
  }
  async function handler(req, res) {
    res.setHeader('X-Frame-Options', 'SAMEORIGIN'); res.setHeader('X-Content-Type-Options', 'nosniff');
    const json = (status, body) => res.writeHead(status, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' }).end(JSON.stringify(body));
    try {
      if (!known(req.headers.host)) throw oops(403, 'unknown host name: add it to HOSTS');
      const { pathname } = new URL(req.url, 'http://localhost'), [, id, rest] = pathname.match(/^\/lamps\/([a-z][a-z0-9-]*)(\/.*)?$/) ?? [];
      if (!['GET', 'HEAD'].includes(req.method)) {
        const { origin } = req.headers;
        if (origin && (origin === 'null' || new URL(origin).host !== req.headers.host)) throw oops(403, 'request from another site');
        if (rest !== '/update' && !req.headers['content-type']?.startsWith('application/json')) throw oops(415, 'send application/json');
      }
      if (id) {
        const x = find(id);
        if (!rest) return res.writeHead(302, { Location: `/lamps/${id}/` }).end(); // the app asks for everything relative to its folder
        req.url = req.url.slice(`/lamps/${id}`.length);
        if (['GET', 'HEAD'].includes(req.method)) return await x.handler(req, res);
        const path = req.url.split('?')[0];
        if (access.owner(req)) return await x.handler(req, res);
        // A password typed for the lamp goes to the lamp. That of Commander is asked at /api/login, which `door` in the refusal names.
        if (path === '/api/login' && !x.lamp) return await x.handler(req, res);
        if (access.access !== 'light' || !Object.hasOwn(GUEST, path)) throw refused();
        const body = GUEST[path](await bodyOf(req), x.lamp?.outputs);
        if (x.lamp) return json(200, x.lamp.request('POST', path, body));
        req.url = path; // an ESP32 would believe the query before the body
        return await x.handler(req, res, Buffer.from(JSON.stringify(body)));
      }
      if (pathname === '/api/login' && req.method === 'POST') { const token = await access.enter((await bodyOf(req)).password, from(req)); res.setHeader('Set-Cookie', cookie(token)); return json(200, { ok: true }); }
      if (pathname === '/api/logout' && req.method === 'POST') { res.setHeader('Set-Cookie', cookie()); return json(200, { ok: true }); }
      if (pathname === '/api/access' && req.method === 'PUT') { const token = await access.change(await bodyOf(req), from(req)); if (token) res.setHeader('Set-Cookie', cookie(token)); return json(200, { ok: true }); }
      const [, what, which] = pathname.match(/^\/api\/(lamps|test)(?:\/([a-z][a-z0-9-]*))?$/) ?? [], route = api[`${req.method} ${what}`];
      if (route) {
        if (req.method !== 'GET' && !access.owner(req)) throw refused();
        return json(200, await route(await bodyOf(req), which, req));
      }
      if (req.method === 'GET' && PAGE[pathname]) return res.writeHead(200, { 'Content-Type': PAGE[pathname][1] }).end(await readFile(new URL(`../dist/commander/${PAGE[pathname][0]}`, import.meta.url)));
      if (req.method === 'GET' && /^\/(fonts\/[\w-]+\.woff2|[\w-]+\.(svg|png))$/.test(pathname)) return await appServer(null)(req, res);
      throw oops(404, 'not found');
    } catch (e) { if (res.headersSent) res.destroy(); else json(e.status ?? 500, { error: e.message, args: e.args, whose: e.whose, door: e.whose && '/api/login' }); }
  }

  const list = read(listFile);
  if (!list) {
    for (const l of imported) if (!/^[a-z][a-z0-9-]*$/.test(l.id ?? '') || !l.address || !TYPES.some((x) => x.id === l.driver)) throw new Error(`${l.id ?? 'a lamp'}: needs an id in lowercase letters, a known driver and an address`);
    if (new Set(imported.map((l) => l.id)).size !== imported.length) throw new Error('two lamps have the same id');
    if (imported.length) keep(imported.map((l) => ({ name: l.id, ...l })));
  } else if (imported.length) log(`the lamps are in ${listFile}: the YAML file was imported once and is not read again`);
  for (const l of list?.lamps ?? imported.map((l) => ({ name: l.id, ...l }))) mount(l);
  return { handler, close: () => { stop(); for (const id of [...lamps.keys()]) unmount(id); } };
}
