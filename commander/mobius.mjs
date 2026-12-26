// How an EcoTech Radion is spoken to over Bluetooth: the same messages as firmware/heliarch/mobius.h, for an adapter of this computer.
// Protocol worked out by github.com/denov/home-assistant-ecotech-mobius (AGPL-3.0-or-later), from its docs/01 and docs/02.
const ASK = 0xDE, ANSWER = 0xDF, GET = 23, SET = 24, KIND = 8, STATE = 104, GROUPS = 108, SCENE = 407, CHANNELS = 901, LIGHT = 1, OVERRIDE = 1, BRIGHTNESS = 1;
export const SERVICE = '01ff0100ba5ef4ee5ca1eb1e5e4b1ce0', PIPES = { more: '01ff0103ba5ef4ee5ca1eb1e5e4b1ce0', last: '01ff0104ba5ef4ee5ca1eb1e5e4b1ce0', part: '01ff0101ba5ef4ee5ca1eb1e5e4b1ce0', end: '01ff0102ba5ef4ee5ca1eb1e5e4b1ce0' };
const LIMIT = 45000; // for one command, whatever happens: Commander waits 60 s, and the other tanks wait for this one
const LET_GO = 8000; // then the connection is closed: a lamp takes one at a time, and the Mobius app may want it
const u16 = (...v) => { const b = Buffer.alloc(v.length * 2); v.forEach((x, i) => b.writeUInt16LE(x, i * 2)); return b; };
const crc16 = (b) => { let crc = 0xFFFF; for (const x of b) { crc ^= x << 8; for (let i = 0; i < 8; i++) crc = (crc & 0x8000 ? (crc << 1) ^ 0x1021 : crc << 1) & 0xFFFF; } return crc; };

// to: the group of devices that must obey, 0 = only the one connected.
export function encode(op, id, payload, to = 0, side = ASK) {
  const body = Buffer.concat([Buffer.from([side, op]), u16(id), Buffer.from([to << 2, 0]), u16(payload.length), payload]);
  return Buffer.concat([Buffer.from([2]), body, u16(crc16(body))]);
}
export function decode(b) {
  if (b.length < 11 || b[0] !== 2) return null;
  const n = b.readUInt16LE(7);
  if (b.length < 11 + n || b.readUInt16LE(9 + n) !== crc16(b.subarray(1, 9 + n))) return null;
  return { side: b[1], op: b[2], id: b.readUInt16LE(3), payload: b.subarray(9, 9 + n) };
}
// The elements of one attribute in the answer to GET; empty when it is not there.
export function find(p, attr) {
  const out = [];
  for (let at = 1; at + 5 <= p.length;) { const end = at + 5 + p[at + 3] * p[at + 4]; if (end > p.length) return Buffer.alloc(0); if (p.readUInt16LE(at) === attr) out.push(p.subarray(at + 5, end)); at = end; }
  return Buffer.concat(out);
}
// Lights have a group of their own, 32 to 63; without it, that of the whole tank, where pumps ignore a program for lights.
export function groupOf(bits) {
  const first = (from, to) => { for (let g = from; g < to; g++) if ((bits[(g - 1) >> 3] ?? 0) >> ((g - 1) % 8) & 1) return g; return 0; };
  return first(32, 64) || first(2, 32);
}
export function readAdvert(b) {
  const n = b?.length ?? 0;
  if (![16, 18, 19, 25, 28].includes(n) || ![1, 2].includes(b[0]) || ([16, 19].includes(n) && b[0] !== 1)) return null;
  return { model: b.readUInt16LE(2), tank: b.readUInt16LE(n === 19 ? 12 : 9).toString(16).toUpperCase().padStart(4, '0') };
}
// A light ignores a program that does not name all its channels, in its order.
export const program = (channels, levels, seconds) => Buffer.concat([u16(SCENE), Buffer.from([0, 1, 24 + 3 * channels.length, LIGHT, 0, 0, 0]), u16(1, seconds), Buffer.alloc(16),
  ...[...channels].map((c) => Buffer.concat([Buffer.from([c]), u16(c === BRIGHTNESS ? 1000 : Math.max(0, Math.min(1000, Math.round(levels[c] ?? 0))))]))]);

const oops = (message, ...args) => Object.assign(new Error(message), { args });

// radio: search() -> [{ id, data, rssi }], open(id) -> { piece, up(), write(bytes, last), read(ms) -> bytes or null, close() }
export function createMobius(radio, { pause = (ms) => new Promise((ok) => setTimeout(ok, ms)), now = Date.now } = {}) {
  const known = new Map(), pumps = new Set(); let link = null, idle, until = Infinity, queue = Promise.resolve();
  const inTurn = (job) => { const next = queue.then(job, job); queue = next.catch(() => {}); return next; }; // one adapter, one thing at a time
  const letGo = async () => { clearTimeout(idle); const l = link; link = null; await l?.close(); };

  async function ask(l, op, payload, to) {
    const id = l.next = (l.next ?? 0) % 60000 + 1, b = encode(op, id, payload, to);
    for (let attempt = 0; attempt < 2 && now() < until; attempt++) {
      for (let i = 0; i < b.length; i += l.piece) await l.write(b.subarray(i, i + l.piece), i + l.piece >= b.length);
      for (let got; (got = await l.read(5000));) { const f = decode(got); if (f?.side === ANSWER && f.op === op && f.id === id) { if (f.payload[0] !== 0) throw oops('The lamp refuses the command.'); return f.payload; } }
    }
    throw oops('The lamp does not answer.');
  }
  async function get(l, attr, count = 1) { const v = find(await ask(l, GET, Buffer.concat([u16(attr), Buffer.from([0, count])])), attr); if (!v.length) throw oops('The lamp does not answer.'); return v; }
  async function around() {
    const seen = (await radio.search()).map((d) => ({ ...d, ...readAdvert(d.data) })).filter((d) => d.tank);
    return seen.sort((a, b) => b.rssi - a.rssi);
  }
  async function connect(tank) {
    if (link?.up() && link.tank === tank) return link;
    await letGo();
    const list = known.has(tank) ? [known.get(tank)] : (await around()).filter((d) => d.tank === tank && !pumps.has(d.id));
    let why = oops('No Radion of this tank in range. Is the Mobius app open?');
    for (const d of list) {
      if (now() >= until) break;
      let l;
      try {
        l = await radio.open(d.id);
        if ((await get(l, KIND))[0] !== LIGHT) { pumps.add(d.id); await l.close(); continue; }
        l.group = groupOf(await get(l, GROUPS)); l.channels = await get(l, CHANNELS, 0xFF);
        if (!l.group) throw oops('This lamp is not in a tank of the Mobius app.');
        known.set(tank, d); return link = Object.assign(l, { tank, fresh: true });
      } catch (e) { why = e.args ? e : oops('The Radion does not accept the connection. Is the Mobius app open?'); await l?.close().catch(() => {}); }
    }
    known.delete(tank); if (!list.length) pumps.clear();
    throw why;
  }
  return {
    // Reads only: the tanks around.
    look: () => inTurn(async () => { await letGo(); return [...new Set((await around()).map((d) => d.tank))]; }),
    // Holds these levels, { channel: tenths of a percent }, for `seconds`: then the lamps go back to their own schedule by themselves.
    show: (tank, levels, seconds) => inTurn(async () => {
      clearTimeout(idle); until = now() + LIMIT;
      try {
        const l = await connect(tank);
        await ask(l, SET, program(l.channels, levels, seconds), l.group);
        if (l.fresh) { await pause(1000); if ((await get(l, STATE))[0] !== OVERRIDE) throw oops('The lamp accepts the command but keeps its own schedule.'); l.fresh = false; }
        idle = setTimeout(() => inTurn(letGo), LET_GO); idle.unref?.();
        return { channels: [...l.channels] };
      } catch (e) { await letGo().catch(() => {}); known.delete(tank); throw e; }
    }),
    close: () => inTurn(letGo)
  };
}
