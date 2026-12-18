// 生成 assets/audio/rules/manifest.json：时长用 afinfo 读取（macOS 自带），
// 文本哈希来自讲义原文。改了讲义或重录音频后运行 `npm run voice:manifest`。
import { execFileSync } from 'node:child_process';
import { writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { CH } from '../src/rules-animation-courses.js';
import { textHash } from '../src/animation-voice.js';

const root = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const dir = path.join(root, 'assets', 'audio', 'rules');
const clips = [];
CH.forEach((course, lesson) => {
  course.points.forEach((text, point) => {
    const file = `l${String(lesson + 1).padStart(2, '0')}-p${point}.m4a`;
    const info = execFileSync('afinfo', [path.join(dir, file)], { encoding: 'utf8' });
    const seconds = Number(info.match(/estimated duration: ([\d.]+)/)[1]);
    clips.push({ lesson, point, file, seconds: Math.round(seconds * 1000) / 1000, textHash: textHash(text) });
  });
});
writeFileSync(path.join(dir, 'manifest.json'), JSON.stringify({ version: 1, clips }, null, 2) + '\n');
console.log(`manifest.json：${clips.length} 段`);
