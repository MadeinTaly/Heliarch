// Who may change things in Commander. Off until the owner chooses otherwise, with the same three words of a device: open, light, look.
import { randomBytes, scrypt, timingSafeEqual } from 'node:crypto';
import { promisify } from 'node:util';

const mix = promisify(scrypt), WAYS = ['open', 'light', 'look'], HOLD = 120; // minutes: a guest's light always ends
const oops = (status, message, more) => Object.assign(new Error(message), { status, ...more });
export const refused = () => oops(401, 'password required', { whose: 'Commander' });
const same = (a, b) => { const x = Buffer.from(String(a)), y = Buffer.from(String(b)); return x.length === y.length && timingSafeEqual(x, y); };

// store: { read(), write(data) }. first: { access, password } of the YAML file or of the environment, for the first time only.
export async function createAccess({ store, first = {}, now = Date.now, log = console.log }) {
  let kept = store.read() ?? null; const wrong = new Map();
  const digest = async (password, salt) => (await mix(password, salt, 32)).toString('hex');
  const good = (p) => typeof p === 'string' && p.length >= 8 && p.length <= 200;
  async function choose(password) { const salt = randomBytes(16).toString('hex'); return { salt, hash: await digest(password, salt), token: randomBytes(24).toString('hex') }; }
  if (first.access !== undefined && !WAYS.includes(first.access)) throw new Error('access: open, light or look');
  if (first.password !== undefined && !good(first.password)) throw new Error('the password takes 8 characters at least');
  if (kept && !WAYS.includes(kept.access)) throw new Error('the file of the access is damaged: delete it to start again without password');
  if (!kept) {
    if ((first.access ?? 'open') !== 'open' && !good(first.password)) throw new Error('access needs a password, of 8 characters at least');
    kept = { access: first.access ?? 'open', ...(good(first.password) && await choose(first.password)) };
    if (first.access !== undefined || first.password !== undefined) store.write(kept);
  } else if (first.access !== undefined || first.password !== undefined) log('the access was chosen already: that of the file or of the environment is not read again');

  // One attempt a second from each address, and few at once: written down before the answer is known, or many together would all pass.
  let busy = 0;
  async function check(password, from) {
    if (busy > 3 || now() - (wrong.get(from) ?? -Infinity) < 1000) throw oops(429, 'Too many attempts, wait a moment.');
    if (wrong.size > 1000) wrong.clear(); wrong.set(from, now()); busy++;
    try { if (kept.hash && good(password) && same(await digest(password, kept.salt), kept.hash)) { wrong.delete(from); return; } } finally { busy--; }
    throw oops(403, 'Wrong password.');
  }
  return {
    get access() { return kept.access; }, get protected() { return Boolean(kept.hash); },
    owner: (req) => kept.access === 'open' || (Boolean(kept.token) && (req.headers.cookie ?? '').split(/; */).some((c) => c.startsWith('commander=') && same(c.slice(10), kept.token))),
    async enter(password, from) { await check(password, from); return kept.token; },
    // The present password is asked whenever there is one, also when everything is open: or the first guest would choose the next.
    async change({ access = kept.access, password, now: present }, from) {
      if (!WAYS.includes(access)) throw oops(400, 'Choose who can change things.');
      if (kept.hash) await check(present, from);
      if (password !== undefined && !good(password)) throw oops(400, 'The password takes 8 characters at least.');
      if (access !== 'open' && !kept.hash && password === undefined) throw oops(400, 'The password takes 8 characters at least.');
      const next = { ...kept, access, ...(password !== undefined && await choose(password)) };
      store.write(next); kept = next; return kept.token;
    }
  };
}
export const cookie = (token) => `commander=${token ?? ''}; Path=/; HttpOnly; SameSite=Strict; Max-Age=${token ? 31536000 : 0}`;

const least = (v, most) => (Number.isInteger(v) && v > 0 && v < most ? v : most);
// What a guest may send to a lamp when the access is `light`: { path: body -> body }. Whatever is not here belongs to the owner.
export const GUEST = {
  '/api/auto': () => ({}),
  '/api/effect/stop': () => ({}),
  '/api/color': ({ keep_exp, ...b }) => ({ ...b, hold_min: least(b.hold_min, HOLD) }),
  '/api/effect': (b) => ({ ...b, duration_s: least(b.duration_s, HOLD * 60) }),
  '/api/fields': (b, outputs) => {
    const values = b.values && typeof b.values === 'object' ? b.values : {};
    if (!outputs || Object.entries(values).some(([id, v]) => !(outputs.includes(id) || id === 'effect' || (id === 'mode' && v === 'auto')))) throw refused();
    return { values, hold_min: least(b.hold_min, HOLD) };
  }
};
