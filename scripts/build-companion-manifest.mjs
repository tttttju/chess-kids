// 生成 assets/audio/companion/manifest.json：豆豆台词与任务庆祝的配音清单。
// 条目顺序即 c01…c35 的文件编号：先按 text.companion 的固定字符串（跳过模板
// 函数），再补输棋模板的固定片段与每日任务庆祝。时长用 afinfo 读取（macOS）。
// 改台词后须重录对应段并运行 `npm run companion:manifest`，测试核对覆盖与哈希。
import { execFileSync } from 'node:child_process';
import { writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { text } from '../src/text.js';
import { textHash } from '../src/animation-voice.js';

const root = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const dir = path.join(root, 'assets', 'audio', 'companion');

// 与 src/text.js 的 practiceLose 模板和 tasks.allDone 逐字一致。
export const COMPANION_EXTRA = [
  { id: 'practiceLoseFallback', text: text.companionSegments.fallback },
  { id: 'practiceLosePrefix', text: text.companionSegments.prefix },
  { id: 'practiceLosePraise', text: text.companionSegments.praise },
  { id: 'tasksAllDone', text: text.tasks.allDone },
];

export function companionClipTexts() {
  const items = [];
  for (const [key, lines] of Object.entries(text.companion)) {
    lines.forEach((line, index) => {
      if (typeof line === 'string') items.push({ id: `${key}-${index}`, text: line });
    });
  }
  return [...items, ...COMPANION_EXTRA];
}

const clips = companionClipTexts().map((item, index) => {
  const file = `c${String(index + 1).padStart(2, '0')}.m4a`;
  const info = execFileSync('afinfo', [path.join(dir, file)], { encoding: 'utf8' });
  const seconds = Number(info.match(/estimated duration: ([\d.]+)/)[1]);
  return { id: item.id, file, seconds: Math.round(seconds * 1000) / 1000, textHash: textHash(item.text) };
});
writeFileSync(path.join(dir, 'manifest.json'), JSON.stringify({ version: 1, clips }, null, 2) + '\n');
console.log(`manifest.json：${clips.length} 段`);
