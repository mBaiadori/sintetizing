const CACHE_NAME = 'sintetize-pwa-v5';
const PRECACHE_URLS = [
  '/',
  '/index.html',
  '/manifest.webmanifest',
  '/icon-192.svg',
  '/icon-512.svg',
  '/fonts/roboto-latin.woff2',
  '/fonts/roboto-latin-ext.woff2',
  '/fonts/material-symbols-rounded.woff2',
];

self.addEventListener('install', (event) => {
  event.waitUntil(caches.open(CACHE_NAME).then((cache) => cache.addAll(PRECACHE_URLS)));
  self.skipWaiting();
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(keys.filter((k) => k !== CACHE_NAME).map((k) => caches.delete(k))),
      ),
  );
  self.clients.claim();
});

self.addEventListener('fetch', (event) => {
  if (event.request.method !== 'GET') {
    return;
  }
  const url = new URL(event.request.url);
  if (url.origin !== self.location.origin) {
    return;
  }
  if (
    url.pathname.startsWith('/push') ||
    url.pathname.startsWith('/media') ||
    url.pathname.startsWith('/src/') ||
    url.pathname.startsWith('/@') ||
    url.pathname.startsWith('/node_modules/') ||
    url.pathname.startsWith('/packages/')
  ) {
    return;
  }

  // Hashed Vite assets are immutable: serve from cache immediately when available.
  if (url.pathname.startsWith('/assets/')) {
    event.respondWith(
      caches.match(event.request).then((cached) => {
        if (cached) {
          return cached;
        }
        return fetch(event.request).then((response) => {
          if (response.ok) {
            const clone = response.clone();
            void caches.open(CACHE_NAME).then((cache) => cache.put(event.request, clone));
          }
          return response;
        });
      }),
    );
    return;
  }

  // App shell & static files: Stale-While-Revalidate so PWA opens instantaneously.
  event.respondWith(
    caches.match(event.request).then((cached) => {
      const networkFetch = fetch(event.request)
        .then((response) => {
          if (response.ok) {
            const clone = response.clone();
            void caches.open(CACHE_NAME).then((cache) => cache.put(event.request, clone));
          }
          return response;
        })
        .catch(() => cached ?? caches.match('/index.html'));

      if (cached) {
        event.waitUntil(networkFetch);
        return cached;
      }
      return networkFetch;
    }),
  );
});

const MAX_PUSH_BYTES = 2048;

function normalizeSafePath(rawPath) {
  if (typeof rawPath !== 'string') {
    return '/';
  }
  const trimmed = rawPath.trim();
  if (!trimmed.startsWith('/') || trimmed.startsWith('//')) {
    return '/';
  }
  return trimmed;
}

self.addEventListener('push', (event) => {
  let title = 'Sintetize';
  let body = 'Nova atualização importante na sua comunidade.';
  let tag = 'sintetize-alert';
  let safePath = '/';

  if (event.data) {
    try {
      const rawText = event.data.text();
      if (rawText && rawText.length <= MAX_PUSH_BYTES) {
        const parsed = JSON.parse(rawText);
        if (parsed && typeof parsed === 'object') {
          if (typeof parsed.title === 'string' && parsed.title.trim()) {
            title = parsed.title.trim().slice(0, 80);
          }
          if (typeof parsed.body === 'string' && parsed.body.trim()) {
            body = parsed.body.trim().slice(0, 160);
          }
          if (typeof parsed.tag === 'string' && parsed.tag.trim()) {
            tag = parsed.tag.trim().slice(0, 128);
          }
          safePath = normalizeSafePath(parsed.path);
        }
      }
    } catch {
      // Fallback seguro com texto padrão caso payload não seja JSON válido
    }
  }

  event.waitUntil(
    self.registration.showNotification(title, {
      body,
      icon: '/icon-192.png',
      badge: '/icon-192.png',
      tag,
      data: { url: safePath },
    }),
  );
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const rawUrl =
    event.notification.data && typeof event.notification.data.url === 'string'
      ? event.notification.data.url
      : '/';
  const targetUrl = new URL(normalizeSafePath(rawUrl), self.location.origin).href;

  event.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((windowClients) => {
      for (const client of windowClients) {
        if (client.url.startsWith(self.location.origin) && 'focus' in client) {
          return client.focus().then((focused) => {
            if (focused && 'navigate' in focused) {
              return focused.navigate(targetUrl);
            }
            return focused;
          });
        }
      }
      return self.clients.openWindow(targetUrl);
    }),
  );
});
