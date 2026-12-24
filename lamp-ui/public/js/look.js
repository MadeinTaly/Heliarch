'use strict';
// Soprannome accanto al marchio, tema e icona: come vestirsi lo dice web/look.mjs (qui xaBrand, js/brand.js). L'ultimo letto resta
// nel browser: niente lampo di blu all'apertura.
(function () {
  const logo = new URL('../icons/logo.svg', document.currentScript.src).href, KEY = 'xaqua.look';
  let look = {}, page = '';
  try { look = JSON.parse(localStorage.getItem(KEY)) || {}; } catch (e) { /* cache rovinata */ }

  function show() {
    const { nick, emblem, title } = xaBrand.dress(look, logo);
    document.querySelector('meta[name=apple-mobile-web-app-title]').content = title;
    document.querySelectorAll('.tank-nick').forEach((e) => {
      const face = e.querySelector('img');
      e.hidden = !nick;
      e.querySelector('span').textContent = nick;
      face.hidden = !emblem;
      if (emblem) face.src = emblem;
    });
    document.querySelectorAll('.app-icon').forEach((e) => { e.src = document.querySelector('link[rel=apple-touch-icon]').href; });
    document.title = page ? title + ' - ' + page : title;
  }
  window.xaLook = {
    tank: () => look.tank ?? null,
    has: (feature) => look.features?.[feature] !== false,   // features del profilo; il resto lo nasconde pages.css
    picker: (t, save, fail) => xaBrand.picker({ look, logo, t, save, fail }),
    page(name) { page = name; show(); },
    async load() {
      look = await (await fetch('/api/look')).json();
      try { localStorage.setItem(KEY, JSON.stringify(look)); } catch (e) { /* finestra privata */ }
      show();
      return look;
    }
  };
  show();
  addEventListener('load', () => xaLook.load().catch(() => {}));
})();
