import { info, STRIP } from '../wled.mjs';

// Brightness is the strongest of the three, so that dim colours keep their shade.
export default ({ call }) => ({
  label: 'WLED, colour strip', it: 'WLED, striscia a colori', art: STRIP,
  channels: [{ color: 'red', name: 'Red' }, { color: 'green', name: 'Green' }, { color: 'blue', name: 'Blue' }], every: 1000,
  frame({ red, green, blue }) {
    const top = Math.max(red, green, blue), bri = Math.round(top * 2.55);
    return { on: bri > 0, bri, transition: 10, seg: [{ id: 0, fx: 0, col: [[red, green, blue].map((v) => (top ? Math.round(v / top * 255) : 0))] }] };
  },
  send: (address, frame) => call(address, '/json/state', frame),
  test: (address) => info(call, address, false),
  find: { port: 80, name: (address) => info(call, address, false) }
});
