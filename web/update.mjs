// Updates from GitHub. The browser carries the file: a device on a network without Internet can be updated too, and only
// GitHub Pages lets a page read a file from another address.
export const RELEASES = 'https://madeintaly.github.io/Heliarch/firmware/';
// The lamp's interface wraps fetch for its own requests: it gives the plain one here.
let ask = (...a) => fetch(...a);
export const useFetch = (f) => { ask = f; };
const parts = (v) => String(v).split('.').map(Number);
export const newer = (a, b) => { const [x, y] = [parts(a), parts(b)], i = x.findIndex((n, k) => n !== y[k]); return i >= 0 && x[i] > (y[i] ?? 0); };

// A configuration of version 2 (seasons, moon, min_duty) needs firmware that knows them.
export const SECOND = '1.10.0';
export const tooOld = (config, fw) => config?.v > 1 && newer(SECOND, fw);

// -> { version, notes, file } for this chip, or null when nothing newer is published.
export async function available({ fw, chip }, get = ask) {
  const r = await get(`${RELEASES}latest.json`, { cache: 'no-cache' });
  if (r.status === 404) return null;
  if (!r.ok) throw new Error(`HTTP ${r.status}`);
  const { version, notes, files } = await r.json();
  return files?.[chip] && newer(version, fw) ? { version, notes, file: RELEASES + files[chip].name, size: files[chip].size } : null;
}
const basic = (password) => `Basic ${btoa(String.fromCharCode(...new TextEncoder().encode(`admin:${password}`)))}`;

export async function send(path, password, body) {
  const r = await ask(path.slice(1), { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: basic(password) }, body: JSON.stringify(body) }), data = await r.json().catch(() => ({}));
  if (!r.ok) throw Object.assign(new Error(data.error ?? `HTTP ${r.status}`), { status: r.status });
  return data;
}

// Downloads, checks the length, uploads. `progress` gets 0..1 over both halves.
export async function install({ file, size }, password, progress = () => {}) {
  const r = await ask(file, { cache: 'no-cache' });
  if (!r.ok) throw new Error(`HTTP ${r.status}`);
  const chunks = []; let got = 0;
  for (const reader = r.body.getReader(); ;) { const { done, value } = await reader.read(); if (done) break; chunks.push(value); got += value.length; progress((got / size) * 0.4); }
  if (got !== size) throw new Error('incomplete download');
  const form = new FormData(); form.append('image', new Blob(chunks), 'firmware.bin');
  await new Promise((done, fail) => {
    const x = new XMLHttpRequest(); x.open('POST', 'update'); x.setRequestHeader('Authorization', basic(password));
    x.upload.onprogress = (e) => progress(0.4 + (e.loaded / e.total) * 0.6);
    x.onload = () => (x.status === 200 ? done() : fail(Object.assign(new Error(x.responseText || `HTTP ${x.status}`), { status: x.status })));
    x.onerror = () => fail(new Error('connection lost')); x.send(form);
  });
}
// Waits for the device to come back after a restart. The new image is kept only after a minute of Wi-Fi: until then it can roll back.
export async function back(read, { tries = 40, pause = 3000 } = {}) {
  for (let i = 0; i < tries; i++) { await new Promise((k) => setTimeout(k, pause)); try { return await read(); } catch { /* still starting */ } }
  throw new Error('the device did not come back');
}
