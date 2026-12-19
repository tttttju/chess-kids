import { test } from 'node:test';
import assert from 'node:assert/strict';
import { localDay } from '../src/progress.js';
import { weeklyReport } from '../src/report.js';

const BASE = new Date(2026, 11, 20, 12, 0, 0);
const DAY = localDay(BASE);
const at = (daysAgo, hour = 10, minute = 0) => new Date(2026, 11, 20 - daysAgo, hour, minute).getTime();
const event = (kind, daysAgo, fields = {}) => ({ kind, t: at(daysAgo), ...fields });

const fixedEvents = [
  // Outside the rolling window: day 7 and day 8 are never counted.
  { kind: 'lesson-start', t: at(8), lessonId: 'rook-vertical', phase: 'practice' },
  { kind: 'lesson-start', t: at(7), lessonId: 'queen-movement', phase: 'practice' },
  { kind: 'lesson-error', t: at(7), lessonId: 'queen-movement', phase: 'practice' },
  { kind: 'lesson-hint', t: at(7), lessonId: 'queen-movement', level: 1 },
  { kind: 'lesson-check-fail', t: at(7), lessonId: 'queen-movement', errors: 1 },
  { kind: 'practice-start', t: at(7), side: 'w', assistance: 'learn', level: 1 },
  { kind: 'practice-end', t: at(7) + 5000, winner: 'w', reason: 'checkmate', plies: 8 },
  // Day 6: oldest day in the window.
  event('lesson-start', 6, { lessonId: 'rook-vertical', phase: 'practice' }),
  event('lesson-error', 6, { lessonId: 'rook-vertical', phase: 'practice' }),
  event('lesson-hint', 6, { lessonId: 'rook-vertical', level: 1 }),
  event('lesson-check-pass', 6, { lessonId: 'rook-vertical' }),
  // Day 4.
  event('lesson-start', 4, { lessonId: 'rook-vertical', phase: 'practice' }),
  event('lesson-start', 4, { lessonId: 'bishop-diagonal', phase: 'practice' }),
  event('lesson-error', 4, { lessonId: 'bishop-diagonal', phase: 'practice' }),
  event('lesson-check-fail', 4, { lessonId: 'bishop-diagonal', errors: 1 }),
  // Day 3: White wins.
  event('practice-start', 3, { side: 'w', assistance: 'learn', level: 1 }),
  { ...event('practice-end', 3), winner: 'w', reason: 'checkmate', plies: 10 },
  // Day 2: playing Black, White wins.
  event('practice-start', 2, { side: 'b', assistance: 'try', level: 2 }),
  { ...event('practice-end', 2), winner: 'w', reason: 'checkmate', plies: 12 },
  // Day 1: draw and another errors.
  event('lesson-start', 1, { lessonId: 'knight-jump', phase: 'practice' }),
  event('lesson-error', 1, { lessonId: 'knight-jump', phase: 'practice' }),
  event('lesson-error', 1, { lessonId: 'knight-jump', phase: 'practice' }),
  event('lesson-error', 1, { lessonId: 'rook-vertical', phase: 'practice' }),
  event('lesson-error', 1, { lessonId: 'bishop-diagonal', phase: 'practice' }),
  event('practice-start', 1, { side: 'w', assistance: 'learn', level: 1 }),
  { ...event('practice-end', 1), winner: null, reason: 'claim', plies: 20 },
  // Today: early end, checks and hints; future events are ignored.
  event('lesson-start', 0, { lessonId: 'pawn-forward', phase: 'practice' }),
  event('lesson-error', 0, { lessonId: 'rook-vertical', phase: 'practice' }),
  event('lesson-error', 0, { lessonId: 'pawn-forward', phase: 'practice' }),
  event('lesson-hint', 0, { lessonId: 'pawn-forward', level: 1 }),
  event('lesson-hint', 0, { lessonId: 'pawn-forward', level: 2 }),
  event('lesson-check-pass', 0, { lessonId: 'pawn-forward' }),
  event('practice-start', 0, { side: 'w', assistance: 'learn', level: 1 }),
  { ...event('practice-end', 0), winner: null, reason: 'early', plies: 4 },
  { kind: 'lesson-check-pass', t: at(-1), lessonId: 'rook-vertical' },
];

test('固定事件序列在固定日期下可复现完整周报', () => {
  const report = weeklyReport(fixedEvents, [], [], DAY);
  assert.equal(report.empty, false);
  assert.deepEqual(report.daysActive, [true, false, true, true, true, true, true]);
  assert.equal(report.lessonsTouched, 4);
  assert.equal(report.checksPassed, 2);
  assert.equal(report.checksTried, 3);
  assert.equal(report.hintsUsed, 3);
  assert.deepEqual(report.gamesFinished, { total: 4, win: 1, draw: 1, lose: 1, early: 1 });
  assert.deepEqual(report.practiceAgain, [
    { lessonId: 'rook-vertical', title: '认识车的走法', errors: 3, href: '?lesson=rook-vertical' },
    { lessonId: 'bishop-diagonal', title: '认识象的走法', errors: 2, href: '?lesson=bishop-diagonal' },
    { lessonId: 'knight-jump', title: '认识马的走法', errors: 2, href: '?lesson=knight-jump' },
  ]);
});

test('滚动窗口边界：6 天前计入，7 天前与未来事件不计入', () => {
  const events = [
    { kind: 'lesson-check-pass', t: at(6), lessonId: 'rook-vertical' },
    { kind: 'lesson-check-pass', t: at(7), lessonId: 'rook-vertical' },
    { kind: 'lesson-check-pass', t: at(0), lessonId: 'rook-vertical' },
    { kind: 'lesson-check-pass', t: at(-1), lessonId: 'rook-vertical' },
  ];
  const report = weeklyReport(events, [], [], DAY);
  assert.equal(report.checksPassed, 2);
  assert.equal(report.lessonsTouched, 0);
  assert.deepEqual(report.daysActive, [true, false, false, false, false, false, true]);
});

test('空事件与窗口外事件返回空态，不编造数字', () => {
  for (const events of [[], [{ kind: 'lesson-start', t: at(8), lessonId: 'rook-vertical', phase: 'practice' }]]) {
    const report = weeklyReport(events, [], [], DAY);
    assert.equal(report.empty, true);
    assert.deepEqual(report.daysActive, [false, false, false, false, false, false, false]);
    assert.equal(report.lessonsTouched, 0);
    assert.equal(report.checksPassed, 0);
    assert.equal(report.checksTried, 0);
    assert.equal(report.hintsUsed, 0);
    assert.deepEqual(report.gamesFinished, { total: 0, win: 0, draw: 0, lose: 0, early: 0 });
    assert.deepEqual(report.practiceAgain, []);
  }
});

test('值得再练的关卡按次数排序且最多三个，同次数按课程顺序', () => {
  const events = [
    event('lesson-error', 0, { lessonId: 'pawn-forward', phase: 'practice' }),
    event('lesson-error', 0, { lessonId: 'pawn-forward', phase: 'practice' }),
    event('lesson-error', 0, { lessonId: 'pawn-forward', phase: 'practice' }),
    event('lesson-error', 0, { lessonId: 'knight-jump', phase: 'practice' }),
    event('lesson-error', 0, { lessonId: 'knight-jump', phase: 'practice' }),
    event('lesson-error', 0, { lessonId: 'bishop-diagonal', phase: 'practice' }),
    event('lesson-error', 0, { lessonId: 'bishop-diagonal', phase: 'practice' }),
    event('lesson-error', 0, { lessonId: 'rook-vertical', phase: 'practice' }),
  ];
  const report = weeklyReport(events, [], [], DAY);
  assert.deepEqual(
    report.practiceAgain.map((item) => [item.lessonId, item.errors]),
    [
      ['pawn-forward', 3],
      ['bishop-diagonal', 2],
      ['knight-jump', 2],
    ],
  );
  assert.equal(report.practiceAgain.length, 3);
});

test('事件流缺少开始记录时用对局历史确认执棋方，不重复计数', () => {
  const t = at(0, 11, 30);
  const events = [{ kind: 'practice-end', t, winner: 'w', reason: 'checkmate', plies: 5 }];
  const games = [
    {
      id: 'g1',
      endedAt: new Date(t + 1000).toISOString(),
      settings: { side: 'b', assistance: 'learn', level: 1 },
      result: { winner: 'w', reason: 'checkmate' },
      moves: Array.from({ length: 5 }, () => ({ from: 'e2', to: 'e4' })),
      review: [],
    },
  ];
  const report = weeklyReport(events, [], games, DAY);
  assert.deepEqual(report.gamesFinished, { total: 1, win: 0, draw: 0, lose: 1, early: 0 });
});
