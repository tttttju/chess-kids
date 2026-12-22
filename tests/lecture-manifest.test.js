import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync, statSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { lessons, pieces, knowledge } from '../src/courses.js';
import { text } from '../src/text.js';
import { textHash } from '../src/voice-player.js';
import { lectureItems, LECTURE_SHARED_GROUP } from '../scripts/lecture-strings.mjs';

const root = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const dir = path.join(root, 'assets', 'audio', 'lecture');
const manifest = JSON.parse(readFileSync(path.join(dir, 'manifest.json'), 'utf8'));
const byId = new Map(manifest.clips.map((clip) => [clip.id, clip]));

function allCourseCjkStrings() {
  const found = [];
  const visit = (value) => {
    if (typeof value === 'string' && /[一-鿿]/.test(value)) found.push(value);
    else if (Array.isArray(value)) value.forEach(visit);
    else if (value && typeof value === 'object') Object.values(value).forEach(visit);
  };
  visit({ lessons, pieces, knowledge });
  return found;
}

test('courses.js 的全部 308 条中文文案逐条有对应配音', () => {
  const strings = allCourseCjkStrings();
  assert.equal(strings.length, 308);
  for (const line of strings) {
    const clip = byId.get(textHash(line));
    assert.ok(clip, `缺少配音：${line}`);
    assert.equal(clip.text, line);
  }
});

test('讲义配音清单与文本推导一致：哈希未过期、文件存在、时长合理', () => {
  const expected = lectureItems();
  assert.equal(manifest.version, 1);
  assert.equal(manifest.clips.length, expected.length);
  for (const item of expected) {
    const clip = byId.get(item.id);
    assert.ok(clip, `缺少配音：${item.key} ${item.text}`);
    assert.equal(clip.textHash, textHash(item.text), `文案已改需重录：${item.key}`);
    assert.deepEqual(clip.lessons, item.lessons);
    assert.ok(clip.seconds > 0.2 && clip.seconds <= 20, `时长异常：${clip.file} ${clip.seconds}`);
    const file = path.join(dir, clip.file);
    assert.ok(existsSync(file), clip.file);
    const bytes = statSync(file).size;
    assert.ok(bytes > 1000 && bytes < 400 * 1024, `${clip.file} 体积异常：${bytes}`);
  }
});

test('「读给我听」的说明、两级提示与固定反馈都有配音；共享反馈片段在 shared 组', () => {
  for (const lesson of lessons) {
    assert.ok(byId.has(textHash(lesson.instruction)), lesson.id);
    const hints = lesson.hints || pieces[lesson.piece].hints;
    for (const hint of hints) assert.ok(byId.has(textHash(hint)), `${lesson.id} 提示`);
  }
  const sharedFeedback = Object.values(text.feedback).filter((v) => typeof v === 'string');
  for (const line of sharedFeedback) assert.ok(byId.has(textHash(line)), line);
  for (const piece of Object.values(pieces)) {
    for (const fn of [text.feedback.welcome, text.feedback.selected, text.feedback.pieceStuck]) {
      const clip = byId.get(textHash(fn(piece.name)));
      assert.ok(clip, fn(piece.name));
      assert.ok(clip.lessons.includes(LECTURE_SHARED_GROUP));
    }
  }
  for (const line of [text.feedback.claimReady('fifty'), text.feedback.claimReady('threefold')]) {
    assert.ok(byId.has(textHash(line)), line);
  }
  for (const key of ['thinking', 'yourTurn', 'engineTurn', 'hintMoves', 'hintCheck', 'hintCapture', 'hintGeneral']) {
    assert.ok(byId.has(textHash(text.practice[key])), key);
  }
  for (const line of Object.values(text.practice.result)) assert.ok(byId.has(textHash(line)), line);
});

test('按关卡懒加载：每关专属片段 2–8 段且体积可控，共享反馈片段不被塞进单关预加载组', () => {
  for (const lesson of lessons) {
    const own = manifest.clips.filter((clip) => clip.lessons.includes(lesson.id));
    assert.ok(own.length >= 2 && own.length <= 8, `${lesson.id} 专属片段数 ${own.length}`);

    const bytes = own.reduce((sum, clip) => {
      return sum + statSync(path.join(dir, clip.file)).size;
    }, 0);
    assert.ok(bytes < 320 * 1024, `${lesson.id} 预加载片段总体积 ${bytes}`);
  }
});
