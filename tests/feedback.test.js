import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, statSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { Feedback, tonesFor, TONES, SFX_KINDS, VOLUME_LEVELS, sfxForMove, normalizeVolume } from '../src/feedback.js';
import { loadFeedbackPreferences, saveFeedbackPreferences, parseFeedbackRaw } from '../src/storage.js';

const root = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const sfxDir = path.join(root, 'assets', 'audio', 'sfx');

const memory = () => {
  const map = new Map();
  return {
    map,
    getItem: (key) => map.get(key) ?? null,
    setItem: (key, value) => map.set(key, value),
  };
};

// Fake WebAudio context covering both the tone fallback and the sample path.
const fakeAudio = () => {
  const started = [];
  const samples = [];
  const gains = [];
  const gain = () => {
    const node = {
      gain: { value: 1, setValueAtTime() {}, exponentialRampToValueAtTime() {} },
      connect() {},
    };
    gains.push(node);
    return node;
  };
  return {
    started,
    samples,
    gains,
    currentTime: 0,
    state: 'running',
    destination: {},
    createOscillator: () => ({
      frequency: { value: 0 },
      connect() {},
      start: (at) => started.push(at),
      stop() {},
    }),
    createGain: gain,
    createDynamicsCompressor: () => ({ connect() {} }),
    createBufferSource: () => {
      const node = {
        buffer: null,
        playbackRate: { value: 1 },
        connect() {},
        start: () => samples.push(node),
      };
      return node;
    },
    decodeAudioData: async (data) => ({ tag: data }),
  };
};

// Serves the real manifest but tiny fake payloads, so tests need no decoding.
const sampleFetcher = (manifest) => async (url) => {
  if (url.endsWith('manifest.json')) return { ok: true, json: async () => manifest };
  return { ok: true, arrayBuffer: async () => url };
};

const manifestOf = (...kinds) => ({
  version: 1,
  events: Object.fromEntries(kinds.map((kind) => [kind, [{ file: `${kind}-1.m4a`, seconds: 0.2 }]])),
});

test('12 种事件都有样本清单与合成兜底', () => {
  assert.equal(SFX_KINDS.length, 12);
  for (const kind of SFX_KINDS) {
    const tones = tonesFor(kind);
    assert.ok(Array.isArray(tones) && tones.length >= 1, kind);
    assert.ok(Object.values(TONES).includes(tones), kind);
  }
  assert.equal(tonesFor('missing'), null);
  assert.equal(tonesFor('gentle'), TONES.gentle);
});

test('走子事实按 易位>升变>将军>吃子>落子 选音效', () => {
  assert.equal(sfxForMove(null), 'move');
  assert.equal(sfxForMove({}), 'move');
  assert.equal(sfxForMove({ captured: true }), 'capture');
  assert.equal(sfxForMove({ check: true, captured: true }), 'check');
  assert.equal(sfxForMove({ promotion: true, check: true }), 'promote');
  assert.equal(sfxForMove({ castle: true, promotion: true, check: true, captured: true }), 'castle');
});

test('关闭声音后不创建音频，开启后按音调数量发声（兜底路径）', () => {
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

test('unlock 后按清单解码样本，play 播放样本而非振荡器', async () => {
  const audio = fakeAudio();
  const feedback = new Feedback({
    audioFactory: () => audio,
    fetcher: sampleFetcher(manifestOf('move', 'win')),
    rand: () => 0,
  });
  // 解锁前走兜底音调。
  assert.equal(feedback.play('move'), true);
  assert.equal(audio.started.length, TONES.move.length);
  await feedback.unlock();
  assert.equal(feedback.play('move'), true);
  assert.equal(audio.samples.length, 1);
  assert.equal(audio.samples[0].buffer.tag, 'assets/audio/sfx/move-1.m4a');
  assert.equal(audio.started.length, TONES.move.length);
  // 未提供样本的事件仍走兜底。
  assert.equal(feedback.play('blocked'), true);
  assert.equal(audio.started.length, TONES.move.length + TONES.gentle.length);
});

test('变体、速率与力度都在设计范围内随机', async () => {
  const manifest = { version: 1, events: { move: [1, 2, 3].map((n) => ({ file: `move-${n}.m4a`, seconds: 0.2 })) } };
  for (const rand of [() => 0, () => 0.999]) {
    const ctx = fakeAudio();
    const feedback = new Feedback({ audioFactory: () => ctx, fetcher: sampleFetcher(manifest), rand });
    await feedback.unlock();
    feedback.play('move');
    const node = ctx.samples.at(-1);
    assert.ok(node.playbackRate.value >= 0.97 && node.playbackRate.value <= 1.03);
    const velocity = ctx.gains.at(-1).gain.value;
    assert.ok(velocity >= 0.85 && velocity <= 1.15);
    assert.equal(node.buffer.tag, `assets/audio/sfx/move-${rand() === 0 ? 1 : 3}.m4a`);
  }
});

test('清单或文件加载失败时静默退回合成音', async () => {
  const audio = fakeAudio();
  const broken = new Feedback({
    audioFactory: () => audio,
    fetcher: async () => ({ ok: false }),
  });
  await broken.unlock();
  assert.equal(broken.play('capture'), true);
  assert.equal(audio.started.length, TONES.move.length);

  const audio2 = fakeAudio();
  const badFile = new Feedback({
    audioFactory: () => audio2,
    fetcher: async (url) =>
      url.endsWith('manifest.json') ? { ok: true, json: async () => manifestOf('move') } : { ok: false },
  });
  await badFile.unlock();
  assert.equal(badFile.play('move'), true);
  assert.equal(audio2.samples.length, 0);
  assert.equal(audio2.started.length, TONES.move.length);
});

test('音量三档生效，配音避让只压低音效支路', () => {
  const audio = fakeAudio();
  let saved = null;
  const feedback = new Feedback({
    audioFactory: () => audio,
    onChange: (prefs) => (saved = prefs),
  });
  feedback.play('move'); // 建立音频图
  const mid = feedback.sfxGainValue;
  feedback.setSfxVolume('low');
  assert.ok(feedback.sfxGainValue < mid);
  feedback.setSfxVolume('high');
  assert.ok(feedback.sfxGainValue > mid);
  assert.equal(saved.sfxVolume, 'high');
  feedback.setSfxVolume('nonsense');
  assert.equal(feedback.prefs.sfxVolume, 'mid');
  const before = feedback.sfxGainValue;
  const voice = feedback.voiceGainValue;
  feedback.duck(true);
  assert.equal(feedback.sfxGainValue, before * 0.5);
  assert.equal(feedback.voiceGainValue, voice);
  feedback.duck(false);
  assert.equal(feedback.sfxGainValue, before);
  feedback.setVoiceVolume('low');
  assert.ok(feedback.voiceGainValue < voice);
  assert.equal(normalizeVolume('bad'), 'mid');
  assert.deepEqual([...VOLUME_LEVELS], ['low', 'mid', 'high']);
});

test('动画开关与系统的减少动画设置共同生效', () => {
  let saved = null;
  const feedback = new Feedback({ prefs: { sound: true, motion: true }, onChange: (prefs) => (saved = prefs) });
  assert.equal(feedback.motionEnabled, true);
  feedback.setMotion(false);
  assert.equal(feedback.motionEnabled, false);
  assert.deepEqual(saved, {
    sound: true,
    motion: false,
    sfxVolume: 'mid',
    voiceVolume: 'mid',
    companionVoice: true,
    autoRead: true,
  });
  const reduced = new Feedback({ prefs: { sound: true, motion: true }, reducedMotion: true });
  assert.equal(reduced.motionEnabled, false);
});

test('声音、动画与音量偏好独立保存，旧数据补默认音量，损坏回退', () => {
  const storage = memory();
  assert.deepEqual(loadFeedbackPreferences(storage), {
    sound: true,
    motion: true,
    sfxVolume: 'mid',
    voiceVolume: 'mid',
    companionVoice: true,
    autoRead: true,
  });
  assert.equal(saveFeedbackPreferences(storage, { sound: false, motion: true, sfxVolume: 'low' }), true);
  assert.deepEqual(loadFeedbackPreferences(storage), {
    sound: false,
    motion: true,
    sfxVolume: 'low',
    voiceVolume: 'mid',
    companionVoice: true,
    autoRead: true,
  });
  // 旧版本数据没有音量字段：按中档补齐，不视为损坏。
  storage.setItem('chess-kids-feedback-v1', JSON.stringify({ version: 1, sound: true, motion: false }));
  assert.deepEqual(loadFeedbackPreferences(storage), {
    sound: true,
    motion: false,
    sfxVolume: 'mid',
    voiceVolume: 'mid',
    companionVoice: true,
    autoRead: true,
  });
  storage.setItem('chess-kids-feedback-v1', JSON.stringify({ version: 1, sound: true, motion: true, sfxVolume: 'x' }));
  assert.deepEqual(loadFeedbackPreferences(storage), {
    sound: true,
    motion: true,
    sfxVolume: 'mid',
    voiceVolume: 'mid',
    companionVoice: true,
    autoRead: true,
  });
  storage.setItem('chess-kids-feedback-v1', '{broken');
  assert.equal(loadFeedbackPreferences(storage).sound, true);
  assert.equal(loadFeedbackPreferences(null).sound, true);
});

test('样本清单覆盖全部事件：文件存在、时长为正、单文件不超过 40 KB', () => {
  const manifest = JSON.parse(readFileSync(path.join(sfxDir, 'manifest.json'), 'utf8'));
  assert.equal(manifest.version, 1);
  assert.deepEqual(Object.keys(manifest.events).sort(), [...SFX_KINDS].sort());
  let files = 0;
  for (const kind of SFX_KINDS) {
    const entries = manifest.events[kind];
    assert.ok(entries.length >= 1, kind);
    for (const entry of entries) {
      const file = path.join(sfxDir, entry.file);
      assert.ok(entry.seconds > 0 && entry.seconds <= 1.5, entry.file);
      assert.ok(statSync(file).size <= 40 * 1024, entry.file);
      files++;
    }
  }
  assert.equal(manifest.events.move.length, 3);
  assert.equal(manifest.events.capture.length, 2);
  assert.ok(files >= 15);
});

test('autoRead 偏好默认开、可保存关闭并经解析恢复，非布尔值视为损坏', () => {
  const memory = new Map();
  const storage = {
    getItem: (key) => (memory.has(key) ? memory.get(key) : null),
    setItem: (key, value) => memory.set(key, value),
  };
  assert.equal(loadFeedbackPreferences(storage).autoRead, true);
  const feedback = new Feedback({ prefs: loadFeedbackPreferences(storage) });
  let latest = null;
  feedback.onChange = (prefs) => {
    latest = prefs;
  };
  feedback.setAutoRead(false);
  assert.equal(latest.autoRead, false);
  assert.equal(saveFeedbackPreferences(storage, latest), true);
  assert.equal(loadFeedbackPreferences(storage).autoRead, false);
  storage.setItem('chess-kids-feedback-v1', JSON.stringify({ version: 1, sound: true, motion: true, autoRead: 'yes' }));
  assert.equal(parseFeedbackRaw(storage.getItem('chess-kids-feedback-v1')).status, 'damaged');
});
