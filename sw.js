'use strict';

var CACHE_NAME = 'tension-pwa-v6.2';
var PRECACHE_URLS = [
  './',
  './index.html',
  './style.css',
  './i18n-ru.js',
  './i18n-en.js',
  './i18n-lt.js',
  './waterbodies.js',
  './campaign-data.js',
  './keepnet-stats.js',
  './challenge-modes.js',
  './audio.js',
  './game.js',
  './manifest.webmanifest',
  './icons/icon.svg',
  './icons/icon-192.png',
  './icons/icon-512.png',
  './reference-card.html',
  './reference-card-en.html',
  './reference-card-lt.html'
];

self.addEventListener('install', function (event) {
  event.waitUntil(
    caches.open(CACHE_NAME).then(function (cache) {
      return cache.addAll(PRECACHE_URLS);
    }).then(function () {
      return self.skipWaiting();
    })
  );
});

self.addEventListener('activate', function (event) {
  event.waitUntil(
    caches.keys().then(function (keys) {
      return Promise.all(
        keys.filter(function (k) { return k !== CACHE_NAME; }).map(function (k) {
          return caches.delete(k);
        })
      );
    }).then(function () {
      return self.clients.claim();
    })
  );
});

self.addEventListener('fetch', function (event) {
  var req = event.request;
  if (!req || req.method !== 'GET') return;
  if (req.url.indexOf('http://') !== 0 && req.url.indexOf('https://') !== 0) return;

  event.respondWith(
    fetch(req).then(function (networkResp) {
      if (networkResp && networkResp.status === 200 && networkResp.type === 'basic') {
        var copy = networkResp.clone();
        caches.open(CACHE_NAME).then(function (cache) {
          cache.put(req, copy);
        }).catch(function () {});
      }
      return networkResp;
    }).catch(function () {
      return caches.match(req, { ignoreSearch: true }).then(function (cached) {
        if (cached) return cached;
        if (req.mode === 'navigate') return caches.match('./index.html');
        return new Response('Offline', { status: 503, statusText: 'Offline' });
      });
    })
  );
});
