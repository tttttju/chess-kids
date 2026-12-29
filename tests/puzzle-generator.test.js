import { test } from 'node:test';
import assert from 'node:assert/strict';
import { TEMPLATES, generatePuzzle, generateBatch } from '../src/puzzle-generator.js';
import { createBoard, attempt, replay } from '../src/lesson.js';
import { lessons, knowledge } from '../src/courses.js';
import { text } from '../src/text.js';
import { previewChapterFor } from '../src/lesson-preview.js';

const TWO_MOVE_MATE_TEMPLATES = new Set([
  'mate-in-two-rook',
  'mate-in-two-queen',
  'remove-defender',
  'deflection-mate',
]);
const TIGHT_ONE_MOVE_MATE_TEMPLATES = new Set([
  'mate-ladder',
  'mate-kiss',
  'mate-smothered-basic',
  'avoid-stalemate-win',
]);

function hasStalemateMove(board) {
  const scratch = board.clone().game;
  for (const move of scratch.moves({ verbose: true })) {
    scratch.move(move);
    const stale = scratch.isStalemate();
    scratch.undo();
    if (stale) return true;
  }
  return false;
}

test('题库生成器：18 个模板元数据、知识点引用与文案提示完整有效', () => {
  assert.equal(TEMPLATES.length, 18);
  const ids = new Set(TEMPLATES.map((t) => t.id));
  assert.equal(ids.size, 18, '存在重复模板 ID');

  const validKnowledge = new Set(knowledge.map((item) => item.id));
  for (const template of TEMPLATES) {
    assert.ok(validKnowledge.has(template.knowledge), `${template.id} 使用了未知知识点 ${template.knowledge}`);
    assert.ok(text.adaptive.templateTitles[template.id], `${template.id} 缺少标题文案`);
    assert.ok(text.adaptive.templateInstructions[template.id], `${template.id} 缺少说明文案`);
    const hints = text.adaptive.templateHints[template.id];
    assert.ok(Array.isArray(hints) && hints.length >= 2, `${template.id} 缺少两级提示文案`);
  }
});

test('题库生成器：全部 18 个模板跨 20 组种子（共 360 题）确定、合法、可解、可重放且具备教学特征', () => {
  const SEEDS_PER_TEMPLATE = 20;
  let totalChecked = 0;

  for (const template of TEMPLATES) {
    const uniqueFens = new Set();

    for (let i = 0; i < SEEDS_PER_TEMPLATE; i++) {
      const seed = 100 + i * 17;
      const p1 = generatePuzzle(template.id, seed);
      assert.ok(p1, `${template.id} (seed=${seed}) 未生成有效题目`);
      if (i === 0) {
        const p2 = generatePuzzle(template.id, seed);
        assert.deepEqual(p1, p2, `${template.id} 同种子结果不一致`);
      }
      assert.ok(p1.solution.length >= 1, `${template.id} 无解`);
      assert.ok(p1.solutionCount >= 1, `${template.id} solutionCount 异常`);
      assert.ok(p1.difficulty >= 1 && p1.difficulty <= 3, `${template.id} 难度超出 1..3`);
      uniqueFens.add(p1.fen);

      const course = {
        id: p1.id,
        mode: 'legal',
        piece: p1.piece,
        practice: { fen: p1.fen, goal: p1.goal },
        check: { fen: p1.fen, goal: { ...p1.goal } },
      };
      const board = createBoard(course, 'practice');
      const [blackKing] = board.game.findPiece({ type: 'k', color: 'b' });
      assert.equal(board.game.isAttacked(blackKing, 'w'), false, `${template.id} 开局黑王被将军`);

      if (TWO_MOVE_MATE_TEMPLATES.has(template.id)) {
        assert.equal(p1.steps, 2, `${template.id} 必须严格需要 2 步白棋走法`);
        assert.equal(
          board.game.moves().some((san) => san.endsWith('#')),
          false,
          `${template.id} 不应存在一步将死`,
        );
      }
      if (TIGHT_ONE_MOVE_MATE_TEMPLATES.has(template.id)) {
        assert.ok(p1.solutionCount <= 2, `${template.id} 一步杀解数应紧凑（<=2），实际 ${p1.solutionCount}`);
      }
      if (template.id === 'avoid-stalemate-win') {
        assert.equal(hasStalemateMove(board), true, `${template.id} 局面必须存在至少一步逼和陷阱`);
      }
      if (template.id === 'en-passant-win') {
        const epField = p1.fen.split(' ')[3];
        assert.notEqual(epField, '-', `${template.id} FEN 缺少过路兵目标格`);
        assert.equal(board.epSquare, epField, `${template.id} RulesGame 未识别合法过路兵格`);
      }

      const played = [];
      let firstMove = null;
      let last;
      for (const move of p1.solution) {
        last = attempt(course, board, course.practice.goal, move.from, move.to, move.promotion);
        if (!firstMove) firstMove = last.move;
        played.push(move);
        if (last.reply) {
          played.push({
            from: last.reply.from,
            to: last.reply.to,
            ...(last.reply.promotion ? { promotion: last.reply.promotion } : {}),
          });
        }
      }
      assert.equal(last.status, 'solved', `${template.id} 示范未达成完成`);
      assert.equal(replay(course, 'practice', played).solved, true, `${template.id} 重放失败`);

      if (template.id === 'remove-defender') {
        assert.ok(firstMove?.captured, `${template.id} 第一步必须吃掉守卫棋子`);
      }
      if (template.id === 'deflection-mate') {
        assert.ok(!firstMove?.captured, `${template.id} 第一步必须是非吃子的引离走法`);
      }
      if (template.id === 'en-passant-win') {
        assert.ok(firstMove?.flags?.includes('e'), `${template.id} 正解必须使用吃过路兵`);
        assert.equal(board.game.isAttacked(firstMove.to, 'b'), false, `${template.id} 吃过路兵后白兵应处于安全格`);
      }

      totalChecked++;
    }

    assert.ok(uniqueFens.size >= 15, `${template.id} 20 组种子多样性不足：仅 ${uniqueFens.size} 个不同局面`);
  }

  assert.equal(totalChecked, 360);
});

test('题库生成器：批量生成 180 道不重复且覆盖全部 18 个模板的题目（耗时 < 15000ms）', () => {
  const started = performance.now();
  const batch = generateBatch({ count: 180, baseSeed: 42 });
  const elapsed = performance.now() - started;
  assert.equal(batch.length, 180, `期望 180 题，实际 ${batch.length}`);
  assert.equal(new Set(batch.map((item) => item.fen)).size, 180, '批量题目存在重复局面');
  const seenTemplates = new Set(batch.map((item) => item.template));
  for (const template of TEMPLATES) {
    assert.ok(seenTemplates.has(template.id), `批量结果缺少模板 ${template.id}`);
  }
  // 单跑约 2–4 s；全量 node --test 与 Stockfish/引擎测试并行时 CPU 争抢明显，15 s 上限只拦算法级退化。
  assert.ok(elapsed < 15000, `批量生成 180 题耗时过长：${elapsed.toFixed(1)}ms`);
});

test('关内看一遍映射：覆盖基础规则课（含过路兵第 8 课），进阶课返回空', () => {
  const byId = (id) => lessons.find((course) => course.id === id);
  assert.equal(previewChapterFor(byId('board-basics')).index, 0);
  assert.equal(previewChapterFor(byId('pawn-forward')).index, 1);
  assert.equal(previewChapterFor(byId('rook-vertical')).index, 2);
  assert.equal(previewChapterFor(byId('bishop-diagonal')).index, 3);
  assert.equal(previewChapterFor(byId('knight-jump')).index, 4);
  assert.equal(previewChapterFor(byId('queen-movement')).index, 5);
  assert.equal(previewChapterFor(byId('king-step')).index, 6);
  assert.equal(previewChapterFor(byId('castle-intro')).index, 7);
  assert.equal(previewChapterFor(byId('en-passant')).index, 8);
  assert.equal(previewChapterFor(byId('en-passant-timing')).index, 8);
  assert.equal(previewChapterFor(byId('promotion')).index, 9);
  assert.equal(previewChapterFor(byId('mate-in-one')).index, 10);
  assert.equal(previewChapterFor(byId('threefold-repeat')).index, 11);
  assert.equal(previewChapterFor(byId('rook-vertical')).embedHref, 'rules-animation.html?chapter=2&embed=1');
  assert.equal(previewChapterFor(byId('knight-fork-king')), null);
  assert.equal(previewChapterFor(byId('notation-piece')), null);
});
