// 별무리 AI 녹음기 서비스 워커 — /voice-note/ 안의 앱 껍데기만 최소로 캐시한다.
// 로그인·API·파일(/functions/, /rest/, /auth/, /storage/)과 다른 주소 요청은 캐시하지 않고
// 네트워크로 그대로 보낸다. 오디오·받아쓴 글은 서비스 워커를 거치지 않는다.
const CACHE = 'voice-note-shell-v1';
const ROOT = new URL('./', self.location.href).href;
const SHELL = ['./', './manifest.webmanifest', './icon-192.png', './icon-512.png']
  .map((u) => new URL(u, self.location.href).href);
const BYPASS = /^\/voice-note\/(?:functions|rest|auth|storage)\//;

self.addEventListener('install', (event) => {
  event.waitUntil((async () => {
    const cache = await caches.open(CACHE);
    await Promise.all(SHELL.map((url) => cache.add(new Request(url, { cache: 'reload' })).catch(() => {})));
    await self.skipWaiting();
  })());
});

self.addEventListener('activate', (event) => {
  event.waitUntil((async () => {
    const keys = await caches.keys();
    await Promise.all(keys
      .filter((k) => k.startsWith('voice-note-shell-') && k !== CACHE)
      .map((k) => caches.delete(k)));
    await self.clients.claim();
  })());
});

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;
  let url;
  try { url = new URL(req.url); } catch { return; }
  // 다른 주소(Supabase 등)와 /voice-note/ 밖은 손대지 않는다
  if (url.origin !== self.location.origin) return;
  if (!url.pathname.startsWith('/voice-note/')) return;
  if (BYPASS.test(url.pathname)) return;

  // 화면 이동: 새 화면을 먼저 받고, 실패하면 마지막 화면으로 (오프라인에서 뻗지 않게)
  if (req.mode === 'navigate') {
    event.respondWith((async () => {
      try {
        const res = await fetch(req);
        if (res.ok) {
          const cache = await caches.open(CACHE);
          cache.put(ROOT, res.clone());
        }
        return res;
      } catch {
        const hit = await caches.match(ROOT);
        return hit || Response.error();
      }
    })());
    return;
  }

  // 정적 파일: 있으면 쓰고, 없으면 받아서 담아 둔다 (해시 이름이라 배포 후에도 안전)
  event.respondWith((async () => {
    const hit = await caches.match(req);
    if (hit) return hit;
    const res = await fetch(req);
    if (res.ok && res.type === 'basic') {
      const cache = await caches.open(CACHE);
      cache.put(req, res.clone());
    }
    return res;
  })());
});
