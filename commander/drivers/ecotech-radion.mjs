// EcoTech Radion, which speaks only Bluetooth, through an adapter: the one of this computer or of another one of the house.
import { BLE } from '../../profile/ble.mjs';
import { bluetooth, PLACE } from '../adapter.mjs';

const { channels: number, without } = BLE['ecotech-radion'], HOLD = 900; // seconds: if Commander stops, the lamps go back to their own schedule after this
const SHOWN = { UV: ['400nm', 'uv'], Violet: ['violet', 'violet'], 'Royal blue': ['royal blue', 'royal_blue'], Blue: ['blue', 'blue'], Green: ['green', 'green'], Red: ['red', 'red'], White: ['white', 'cool_white', 'warm_white'], Moon: ['470nm', 'moonlight', 'moonlight_white', 'moonlight_blue'] };
const id = (name) => name.toLowerCase().replace(' ', '_');

export default ({ call }) => ({
  label: 'EcoTech Radion, over Bluetooth (experimental)', it: 'EcoTech Radion, via Bluetooth (sperimentale)', art: 'M4 7h16v5H4zM8 9.5h.01M16 9.5h.01M12 2v5M8 16v4M12 16v5M16 16v4',
  bluetooth: PLACE, without, channels: Object.entries(SHOWN).map(([name, [color]]) => ({ color, name })), every: 5000,
  frame: (values) => Object.fromEntries(Object.entries(SHOWN).flatMap(([name, [, ...colours]]) => colours.map((c) => [number[c], Math.round(values[id(name)] * 10)]))),
  async send(address, levels, memory) {
    // Never the only one around: it could be the one of a neighbour.
    if (!address.includes('/')) throw Object.assign(new Error('Write the tank after the address, for example usb/405F: the test finds it.'), { args: [] });
    const { channels } = await bluetooth(call, address, '/v1/show', { levels, seconds: HOLD });
    memory.missing = Object.entries(SHOWN).filter(([, [, ...colours]]) => !colours.some((c) => channels.includes(number[c]))).map(([name]) => id(name));
  },
  async test(address) {
    const { tanks } = await bluetooth(call, address, '/v1/look', {}), wanted = address.match(PLACE)[2]?.toUpperCase();
    if (!tanks.length) throw Object.assign(new Error('No Radion in range. Is the Mobius app open?'), { args: [] });
    if (!wanted) throw Object.assign(new Error('Tanks in range: {0}. Write yours after the address, for example {1}.'), { args: [tanks.join(', '), `${address}/${tanks[0]}`] });
    if (!tanks.includes(wanted)) throw Object.assign(new Error('Tanks in range: {0}. Write yours after the address, for example {1}.'), { args: [tanks.join(', '), `${address.split('/')[0]}/${tanks[0]}`] });
    return `Radion, ${wanted}`;
  },
  find: { port: 8791, name: async (address) => ((await call(address, '/v1/info'))?.bluetooth === 'heliarch' ? 'Bluetooth adapter: add /tank to the address' : null) }
});
