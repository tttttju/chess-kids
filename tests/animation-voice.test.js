import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { AnimationVoice, textHash } from '../src/animation-voice.js';
import { CH, CHAPTER_PRACTICE } from '../src/rules-animation-courses.js';
import { lessons } from '../src/courses.js';

const fakeAudio = () => {
  const listeners = new Map();
  return {
    plays: 0,
    pauses: 0,
    playbackRate: 1,
    preload: '',
    currentTime: 0,
    play() {
      this.plays += 1;
      return Promise.resolve();
    },
    pause() {
      this.pauses += 1;
    },
    addEventListener(ev, fn) {
      listeners.set(ev, fn);
    },
    removeEventListener(ev) {
      listeners.delete(ev);
    },
    emit(ev) {
      listeners.get(ev)?.();
    },
  };
};

const fakeClock = () => {
  let now = 0;
  let seq = 0;
  const timers = new Map();
  return {
    now: () => now,
    setTimeout(fn, ms) {
      const id = ++seq;
      timers.set(id, { at: now + ms, fn });
      return id;
    },
    clearTimeout(id) {
      timers.delete(id);
    },
    advance(ms) {
      now += ms;
      for (const [id, t] of [...timers]) {
        if (t.at <= now) {
          timers.delete(id);
          t.fn();
        }
      }
    },
    pending: () => timers.size,
  };
};

const CLIP = { lesson: 0, point: 0, file: 'l01-p0.m4a', seconds: 4, textHash: 'x' };

const makeVoice = (opts = {}) => {
  const created = [];
  const clock = fakeClock();
  const voice = new AnimationVoice({
    clips: [CLIP],
    audioFactory: (src) => {
      const audio = fakeAudio();
      audio.src = src;
      created.push(audio);
      return audio;
    },
    timers: clock,
    ...opts,
  });
  voice.unlock();
  return { voice, created, clock };
};

const settled = (promise) => {
  const state = { done: false };
  promise.then(() => {
    state.done = true;
  });
  return state;
};

test('朗读在 ended 后结束，看门狗被清理', async () => {
  const { voice, created, clock } = makeVoice();
  const p = voice.say(0, 0);
  const state = settled(p);
  await Promise.resolve();
  assert.equal(state.done, false);
  assert.equal(created.length, 1);
  assert.equal(created[0].plays, 1);
  created[0].emit('ended');
  await p;
  assert.equal(clock.pending(), 0);
});

test('暂停时挂起朗读且不触发看门狗，恢复后继续读完', async () => {
  const { voice, created, clock } = makeVoice();
  const p = voice.say(0, 0);
  const state = settled(p);
  voice.setPaused(true);
  assert.equal(created[0].pauses, 1);
  clock.advance(60000);
  await Promise.resolve();
  assert.equal(state.done, false);
  voice.setPaused(false);
  assert.equal(created[0].plays, 2);
  created[0].emit('ended');
  await p;
});

test('暂停中说出的讲义等到恢复后才发声', async () => {
  const { voice, created } = makeVoice();
  voice.setPaused(true);
  const p = voice.say(0, 0);
  const state = settled(p);
  await Promise.resolve();
  assert.equal(created.length, 0);
  assert.equal(state.done, false);
  voice.setPaused(false);
  await Promise.resolve();
  assert.equal(created.length, 1);
  created[0].emit('ended');
  await p;
});

test('倍速透传给当前与预加载的音频', async () => {
  const { voice, created } = makeVoice();
  voice.setRate(1.5);
  const p = voice.say(0, 0);
  assert.equal(created[0].playbackRate, 1.5);
  voice.setRate(0.75);
  assert.equal(created[0].playbackRate, 0.75);
  created[0].emit('ended');
  await p;
});

test('切课取消让等待中的朗读立即结束并停止发声', async () => {
  const { voice, created } = makeVoice();
  const p = voice.say(0, 0);
  voice.cancel();
  await p;
  assert.ok(created[0].pauses >= 1);
});

test('段落缺失时立即放行且不创建音频', async () => {
  const { voice, created } = makeVoice();
  await voice.say(9, 9);
  assert.equal(created.length, 0);
});

test('音频 error 事件静默放行', async () => {
  const { voice, created, clock } = makeVoice();
  const p = voice.say(0, 0);
  created[0].emit('error');
  await p;
  assert.equal(clock.pending(), 0);
});

test('ended 丢失时看门狗按最慢倍速上限放行', async () => {
  const { voice, clock } = makeVoice();
  const p = voice.say(0, 0);
  const state = settled(p);
  clock.advance((4 * 1000) / 0.75 + 1999);
  await Promise.resolve();
  assert.equal(state.done, false);
  clock.advance(2);
  await p;
});

test('关闭配音立即放行等待中的朗读，不再创建音频', async () => {
  const { voice, created } = makeVoice();
  const p = voice.say(0, 0);
  voice.setEnabled(false);
  await p;
  const before = created.length;
  await voice.say(0, 0);
  assert.equal(created.length, before);
});

test('未解锁（无用户交互）时静默放行', async () => {
  const created = [];
  const voice = new AnimationVoice({
    clips: [CLIP],
    audioFactory: () => {
      created.push(1);
      return fakeAudio();
    },
    timers: fakeClock(),
  });
  await voice.say(0, 0);
  assert.equal(created.length, 0);
});

test('音频工厂抛错或 play 被拒绝时静默放行', async () => {
  const throwing = new AnimationVoice({
    clips: [CLIP],
    audioFactory: () => {
      throw new Error('unavailable');
    },
    timers: fakeClock(),
  });
  throwing.unlock();
  await throwing.say(0, 0);

  const blocked = new AnimationVoice({
    clips: [CLIP],
    audioFactory: () => {
      const audio = fakeAudio();
      audio.play = () => Promise.reject(new Error('autoplay blocked'));
      return audio;
    },
    timers: fakeClock(),
  });
  blocked.unlock();
  await blocked.say(0, 0);
});

test('按课预加载并释放上一课音频', () => {
  const clips = [
    CLIP,
    { lesson: 0, point: 1, file: 'l01-p1.m4a', seconds: 3, textHash: 'y' },
    { lesson: 1, point: 0, file: 'l02-p0.m4a', seconds: 3, textHash: 'z' },
  ];
  const created = [];
  const voice = new AnimationVoice({
    clips,
    audioFactory: (src) => {
      const audio = fakeAudio();
      audio.src = src;
      created.push(audio);
      return audio;
    },
    timers: fakeClock(),
  });
  voice.prepare(0);
  assert.equal(created.length, 2);
  assert.ok(created.every((a) => a.preload === 'auto'));
  voice.prepare(1);
  assert.equal(created.length, 3);
  assert.ok(created[0].pauses >= 1 && created[1].pauses >= 1);
});

test('文本哈希稳定且随内容变化', () => {
  assert.equal(textHash('兵只能向正前方走'), textHash('兵只能向正前方走'));
  assert.notEqual(textHash('兵只能向正前方走'), textHash('兵只能向正前方走。'));
  assert.match(textHash(''), /^[0-9a-f]{8}$/);
});

test('清单覆盖全部讲义：文件存在、时长为正、哈希与原文一致', () => {
  const root = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
  const dir = path.join(root, 'assets', 'audio', 'rules');
  const manifest = JSON.parse(readFileSync(path.join(dir, 'manifest.json'), 'utf8'));
  const total = CH.reduce((n, c) => n + c.points.length, 0);
  assert.equal(manifest.clips.length, total);
  const seen = new Set();
  CH.forEach((course, lesson) => {
    course.points.forEach((text, point) => {
      const clip = manifest.clips.find((c) => c.lesson === lesson && c.point === point);
      assert.ok(clip, `第 ${lesson + 1} 课第 ${point + 1} 条缺少配音`);
      assert.ok(!seen.has(clip.file), `重复文件 ${clip.file}`);
      seen.add(clip.file);
      assert.ok(clip.seconds > 0, `${clip.file} 时长无效`);
      assert.equal(clip.textHash, textHash(text), `${clip.file} 文本已改动，需重录（npm run voice:manifest）`);
      assert.ok(existsSync(path.join(dir, clip.file)), `${clip.file} 不存在`);
    });
  });
});

test('规则动画每节课的去练入口均指向有效关卡或陪练页', () => {
  assert.equal(CHAPTER_PRACTICE.length, CH.length);
  const validIds = new Set(lessons.map((course) => course.id));
  CHAPTER_PRACTICE.forEach((entry, index) => {
    assert.ok(entry.label && entry.label.trim().length > 0, `第 ${index + 1} 课缺少去练按钮文案`);
    if (entry.lessonId) {
      assert.ok(validIds.has(entry.lessonId), `第 ${index + 1} 课指向不存在的关卡：${entry.lessonId}`);
      assert.equal(entry.href, `./?lesson=${entry.lessonId}`);
    } else {
      assert.equal(entry.href, './#practice');
    }
  });
});
