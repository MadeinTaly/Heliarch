/* global PROFILES */
// The page of a device without configuration: a profile in, and it becomes that device.
import { parse } from 'yaml';
import { fits, forChip } from '../profile/ble.mjs';
import { fromYaml } from '../profile/yaml.mjs';
import { t } from './i18n.mjs';
import { back, SECOND, send, tooOld } from './update.mjs';

window.HELIARCH_OK = window.XAQUA_OK = true;
const base = new URL('app/', document.currentScript.src).href, el = (tag, props = {}, ...kids) => { const e = Object.assign(document.createElement(tag), props); e.append(...kids); return e; };
document.head.append(el('link', { rel: 'stylesheet', href: `${base}app.css` })); document.body.removeAttribute('style');
const say = el('p', { className: 'note' }), text = el('textarea', { spellcheck: false, rows: 16, ariaLabel: 'YAML' }), secret = el('input', { type: 'password' }), file = el('input', { type: 'file', accept: '.yaml,.yml,.json,text/yaml', hidden: true }), errors = el('ul');
say.setAttribute('role', 'status'); text.setAttribute('wrap', 'off');
let chip = '', fw = '';
const examples = el('select', { onchange: () => { text.value = forChip(PROFILES[examples.value] ?? '', chip); } }, el('option', { value: '', textContent: '' }));
file.onchange = async () => { if (file.files[0]) text.value = await file.files[0].text(); };
const go = el('button', { type: 'button', className: 'wide', textContent: t('Import and restart'), onclick: async () => {
  const { errors: wrong, body } = fromYaml(forChip(text.value, chip)); errors.replaceChildren(...wrong.slice(0, 8).map((e) => el('li', { textContent: e }))); say.textContent = '';
  if (wrong.length) return;
  if (chip && !fits(body.config.chip, chip)) { say.textContent = t('This profile is for {0}, the device is {1}.', body.config.chip, chip); return; }
  if (fw && tooOld(body.config, fw)) { say.textContent = t('Seasons, moonlight and min_duty need firmware {0} or later: update the device first.', SECOND); return; }
  go.disabled = true;
  try { await send('/api/profile', secret.value, body); say.textContent = t('The device is restarting. Its outputs start from off.'); await back(() => fetch('/api/profile').then((r) => r.json())); location.reload(); } catch (e) { say.textContent = e.status === 401 ? t('Wrong password.') : t('Not done: {0}.', e.message); go.disabled = false; }
} });
document.body.replaceChildren(el('main', {}, el('h1', { className: 'page', textContent: t('First setup') }), el('p', { textContent: t('This device has no configuration yet: no output is driven. Import the YAML profile that describes its wiring, or start from an example.') }),
  el('div', { className: 'pair' }, el('button', { type: 'button', className: 'wide soft', textContent: t('Choose a YAML file'), onclick: () => file.click() }), file), el('label', { className: 'row' }, el('span', { textContent: t('Example') }), examples), text, errors,
  el('label', { className: 'row' }, el('span', { textContent: t('Device password') }), secret), el('p', { className: 'note', textContent: t('The first password is heliarch.') }), go, say));
fetch('/api/profile').then((r) => r.json()).then((x) => { chip = x.chip; fw = x.fw; }).catch(() => {}).finally(() => {
  for (const [id, y] of Object.entries(PROFILES)) { const { errors: wrong, body } = fromYaml(forChip(y, chip)); if (!wrong.length && (!chip || fits(body.config.chip, chip))) examples.append(el('option', { value: id, textContent: t(parse(y).name) })); }
});
