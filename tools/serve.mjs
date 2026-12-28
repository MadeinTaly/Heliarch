// npm run device -- my-device.yaml : the app at http://127.0.0.1:8787 with a pretend device behind it.
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { parse } from 'yaml';
import { check } from '../profile/check.mjs';
import { appServer } from './app-server.mjs';
import { createDevice } from './device.mjs';
import { yearDay } from './sim.mjs';

const read = parse(await readFile(process.argv[2] ?? 'profiles/reef-8ch.yaml', 'utf8'));
// A file with only a drawing gets a device to be seen on.
const profile = read.tank && !read.board ? { ...parse(await readFile(new URL('../profiles/reef-simple.yaml', import.meta.url), 'utf8')), ...read } : read, errors = check(profile);
if (errors.length) { console.error(errors.join('\n')); process.exit(1); }
const device = createDevice(profile, { day: () => (profile.year ? yearDay(new Date()) : null) }), port = Number(process.env.PORT ?? 8787);
createServer(appServer(device)).listen(port, '127.0.0.1', () => console.log(`http://127.0.0.1:${port}`));
