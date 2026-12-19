import { test } from 'node:test';
import assert from 'node:assert/strict';
import { RulesGame } from '../src/rules.js';
import { gameHighlights, reviewFacts } from '../src/review.js';
import { PracticeGame } from '../src/practice.js';
import { loadPracticeHistory, savePracticeResult } from '../src/storage.js';

const memory = () => {
  const map = new Map();
  return {
    map,
    getItem: (key) => map.get(key) ?? null,
    setItem: (key, value) => map.set(key, value),
    removeItem: (key) => map.delete(key),
  };
};

const play = (fen, moves) => {
  const game = new RulesGame(fen);
  for (const [from, to, promotion] of moves) game.move(from, to, promotion);
  return game;
};

test('亮点只统计玩家自己做到的事实并能从棋谱复现', () => {
  const capture = play('4k3/8/8/3p4/4P3/8/8/4K3 w - - 0 1', [['e4', 'd5']]);
  assert.deepEqual(gameHighlights(capture, 'w'), [{ kind: 'won-piece', count: 1 }]);
  assert.deepEqual(gameHighlights(capture, 'b'), []);

  const castled = play('r3k2r/8/8/8/8/8/8/R3K2R w KQkq - 0 1', [['e1', 'g1']]);
  assert.deepEqual(gameHighlights(castled, 'w'), [{ kind: 'castled', count: 1 }]);

  const escaped = play('4k3/8/8/8/8/8/4r3/4K3 w - - 0 1', [['e1', 'e2']]);
  assert.deepEqual(gameHighlights(escaped, 'w'), [
    { kind: 'responded-check', count: 1 },
    { kind: 'won-piece', count: 1 },
  ]);

  const checking = play('4k3/8/8/8/8/8/4R3/4K3 w - - 0 1', [['e2', 'e7']]);
  assert.deepEqual(gameHighlights(checking, 'w'), [{ kind: 'gave-check', count: 1 }]);
});

test('没有亮点的对局返回空列表', () => {
  const quiet = play('4k3/8/8/8/8/8/8/4K3 w - - 0 1', [['e1', 'd1']]);
  assert.deepEqual(gameHighlights(quiet, 'w'), []);
});

test('吃子保护按走子后的合法反吃判定，X 射线让开不再误判', () => {
  // 1.h3 Qxa8: the black queen stood on a4 blocking the a1 rook's guard of a8,
  // so the rook recaptures once the file opens — an even trade, not a lost piece.
  const xray = play('R7/4k3/8/8/q7/8/7P/R3K3 w - - 0 1', [
    ['h2', 'h3'],
    ['a4', 'a8'],
  ]);
  assert.deepEqual(gameHighlights(xray, 'w'), []);
  assert.equal(
    reviewFacts(xray, 'w').some((fact) => fact.kind === 'lost-piece'),
    false,
    '等价交换不应被夸为白丢棋子',
  );

  // 1.Qxa8: the white queen herself blocked the a1 rook's recapture before moving;
  // counting her capture as winning a piece was wrong.
  const mirrored = play('r3k3/8/8/8/Q7/8/6K1/r7 w - - 0 1', [['a4', 'a8']]);
  assert.deepEqual(gameHighlights(mirrored, 'w'), [{ kind: 'gave-check', count: 1 }]);
});

test('唯一保护子被绝对牵制时正确记为吃到无保护棋子', () => {
  // The b8 rook is pinned to the a8 king by the e8 rook, so it cannot recapture
  // on b6 after Bxb6 — the knight really was hanging.
  const pinned = play('k1r4R/B7/1n6/8/8/8/8/6K1 w - - 0 1', [['a7', 'b6']]);
  assert.deepEqual(gameHighlights(pinned, 'w'), [{ kind: 'won-piece', count: 1 }]);
});

test('吃过路兵与普通无保护吃子的口径保持不变', () => {
  // En passant never counts as winning material, even though the captured pawn
  // square is judged without a reply on the destination square.
  const enPassant = play('4k3/3p4/4P3/8/8/8/7P/4K3 w - - 0 1', [
    ['h2', 'h3'],
    ['d7', 'd5'],
    ['e5', 'd6'],
  ]);
  assert.deepEqual(gameHighlights(enPassant, 'w'), []);

  const hanging = play('4k3/8/8/3p4/4P3/8/8/4K3 w - - 0 1', [['e4', 'd5']]);
  assert.deepEqual(gameHighlights(hanging, 'w'), [{ kind: 'won-piece', count: 1 }]);
});

test('练习结束记录亮点，玩家的好棋立即标记为事件', async () => {
  const storage = memory();
  let resolveReply = null;
  const engine = {
    request: () =>
      new Promise((resolve) => {
        resolveReply = resolve;
      }),
    cancel() {},
  };
  const app = new PracticeGame(storage, engine);
  app.start({ side: 'w', assistance: 'solo', level: 3 });
  app.tap('d2');
  app.tap('d4');
  assert.equal(app.lastEvent, 'practice-moved');
  resolveReply({ from: 'e7', to: 'e5' });
  await app.engineTurn;
  app.tap('d4');
  app.tap('e5');
  assert.equal(app.lastEvent, 'practice-won-piece');
  app.endPractice();
  assert.deepEqual(app.highlights, [{ kind: 'won-piece', count: 1 }]);
  const loaded = loadPracticeHistory(storage).games[0];
  assert.deepEqual(loaded.highlights, [{ kind: 'won-piece', count: 1 }]);
});

test('历史记录保留合法亮点，丢弃损坏亮点但保留对局', () => {
  const storage = memory();
  const record = {
    id: 'game-1',
    endedAt: new Date().toISOString(),
    settings: { side: 'w', assistance: 'learn', level: 1 },
    result: { winner: null, reason: 'early' },
    moves: [],
    review: [],
    highlights: [{ kind: 'gave-check', count: 2 }],
  };
  assert.equal(savePracticeResult(storage, record), true);
  assert.deepEqual(loadPracticeHistory(storage).games[0].highlights, [{ kind: 'gave-check', count: 2 }]);
  const bad = { ...record, id: 'game-2', highlights: [{ kind: 'bad', count: 1 }] };
  assert.equal(savePracticeResult(storage, bad), false);
  storage.setItem(
    'chess-kids-practice-history-v1',
    JSON.stringify({ version: 1, games: [{ ...record, highlights: [{ kind: 'bad', count: 1 }] }] }),
  );
  const loaded = loadPracticeHistory(storage).games[0];
  assert.equal(loaded.id, 'game-1');
  assert.deepEqual(loaded.highlights, []);
});
