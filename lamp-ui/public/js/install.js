'use strict';
// Manifest generato qui: la pagina vive sull'IP dell'ESP, l'UI su GitHub Pages, e start_url deve stare sull'origine dell'ESP.
(function () {
  const base = new URL('../icons/', document.currentScript.src).href;
  const manifest = {
    name: xaLook.title(), short_name: xaLook.title(), start_url: location.origin + '/', scope: location.origin + '/',
    display: 'standalone', background_color: xaLook.bar(), theme_color: xaLook.bar(),
    icons: [
      { src: base + 'icon-192.png', sizes: '192x192', type: 'image/png' },
      { src: base + 'icon-512.png', sizes: '512x512', type: 'image/png' },
      { src: base + 'icon-maskable-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' }
    ]
  };
  const link = document.createElement('link');
  link.rel = 'manifest';
  link.href = URL.createObjectURL(new Blob([JSON.stringify(manifest)], { type: 'application/manifest+json' }));
  document.head.append(link);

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
