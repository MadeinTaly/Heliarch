import { probe, send } from '../ap700.mjs';

// Brightness is the sum of the two, the colour goes from the whitest to the deepest of its blues.
const name = async (address) => { await probe(address); return 'Kessil AP700'; };
export default () => ({
  label: 'Kessil AP700 (experimental)', it: 'Kessil AP700 (sperimentale)', art: 'M12 2v4M6 13a6 6 0 0 1 12 0zM8 16l-2 5M12 16v5M16 16l2 5',
  channels: [{ color: '15000K', name: 'White' }, { color: 'royal blue', name: 'Blue' }], every: 2000,
  frame({ white, blue }) { const total = white + blue; return { percent: Math.round(Math.min(100, total) * 10) / 10, blue: total ? Math.round(blue / total * 1000) / 1000 : 0 }; },
  send, test: name, find: { port: 8899, name }
});
