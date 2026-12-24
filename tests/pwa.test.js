// Unit tests for sw-helpers.js (routing, Range 206, cache cleanup) and
// src/pwa.js (registration, waiting update banner, offline packs, clear cache).
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';
import { MEDIA_CACHE_NAME, PwaController, STOCKFISH_FILES } from '../src/pwa.js';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');

function loadHelpers() {
  const code = readFileSync(join(root, 'sw-helpers.js'), 'utf8');
  const context = { URL, Response, Number, Array, Boolean, String, Math, globalThis: null };
  context.globalThis = context;
  vm.runInNewContext(code, context);
  return context.__CHESS_KIDS_SW_HELPERS__;
}

function makeFakeCaches() {
  const stores = new Map();
  const getStore = (name) => {
    if (!stores.has(name)) stores.set(name, new Map());
    return stores.get(name);
  };
  return {
    stores,
    async has(name) {
      return stores.has(name);
    },
    async open(name) {
      const map = getStore(name);
      return {
        async keys() {
          return [...map.keys()].map((url) => ({ url }));
        },
        async put(url, response) {
          map.set(typeof url === 'string' ? url : url.url, response);
        },
        async match(url) {
          return map.get(typeof url === 'string' ? url : url.url) || undefined;
        },
      };
    },
    async delete(name) {
      return stores.delete(name);
    },
    async keys() {
      return [...stores.keys()];
    },
  };
}

function makeFakeEventTarget() {
  const listeners = new Map();
  return {
    addEventListener(type, fn) {
      if (!listeners.has(type)) listeners.set(type, []);
      listeners.get(type).push(fn);
    },
    dispatch(type, event = {}) {
      for (const fn of listeners.get(type) || []) fn(event);
    },
  };
}

test('sw-helpers：路径归一支持子路径与忽略查询串，拒绝跨源与越界路径', () => {
  const h = loadHelpers();
  assert.equal(
    h.normalizePath('https://example.com/chess-kids/src/text.js?v=editorial-v4', 'https://example.com/chess-kids/'),
    'src/text.js',
  );
  assert.equal(h.normalizePath('http://localhost:8000/?lesson=rook-vertical#board', 'http://localhost:8000/'), '');
  assert.equal(
    h.normalizePath('https://fonts.googleapis.com/css2?family=Cinzel', 'https://example.com/chess-kids/'),
    null,
  );
  assert.equal(h.normalizePath('https://example.com/other/app.js', 'https://example.com/chess-kids/'), null);
  assert.equal(h.selectNavigationFallback(''), 'index.html');
  assert.equal(h.selectNavigationFallback('unknown-path'), 'index.html');
  assert.equal(h.selectNavigationFallback('rules-animation.html'), 'rules-animation.html');
});

test('sw-helpers：核心与媒体匹配、Range 206 切片与越界 416、仅清理旧 core 缓存', async () => {
  const h = loadHelpers();
  const manifest = {
    core: ['index.html', 'src/text.js'],
    mediaPacks: { essentials: ['assets/audio/companion/c01.m4a'], lecture: ['assets/audio/lecture/abc.m4a'] },
  };
  assert.equal(h.isCoreAsset('src/text.js', manifest), true);
  assert.equal(h.isCoreAsset('assets/audio/companion/c01.m4a', manifest), false);
  assert.equal(h.isMediaAsset('assets/audio/lecture/abc.m4a', manifest), true);
  assert.equal(h.isMediaAsset('src/text.js', manifest), false);

  assert.deepEqual({ ...h.parseByteRange('bytes=0-3', 10) }, { start: 0, end: 3 });
  assert.deepEqual({ ...h.parseByteRange('bytes=4-', 10) }, { start: 4, end: 9 });
  assert.deepEqual({ ...h.parseByteRange('bytes=-4', 10) }, { start: 6, end: 9 });
  assert.equal(h.parseByteRange('bytes=20-30', 10), null);
  assert.equal(h.parseByteRange('bytes=5-2', 10), null);

  const source = new Response('0123456789', { status: 200, headers: { 'Content-Type': 'audio/mp4' } });
  const partial = await h.buildRangeResponse(source.clone(), 'bytes=2-5');
  assert.equal(partial.status, 206);
  assert.equal(partial.headers.get('Content-Range'), 'bytes 2-5/10');
  assert.equal(partial.headers.get('Content-Length'), '4');
  assert.equal(partial.headers.get('Accept-Ranges'), 'bytes');
  assert.equal(partial.headers.get('Content-Type'), 'audio/mp4');
  assert.equal(await partial.text(), '2345');

  const invalid = await h.buildRangeResponse(source.clone(), 'bytes=99-120');
  assert.equal(invalid.status, 416);
  assert.equal(invalid.headers.get('Content-Range'), 'bytes */10');

  assert.deepEqual(
    h.obsoleteCacheNames(
      ['chess-kids-core-old1', 'chess-kids-core-new2', 'chess-kids-media-v1', 'other-app'],
      'chess-kids-core-new2',
      'chess-kids-media-v1',
    ),
    ['chess-kids-core-old1'],
  );
});

test('PwaController：不支持 Service Worker 时静默降级不抛错', async () => {
  const controller = new PwaController({ navigator: {}, caches: null, fetch: null, window: null });
  assert.equal(controller.supported, false);
  assert.equal(await controller.start(), false);
  assert.equal(controller.applyUpdate(), false);
  assert.equal(await controller.clearMediaCache(), false);
});

test('PwaController：检测 waiting 更新后提示，点击更新才发 SKIP_WAITING 且只刷新一次', async () => {
  const swEvents = makeFakeEventTarget();
  const regEvents = makeFakeEventTarget();
  const posted = [];
  const waiting = {
    postMessage: (msg) => posted.push(msg),
  };
  let reloads = 0;
  let changes = 0;
  const controller = new PwaController({
    navigator: {
      onLine: true,
      serviceWorker: {
        controller: {},
        addEventListener: swEvents.addEventListener,
        async register() {
          return { waiting, installing: null, addEventListener: regEvents.addEventListener };
        },
      },
    },
    caches: makeFakeCaches(),
    window: { location: { href: 'http://localhost:8000/' }, addEventListener() {} },
    onChange: () => changes++,
    onReload: () => reloads++,
  });

  assert.equal(await controller.start(), true);
  assert.equal(controller.updateReady, true);
  assert.equal(changes >= 1, true);
  assert.equal(reloads, 0);

  // Unarmed controllerchange must not reload automatically.
  swEvents.dispatch('controllerchange');
  assert.equal(reloads, 0);

  assert.equal(controller.applyUpdate(), true);
  assert.deepEqual(posted, [{ type: 'SKIP_WAITING' }]);
  swEvents.dispatch('controllerchange');
  swEvents.dispatch('controllerchange');
  assert.equal(reloads, 1);
});

test('PwaController：离线包支持进度、取消、配额错误与只清理媒体缓存', async () => {
  const winEvents = makeFakeEventTarget();
  const caches = makeFakeCaches();
  const coreCache = await caches.open('chess-kids-core-abc123');
  await coreCache.put('http://localhost:8000/index.html', new Response('ok'));

  const manifests = {
    'assets/audio/companion/manifest.json': { clips: [{ file: 'c01.m4a' }] },
    'assets/audio/rules/manifest.json': { clips: [{ file: 'r01.m4a' }] },
    'assets/audio/lecture/manifest.json': { clips: [{ file: 'l01.m4a' }, { file: 'l02.m4a' }] },
  };
  let mode = 'ok';
  const fetchImpl = async (url, opts) => {
    if (manifests[url]) return new Response(JSON.stringify(manifests[url]), { status: 200 });
    if (opts?.signal?.aborted) throw Object.assign(new Error('aborted'), { name: 'AbortError' });
    if (mode === 'quota') throw Object.assign(new Error('QuotaExceededError'), { name: 'QuotaExceededError' });
    return new Response('bin', { status: 200, headers: { 'Content-Type': 'audio/mp4' } });
  };

  const controller = new PwaController({
    navigator: { onLine: true, serviceWorker: { register: async () => ({}) } },
    caches,
    fetch: fetchImpl,
    window: { location: { href: 'http://localhost:8000/' }, addEventListener: winEvents.addEventListener },
  });

  // Offline event blocks downloads politely.
  winEvents.dispatch('offline');
  assert.equal(controller.online, false);
  const blocked = await controller.downloadPack('essentials');
  assert.equal(blocked.ok, false);
  assert.equal(controller.lastMessage.kind, 'offline');

  winEvents.dispatch('online');
  assert.equal(controller.online, true);

  const ok = await controller.downloadPack('essentials', { concurrency: 2 });
  assert.equal(ok.ok, true);
  assert.equal(ok.done, STOCKFISH_FILES.length + 2);
  assert.equal(controller.status.stockfishCached, true);
  assert.equal(controller.status.essentialsCached, STOCKFISH_FILES.length + 2);

  mode = 'quota';
  const quotaRes = await controller.downloadPack('lecture', { concurrency: 1 });
  assert.equal(quotaRes.quotaError, true);
  assert.equal(controller.lastMessage.kind, 'quota');

  // Clear deletes only MEDIA_CACHE_NAME and preserves core cache.
  assert.equal(await controller.clearMediaCache(), true);
  assert.equal(await caches.has(MEDIA_CACHE_NAME), false);
  assert.equal(await caches.has('chess-kids-core-abc123'), true);
});
