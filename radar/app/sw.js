/* Salone Health Watch Radar service worker: works offline, refreshes forecasts, and alerts when district risk rises.
   (c) 2026 Dr. Abdul Joseph Fofanah (Dr Aajay). All rights reserved. */
const VERSION = '9dcc2c2c93';
const SHELL = 'radar-shell-' + VERSION, DATA = 'radar-data', PREFS = 'radar-prefs';
const FILES = ['./', './index.html', './manifest.webmanifest', './icons/icon-192.png', './icons/icon-512.png',
               './icons/maskable-192.png', './icons/apple-touch-icon.png', './data.json', '../config.js', '../facilities.json'];

self.addEventListener('install', e => {
  e.waitUntil(caches.open(SHELL).then(c => c.addAll(FILES)).then(() => self.skipWaiting()));
});
self.addEventListener('activate', e => {
  e.waitUntil(caches.keys().then(keys => Promise.all(keys.filter(k => k.startsWith('radar-shell-') && k !== SHELL)
    .map(k => caches.delete(k)))).then(() => self.clients.claim()));
});

// network first for forecasts and settings (fresh when online, cached when not); cache first for the app shell
self.addEventListener('fetch', e => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET' || url.origin !== location.origin) return;
  if (url.pathname.endsWith('/data.json') || url.pathname.endsWith('/config.js')) {
    e.respondWith(fetch(e.request).then(r => { const copy = r.clone(); caches.open(DATA).then(c => c.put(e.request, copy)); return r; })
      .catch(() => caches.match(e.request)));
    return;
  }
  e.respondWith(caches.match(e.request, { ignoreSearch: true }).then(hit => hit || fetch(e.request).then(r => {
    if (r.ok && url.pathname.includes('/app/')) { const copy = r.clone(); caches.open(SHELL).then(c => c.put(e.request, copy)); }
    return r;
  }).catch(() => caches.match('./index.html'))));
});

// background check (Android, installed app): refresh forecasts and notify if the chosen district's risk went up
async function checkRisk() {
  const prefs = await (await caches.open(PREFS)).match('./__prefs');
  if (!prefs) return;
  const p = await prefs.json();
  if (!p.alerts || p.district == null) return;
  const r = await fetch('./data.json', { cache: 'no-store' });
  if (!r.ok) return;
  (await caches.open(DATA)).put('./data.json', r.clone());
  const d = await r.json(), now = d.risk[p.district], seen = p.seen || [];
  const up = d.diseases.map((x, k) => [x, now[k], seen[k] ?? 0]).filter(([, a, b]) => a >= 2 && a > b);
  if (up.length && d.asof !== p.seenAsof) {
    const LV = ['Low', 'Moderate', 'High', 'Very high'];
    await self.registration.showNotification('Health risk rising in ' + d.districts[p.district].name, {
      body: up.map(([x, a]) => `${x.label}: ${LV[a]}`).join(' · ') + '. Tap for what to do.',
      icon: './icons/icon-192.png', badge: './icons/icon-192.png', tag: 'radar-risk', data: { url: './#today' } });
    p.seen = now; p.seenAsof = d.asof;
    (await caches.open(PREFS)).put('./__prefs', new Response(JSON.stringify(p)));
  }
}
self.addEventListener('periodicsync', e => { if (e.tag === 'radar-risk') e.waitUntil(checkRisk()); });
self.addEventListener('message', e => { if (e.data === 'check-risk') e.waitUntil(checkRisk()); });
self.addEventListener('notificationclick', e => {
  e.notification.close();
  e.waitUntil(self.clients.matchAll({ type: 'window' }).then(ws => ws.length ? ws[0].focus() : self.clients.openWindow(e.notification.data?.url || './')));
});
