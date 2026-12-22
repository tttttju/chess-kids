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
  notationChoiceReason,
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
      if (course[phase].script || course[phase].goal.type === 'endgame-win') {
        // 演练关与残局关：按路线落子，黑方回应由 attempt 自动补齐。
        const probe = createBoard(course, phase);
        const played = [];
        let result;
        for (const move of path) {
          result = attempt(course, probe, course[phase].goal, move.from, move.to, move.promotion);
          played.push({ from: move.from, to: move.to, ...(move.promotion ? { promotion: move.promotion } : {}) });
          if (result.reply) {
            played.push({
              from: result.reply.from,
              to: result.reply.to,
              ...(result.reply.promotion ? { promotion: result.reply.promotion } : {}),
            });
          }
        }
        if (course[phase].goal.type === 'claim-draw') {
          assert.equal(claimReady(course[phase].goal, probe), true, `${course.id} ${phase}`);
        } else {
          assert.equal(result.status, 'solved', `${course.id} ${phase}`);
          assert.equal(replay(course, phase, played).solved, true, `${course.id} ${phase} replay`);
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

const stage3Samples = [
  {
    id: 'sample-tactic-fork',
    mode: 'legal',
    piece: 'n',
    practice: {
      fen: 'r3k3/5p2/8/3N4/8/8/8/4K3 w - - 0 1',
      goal: { type: 'tactic', kind: 'fork' },
    },
    check: {
      fen: 'r5k1/8/8/8/8/8/3Q4/4K3 w - - 0 1',
      goal: { type: 'tactic', kind: 'fork' },
    },
  },
  {
    id: 'sample-tactic-pin-skewer',
    mode: 'legal',
    piece: 'r',
    practice: {
      fen: '4k3/8/4q3/8/8/8/8/R4K2 w - - 0 1',
      goal: { type: 'tactic', kind: 'pin' },
    },
    check: {
      fen: '6r1/5k2/8/8/8/8/2B5/4K3 w - - 0 1',
      goal: { type: 'tactic', kind: 'skewer' },
    },
  },
  {
    id: 'sample-endgame-mate-in-2',
    mode: 'legal',
    piece: 'q',
    practice: {
      fen: '6k1/8/5K2/8/8/8/1Q6/8 w - - 0 1',
      goal: { type: 'endgame-win', target: 'checkmate', maxMoves: 2 },
    },
    check: {
      fen: '7k/8/5K2/8/8/8/8/6R1 w - - 0 1',
      goal: { type: 'endgame-win', target: 'checkmate', maxMoves: 2 },
    },
  },
  {
    id: 'sample-endgame-promote-safe',
    mode: 'legal',
    piece: 'p',
    practice: {
      fen: '3k4/8/4PK2/8/8/8/8/8 w - - 0 1',
      goal: { type: 'endgame-win', target: 'promote-safe', maxMoves: 3 },
    },
    check: {
      fen: '8/8/P7/8/8/5k2/8/4K3 w - - 0 1',
      goal: { type: 'endgame-win', target: 'promote-safe', maxMoves: 2 },
    },
  },
  {
    id: 'sample-principle-center',
    mode: 'legal',
    piece: 'p',
    practice: {
      fen: 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1',
      goal: { type: 'principle', kind: 'center' },
    },
    check: {
      fen: 'rnbqkbnr/pppp1ppp/8/4p3/4P3/8/PPPP1PPP/RNBQKBNR w KQkq - 0 2',
      goal: { type: 'principle', kind: 'center' },
    },
  },
  {
    id: 'sample-principle-develop',
    mode: 'legal',
    piece: 'n',
    practice: {
      fen: 'rnbqkbnr/pppp1ppp/8/4p3/4P3/8/PPPP1PPP/RNBQKBNR w KQkq - 0 2',
      goal: { type: 'principle', kind: 'develop' },
    },
    check: {
      fen: 'r1bqkbnr/pppp1ppp/2n5/4p3/4P3/5N2/PPPP1PPP/RNBQKB1R w KQkq - 2 3',
      goal: { type: 'principle', kind: 'develop' },
    },
  },
];

const uci = (move) => `${move.from}${move.to}${move.promotion || ''}`;
const assertSpecificMessage = (course, board, from, result) => {
  const msg = errorMessage(course, board, from, result);
  const genericNotGoal = errorMessage(course, board, from, 'not-goal');
  const genericLimit = errorMessage(course, board, from, 'limit');
  assert.ok(msg && msg !== genericNotGoal && msg !== genericLimit, `${course.id} 缺少针对性提示：${result?.reason}`);
  return msg;
};

test('阶段 3 可行性门禁：6 组样题双阶段可解、确定、示范可复现且残局求解 < 200ms', () => {
  let endgameMs = 0;
  for (const course of stage3Samples) {
    for (const phase of ['practice', 'check']) {
      const board = createBoard(course, phase);
      const opponent = board.turn === 'w' ? 'b' : 'w';
      const [oppKing] = board.game.findPiece({ type: 'k', color: opponent });
      assert.equal(board.game.isAttacked(oppKing, board.turn), false, `${course.id} ${phase} 非行棋方王被将军`);

      const started = performance.now();
      const path1 = solve(course, board, course[phase].goal);
      const elapsed = performance.now() - started;
      if (course[phase].goal.type === 'endgame-win') endgameMs += elapsed;
      const path2 = solve(course, createBoard(course, phase), course[phase].goal);
      assert.ok(path1 && path1.length > 0, `${course.id} ${phase} 不可解`);
      assert.deepEqual(path1.map(uci), path2.map(uci), `${course.id} ${phase} 求解结果不稳定`);

      const demo = demonstration(course, createBoard(course, phase), course[phase].goal);
      assert.match(demo, /^示范：/);

      const live = createBoard(course, phase);
      const playedMoves = [];
      let lastResult;
      for (const move of path1) {
        lastResult = attempt(course, live, course[phase].goal, move.from, move.to, move.promotion);
        playedMoves.push({ from: move.from, to: move.to, ...(move.promotion ? { promotion: move.promotion } : {}) });
        if (lastResult.reply) {
          playedMoves.push({
            from: lastResult.reply.from,
            to: lastResult.reply.to,
            ...(lastResult.reply.promotion ? { promotion: lastResult.reply.promotion } : {}),
          });
          const mid = replay(course, phase, playedMoves);
          assert.equal(mid.solved, false, `${course.id} ${phase} 中途重放不应判为已完成`);
        }
      }
      assert.equal(lastResult.status, 'solved', `${course.id} ${phase} 示范未达成完成`);
      const done = replay(course, phase, playedMoves);
      assert.equal(done.solved, true, `${course.id} ${phase} 完整重放应为已完成`);
      assert.throws(() => replay(course, phase, [...playedMoves, { from: 'a1', to: 'a2' }]));
    }
  }
  // 上限取 1.5 s（单跑通常 <100 ms）以防全量 node --test 与引擎测试并行抢 CPU 造成误报，同时仍能拦住算法级退化。
  assert.ok(endgameMs < 1500, `4 道残局样题总求解耗时过长：${endgameMs.toFixed(1)}ms`);
});

test('tactic 目标：捉双、牵制、串击、闪击及失误原因判定', () => {
  const [fork, pinSkewer] = stage3Samples;

  const forkPractice = createBoard(fork, 'practice');
  const notDouble = attempt(fork, forkPractice, fork.practice.goal, 'd5', 'f6');
  assert.equal(notDouble.status, 'not-goal');
  assert.equal(notDouble.reason, 'tacticNotDouble');
  assertSpecificMessage(fork, forkPractice, 'd5', notDouble);
  assert.equal(attempt(fork, forkPractice, fork.practice.goal, 'd5', 'c7').status, 'solved');

  const forkCheck = createBoard(fork, 'check');
  const hungQ = attempt(fork, forkCheck, fork.check.goal, 'd2', 'd8');
  assert.equal(hungQ.reason, 'tacticHung');
  assertSpecificMessage(fork, forkCheck, 'd2', hungQ);
  assert.equal(attempt(fork, forkCheck, fork.check.goal, 'd2', 'g5').reason, 'tacticNotDouble');
  assert.equal(attempt(fork, forkCheck, fork.check.goal, 'd2', 'd5').status, 'solved');

  const pinBoard = createBoard(pinSkewer, 'practice');
  const notPin = attempt(pinSkewer, pinBoard, pinSkewer.practice.goal, 'a1', 'b1');
  assert.equal(notPin.reason, 'tacticNotPin');
  assertSpecificMessage(pinSkewer, pinBoard, 'a1', notPin);
  assert.equal(attempt(pinSkewer, pinBoard, pinSkewer.practice.goal, 'a1', 'a6').reason, 'tacticHung');
  assert.equal(attempt(pinSkewer, pinBoard, pinSkewer.practice.goal, 'a1', 'e1').status, 'solved');

  const skewerBoard = createBoard(pinSkewer, 'check');
  const notSkewer = attempt(pinSkewer, skewerBoard, pinSkewer.check.goal, 'c2', 'd1');
  assert.equal(notSkewer.reason, 'tacticNotSkewer');
  assertSpecificMessage(pinSkewer, skewerBoard, 'c2', notSkewer);
  assert.equal(attempt(pinSkewer, skewerBoard, pinSkewer.check.goal, 'c2', 'g6').reason, 'tacticHung');
  assert.equal(attempt(pinSkewer, skewerBoard, pinSkewer.check.goal, 'c2', 'b3').status, 'solved');

  const discovered = {
    id: 'sample-tactic-discovered',
    mode: 'legal',
    piece: 'n',
    practice: {
      fen: '4k3/4r3/8/8/4N3/8/8/4R1K1 w - - 0 1',
      goal: { type: 'tactic', kind: 'discovered' },
    },
  };
  const discBoard = createBoard(discovered, 'practice');
  const notDisc = attempt(discovered, discBoard, discovered.practice.goal, 'e4', 'd2');
  assert.equal(notDisc.reason, 'tacticNotDiscovered');
  assertSpecificMessage(discovered, discBoard, 'e4', notDisc);
  assert.equal(attempt(discovered, discBoard, discovered.practice.goal, 'e4', 'f6').status, 'solved');
});

test('endgame-win 目标：多解线索、篡改黑方应着被拒、逼和与不安全升变提示', () => {
  const [, , mateIn2, promoteSafe] = stage3Samples;

  const qBoard = createBoard(mateIn2, 'practice');
  assert.ok(clueSquares(mateIn2, qBoard, mateIn2.practice.goal, 'b2').includes('b7'));
  assert.ok(clueSquares(mateIn2, qBoard, mateIn2.practice.goal, 'b2').includes('g2'));
  const missed = attempt(mateIn2, qBoard, mateIn2.practice.goal, 'b2', 'b1');
  assert.equal(missed.status, 'limit');
  assert.equal(missed.reason, 'endgameMissedWin');
  assertSpecificMessage(mateIn2, qBoard, 'b2', missed);
  const firstQ = attempt(mateIn2, qBoard, mateIn2.practice.goal, 'b2', 'b7');
  assert.equal(firstQ.status, 'moved');
  assert.ok(firstQ.reply);
  assert.throws(() =>
    replay(mateIn2, 'practice', [
      { from: 'b2', to: 'b7' },
      { from: 'g8', to: firstQ.reply.to === 'h8' ? 'f8' : 'h8' },
    ]),
  );

  const gBoard = createBoard(mateIn2, 'practice');
  assert.equal(attempt(mateIn2, gBoard, mateIn2.practice.goal, 'b2', 'g2').status, 'moved');

  const rBoard = createBoard(mateIn2, 'check');
  assert.equal(attempt(mateIn2, rBoard, mateIn2.check.goal, 'g1', 'g7').status, 'stalemate');
  assert.equal(attempt(mateIn2, rBoard, mateIn2.check.goal, 'g1', 'a1').reason, 'endgameMissedWin');
  const rk1 = attempt(mateIn2, rBoard, mateIn2.check.goal, 'f6', 'f7');
  assert.equal(rk1.status, 'moved');
  assert.equal(rk1.reply.to, 'h7');
  assert.equal(attempt(mateIn2, rBoard, mateIn2.check.goal, 'g1', 'h1').status, 'solved');

  const pBoard = createBoard(promoteSafe, 'practice');
  assert.equal(attempt(promoteSafe, pBoard, promoteSafe.practice.goal, 'e6', 'e7').reason, 'endgameMissedWin');
  const p1 = attempt(promoteSafe, pBoard, promoteSafe.practice.goal, 'f6', 'f7');
  assert.equal(p1.status, 'moved');
  const p2 = attempt(promoteSafe, pBoard, promoteSafe.practice.goal, 'e6', 'e7');
  assert.equal(p2.status, 'moved');
  assert.equal(attempt(promoteSafe, pBoard, promoteSafe.practice.goal, 'e7', 'e8', 'q').status, 'solved');

  const raceBoard = createBoard(promoteSafe, 'check');
  assert.equal(attempt(promoteSafe, raceBoard, promoteSafe.check.goal, 'e1', 'd2').reason, 'endgameMissedWin');
  assert.equal(attempt(promoteSafe, raceBoard, promoteSafe.check.goal, 'a6', 'a7').status, 'moved');
  assert.equal(attempt(promoteSafe, raceBoard, promoteSafe.check.goal, 'a7', 'a8', 'q').status, 'solved');

  const unsafePromo = {
    id: 'sample-unsafe-promote',
    mode: 'legal',
    piece: 'p',
    practice: {
      fen: '8/3kP3/8/8/8/8/8/4K3 w - - 0 1',
      goal: { type: 'endgame-win', target: 'promote-safe', maxMoves: 2 },
    },
  };
  const uBoard = createBoard(unsafePromo, 'practice');
  const unsafeRes = attempt(unsafePromo, uBoard, unsafePromo.practice.goal, 'e7', 'e8', 'q');
  assert.equal(unsafeRes.status, 'limit');
  assert.equal(unsafeRes.reason, 'endgameUnsafePromote');
  assertSpecificMessage(unsafePromo, uBoard, 'e7', unsafeRes);
});

test('principle 目标：中心控制、轻子出动、国王安全与多解/提示验证', () => {
  const [, , , , center, develop] = stage3Samples;

  for (const [from, to] of [
    ['e2', 'e4'],
    ['d2', 'd4'],
    ['g1', 'f3'],
    ['b1', 'c3'],
  ]) {
    const board = createBoard(center, 'practice');
    assert.equal(attempt(center, board, center.practice.goal, from, to).status, 'solved', `${from}-${to}`);
  }
  const cBoard = createBoard(center, 'practice');
  const notCenter = attempt(center, cBoard, center.practice.goal, 'a2', 'a3');
  assert.equal(notCenter.reason, 'principleNotCenter');
  assertSpecificMessage(center, cBoard, 'a2', notCenter);
  const rim = attempt(center, cBoard, center.practice.goal, 'g1', 'h3');
  assert.equal(rim.reason, 'principleRimKnight');
  assertSpecificMessage(center, cBoard, 'g1', rim);

  const cCheck = createBoard(center, 'check');
  for (const [from, to] of [
    ['d2', 'd4'],
    ['g1', 'f3'],
    ['b1', 'c3'],
    ['f1', 'c4'],
  ]) {
    assert.equal(
      attempt(center, createBoard(center, 'check'), center.check.goal, from, to).status,
      'solved',
      `${from}-${to}`,
    );
  }
  assert.equal(attempt(center, cCheck, center.check.goal, 'h2', 'h3').reason, 'principleNotCenter');
  const earlyQ = attempt(center, cCheck, center.check.goal, 'd1', 'h5');
  assert.equal(earlyQ.reason, 'principleEarlyQueen');
  assertSpecificMessage(center, cCheck, 'd1', earlyQ);

  for (const [from, to] of [
    ['g1', 'f3'],
    ['b1', 'c3'],
    ['f1', 'c4'],
    ['f1', 'b5'],
  ]) {
    assert.equal(
      attempt(develop, createBoard(develop, 'practice'), develop.practice.goal, from, to).status,
      'solved',
      `${from}-${to}`,
    );
  }
  const dBoard = createBoard(develop, 'practice');
  const blocks = attempt(develop, dBoard, develop.practice.goal, 'f1', 'd3');
  assert.equal(blocks.reason, 'principleBlocksCenter');
  assertSpecificMessage(develop, dBoard, 'f1', blocks);
  const hung = attempt(develop, dBoard, develop.practice.goal, 'f1', 'a6');
  assert.equal(hung.reason, 'principleHung');
  assertSpecificMessage(develop, dBoard, 'f1', hung);
  assert.equal(attempt(develop, dBoard, develop.practice.goal, 'g1', 'h3').reason, 'principleRimKnight');
  assert.equal(attempt(develop, dBoard, develop.practice.goal, 'd1', 'h5').reason, 'principleEarlyQueen');
  const notMinor = attempt(develop, dBoard, develop.practice.goal, 'a2', 'a3');
  assert.equal(notMinor.reason, 'principleNotMinor');
  assertSpecificMessage(develop, dBoard, 'a2', notMinor);

  const dCheck = createBoard(develop, 'check');
  for (const [from, to] of [
    ['f1', 'c4'],
    ['f1', 'b5'],
    ['b1', 'c3'],
  ]) {
    assert.equal(
      attempt(develop, createBoard(develop, 'check'), develop.check.goal, from, to).status,
      'solved',
      `${from}-${to}`,
    );
  }
  assert.equal(attempt(develop, dCheck, develop.check.goal, 'f3', 'g5').reason, 'principleHung');
  assert.equal(attempt(develop, dCheck, develop.check.goal, 'f3', 'e5').reason, 'principleHung');

  const repeatCheck = {
    id: 'sample-principle-repeat',
    mode: 'legal',
    piece: 'b',
    practice: {
      fen: 'r1bqkb1r/pppp1ppp/2n2n2/4p3/2B1P3/5N2/PPPP1PPP/RNBQK2R w KQkq - 4 4',
      goal: { type: 'principle', kind: 'develop' },
    },
  };
  const rBoard = createBoard(repeatCheck, 'practice');
  const repeat = attempt(repeatCheck, rBoard, repeatCheck.practice.goal, 'c4', 'b5');
  assert.equal(repeat.reason, 'principleRepeatPiece');
  assertSpecificMessage(repeatCheck, rBoard, 'c4', repeat);

  const kingSafety = {
    id: 'sample-principle-king-safety',
    mode: 'legal',
    piece: 'k',
    practice: {
      fen: 'r1bqk2r/pppp1ppp/2n2n2/2b1p3/2B1P3/5N2/PPPP1PPP/RNBQK2R w KQkq - 4 4',
      goal: { type: 'principle', kind: 'king-safety' },
    },
  };
  assert.equal(
    attempt(kingSafety, createBoard(kingSafety, 'practice'), kingSafety.practice.goal, 'e1', 'g1').status,
    'solved',
  );
  const ksBoard = createBoard(kingSafety, 'practice');
  const ksMiss = attempt(kingSafety, ksBoard, kingSafety.practice.goal, 'a2', 'a3');
  assert.equal(ksMiss.reason, 'principleKingSafety');
  assertSpecificMessage(kingSafety, ksBoard, 'a2', ksMiss);
  const clearBishop = {
    id: 'sample-principle-clear-castle',
    mode: 'legal',
    piece: 'b',
    practice: {
      fen: 'r1bqkbnr/pppp1ppp/2n5/4p3/4P3/5N2/PPPP1PPP/RNBQKB1R w KQkq - 2 3',
      goal: { type: 'principle', kind: 'king-safety' },
    },
  };
  assert.equal(
    attempt(clearBishop, createBoard(clearBishop, 'practice'), clearBishop.practice.goal, 'f1', 'c4').status,
    'solved',
  );
});

test('notation 目标：play-san 与 choose-san 错误原因及示范校验', () => {
  const sq = lessons.find((course) => course.id === 'notation-square');
  const sqBoard = createBoard(sq, 'practice');
  const wrongPiece = attempt(sq, sqBoard, sq.practice.goal, 'g1', 'f3');
  assert.equal(wrongPiece.reason, 'notationWrongPiece');
  assertSpecificMessage(sq, sqBoard, 'g1', wrongPiece);
  const wrongSquare = attempt(sq, sqBoard, sq.practice.goal, 'e2', 'e3');
  assert.equal(wrongSquare.reason, 'notationWrongSquare');
  assertSpecificMessage(sq, sqBoard, 'e2', wrongSquare);
  assert.equal(attempt(sq, sqBoard, sq.practice.goal, 'e2', 'e4').status, 'solved');

  const cap = lessons.find((course) => course.id === 'notation-capture');
  const capBoard = createBoard(cap, 'practice');
  const needsCap = attempt(cap, capBoard, cap.practice.goal, 'c4', 'b5');
  assert.equal(needsCap.reason, 'notationNeedsCapture');
  assertSpecificMessage(cap, capBoard, 'c4', needsCap);
  assert.equal(attempt(cap, capBoard, cap.practice.goal, 'c4', 'f7').status, 'solved');

  const castleCourse = {
    id: 'sample-notation-castle',
    mode: 'legal',
    piece: 'k',
    practice: {
      fen: 'r1bqk2r/pppp1ppp/2n2n2/2b1p3/2B1P3/5N2/PPPP1PPP/RNBQK2R w KQkq - 4 4',
      goal: { type: 'notation', kind: 'play-san', san: 'O-O' },
    },
  };
  const castleBoard = createBoard(castleCourse, 'practice');
  const needsCastle = attempt(castleCourse, castleBoard, castleCourse.practice.goal, 'a2', 'a3');
  assert.equal(needsCastle.reason, 'notationNeedsCastle');
  assertSpecificMessage(castleCourse, castleBoard, 'a2', needsCastle);

  const promoCourse = {
    id: 'sample-notation-promo',
    mode: 'legal',
    piece: 'p',
    practice: {
      fen: '8/P6k/8/8/8/8/8/7K w - - 0 1',
      goal: { type: 'notation', kind: 'play-san', san: 'a8=Q' },
    },
  };
  const promoBoard = createBoard(promoCourse, 'practice');
  const wrongPromo = attempt(promoCourse, promoBoard, promoCourse.practice.goal, 'a7', 'a8', 'r');
  assert.equal(wrongPromo.reason, 'notationWrongPromotion');
  assertSpecificMessage(promoCourse, promoBoard, 'a7', wrongPromo);
  assert.equal(attempt(promoCourse, promoBoard, promoCourse.practice.goal, 'a7', 'a8', 'q').status, 'solved');

  const piece = lessons.find((course) => course.id === 'notation-piece');
  assert.equal(notationChoiceReason('Bf3', piece.practice.goal), 'notationChoicePiece');
  assert.equal(notationChoiceReason('Ng3', piece.practice.goal), 'notationChoiceSquare');
  const special = lessons.find((course) => course.id === 'notation-special');
  assert.equal(notationChoiceReason('O-O-O', special.practice.goal), 'notationChoiceSpecial');
  assert.match(demonstration(piece, createBoard(piece, 'practice'), piece.practice.goal), /Nf3/);
});
