import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  freshProgress,
  requestHint,
  completeAttempt,
  isMastered,
  restartProgress,
  lessonStatus,
  summarizeLessons,
  recommendLesson,
  knowledgeStatus,
} from '../src/progress.js';

const hinted = (level) => {
  let p = freshProgress();
  for (let i = 0; i < level; i++) p = requestHint(p);
  return p;
};

test('无提示、无错误完成练习记一次独立通过', () => {
  const p = completeAttempt(freshProgress(), 'practice', 0);
  assert.deepEqual(p.checks, [true]);
  assert.equal(isMastered(p), true);
});

test('练习中出错或用过提示只算练习完成，不记为未通过', () => {
  for (const p of [completeAttempt(freshProgress(), 'practice', 2), completeAttempt(hinted(1), 'practice', 0)]) {
    assert.equal(p.practiceDone, true);
    assert.deepEqual(p.checks, []);
    assert.equal(isMastered(p), false);
  }
});

test('任何级别的提示都不能替代独立挑战，提示最多三级', () => {
  for (let level = 1; level <= 3; level++)
    assert.equal(isMastered(completeAttempt(hinted(level), 'practice', 0)), false);
  assert.equal(hinted(5).hintLevel, 3);
});

test('独立挑战按是否出错记录，最多保留最近五次', () => {
  let p = completeAttempt(hinted(3), 'practice', 0);
  for (let i = 0; i < 6; i++) p = completeAttempt(p, 'check', 1);
  assert.deepEqual(p.checks, [false, false, false, false, false]);
  p = completeAttempt(p, 'check', 0);
  assert.deepEqual(p.checks, [false, false, false, false, true]);
  assert.equal(isMastered(p), true);
});

test('掌握后一次未通过仍保留，连续两次未通过退回练习中', () => {
  let p = completeAttempt(freshProgress(), 'practice', 0);
  p = completeAttempt(p, 'check', 1);
  assert.equal(isMastered(p), true);
  p = completeAttempt(p, 'check', 1);
  assert.equal(isMastered(p), false);
  assert.equal(lessonStatus({ progress: p }), 'completed');
});

test('示范记录在重新开始后保留，掌握后才清除', () => {
  assert.equal(restartProgress(hinted(3)).hintLevel, 3);
  const mastered = completeAttempt(completeAttempt(hinted(3), 'practice', 0), 'check', 0);
  assert.equal(restartProgress(mastered).hintLevel, 0);
});

test('课程状态区分未开始、练习中、完成与掌握', () => {
  const records = [
    {},
    { started: true },
    { progress: { practiceDone: true, checks: [] } },
    { progress: { practiceDone: true, checks: [true] } },
  ];
  assert.deepEqual(records.map(lessonStatus), ['new', 'practicing', 'completed', 'mastered']);
  assert.deepEqual(summarizeLessons(records), { new: 1, practicing: 1, completed: 1, mastered: 1 });
});

test('推荐依次为最近未通过、待独立挑战、练习中、第一个未开始', () => {
  const items = [{ id: 'a' }, { id: 'b' }, { id: 'c' }, { id: 'd' }];
  const done = { progress: { practiceDone: true, checks: [] } };
  const mastered = { progress: { practiceDone: true, checks: [true] } };
  const failed = { progress: { practiceDone: true, checks: [true, false] } };
  assert.equal(recommendLesson(items, [{}, { started: true }, done, failed]).id, 'd');
  assert.equal(recommendLesson(items, [{}, { started: true }, done, mastered]).id, 'c');
  assert.equal(recommendLesson(items, [{}, { started: true }, mastered, mastered]).id, 'b');
  assert.equal(recommendLesson(items, [{}, mastered, mastered, mastered]).id, 'a');
  assert.equal(
    recommendLesson(
      items,
      items.map(() => mastered),
    ),
    null,
  );
});

test('知识点在所有相关关卡掌握后才算掌握', () => {
  const points = [{ id: 'x' }, { id: 'y' }, { id: 'z' }];
  const lessons = [{ knowledge: ['x'] }, { knowledge: ['x', 'y'] }, { knowledge: ['z'] }];
  const mastered = { progress: { practiceDone: true, checks: [true] } };
  const result = knowledgeStatus(points, lessons, [mastered, { started: true }, {}]);
  assert.deepEqual(
    result.map((point) => point.status),
    ['practicing', 'practicing', 'new'],
  );
  assert.deepEqual(
    knowledgeStatus(points, lessons, [mastered, mastered, mastered]).map((p) => p.status),
    ['mastered', 'mastered', 'mastered'],
  );
});

import { text } from '../src/text.js';
test('每种课程状态都有对应的界面说明', () => {
  for (const status of ['new', 'practicing', 'completed', 'mastered'])
    assert.equal(typeof text.progress[status], 'string');
});

test('复测按本地日期递增，提前练习不提前升级，失败后重新排程', () => {
  let p = completeAttempt(freshProgress(), 'practice', 0, 100);
  for (const [day, errors, due] of [
    [100, 0, 101],
    [101, 0, 104],
    [106, 0, 113],
    [113, 0, 120],
    [120, 1, null],
    [121, 0, 122],
  ]) {
    p = completeAttempt(p, 'check', errors, day);
    assert.equal(p.dueDay, due);
  }
  assert.equal(recommendLesson(['new', 'review'], [{}, { progress: p }], 121), 'new');
  assert.equal(recommendLesson(['new', 'review'], [{}, { progress: p }], 122), 'review');
});
