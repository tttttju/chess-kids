import { execFileSync } from 'node:child_process';
import { existsSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { lectureItems } from './lecture-strings.mjs';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const dir = join(root, 'assets', 'audio', 'lecture');
const items = lectureItems();
const clips = [];

for (const item of items) {
  const file = join(dir, item.file);
  if (!existsSync(file)) {
    throw new Error(`缺少讲义配音文件：${item.file}（${item.text}）`);
  }
  const info = execFileSync('afinfo', [file], { encoding: 'utf8' });
  const match = info.match(/estimated duration:\s*([\d.]+)/i);
  const seconds = match ? Number(match[1]) : 0;
  if (!(seconds > 0)) throw new Error(`无法读取时长：${item.file}`);
  clips.push({
    id: item.id,
    file: item.file,
    seconds: Number(seconds.toFixed(3)),
    textHash: item.id,
    text: item.text,
    lessons: item.lessons,
  });
}

const json = JSON.stringify({ version: 1, clips }, null, 2).replace(
  /"lessons": \[\n([\s\S]*?)\n {6}\]/g,
  (_, inner) => `"lessons": [${inner.replace(/\s+/g, ' ').trim()}]`,
);
writeFileSync(join(dir, 'manifest.json'), `${json}\n`);
console.log(`讲义配音清单已重建：${clips.length} 段`);
