'use strict';
// Cambio pagina senza reload: clona <template id="page-..."> nel contenuto e avvia Pages[nome](ctx).
// Uscendo, i timer di ctx.every e i listener registrati con ctx.signal si fermano da soli.

(function () {
  const main = document.getElementById('page-content');
  let leave = null;      // pulizia della pagina aperta
  let pageCtx = {};

  // '#/color' -> 'color'; tutto il resto -> 'home'.
  function pageOf(hash) {
    const name = hash.slice(2) || 'home';
    return Object.hasOwn(Pages, name) ? name : 'home';
  }

  function markNav(name) {
    const href = name === 'home' ? '#/' : '#/' + name;
    document.querySelectorAll('nav a').forEach((a) => {
      const on = a.getAttribute('href') === href;
      if (on) a.setAttribute('aria-current', 'page'); else a.removeAttribute('aria-current');
    });
  }

  function open(name) {
    if (leave) leave();
    const root = document.createElement('div'), ctrl = new AbortController(), timers = [];
    root.append(document.getElementById('page-' + name).content.cloneNode(true));
    leave = () => { ctrl.abort(); timers.forEach(clearInterval); };
    pageCtx = {
      // Cerca nella pagina, non nel documento: una risposta arrivata dopo l'uscita scrive su nodi staccati, senza errori.
      byId: (id) => root.querySelector('#' + id),
      every: (fn, ms) => { timers.push(setInterval(fn, ms)); },
      signal: ctrl.signal,
      unsaved: () => false   // la pagina lo sostituisce se ha modifiche da non perdere
    };
    main.replaceChildren(root);
    markNav(name);
    window.scrollTo(0, 0);
    Pages[name](pageCtx);
    document.getElementById('tank-tag').hidden = name === 'home';
    xaLook.page(name === 'home' ? '' : root.querySelector('h1').textContent);
  }

  window.addEventListener('hashchange', (e) => {
    if (pageCtx.unsaved() && !confirm('Ci sono modifiche non applicate alla lampada: uscendo si perdono. Uscire?')) {
      history.replaceState(null, '', e.oldURL);
      return;
    }
    open(pageOf(location.hash));
    document.getElementById('main-content').focus({ preventScroll: true });
  });
  window.addEventListener('beforeunload', (e) => { if (pageCtx.unsaved()) e.preventDefault(); });

  // Il link "Vai al contenuto" non deve toccare l'hash: e' la rotta.
  document.querySelector('.app-skip-link').onclick = (e) => { e.preventDefault(); document.getElementById('main-content').focus(); };

  open(pageOf(location.hash));
})();
