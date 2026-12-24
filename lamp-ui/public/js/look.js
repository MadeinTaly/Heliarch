'use strict';
// Soprannome accanto al marchio, e tema. L'ultimo letto resta nel browser: niente lampo di blu all'apertura.
(function () {
  const icons = new URL('../icons/', document.currentScript.src).href, KEY = 'xaqua.look';
  const BARS = { heliarch: '#0a1230', marine: '#04202c', discus: '#1a0f0a' };
  let look = {}, page = '';
  try { look = JSON.parse(localStorage.getItem(KEY)) || {}; } catch (e) { /* cache rovinata */ }
  const theme = () => (Object.hasOwn(BARS, look.theme) ? look.theme : 'heliarch');
  const nick = () => (look.nickname || '').toLocaleUpperCase();
  const title = () => (nick() ? 'Heliarch ' + nick() : 'Heliarch');

  const icon = (f) => icons + (theme() === 'heliarch' ? '' : theme() + '/') + f;   // il marchio col pesce del tema

  function show() {
    document.documentElement.dataset.theme = theme();
    document.querySelector('meta[name=theme-color]').content = BARS[theme()];
    document.querySelector('meta[name=apple-mobile-web-app-title]').content = title();
    document.querySelectorAll('.tank-nick').forEach((e) => {
      const face = e.querySelector('img');
      e.hidden = !nick();
      e.querySelector('span').textContent = nick();
      face.hidden = theme() === 'heliarch';
      if (!face.hidden) face.src = icons + theme() + '.svg';
    });
    [['icon', 'icon.svg'], ['apple-touch-icon', 'apple-touch-icon.png']].forEach(([rel, f]) => { document.querySelector('link[rel=' + rel + ']').href = icon(f); });
    document.querySelectorAll('.app-icon').forEach((e) => { e.src = icon('icon-192.png'); });
    document.title = page ? title() + ' - ' + page : title();
  }
  window.xaLook = {
    title, icon, bar: () => BARS[theme()], tank: () => look.tank ?? null,
    page(name) { page = name; show(); },
    async load() {
      look = await (await fetch('/api/look')).json();
      try { localStorage.setItem(KEY, JSON.stringify(look)); } catch (e) { /* finestra privata */ }
      show();
      dispatchEvent(new Event('xa:look'));
      return look;
    }
  };
  show();
  addEventListener('load', () => xaLook.load().catch(() => {}));
})();
