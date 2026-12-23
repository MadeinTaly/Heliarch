'use strict';

// Read-only ambient light: reuse page reads and poll only when no page supplies color.
(function () {
  const root = document.documentElement;
  const nativeFetch = window.fetch.bind(window);
  let lastRead = 0;
  let lampOff = false;
  let pending = false;
  let color = null;
  const valid = value => value !== null && value !== undefined && value !== '' && Number.isFinite(Number(value));
  const level = value => Math.max(0, Math.min(100, Number(value))) / 100;

  function paint() {
    if (!color || lampOff) {
      root.style.setProperty('--water-strength', '0');
      return;
    }
    const a = level(color.Amber), b = level(color.Blue), w = level(color.White);
    const peak = Math.max(a, b, w) / 100 || 1;
    root.style.setProperty('--water-color', lightRgb(a / peak, b / peak, w / peak));
    root.style.setProperty('--water-strength', String(Math.min(1, Math.max(a, b, w))));
  }

  function accept(data) {
    if (data && ['Amber', 'Blue', 'White'].every(key => valid(data[key]))) {
      color = data;
      lastRead = Date.now();
      paint();
    } else {
      color = null;
      paint();
    }
  }

  window.fetch = function (input, init) {
    const path = typeof input === 'string' ? input.split('?')[0] : '';
    const method = (init && init.method || 'GET').toUpperCase();
    const colorRead = method === 'GET' && ['/api/home', '/api/color'].includes(path);
    return nativeFetch(input, init).then(response => {
      if (colorRead && !response.ok) accept(null);
      if (response.ok && ['/api/home', '/api/color', '/api/power'].includes(path)) {
        response.clone().json().then(data => {
          if (path === '/api/home' && method === 'GET') {
            lampOff = !!data.lampOff;
            accept(data.color);
          } else if (path === '/api/color' && method === 'GET') {
            accept(data);
          } else if (path === '/api/power') {
            if (method === 'GET' && typeof data.lampOff === 'boolean') lampOff = data.lampOff;
            else if (method === 'POST' && data.ok && init && typeof init.body === 'string') {
              const body = JSON.parse(init.body);
              if (typeof body.on === 'boolean') lampOff = !body.on;
            }
            paint();
          }
        }).catch(() => { if (colorRead) accept(null); });
      }
      return response;
    }).catch(error => {
      if (colorRead) accept(null);
      throw error;
    });
  };

  async function refresh() {
    if (pending || document.hidden || window.liveState || Date.now() - lastRead < 25000) return;
    pending = true;
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 6000);
    try {
      const response = await nativeFetch('/api/home', { signal: controller.signal });
      if (!response.ok) throw new Error('Color unavailable');
      const data = await response.json();
      lampOff = !!data.lampOff;
      accept(data.color);
    } catch (error) { accept(null); }
    finally { clearTimeout(timeout); pending = false; }
  }

  // The home already polls the same cached snapshot: refresh() skips while it is open.
  setTimeout(refresh, 1500);
  setInterval(refresh, 30000);
  document.addEventListener('visibilitychange', () => {
    root.classList.toggle('water-paused', document.hidden);
    refresh();
  });
})();
