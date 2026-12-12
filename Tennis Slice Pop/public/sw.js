'use strict';

const CACHE_NAME = 'tennis-slice-pop-v138';
const APP_VERSION = 'tennis-slice-pop-130';
const APP_SHELL = [
  './index.html',
  './pwa-update.js?v=tennis-slice-pop-130',
  './styles.css?v=tennis-slice-pop-130',
  './ranking.css?v=tennis-slice-pop-130',
  './court.css?v=tennis-slice-pop-130',
  './court-surfaces.css?v=tennis-slice-pop-130',
  './intro.css?v=tennis-slice-pop-130',
  './intro-quotes.js?v=tennis-slice-pop-130',
  './intro.js?v=tennis-slice-pop-130',
  './i18n.js?v=tennis-slice-pop-130',
  './settings.js?v=tennis-slice-pop-130',
  './court-theme.js?v=tennis-slice-pop-130',
  './ranking-core.js?v=tennis-slice-pop-130',
  './ranked-replay.js?v=tennis-slice-pop-130',
  './profile.js?v=tennis-slice-pop-130',
  './progress.js?v=tennis-slice-pop-130',
  './vendor/supabase.js?v=tennis-slice-pop-130',
  './vendor/LICENCES.txt',
  './auth.js?v=tennis-slice-pop-130',
  './ranking-config.js?v=tennis-slice-pop-130',
  './friends.js?v=tennis-slice-pop-130',
  './challenges.js?v=tennis-slice-pop-130',
  './ranking-ui.js?v=tennis-slice-pop-130',
  './game.js?v=tennis-slice-pop-130',
  './manifest.json?v=tennis-slice-pop-130',
  './icon.svg?v=tennis-slice-pop-130',
  './assets/stadium-desktop.jpg',
  './assets/stadium-mobile.jpg',
  './assets/court-clay.jpg',
  './assets/court-grass.jpg',
  './assets/court-hard.jpg',
  './assets/wear-clay.png',
  './assets/wear-grass.png',
  './assets/wear-hard.png',
  './assets/ball-felt.png',
  './assets/ball-ace-felt.png',
  './assets/ball-out-felt.png',
  './assets/appnoia-logo.png',
  './assets/court-groove.wav',
  './icons/icon-192.png?v=tennis-slice-pop-130',
  './icons/icon-512.png?v=tennis-slice-pop-130',
  './icons/icon-maskable-192.png?v=tennis-slice-pop-130',
  './icons/icon-maskable-512.png?v=tennis-slice-pop-130',
  './icons/apple-touch-icon.png?v=tennis-slice-pop-130',
  './fonts/oswald-variable.ttf',
  './fonts/share-tech-mono-regular.ttf',
  './fonts/unbounded-variable.ttf',
  './fonts/TwemojiCountryFlags.woff2',
  './fonts/LICENCE-TwemojiCountryFlags.md',
];

self.addEventListener('message', event => {
  if (event.data?.type === 'slice-pop:version') {
    event.ports[0]?.postMessage({ version: APP_VERSION });
  }
});

self.addEventListener('install', event => {
  event.waitUntil(
    caches.open(CACHE_NAME)
      .then(cache => cache.addAll(APP_SHELL))
      .then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', event => {
  event.waitUntil(
    caches.keys()
      .then(keys => Promise.all(
        keys
          .filter(key => /^(?:(?:tennis-)?slice|ace)-pop-/.test(key) && key !== CACHE_NAME)
          .map(key => caches.delete(key))
      ))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', event => {
  const request = event.request;
  const url = new URL(request.url);
  if (request.method !== 'GET' || url.origin !== self.location.origin) return;

  if (request.mode === 'navigate') {
    event.respondWith(
      fetch(request)
        .then(response => {
          if (response.ok) {
            event.waitUntil(
              caches.open(CACHE_NAME)
                .then(cache => cache.put('./index.html', response.clone()))
            );
          }
          return response;
        })
        .catch(async () => {
          const cache = await caches.open(CACHE_NAME);
          return (await cache.match(request)) || cache.match('./index.html');
        })
    );
    return;
  }

  event.respondWith(
    caches.match(request)
      .then(cached => cached || fetch(request).then(response => {
        if (response.ok) {
          event.waitUntil(
            caches.open(CACHE_NAME)
              .then(cache => cache.put(request, response.clone()))
          );
        }
        return response;
      }))
  );
});
