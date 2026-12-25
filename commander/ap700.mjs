// Drives a Kessil AP700 aquarium lamp over the home network. Experimental: never tried on a real lamp.
//   frame: A9 LEN 01 00 CMD ARGS... CHECKSUM 5C, where LEN through CHECKSUM add up to a multiple of 256
import { connect } from 'node:net';
import { setTimeout as sleep } from 'node:timers/promises';

const PORT = 8899, ANSWER = 3000, GAP = 100, TRIES = 5, ROWS = 27, CHANNELS = 12, MAX = 4095;
const POWER = 0x27, STATUS = 0x29, ROW = 0x03, LIGHT = 0x01;

function frameOf(cmd, ...args) {
  const body = [args.length + 4, 1, 0, cmd, ...args];
  return Buffer.from([0xA9, ...body, -body.reduce((a, b) => a + b) & 255, 0x5C]);
}

export function readFrames(buffer) {
  const frames = [];
  let wait = -1; // first start byte whose frame has not fully arrived
  for (let i = buffer.indexOf(0xA9); i >= 0; i = buffer.indexOf(0xA9, i + 1)) {
    const len = buffer[i + 1], end = i + len + 3;
    // rubbish with a large LEN must not hide a complete frame behind it
    if (len === undefined || end > buffer.length) { if (wait < 0) wait = i; continue; }
    if (len < 4 || buffer[end - 1] !== 0x5C || buffer.subarray(i + 1, end - 1).reduce((a, b) => a + b) & 255) continue;
    frames.push(buffer.subarray(i, end));
    wait = -1; i = end - 1;
  }
  return { frames, rest: buffer.subarray(wait < 0 ? buffer.length : wait) };
}

const clamp = (x, max) => Math.min(max, Math.max(0, x));

export function levels(rows, percent, blue) {
  const p = clamp(percent, 100), at = (1 - clamp(blue, 1)) * 8, deeper = Math.floor(at), mix = at - deeper;
  if (p === 0) return { values: Array(CHANNELS).fill(1), intensity: 0 };
  const one = (group, c) => {
    const [full, half, low] = [0, 1, 2].map((k) => rows[group * 3 + k][c]);
    return Math.trunc(p <= 50 ? low + (half - low) * p / 50 : half + (full - half) * (p - 50) / 50);
  };
  const values = Array.from({ length: CHANNELS }, (_, c) => {
    const a = one(deeper, c);
    return mix ? Math.trunc(a + (one(deeper + 1, c) - a) * mix) : a;
  });
  return { values, intensity: Math.ceil(p) };
}

export function lightFrame({ values, intensity }) {
  if (values.length !== CHANNELS || !values.every((v) => Number.isInteger(v) && v >= 0 && v <= MAX)) throw new Error(`AP700: not ${CHANNELS} values in 0..${MAX}: ${values}`);
  return frameOf(LIGHT, ...values.flatMap((v) => [v & 255, v >> 8]), 0, 0, 0, 0, 0, intensity);
}

// One connection, one request at a time.
function open(address) {
  const [host, port = PORT] = address.split(':'), socket = connect({ host, port: Number(port) });
  let buffer = Buffer.alloc(0), failed, waiting;
  const fail = (message) => { failed ??= new Error(`AP700 ${address}: ${message}`); waiting?.fail(failed); };
  socket.on('error', (e) => fail(e.message)).on('close', () => fail('connection closed'));
  socket.on('data', (data) => {
    const { frames, rest } = readFrames(Buffer.concat([buffer, data]));
    buffer = rest;
    for (const f of frames) if (waiting?.accept(f)) waiting.done(f);
  });
  let first = true;
  return {
    async ask(request, accept = (f) => f.equals(request)) {
      if (!first) await sleep(GAP);
      first = false;
      if (failed) throw failed;
      buffer = Buffer.alloc(0);
      let timer;
      try {
        return await new Promise((done, reject) => {
          waiting = { accept, done, fail: reject };
          timer = setTimeout(() => fail('timeout, no answer'), ANSWER);
          socket.write(request);
        });
      } finally { clearTimeout(timer); waiting = undefined; }
    },
    close: () => socket.destroy()
  };
}

async function readRow(lamp, address, n) {
  for (let i = 0; i < TRIES; i++) {
    // a late copy of another row's answer carries another number
    const f = await lamp.ask(frameOf(ROW, n), (f) => f[4] === ROW && (f.length === 7 || f[5] === n));
    if (f.length !== 8 + CHANNELS * 2) continue;
    const row = Array.from({ length: CHANNELS }, (_, c) => f.readUInt16LE(6 + c * 2));
    if (row.every((v) => v <= MAX)) return row;
  }
  throw new Error(`AP700 ${address}: calibration row ${n} is unreadable`);
}

const askStatus = (lamp) => lamp.ask(frameOf(STATUS), (f) => f[4] === STATUS && f.length > 7);
// Reads the status and changes nothing.
export async function probe(address) {
  const lamp = open(address);
  try { return (await askStatus(lamp))[5] === 1; } finally { lamp.close(); }
}

export async function send(address, { percent, blue }, memory) {
  const lamp = open(address);
  try {
    if (!memory.rows) {
      const rows = [];
      for (let n = 1; n <= ROWS; n++) rows.push(await readRow(lamp, address, n));
      memory.rows = rows;
    }
    const light = lightFrame(levels(memory.rows, percent, blue));
    const status = await askStatus(lamp);
    // power on makes the lamp resume its own program for a moment: only if off, and before the light
    if (status[5] !== 1 && percent > 0) await lamp.ask(frameOf(POWER, 1));
    await lamp.ask(light);
  } finally { lamp.close(); }
}
