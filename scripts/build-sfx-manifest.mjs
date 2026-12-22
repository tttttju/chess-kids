// 生成 assets/audio/sfx/manifest.json：按文件名前缀归组事件，时长用 afinfo
// 读取（macOS 自带）。重新生成或替换音效后运行 `npm run sfx:manifest`。
// 事件清单与 src/feedback.js 的 SFX_KINDS 由 tests/feedback.test.js 核对一致。
import { execFileSync } from 'node:child_process';
import { writeFileSync, readdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { SFX_KINDS } from '../src/feedback.js';

const root = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const dir = path.join(root, 'assets', 'audio', 'sfx');
const events = {};
for (const name of readdirSync(dir)
  .filter((f) => f.endsWith('.m4a'))
  .sort()) {
  const kind = name.replace(/-\d+\.m4a$/, '');
  if (!SFX_KINDS.includes(kind)) throw new Error(`未知音效事件：${name}`);
  const info = execFileSync('afinfo', [path.join(dir, name)], { encoding: 'utf8' });
  const seconds = Number(info.match(/estimated duration: ([\d.]+)/)[1]);
  (events[kind] ||= []).push({ file: name, seconds: Math.round(seconds * 1000) / 1000 });
}
for (const kind of SFX_KINDS) {
  if (!events[kind]?.length) throw new Error(`缺少音效事件：${kind}`);
}
const manifest = { version: 1, source: 'ai-generated', license: 'MIT', events };
writeFileSync(path.join(dir, 'manifest.json'), JSON.stringify(manifest, null, 2) + '\n');
console.log(`manifest.json：${SFX_KINDS.length} 种事件，${Object.values(events).flat().length} 个文件`);
