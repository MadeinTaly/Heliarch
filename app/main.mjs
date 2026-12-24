import { http, start } from './app.mjs';
import { firmware } from './firmware.mjs';

// Three homes: the playground answers in place of a device; a device that follows SPEC.md; one that runs firmware/.
const host = window !== window.parent && window.frameElement ? window.parent.heliarch : null, here = window.HELIARCH_BASE ?? location.href;
const scenes = new URL(host || window.HELIARCH_BASE ? '../scene/' : 'scene/', here).href;
const request = host ? host.request : await http('GET', '/api/device').then(() => http, () => firmware(http));
start(document.getElementById('app'), request, host?.speak, scenes, new URL('logo.svg', here).href).then((app) => host?.ready(app));
