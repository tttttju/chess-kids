// Pure Service Worker routing, Range (206) slicing and cache cleanup helpers.
// Loaded as a classic script via importScripts in sw.js and via vm in Node tests.
(function initSwHelpers(global) {
  function normalizePath(requestUrl, scopeUrl) {
    let url;
    let scope;
    try {
      url = new URL(requestUrl);
      scope = new URL(scopeUrl);
    } catch {
      return null;
    }
    if (url.origin !== scope.origin) return null;
    const basePath = scope.pathname.endsWith('/') ? scope.pathname : scope.pathname + '/';
    if (!url.pathname.startsWith(basePath)) return null;
    return url.pathname.slice(basePath.length);
  }

  function selectNavigationFallback(relPath) {
    return relPath === 'rules-animation.html' ? 'rules-animation.html' : 'index.html';
  }

  function isCoreAsset(relPath, manifest) {
    return Boolean(relPath && Array.isArray(manifest && manifest.core) && manifest.core.includes(relPath));
  }

  function isMediaAsset(relPath, manifest) {
    const packs = manifest && manifest.mediaPacks;
    if (!relPath || !packs) return false;
    return Boolean(
      (Array.isArray(packs.essentials) && packs.essentials.includes(relPath)) ||
      (Array.isArray(packs.lecture) && packs.lecture.includes(relPath)),
    );
  }

  function parseByteRange(rangeHeader, totalSize) {
    if (typeof rangeHeader !== 'string' || !Number.isInteger(totalSize) || totalSize <= 0) return null;
    const match = /^bytes=(\d*)-(\d*)$/i.exec(rangeHeader.trim());
    if (!match) return null;
    const rawStart = match[1];
    const rawEnd = match[2];
    if (!rawStart && !rawEnd) return null;

    let start;
    let end;
    if (!rawStart) {
      const suffix = Number(rawEnd);
      if (!Number.isInteger(suffix) || suffix <= 0) return null;
      start = Math.max(0, totalSize - suffix);
      end = totalSize - 1;
    } else {
      start = Number(rawStart);
      end = rawEnd ? Number(rawEnd) : totalSize - 1;
      if (!Number.isInteger(start) || !Number.isInteger(end)) return null;
      if (end >= totalSize) end = totalSize - 1;
    }
    if (start < 0 || start > end || start >= totalSize) return null;
    return { start, end };
  }

  async function buildRangeResponse(cachedResponse, rangeHeader) {
    if (!rangeHeader) return cachedResponse;
    const buffer = await cachedResponse.arrayBuffer();
    const total = buffer.byteLength;
    const parsed = parseByteRange(rangeHeader, total);
    if (!parsed) {
      return new Response(null, {
        status: 416,
        statusText: 'Range Not Satisfiable',
        headers: { 'Content-Range': 'bytes */' + total },
      });
    }
    const { start, end } = parsed;
    const chunk = buffer.slice(start, end + 1);
    return new Response(chunk, {
      status: 206,
      statusText: 'Partial Content',
      headers: {
        'Content-Type': cachedResponse.headers.get('Content-Type') || 'application/octet-stream',
        'Content-Range': 'bytes ' + start + '-' + end + '/' + total,
        'Content-Length': String(end - start + 1),
        'Accept-Ranges': 'bytes',
      },
    });
  }

  function obsoleteCacheNames(existingNames, coreCache, mediaCache) {
    if (!Array.isArray(existingNames)) return [];
    return existingNames.filter(
      (name) =>
        typeof name === 'string' && name.startsWith('chess-kids-core-') && name !== coreCache && name !== mediaCache,
    );
  }

  global.__CHESS_KIDS_SW_HELPERS__ = {
    normalizePath,
    selectNavigationFallback,
    isCoreAsset,
    isMediaAsset,
    parseByteRange,
    buildRangeResponse,
    obsoleteCacheNames,
  };
})(globalThis);
