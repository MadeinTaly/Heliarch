// check: validates profiles. describe: prints the descriptor served at GET /api/device. json: prints the profile as JSON.
// header: prints profile.h for the firmware. tank: validates a drawing, alone or inside a profile.
import { readFileSync } from 'node:fs';
import { parse } from 'yaml';
import { check, checkTank } from '../profile/check.mjs';
import { header } from '../profile/compile.mjs';
import { describe } from '../profile/describe.mjs';
import { resolve } from '../profile/read.mjs';

const [cmd, ...files] = process.argv.slice(2);
if (!['check', 'describe', 'json', 'header', 'tank'].includes(cmd) || !files.length) { console.error('usage: heliarch.mjs check|describe|json|header|tank <profile.yaml>...'); process.exit(2); }
for (const f of files) {
  let p, err, text, open = 0;
  try { const src = readFileSync(f, 'utf8'); open = src.match(/# CONFIRM/g)?.length ?? 0; p = parse(src); err = cmd === 'tank' ? (p?.tank ? checkTank(p.tank) : ['tank: missing']) : check(p); if (cmd === 'tank' && !err.length) { console.log(`${f}: ok, ${p.tank.decor?.length ?? 0} objects, ${(p.tank.fish ?? []).reduce((n, x) => n + (x.count ?? 1), 0)} fish`); continue; } if (cmd === 'header' && !err.length) ({ err, text } = header(p)); } catch (e) { err = [e.message]; }
  if (err.length) { console.error(`${f}\n  ${err.join('\n  ')}`); process.exitCode = 1; }
  else if (text) process.stdout.write(text);
  else console.log(cmd === 'check' ? `${f}: ok, ${describe(p).fields.length} fields${open ? `, ${open} still to CONFIRM: connect no load` : ''}` : JSON.stringify(cmd === 'json' ? resolve(p) : describe(p), null, 2));
}
