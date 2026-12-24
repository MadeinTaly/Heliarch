import { build } from 'esbuild';
import { cpSync } from 'node:fs';

// The 3D habitat is loaded only when a page shows it: one bundle and its models, shared by simulator, app and lamp interface.
export async function buildScene(out) {
  const root = new URL('.', import.meta.url).pathname;
  await build({ entryPoints: [`${root}habitat.mjs`], bundle: true, minify: !process.env.DEBUG, format: 'esm', outfile: `${out}/habitat.js`, logLevel: 'error' });
  cpSync(`${root}models`, `${out}/models`, { recursive: true });
}
