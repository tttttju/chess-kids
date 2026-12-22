import { test } from 'node:test';
import assert from 'node:assert/strict';
import { lessons, knowledge } from '../src/courses.js';
import { freshProgress, completeAttempt, knowledgeMastery, lessonDifficulty, localDay } from '../src/progress.js';
import { STORAGE_KEYS, PERSONAL_KEYS, isPersonalKey, loadMistakes, saveMistakes } from '../src/storage.js';
import {
  DAILY_DRILL_COUNT,
  lessonMistakeId,
  recordMistake,
  recordCleanPass,
  activeMistakes,
  buildDailyDrill,
} from '../src/adaptive.js';
import { DrillSession } from '../src/drill.js';
import { solve, createBoard } from '../src/lesson.js';

const memory = () => {
  const map = new Map();
  return {
    map,
    getItem: (key) => map.get(key) ?? null,
    setItem: (key, value) => map.set(key, String(value)),
  };
};

const emptyRecords = () => lessons.map(() => ({ started: false, phase: 'practice', progress: freshProgress() }));
const DAY = localDay(new Date(2026, 11, 22, 12, 0));

test('掌握度估计随独立通过上升、随错题下降并调整目标难度', () => {
  const records = emptyRecords();
  const base = knowledgeMastery(knowledge, lessons, records, [], DAY);
  const rookMove = base.find((item) => item.id === 'rook-move');
  assert.equal(rookMove.score, 0);
  assert.equal(rookMove.targetDifficulty, 1);

  for (const [index, course] of lessons.entries()) {
    if (course.knowledge.includes('rook-move')) {
      let progress = completeAttempt(freshProgress(), 'practice', 0, DAY);
      progress = completeAttempt(progress, 'check', 0, DAY);
      records[index] = { started: true, phase: 'check', progress };
    }
  }
  const mastered = knowledgeMastery(knowledge, lessons, records, [], DAY).find((item) => item.id === 'rook-move');
  assert.equal(mastered.score, 100);
  assert.equal(mastered.targetDifficulty, 3);

  const withMistake = recordMistake(
    [],
    {
      source: 'lesson',
      lessonId: 'rook-vertical',
      knowledge: 'rook-move',
      difficulty: 1,
    },
    DAY,
  );
  const dropped = knowledgeMastery(knowledge, lessons, records, withMistake, DAY).find(
    (item) => item.id === 'rook-move',
  );
  assert.ok(dropped.score < mastered.score);
  assert.equal(dropped.weakCount, 1);
  assert.ok(lessonDifficulty(lessons.find((course) => course.id === 'rook-vertical')) === 1);
  assert.ok(lessonDifficulty(lessons.find((course) => course.id === 'knight-fork-king')) === 2);
  assert.ok(lessonDifficulty(lessons.find((course) => course.id === 'queen-mate-corner')) === 3);
});

test('错题本流转：收录后次日到期，干净答对一次延至 3 天后，连续两次毕业', () => {
  let list = recordMistake(
    [],
    {
      source: 'lesson',
      lessonId: 'knight-fork-king',
      knowledge: 'tactic-fork',
      difficulty: 2,
    },
    DAY,
  );
  const id = lessonMistakeId('knight-fork-king');
  assert.equal(list.length, 1);
  assert.equal(list[0].dueDay, DAY + 1);
  assert.equal(list[0].wrongCount, 1);
  assert.equal(list[0].streak, 0);
  assert.equal(activeMistakes(list, DAY).length, 1);

  list = recordCleanPass(list, id, DAY + 1);
  assert.equal(list[0].streak, 1);
  assert.equal(list[0].dueDay, DAY + 4);
  assert.equal(list[0].resolved, false);

  list = recordCleanPass(list, id, DAY + 4);
  assert.equal(list[0].streak, 2);
  assert.equal(list[0].resolved, true);
  assert.equal(activeMistakes(list, DAY + 4).length, 0);

  // 答错一次会重新回到待复习状态并清零连胜。
  list = recordMistake(
    list,
    {
      source: 'lesson',
      lessonId: 'knight-fork-king',
      knowledge: 'tactic-fork',
      difficulty: 2,
    },
    DAY + 5,
  );
  assert.equal(list[0].resolved, false);
  assert.equal(list[0].streak, 0);
  assert.equal(list[0].wrongCount, 2);
  assert.equal(list[0].dueDay, DAY + 6);
});

test('错题存储：属于个人档案隔离键、封顶 100 条、损坏静默修复、不可写静默返回', () => {
  assert.equal(STORAGE_KEYS.mistakes, 'chess-kids-mistakes-v1');
  assert.ok(PERSONAL_KEYS.includes(STORAGE_KEYS.mistakes));
  assert.equal(isPersonalKey(STORAGE_KEYS.mistakes), true);

  const storage = memory();
  const many = Array.from({ length: 120 }, (_, i) => ({
    id: `gen:knight-fork:${i}`,
    source: 'generated',
    template: 'knight-fork',
    seed: i,
    knowledge: 'tactic-fork',
    difficulty: 2,
    wrongCount: 1,
    streak: 0,
    lastSeenDay: DAY + i,
    dueDay: DAY + i + 1,
    resolved: false,
  }));
  assert.equal(saveMistakes(storage, many), true);
  const loaded = loadMistakes(storage);
  assert.equal(loaded.length, 100);
  assert.equal(loaded[0].seed, 119);

  storage.setItem(STORAGE_KEYS.mistakes, '{broken');
  assert.deepEqual(loadMistakes(storage), []);

  const readonly = {
    getItem: () => null,
    setItem() {
      throw new Error('quota');
    },
  };
  assert.equal(saveMistakes(readonly, many.slice(0, 1)), false);
});

test('自适应每日 5 题：确定性、优先到期错题、随掌握变化调整且全部可解', () => {
  const records = emptyRecords();
  const d1 = buildDailyDrill({ records, mistakes: [], day: DAY });
  const d2 = buildDailyDrill({ records, mistakes: [], day: DAY });
  assert.equal(d1.length, DAILY_DRILL_COUNT);
  assert.deepEqual(
    d1.map((item) => item.id),
    d2.map((item) => item.id),
  );

  for (const item of d1) {
    assert.ok(item.course && item.course[item.phase]);
    if (item.course[item.phase].goal.kind !== 'choose-san') {
      const path = solve(item.course, createBoard(item.course, item.phase), item.course[item.phase].goal);
      assert.ok(path && path.length > 0, `题目不可解：${item.id}`);
    }
  }

  const mistakes = [
    ...recordMistake(
      [],
      { source: 'lesson', lessonId: 'queen-mate-corner', knowledge: 'endgame-mate', difficulty: 3 },
      DAY - 2,
    ),
  ];
  const withMistake = buildDailyDrill({ records, mistakes, day: DAY });
  assert.equal(withMistake[0].source, 'mistake');
  assert.equal(withMistake[0].lessonId, 'queen-mate-corner');
});

test('DrillSession 完成 5 题：出错自动入错题本，无错通过计入 cleanCount', () => {
  const storage = memory();
  const drill = new DrillSession(storage);
  const records = emptyRecords();
  drill.startDaily(records, { day: DAY });
  assert.equal(drill.items.length, 5);

  for (let i = 0; i < drill.items.length; i++) {
    const item = drill.current;
    if (i === 0 && item.course.mode === 'legal' && !item.course[item.phase].script && !drill.notationChoices.length) {
      drill.hint();
      drill.hint();
      drill.hint();
    }
    if (drill.notationChoices.length) {
      drill.chooseNotation(drill.goal.san);
    } else {
      const path = solve(item.course, drill.board, drill.goal);
      assert.ok(path && path.length > 0, `题目不可解：${item.id}`);
      for (const step of path) {
        if (drill.selected !== step.from) drill.click(step.from);
        drill.click(step.to, step.promotion);
      }
      if (drill.claimable) drill.claim();
    }
    assert.equal(drill.solved, true, `第 ${i + 1} 题未完成：${item.id}`);
    drill.next();
  }
  assert.equal(drill.finished, true);
  assert.equal(drill.progress.solvedCount, 5);
  const saved = loadMistakes(storage);
  if (drill.progress.cleanCount < 5) assert.ok(saved.length >= 1, '看过示范的题目应自动收入错题本');
});
