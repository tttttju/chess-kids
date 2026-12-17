import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Feedback, tonesFor, TONES } from '../src/feedback.js';
import { loadFeedbackPreferences, saveFeedbackPreferences } from '../src/storage.js';

const memory = () => {
  const map = new Map();
  return {
    map,
    getItem: (key) => map.get(key) ?? null,
    setItem: (key, value) => map.set(key, value),
  };
};

const fakeAudio = () => {
  const started = [];
  return {
    started,
    currentTime: 0,
    state: 'running',
    destination: {},
    createOscillator: () => ({
      frequency: { value: 0 },
      connect() {},
      start: (at) => started.push(at),
      stop() {},
    }),
    createGain: () => ({
      gain: { setValueAtTime() {}, exponentialRampToValueAtTime() {} },
      connect() {},
    }),
  };
};

test('三个音效都有音调定义', () => {
  for (const kind of ['move', 'solved', 'gentle']) {
    const tones = tonesFor(kind);
    assert.ok(Array.isArray(tones) && tones.length >= 1);
    assert.equal(tones, TONES[kind]);
  }
  assert.equal(tonesFor('missing'), null);
});

test('关闭声音后不创建音频，开启后按音调数量发声', () => {
  let created = 0;
  const audio = fakeAudio();
  const feedback = new Feedback({
    prefs: { sound: false, motion: true },
    audioFactory: () => {
      created++;
      return audio;
    },
  });
  assert.equal(feedback.play('solved'), false);
  assert.equal(created, 0);
  feedback.setSound(true);
  assert.equal(feedback.play('solved'), true);
  assert.equal(created, 1);
  assert.equal(audio.started.length, TONES.solved.length);
});

test('音频创建失败时安静返回 false，不抛出错误', () => {
  const feedback = new Feedback({
    prefs: { sound: true, motion: true },
    audioFactory: () => {
      throw new Error('audio unavailable');
    },
  });
  assert.equal(feedback.play('move'), false);
});

test('动画开关与系统的减少动画设置共同生效', () => {
  let saved = null;
  const feedback = new Feedback({ prefs: { sound: true, motion: true }, onChange: (prefs) => (saved = prefs) });
  assert.equal(feedback.motionEnabled, true);
  feedback.setMotion(false);
  assert.equal(feedback.motionEnabled, false);
  assert.deepEqual(saved, { sound: true, motion: false });
  const reduced = new Feedback({ prefs: { sound: true, motion: true }, reducedMotion: true });
  assert.equal(reduced.motionEnabled, false);
});

test('声音和动画偏好独立保存，旧数据或缺省视为开启', () => {
  const storage = memory();
  assert.deepEqual(loadFeedbackPreferences(storage), { sound: true, motion: true });
  assert.equal(saveFeedbackPreferences(storage, { sound: false, motion: true }), true);
  assert.deepEqual(loadFeedbackPreferences(storage), { sound: false, motion: true });
  storage.setItem('chess-kids-feedback-v1', '{broken');
  assert.deepEqual(loadFeedbackPreferences(storage), { sound: true, motion: true });
  assert.equal(loadFeedbackPreferences(null).sound, true);
});
