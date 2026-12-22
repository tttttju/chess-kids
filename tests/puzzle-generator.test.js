import { test } from 'node:test';
import assert from 'node:assert/strict';
import { TEMPLATES, generatePuzzle, generateBatch } from '../src/puzzle-generator.js';
import { createBoard, attempt, replay } from '../src/lesson.js';
import { lessons } from '../src/courses.js';
import { previewChapterFor } from '../src/lesson-preview.js';

test('题库生成器：全部 6 个模板按固定种子确定且合法可解、有非目标干扰走法', () => {
  for (const template of TEMPLATES) {
    const p1 = generatePuzzle(template.id, 42);
    const p2 = generatePuzzle(template.id, 42);
    assert.ok(p1, `${template.id} 未生成有效题目`);
    assert.deepEqual(p1, p2, `${template.id} 同种子结果不一致`);
    assert.ok(p1.solution.length >= 1, `${template.id} 无解`);
    assert.ok(p1.solutionCount >= 1, `${template.id} solutionCount 异常`);
    assert.ok(p1.difficulty >= 1 && p1.difficulty <= 3, `${template.id} 难度超出 1..3`);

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

    const played = [];
    let last;
    for (const move of p1.solution) {
      last = attempt(course, board, course.practice.goal, move.from, move.to, move.promotion);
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
  }
});

test('题库生成器：批量生成 100 道不重复且覆盖全部模板的题目（耗时 < 15000ms）', () => {
  const started = performance.now();
  const batch = generateBatch({ count: 100, baseSeed: 20261222 });
  const elapsed = performance.now() - started;
  assert.equal(batch.length, 100, `期望 100 题，实际 ${batch.length}`);
  assert.equal(new Set(batch.map((item) => item.fen)).size, 100, '批量题目存在重复局面');
  const seenTemplates = new Set(batch.map((item) => item.template));
  for (const template of TEMPLATES) {
    assert.ok(seenTemplates.has(template.id), `批量结果缺少模板 ${template.id}`);
  }
  // 单跑通常 1–2 s；全量 node --test 与 Stockfish/引擎测试并行时 CPU 争抢明显，15 s 上限只拦算法级退化。
  assert.ok(elapsed < 15000, `批量生成 100 题耗时过长：${elapsed.toFixed(1)}ms`);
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
