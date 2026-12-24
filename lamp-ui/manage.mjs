// Configurazione e aggiornamenti della plafoniera: la pagina e' quella di app/, qui si aggiungono nomi e giornate salvate.
import { firmware } from '../app/firmware.mjs';
import { manage } from '../app/manage.mjs';
import { fromSteps } from '../web/day.mjs';
import { t } from '../web/i18n.mjs';
import { send, useFetch } from '../web/update.mjs';

const NAMES = { Amber: 'amber', Blue: 'blue', White: 'white' }, el = (tag, props = {}, ...kids) => { const e = Object.assign(document.createElement(tag), props); e.append(...kids); return e; };

export async function mount(box, redrawn) {
  useFetch(window.xaFetch);
  const plain = async (method, path, body, password) => {
    if (password !== undefined) return send(path, password, body);
    const r = await window.xaFetch(path, method === 'GET' ? {} : { method, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
    if (!r.ok) throw Object.assign(new Error(`HTTP ${r.status}`), { status: r.status });
    return r.json();
  };
  const first = await plain('GET', '/api/profile').catch(() => null);
  const bridge = !first ? null : first.simulated ? plain : await firmware(plain).catch(() => null);
  async function request(method, path, body, password) {
    if (!bridge) throw new Error('firmware');
    const r = await bridge(method, path, body, password);
    if (`${method} ${path}` !== 'GET /api/profile' || !r.profile) return r;
    const { days = [], reel } = await plain('GET', '/api/days').catch(() => ({})), { FASCE, ASSETS } = { FASCE: window.PAGE_DATA.sm.fasce, ASSETS: window.PAGE_DATA.sm.models };
    const label = (s) => s.label || FASCE.find((f) => f.key === s.fascia)?.label || ASSETS.find((a) => a.id === s.modelId && !a.custom)?.label;
    for (const p of r.profile.schedule?.points ?? []) { const s = reel?.selection?.find((x) => x.time === p.at), name = s && label(s); if (name) p.name = name; }
    const presets = days.map((d, i) => ({ id: `day_${i + 1}`, label: d.name, points: fromSteps(window.XA.composeSchedule(d.fasce).ColorTransitionList, NAMES) }));
    if (presets.length) r.profile.presets = presets; else delete r.profile.presets;
    return r;
  }
  const look = () => plain('GET', '/api/look').catch(() => ({})), now = await look();
  box.replaceChildren(...manage({ el, t, request, redrawn, icon: async () => (await look()).icon, drawn: now.nickname !== undefined && now.features?.preview !== false }));
}
