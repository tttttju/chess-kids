// 把生成好的讲义配音 WAV 下载到本机源目录（gitignored）并转码入库：
// 用法：先把 { "l001": "<wav url>", ... } 写到
// docs/design/2026-12-22-lecture-sources/urls.json（或 partial.json），再运行
// node scripts/process-lecture.mjs [文件名，默认 urls.json] [目标 json]
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { lectureItems } from './lecture-strings.mjs';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const srcDir = join(root, 'docs', 'design', '2026-12-22-lecture-sources');
const outDir = join(root, 'assets', 'audio', 'lecture');
mkdirSync(srcDir, { recursive: true });
mkdirSync(outDir, { recursive: true });

const input = process.argv[2] || 'urls.json';
const urlsPath = join(srcDir, input);
const batch = JSON.parse(readFileSync(urlsPath, 'utf8'));
const items = new Map(lectureItems().map((item) => [item.key, item]));

// 记录累积映射，方便分批追加
const ledgerPath = join(srcDir, 'urls.json');
const ledger = existsSync(ledgerPath) ? JSON.parse(readFileSync(ledgerPath, 'utf8')) : {};
for (const [key, url] of Object.entries(batch)) {
  if (!items.has(key)) throw new Error(`未知配音编号：${key}`);
  ledger[key] = url;
}
writeFileSync(ledgerPath, `${JSON.stringify(ledger, null, 2)}\n`);

let done = 0;
for (const [key, url] of Object.entries(batch)) {
  const wav = join(srcDir, `${key}.wav`);
  const m4a = join(outDir, items.get(key).file);
  if (!existsSync(wav)) {
    const response = await fetch(url);
    if (!response.ok) throw new Error(`下载失败 ${key}：HTTP ${response.status}`);
    writeFileSync(wav, Buffer.from(await response.arrayBuffer()));
  }
  execFileSync('afconvert', ['-f', 'm4af', '-d', 'aac', '-b', '65536', '-c', '1', wav, m4a]);
  done += 1;
}
console.log(`已下载并转码 ${done} 段（累计已记录 ${Object.keys(ledger).length}/${items.size}）`);
