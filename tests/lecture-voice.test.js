import test from 'node:test';
import assert from 'node:assert/strict';
import { LectureReader } from '../src/lecture-voice.js';
import { textHash } from '../src/voice-player.js';

function fakePlayer() {
  return {
    clips: new Map(),
    active: false,
    unlocked: false,
    sayCalls: [],
    cancelCount: 0,
    prepared: [],
    setClips(clips) {
      for (const c of clips) this.clips.set(c.id, c);
    },
    unlock() {
      this.unlocked = true;
    },
    prepare(group) {
      this.prepared.push(group);
    },
    cancel() {
      this.cancelCount += 1;
      this.active = false;
    },
    say(ids) {
      this.sayCalls.push(ids);
      this.active = true;
      return new Promise(() => {});
    },
  };
}

function setup(autoRead = true) {
  const player = fakePlayer();
  player.setClips([
    { id: textHash('说明'), file: 'a.m4a', seconds: 2, group: ['l1'] },
    { id: textHash('反馈'), file: 'b.m4a', seconds: 2, group: ['shared'] },
    { id: textHash('提示'), file: 'c.m4a', seconds: 2, group: ['l1'] },
  ]);
  const reader = new LectureReader({ player, autoRead });
  reader.setClips([
    { id: textHash('说明'), file: 'a.m4a', seconds: 2, lessons: ['l1'] },
    { id: textHash('反馈'), file: 'b.m4a', seconds: 2, lessons: ['shared'] },
  ]);
  return { player, rawPlayer: player, reader };
}

test('setClips 按原文哈希登记并按 lessons 数组建组', () => {
  const { player } = setup();
  assert.equal(player.clips.get(textHash('说明')).file, 'a.m4a');
  assert.deepEqual(player.clips.get(textHash('反馈')).group, ['shared']);
});

test('speak 只朗读有配音的片段、跳过空串与动态无配音文本并按序拼接', () => {
  const { player, reader } = setup();
  reader.speak(['说明', '', '带坐标 d4→e4 的动态文案', '提示', '说明']);
  assert.deepEqual(player.sayCalls, [[textHash('说明'), textHash('提示')]]);
});

test('「读给我听」播放中再点一次停止，未播放时开始朗读', () => {
  const { player, reader } = setup();
  reader.toggle(['说明', '反馈']);
  assert.equal(reader.speaking, true);
  assert.deepEqual(player.sayCalls, [[textHash('说明'), textHash('反馈')]]);
  reader.toggle(['说明', '反馈']);
  assert.equal(reader.speaking, false);
  assert.equal(player.sayCalls.length, 1);
});

test('自动朗读默认开：进关未解锁不发声但预加载本关，首次解锁补读一次且同关不重读', () => {
  const { player, reader } = setup(true);
  reader.onRoute({ onLesson: true, courseId: 'l1', instruction: '说明' });
  assert.deepEqual(player.prepared, ['l1']);
  assert.equal(player.sayCalls.length, 0, '解锁前不应发声');
  reader.unlock();
  assert.equal(player.sayCalls.length, 1);
  assert.deepEqual(player.sayCalls[0], [textHash('说明')]);
  // 同一关重复路由（例如同关内重渲染）不重复自动朗读
  reader.onRoute({ onLesson: true, courseId: 'l1', instruction: '说明' });
  assert.equal(player.sayCalls.length, 1);
});

test('已解锁后换关自动读新说明，离开关卡停止朗读且回来后重新读', () => {
  const { player, rawPlayer, reader } = setup(true);
  rawPlayer.unlock();
  reader.onRoute({ onLesson: true, courseId: 'l1', instruction: '说明' });
  assert.equal(player.sayCalls.length, 1);
  reader.onRoute({ onLesson: true, courseId: 'l2', instruction: '第二关说明' });
  assert.equal(player.prepared.at(-1), 'l2');
  reader.onRoute({ onLesson: false });
  assert.equal(player.active, false);
  reader.onRoute({ onLesson: true, courseId: 'l1', instruction: '说明' });
  assert.equal(player.sayCalls.length, 2);
});

test('关闭自动朗读后不自动读，但手动「读给我听」仍可用', () => {
  const { player, rawPlayer, reader } = setup(false);
  rawPlayer.unlock();
  reader.unlock();
  reader.onRoute({ onLesson: true, courseId: 'l1', instruction: '说明' });
  assert.equal(player.sayCalls.length, 0);
  reader.toggle(['说明', '反馈']);
  assert.equal(player.sayCalls.length, 1);
  reader.setAutoRead(true);
  reader.setAutoRead(false);
  assert.equal(player.sayCalls.length, 1);
});
