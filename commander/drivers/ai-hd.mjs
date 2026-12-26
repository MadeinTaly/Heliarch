// AquaIllumination Prime HD, Hydra 26 HD and 52 HD, by their own interface on the home network. Protocol facts: github.com/mcclown/AquaIPy (Apache-2.0).
// Levels go from 0 to 1000. Up to 2000 is the "HD" boost, which needs a check of the total power: never used here.
const COLOURS = { uv: 'uv', violet: 'violet', royal: 'royal_blue', blue: 'blue', green: 'green', deep_red: 'deep_red', cool_white: 'white' };

export default ({ call }) => {
  async function ask(...args) {
    const r = await call(...args);
    if (r?.response_code !== 0) throw new Error('refused by the lamp');
    return r;
  }
  async function test(address) {
    const { product, firmware, parent } = await ask(address, '/api/identity');
    if (parent) throw new Error('This lamp follows another one: add the main lamp of the group.');
    const { response_code, ...now } = await ask(address, '/api/colors');
    if (Object.keys(now).sort().join() !== Object.keys(COLOURS).sort().join()) throw new Error('This AI lamp has other channels: it is not supported yet.');
    return `${product} ${firmware}`;
  }
  return {
    label: 'AI Prime HD, Hydra HD (experimental)', it: 'AI Prime HD, Hydra HD (sperimentale)', art: 'M12 2v4M5 6h14v6H5zM8 9h.01M12 9h.01M16 9h.01M9 15l-2 5M12 15v5M15 15l2 5',
    channels: [{ color: '400nm', name: 'UV' }, { color: 'violet', name: 'Violet' }, { color: 'royal blue', name: 'Royal blue' }, { color: 'blue', name: 'Blue' }, { color: 'green', name: 'Green' }, { color: '660nm', name: 'Deep red' }, { color: 'cold white', name: 'White' }], every: 5000,
    frame: (values) => Object.fromEntries(Object.entries(COLOURS).map(([theirs, ours]) => [theirs, Math.round(values[ours] * 10)])),
    async send(address, frame) {
      const { enable } = await ask(address, '/api/schedule/enable');
      if (enable) await ask(address, '/api/schedule/enable', { enable: false }, { method: 'PUT' });
      return ask(address, '/api/colors', frame);
    },
    test, find: { port: 80, name: test }
  };
};
