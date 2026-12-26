// Where the Bluetooth adapter of a lamp is: `usb` = in this computer, else the address of the one that runs `npm run bluetooth`. After a
// slash, the tank: usb/405F, 192.168.1.20/405F.
import { fork } from 'node:child_process';
import { fileURLToPath } from 'node:url';

export const PLACE = /^(usb|\d{1,3}(?:\.\d{1,3}){3}(?::\d{1,5})?)(?:\/([0-9A-Fa-f]{4}))?$/i;
let child = null, port = null;
// Started when the first lamp needs it, and again if it dies.
export function local(start = () => fork(fileURLToPath(new URL('./bluetooth.mjs', import.meta.url)), { env: { ...process.env, BLUETOOTH_HOST: '127.0.0.1', BLUETOOTH_PORT: '0' } })) {
  port ??= new Promise((ok, no) => {
    child = start(); child.once('message', ok);
    const gone = () => { child = port = null; no(Object.assign(new Error('The Bluetooth adapter does not work.'), { args: [] })); };
    child.once('exit', gone); child.once('error', gone);
  });
  return port;
}
export const stop = () => { child?.kill(); };

export async function bluetooth(call, address, path, body) {
  const [, where, tank] = address.match(PLACE) ?? [];
  const at = where.toLowerCase() === 'usb' ? `127.0.0.1:${await local()}` : where.includes(':') ? where : `${where}:8791`;
  // Searching, connecting and a second attempt: Bluetooth takes its time.
  const r = await call(at, path, { ...body, ...(process.env.BLUETOOTH_KEY && { key: process.env.BLUETOOTH_KEY }), ...(tank && { tank: tank.toUpperCase() }) }, { timeout: 60000 });
  if (!r) throw new Error('no answer');
  if (r.error) throw Object.assign(new Error(r.error), { args: r.args ?? [] });
  return r;
}
