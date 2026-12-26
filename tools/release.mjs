// release.mjs <dir> <version> <notes url>: writes latest.json next to the images heliarch-<version>-<chip>.bin, for the apps that look for updates.
import { createHash } from 'node:crypto';
import { readFileSync, readdirSync, writeFileSync } from 'node:fs';

const [dir, version, notes] = process.argv.slice(2), files = {};
for (const name of readdirSync(dir)) {
  const chip = name.match(/^heliarch-(\d+\.\d+\.\d+)-(\w+(?:-ble)?)\.bin$/); if (!chip || chip[1] !== version) continue;
  const image = readFileSync(`${dir}/${name}`);
  if (image[0] !== 0xe9) throw new Error(`${name} is not an ESP32 image`);
  files[chip[2]] = { name, size: image.length, sha256: createHash('sha256').update(image).digest('hex') };
}
if (!Object.keys(files).length) throw new Error(`no image of version ${version} in ${dir}`);
writeFileSync(`${dir}/latest.json`, `${JSON.stringify({ version, notes, files }, null, 2)}\n`);
