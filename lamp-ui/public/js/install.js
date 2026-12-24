'use strict';
// Il manifest lo scrive look.js, con nome, colori e icona della lampada.
(function () {
  // Il prompt nativo arriva solo su HTTPS: sull'IP della lampada di solito no, e la home mostra i passi a mano.
  let deferred = null;
  const changed = () => window.dispatchEvent(new Event('xa:install'));
  window.addEventListener('beforeinstallprompt', (e) => { e.preventDefault(); deferred = e; changed(); });
  window.addEventListener('appinstalled', () => { deferred = null; localStorage.setItem('xaqua.installHidden', '1'); changed(); });
  window.xaInstall = {
    installed: () => matchMedia('(display-mode: standalone)').matches || navigator.standalone === true,
    async prompt() {
      if (!deferred) return false;
      const e = deferred; deferred = null;
      await e.prompt();
      return true;
    }
  };
})();
