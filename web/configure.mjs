// The configurator of the page: the form on one side, the day it makes on the other. What it makes is in profile/draft.mjs.
import { chipOf, draft, fromWled, lasts, LONGEST, most, pinsOf, place, RUNS, SHORTEST, STARTS } from '../profile/draft.mjs';
import { BOARDS, COLOURS, resolve } from '../profile/read.mjs';
import { fromYaml, toYaml } from '../profile/yaml.mjs';
import { createDevice } from '../tools/device.mjs';
import { t } from './i18n.mjs';
import { paintDay, tone } from './strip.mjs';

const $ = (id) => document.getElementById(`c-${id}`), el = (tag, props = {}, ...kids) => { const e = Object.assign(document.createElement(tag), props); e.append(...kids); return e; };
const NAMES = { reef: 'Reef', planted: 'Freshwater', desert: 'Reptiles', rainforest: 'Rainforest', greenhouse: 'Plants' };
const CHIP = { esp32: 'ESP32', esp32s3: 'ESP32-S3', esp32c3: 'ESP32-C3', esp32c6: 'ESP32-C6' };
const CROSS = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18"/></svg>';
const usual = (board) => (board.model === 'domraem-pwm5' ? { freq_hz: 19531, relay: { pin: 12 } } : {}); // as WLED drives it
const capital = (s) => s[0].toUpperCase() + s.slice(1);
const colourTone = (color) => { const v = String(COLOURS[color]); return tone({ role: 'light', ...(v.endsWith('K') ? { cct_k: parseInt(v, 10) } : { peak_nm: Number(v) }) }); };

// Returns what paints the day again when the page changes width.
export function configurator(tryIt) {
  let habitat = 'reef', board = { model: 'esp32-c3-supermini' }, lamp = {}, buttons = [], lights, yaml = '', drawn = null, touched = false;
  const start = () => { lights = place(STARTS[habitat].lights.map(([color, level]) => ({ color, level })), board, taken()); };
  const taken = () => [lamp.relay?.pin, ...buttons.map((b) => b.pin)].filter((n) => n !== undefined);
  const free = () => pinsOf(board).filter((x) => !taken().includes(x.pin));
  const room = () => Math.min(most(board), free().length);

  function make() {
    const f = { name: $('name').value || $('name').placeholder, habitat, board, lights, lamp, buttons, on: $('on').value, off: $('off').value, fade: Number($('fade').value) };
    if (!f.on || !f.off) return { errors: [t('Set both hours.')] };
    if (lasts(f) < SHORTEST || lasts(f) > LONGEST) return { errors: [t('The light has to last between an hour and a half and 23 and a half hours.')] };
    if (![$('relay'), $('freq')].every((x) => x.checkValidity())) return { errors: [t('The relay GPIO goes from 0 to 48, the frequency from 100 to 40000 Hz.')] };
    const text = toYaml(draft(f)).replace('Exported by the device. Wi-Fi and passwords are left out.', 'Made with the configurator of https://madeintaly.github.io/Heliarch/'), { errors, profile } = fromYaml(text);
    return { errors, profile, text, day: lasts(f) };
  }
  const paint = () => drawn && paintDay($('day'), ...drawn);
  function show() {
    const { errors, profile, text, day } = make(), good = !errors.length;
    yaml = good ? text : '';
    $('save').disabled = $('try').disabled = !good;
    if (good) {
      drawn = [createDevice(profile).plan(), resolve(profile).outputs]; paint();
      const hours = `${Math.floor(day / 60)} h${day % 60 ? ` ${day % 60} min` : ''}`;
      $('day').setAttribute('aria-label', t('Light from {0} to {1}', $('on').value, $('off').value));
      $('verdict').replaceChildren(el('p', { textContent: t('{0} of light. The file is ready: hours and levels can be changed later from the app.', hours) }));
    } else $('verdict').replaceChildren(el('ul', {}, ...errors.slice(0, 4).map((e) => el('li', { textContent: e }))));
  }
  function row(l, i) {
    const li = el('li'), what = t(capital(l.color));
    const color = el('select', { ariaLabel: t('Colour of light {0}', i + 1), onchange: () => { l.color = color.value; touched = true; rows(); } }, ...Object.keys(COLOURS).map((c) => new Option(t(capital(c)), c, false, c === l.color)));
    // A pin in use changes hands: the two lights swap.
    const pin = el('select', { ariaLabel: t('Pin of {0}', what), onchange: () => { const n = Number(pin.value), other = lights.find((x) => x.pin === n); if (other) other.pin = l.pin; l.pin = n; touched = true; rows(); } }, ...free().map((x) => new Option(typeof x.name === 'string' ? x.name : `GPIO${x.pin}`, x.pin, false, x.pin === l.pin)));
    const say = el('output', { textContent: `${l.level}%` }), level = el('input', { type: 'range', min: 0, max: 100, value: l.level, ariaLabel: t('Strength of {0}', what), oninput: () => { l.level = Number(level.value); touched = true; say.textContent = `${l.level}%`; li.style.setProperty('--level', `${l.level}%`); show(); } });
    const drop = el('button', { type: 'button', className: 'remove', ariaLabel: t('Remove {0}', what), innerHTML: CROSS, disabled: lights.length === 1, onclick: () => { lights = lights.filter((x) => x !== l); touched = true; rows(); $('add').focus(); } });
    li.style.setProperty('--tone', colourTone(l.color)); li.style.setProperty('--level', `${l.level}%`);
    li.append(color, pin, level, say, drop);
    return li;
  }
  function rows() {
    const list = $('lights'), at = list.contains(document.activeElement) && [[...list.children].indexOf(document.activeElement.closest('li')), [...document.activeElement.parentElement.children].indexOf(document.activeElement)];
    list.replaceChildren(...lights.map(row));
    if (at) list.children[at[0]]?.children[at[1]]?.focus();
    $('add').disabled = lights.length >= room(); show();
  }
  function wiring() {
    const key = board.model ?? board.chip, chip = CHIP[chipOf(board)];
    $('board').value = key; $('relay').value = lamp.relay?.pin ?? ''; $('freq').value = lamp.freq_hz ?? 1000;
    $('image').textContent = t('Install the image for {0}: over USB on a new board, or as an update over WLED.', chip);
    rows();
  }

  $('habitat').append(...Object.entries(NAMES).map(([id, name]) => el('label', {}, el('input', { type: 'radio', name: 'c-habitat', value: id, checked: id === habitat, onchange: () => { habitat = id; if (!touched) start(); rows(); } }), el('span', { textContent: t(name) }))));
  $('board').append(...Object.entries(BOARDS).filter(([, b]) => RUNS.includes(b.chip)).map(([id, b]) => new Option(b.name, id)), ...RUNS.map((c) => new Option(t('Another board with {0}', CHIP[c]), c)));
  $('board').onchange = () => { const v = $('board').value; board = BOARDS[v] ? { model: v } : { chip: v }; lamp = usual(board); buttons = []; lights = place(lights, board, taken()); wiring(); };
  $('add').onclick = () => { const pin = free().find((x) => !lights.some((l) => l.pin === x.pin)).pin; lights.push({ pin, color: Object.keys(COLOURS).find((c) => !lights.some((l) => l.color === c)) ?? 'white', level: 30 }); touched = true; rows(); };
  $('fade').append(...[30, 60, 90, 120, 180].map((n) => new Option(t('{0} minutes', n), n, false, n === 60)));
  $('on').value = '10:00'; $('off').value = '21:00'; $('name').placeholder = t('My light');
  for (const id of ['name', 'on', 'off', 'fade']) $(id).oninput = show;
  $('relay').onchange = () => { const { relay, ...rest } = lamp, n = $('relay').value; lamp = n === '' ? rest : { ...rest, relay: { ...relay, pin: Number(n) } }; lights = place(lights, board, taken()); rows(); };
  $('freq').onchange = () => { const { freq_hz: _, ...rest } = lamp, n = $('freq').value; lamp = n === '' ? rest : { ...rest, freq_hz: Number(n) }; show(); };
  $('wled').onclick = () => $('file').click();
  $('file').onchange = async () => {
    const file = $('file').files[0]; $('file').value = '';
    if (!file) return;
    let cfg = null; try { cfg = JSON.parse(await file.text()); } catch { /* said below */ }
    const got = fromWled(cfg, habitat);
    if (got.error) { $('said').textContent = t(got.error); return; }
    ({ board, buttons, lamp } = got); touched = true;
    const wanted = got.lights.map((l) => ({ ...l, level: 30 }));
    lights = place(wanted, board, taken()); wiring();
    const moved = lights.length < wanted.length || lights.some((l, i) => l.pin !== wanted[i].pin);
    $('said').textContent = moved ? t('Some pins of this WLED are not safe or do not exist on this board: choose the board, then check every pin.') : t('Found {0} lights, with their pins. Check the colours: WLED does not say what is wired where.', lights.length);
  };
  $('save').onclick = () => { const a = el('a', { href: URL.createObjectURL(new Blob([yaml], { type: 'text/yaml' })), download: `${/^id: (.+)$/m.exec(yaml)[1]}.yaml` }); a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 1000); };
  $('try').onclick = () => tryIt(yaml);
  document.getElementById('bench').onsubmit = (e) => e.preventDefault();
  start(); wiring();
  return paint;
}
