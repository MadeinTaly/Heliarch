// How to talk to lamps that keep their own firmware. A driver turns the levels of the day (0-100 per channel) into one frame.
//   channels: ids the lamp needs   every: ms between frames, at least   frame(values): what to send
//   send(address, frame, memory): memory is an object kept for that lamp
import { request } from 'node:http';
import { send as ap700 } from './ap700.mjs';

function post(address, path, body, options = {}) {
  const [hostname, port = 80] = address.split(':'), text = JSON.stringify(body);
  return new Promise((done, fail) => {
    const req = request({ hostname, port, path, method: 'POST', timeout: 5000, ...options, headers: { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(text), Connection: 'close' } }, (res) => {
      res.resume().on('error', fail).on('end', () => (res.statusCode < 300 ? done() : fail(new Error(`HTTP ${res.statusCode}`))));
    });
    req.on('timeout', () => req.destroy(new Error('timeout'))).on('error', fail).end(text);
  });
}

export const DRIVERS = {
  // WLED on a white strip with adjustable temperature: brightness is the sum of the two, cct their ratio (0 warm, 255 blue).
  wled: {
    channels: ['white', 'blue'], every: 1000,
    frame({ white, blue }) {
      const total = white + blue, bri = Math.round(Math.min(100, total) * 2.55);
      return { on: bri > 0, bri, transition: 10, seg: [{ id: 0, cct: total ? Math.round(blue / total * 255) : 0, col: [[0, 0, 0, 255]] }] };
    },
    send: (address, frame) => post(address, '/json/state', frame)
  },
  // Xaqua with its original firmware: one connection at a time, not in bursts, and answers that are not valid HTTP.
  xaqua: {
    channels: ['amber', 'blue', 'white'], every: 5000,
    frame: ({ amber, blue, white }) => ({ token: '1234', cs: { Amber: Math.round(amber), Blue: Math.round(blue), White: Math.round(white), Power: 100 } }),
    send: (address, frame) => post(address, '/SetColorSchema/', frame, { insecureHTTPParser: true })
  },
  // Kessil AP700: brightness is the sum of the two, the colour goes from the whitest to the deepest of its blues.
  kessil: {
    channels: ['white', 'blue'], every: 2000,
    frame({ white, blue }) { const total = white + blue; return { percent: Math.round(Math.min(100, total) * 10) / 10, blue: total ? Math.round(blue / total * 1000) / 1000 : 0 }; },
    send: ap700
  }
};
