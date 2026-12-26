var CACHE = 'lexilume-v101';
var ASSETS = [
  './',
  './index.html',
  './assets/style.css',
  './assets/fonts/AnthropicSans-Romans.woff2',
  './assets/fonts/AnthropicSans-Italics.woff2',
  './assets/fonts/AnthropicSerif-Romans.woff2',
  './assets/fonts/AnthropicSerif-Italics.woff2',
  './assets/fonts/AnthropicMono.woff2',
  './assets/fonts/noto-serif-sc-chinese-simplified-400-normal.woff2',
  './assets/fonts/noto-serif-sc-chinese-simplified-500-normal.woff2',
  './assets/fonts/noto-serif-sc-chinese-simplified-700-normal.woff2',
  './assets/fonts/InterVariable.woff2',
  './assets/fonts/NotoSerifVariable.woff2',
  './assets/fonts/JetBrainsMonoVariable.woff2',
  './assets/emoji/party_popper_3d.png',
  './assets/emoji/trophy_3d.png',
  './assets/emoji/sparkles_3d.png',
  './src/srs.js',
  './src/store.js',
  './src/quiz.js',
  './src/sync.js',
  './src/app.js',
  './data/books.js',
  './data/books-generated.js',
  './manifest.webmanifest'
];

self.addEventListener('install', function (e) {
  e.waitUntil(
    caches.open(CACHE).then(function (c) {
      return c.addAll(ASSETS).catch(function () {});
    }).then(function () { return self.skipWaiting(); })
  );
});

self.addEventListener('activate', function (e) {
  e.waitUntil(
    caches.keys().then(function (keys) {
      return Promise.all(keys.filter(function (k) { return k !== CACHE; })
        .map(function (k) { return caches.delete(k); }));
    }).then(function () { return self.clients.claim(); })
  );
});

// 页面发现新版本时主动让新 SW 立即接管（配合 index.html 的更新提示）
self.addEventListener('message', function (e) {
  if (e.data && e.data.type === 'SKIP_WAITING') self.skipWaiting();
});

self.addEventListener('fetch', function (e) {
  if (e.request.method !== 'GET') return;
  e.respondWith(
    caches.match(e.request).then(function (hit) {
      if (hit) {
        fetch(e.request).then(function (res) {
          if (res && res.ok) caches.open(CACHE).then(function (c) { c.put(e.request, res); });
        }).catch(function () {});
        return hit;
      }
      return fetch(e.request).then(function (res) {
        if (res && res.ok && res.type === 'basic') {
          var copy = res.clone();
          caches.open(CACHE).then(function (c) { c.put(e.request, copy); });
        }
        return res;
      }).catch(function () {
        return caches.match('./index.html');
      });
    })
  );
});
