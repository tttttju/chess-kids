import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  appendEvent,
  loadEvents,
  save,
  load,
  freshRecord,
  EVENT_LIMIT,
  STORAGE_KEYS,
  PERSONAL_KEYS,
  isPersonalKey,
  lessonKey,
} from '../src/storage.js';
import { lessons } from '../src/courses.js';

const memory = () => {
  const map = new Map();
  return { map, getItem: (key) => map.get(key) ?? null, setItem: (key, value) => map.set(key, value) };
};
const readRaw = (storage) => JSON.parse(storage.getItem(STORAGE_KEYS.events));
const start = (t = 1000, lessonId = 'rook-vertical') => ({
  kind: 'lesson-start',
  t,
  lessonId,
  phase: 'practice',
});

test('事件追加与读取保留事实字段，事件键属于个人档案数据', () => {
  const storage = memory();
  assert.equal(STORAGE_KEYS.events, 'chess-kids-events-v1');
  assert.ok(PERSONAL_KEYS.includes(STORAGE_KEYS.events));
  assert.equal(isPersonalKey(STORAGE_KEYS.events), true);
  assert.deepEqual(loadEvents(storage), []);

  const events = [
    start(1000),
    { kind: 'lesson-hint', t: 1001, lessonId: 'rook-vertical', level: 2 },
    { kind: 'lesson-practice-pass', t: 1002, lessonId: 'rook-vertical', errors: 1, hintLevel: 2 },
    { kind: 'practice-start', t: 1003, side: 'b', assistance: 'try', level: 2 },
    { kind: 'practice-end', t: 1004, winner: 'w', reason: 'checkmate', plies: 12 },
    { kind: 'practice-end', t: 1005, winner: null, reason: 'early', plies: 3 },
  ];
  for (const event of events) assert.equal(appendEvent(storage, event), true);
  assert.deepEqual(loadEvents(storage), events);
  assert.deepEqual(readRaw(storage), { version: 1, events });
});

test('非法条目逐条丢弃、其余保留，读取时清理损坏或超量条目', () => {
  const storage = memory();
  const good = [start(2000), { kind: 'lesson-hint', t: 2002, lessonId: 'rook-vertical', level: 1 }];
  const invalid = [
    null,
    { kind: 'unknown', t: 2001 },
    { kind: 'lesson-start', t: 0, lessonId: 'rook-vertical', phase: 'practice' },
    { kind: 'lesson-start', t: 1.5, lessonId: 'rook-vertical', phase: 'practice' },
    { kind: 'lesson-start', t: 2001, lessonId: 'missing-lesson', phase: 'practice' },
    { kind: 'lesson-start', t: 2001, lessonId: 'rook-vertical', phase: 'demo' },
    { kind: 'lesson-hint', t: 2001, lessonId: 'rook-vertical', level: 1, name: '小明' },
    { kind: 'lesson-check-fail', t: 2001, lessonId: 'rook-vertical', errors: 0 },
    { kind: 'practice-end', t: 2001, winner: 'w', reason: 'nope', plies: 1 },
  ];
  storage.setItem(
    STORAGE_KEYS.events,
    JSON.stringify({ version: 1, events: [invalid[0], good[0], ...invalid.slice(1), good[1]] }),
  );
  assert.deepEqual(loadEvents(storage), good);
  assert.deepEqual(readRaw(storage).events, good);

  // Invalid append calls are rejected without changing the stored stream.
  const before = storage.getItem(STORAGE_KEYS.events);
  assert.equal(appendEvent(storage, { kind: 'lesson-skip', t: 3000, lessonId: 'missing-lesson' }), false);
  assert.equal(appendEvent(storage, { kind: 'lesson-skip', t: 3000, lessonId: 'rook-vertical', extra: true }), false);
  assert.equal(
    appendEvent(storage, { kind: 'practice-start', t: 3000, side: 'w', assistance: 'learn', level: 9 }),
    false,
  );
  assert.equal(storage.getItem(STORAGE_KEYS.events), before);

  // More than the cap: keep the newest 1000 valid entries and rewrite them.
  const many = Array.from({ length: EVENT_LIMIT + 25 }, (_, index) => start(index + 1));
  storage.setItem(STORAGE_KEYS.events, JSON.stringify({ version: 1, events: many }));
  const loaded = loadEvents(storage);
  assert.equal(loaded.length, EVENT_LIMIT);
  assert.equal(loaded[0].t, 26);
  assert.equal(loaded.at(-1).t, EVENT_LIMIT + 25);
  assert.equal(readRaw(storage).events.length, EVENT_LIMIT);
});

test('追加达到上限后滚动丢弃最旧事件', () => {
  const storage = memory();
  for (let index = 1; index <= EVENT_LIMIT + 5; index++) {
    assert.equal(appendEvent(storage, { kind: 'lesson-restart', t: index, lessonId: 'rook-vertical' }), true);
  }
  const loaded = loadEvents(storage);
  assert.equal(loaded.length, EVENT_LIMIT);
  assert.equal(loaded[0].t, 6);
  assert.equal(loaded.at(-1).t, EVENT_LIMIT + 5);
});

test('事件流整体损坏或版本不符时重建为空流', () => {
  for (const raw of [
    '{broken',
    '[]',
    JSON.stringify({ version: 2, events: [] }),
    JSON.stringify({ version: 1, events: {} }),
  ]) {
    const storage = memory();
    storage.setItem(STORAGE_KEYS.events, raw);
    assert.deepEqual(loadEvents(storage), []);
    assert.deepEqual(readRaw(storage), { version: 1, events: [] });
  }
});

test('写入失败或存储不可用时静默放弃，不中断练习', () => {
  const storage = memory();
  assert.equal(appendEvent(storage, start(10)), true);
  const before = storage.getItem(STORAGE_KEYS.events);
  storage.setItem = () => {
    throw new Error('quota');
  };
  assert.equal(appendEvent(storage, start(11)), false);
  assert.deepEqual(loadEvents(storage), [start(10)]);
  assert.equal(storage.getItem(STORAGE_KEYS.events), before);
  assert.equal(appendEvent(null, start(12)), false);
  assert.deepEqual(loadEvents(null), []);
  const denied = {
    getItem() {
      throw new Error('denied');
    },
    setItem() {
      throw new Error('denied');
    },
  };
  assert.equal(appendEvent(denied, start(12)), false);
  assert.deepEqual(loadEvents(denied), []);
});

test('事件流损坏不影响课程存档', () => {
  const storage = memory();
  const course = lessons.find((item) => item.id === 'rook-vertical');
  const record = { ...freshRecord(), started: true, moves: [{ from: 'a1', to: 'a5' }] };
  assert.equal(save(storage, record, course.id), true);
  const lessonBefore = storage.getItem(lessonKey(course.id));
  storage.setItem(STORAGE_KEYS.events, '{broken');
  assert.deepEqual(loadEvents(storage), []);
  const restored = load(storage, course);
  assert.deepEqual(restored.moves, record.moves);
  assert.equal(restored.storageStatus, 'saved');
  assert.equal(storage.getItem(lessonKey(course.id)), lessonBefore);
});

test('daily-drill-complete 事件校验 solved 与 clean 边界', () => {
  const storage = memory();
  assert.equal(appendEvent(storage, { kind: 'daily-drill-complete', t: 100, solved: 5, clean: 3 }), true);
  assert.equal(appendEvent(storage, { kind: 'daily-drill-complete', t: 101, solved: 0, clean: 0 }), false);
  assert.equal(appendEvent(storage, { kind: 'daily-drill-complete', t: 102, solved: 3, clean: 4 }), false);
  assert.equal(appendEvent(storage, { kind: 'daily-drill-complete', t: 103, solved: 3, clean: -1 }), false);
  assert.equal(loadEvents(storage).length, 1);
  assert.deepEqual(loadEvents(storage)[0], { kind: 'daily-drill-complete', t: 100, solved: 5, clean: 3 });
});
