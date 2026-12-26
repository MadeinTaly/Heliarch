// The password of a device, for the app: asked only when the device says it is needed, and never kept. What stays in this browser is the
// token the device gives in exchange. Each device has its own, also when Commander shows many from one address.
const el = (tag, props = {}, ...kids) => { const e = Object.assign(document.createElement(tag), props); e.append(...kids); return e; };

export function door({ t, ask = (...a) => fetch(...a), key = `token ${location.pathname}`, store = localStorage, type = dialog }) {
  const kept = { get: () => { try { return store.getItem(key); } catch { return null; } }, set: (v) => { try { if (v) store.setItem(key, v); else store.removeItem(key); } catch { /* private window */ } } };
  let token = kept.get(), asking = null;
  const keep = (v) => { token = v; kept.set(v); };
  const headers = (more) => ({ ...more, ...(token && { Authorization: `Bearer ${token}` }) });

  // A device that has no /api/login wants the token itself.
  // at: another door before that of the device, with an address of its own; it remembers by itself, with a cookie.
  async function enter(password, at) {
    const r = await ask(at ?? 'api/login', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ password }) });
    if (r.status === 404 && !at) return keep(password);
    if (!r.ok) throw new Error(t(r.status === 429 ? 'Too many attempts, wait a moment.' : 'Wrong password.'));
    if (!at) keep((await r.json()).token);
  }
  // Many controls may be refused together: one window for all. true = someone got in.
  const signIn = (whose, at) => { asking ??= type({ t, enter: (password) => enter(password, at), whose }).finally(() => { asking = null; }); return asking; };
  async function go(path, options = {}) {
    const send = () => ask(path, { ...options, headers: headers(options.headers) });
    let r = await send();
    if ((options.method ?? 'GET') === 'GET') return r;
    // Twice at most: between here and the device there may be another door, with a password of its own.
    for (let i = 0; i < 2 && r.status === 401; i++) {
      const { whose, door: at } = await r.clone().json().catch(() => ({})), outer = typeof at === 'string' && /^\/[a-z]/.test(at) ? at : undefined;
      if (token && !outer) keep(null); // it was changed, or is of another time
      if (!await signIn(whose, outer)) break;
      r = await send();
    }
    return r;
  }
  return { go, signIn, signOut: () => keep(null), keep, inside: () => Boolean(token) };
}

function dialog({ t, enter, whose }) {
  return new Promise((done) => {
    let ok = false;
    const secret = el('input', { type: 'password', autocomplete: 'current-password', required: true, ariaLabel: t('Device password') }), said = el('p', { className: 'note' }), yes = el('button', { className: 'wide', textContent: t('Sign in') });
    const box = el('dialog', { className: 'door', ariaLabel: t('Sign in') }, el('form', { onsubmit: async (e) => {
      e.preventDefault(); yes.disabled = true;
      try { await enter(secret.value); ok = true; box.close(); } catch (x) { said.textContent = x.message; secret.select(); } finally { yes.disabled = false; }
    } }, el('p', { textContent: t('Only the owner can change this. Password of {0}:', whose ?? t('the device')) }), secret, said, el('div', { className: 'pair' }, yes, el('button', { type: 'button', className: 'wide soft', textContent: t('Cancel'), onclick: () => box.close() }))));
    said.setAttribute('role', 'alert'); box.onclose = () => { box.remove(); done(ok); };
    document.body.append(box); box.showModal();
  });
}
