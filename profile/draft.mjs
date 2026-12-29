// The configurator: a few choices become a profile. Whoever wants more goes on from the YAML, or from the app.
import { BOARDS, CHIPS, expand } from './read.mjs';

export const RUNS = ['esp32', 'esp32s3', 'esp32c3']; // the chips with an image in the latest release: esp32c6 joins them with 1.10.0
// What each habitat starts from: colours and levels at midday, low enough for a first day.
export const STARTS = {
  reef: { kind: 'marine', lights: [['royal blue', 60], ['cold white', 30]] },
  planted: { kind: 'freshwater', lights: [['white', 60]] },
  desert: { kind: 'terrarium', lights: [['white', 70]] },
  rainforest: { kind: 'terrarium', lights: [['white', 50]] },
  greenhouse: { kind: 'greenhouse', lights: [['white', 70], ['red', 50]] }
};

export const chipOf = (board) => BOARDS[board.model]?.chip ?? board.chip;
// The pins that can drive a light, those with a terminal first. `name` is what is printed on the board.
export function pinsOf(board) {
  const b = BOARDS[board.model], chip = CHIPS[chipOf(board)], labels = Object.entries(b?.labels ?? {});
  return (b?.lights ?? b?.pins ?? Array.from({ length: chip.max + 1 }, (_, i) => i))
    .filter((n) => n <= chip.max && !chip.avoid.includes(n) && !chip.inputOnly.includes(n))
    .map((pin) => ({ pin, name: labels.find(([, n]) => n === pin)?.[0] ?? pin }));
}
export const most = (board) => Math.min(CHIPS[chipOf(board)].pwm, 8, pinsOf(board).length);
// Keeps the pins the board has, and gives a free one to the lights left without.
export function place(lights, board, busy = []) {
  const free = pinsOf(board).map((x) => x.pin).filter((n) => !busy.includes(n)), kept = new Set(), out = [];
  for (const l of lights) { const ok = free.includes(l.pin) && !kept.has(l.pin); if (ok) kept.add(l.pin); out.push(ok ? l : { ...l, pin: undefined }); }
  const rest = free.filter((n) => !kept.has(n));
  return out.map((l) => (l.pin === undefined ? { ...l, pin: rest.shift() } : l)).filter((l) => l.pin !== undefined).slice(0, most(board));
}

const minutes = (s) => Number(s.slice(0, 2)) * 60 + Number(s.slice(3)), clock = (m) => [Math.floor(m / 60) % 24, m % 60].map((n) => String(n).padStart(2, '0')).join(':');
export const lasts = ({ on, off }) => (minutes(off) - minutes(on) + 1440) % 1440;
export const SHORTEST = 90, LONGEST = 1410; // points stay half an hour apart
export const slug = (name) => name.normalize('NFD').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^[^a-z]+/, '').slice(0, 31).replace(/-+$/, '').padEnd(2, 'x').replace(/^x+$/, 'my-light');

export function draft({ name, habitat, board, lights, on, off, fade, lamp, buttons }) {
  const names = pinsOf(board), channels = lights.map(({ pin, color }) => ({ pin: names.find((x) => x.pin === pin)?.name ?? pin, color }));
  const ids = expand({ channels }).outputs.map((o) => o.id), at = (levels) => Object.fromEntries(ids.map((id, i) => [id, levels ? lights[i].level : 0]));
  const from = minutes(on), day = lasts({ on, off }), ramp = Math.min(fade, Math.floor((day - 30) / 2));
  return {
    heliarch: 1, id: slug(name), name: name.trim() || 'My light', kind: STARTS[habitat].kind, habitat, board, channels,
    ...(lamp && Object.keys(lamp).length && { lamp }), ...(buttons?.length && { buttons }),
    schedule: { points: [
      { at: on, name: 'Sunrise', values: at(false) },
      { at: clock(from + ramp), name: 'Daylight', values: at(true), ramp_min: ramp },
      { at: clock(from + day - ramp), name: 'Sunset', values: at(true) },
      { at: off, name: 'Night', values: at(false), ramp_min: ramp }
    ] }
  };
}

// What WLED's own backup, cfg.json, says about the wiring. It has no passwords in it, and only the wiring is read.
const WLED = { 41: ['white'], 42: ['warm white', 'cold white'], 43: ['red', 'green', 'blue'], 44: ['red', 'green', 'blue', 'white'], 45: ['red', 'green', 'blue', 'warm white', 'cold white'] };
export function fromWled(cfg, habitat) {
  const all = cfg?.hw?.led?.ins;
  if (!Array.isArray(all) || !all.length) return { error: 'This is not a WLED configuration. In WLED: Config, Security & Updates, Backup configuration.' };
  const list = all.filter((x) => Object.hasOwn(WLED, x?.type) && Array.isArray(x.pin) && x.pin.length >= WLED[x.type].length && x.pin.every(Number.isInteger));
  if (list.length !== all.length) return { error: 'This WLED drives addressable LEDs or outputs Heliarch does not have. It needs one PWM pin for each colour.' };
  if (list.some((x) => x.rev)) return { error: 'An output is inverted in WLED: Heliarch cannot drive it.' };
  // Over a reef two whites are nearly always a white and a blue: WLED has no other name for them.
  const lights = list.flatMap((x) => (habitat === 'reef' && x.type === 42 ? ['cold white', 'royal blue'] : WLED[x.type]).map((color, i) => ({ pin: x.pin[i], color })));
  const { pin, rev } = cfg.hw.relay ?? {}, freq = list[0].freq, pins = lights.map((l) => l.pin);
  const model = pins.every((n) => BOARDS['domraem-pwm5'].lights.includes(n)) ? { model: 'domraem-pwm5' } : { chip: 'esp32' };
  const push = (cfg.hw.btn?.ins ?? []).filter((b) => b.type === 2 && b.pin?.[0] >= 0).map((b) => ({ pin: b.pin[0] })).slice(0, 4);
  return { lights, board: model, buttons: push, lamp: { ...(freq >= 100 && freq <= 40000 && { freq_hz: Math.round(freq) }), ...(pin >= 0 && { relay: { pin, ...(rev && { active_low: true }) } }) } };
}
