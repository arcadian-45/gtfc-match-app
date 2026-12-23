// 빌드가 끝나면 dist 안의 모든 파일 목록을 담은 서비스 워커(sw.js)를 만든다.
// 설치할 때 목록 전체를 저장하므로, 그 뒤로는 인터넷 없이 앱이 열린다.
import { createHash } from 'node:crypto';
import { readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { join, relative } from 'node:path';
import type { Plugin } from 'vite';

function walk(dir: string, root = dir): string[] {
  return readdirSync(dir).flatMap((name) => {
    const full = join(dir, name);
    return statSync(full).isDirectory() ? walk(full, root) : [relative(root, full).split('\\').join('/')];
  });
}

const SW_SOURCE = `
const VERSION = __VERSION__;
const FILES = __FILES__;
const CACHE = 'gtfc-' + VERSION;

self.addEventListener('install', (event) => {
  // 하나라도 받지 못하면 설치 실패로 처리해 다음에 다시 시도한다
  event.waitUntil(caches.open(CACHE).then((c) => c.addAll(FILES.map((f) => new Request(f, { cache: 'reload' })))));
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k.startsWith('gtfc-') && k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  );
});

async function isReady() {
  const cache = await caches.open(CACHE);
  const hits = await Promise.all(FILES.map((f) => cache.match(f)));
  return hits.every(Boolean);
}

self.addEventListener('message', (event) => {
  const type = event.data && event.data.type;
  if (type === 'SKIP_WAITING') self.skipWaiting(); // "새 버전 적용" 버튼을 눌렀을 때만
  if (type === 'STATUS' && event.ports[0]) {
    event.waitUntil(isReady().then((ready) => event.ports[0].postMessage({ ready, version: VERSION })));
  }
});

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;
  event.respondWith(
    caches.open(CACHE).then(async (cache) => {
      const scope = new URL('./', self.location.href).pathname;
      const isPage = req.mode === 'navigate' || url.pathname === scope;
      const hit = await cache.match(isPage ? './index.html' : req, { ignoreSearch: true });
      if (hit) return hit;
      try {
        return await fetch(req);
      } catch (e) {
        const page = await cache.match('./index.html');
        if (page && isPage) return page;
        throw e;
      }
    }),
  );
});
`;

export function serviceWorker(appVersion: string): Plugin {
  let outDir = 'dist';
  return {
    name: 'gtfc-service-worker',
    apply: 'build',
    configResolved(c) {
      outDir = c.build.outDir;
    },
    closeBundle() {
      const files = walk(outDir).filter((f) => f !== 'sw.js' && !f.endsWith('.map'));
      const hash = createHash('sha1');
      for (const f of files.sort()) hash.update(f).update(readFileSync(join(outDir, f)));
      const version = `${appVersion}-${hash.digest('hex').slice(0, 8)}`;
      const list = files.map((f) => `./${f}`);
      const code = SW_SOURCE.replace('__VERSION__', JSON.stringify(version)).replace('__FILES__', JSON.stringify(list));
      writeFileSync(join(outDir, 'sw.js'), code.trimStart());
    },
  };
}
