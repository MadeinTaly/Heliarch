// Stub dell'ESP: carica questo file da ui_url. Scarica l'interfaccia (site/index.html, generata da build.js)
// e sostituisce il documento. Se qualcosa va storto, /mini dell'ESP.
(() => {
  window.XAQUA_OK = true;
  // Senza NTP (niente Internet) l'ESP non sa l'ora: il browser gliela passa, lui la usa solo se gli manca.
  fetch('/api/time', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ epoch: Math.floor(Date.now() / 1000), soft: true }) }).catch(() => {});
  const BASE = new URL('.', document.currentScript.src).href + 'site/';
  fetch(BASE + 'index.html', { cache: 'no-cache' })
    .then((r) => { if (!r.ok) throw new Error('HTTP ' + r.status); return r.text(); })
    .then((html) => { document.open(); document.write(html.replaceAll('@@BASE@@', BASE)); document.close(); })
    .catch(() => { location.href = '/mini'; });
})();
