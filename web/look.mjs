// How a device tells itself apart: a nickname next to the brand, and a theme. A theme is colours in app.css plus an emblem in brand/.
export const THEMES = { heliarch: { label: 'Heliarch', bar: '#0a1230' }, marine: { label: 'Marine', emblem: 'marine.svg', bar: '#04202c' }, discus: { label: 'Discus', emblem: 'discus.svg', bar: '#1a0f0a' } };

// Dresses the page and returns what to write on it. `logo` is the address of logo.svg: the emblems sit next to it.
export function dress({ nickname, theme }, logo) {
  const key = theme in THEMES ? theme : 'heliarch', { emblem, bar } = THEMES[key], nick = (nickname ?? '').toLocaleUpperCase();
  document.documentElement.dataset.theme = key;
  document.querySelector('meta[name=theme-color]')?.setAttribute('content', bar);
  return { nick, emblem: emblem && new URL(emblem, new URL(logo, location.href)).href, title: nick ? `Heliarch ${nick}` : 'Heliarch' };
}
