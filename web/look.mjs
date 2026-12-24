// How a device tells itself apart: a nickname next to the brand, and a theme. A theme is colours in app.css plus an emblem in brand/.
export const THEMES = { heliarch: { label: 'Heliarch', bar: '#0a1230' }, marine: { label: 'Marine', emblem: 'marine.svg', bar: '#04202c' }, discus: { label: 'Discus', emblem: 'discus.svg', bar: '#1a0f0a' } };

// The icon on a phone carries the emblem too. The manifest is made here because the page lives on the device and the app elsewhere.
let made = '';
function install(key, bar, title, logo) {
  const base = new URL(key === 'heliarch' ? '.' : `${key}/`, new URL(logo, location.href)).href, home = new URL('.', location.href).href;
  const link = (rel) => document.querySelector(`link[rel="${rel}"]`) ?? document.head.appendChild(Object.assign(document.createElement('link'), { rel }));
  const png = (size, more) => ({ src: `${base}icon-${size}.png`, sizes: `${size}x${size}`, type: 'image/png', ...more });
  link('icon').href = `${base}icon.svg`; link('apple-touch-icon').href = `${base}apple-touch-icon.png`;
  const manifest = JSON.stringify({ name: title, short_name: title, start_url: home, scope: home, display: 'standalone', background_color: bar, theme_color: bar, icons: [png(192), png(512), png(512, { purpose: 'maskable' })] });
  if (manifest !== made) { made = manifest; link('manifest').href = URL.createObjectURL(new Blob([manifest], { type: 'application/manifest+json' })); }
}

// Dresses the page and returns what to write on it. `logo` is the address of logo.svg: the emblems sit next to it.
export function dress({ nickname, theme }, logo) {
  const key = theme in THEMES ? theme : 'heliarch', { emblem, bar } = THEMES[key], nick = (nickname ?? '').toLocaleUpperCase();
  document.documentElement.dataset.theme = key;
  document.querySelector('meta[name=theme-color]')?.setAttribute('content', bar);
  const title = nick ? `Heliarch ${nick}` : 'Heliarch'; install(key, bar, title, logo);
  return { nick, emblem: emblem && new URL(emblem, new URL(logo, location.href)).href, title };
}
