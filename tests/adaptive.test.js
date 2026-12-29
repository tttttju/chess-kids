import { test } from 'node:test';
import assert from 'node:assert/strict';
import { lessons, knowledge } from '../src/courses.js';
import { freshProgress, completeAttempt, knowledgeMastery, lessonDifficulty, localDay } from '../src/progress.js';
import { STORAGE_KEYS, PERSONAL_KEYS, isPersonalKey, loadMistakes, saveMistakes } from '../src/storage.js';
import {
  DAILY_DRILL_COUNT,
  lessonMistakeId,
  gameMistakeId,
  knowledgeForAnalysisKind,
  analysisItemToMistakeInput,
  pickAutoMistakeFromAnalysis,
  recordMistake,
  recordCleanPass,
  activeMistakes,
  materializeMistake,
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

test('扩展 18 模板接入自适应每日练与 DrillSession：按掌握度抽题并完整可解', () => {
  const seenGenerated = new Set();

  // 1. 零基础记录时优先抽取基础难度模板（含新增的 mate-ladder / mate-kiss）。
  const beginnerRecords = emptyRecords();
  for (let offset = 0; offset < 12; offset++) {
    const items = buildDailyDrill({ records: beginnerRecords, mistakes: [], day: DAY, seedOffset: offset });
    assert.equal(items.length, DAILY_DRILL_COUNT);
    for (const item of items) {
      if (item.source === 'generated') {
        seenGenerated.add(item.template);
        assert.ok(item.title && item.course.instruction, `生成题缺少文案：${item.template}`);
        assert.ok(item.course.hints.length >= 2, `生成题缺少提示：${item.template}`);
      }
    }
  }

  // 2. 掌握入门知识点后，自然抽到难度 2 的新模板（含 en-passant-win / avoid-stalemate-win 等）。
  const midRecords = emptyRecords();
  const basicKnowledge = new Set(['checkmate', 'capture-safety', 'endgame-mate']);
  for (const [index, course] of lessons.entries()) {
    if (course.knowledge.some((k) => basicKnowledge.has(k))) {
      let progress = completeAttempt(freshProgress(), 'practice', 0, DAY);
      progress = completeAttempt(progress, 'check', 0, DAY);
      midRecords[index] = { started: true, phase: 'check', progress };
    }
  }
  for (let offset = 0; offset < 18; offset++) {
    const items = buildDailyDrill({ records: midRecords, mistakes: [], day: DAY, seedOffset: offset });
    for (const item of items) {
      if (item.source === 'generated') seenGenerated.add(item.template);
    }
  }

  // 3. 全部课程掌握后，目标难度升至 3，自然抽到高阶模板（含二步杀、闪将、消除守卫、引离将死）。
  const masteredRecords = lessons.map(() => {
    let progress = completeAttempt(freshProgress(), 'practice', 0, DAY);
    progress = completeAttempt(progress, 'check', 0, DAY);
    return { started: true, phase: 'check', progress };
  });
  for (let offset = 0; offset < 18; offset++) {
    const items = buildDailyDrill({ records: masteredRecords, mistakes: [], day: DAY, seedOffset: offset });
    for (const item of items) {
      if (item.source === 'generated') seenGenerated.add(item.template);
    }
  }
  assert.ok(seenGenerated.size >= 10, `期望自适应抽题跨阶段覆盖多种新旧模板，实际仅 ${seenGenerated.size} 种`);

  // 将新增的二步杀、吃过路兵、避逼和模板写入错题本并用 DrillSession 完整求解。
  const storage = memory();
  let mistakes = [];
  for (const [template, knowledgeId] of [
    ['mate-in-two-rook', 'endgame-mate'],
    ['remove-defender', 'tactic-combo'],
    ['deflection-mate', 'tactic-combo'],
    ['en-passant-win', 'pawn-capture'],
    ['avoid-stalemate-win', 'stalemate'],
  ]) {
    mistakes = recordMistake(mistakes, { source: 'generated', template, seed: 77, knowledge: knowledgeId }, DAY - 1);
  }
  saveMistakes(storage, mistakes);

  const drill = new DrillSession(storage);
  drill.startMistake(null, { day: DAY });
  assert.equal(drill.items.length, 5);
  for (let i = 0; i < 5; i++) {
    const item = drill.current;
    const path = solve(item.course, drill.board, drill.goal);
    assert.ok(path && path.length > 0, `新模板错题不可解：${item.template}`);
    for (const step of path) {
      if (drill.selected !== step.from) drill.click(step.from);
      drill.click(step.to, step.promotion);
    }
    assert.equal(drill.solved, true, `DrillSession 未通过新模板：${item.template}`);
    drill.next();
  }
  assert.equal(drill.finished, true);
  assert.equal(drill.progress.solvedCount, 5);
  assert.equal(drill.progress.cleanCount, 5);
});

test('实战错题（source: game）转换、优先级挑错、物化、每日 5 题抽题与黑方两次独立通过毕业', () => {
  const blackMateFen = '6k1/5ppp/8/8/8/8/5PPP/r5K1 b - - 0 1';
  const blackMateAnalysis = {
    grade: 'blunder',
    kind: 'missed-mate',
    fen: '6k1/5ppp/8/8/8/8/r4PPP/6K1 b - - 0 1',
    played: { from: 'a2', to: 'a3' },
    suggested: { from: 'a2', to: 'a1' },
    loss: 950,
    completedDepth: 12,
  };
  const materialBlunder = {
    grade: 'blunder',
    kind: 'material-loss',
    fen: '6k1/5ppp/8/8/8/8/8/R6K w - - 0 1',
    played: { from: 'a1', to: 'a2' },
    suggested: { from: 'a1', to: 'a8' },
    loss: 1200,
    completedDepth: 12,
  };
  const inaccuracyItem = {
    grade: 'inaccuracy',
    kind: 'position-loss',
    fen: '6k1/5ppp/8/8/8/8/8/R6K w - - 0 1',
    played: { from: 'a1', to: 'b1' },
    suggested: { from: 'a1', to: 'a8' },
    loss: 150,
    completedDepth: 12,
  };
  const goodItem = {
    grade: 'good',
    kind: 'good-move',
    fen: blackMateFen,
    played: { from: 'a1', to: 'f1' },
    suggested: { from: 'a1', to: 'f1' },
    loss: 0,
    completedDepth: 12,
  };

  assert.equal(knowledgeForAnalysisKind('missed-mate'), 'checkmate');
  assert.equal(knowledgeForAnalysisKind('material-loss'), 'capture-safety');
  assert.equal(knowledgeForAnalysisKind('position-loss'), 'tactic-combo');
  assert.equal(analysisItemToMistakeInput(goodItem, 'b'), null);

  // pickAutoMistakeFromAnalysis prefers missed-mate over material-loss even with smaller loss, and skips inaccuracy/good.
  const picked = pickAutoMistakeFromAnalysis([goodItem, inaccuracyItem, materialBlunder, blackMateAnalysis], 'b');
  assert.ok(picked);
  assert.equal(picked.source, 'game');
  assert.equal(picked.kind, 'missed-mate');
  assert.equal(picked.side, 'b');
  assert.deepEqual(picked.best, { from: 'a2', to: 'a1' });
  assert.equal(pickAutoMistakeFromAnalysis([goodItem, inaccuracyItem], 'w'), null);

  // Record & materialize due black-side game mistake.
  const storage = memory();
  const list = recordMistake([], picked, DAY - 2);
  const expectedId = gameMistakeId(picked.fen, picked.best);
  assert.equal(list.length, 1);
  assert.equal(list[0].id, expectedId);
  assert.equal(saveMistakes(storage, list), true);

  const materialized = materializeMistake(list[0]);
  assert.equal(materialized.source, 'mistake');
  assert.equal(materialized.mistakeSource, 'game');
  assert.equal(materialized.course, null);
  assert.equal(materialized.side, 'b');
  assert.equal(materialized.fen, picked.fen);

  // buildDailyDrill puts the due game mistake into Slot Group 1 cleanly.
  const daily = buildDailyDrill({ records: emptyRecords(), mistakes: list, day: DAY });
  assert.equal(daily.length, DAILY_DRILL_COUNT);
  assert.equal(daily[0].id, expectedId);
  assert.equal(daily[0].mistakeSource, 'game');

  // Pass 1 in DrillSession: black-side flipped board, causal overlay present, clean pass -> streak = 1, not yet resolved.
  const drill1 = new DrillSession(storage);
  drill1.startMistake(list[0], { day: DAY });
  assert.equal(drill1.flipped, true);
  assert.equal(drill1.side, 'b');
  assert.equal(drill1.lastCausal.kind, 'retry-played');
  drill1.click('a2');
  drill1.click('a1');
  assert.equal(drill1.solved, true);

  const afterPass1 = loadMistakes(storage);
  assert.equal(afterPass1.length, 1);
  assert.equal(afterPass1[0].streak, 1);
  assert.equal(afterPass1[0].resolved, false);

  // Pass 2 cleanly -> graduates (resolved: true)!
  const drill2 = new DrillSession(storage);
  drill2.startMistake(afterPass1[0], { day: DAY + 3 });
  assert.equal(drill2.flipped, true);
  drill2.click('a2');
  drill2.click('a1');
  assert.equal(drill2.solved, true);

  const afterPass2 = loadMistakes(storage);
  assert.equal(afterPass2.length, 1);
  assert.equal(afterPass2[0].streak, 2);
  assert.equal(afterPass2[0].resolved, true);
  assert.equal(activeMistakes(afterPass2, DAY + 3).length, 0);
});
