import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DiagramBoard } from '../src/diagram.js';
import { RulesGame } from '../src/rules.js';
import { lessons, knowledge, pieces } from '../src/courses.js';
import {
  createBoard,
  solve,
  attempt,
  errorMessage,
  replay,
  clueSquares,
  demonstration,
  nextLesson,
  goalMet,
  claimReady,
} from '../src/lesson.js';
import { adjacentSquare } from '../src/navigation.js';

const diagram = { mode: 'diagram' };
const legal = { mode: 'legal' };
const reach = (square) => ({ type: 'reach', square });
const targets = (board, from) =>
  board
    .legalMoves(from)
    .map((item) => item.to)
    .sort();
const routeOf = (text) => text.match(/[a-h][1-8]/g);

test('车沿横竖线移动，被挡住时不能越过，只能吃对方棋子', () => {
  const board = new DiagramBoard({ a1: 'R', a4: 'p', c1: 'P' });
  assert.deepEqual(targets(board, 'a1'), ['a2', 'a3', 'a4', 'b1']);
  assert.equal(board.legalMoves('a1').find((item) => item.to === 'a4').captured, 'p');
  assert.equal(board.move('a1', 'a5'), null);
  assert.equal(board.pieceAt('a1').type, 'r');
});

test('象走斜线，马走日字且可越过棋子，后兼有车象走法，王只走一格', () => {
  assert.ok(new DiagramBoard({ c1: 'B' }).move('c1', 'f4'));
  assert.equal(new DiagramBoard({ c1: 'B' }).move('c1', 'c4'), null);
  const knight = new DiagramBoard({ b1: 'N', b2: 'P', c2: 'P' });
  assert.deepEqual(targets(knight, 'b1'), ['a3', 'c3', 'd2']);
  const queen = new DiagramBoard({ d1: 'Q' });
  assert.ok(queen.clone().move('d1', 'd6'));
  assert.ok(queen.clone().move('d1', 'h5'));
  assert.equal(queen.clone().move('d1', 'e3'), null);
  assert.deepEqual(targets(new DiagramBoard({ a1: 'K' }), 'a1'), ['a2', 'b1', 'b2']);
});

test('白兵直走、起点可走两格、只有吃子时斜走，前方有子不能前进', () => {
  assert.deepEqual(targets(new DiagramBoard({ e2: 'P' }), 'e2'), ['e3', 'e4']);
  assert.deepEqual(targets(new DiagramBoard({ e3: 'P' }), 'e3'), ['e4']);
  assert.deepEqual(targets(new DiagramBoard({ e2: 'P', e3: 'p', f3: 'n' }), 'e2'), ['f3']);
  assert.deepEqual(targets(new DiagramBoard({ e2: 'P', e4: 'p' }), 'e2'), ['e3']);
});

test('示意棋盘拒绝无效的棋子配置，黑方棋子不能移动', () => {
  assert.throws(() => new DiagramBoard({ z9: 'R' }));
  assert.throws(() => new DiagramBoard({ a1: 'X' }));
  assert.deepEqual(new DiagramBoard({ a1: 'r' }).legalMoves('a1'), []);
});

test('目标类型覆盖到达、吃子、将死、升变、易位和吃过路兵', () => {
  const castle = new RulesGame('k7/8/8/8/8/8/8/4K2R w K - 0 1');
  assert.equal(goalMet({ type: 'castle' }, castle, castle.move('e1', 'g1')), true);
  const passant = new RulesGame('k7/8/8/3pP3/8/8/8/7K w - d6 0 1');
  assert.equal(goalMet({ type: 'en-passant' }, passant, passant.move('e5', 'd6')), true);
  const promote = new RulesGame('7k/P7/8/8/8/8/8/7K w - - 0 1');
  const promoted = promote.move('a7', 'a8', 'n');
  assert.equal(goalMet({ type: 'promote' }, promote, promoted), true);
  assert.equal(goalMet({ type: 'promote', piece: 'q' }, promote, promoted), false);
  const mate = new RulesGame('7k/8/6K1/8/8/8/8/Q7 w - - 0 1');
  assert.deepEqual(
    solve(legal, mate, { type: 'checkmate' }).map((m) => m.to),
    ['a8'],
  );
  assert.throws(() => goalMet({ type: 'unknown' }, mate, {}));
});

test('求解器找到最短路线，绕开阻挡', () => {
  assert.deepEqual(routeOf(demonstration(diagram, new DiagramBoard({ b2: 'R' }), reach('a5'))), ['b2', 'a2', 'a5']);
  const blocked = new DiagramBoard({ a1: 'R', a3: 'P' });
  const path = solve(diagram, blocked, { ...reach('a5'), piece: 'r' });
  assert.equal(path.length, 3);
  assert.equal(path.at(-1).to, 'a5');
  assert.equal(solve(diagram, blocked, reach('a5')).length, 2, '不限定棋子时白兵也可以到达');
  assert.equal(solve(diagram, new DiagramBoard({ c1: 'B' }), reach('c2')), null);
});

test('每关的练习和独立挑战都能完成，示范每一步合法', () => {
  for (const course of lessons) {
    for (const phase of ['practice', 'check']) {
      const board = createBoard(course, phase);
      const path = solve(course, board, course[phase].goal);
      assert.ok(path, `${course.id} ${phase}`);
      if (course[phase].script) {
        // 演练关：按路线落子，黑方回应由 attempt 自动补齐。
        const probe = createBoard(course, phase);
        let result;
        for (const move of path) result = attempt(course, probe, course[phase].goal, move.from, move.to);
        if (course[phase].goal.type === 'claim-draw') {
          assert.equal(claimReady(course[phase].goal, probe), true, `${course.id} ${phase}`);
        } else {
          assert.equal(result.status, 'solved', `${course.id} ${phase}`);
        }
      } else {
        const { solved } = replay(
          course,
          phase,
          path.map(({ from, to, promotion }) => ({ from, to, promotion })),
        );
        assert.equal(solved, true, `${course.id} ${phase}`);
      }
      if (course[phase].goal.type === 'escape-check') assert.equal(board.inCheck, true, course.id);
    }
    assert.notDeepEqual(course.practice, course.check, `${course.id} 独立挑战需要不同的题目`);
  }
});

test('实战题开局时，非行棋方的王不能处于被将军状态', () => {
  for (const course of lessons.filter((item) => item.mode === 'legal')) {
    for (const phase of ['practice', 'check']) {
      const board = createBoard(course, phase);
      const opponent = board.turn === 'w' ? 'b' : 'w';
      const [king] = board.game.findPiece({ type: 'k', color: opponent });
      assert.equal(board.game.isAttacked(king, board.turn), false, `${course.id} ${phase}`);
    }
  }
});

test('课程配置引用的知识点、棋子都存在，且标识唯一', () => {
  const ids = new Set(knowledge.map((point) => point.id));
  assert.equal(new Set(lessons.map((course) => course.id)).size, lessons.length);
  for (const course of lessons) {
    assert.ok(pieces[course.piece], course.id);
    for (const point of course.knowledge) assert.ok(ids.has(point), `${course.id}: ${point}`);
  }
});

test('合法但让目标无法完成的走法不落子，并与走法错误区分', () => {
  const pawn = lessons.find((course) => course.id === 'pawn-forward');
  const board = createBoard(pawn, 'check');
  assert.equal(attempt(pawn, board, pawn.check.goal, 'e2', 'e4').status, 'limit');
  assert.equal(board.pieceAt('e2').type, 'p');
  assert.equal(attempt(pawn, board, pawn.check.goal, 'e2', 'f3').status, 'illegal');
  assert.equal(attempt(pawn, board, pawn.check.goal, 'e2', 'e3').status, 'solved');
});

test('实战关卡中合法但未完成目标的走法不落子', () => {
  const castle = lessons.find((course) => course.id === 'castle-intro');
  const board = createBoard(castle, 'practice');
  const before = board.fen;
  assert.equal(attempt(castle, board, castle.practice.goal, 'h1', 'h2').status, 'not-goal');
  assert.equal(board.fen, before);
  assert.equal(attempt(castle, board, castle.practice.goal, 'e1', 'g1').status, 'solved');
  assert.equal(board.pieceAt('f1').type, 'r');
});

test('线索只标记仍能完成目标的格子', () => {
  const pawn = lessons.find((course) => course.id === 'pawn-forward');
  assert.deepEqual(clueSquares(pawn, createBoard(pawn, 'check'), pawn.check.goal, 'e2'), ['e3']);
  const king = lessons.find((course) => course.id === 'king-safety-check');
  const squares = clueSquares(king, createBoard(king, 'practice'), king.practice.goal, 'e1');
  assert.deepEqual(squares.sort(), ['d1', 'd2', 'f1', 'f2']);
});

test('重放拒绝不符合关卡的走子记录', () => {
  const rook = lessons.find((course) => course.id === 'rook-vertical');
  assert.throws(() => replay(rook, 'practice', [{ from: 'a1', to: 'b2' }]));
  assert.throws(() =>
    replay(rook, 'practice', [
      { from: 'a1', to: 'a5' },
      { from: 'a5', to: 'a6' },
    ]),
  );
  const king = lessons.find((course) => course.id === 'king-safety-check');
  assert.throws(() =>
    replay(king, 'practice', [
      { from: 'e1', to: 'd1' },
      { from: 'a8', to: 'b8' },
    ]),
  );
  assert.equal(replay(rook, 'practice', [{ from: 'a1', to: 'a3' }]).solved, false);
});

test('下一关按课程顺序查找，最后一关和未知课程没有下一关', () => {
  assert.equal(nextLesson(lessons[0].id), lessons[1]);
  assert.equal(nextLesson(lessons.at(-1).id), null);
  assert.equal(nextLesson('unknown'), null);
});

test('方向键在棋盘内移动焦点，边界处不越界', () => {
  assert.equal(adjacentSquare('d4', 'ArrowUp'), 'd5');
  assert.equal(adjacentSquare('d4', 'ArrowDown'), 'd3');
  assert.equal(adjacentSquare('d4', 'ArrowLeft'), 'c4');
  assert.equal(adjacentSquare('d4', 'ArrowRight'), 'e4');
  assert.equal(adjacentSquare('a1', 'ArrowLeft'), null);
  assert.equal(adjacentSquare('h8', 'ArrowUp'), null);
  assert.equal(adjacentSquare('a1', 'Enter'), null);
});

test('剩余最短路线超过六步时，线索、落子和示范仍可用', () => {
  const board = new DiagramBoard({ b1: 'K' });
  const goal = reach('h8');
  assert.ok(clueSquares(diagram, board, goal, 'b1').includes('a1'));
  assert.equal(attempt(diagram, board, goal, 'b1', 'a1').status, 'moved');
  const path = solve(diagram, board, goal);
  assert.equal(path.length, 7);
  for (const move of path) assert.ok(board.move(move.from, move.to));
  assert.equal(board.pieceAt('h8').type, 'k');
});

test('应对将军的三种方式：移王、挡住攻击、吃掉攻击者', () => {
  const byId = (id) => lessons.find((course) => course.id === id);
  const play = (course, from, to) => {
    const board = createBoard(course, 'practice');
    return attempt(course, board, course.practice.goal, from, to).status;
  };
  assert.equal(play(byId('king-safety-check'), 'e1', 'd1'), 'solved');
  assert.equal(play(byId('king-safety-check'), 'e1', 'e2'), 'illegal');
  assert.equal(play(byId('capture-checker'), 'e1', 'e2'), 'solved');
  assert.equal(play(byId('block-check'), 'c1', 'e3'), 'solved');
  assert.equal(play(byId('block-check'), 'e1', 'd1'), 'not-goal');
});

test('升变接受四种棋子，吃过路兵按特殊走法判定', () => {
  const promotion = lessons.find((course) => course.id === 'promotion');
  for (const piece of ['q', 'r', 'b', 'n']) {
    const board = createBoard(promotion, 'practice');
    assert.equal(attempt(promotion, board, promotion.practice.goal, 'a7', 'a8', piece).status, 'solved', piece);
  }
  const enPassant = lessons.find((course) => course.id === 'en-passant');
  const board = createBoard(enPassant, 'practice');
  assert.equal(attempt(enPassant, board, enPassant.practice.goal, 'e5', 'e6').status, 'not-goal');
  assert.equal(attempt(enPassant, board, enPassant.practice.goal, 'e5', 'd6').status, 'solved');
});

test('安全吃子只接受没有被对方保护的目标', () => {
  const course = lessons.find((item) => item.id === 'safe-capture');
  const play = (phase, from, to) => {
    const board = createBoard(course, phase);
    return attempt(course, board, course[phase].goal, from, to).status;
  };
  assert.equal(play('practice', 'd1', 'h5'), 'solved');
  assert.equal(play('practice', 'd1', 'd3'), 'not-goal');
  assert.equal(play('check', 'd4', 'f5'), 'solved');
  assert.equal(play('check', 'd4', 'b5'), 'not-goal');
});

test('把黑王逼和时给出专门提示，且不算完成', () => {
  const course = lessons.find((item) => item.id === 'mate-not-stalemate');
  const board = createBoard(course, 'practice');
  assert.equal(attempt(course, board, course.practice.goal, 'g5', 'g6').status, 'stalemate');
  assert.match(errorMessage(course, board, 'g5', 'stalemate'), /逼和/);
  const mate = createBoard(course, 'practice');
  assert.equal(attempt(course, mate, course.practice.goal, 'g5', 'g7').status, 'solved');
});

test('演练关按路线落子，偏离路线不落子并用专门提示', () => {
  const course = lessons.find((item) => item.id === 'take-turns');
  const board = createBoard(course, 'practice');
  const before = board.fen;
  assert.equal(attempt(course, board, course.practice.goal, 'a2', 'a3').status, 'not-goal');
  assert.equal(board.fen, before);
  assert.match(errorMessage(course, board, 'a2', { status: 'not-goal', reason: 'scriptLimit' }), /路线/);
  const first = attempt(course, board, course.practice.goal, 'e2', 'e4');
  assert.equal(first.status, 'moved');
  assert.equal(first.reply.from, 'd7');
  assert.equal(board.game.history().length, 2);
  assert.equal(attempt(course, board, course.practice.goal, 'g1', 'f3').status, 'moved');
  assert.equal(attempt(course, board, course.practice.goal, 'f3', 'e5').status, 'solved');
});

test('自由步演练关错过过路兵时机后给出专门说明', () => {
  const course = lessons.find((item) => item.id === 'en-passant-timing');
  const board = createBoard(course, 'practice');
  assert.equal(attempt(course, board, course.practice.goal, 'd5', 'e6').status, 'solved');
  const delayed = createBoard(course, 'practice');
  assert.equal(attempt(course, delayed, course.practice.goal, 'e1', 'e2').status, 'moved');
  const late = attempt(course, delayed, course.practice.goal, 'd5', 'e6');
  assert.equal(late.status, 'limit');
  assert.equal(late.reason, 'epExpired');
  assert.match(errorMessage(course, delayed, 'd5', late), /错过/);
});

test('易位受限时说明原因，解除攻击后才能易位', () => {
  const course = lessons.find((item) => item.id === 'castle-safety');
  const board = createBoard(course, 'practice');
  const blocked = attempt(course, board, course.practice.goal, 'e1', 'g1');
  assert.equal(blocked.status, 'illegal');
  assert.equal(blocked.reason, 'castlePath');
  assert.match(errorMessage(course, board, 'e1', blocked), /易位/);
  assert.equal(attempt(course, board, course.practice.goal, 'd3', 'f3').status, 'moved');
  assert.equal(attempt(course, board, course.practice.goal, 'e1', 'g1').status, 'solved');
});

test('识别将军：吃掉攻击者才算完成，躲开不算', () => {
  const course = lessons.find((item) => item.id === 'find-checker');
  const board = createBoard(course, 'practice');
  assert.equal(attempt(course, board, course.practice.goal, 'e1', 'e2').status, 'not-goal');
  assert.equal(attempt(course, board, course.practice.goal, 'c3', 'f3').status, 'solved');
});

test('保护目标：走开或建立保护都算，威胁仍在不算', () => {
  const course = lessons.find((item) => item.id === 'defend-piece');
  const board = createBoard(course, 'practice');
  assert.equal(attempt(course, board, course.practice.goal, 'd1', 'd4').status, 'not-goal');
  assert.equal(attempt(course, board, course.practice.goal, 'c3', 'a4').status, 'solved');
  const defended = createBoard(course, 'practice');
  assert.equal(attempt(defended, defended, course.practice.goal, 'd1', 'd3').status, 'solved');
});

test('保护目标：保护棋子的白棋自己被白吃不算完成', () => {
  const course = lessons.find((item) => item.id === 'defend-piece');
  // 车到 c1 看似保护 c3 的马，但黑象 b2 可以直接吃掉这辆车。
  const board = createBoard(course, 'practice');
  assert.equal(attempt(course, board, course.practice.goal, 'd1', 'c1').status, 'not-goal');
  assert.equal(board.pieceAt('d1')?.type, 'r');
  // 王到 d2 建立保护且王本身安全，仍然算完成。
  const king = createBoard(course, 'practice');
  assert.equal(attempt(course, king, course.practice.goal, 'e1', 'd2').status, 'solved');
  // 检查阶段仍可解（保护马且不丢子）。
  const check = createBoard(course, 'check');
  assert.ok(solve(course, check, course.check.goal));
});

test('和棋目标：吃到子力不足判和，局面仍有棋力时不算', () => {
  const rich = new RulesGame('4k3/8/8/8/3b4/8/2N5/QK6 w - - 0 1');
  const queenMove = rich.move('a1', 'a5');
  assert.equal(goalMet({ type: 'draw', result: 'insufficient_material' }, rich, queenMove), false);
  const course = lessons.find((item) => item.id === 'insufficient-material');
  const board = createBoard(course, 'practice');
  assert.equal(attempt(course, board, course.practice.goal, 'c2', 'd4').status, 'solved');
});

test('五十步和棋：不吃子不动兵后可申请，吃子重置计数', () => {
  const course = lessons.find((item) => item.id === 'fifty-move-claim');
  const board = createBoard(course, 'practice');
  assert.equal(attempt(course, board, course.practice.goal, 'h1', 'h5').status, 'not-goal');
  const quiet = createBoard(course, 'practice');
  assert.equal(attempt(course, quiet, course.practice.goal, 'h1', 'h2').status, 'moved');
  assert.equal(claimReady(course.practice.goal, quiet), true);
});

test('演练关重放校验双方棋步，偏离即损坏，中途读档恢复局面', () => {
  const course = lessons.find((item) => item.id === 'take-turns');
  const full = replay(course, 'practice', [
    { from: 'e2', to: 'e4' },
    { from: 'd7', to: 'd5' },
    { from: 'g1', to: 'f3' },
    { from: 'd5', to: 'd4' },
    { from: 'f3', to: 'e5' },
  ]);
  assert.equal(full.solved, true);
  assert.throws(() =>
    replay(course, 'practice', [
      { from: 'e2', to: 'e4' },
      { from: 'e7', to: 'e5' },
    ]),
  );
  const mid = replay(course, 'practice', [
    { from: 'e2', to: 'e4' },
    { from: 'd7', to: 'd5' },
  ]);
  assert.equal(mid.solved, false);
  assert.equal(mid.board.game.history().length, 2);
});
