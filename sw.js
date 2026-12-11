// 오프라인 캐시: 앱 파일을 먼저 네트워크에서 받고, 실패하면 캐시 사용 (수정 즉시 반영)
const CACHE = 'sapporo-jp-v5';
const FILES = ['./', 'index.html', 'styles.css', 'data.js', 'quiz.js', 'tools.js', 'app.js', 'manifest.webmanifest',
  'icons/icon-192.png', 'icons/icon-512.png', 'icons/icon-maskable-512.png'];

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(FILES.map((f) => new Request(f, { cache: 'reload' })))).then(() => self.skipWaiting()));
});
self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys().then((ks) => Promise.all(ks.filter((k) => k !== CACHE).map((k) => caches.delete(k))))
    .then(() => self.clients.claim()));
});
self.addEventListener('fetch', (e) => {
  if (e.request.method !== 'GET' || new URL(e.request.url).origin !== location.origin) return;
  e.respondWith(
    // GitHub Pages는 10분 캐시를 지시하므로 HTTP 캐시를 건너뛰고 항상 새 파일 확인 (옛·새 파일 섞임 방지)
    fetch(e.request.url, { cache: 'no-cache' })
      .then((r) => { const copy = r.clone(); caches.open(CACHE).then((c) => c.put(e.request, copy)); return r; })
      .catch(() => caches.match(e.request, { ignoreSearch: true }))
  );
});
