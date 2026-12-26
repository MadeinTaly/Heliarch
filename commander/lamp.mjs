// One lamp under command: the device of the app (tools/device.mjs works out the day), with a driver that carries its levels.
import { BOARDS, CHIPS } from '../profile/read.mjs';
import { check } from '../profile/check.mjs';
import { createDevice } from '../tools/device.mjs';
import { DRIVERS } from './drivers.mjs';

const RETRY = 15000, REPEAT = 60000; // a lamp that restarted alone gets its light back within REPEAT
// shortcut: the profile wants a board and pins, which a lamp on the network does not have; drop them when the schema allows it.
const BOARD = 'esp32-devkitc', { pins, chip } = BOARDS[BOARD], usable = pins.filter((pin) => !CHIPS[chip].avoid.includes(pin) && !CHIPS[chip].inputOnly.includes(pin));

export const idOf = (name) => name.toLowerCase().replace(/[^a-z0-9]+/g, '_');

export function profileOf({ driver, address, port, channels = DRIVERS[driver].channels, ...rest }) {
  // Readings of tools/device.mjs are invented: nothing that measures or protects may come from here.
  for (const k of ['sensors', 'controls', 'protections', 'outputs', 'cycles']) if (rest[k]?.length) throw new Error(`${k} are not available through Commander`);
  const profile = { heliarch: 1, kind: 'marine', board: { model: BOARD }, effects: ['clouds', 'fog'], cycles: [], ...rest, ...(DRIVERS[driver].without?.includes('effects') && { features: { ...rest.features, effects: false } }), channels: channels.map((c, i) => ({ pin: usable[i], ...c })) };
  const errors = check(profile);
  if (errors.length) throw new Error(errors.join('; '));
  return profile;
}

// `config` is read again at every request, so that a new name does not restart the lamp.
export function createLamp(config, { saved, save = () => {}, now = () => new Date(), log = console.log } = {}) {
  const driver = DRIVERS[config.driver];
  if (!driver) throw new Error(`unknown driver ${config.driver}, use heliarch, ${Object.keys(DRIVERS).join(', ')}`);
  const lost = driver.bluetooth ? 'ble' : 'offline'; // a lamp over Bluetooth goes back to its own schedule, the others stay as they are
  const device = createDevice(saved ?? profileOf(config), { now }), memory = {};
  const ids = device.profile.outputs.map((o) => o.id).sort().join(), wanted = driver.channels.map((c) => idOf(c.name)).sort().join();
  if (ids !== wanted) throw new Error(`${config.driver} needs the channels ${wanted}, not ${ids}`);
  let last = '', sentAt = -Infinity, tryAt = -Infinity, offline = 0, busy = false, stopped = false;

  async function tick() {
    const t = +now();
    if (stopped || busy || t < tryAt) return;
    const frame = driver.frame(device.values()), text = JSON.stringify(frame);
    if (text === last && t - sentAt < REPEAT) return;
    busy = true;
    try {
      await driver.send(config.address, frame, memory);
      if (offline) log(`${config.name}: back`);
      last = text; sentAt = t; tryAt = t + driver.every; offline = 0;
    } catch (e) {
      if (!offline) log(`${config.name}: not reachable (${e.message})`);
      offline ||= Math.floor(t / 1000); last = ''; tryAt = t + RETRY;
    } finally { busy = false; }
  }

  function request(method, path, body) {
    const r = device.request(method, path, body);
    if (path === '/api/device') { r.name = config.name; r.interpreted = true; if (driver.bluetooth) r.gateway = { device: driver.label, without: driver.without }; r.fields = r.fields.filter((f) => f.id !== 'rssi'); r.fields.push({ id: `${lost}_fault`, label: driver.bluetooth ? 'Lamp not reachable over Bluetooth' : 'Lamp not reachable', type: 'boolean', access: 'r', role: 'fault' }); }
    if (path === '/api/profile' && r.profile) r.profile.name = config.name;
    if (path === '/api/state') { delete r.fields.rssi; r.fields[`${lost}_fault`] = offline > 0; if (memory.missing?.length) r.missing = memory.missing; if (offline) r.faults.push({ id: lost, since: offline, latched: false }); }
    if (method === 'POST') { save(device.request('GET', '/api/profile').profile); tick(); }
    return r;
  }
  function status() {
    if (offline) return 'offline';
    if (sentAt < 0) return 'checking';
    const { mode, manual } = device.request('GET', '/api/state');
    return mode === 'off' ? 'off' : mode === 'manual' || Object.keys(manual).length ? 'hand' : 'day';
  }
  return { outputs: device.profile.outputs.map((o) => o.id), tick, request, status, stop() { stopped = true; } };
}
