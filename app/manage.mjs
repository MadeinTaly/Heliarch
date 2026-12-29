// Configuration and updates, as in the options page of any device: export, import, update, go back.
import { resolve } from '../profile/read.mjs';
import { dayOf, fromYaml, overDay, readTank, toYaml } from '../profile/yaml.mjs';
import { together } from '../web/look.mjs';
import { available, back, install, SECOND, tooOld } from '../web/update.mjs';

// `drawn`: the device can keep a drawing of its tank, next to its `icon`; `redrawn` is told when it changes.
export function manage({ el, t, request, runs = true, drawn = false, icon = () => '', redrawn = () => {}, closed = () => false, owner = async () => true }) {
  const say = el('p', { className: 'note' }), box = el('div', { className: 'ask', hidden: true }), bar = el('progress', { max: 1, value: 0, hidden: true }), version = el('p', { className: 'note', textContent: t('Reading the device') });
  say.setAttribute('role', 'status'); bar.setAttribute('aria-label', t('Update in progress'));
  const button = (text, cls, click) => el('button', { type: 'button', className: cls, textContent: text, onclick: click }), row = (...kids) => el('div', { className: 'pair' }, ...kids);
  const why = (e) => (e.status === 401 ? t('Wrong password.') : t('Not done: {0}.', e.message));
  let info = null;

  // One question at a time: what is about to happen, the password, yes or no.
  function ask(text, action, run) {
    const secret = el('input', { type: 'password', autocomplete: 'current-password' }), go = button(action, 'wide', async () => {
      go.disabled = true; say.textContent = '';
      try { await run(secret.value); box.hidden = true; } catch (e) { say.textContent = why(e); go.disabled = false; bar.hidden = true; }
    });
    box.replaceChildren(el('p', { textContent: text }), ...(info?.simulated ? [] : [el('label', { className: 'row' }, el('span', { textContent: t('Device password') }), secret)]), row(go, button(t('Cancel'), 'wide soft', () => { box.hidden = true; })));
    box.hidden = false; box.scrollIntoView({ block: 'nearest' });
  }
  async function restarted(done) { say.textContent = t('The device is restarting. Its outputs start from off.'); info = await back(() => request('GET', '/api/profile')); say.textContent = done(info); show(); }

  const file = el('input', { type: 'file', accept: '.yaml,.yml,.json,text/yaml', hidden: true, onchange: async () => {
    const [f] = file.files; file.value = ''; if (!f) return;
    const text = await f.text(); let whole = text, kept = [];
    // The device is read only for a file with the day alone, and by its owner: a guest's copy would lack the broker.
    if (overDay(text, {}) !== text) {
      try { if (!await owner()) return; whole = overDay(text, (await request('GET', '/api/profile')).profile); } catch (e) { say.textContent = why(e); return; }
      kept = (await request('GET', '/api/days').catch(() => ({}))).mine ?? [];
    }
    const only = whole !== text, { errors, profile, body } = fromYaml(whole, { runs: runs && !info?.simulated });
    // The days people kept stay too, as long as the device has room for them.
    if (body && kept.length && new TextEncoder().encode(JSON.stringify({ ...body.days, mine: kept })).length <= 3800) body.days.mine = kept;
    if (errors.length) { box.hidden = false; box.replaceChildren(el('p', { textContent: t('This file cannot be used. Nothing has changed.') }), el('ul', {}, ...errors.slice(0, 8).map((e) => el('li', { textContent: e })))); return; }
    if (!info?.simulated && info?.fw && tooOld(body?.config, info.fw)) { box.hidden = true; say.textContent = t('Seasons, moonlight and min_duty need firmware {0} or later: update the device first.', SECOND); return; }
    const full = resolve(profile);
    ask(only ? t('{0} points in the day. Pins, channels and network stay as they are. The device restarts, and its lights come back in a minute.', full.schedule?.points.length ?? 0) : t('{0}: {1} outputs, {2} points in the day. It replaces the configuration and the day of this device, which then restarts with its outputs off. Check that the pins match the wiring.', profile.name, full.outputs?.length ?? 0, full.schedule?.points.length ?? 0) + (closed() && (profile.firmware?.access ?? 'open') === 'open' ? ` ${t('This file does not protect the device: afterwards everyone at home can change it.')}` : ''), t('Import and restart'), async (password) => {
      await request('POST', '/api/profile', body ?? { profile }, password);
      // Older firmware keeps the curve and the effects it had, and any would go on with a cycle nobody can see any more.
      if (!info?.simulated) { await restarted((x) => t('Configuration of {0} in use.', x.profile.name)); const now = body?.secrets?.password ?? password; await request('POST', '/api/config', { gamma: body?.config.gamma ?? 1, effects_enabled: body?.config.effects_enabled ?? true }, now).catch(() => {}); if (profile.features?.cycles === false) await request('POST', '/api/fields', { values: { cycle: 'none' } }, now).catch(() => {}); setTimeout(() => location.reload(), 1500); }
    });
  } });
  const sketch = el('input', { type: 'file', accept: '.yaml,.yml,text/yaml', hidden: true, onchange: async () => {
    const [f] = sketch.files; sketch.value = ''; if (!f) return;
    const { errors, tank } = readTank(await f.text());
    if (errors.length) { box.hidden = false; box.replaceChildren(el('p', { textContent: t('This file cannot be used. Nothing has changed.') }), el('ul', {}, ...errors.slice(0, 8).map((e) => el('li', { textContent: e })))); return; }
    draw(tank);
  } });
  const draw = async (tank) => { try { const kept = await icon(); await request('POST', '/api/tank', { tank: tank || kept ? together(tank, tank?.icon ?? kept) : null }); await redrawn(); say.textContent = t(tank ? 'Your tank is in Colour.' : 'Drawing removed.'); } catch (e) { say.textContent = why(e); } };
  const save = async (only) => {
    try {
      if (!await owner()) return; // a guest's copy would lack the broker, and importing it again would lose it
      const { profile } = await request('GET', '/api/profile'), a = el('a', { href: URL.createObjectURL(new Blob([toYaml(only ? dayOf(profile) : profile)], { type: 'text/yaml' })), download: `${profile.id}${only ? '-day' : ''}.yaml` });
      a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 1000); say.textContent = t('Saved as {0}. Edit it and import it again.', a.download);
    } catch (e) { say.textContent = why(e); }
  };
  const updates = el('div', { className: 'pair' });
  async function show() {
    updates.replaceChildren(); version.textContent = info.simulated ? t('Nothing to update here.') : t('Version {0}.', info.fw);
    if (info.simulated) return;
    updates.append(el('a', { href: 'log', target: '_blank', rel: 'noopener', textContent: t('Log of the device') }));
    if (info.revert) updates.append(button(t('Go back to the previous version'), 'wide soft', () => ask(t('The device restarts with the firmware it had before the last update.'), t('Go back'), async (password) => { await request('POST', '/api/revert', {}, password); await restarted((x) => t('Version {0} in use.', x.fw)); })));
    let next; try { next = await available(info); } catch { version.textContent += ` ${t('GitHub cannot be reached from here.')}`; return; }
    if (!next) { version.textContent += ` ${t('It is the latest one.')}`; return; }
    version.textContent += ` ${t('{0} is available.', next.version)}`;
    updates.prepend(button(t('Update to {0}', next.version), 'wide', () => ask(t('This browser downloads version {0} from GitHub and sends it to the device, which restarts with its lights off and brings them back in a minute. If it cannot reach the network, the previous version returns by itself.', next.version), t('Update now'), async (password) => {
      bar.hidden = false; await install(next, password, (k) => { bar.value = k; }); bar.hidden = true;
      await restarted((x) => (x.fw === next.version ? t('Version {0} in use.', x.fw) : t('The device went back to version {0}.', x.fw)));
    })));
    if (next.notes) updates.append(el('a', { href: next.notes, target: '_blank', rel: 'noopener', textContent: t('What is new') }));
  }
  request('GET', '/api/profile').then((x) => { info = x; show(); }, () => { version.textContent = t('This firmware cannot be updated from here yet.'); });
  return [
    ...(drawn ? [el('section', { id: 'drawing' }, el('h2', { textContent: t('Your tank') }), row(button(t('Load the drawing'), 'wide soft', () => sketch.click()), button(t('Remove it'), 'wide soft', () => draw(null))), sketch)] : []),
    el('section', { id: 'config' }, el('h2', { textContent: t('Configuration') }), row(button(t('Export everything'), 'wide soft', () => save(false)), button(t('Export only the day'), 'wide soft', () => save(true))), row(button(t('Import YAML'), 'wide soft', () => file.click())), el('p', { className: 'note', textContent: t('The import takes both: with everything it replaces the configuration, with only the day it leaves pins and network as they are.') }), file),
    el('section', { id: 'update' }, el('h2', { textContent: t('Updates') }), version, updates, bar), box, say
  ];
}
