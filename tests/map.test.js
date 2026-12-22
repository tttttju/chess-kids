import { test } from 'node:test';
import assert from 'node:assert/strict';
import { lessons, knowledge } from '../src/courses.js';
import { REGIONS, regionFor, buildMap } from '../src/map.js';
import { freshProgress, completeAttempt, lessonStatus, recommendLesson, localDay } from '../src/progress.js';

const freshRecords = () => lessons.map(() => ({ progress: freshProgress(), started: false, phase: 'practice' }));

test('九个地区合起来覆盖全部知识点，每关只归入一个地区', () => {
  const covered = new Set(REGIONS.flatMap((region) => region.knowledge));
  for (const point of knowledge) assert.ok(covered.has(point.id), `知识点 ${point.id} 没有归属地区`);
  for (const region of REGIONS) {
    for (const id of region.knowledge) {
      assert.ok(
        knowledge.some((point) => point.id === id),
        `地区 ${region.id} 引用了不存在的知识点 ${id}`,
      );
    }
  }
  assert.equal(REGIONS.length, 9);
});

test('60 关每关恰好一个站点，顺序与课程一致', () => {
  const map = buildMap(lessons, freshRecords());
  assert.equal(map.stations.length, lessons.length);
  assert.deepEqual(map.stations.map((station) => station.id).sort(), lessons.map((course) => course.id).sort());
  const placed = map.regions.flatMap((region) => region.items.map((item) => item.id));
  assert.equal(placed.length, lessons.length);
  assert.deepEqual(placed.sort(), map.stations.map((station) => station.id).sort());
  for (const station of map.stations) {
    assert.equal(regionFor(lessons[station.index]).id, map.regions.find((r) => r.items.includes(station)).id);
  }
});

test('站点状态来自课程记录，下一站与推荐练习一致', () => {
  const day = localDay();
  const records = freshRecords();
  records[2] = {
    ...records[2],
    started: true,
    progress: completeAttempt(freshProgress(), 'practice', 0, day),
  };
  records[2].progress = completeAttempt(records[2].progress, 'check', 0, day);
  const map = buildMap(lessons, records, day);
  const station = map.stations[2];
  assert.equal(station.status, 'mastered');
  assert.equal(station.status, lessonStatus(records[2]));
  const expected = recommendLesson(lessons, records, day);
  assert.equal(map.next.id, expected.id);
  assert.equal(map.stations.filter((item) => item.isNext).length, 1);
  const village = map.regions.find((region) => region.id === 'village');
  assert.ok(village.done >= 1);
  assert.equal(village.items.length, village.total);
});

test('到期的站点链接带上复测标记', () => {
  const day = localDay();
  const records = freshRecords();
  const mastered = completeAttempt(freshProgress(), 'check', 0, day - 5);
  const due = { ...mastered, interval: 1, dueDay: day - 1 };
  records[0] = { ...records[0], progress: due };
  const map = buildMap(lessons, records, day);
  const station = map.stations.find((item) => item.id === lessons[0].id);
  assert.equal(station.due, true);
  assert.equal(station.href, `?lesson=${encodeURIComponent(lessons[0].id)}&retest=1`);
});

test('全部掌握后没有下一站', () => {
  const day = localDay();
  const records = lessons.map(() => {
    let progress = completeAttempt(freshProgress(), 'practice', 0, day);
    progress = { ...progress, checks: [true], interval: 7, dueDay: day + 7 };
    return { started: true, phase: 'practice', progress };
  });
  const map = buildMap(lessons, records, day);
  assert.equal(map.next, null);
  assert.equal(
    map.stations.every((station) => station.status === 'mastered'),
    true,
  );
});
