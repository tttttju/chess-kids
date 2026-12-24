import { test } from 'node:test';
import assert from 'node:assert/strict';
import { lessons } from '../src/courses.js';
import { localDay } from '../src/progress.js';
import {
  dailyTasks,
  PIECE_GUIDE,
  pieceGuideStatus,
  evaluateBadges,
  cornerCatalog,
  resolveCornerPrefs,
} from '../src/rewards.js';
import { regionFor } from '../src/map.js';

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

const withStatuses = (predicate, status = 'mastered') => {
  const records = emptyRecords();
  lessons.forEach((course, index) => {
    if (!predicate(course, index)) return;
    if (status === 'mastered') {
      records[index] = { progress: { hintLevel: 0, practiceDone: true, checks: [true], interval: 7, dueDay: DAY + 7 } };
    } else if (status === 'completed') {
      records[index] = { progress: { hintLevel: 0, practiceDone: true, checks: [] } };
    } else if (status === 'practicing') {
      records[index] = { progress: { hintLevel: 1, practiceDone: false, checks: [] } };
    }
  });
  return records;
};

test('棋子图鉴覆盖六种棋子且引导关真实存在，三态随课程进度变化', () => {
  const lessonIds = new Set(lessons.map((course) => course.id));
  assert.equal(PIECE_GUIDE.length, 6);
  for (const entry of PIECE_GUIDE) {
    assert.ok(lessonIds.has(entry.guideLesson), `引导关不存在：${entry.guideLesson}`);
  }

  const initial = pieceGuideStatus(emptyRecords());
  assert.equal(initial.length, 6);
  assert.ok(initial.every((item) => item.status === 'locked' && item.doneCount === 0 && item.total > 0));

  const partial = pieceGuideStatus(withStatuses((course) => course.id === 'rook-vertical', 'completed'));
  const rookPartial = partial.find((item) => item.id === 'r');
  assert.equal(rookPartial.status, 'collected');
  assert.equal(rookPartial.doneCount, 1);
  assert.equal(rookPartial.masteredCount, 0);
  assert.equal(rookPartial.reviewLessonId, 'rook-vertical');

  const masteredRook = pieceGuideStatus(
    withStatuses((course) => course.knowledge.some((id) => ['rook-move', 'rook-capture'].includes(id)), 'mastered'),
  );
  const rookMastered = masteredRook.find((item) => item.id === 'r');
  assert.equal(rookMastered.status, 'mastered');
  assert.equal(rookMastered.masteredCount, rookMastered.total);
  assert.equal(rookMastered.reviewLessonId, 'rook-vertical');
  assert.equal(masteredRook.find((item) => item.id === 'b').status, 'locked');
});

test('12 枚徽章只由真实事实触发，不误触发提前结束对局、未毕业错题或记谱关', () => {
  const empty = evaluateBadges({ records: emptyRecords(), history: [], mistakes: [], events: [] });
  assert.equal(empty.total, 12);
  assert.equal(empty.earnedCount, 0);

  const badgeMap = (result) => Object.fromEntries(result.badges.map((badge) => [badge.id, badge.earned]));

  // Early game, unresolved mistake, and 2 check responses must not unlock badges.
  const noFalsePositives = badgeMap(
    evaluateBadges({
      records: emptyRecords(),
      history: {
        games: [{ result: { winner: null, reason: 'early' }, settings: { side: 'w' }, highlights: [] }],
      },
      mistakes: [{ id: 'lesson:rook-vertical', resolved: false }],
      events: [{ kind: 'practice-end', t: at(0), winner: null, reason: 'early', plies: 4 }],
    }),
  );
  assert.equal(noFalsePositives['first-game'], false);
  assert.equal(noFalsePositives['checkmate-artist'], false);
  assert.equal(noFalsePositives['calm-defender'], false);
  assert.equal(noFalsePositives['mistake-graduate'], false);

  // A natural loss counts as first-game, but never checkmate-artist; 2 check responses stay below 3.
  const naturalLoss = badgeMap(
    evaluateBadges({
      records: emptyRecords(),
      history: {
        games: [
          {
            result: { winner: 'b', reason: 'checkmate' },
            settings: { side: 'w' },
            highlights: [{ kind: 'responded-check', count: 2 }],
          },
        ],
      },
    }),
  );
  assert.equal(naturalLoss['first-game'], true);
  assert.equal(naturalLoss['checkmate-artist'], false);
  assert.equal(naturalLoss['calm-defender'], false);

  // Notation lessons mastered must satisfy notation-reader, NOT opening-planner.
  const onlyNotation = badgeMap(
    evaluateBadges({ records: withStatuses((course) => course.knowledge.includes('notation'), 'mastered') }),
  );
  assert.equal(onlyNotation['notation-reader'], true);
  assert.equal(onlyNotation['opening-planner'], false);

  // Event fallback lights first-game even when history games have rolled off.
  const eventFirstGame = badgeMap(
    evaluateBadges({
      records: emptyRecords(),
      history: [],
      events: [{ kind: 'practice-end', t: at(0), winner: 'w', reason: 'checkmate', plies: 12 }],
    }),
  );
  assert.equal(eventFirstGame['first-game'], true);

  // All mastered + resolved mistake + natural win by mate + 3 check responses lights all 12 badges.
  const rulesIds = new Set(['meadow', 'village', 'pasture', 'mountain', 'garden', 'castle']);
  const rulesCheck = badgeMap(
    evaluateBadges({
      records: withStatuses((course) => rulesIds.has(regionFor(course).id), 'completed'),
    }),
  );
  assert.equal(rulesCheck['rules-graduate'], true);
  assert.equal(rulesCheck['piece-collector'], true);
  assert.equal(rulesCheck['tactics-eye'], false);

  const all = evaluateBadges({
    records: masteredRecords(),
    history: {
      games: [
        {
          result: { winner: 'w', reason: 'checkmate' },
          settings: { side: 'w' },
          highlights: [{ kind: 'responded-check', count: 3 }],
        },
      ],
    },
    mistakes: [{ id: 'lesson:rook-vertical', resolved: true }],
  });
  assert.equal(all.earnedCount, 12);
});

test('小天地主题与豆豆徽饰按完成/掌握门槛解锁，未解锁或非法值静默回退', () => {
  const locked = cornerCatalog(emptyRecords());
  assert.equal(locked.completedCount, 0);
  assert.equal(locked.masteredCount, 0);
  assert.deepEqual(
    locked.themes.map((t) => [t.id, t.unlocked]),
    [
      ['classic', true],
      ['meadow', false],
      ['walnut', false],
      ['theater', false],
      ['slate', false],
    ],
  );
  assert.deepEqual(
    locked.accessories.map((a) => [a.id, a.unlocked]),
    [
      ['none', true],
      ['scarf', false],
      ['loupe', false],
      ['crown', false],
      ['compass', false],
    ],
  );
  assert.deepEqual(resolveCornerPrefs({ boardTheme: 'walnut', companionAccessory: 'crown' }, emptyRecords()), {
    appearance: 'day',
    boardTheme: 'classic',
    companionAccessory: 'none',
  });
  assert.deepEqual(
    resolveCornerPrefs({ appearance: 'night', boardTheme: 'hacked', companionAccessory: 'evil' }, masteredRecords()),
    {
      appearance: 'night',
      boardTheme: 'classic',
      companionAccessory: 'none',
    },
  );
  assert.deepEqual(resolveCornerPrefs({ appearance: 'neon' }, emptyRecords()), {
    appearance: 'day',
    boardTheme: 'classic',
    companionAccessory: 'none',
  });

  const oneDone = withStatuses((_, index) => index < 1, 'completed');
  assert.deepEqual(resolveCornerPrefs({ boardTheme: 'meadow', companionAccessory: 'none' }, oneDone), {
    appearance: 'day',
    boardTheme: 'meadow',
    companionAccessory: 'none',
  });

  const fiveMastered = withStatuses((_, index) => index < 5, 'mastered');
  assert.deepEqual(resolveCornerPrefs({ boardTheme: 'walnut', companionAccessory: 'scarf' }, fiveMastered), {
    appearance: 'day',
    boardTheme: 'walnut',
    companionAccessory: 'scarf',
  });
  assert.deepEqual(resolveCornerPrefs({ boardTheme: 'theater', companionAccessory: 'loupe' }, fiveMastered), {
    appearance: 'day',
    boardTheme: 'classic',
    companionAccessory: 'none',
  });

  const tenMastered = withStatuses((_, index) => index < 10, 'mastered');
  assert.deepEqual(
    resolveCornerPrefs({ appearance: 'night', boardTheme: 'theater', companionAccessory: 'loupe' }, tenMastered),
    {
      appearance: 'night',
      boardTheme: 'theater',
      companionAccessory: 'loupe',
    },
  );

  const allMastered = resolveCornerPrefs(
    { appearance: 'night', boardTheme: 'slate', companionAccessory: 'compass' },
    masteredRecords(),
  );
  assert.deepEqual(allMastered, { appearance: 'night', boardTheme: 'slate', companionAccessory: 'compass' });
});
