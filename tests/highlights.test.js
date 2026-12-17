import { test } from 'node:test';
import assert from 'node:assert/strict';
import { RulesGame } from '../src/rules.js';
import { gameHighlights } from '../src/review.js';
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
