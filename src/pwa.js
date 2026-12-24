// Main-thread PWA controller: Service Worker registration, safe update prompt,
// on-demand offline media packs and online/offline tracking. Injectable globals,
// zero DOM access, silent degradation where Service Workers are unavailable.

export const MEDIA_CACHE_NAME = 'chess-kids-media-v1';
export const STOCKFISH_FILES = Object.freeze([
  'node_modules/stockfish/bin/stockfish-19-lite-single.js',
  'node_modules/stockfish/bin/stockfish-19-lite-single.wasm',
  'node_modules/stockfish/Copying.txt',
]);

async function readManifestFiles(fetchImpl, basePath, manifestName) {
  const response = await fetchImpl(`${basePath}${manifestName}`);
  if (!response?.ok) return [];
  const data = await response.json();
  if (!Array.isArray(data?.clips)) return [];
  return data.clips
    .map((clip) => (typeof clip?.file === 'string' && clip.file ? `${basePath}${clip.file}` : null))
    .filter(Boolean);
}

function isQuotaError(error) {
  return Boolean(error && (error.name === 'QuotaExceededError' || /quota/i.test(String(error.message || ''))));
}

export class PwaController {
  #navigator;
  #caches;
  #fetch;
  #window;
  #onChange;
  #onReload;
  #registration = null;
  #reloading = false;
  #reloadFired = false;
  #abortController = null;
  #packCache = new Map();
  #started = false;

  constructor({
    navigator: nav = globalThis.navigator,
    caches: cachesApi = globalThis.caches,
    fetch: fetchImpl = globalThis.fetch?.bind(globalThis),
    window: win = globalThis.window,
    onChange = () => {},
    onReload = () => {},
  } = {}) {
    this.#navigator = nav || null;
    this.#caches = cachesApi || null;
    this.#fetch = fetchImpl || null;
    this.#window = win || null;
    this.#onChange = onChange;
    this.#onReload = onReload;

    let supported;
    try {
      supported = Boolean(this.#navigator?.serviceWorker && this.#caches);
    } catch {
      supported = false;
    }
    this.supported = supported;
    this.online = this.#navigator?.onLine !== false;
    this.updateReady = false;
    this.updateDismissed = false;
    this.downloading = null;
    this.lastMessage = null;
    this.status = {
      checked: false,
      essentialsCached: 0,
      essentialsTotal: 0,
      lectureCached: 0,
      lectureTotal: 0,
      stockfishCached: false,
    };

    if (this.#window?.addEventListener) {
      this.#window.addEventListener('online', () => this.#setOnline(true));
      this.#window.addEventListener('offline', () => this.#setOnline(false));
    }
  }

  #setOnline(value) {
    const next = Boolean(value);
    if (this.online === next) return;
    this.online = next;
    this.#onChange();
  }

  #watchInstalling(worker) {
    if (!worker?.addEventListener) return;
    worker.addEventListener('statechange', () => {
      if (worker.state === 'installed' && this.#navigator?.serviceWorker?.controller) {
        this.updateReady = true;
        this.updateDismissed = false;
        this.#onChange();
      }
    });
  }

  async start() {
    if (!this.supported || this.#started) return false;
    this.#started = true;
    const sw = this.#navigator.serviceWorker;
    sw.addEventListener?.('controllerchange', () => {
      if (!this.#reloading || this.#reloadFired) return;
      this.#reloadFired = true;
      this.#onReload();
    });
    try {
      const registration = await sw.register('./sw.js', { scope: './' });
      this.#registration = registration;
      if (registration?.waiting && sw.controller) {
        this.updateReady = true;
        this.#onChange();
      }
      if (registration?.installing) this.#watchInstalling(registration.installing);
      registration?.addEventListener?.('updatefound', () => {
        if (registration.installing) this.#watchInstalling(registration.installing);
      });
      return true;
    } catch {
      return false;
    }
  }

  applyUpdate() {
    if (!this.updateReady || !this.#registration?.waiting) return false;
    this.#reloading = true;
    this.#registration.waiting.postMessage({ type: 'SKIP_WAITING' });
    return true;
  }

  dismissUpdate() {
    if (!this.updateReady) return;
    this.updateDismissed = true;
    this.#onChange();
  }

  async resolvePackUrls(packId) {
    if (this.#packCache.has(packId)) return this.#packCache.get(packId);
    if (!this.#fetch) return [];
    let urls = [];
    if (packId === 'essentials') {
      const [companion, rules] = await Promise.all([
        readManifestFiles(this.#fetch, 'assets/audio/companion/', 'manifest.json'),
        readManifestFiles(this.#fetch, 'assets/audio/rules/', 'manifest.json'),
      ]);
      urls = [...STOCKFISH_FILES, ...companion, ...rules];
    } else if (packId === 'lecture') {
      urls = await readManifestFiles(this.#fetch, 'assets/audio/lecture/', 'manifest.json');
    }
    if (urls.length) this.#packCache.set(packId, urls);
    return urls;
  }

  #resolveUrl(relPath) {
    try {
      const base = this.#window?.location?.href || 'http://localhost/';
      return new URL(relPath, base).href;
    } catch {
      return relPath;
    }
  }

  async inspectCache() {
    if (!this.supported) return this.status;
    try {
      const [essentials, lecture] = await Promise.all([
        this.resolvePackUrls('essentials'),
        this.resolvePackUrls('lecture'),
      ]);
      const keys = new Set();
      const exists = typeof this.#caches.has === 'function' ? await this.#caches.has(MEDIA_CACHE_NAME) : true;
      if (exists) {
        const cache = await this.#caches.open(MEDIA_CACHE_NAME);
        for (const req of await cache.keys()) keys.add(req.url);
      }
      const hasRel = (rel) => keys.has(this.#resolveUrl(rel));
      this.status = {
        checked: true,
        essentialsCached: essentials.filter(hasRel).length,
        essentialsTotal: essentials.length,
        lectureCached: lecture.filter(hasRel).length,
        lectureTotal: lecture.length,
        stockfishCached: STOCKFISH_FILES.every(hasRel),
      };
      this.#onChange();
    } catch {
      this.status = { ...this.status, checked: true };
      this.#onChange();
    }
    return this.status;
  }

  cancelDownload() {
    if (this.#abortController) {
      this.#abortController.abort();
      this.#abortController = null;
    }
  }

  async downloadPack(packId, { concurrency = 4 } = {}) {
    if (!this.supported || !this.#fetch) {
      return { ok: false, done: 0, total: 0, failed: 0, cancelled: false, quotaError: false };
    }
    if (!this.online) {
      this.lastMessage = { kind: 'offline' };
      this.#onChange();
      return { ok: false, done: 0, total: 0, failed: 0, cancelled: false, quotaError: false };
    }
    if (this.downloading) {
      return { ok: false, done: 0, total: 0, failed: 0, cancelled: false, quotaError: false };
    }

    const urls = await this.resolvePackUrls(packId);
    if (!urls.length) {
      return { ok: false, done: 0, total: 0, failed: 0, cancelled: false, quotaError: false };
    }

    const cache = await this.#caches.open(MEDIA_CACHE_NAME);
    const existing = new Set((await cache.keys()).map((req) => req.url));
    const missing = urls.filter((rel) => !existing.has(this.#resolveUrl(rel)));
    const total = urls.length;
    let done = total - missing.length;
    let failed = 0;
    let cancelled = false;
    let quotaError = false;

    const controller = new AbortController();
    this.#abortController = controller;
    this.lastMessage = null;
    this.downloading = { packId, done, total };
    this.#onChange();

    let cursor = 0;
    const workerCount = Math.max(1, Math.min(concurrency, missing.length));
    const runWorker = async () => {
      while (cursor < missing.length) {
        if (controller.signal.aborted || quotaError) return;
        const rel = missing[cursor++];
        const absolute = this.#resolveUrl(rel);
        try {
          const response = await this.#fetch(absolute, { signal: controller.signal, credentials: 'same-origin' });
          if (response && response.ok && response.status === 200) {
            await cache.put(absolute, response);
            done++;
          } else {
            failed++;
          }
        } catch (error) {
          if (controller.signal.aborted || error?.name === 'AbortError') {
            cancelled = true;
            return;
          }
          if (isQuotaError(error)) {
            quotaError = true;
            return;
          }
          failed++;
        }
        this.downloading = { packId, done, total };
        this.#onChange();
      }
    };

    await Promise.all(Array.from({ length: workerCount }, () => runWorker()));
    this.#abortController = null;
    this.downloading = null;
    if (controller.signal.aborted) cancelled = true;
    this.lastMessage = quotaError
      ? { kind: 'quota' }
      : cancelled
        ? { kind: 'cancelled' }
        : failed > 0
          ? { kind: 'partial', failed }
          : { kind: 'done' };
    await this.inspectCache();
    return { ok: !cancelled && !quotaError && failed === 0, done, total, failed, cancelled, quotaError };
  }

  async clearMediaCache() {
    this.cancelDownload();
    if (!this.supported) return false;
    try {
      await this.#caches.delete(MEDIA_CACHE_NAME);
      this.lastMessage = { kind: 'cleared' };
      await this.inspectCache();
      return true;
    } catch {
      return false;
    }
  }
}
