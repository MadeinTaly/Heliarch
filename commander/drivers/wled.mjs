import { info, STRIP } from '../wled.mjs';

// A white strip with adjustable temperature: brightness is the sum of the two, cct their ratio (0 warm, 255 blue).
export default ({ call }) => ({
  label: 'WLED, adjustable white', it: 'WLED, bianco regolabile', art: STRIP,
  channels: [{ color: 'cold white', name: 'White' }, { color: 'royal blue', name: 'Blue' }], every: 1000,
  frame({ white, blue }) {
    const total = white + blue, bri = Math.round(Math.min(100, total) * 2.55);
    return { on: bri > 0, bri, transition: 10, seg: [{ id: 0, fx: 0, cct: total ? Math.round(blue / total * 255) : 0, col: [[0, 0, 0, 255]] }] };
  },
  send: (address, frame) => call(address, '/json/state', frame),
  test: (address) => info(call, address, true),
  find: { port: 80, name: (address) => info(call, address, true) }
});
