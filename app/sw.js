/* 低语 · 传讯字卡 —— Service Worker
 * 策略：预缓存 cache-first；导航回落 ./index.html；整包同版本。
 * 不 skipWaiting / clients.claim：写字途中不换资源，交给下次冷启动。
 */
'use strict';

var CACHE = 'whisper-v3-20261130';

var PRECACHE = [
  './',
  './index.html',
  './manifest.webmanifest',

  './css/theme.css',
  './css/base.css',
  './css/anim.css',
  './css/page-decks.css',
  './css/page-settings.css',
  './css/gift-card.css',
  './css/page-chat.css',
  './css/page-starmap.css',
  './css/rite.css',
  './css/guide.css',
  './css/backup.css',

  './js/rng.js',
  './js/starfield.js',
  './js/candle.js',
  './js/storage.js',
  './js/db.js',
  './js/deck-builtin.js',
  './js/gift-icons.js',
  './js/gift-card.js',
  './js/engine.js',
  './js/chat.js',
  './js/ui.js',
  './js/sfx.js',
  './js/decks.js',
  './js/rite.js',
  './js/guide.js',
  './js/settings.js',
  './js/backup.js',
  './js/starmap.js',
  './js/app.js',
  './js/pwa.js',

  './icons/icon-192.png',
  './icons/icon-512.png',
  './icons/icon-maskable-512.png',
  './icons/apple-touch-icon-180.png'
];

self.addEventListener('install', function (event) {
  event.waitUntil(
    caches.open(CACHE).then(function (cache) {
      return cache.addAll(PRECACHE);
    })
  );
});

self.addEventListener('activate', function (event) {
  event.waitUntil(
    caches.keys().then(function (keys) {
      return Promise.all(
        keys
          .filter(function (k) { return k !== CACHE && k.indexOf('whisper-') === 0; })
          .map(function (k) { return caches.delete(k); })
      );
    })
  );
});

self.addEventListener('fetch', function (event) {
  var req = event.request;
  if (req.method !== 'GET') return;

  var url;
  try { url = new URL(req.url); } catch (e) { return; }
  if (url.origin !== self.location.origin) return;

  /* 导航：先给缓存里的外壳，离线也能开 */
  if (req.mode === 'navigate') {
    event.respondWith(
      caches.match('./index.html', { ignoreSearch: true }).then(function (hit) {
        return hit || fetch(req);
      })
    );
    return;
  }

  event.respondWith(
    caches.match(req).then(function (hit) {
      if (hit) return hit;
      return fetch(req).then(function (res) {
        if (res && res.ok && res.type === 'basic') {
          var copy = res.clone();
          caches.open(CACHE).then(function (cache) { cache.put(req, copy); }).catch(function () {});
        }
        return res;
      });
    })
  );
});
