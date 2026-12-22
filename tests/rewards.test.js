import { test } from 'node:test';
import assert from 'node:assert/strict';
import { lessons } from '../src/courses.js';
import { localDay } from '../src/progress.js';
import { dailyTasks } from '../src/rewards.js';

const BASE = new Date(2026, 11, 20, 12, 0, 0);
const DAY = localDay(BASE);
const at = (daysAgo, hour = 10) => new Date(2026, 11, 20 - daysAgo, hour).getTime();
const event = (kind, daysAgo, fields = {}) => ({ kind, t: at(daysAgo), ...fields });
const emptyRecords = () => lessons.map(() => ({ progress: { hintLevel: 0, practiceDone: false, checks: [] } }));
const masteredRecords = (day = DAY) =>
  lessons.map(() => ({ progress: { hintLevel: 0, practiceDone: true, checks: [true], interval: 7, dueDay: day + 7 } }));

const doneById = (model) => Object.fromEntries(model.tasks.map((task) => [task.id, task.done]));

test('无事件时三个任务都未完成且没有错误状态', () => {
  const model = dailyTasks([], emptyRecords(), DAY);
  assert.equal(model.day, DAY);
  assert.equal(model.allDone, false);
  assert.equal(model.allMastered, false);
  assert.equal(model.tasks.length, 3);
  assert.deepEqual(doneById(model), { practice: false, check: false, game: false });
  for (const task of model.tasks) {
    assert.equal(task.done, false);
    assert.ok(task.href.length > 0, task.id);
  }
  assert.equal(model.tasks.find((task) => task.id === 'game').href, './#practice');
  assert.equal(model.tasks.find((task) => task.id === 'practice').lessonId, lessons[0].id);
});

test('三个任务各自由对应当日事件点亮', () => {
  const cases = [
    ['practice', event('lesson-practice-pass', 0, { lessonId: 'rook-vertical', errors: 0, hintLevel: 0 })],
    ['check', event('lesson-check-pass', 0, { lessonId: 'rook-vertical' })],
    ['game', { ...event('practice-end', 0), winner: 'w', reason: 'checkmate', plies: 8 }],
  ];
  for (const [id, lit] of cases) {
    const model = dailyTasks([lit], emptyRecords(), DAY);
    assert.deepEqual(doneById(model), {
      practice: id === 'practice',
      check: id === 'check',
      game: id === 'game',
    });
    assert.equal(model.allDone, false);
  }
});

test('提前结束的对局、和棋和输棋也都算完成过一盘', () => {
  for (const result of [
    { winner: null, reason: 'early', plies: 2 },
    { winner: null, reason: 'stalemate', plies: 9 },
    { winner: 'b', reason: 'checkmate', plies: 11 },
  ]) {
    const model = dailyTasks([{ ...event('practice-end', 0), ...result }], emptyRecords(), DAY);
    assert.equal(doneById(model).game, true, JSON.stringify(result));
  }
});

test('其他事件不误点亮任务，例如独立挑战未通过不算完成', () => {
  const events = [
    event('lesson-start', 0, { lessonId: 'rook-vertical', phase: 'practice' }),
    event('lesson-error', 0, { lessonId: 'rook-vertical', phase: 'practice' }),
    event('lesson-hint', 0, { lessonId: 'rook-vertical', level: 1 }),
    event('lesson-check-fail', 0, { lessonId: 'rook-vertical', errors: 1 }),
    event('lesson-skip', 0, { lessonId: 'rook-vertical' }),
    event('lesson-restart', 0, { lessonId: 'rook-vertical' }),
    event('practice-start', 0, { side: 'w', assistance: 'learn', level: 1 }),
  ];
  const model = dailyTasks(events, emptyRecords(), DAY);
  assert.deepEqual(doneById(model), { practice: false, check: false, game: false });
});

test('昨日和明日的完成事件都不计入今天', () => {
  const events = [
    event('lesson-practice-pass', 1, { lessonId: 'rook-vertical', errors: 0, hintLevel: 0 }),
    event('lesson-check-pass', 1, { lessonId: 'rook-vertical' }),
    { ...event('practice-end', 1), winner: 'w', reason: 'checkmate', plies: 8 },
    event('lesson-practice-pass', -1, { lessonId: 'rook-vertical', errors: 0, hintLevel: 0 }),
    event('lesson-check-pass', -1, { lessonId: 'rook-vertical' }),
    { ...event('practice-end', -1), winner: 'w', reason: 'checkmate', plies: 8 },
  ];
  const model = dailyTasks(events, emptyRecords(), DAY);
  assert.deepEqual(doneById(model), { practice: false, check: false, game: false });
});

test('三项当日事件全部完成后卡片庆祝', () => {
  const events = [
    event('lesson-practice-pass', 0, { lessonId: 'rook-vertical', errors: 1, hintLevel: 1 }),
    event('lesson-check-pass', 0, { lessonId: 'rook-vertical' }),
    { ...event('practice-end', 0), winner: null, reason: 'early', plies: 4 },
  ];
  const model = dailyTasks(events, emptyRecords(), DAY);
  assert.deepEqual(doneById(model), { practice: true, check: true, game: true });
  assert.equal(model.allDone, true);
});

test('全部掌握时第一个任务改为复习任意一关，其余仍指向推荐关卡', () => {
  const model = dailyTasks([], masteredRecords(), DAY);
  assert.equal(model.allMastered, true);
  const practice = model.tasks.find((task) => task.id === 'practice');
  const check = model.tasks.find((task) => task.id === 'check');
  assert.equal(practice.review, true);
  assert.equal(practice.lessonId, lessons[0].id);
  assert.equal(practice.href, `?lesson=${lessons[0].id}`);
  assert.equal(check.lessonId, lessons[0].id);
  assert.equal(check.href, `?lesson=${lessons[0].id}`);

  const withNewLesson = emptyRecords();
  const notMastered = dailyTasks([], withNewLesson, DAY);
  assert.equal(notMastered.allMastered, false);
  assert.equal(notMastered.tasks.find((task) => task.id === 'practice').review, false);
  assert.equal(notMastered.tasks.find((task) => task.id === 'practice').lessonId, lessons[0].id);
});

test('推荐的是到期复测关卡时，独立挑战链接直接进入复测', () => {
  const records = masteredRecords();
  records[0].progress = { ...records[0].progress, interval: 7, dueDay: DAY };
  const model = dailyTasks([], records, DAY);
  const practice = model.tasks.find((task) => task.id === 'practice');
  const check = model.tasks.find((task) => task.id === 'check');
  assert.equal(model.allMastered, true);
  assert.equal(practice.lessonId, lessons[0].id);
  assert.equal(practice.href, `?lesson=${lessons[0].id}`);
  assert.equal(check.href, `?lesson=${lessons[0].id}&retest=1`);
});

test('完成每日 5 题同样点亮第一项练习任务并标记 drillDone', () => {
  const model = dailyTasks([event('daily-drill-complete', 0, { solved: 5, clean: 4 })], emptyRecords(), DAY);
  assert.equal(model.drillDone, true);
  assert.deepEqual(doneById(model), { practice: true, check: false, game: false });
  assert.equal(model.allDone, false);
});
