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
