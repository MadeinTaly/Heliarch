// check: validates profiles. describe: prints the descriptor served at GET /api/device. json: prints the profile as JSON.
import { readFileSync } from 'node:fs';
import { parse } from 'yaml';
import { check, describe, resolve } from './core.mjs';

const [cmd, ...files] = process.argv.slice(2);
if (!['check', 'describe', 'json'].includes(cmd) || !files.length) { console.error('usage: heliarch.mjs check|describe|json <profile.yaml>...'); process.exit(2); }
for (const f of files) {
  let p, err, open = 0;
  try { const text = readFileSync(f, 'utf8'); open = text.match(/# CONFIRM/g)?.length ?? 0; p = parse(text); err = check(p); } catch (e) { err = [e.message]; }
  if (err.length) { console.error(`${f}\n  ${err.join('\n  ')}`); process.exitCode = 1; }
  else console.log(cmd === 'check' ? `${f}: ok, ${describe(p).fields.length} fields${open ? `, ${open} still to CONFIRM: connect no load` : ''}` : JSON.stringify(cmd === 'json' ? resolve(p) : describe(p), null, 2));
}
