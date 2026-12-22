import { test } from 'node:test';
import assert from 'node:assert/strict';
import { LearningSession } from '../src/session.js';
import { lessons } from '../src/courses.js';
import { createBoard, solve } from '../src/lesson.js';

const memory = () => {
  const map = new Map();
  return { map, getItem: (key) => map.get(key) ?? null, setItem: (key, value) => map.set(key, value) };
};
// Play the solver's route by clicking, selecting a piece first when needed.
function finish(app) {
  if (app.notationChoices.length) {
    app.chooseNotation(app.goal.san);
    return;
  }
  for (const step of solve(app.course, app.board, app.goal)) {
    if (app.selected !== step.from) app.click(step.from);
    app.click(step.to, step.promotion);
  }
  if (app.claimable) app.claim();
}

test('每关：提示通关→切换→刷新→独立挑战→完成→刷新，阶段与记录一致', () => {
  for (const course of lessons) {
    const storage = memory();
    let app = new LearningSession(storage);
    app.select(course.id);
    app.hint();
    finish(app);
    assert.equal(app.solved, true, course.id);
    assert.equal(app.status, 'completed', course.id);
    app.select(lessons.find((item) => item.id !== course.id).id);
    app.select(course.id);
    app = new LearningSession(storage);
    assert.equal(app.course.id, course.id);
    assert.equal(app.solved, true, course.id);
    app.check();
    assert.equal(app.phase, 'check');
    assert.equal(app.hintText, '');
    finish(app);
    assert.equal(app.status, 'mastered', course.id);
    app = new LearningSession(storage);
    assert.equal(app.phase, 'check', course.id);
    assert.equal(app.solved, true, course.id);
    assert.deepEqual(app.progress.checks, [true]);
    app.restart();
    assert.equal(app.status, 'mastered');
    assert.equal(app.phase, 'practice');
  }
});

test('练习中出错不影响后续，无错误无提示完成即掌握', () => {
  const app = new LearningSession(memory());
  app.select('rook-vertical');
  app.click('b2');
  assert.equal(app.board.pieceAt('a1').type, 'r');
  app.click('a3');
  app.click('a5');
  assert.equal(app.solved, true);
  assert.equal(app.status, 'completed');
  assert.deepEqual(app.progress.checks, []);
  app.restart();
  app.click('a5');
  assert.equal(app.status, 'mastered');
});

test('独立挑战出错记为未通过，跳过不产生记录', () => {
  const app = new LearningSession(memory());
  app.select('rook-vertical');
  app.hint();
  app.click('a5');
  app.check();
  app.skipCheck();
  assert.equal(app.phase, 'practice');
  assert.deepEqual(app.progress.checks, []);
  for (let i = 0; i < 6; i++) {
    app.check();
    app.click('b2');
    app.click(app.goal.square);
    assert.equal(app.status, 'completed');
  }
  assert.deepEqual(app.progress.checks, [false, false, false, false, false]);
  app.check();
  app.click(app.goal.square);
  assert.equal(app.status, 'mastered');
});

test('独立挑战期间不提供提示', () => {
  const app = new LearningSession(memory());
  app.select('rook-vertical');
  app.click('a5');
  app.check();
  app.hint();
  assert.equal(app.progress.hintLevel, 0);
  assert.deepEqual(app.clueSquares, []);
});

test('存储不可用或写满：切换课程仍保留内存进度且不显示保存成功', () => {
  for (const storage of [
    null,
    {
      getItem: () => null,
      setItem() {
        throw Error('quota');
      },
    },
  ]) {
    const app = new LearningSession(storage);
    app.select('rook-vertical');
    app.click('a3');
    app.select('bishop-diagonal');
    app.select('rook-vertical');
    assert.equal(app.board.pieceAt('a3').type, 'r');
    assert.match(app.storageNotice, /无法保存/);
  }
});

test('损坏存档仅在明确重新开始后替换，其他课程不受影响', () => {
  const storage = memory();
  storage.setItem('chess-kids-lesson-v1', '{broken');
  const app = new LearningSession(storage);
  app.click('a5');
  assert.equal(storage.getItem('chess-kids-lesson-v1'), '{broken');
  app.select('bishop-diagonal');
  app.click('f4');
  app.select('rook-vertical');
  app.restart();
  assert.deepEqual(JSON.parse(storage.getItem('chess-kids-lesson-v1')).moves, []);
  app.select('bishop-diagonal');
  assert.equal(app.solved, true);
});

test('与关卡不符的走子记录标记为损坏，不被覆盖', () => {
  const storage = memory();
  const raw = JSON.stringify({
    version: 3,
    phase: 'practice',
    moves: [{ from: 'a1', to: 'b2' }],
    errors: 0,
    started: true,
    progress: { hintLevel: 0, practiceDone: false, checks: [] },
  });
  storage.setItem('chess-kids-lesson-v1', raw);
  const app = new LearningSession(storage);
  app.select('rook-vertical');
  assert.equal(app.record.recoveryRequired, true);
  app.click('a5');
  assert.equal(storage.getItem('chess-kids-lesson-v1'), raw);
});

test('无法重放的旧版存档重置棋盘但保留进度', () => {
  const storage = memory();
  storage.setItem(
    'chess-kids-lesson-v1:knight-jump',
    JSON.stringify({
      version: 2,
      position: 'e4',
      completed: false,
      progress: { hintLevel: 2, completed: false, mastered: false, checking: false, checks: [] },
    }),
  );
  const app = new LearningSession(storage);
  app.select('knight-jump');
  assert.notEqual(app.record.recoveryRequired, true);
  assert.equal(app.board.pieceAt('b1').type, 'n');
  assert.equal(app.progress.hintLevel, 2);
});

test('王安全关卡接受不同的合法应将，刷新后恢复完整局面', () => {
  const storage = memory();
  let app = new LearningSession(storage);
  app.select('king-safety-check');
  assert.equal(app.board.inCheck, true);
  app.hint();
  app.click('e2');
  assert.equal(app.board.pieceAt('e1').type, 'k');
  app.click('f1');
  assert.equal(app.status, 'completed');
  app = new LearningSession(storage);
  assert.equal(app.board.pieceAt('f1').type, 'k');
  app.check();
  assert.equal(app.board.inCheck, true);
  app.click('e1');
  assert.equal(app.status, 'mastered');
  app = new LearningSession(storage);
  assert.equal(app.board.pieceAt('e1').type, 'k');
});

test('二级提示标出安全应将格，完成或挑战时不显示', () => {
  const app = new LearningSession(memory());
  app.select('king-safety-check');
  app.hint();
  assert.deepEqual(app.clueSquares, []);
  app.hint();
  assert.ok(app.clueSquares.includes('d1'));
  assert.ok(app.clueSquares.includes('f1'));
  assert.equal(app.clueSquares.includes('e2'), false);
  app.click('d1');
  assert.deepEqual(app.clueSquares, []);
  app.check();
  assert.deepEqual(app.clueSquares, []);
});

test('多个白棋子时先选棋子；合法但未完成目标的走法不落子', () => {
  const app = new LearningSession(memory());
  app.select('castle-intro');
  assert.equal(app.selected, null);
  app.click('g1');
  assert.match(app.feedback, /先点/);
  app.click('h1');
  assert.equal(app.selected, 'h1');
  app.click('h2');
  assert.equal(app.board.pieceAt('h1').type, 'r');
  assert.match(app.feedback, /还没有完成/);
  app.click('e1');
  app.click('g1');
  assert.equal(app.solved, true);
  assert.equal(app.status, 'completed');
});

test('兵的线索只标记本题可到达且不会越过目标的格子', () => {
  const app = new LearningSession(memory());
  app.select('pawn-forward');
  app.hint();
  app.hint();
  assert.deepEqual(app.clueSquares, ['e3', 'e4']);
  app.click('e3');
  app.click('e4');
  app.check();
  app.click('e4');
  assert.match(app.feedback, /本题/);
  assert.equal(app.board.pieceAt('e2').type, 'p');
});

test('三级提示给出可复现的示范', () => {
  for (const course of lessons) {
    const app = new LearningSession(memory());
    app.select(course.id);
    app.hint();
    app.hint();
    app.hint();
    assert.match(app.hintText, /^示范/, course.id);
    assert.ok(solve(course, createBoard(course, 'practice'), course.practice.goal));
  }
});

test('棋步字段损坏时保留掌握记录，直到明确重开才替换原档', () => {
  const storage = memory();
  const key = 'chess-kids-lesson-v1';
  const seed = new LearningSession(storage);
  seed.select('rook-vertical');
  seed.click('a5');
  const saved = JSON.parse(storage.getItem(key));
  const damaged = JSON.stringify({ ...saved, moves: null });
  storage.setItem(key, damaged);

  const app = new LearningSession(storage);
  assert.equal(app.status, 'mastered');
  assert.equal(app.record.recoveryRequired, true);
  assert.deepEqual(app.record.moves, []);
  assert.equal(storage.getItem(key), damaged);
  app.restart();
  const restored = new LearningSession(storage);
  assert.deepEqual(restored.progress.checks, [true]);
  assert.equal(restored.status, 'mastered');
  assert.equal(restored.record.storageStatus, 'saved');
});

test('点击升变格先选择棋子，确认后记录选择并支持读档', (t) => {
  const setup = { fen: '7k/P7/8/8/8/8/8/7K w - - 0 1', goal: { type: 'promote' } };
  const course = { ...lessons.at(-1), id: 'promotion-test', practice: setup, check: setup };
  lessons.push(course);
  t.after(() => lessons.pop());
  for (const promotion of ['q', 'r', 'b', 'n']) {
    const storage = memory();
    const app = new LearningSession(storage);
    app.select(course.id);
    app.click('a7');
    const choice = app.click('a8');
    assert.deepEqual(choice?.promotions.sort(), ['b', 'n', 'q', 'r']);
    assert.equal(app.record.errors, 0);
    assert.equal(app.record.started, false);
    assert.deepEqual(app.record.moves, []);
    app.click('a8', promotion);
    const restored = new LearningSession(storage);
    assert.equal(restored.solved, true);
    assert.equal(restored.board.pieceAt('a8').type, promotion);
    assert.deepEqual(restored.progress.checks, [true]);
  }
});

test('点击不能移动的白棋子只提示，不计错误也不改变局面', (t) => {
  const setup = { board: { a1: 'B', b2: 'P' }, goal: { type: 'reach', square: 'c3' } };
  const course = {
    ...lessons.at(-1),
    id: 'blocked-piece-test',
    mode: 'diagram',
    piece: 'b',
    practice: setup,
    check: setup,
  };
  lessons.push(course);
  t.after(() => lessons.pop());
  const app = new LearningSession(memory());
  app.select(course.id);
  const before = app.board.key;
  app.click('a1');
  assert.match(app.feedback, /白象现在不能走/);
  assert.equal(app.record.errors, 0);
  assert.equal(app.record.started, false);
  assert.equal(app.board.key, before);
});

test('逼和不算完成，并说明与将死的区别', () => {
  const app = new LearningSession(memory());
  app.select('mate-not-stalemate');
  app.click('g5');
  app.click('g6');
  assert.equal(app.solved, false);
  assert.match(app.feedback, /逼和/);
  assert.equal(app.record.errors, 1);
  app.click('g7');
  assert.equal(app.solved, true);
});

test('演练关：黑方回应计入记录，刷新后恢复双方走步', () => {
  const storage = memory();
  let app = new LearningSession(storage);
  app.select('take-turns');
  app.click('e2');
  app.click('e4');
  assert.equal(app.board.game.history().length, 2);
  app = new LearningSession(storage);
  assert.equal(app.board.game.history().length, 2);
  assert.equal(app.board.pieceAt('e4').type, 'p');
  assert.equal(app.board.pieceAt('d5').type, 'p');
  app.click('g1');
  app.click('f3');
  app.click('f3');
  app.click('e5');
  assert.equal(app.solved, true);
  app = new LearningSession(storage);
  assert.equal(app.solved, true);
});

test('和棋演练：重复三次后可申请，点击完成并读档', () => {
  const storage = memory();
  let app = new LearningSession(storage);
  app.select('threefold-repeat');
  assert.equal(app.claimable, false);
  for (const [first, second] of [
    ['a1', 'a2'],
    ['a2', 'a1'],
    ['a1', 'a2'],
    ['a2', 'a1'],
  ]) {
    app.click(first);
    app.click(second);
  }
  assert.equal(app.solved, false);
  assert.equal(app.claimable, true);
  app.claim();
  assert.equal(app.solved, true);
  assert.equal(app.status, 'mastered');
  app = new LearningSession(storage);
  assert.equal(app.solved, true);
  assert.equal(app.claimable, false);
});

test('关卡棋盘的最后一步取最近落子，脚本回应也算，刷新保留、重新开始清空', () => {
  const storage = memory();
  let app = new LearningSession(storage);
  app.select('take-turns');
  assert.equal(app.lastMove, null);
  app.click('e2');
  app.click('e4');
  assert.deepEqual(app.lastMove, { from: 'd7', to: 'd5' });
  app.click('g1');
  app.click('f3');
  assert.deepEqual(app.lastMove, { from: 'd5', to: 'd4' });

  app = new LearningSession(storage);
  assert.deepEqual(app.lastMove, { from: 'd5', to: 'd4' });
  app.restart();
  assert.equal(app.lastMove, null);
});

test('记谱选择题：选错计错并提示，选对落子通关且刷新后重放一致', () => {
  const storage = memory();
  let app = new LearningSession(storage);
  app.select('notation-piece');
  assert.deepEqual(app.previewMove, { from: 'g1', to: 'f3' });
  app.click('e2');
  assert.equal(app.solved, false);
  assert.equal(app.record.errors, 0);
  app.chooseNotation('Bf3');
  assert.equal(app.solved, false);
  assert.equal(app.record.errors, 1);
  assert.match(app.feedback, /K 王/);
  app.chooseNotation('Nf3');
  assert.equal(app.solved, true);
  assert.equal(app.status, 'completed');
  assert.equal(app.board.pieceAt('f3')?.type, 'n');
  app = new LearningSession(storage);
  assert.equal(app.solved, true);
  assert.equal(app.board.pieceAt('f3')?.type, 'n');
});

test('关卡走子后记录音效事实，供页面选择落子音效', () => {
  const app = new LearningSession(memory());
  app.select('rook-vertical');
  assert.equal(app.lastMoveFacts, null);
  app.click('a5');
  assert.deepEqual(app.lastMoveFacts, { captured: false, castle: false, promotion: false, check: false });
});
