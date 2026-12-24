// Draws docs/boards/<model>.svg from boards.json: the pins of a board, which are safe, and what a sample profile puts on them.
import { mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { parse } from 'yaml';
import { BOARDS, CHIPS, resolve } from '../profile/read.mjs';

const root = new URL('..', import.meta.url), out = new URL('docs/boards/', root);
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
const profiles = readdirSync(new URL('profiles', root)).map((f) => resolve(parse(readFileSync(new URL(`profiles/${f}`, root), 'utf8'))));

const size = (p) => (p.outputs?.length ?? 0) + (p.sensors?.length ?? 0); // the simplest sample explains a board best

export function draw(model, sample) {
  const b = BOARDS[model], chip = CHIPS[b.chip], label = Object.fromEntries(Object.entries(b.labels ?? {}).map(([k, v]) => [v, k])), used = {};
  const put = (pin, what) => { if (pin !== undefined) used[pin] = used[pin] ? `${used[pin]}, ${what}` : what; };
  for (const x of [...(sample?.outputs ?? []), ...(sample?.sensors ?? [])]) { put(x.pin, x.label); if (x.sda !== undefined && !used[x.sda]) { put(x.sda, 'I²C data'); put(x.scl, 'I²C clock'); } }
  for (const x of sample?.buttons ?? []) put(x.pin, x.note ?? 'Button');
  const rows = Math.ceil(b.pins.length / 2), step = 30, top = 92, h = top + rows * step + 26, W = 640, mid = W / 2, half = 92;
  const pin = (p, i) => {
    const left = i < rows, y = top + (left ? i : i - rows) * step + 12, bad = chip.avoid.includes(p) || p > chip.max, input = chip.inputOnly.includes(p), wired = used[p], x = left ? mid - half : mid + half, side = left ? -1 : 1;
    const name = label[p] ? `${label[p]}${label[p] === `IO${p}` ? '' : ` (${p})`}` : `GPIO${p}`, fill = wired ? '#F2A541' : bad ? '#2a3560' : input ? 'none' : '#6F86F0';
    return `<g><circle cx="${x}" cy="${y}" r="7" fill="${fill}" stroke="${input && !wired ? '#6F86F0' : 'none'}" stroke-width="2"/><text x="${x - side * 16}" y="${y + 5}" text-anchor="${left ? 'start' : 'end'}" fill="${bad && !wired ? '#7884b5' : '#F3ECDD'}">${esc(name)}</text>${wired ? `<path d="M${x + side * 7} ${y}h${side * 22}" stroke="#F2A541" stroke-width="2"/><text x="${x + side * 38}" y="${y + 5}" text-anchor="${left ? 'end' : 'start'}" fill="#F2A541">${esc(wired)}</text>` : ''}</g>`;
  };
  const key = [['#6F86F0', 'free to use'], ['#F2A541', 'used by the sample'], ['#2a3560', 'boot, USB or flash']];
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${h + 34}" font-family="system-ui,-apple-system,'Segoe UI',sans-serif" font-size="15" role="img" aria-label="Pins of ${esc(b.name)}">
<rect width="${W}" height="${h + 34}" rx="18" fill="#0A1230"/><text x="28" y="38" fill="#F3ECDD" font-size="20" font-weight="600">${esc(b.name)}</text><text x="28" y="61" fill="#B4C0F6">${esc(b.chip)}, ${chip.pwm} PWM channels</text>
<rect x="${mid - half}" y="${top - 12}" width="${half * 2}" height="${rows * step + 20}" rx="10" fill="#16214d" stroke="#34437f"/>
${b.pins.map(pin).join('\n')}
${key.map(([c, t], i) => `<circle cx="${34 + i * 175}" cy="${h + 12}" r="6" fill="${c}"/><text x="${47 + i * 175}" y="${h + 17}" fill="#a9b3d6" font-size="13">${t}</text>`).join('')}
</svg>
`;
}

if (process.argv[1] === new URL(import.meta.url).pathname) {
  mkdirSync(out, { recursive: true });
  for (const model of Object.keys(BOARDS)) writeFileSync(new URL(`${model}.svg`, out), draw(model, profiles.filter((p) => p.board.model === model).sort((a, b) => size(a) - size(b))[0]));
}
