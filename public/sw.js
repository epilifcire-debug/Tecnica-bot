// Service worker do painel: guarda só a casca (HTML, CSS, JS, ícones). A API nunca vai para o cache.
const VERSAO = new URL(self.location.href).searchParams.get('v') || '0';
const CACHE = `bot-tecnica-${VERSAO}`;
const CASCA = ['/', '/index.html', '/app.css', '/app.js', '/transicoes-login.js', '/offline.html', '/404.html', '/erro.html', '/icons/logo.svg', '/icons/icon-192.png', '/manifest.webmanifest'];

self.addEventListener('install', (e) => e.waitUntil(caches.open(CACHE).then((c) => c.addAll(CASCA))));
self.addEventListener('activate', (e) => e.waitUntil(
  caches.keys().then((ks) => Promise.all(ks.filter((k) => k.startsWith('bot-tecnica-') && k !== CACHE).map((k) => caches.delete(k)))).then(() => self.clients.claim()),
));
self.addEventListener('message', (e) => { if (e.data === 'atualizar') self.skipWaiting(); });
self.addEventListener('fetch', (e) => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET' || url.origin !== location.origin || url.pathname.startsWith('/api/') || url.pathname === '/health') return;
  if (e.request.mode === 'navigate') {
    e.respondWith(fetch(e.request).catch(async () => (await caches.match('/offline.html')) || Response.error()));
    return;
  }
  e.respondWith(caches.match(e.request).then((r) => r || fetch(e.request)));
});
