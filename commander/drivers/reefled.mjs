// Red Sea ReefLED, by its own interface on the home network, without cloud. Protocol facts: github.com/Elwinmage/ha-reefbeat-component (MIT).
const G1 = ['RSLED50', 'RSLED90', 'RSLED160'], G2 = ['RSLED60', 'RSLED115', 'RSLED170'];
// The second generation takes a colour temperature, only in these steps: 200 K up to 10000, then 500.
const kelvin = (blue) => { const k = 8000 * (23000 / 8000) ** blue, step = k < 10000 ? 200 : 500; return Math.round(k / step) * step; };

export default ({ call }) => {
  async function info(address) {
    const i = await call(address, '/device-info');
    if (![...G1, ...G2].includes(i?.hw_model)) throw new Error('Something answers, but it is not a ReefLED lamp.');
    return i;
  }
  const test = async (address) => { const { name, hw_model } = await info(address); return name || hw_model; };
  return {
    label: 'Red Sea ReefLED (experimental)', it: 'Red Sea ReefLED (sperimentale)', art: 'M12 2v5M4 7h16v5H4zM8 15v5M12 15v5M16 15v5',
    channels: [{ color: '8000K', name: 'White' }, { color: 'royal blue', name: 'Blue' }, { color: 'blue', name: 'Moon' }], every: 5000,
    frame({ white, blue, moon }) {
      const [w, b, m] = [white, blue, moon].map(Math.round), top = Math.max(w, b);
      return { g1: { white: w, blue: b, moon: m }, g2: { kelvin: kelvin(top ? b / (w + b) : 0.5), intensity: top, moon: m } };
    },
    async send(address, { g1, g2 }, memory) {
      memory.model ??= (await info(address)).hw_model;
      return call(address, '/manual', G2.includes(memory.model) ? g2 : g1);
    },
    test, find: { port: 80, name: test }
  };
};
