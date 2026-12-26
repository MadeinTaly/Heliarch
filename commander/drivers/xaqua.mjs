// Xaqua with its original firmware: one connection at a time, not in bursts, and answers that are not valid HTTP.
// It answers to POST only, so the search on the network does not ask for it. The token is fixed in that firmware, the same for every lamp.
import { setTimeout as sleep } from 'node:timers/promises';

export default ({ call }) => {
  // It often drops the first connection after a pause: a second attempt, never more.
  const ask = (address, path, body) => { const once = () => call(address, path, { token: '1234', ...body }, { insecureHTTPParser: true }); return once().catch(() => sleep(300).then(once)); };
  return {
    label: 'Xaqua, original firmware', it: 'Xaqua, firmware originale', art: 'M8 3v4M16 3v4M3 7h18v4H3zM6 14l-1.5 6M12 14v6M18 14l1.5 6',
    channels: [{ color: 'amber', name: 'Amber' }, { color: 'royal blue', name: 'Blue' }, { color: '10000K', name: 'White' }], every: 5000,
    frame: ({ amber, blue, white }) => ({ cs: { Amber: Math.round(amber), Blue: Math.round(blue), White: Math.round(white), Power: 100 } }),
    send: (address, frame) => ask(address, '/SetColorSchema/', frame),
    async test(address) {
      const { GetLampInfoResult: lamp } = await ask(address, '/GetLampInfo/') ?? {};
      if (!lamp) throw new Error('Something answers, but it is not a Xaqua lamp.');
      return `${lamp.Name || 'Xaqua'} ${lamp.FW_rev ?? ''}`.trim();
    }
  };
};
