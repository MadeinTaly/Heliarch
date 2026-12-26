// Commander as an app of the phone or of the computer. A browser offers it by itself only over HTTPS or on this very computer; on a phone at
// home, over HTTP, it takes the menu of the browser, and the page can only say how.
export function offer({ standalone, done, prompt, ios, mobile }) {
  if (standalone || done) return null;
  return prompt ? 'button' : ios ? 'share' : mobile ? 'menu' : null;
}
export const seen = (win = window) => {
  const nav = win.navigator, ua = nav.userAgent ?? '', ios = /iPhone|iPad|iPod/.test(ua) || (/Macintosh/.test(ua) && nav.maxTouchPoints > 1);
  return { standalone: ['standalone', 'fullscreen', 'minimal-ui'].some((m) => win.matchMedia(`(display-mode: ${m})`).matches) || nav.standalone === true, ios, mobile: ios || /Android|Mobile/.test(ua) };
};
// `draw` is told every time something changes.
export function watch(draw, win = window) {
  let prompt = null; const kept = (v) => { try { return v === undefined ? win.localStorage.getItem('app') : win.localStorage.setItem('app', v); } catch { return null; } };
  win.addEventListener('beforeinstallprompt', (e) => { e.preventDefault(); prompt = e; if (kept() === 'installed') kept('closed'); draw(); }); // it asks again only when it is not installed any more
  win.addEventListener('appinstalled', () => { prompt = null; kept('installed'); draw(); });
  return {
    // The banner goes for good when closed; the link at the bottom stays, as long as there is something to install.
    banner: () => offer({ ...seen(win), prompt, done: Boolean(kept()) }), link: () => offer({ ...seen(win), prompt, done: kept() === 'installed' }),
    close: () => { kept('closed'); draw(); },
    async install() { const p = prompt; if (!p) return; prompt = null; await p.prompt(); const { outcome } = await p.userChoice ?? {}; if (outcome === 'accepted') kept('installed'); draw(); }
  };
}
