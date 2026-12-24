'use strict';
// Manifest generato qui: la pagina vive sull'IP dell'ESP, l'UI su GitHub Pages, e start_url deve stare sull'origine dell'ESP.
(function () {
  const link = document.createElement('link');
  let made = '';
  function manifest() {
    const png = (size, more) => ({ src: xaLook.icon('icon-' + size + '.png'), sizes: size + 'x' + size, type: 'image/png', ...more });
    const text = JSON.stringify({
      name: xaLook.title(), short_name: xaLook.title(), start_url: location.origin + '/', scope: location.origin + '/',
      display: 'standalone', background_color: xaLook.bar(), theme_color: xaLook.bar(),
      icons: [png(192), png(512), png(512, { purpose: 'maskable' })]
    });
    if (text === made) return;
    made = text;
    link.href = URL.createObjectURL(new Blob([text], { type: 'application/manifest+json' }));
  }
  link.rel = 'manifest';
  manifest();
  document.head.append(link);
  window.addEventListener('xa:look', manifest);   // nome e tema arrivano dalla lampada, o cambiano nelle opzioni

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
