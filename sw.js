'use strict';
const CACHE = 'bookfold-shell-v2';
const FILES = ['./', './index.html', './style.css', './app.js', './epub.js', './adapter.js', './manifest.webmanifest', './icon-192.png', './icon-512.png', './apple-touch-icon.png'];
const url = path => new URL(path, self.registration.scope).href;
self.addEventListener('install', event => {
  event.waitUntil((async () => {
    const cache = await caches.open(CACHE);
    // Fetch every resource before writing, so incomplete installations aren't marked ready.
    const responses = await Promise.all(FILES.map(async file => {
      const response = await fetch(new Request(url(file), { cache: 'reload', credentials: 'same-origin', redirect: 'error' }));
      if (!response.ok || response.type === 'opaque') throw new Error('Offline asset unavailable');
      return [url(file), response];
    }));
    await Promise.all(responses.map(([key, response]) => cache.put(key, response)));
    await self.skipWaiting();
  })());
});
self.addEventListener('activate', event => {
  event.waitUntil((async () => {
    for (const name of await caches.keys()) if (name.startsWith('bookfold-shell-') && name !== CACHE) await caches.delete(name);
    await self.clients.claim();
  })());
});
self.addEventListener('fetch', event => {
  const requestURL = new URL(event.request.url);
  if (event.request.method !== 'GET' || requestURL.origin !== self.location.origin) return;
  event.respondWith((async () => {
    const cache = await caches.open(CACHE);
    const request = event.request.mode === 'navigate' ? url('./index.html') : event.request;
    const cached = await cache.match(request);
    return cached || fetch(event.request);
  })());
});
self.addEventListener('message', event => {
  if (event.data?.type !== 'CHECK_OFFLINE') return;
  event.waitUntil((async () => {
    const cache = await caches.open(CACHE);
    const matches = await Promise.all(FILES.map(file => cache.match(url(file))));
    event.ports[0]?.postMessage({ ready: matches.every(Boolean), version: CACHE });
  })());
});
