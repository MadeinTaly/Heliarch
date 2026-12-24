// How a device tells itself apart: a nickname next to the brand, a theme and an icon. A theme is colours in app.css. The icon is
// one of the emblems in brand/ or a picture of the keeper; without a choice it is the one of the theme.
export const THEMES = { heliarch: { label: 'Heliarch', bar: '#0a1230' }, marine: { label: 'Marine', bar: '#04202c' }, discus: { label: 'Discus', bar: '#1a0f0a' } };
export const EMBLEMS = { marine: 'Blue tang', discus: 'Discus' };
const PICTURE = /^data:image\/(webp|png|jpeg);base64,[A-Za-z0-9+/=]+$/, picture = (x) => typeof x === 'string' && PICTURE.test(x);
export const emblemOf = ({ theme, icon }) => (icon === 'none' ? null : picture(icon) || Object.hasOwn(EMBLEMS, icon ?? '') ? icon : Object.hasOwn(EMBLEMS, theme ?? '') ? theme : null);

// The device keeps the icon together with the drawing of the tank, in `tank`.
export function apart(both) { const { icon = '', ...tank } = both ?? {}; return { icon, tank: Object.keys(tank).length ? tank : undefined }; }
export const together = (tank, icon) => ({ ...tank, ...(icon && { icon }) });

const LARGEST = 6144; // bytes of `tank` in the firmware
const load = (src) => new Promise((ok, no) => { const i = new Image(); i.crossOrigin = 'anonymous'; i.onload = () => ok(i); i.onerror = () => no(new Error(src.slice(0, 60))); i.src = src; });
const canvas = (size) => { const c = Object.assign(document.createElement('canvas'), { width: size, height: size }); return [c, c.getContext('2d')]; };
// A picture from the phone becomes the largest square that fits what the drawing leaves free.
async function shrink(file, tank) {
  const image = await createImageBitmap(file), side = Math.min(image.width, image.height), room = Math.min(4096, LARGEST - 32 - new TextEncoder().encode(JSON.stringify(tank ?? {})).length);
  for (const size of [160, 128, 96, 64]) for (const quality of [0.85, 0.7, 0.5]) {
    const [c, x] = canvas(size); x.drawImage(image, (image.width - side) / 2, (image.height - side) / 2, side, side, 0, 0, size, size);
    const webp = c.toDataURL('image/webp', quality), text = webp.startsWith('data:image/webp') ? webp : c.toDataURL('image/jpeg', quality);
    if (text.length <= room) return text;
  }
  throw new Error('too large');
}

// The icon on a phone is the brand with the emblem in front. The manifest is made here because the page lives on the device and
// the app elsewhere; an icon of the keeper goes in it whole, as text.
let made = '', drawn = {};
async function engrave(base, face) {
  if (drawn.face !== face) {
    const [brand, mine] = await Promise.all([`${base}icon-512.png`, face].map(load)), [c, x] = canvas(512);
    x.drawImage(brand, 0, 0, 512, 512); x.beginPath(); x.arc(308, 345, 107, 0, 7); x.fillStyle = '#0a1230'; x.fill();
    x.beginPath(); x.arc(308, 345, 98, 0, 7); x.clip(); x.drawImage(mine, 210, 247, 196, 196);
    drawn = { face, src: c.toDataURL('image/png') };
  }
  return drawn.src;
}
function install(emblem, bar, title, logo) {
  const root = new URL('.', new URL(logo, location.href)).href, home = new URL('.', location.href).href;
  const link = (rel) => document.querySelector(`link[rel="${rel}"]`) ?? document.head.appendChild(Object.assign(document.createElement('link'), { rel }));
  const put = (of) => {
    const png = (size, more) => ({ src: of(`icon-${size}.png`), sizes: `${size}x${size}`, type: 'image/png', ...more });
    const manifest = JSON.stringify({ name: title, short_name: title, start_url: home, scope: home, display: 'standalone', background_color: bar, theme_color: bar, icons: [png(192), png(512), png(512, { purpose: 'maskable' })] });
    if (manifest === made) return;
    made = manifest; link('icon').removeAttribute('type'); link('icon').href = of('icon.svg'); link('apple-touch-icon').href = of('apple-touch-icon.png');
    link('manifest').href = URL.createObjectURL(new Blob([manifest], { type: 'application/manifest+json' }));
  };
  if (!picture(emblem)) return put((f) => root + (emblem ? `${emblem}/` : '') + f);
  engrave(root, emblem).then((src) => put(() => src)).catch(() => put((f) => root + f));
}

// Dresses the page and returns what to write on it. `logo` is the address of logo.svg: the rest of brand/ sits next to it.
const face = (emblem, logo) => (picture(emblem) ? emblem : new URL(emblem ? `${emblem}.svg` : 'icon.svg', new URL(logo, location.href)).href);
export function dress(look, logo) {
  const theme = Object.hasOwn(THEMES, look.theme ?? '') ? look.theme : 'heliarch', { bar } = THEMES[theme], nick = (look.nickname ?? '').toLocaleUpperCase(), emblem = emblemOf(look), title = nick ? `Heliarch ${nick}` : 'Heliarch';
  document.documentElement.dataset.theme = theme;
  document.documentElement.dataset.off = Object.entries(look.features ?? {}).filter(([, on]) => on === false).map(([k]) => k).join(' '); // hidden by the style sheet
  document.querySelector('meta[name=theme-color]')?.setAttribute('content', bar);
  install(emblem, bar, title, logo);
  return { nick, emblem: emblem && face(emblem, logo), title };
}

// The choice of the icon: the brand alone, the emblems, a picture. `save` gets '' when the choice is that of the theme.
export function picker({ look, logo, t, save, fail }) {
  const make = (tag, props, ...kids) => { const e = Object.assign(document.createElement(tag), props); e.append(...kids); return e; };
  const now = emblemOf(look) ?? 'none', usual = emblemOf({ theme: look.theme }) ?? 'none';
  const tile = (value, label) => { const b = make('button', { type: 'button', title: label, ariaLabel: label, onclick: () => save(value === usual ? '' : value) }, make('img', { src: face(value === 'none' ? null : value, logo), alt: '' })); b.setAttribute('aria-pressed', value === now); return b; };
  const file = make('input', { type: 'file', accept: 'image/*', ariaLabel: t('Your picture'), onchange: async () => { const [f] = file.files; file.value = ''; if (f) try { await save(await shrink(f, look.tank)); } catch { fail(t('This picture cannot be used.')); } } });
  const box = make('div', { className: 'icons' }, tile('none', 'Heliarch'), ...Object.entries(EMBLEMS).map(([k, name]) => tile(k, t(name))), ...(picture(now) ? [tile(now, t('Your picture'))] : []), make('label', { title: t('Your picture') }, file, '+'));
  box.setAttribute('role', 'group'); box.setAttribute('aria-label', t('Icon'));
  return box;
}
