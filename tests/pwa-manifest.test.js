// Validates manifest.webmanifest, PWA PNG icons, sw-manifest.js coverage/hash
// and the GitHub Pages workflow copy list (design: 2026-12-24-pwa-offline-design.md).
import assert from 'node:assert/strict';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';
import { buildSwManifest } from '../scripts/build-sw-manifest.mjs';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');

function readPngSize(file) {
  const buf = readFileSync(file);
  assert.deepEqual([...buf.subarray(0, 8)], [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a], `${file} PNG 魔数无效`);
  return { width: buf.readUInt32BE(16), height: buf.readUInt32BE(20) };
}

function loadSwManifest() {
  const code = readFileSync(join(root, 'sw-manifest.js'), 'utf8');
  const context = { self: {} };
  vm.runInNewContext(code, context);
  return JSON.parse(JSON.stringify(context.self.__CHESS_KIDS_SW__));
}

function listFiles(dir) {
  const out = [];
  for (const entry of readdirSync(join(root, dir), { withFileTypes: true })) {
    const rel = `${dir}/${entry.name}`;
    if (entry.isDirectory()) out.push(...listFiles(rel));
    else if (entry.isFile()) out.push(rel);
  }
  return out;
}

test('manifest.webmanifest 使用相对路径且所有图标尺寸与 PNG 魔数正确', () => {
  const manifest = JSON.parse(readFileSync(join(root, 'manifest.webmanifest'), 'utf8'));
  assert.equal(manifest.start_url, './');
  assert.equal(manifest.scope, './');
  assert.equal(manifest.display, 'standalone');
  assert.equal(manifest.lang, 'zh-CN');
  assert.ok(Array.isArray(manifest.icons) && manifest.icons.length >= 3);

  for (const icon of manifest.icons) {
    const file = join(root, icon.src);
    assert.ok(existsSync(file), `缺少图标文件：${icon.src}`);
    const [w, h] = icon.sizes.split('x').map(Number);
    const actual = readPngSize(file);
    assert.equal(actual.width, w, `${icon.src} 宽度不符`);
    assert.equal(actual.height, h, `${icon.src} 高度不符`);
  }
  assert.ok(
    manifest.icons.some((icon) => icon.purpose === 'maskable'),
    'manifest.webmanifest 应包含 maskable 图标',
  );
  const apple = readPngSize(join(root, 'assets/icons/apple-touch-icon.png'));
  assert.deepEqual(apple, { width: 180, height: 180 });
});

test('sw-manifest.js 与磁盘核心文件哈希一致且保持分层边界', () => {
  const recorded = loadSwManifest();
  const expected = buildSwManifest(root);
  assert.deepEqual(recorded, expected, 'sw-manifest.js 已过期：修改核心文件后请运行 npm run pwa:manifest 重新生成清单');

  for (const rel of recorded.core) {
    assert.ok(existsSync(join(root, rel)), `core 清单包含不存在的文件：${rel}`);
    assert.ok(!rel.startsWith('node_modules/stockfish/'), `Stockfish 引擎文件不应进入核心预缓存：${rel}`);
    assert.ok(!rel.endsWith('.m4a') || rel.startsWith('assets/audio/sfx/'), `配音音频不应进入核心预缓存：${rel}`);
  }
  for (const srcFile of listFiles('src')) {
    assert.ok(recorded.core.includes(srcFile), `src 文件漏进核心预缓存：${srcFile}`);
  }
  assert.ok(recorded.mediaPacks.essentials.includes('node_modules/stockfish/bin/stockfish-19-lite-single.js'));
  assert.ok(recorded.mediaPacks.essentials.includes('node_modules/stockfish/bin/stockfish-19-lite-single.wasm'));
  assert.ok(recorded.mediaPacks.essentials.includes('node_modules/stockfish/Copying.txt'));
  assert.equal(recorded.mediaPacks.lecture.length, 411);
});

test('GitHub Pages 工作流复制 PWA 入口与清单文件', () => {
  const workflow = readFileSync(join(root, '.github/workflows/pages.yml'), 'utf8');
  for (const name of ['manifest.webmanifest', 'sw.js', 'sw-manifest.js', 'sw-helpers.js']) {
    assert.ok(workflow.includes(name), `pages.yml 缺少部署文件：${name}`);
  }
});
