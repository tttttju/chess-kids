import { test } from 'node:test';
import assert from 'node:assert/strict';
import { load, save, freshRecord } from '../src/storage.js';
import { lessons } from '../src/courses.js';

const memory = () => {
  const map = new Map();
  return { map, getItem: (key) => map.get(key) ?? null, setItem: (key, value) => map.set(key, value) };
};
const fixed = (raw) => ({
  getItem: () => raw,
  setItem() {
    throw new Error('should not write');
  },
});
const lesson = (id) => lessons.find((course) => course.id === id);

test('保存并恢复记录，不同课程互不覆盖', () => {
  const storage = memory();
  const record = { ...freshRecord(), moves: [{ from: 'a4', to: 'h4' }], started: true };
  assert.equal(save(storage, record, 'rook-horizontal'), true);
  assert.deepEqual(load(storage, lesson('rook-horizontal')).moves, record.moves);
  assert.deepEqual(load(storage, lesson('rook-vertical')).moves, []);
});

test('存储访问异常与内容损坏分开处理，损坏时不写入', () => {
  const denied = load({
    getItem() {
      throw new Error('denied');
    },
  });
  assert.equal(denied.storageStatus, 'unavailable');
  assert.notEqual(denied.recoveryRequired, true);
  const broken = load(fixed('{bad'));
  assert.equal(broken.recoveryRequired, true);
  assert.equal(broken.storageStatus, 'damaged');
  assert.equal(save(null, freshRecord()), false);
  assert.equal(save(memory(), broken), false);
});

test('进度字段损坏时保留可恢复的走子记录并标记', () => {
  const raw = JSON.stringify({ ...freshRecord(), moves: [{ from: 'a1', to: 'a3' }], progress: { hintLevel: 999 } });
  const record = load(fixed(raw));
  assert.deepEqual(record.moves, [{ from: 'a1', to: 'a3' }]);
  assert.equal(record.recoveryRequired, true);
  assert.equal(record.progress.hintLevel, 0);
});

test('旧版走法练习存档迁移为走子记录，保留掌握和挑战阶段', () => {
  const v2 = {
    version: 2,
    position: 'h1',
    completed: true,
    started: true,
    progress: { hintLevel: 1, completed: true, mastered: true, checking: true, checkFailed: false, checks: [true] },
  };
  const record = load(fixed(JSON.stringify(v2)), lesson('rook-vertical'));
  assert.equal(record.phase, 'check');
  assert.deepEqual(record.moves, [{ from: 'a1', to: 'h1' }]);
  assert.deepEqual(record.progress, { hintLevel: 1, practiceDone: true, checks: [true] });
  assert.equal(record.legacy, true);
});

test('第一版存档从目标格恢复挑战阶段，用过提示的掌握不保留', () => {
  const raw = (p) =>
    JSON.stringify({
      version: 1,
      position: p.position,
      completed: true,
      progress: { hintLevel: p.hintLevel, completed: true, mastered: true, checking: false },
    });
  const challenge = load(fixed(raw({ position: 'h1', hintLevel: 1 })), lesson('rook-vertical'));
  assert.equal(challenge.phase, 'check');
  assert.deepEqual(challenge.progress.checks, [true]);
  const assisted = load(fixed(raw({ position: 'a5', hintLevel: 2 })), lesson('rook-vertical'));
  assert.equal(assisted.phase, 'practice');
  assert.deepEqual(assisted.progress.checks, []);
});

test('旧版实战关卡存档迁移完整走子记录', () => {
  const v2 = {
    version: 2,
    position: 'f1',
    completed: true,
    started: true,
    progress: { hintLevel: 1, completed: true, mastered: false, checking: false, checks: [] },
    game: { version: 1, initialFen: 'k3r3/8/8/8/8/8/8/4K3 w - - 0 1', moves: [{ from: 'e1', to: 'f1' }] },
  };
  const record = load(fixed(JSON.stringify(v2)), lesson('king-safety-check'));
  assert.deepEqual(record.moves, [{ from: 'e1', to: 'f1' }]);
  assert.equal(record.progress.practiceDone, true);
});

test('旧版进度字段损坏时标记需要恢复并保留位置', () => {
  const raw = JSON.stringify({ version: 1, position: 'b2', completed: false, progress: { hintLevel: 'bad' } });
  const record = load(fixed(raw), lesson('rook-vertical'));
  assert.equal(record.recoveryRequired, true);
  assert.deepEqual(record.moves, [{ from: 'a1', to: 'b2' }]);
  assert.equal(record.progress.hintLevel, 0);
});
