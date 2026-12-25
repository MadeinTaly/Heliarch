import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { DECOR, FISH, STARTS } from '../app/studio.mjs';
import { checkTank } from '../profile/check.mjs';

const tank = JSON.parse(readFileSync(new URL('../profile.schema.json', import.meta.url), 'utf8')).properties.tank.properties;
test('the editor offers every species and object the scene can draw', () => {
  assert.deepEqual(FISH.map((f) => f[2].kind).filter(Boolean).sort(), [...tank.fish.items.properties.kind.enum].sort());
  assert.deepEqual(DECOR.map((d) => d[1]).sort(), [...tank.decor.items.properties.what.enum].sort());
});
test('whatever it starts from or adds is a valid tank', () => {
  for (const [name, x] of Object.entries(STARTS)) assert.deepEqual(checkTank(x), [], name);
  for (const [label, , f] of FISH) assert.deepEqual(checkTank({ fish: [f] }), [], label);
  for (const [label, what, cm, color] of DECOR) assert.deepEqual(checkTank({ decor: [{ what, at: [0, 0], cm, ...(color && { color }) }] }), [], label);
});
