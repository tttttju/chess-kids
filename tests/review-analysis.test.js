import { test } from 'node:test';
import assert from 'node:assert/strict';
import { RulesGame } from '../src/rules.js';
import { analyzeReview } from '../src/review-analysis.js';

const play = (moves, initialFen) => {
  const game = new RulesGame(initialFen);
  for (const move of moves) game.move(move.from, move.to, move.promotion);
  return game;
};

const analysis = (score, bestMove = null, completedDepth = 3) => ({
  bestMove,
  score,
  completedDepth,
  nodes: 100,
  aborted: false,
  failed: false,
  terminal: null,
  mateIn: null,
  matedIn: null,
});

// White queen goes to f7 and can be taken by the black king.
const HANGING_QUEEN = [
  { from: 'e2', to: 'e4' },
  { from: 'e7', to: 'e5' },
  { from: 'd1', to: 'h5' },
  { from: 'b8', to: 'c6' },
  { from: 'h5', to: 'f7' },
];

test('只分析候选局面，明显损失生成一条电脑建议', async () => {
  const game = play(HANGING_QUEEN);
  const before = play(HANGING_QUEEN.slice(0, 4));
  const calls = [];
  const result = await analyzeReview({
    game,
    playerColor: 'w',
    facts: [],
    analyze: async (fen) => {
      calls.push(fen);
      return fen === before.fen ? analysis(100, { from: 'h5', to: 'f3' }) : analysis(300);
    },
  });
  assert.equal(calls.length, 2);
  assert.equal(calls[0], before.fen);
  assert.equal(result.cancelled, false);
  assert.equal(result.analysis.length, 1);
  const [item] = result.analysis;
  assert.equal(item.kind, 'material-loss');
  assert.deepEqual(item.played, { from: 'h5', to: 'f7' });
  assert.deepEqual(item.suggested, { from: 'h5', to: 'f3' });
  assert.equal(item.loss, 400);
  assert.equal(item.completedDepth, 3);
});

test('低于阈值、相同走法、非法建议和过浅深度都不展示', async () => {
  const game = play(HANGING_QUEEN);
  const before = play(HANGING_QUEEN.slice(0, 4));
  const run = (beforeAnalysis, threshold = 250) =>
    analyzeReview({
      game,
      playerColor: 'w',
      facts: [],
      threshold,
      analyze: async (fen) => (fen === before.fen ? beforeAnalysis : analysis(300)),
    });

  assert.equal((await run(analysis(100, { from: 'h5', to: 'f3' }), 500)).analysis.length, 0);
  assert.equal((await run(analysis(100, { from: 'h5', to: 'f7' }))).analysis.length, 0);
  assert.equal((await run(analysis(100, { from: 'h5', to: 'h8' }))).analysis.length, 0);
  assert.equal((await run(analysis(100, { from: 'h5', to: 'f3' }, 1))).analysis.length, 0);
});

test('与规则事实相同的局面不重复分析', async () => {
  const game = play(HANGING_QUEEN);
  const before = play(HANGING_QUEEN.slice(0, 4));
  let calls = 0;
  const result = await analyzeReview({
    game,
    playerColor: 'w',
    facts: [{ kind: 'missed-mate', fen: before.fen, from: 'h5', to: 'f7' }],
    analyze: async () => {
      calls++;
      return analysis(100);
    },
  });
  assert.equal(calls, 0);
  assert.deepEqual(result.analysis, []);
});

test('黑方视角的评分换算一致', async () => {
  const game = play([
    { from: 'e2', to: 'e4' },
    { from: 'e7', to: 'e5' },
    { from: 'g1', to: 'f3' },
    { from: 'd8', to: 'h4' },
  ]);
  const before = play([
    { from: 'e2', to: 'e4' },
    { from: 'e7', to: 'e5' },
    { from: 'g1', to: 'f3' },
  ]);
  const result = await analyzeReview({
    game,
    playerColor: 'b',
    facts: [],
    analyze: async (fen) => (fen === before.fen ? analysis(100, { from: 'd8', to: 'f6' }) : analysis(300)),
  });
  assert.equal(result.analysis.length, 1);
  assert.equal(result.analysis[0].loss, 400);
});

test('规则可复核的错过将死优先于普通子力建议', async () => {
  const fen = '6k1/5ppp/8/8/8/8/8/R6K w - - 0 1';
  const game = new RulesGame(fen);
  game.move('a1', 'a2');
  game.move('g8', 'f8');
  const result = await analyzeReview({
    game,
    playerColor: 'w',
    facts: [],
    analyze: async () => analysis(1000, { from: 'a1', to: 'a8' }),
  });
  assert.equal(result.analysis.length, 1);
  assert.equal(result.analysis[0].kind, 'missed-mate');
  assert.deepEqual(result.analysis[0].suggested, { from: 'a1', to: 'a8' });
});

test('取消后返回已完成结果，不再请求后续分析', async () => {
  const game = play(HANGING_QUEEN);
  let current = true;
  let calls = 0;
  const result = await analyzeReview({
    game,
    playerColor: 'w',
    facts: [],
    isCurrent: () => current,
    analyze: async () => {
      calls++;
      current = false;
      return analysis(100, { from: 'h5', to: 'f3' });
    },
  });
  assert.equal(calls, 1);
  assert.equal(result.cancelled, true);
  assert.deepEqual(result.analysis, []);
});

test('好棋判定：关键战术步与引擎首选一致时免去 after 分析，且排在首位', async () => {
  const scotch = [
    { from: 'e2', to: 'e4' },
    { from: 'e7', to: 'e5' },
    { from: 'g1', to: 'f3' },
    { from: 'b8', to: 'c6' },
    { from: 'd2', to: 'd4' },
    { from: 'e5', to: 'd4' },
    { from: 'f3', to: 'd4' },
  ];
  const beforeRecapture = play(scotch.slice(0, 6));
  const game = play(scotch);
  const calls = [];
  const result = await analyzeReview({
    game,
    playerColor: 'w',
    facts: [],
    analyze: async (fen) => {
      calls.push(fen);
      if (fen === beforeRecapture.fen) return analysis(45, { from: 'f3', to: 'd4' }, 14);
      return analysis(0, null, 14);
    },
  });
  assert.equal(calls.length, 1);
  assert.equal(result.analysis.length, 1);
  assert.equal(result.analysis[0].grade, 'good');
  assert.equal(result.analysis[0].kind, 'good-move');
  assert.deepEqual(result.analysis[0].played, { from: 'f3', to: 'd4' });
  assert.equal(result.analysis[0].loss, 0);
});

test('好棋判定：接近首选（loss <= 35）通过；大劣局面、单一合法着法与普通静着不误判为好棋', async () => {
  const scotch = [
    { from: 'e2', to: 'e4' },
    { from: 'e7', to: 'e5' },
    { from: 'g1', to: 'f3' },
    { from: 'b8', to: 'c6' },
    { from: 'd2', to: 'd4' },
    { from: 'e5', to: 'd4' },
    { from: 'f3', to: 'd4' },
  ];
  const beforeRecapture = play(scotch.slice(0, 6));
  const afterRecapture = play(scotch);

  // Near-best (loss = 30 <= 35) qualifies as good.
  const nearBest = await analyzeReview({
    game: afterRecapture,
    playerColor: 'w',
    facts: [],
    analyze: async (fen) =>
      fen === beforeRecapture.fen ? analysis(60, { from: 'd1', to: 'd4' }, 14) : analysis(-30, null, 14),
  });
  assert.equal(nearBest.analysis.length, 1);
  assert.equal(nearBest.analysis[0].grade, 'good');
  assert.equal(nearBest.analysis[0].loss, 30);

  // Losing position (score < -150) does not earn a good-move stamp.
  const losing = await analyzeReview({
    game: afterRecapture,
    playerColor: 'w',
    facts: [],
    analyze: async () => analysis(-220, { from: 'f3', to: 'd4' }, 14),
  });
  assert.equal(losing.analysis.length, 0);

  // Ordinary quiet opening move (e2-e4) is never flagged as a tactical good candidate.
  let quietCalls = 0;
  const quiet = await analyzeReview({
    game: play([{ from: 'e2', to: 'e4' }]),
    playerColor: 'w',
    facts: [],
    analyze: async () => {
      quietCalls++;
      return analysis(30, { from: 'e2', to: 'e4' }, 14);
    },
  });
  assert.equal(quietCalls, 0);
  assert.equal(quiet.analysis.length, 0);

  // Single legal move (only escape from check) is never praised as good.
  const singleFen = '6k1/5ppp/8/8/8/8/5PPP/6Kr w - - 0 1';
  const single = new RulesGame(singleFen);
  assert.equal(single.allMoves().length, 1);
  single.move('g1', 'h1');
  let singleCalls = 0;
  const singleRes = await analyzeReview({
    game: single,
    playerColor: 'w',
    facts: [],
    analyze: async () => {
      singleCalls++;
      return analysis(0, { from: 'g1', to: 'h1' }, 14);
    },
  });
  assert.equal(singleCalls, 0);
  assert.equal(singleRes.analysis.length, 0);
});

test('好棋判定：走后将死对手（after.terminal === checkmate）同样计为好棋', async () => {
  const fen = '6k1/5ppp/8/8/8/8/8/R6K w - - 0 1';
  const before = new RulesGame(fen);
  const game = new RulesGame(fen);
  game.move('a1', 'a8');
  const result = await analyzeReview({
    game,
    playerColor: 'w',
    facts: [],
    analyze: async (targetFen) => {
      if (targetFen === before.fen) return analysis(1000, { from: 'h1', to: 'g1' }, 14);
      return { ...analysis(0, null, 14), terminal: 'checkmate' };
    },
  });
  assert.equal(result.analysis.length, 1);
  assert.equal(result.analysis[0].grade, 'good');
  assert.equal(result.analysis[0].loss, 0);
});

test('可以更好判定：120–249 分计为 inaccuracy；走前大劣（< -600）不报 inaccuracy；错过白吃可入候选', async () => {
  // White plays e2-e3 instead of capturing the undefended black rook on d8.
  const fen = '3r3k/8/8/8/8/8/4P3/3Q3K w - - 0 1';
  const before = new RulesGame(fen);
  const game = new RulesGame(fen);
  game.move('e2', 'e3');

  const inacc = await analyzeReview({
    game,
    playerColor: 'w',
    facts: [],
    analyze: async (targetFen) =>
      targetFen === before.fen ? analysis(150, { from: 'd1', to: 'd8' }, 14) : analysis(10, null, 14),
  });
  assert.equal(inacc.analysis.length, 1);
  assert.equal(inacc.analysis[0].grade, 'inaccuracy');
  assert.equal(inacc.analysis[0].loss, 160);

  // Already hopelessly lost (before.score < -600): skip inaccuracy noise.
  const lostAlready = await analyzeReview({
    game,
    playerColor: 'w',
    facts: [],
    analyze: async (targetFen) =>
      targetFen === before.fen ? analysis(-650, { from: 'd1', to: 'd8' }, 14) : analysis(810, null, 14),
  });
  assert.equal(lostAlready.analysis.length, 0);
});

test('三档组合上限为 3 条（最多 1 好棋 + 2 改进项），好棋排首位、blunder 优先于 inaccuracy', async () => {
  // 1) Good capture: Qxd8+ (free rook, Q).
  // 2) Inaccuracy: e4-e5 (misses free d5 pawn, P).
  // 3) Blunder: Bc1-h6 (hangs bishop to Kxh6, B).
  const start = '3r2k1/5p2/8/Q2p4/4P3/8/5PPP/2B4K w - - 0 1';
  const game = new RulesGame(start);
  const goodBefore = game.fen;
  game.move('a5', 'd8');
  game.move('g8', 'g7');
  const inaccBefore = game.fen;
  game.move('e4', 'e5');
  const inaccAfter = game.fen;
  game.move('g7', 'g6');
  const blunderBefore = game.fen;
  game.move('c1', 'h6');
  const blunderAfter = game.fen;

  const table = new Map([
    [goodBefore, analysis(800, { from: 'a5', to: 'd8' }, 14)],
    [inaccBefore, analysis(760, { from: 'e4', to: 'd5' }, 14)],
    [inaccAfter, analysis(-590, null, 14)],
    [blunderBefore, analysis(740, { from: 'd8', to: 'd5' }, 14)],
    [blunderAfter, analysis(-420, null, 14)],
  ]);

  const res = await analyzeReview({
    game,
    playerColor: 'w',
    facts: [],
    analyze: async (targetFen) => table.get(targetFen) || analysis(0, null, 14),
  });
  assert.deepEqual(
    res.analysis.map((item) => item.grade),
    ['good', 'blunder', 'inaccuracy'],
  );
  assert.equal(res.analysis.length, 3);
  assert.equal(res.analysis[1].loss, 320);
  assert.equal(res.analysis[2].loss, 170);
});
