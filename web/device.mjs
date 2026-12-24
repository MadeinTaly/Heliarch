// What a device loads as its page: the app, from here, talking to the device itself. The address of this file is the base.
const base = new URL('.', document.currentScript.src).href;
window.HELIARCH_OK = true; window.HELIARCH_BASE = new URL('../app/', base).href;
document.title = 'Heliarch';
document.head.append(...[['stylesheet', 'app.css'], ['icon', 'icon.svg']].map(([rel, f]) => Object.assign(document.createElement('link'), { rel, href: window.HELIARCH_BASE + f })));
document.head.append(Object.assign(document.createElement('meta'), { name: 'theme-color', content: '#0a1230' }));
document.body.removeAttribute('style'); document.body.replaceChildren(Object.assign(document.createElement('div'), { id: 'app' }));
import(`${window.HELIARCH_BASE}app.js`).catch(() => { location.href = '/mini'; });
