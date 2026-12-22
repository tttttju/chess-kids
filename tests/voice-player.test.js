import { test } from 'node:test';
import assert from 'node:assert/strict';
import { VoicePlayer, textHash } from '../src/voice-player.js';

const fakeAudio = () => {
  const listeners = new Map();
  return {
    plays: 0,
    pauses: 0,
    playbackRate: 1,
    volume: 1,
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

const CLIPS = [
  { id: 'a', file: 'a.m4a', seconds: 2, group: 'g' },
  { id: 'b', file: 'b.m4a', seconds: 2, group: 'g' },
  { id: 'c', file: 'c.m4a', seconds: 2, group: 'h' },
];

const makePlayer = (opts = {}) => {
  const created = [];
  const clock = fakeClock();
  const player = new VoicePlayer({
    clips: CLIPS,
    audioFactory: (src) => {
      const audio = fakeAudio();
      audio.src = src;
      created.push(audio);
      return audio;
    },
    timers: clock,
    ...opts,
  });
  player.unlock();
  return { player, created, clock };
};

const settled = (promise) => {
  const state = { done: false };
  promise.then(() => {
    state.done = true;
  });
  return state;
};

test('单条朗读在 ended 后 resolve，看门狗被清理', async () => {
  const { player, created, clock } = makePlayer();
  const state = settled(player.say('a'));
  await Promise.resolve();
  assert.equal(state.done, false);
  created[0].emit('ended');
  await Promise.resolve();
  assert.equal(state.done, true);
  assert.equal(clock.pending(), 0);
});

test('按序朗读多条：前一条 ended 后才播下一条，全部完成才 resolve', async () => {
  const { player, created, clock } = makePlayer();
  const state = settled(player.say(['a', 'b']));
  await Promise.resolve();
  assert.equal(created.length, 1);
  created[0].emit('ended');
  await Promise.resolve();
  assert.equal(state.done, false);
  assert.equal(created.length, 2);
  assert.equal(created[1].src, 'b.m4a');
  created[1].emit('ended');
  await Promise.resolve();
  assert.equal(state.done, true);
  assert.equal(clock.pending(), 0);
});

test('新 say 打断旧序列：旧等待立即结束，旧音频停止', async () => {
  const { player, created } = makePlayer();
  const first = settled(player.say(['a', 'b']));
  await Promise.resolve();
  const second = settled(player.say('c'));
  await Promise.resolve();
  assert.equal(first.done, true);
  assert.equal(second.done, false);
  assert.ok(created[0].pauses >= 1);
  created.at(-1).emit('ended');
  await Promise.resolve();
  assert.equal(second.done, true);
});

test('缺失条目立即放行；关闭或未解锁不创建音频', async () => {
  const { player, created } = makePlayer();
  await player.say('missing');
  player.setEnabled(false);
  await player.say('a');
  assert.equal(created.length, 0);
  player.setEnabled(true);
  player.unlocked = false;
  await player.say('a');
  assert.equal(created.length, 0);
});

test('加载 error 与 ended 丢失都静默放行', async () => {
  const { player, created, clock } = makePlayer();
  const failed = settled(player.say('a'));
  await Promise.resolve();
  created[0].emit('error');
  await Promise.resolve();
  assert.equal(failed.done, true);
  const lost = settled(player.say('b'));
  await Promise.resolve();
  clock.advance((2 * 1000) / 0.75 + 2000);
  await Promise.resolve();
  assert.equal(lost.done, true);
});

test('onActive 在发声时为真、完成与取消后为假（供音效避让）', async () => {
  const calls = [];
  const { player, created } = makePlayer({ onActive: (active) => calls.push(active) });
  const p = player.say('a');
  await Promise.resolve();
  assert.deepEqual(calls, [true]);
  created[0].emit('ended');
  await p;
  assert.deepEqual(calls, [true, false]);
  player.say('b');
  await Promise.resolve();
  player.cancel();
  assert.deepEqual(calls, [true, false, true, false]);
});

test('音量函数应用到新音频，setVolume 后 refresh 到已建音频', async () => {
  let level = 0.5;
  const { player, created } = makePlayer({ volume: () => level });
  player.say('a');
  await Promise.resolve();
  assert.equal(created[0].volume, 0.5);
  level = 0.9;
  player.refreshVolume();
  assert.equal(created[0].volume, 0.9);
  player.setVolume(2);
  assert.equal(created[0].volume, 1);
});

test('暂停挂起未播段落，恢复后继续序列', async () => {
  const { player, created } = makePlayer();
  const state = settled(player.say(['a', 'b']));
  await Promise.resolve();
  player.setPaused(true);
  created[0].emit('ended'); // 暂停中 ended 丢失也不推进
  await Promise.resolve();
  player.setPaused(false);
  await Promise.resolve();
  assert.equal(state.done, false);
  assert.equal(created.length, 2);
  created[1].emit('ended');
  await Promise.resolve();
  assert.equal(state.done, true);
});

test('暂停时 say 挂起，恢复后播放；再次暂停前的新 say 替换挂起', async () => {
  const { player, created } = makePlayer();
  player.setPaused(true);
  const first = settled(player.say('a'));
  const second = settled(player.say('b'));
  await Promise.resolve();
  assert.equal(first.done, true);
  assert.equal(created.length, 0);
  player.setPaused(false);
  await Promise.resolve();
  assert.equal(created.length, 1);
  assert.equal(created[0].src, 'b.m4a');
  created[0].emit('ended');
  await Promise.resolve();
  assert.equal(second.done, true);
});

test('textHash 稳定且与配音清单共用同一实现', () => {
  assert.equal(textHash('你好'), textHash('你好'));
  assert.notEqual(textHash('你好'), textHash('你好！'));
  assert.match(textHash('你好'), /^[0-9a-f]{8}$/);
});
