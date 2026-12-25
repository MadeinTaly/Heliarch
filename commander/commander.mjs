// npm run commander : every lamp of the house in one page. An optional YAML file gives the first list of lamps.
import { createServer } from 'node:http';
import { readFileSync } from 'node:fs';
import { parse } from 'yaml';
import { addFrom } from './drivers.mjs';
import { createCommander } from './server.mjs';

const { HOST: host = '127.0.0.1', PORT: port = '8790', DATA: dir = 'commander/data', HOSTS = '' } = process.env;
await addFrom(process.env.DRIVERS ?? `${dir}/drivers`);
const imported = process.argv[2] ? parse(readFileSync(process.argv[2], 'utf8'))?.lamps ?? [] : [];
const { handler } = createCommander({ dir, imported, hosts: HOSTS.split(',').map((x) => x.trim()).filter(Boolean) });
createServer(handler).listen(Number(port), host, () => console.log(`Heliarch Commander: http://${host}:${port}`));
