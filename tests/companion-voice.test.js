import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync, statSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { text } from '../src/text.js';
import { textHash } from '../src/voice-player.js';
import { CompanionSpeaker } from '../src/companion.js';

const root = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const dir = path.join(root, 'assets', 'audio', 'companion');
const manifest = JSON.parse(readFileSync(path.join(dir, 'manifest.json'), 'utf8'));
const byId = new Map(manifest.clips.map((clip) => [clip.id, clip]));

// 与 scripts/build-companion-manifest.mjs 相同的条目推导：固定台词 + 输棋
// 模板片段 + 任务庆祝。改台词而未重录时这里失败，提示需要重录的段。
const expected = [];
for (const [key, lines] of Object.entries(text.companion)) {
  lines.forEach((line, index) => {
    if (typeof line === 'string') expected.push({ id: `${key}-${index}`, text: line });
  });
}
expected.push(
  { id: 'practiceLoseFallback', text: text.companionSegments.fallback },
  { id: 'practiceLosePrefix', text: text.companionSegments.prefix },
  { id: 'practiceLosePraise', text: text.companionSegments.praise },
  { id: 'tasksAllDone', text: text.tasks.allDone },
);

test('豆豆配音清单覆盖每条固定台词与片段：哈希一致、文件存在、时长为正', () => {
  assert.equal(manifest.version, 1);
  assert.equal(manifest.clips.length, expected.length);
  for (const item of expected) {
    const clip = byId.get(item.id);
    assert.ok(clip, `缺少配音：${item.id}`);
    assert.equal(clip.textHash, textHash(item.text), `文案已改需重录：${item.id}`);
    assert.ok(clip.seconds > 0 && clip.seconds <= 8, item.id);
    const file = path.join(dir, clip.file);
    assert.ok(existsSync(file), clip.file);
    assert.ok(statSync(file).size <= 200 * 1024, clip.file);
  }
});

test('输棋模板的固定片段与逐字文本一致，轮转台词都能找到配音', () => {
  const speaker = new CompanionSpeaker();
  // 无亮点输棋读整句兜底；有亮点读「前缀 + 夸奖」，两段都有配音。
  const fallback = speaker.react('practice-lose', {});
  assert.equal(fallback.line, text.companionSegments.fallback);
  assert.ok(byId.get('practiceLoseFallback'));
  const withHighlight = speaker.react('practice-lose', { highlights: [{ kind: 'won-piece', count: 2 }] });
  assert.ok(withHighlight.line.startsWith(text.companionSegments.prefix));
  assert.ok(withHighlight.line.endsWith(text.companionSegments.praise));
  for (const key of Object.keys(text.companion)) {
    const lines = text.companion[key];
    for (const line of lines) {
      if (typeof line !== 'string') continue;
      const clip = manifest.clips.find((c) => c.textHash === textHash(line));
      assert.ok(clip, `台词无配音：${line}`);
    }
  }
});
