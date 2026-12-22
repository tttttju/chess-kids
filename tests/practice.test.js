import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Chess } from 'chess.js';
import { RulesGame } from '../src/rules.js';
import { PracticeGame, losesMaterial, reviewFacts } from '../src/practice.js';
import { loadPracticeHistory } from '../src/storage.js';
import { LearningSession } from '../src/session.js';

const GAME_KEY = 'chess-kids-game-v1';
const PREFERENCE_KEY = 'chess-kids-preferences-v1';

const memory = () => {
  const map = new Map();
  return {
    map,
    getItem: (key) => map.get(key) ?? null,
    setItem: (key, value) => map.set(key, value),
    removeItem: (key) => map.delete(key),
  };
};

class FakeEngine {
  constructor() {
    this.requests = [];
  }
  request(fen, level) {
    const entry = { fen, level, resolve: null, reject: null };
    entry.promise = new Promise((resolve, reject) => {
      entry.resolve = resolve;
      entry.reject = reject;
    });
    this.requests.push(entry);
    return entry.promise;
  }
  cancel() {
    /* a terminated worker may still deliver a late message */
  }
}

class AnalysisEngine extends FakeEngine {
  constructor(results) {
    super();
    this.results = results;
    this.analyzeCalls = [];
    this.resolvers = [];
  }
  analyze(fen) {
    this.analyzeCalls.push(fen);
    return new Promise((resolve) => {
      this.resolvers.push(() => resolve(this.results.shift()));
    });
  }
  resolveNext() {
    this.resolvers.shift()?.();
  }
}

const flush = () => new Promise((resolve) => setTimeout(resolve, 0));
const analysisResult = (score, bestMove = null) => ({
  bestMove,
  score,
  completedDepth: 3,
  nodes: 100,
  aborted: false,
  failed: false,
  terminal: null,
  mateIn: null,
  matedIn: null,
});
const HANGING_QUEEN = [
  { from: 'e2', to: 'e4' },
  { from: 'e7', to: 'e5' },
  { from: 'd1', to: 'h5' },
  { from: 'b8', to: 'c6' },
  { from: 'h5', to: 'f7' },
];

const seed = (storage, settings, moves) => storage.setItem(GAME_KEY, JSON.stringify({ version: 1, settings, moves }));

const begin = ({
  storage = memory(),
  engine = new FakeEngine(),
  settings = { side: 'w', assistance: 'learn', level: 1 },
} = {}) => {
  const app = new PracticeGame(storage, engine);
  app.start(settings);
  return { app, engine, storage };
};

const reply = async (engine, move, app) => {
  engine.requests.at(-1).resolve(move);
  await app.engineTurn;
};

test('玩家走一步后电脑回应，双方走步都会保存', async () => {
  const { app, engine, storage } = begin();
  assert.equal(app.playerTurn, true);
  assert.equal(app.tap('e2').status, 'select');
  assert.equal(app.tap('e4').status, 'moved');
  assert.equal(engine.requests.length, 1);
  assert.equal(engine.requests[0].fen, app.board.fen);
  assert.equal(app.thinking, true);
  await reply(engine, { from: 'e7', to: 'e5' }, app);
  assert.equal(app.thinking, false);
  assert.equal(app.board.pieceAt('e5').type, 'p');
  assert.equal(app.moves.length, 2);
  const saved = JSON.parse(storage.getItem(GAME_KEY));
  assert.deepEqual(saved.moves, app.moves);
  assert.deepEqual(saved.settings, { side: 'w', assistance: 'learn', level: 1 });
});

test('不是自己的回合不能走；引擎返回非法走法时局面不变并提示重试', async () => {
  const { app, engine } = begin();
  app.tap('e2');
  app.tap('e4');
  assert.equal(app.tap('e7').status, 'wait');
  assert.equal(app.game.turn, 'b');
  await reply(engine, { from: 'e7', to: 'e4' }, app);
  assert.equal(app.engineFailed, true);
  assert.equal(app.moves.length, 1);
  assert.equal(app.board.pieceAt('e5'), null);
  assert.match(app.feedback, /没有走出合法的棋/);
  app.retryEngine();
  assert.equal(engine.requests.length, 2);
});

test('悔棋撤销电脑回应和自己的走步，恢复后可以重新走', async () => {
  const { app, engine } = begin();
  app.tap('e2');
  app.tap('e4');
  await reply(engine, { from: 'e7', to: 'e5' }, app);
  assert.equal(app.undo().status, 'undone');
  assert.equal(app.moves.length, 0);
  assert.equal(app.game.turn, 'w');
  assert.equal(app.board.pieceAt('e4'), null);
  assert.equal(app.undoRemaining, Infinity);
});

test('悔棋次数按辅助档位限制并随对局保存：自己试 3 次，小棋手不能悔棋', async () => {
  const first = begin({ settings: { side: 'w', assistance: 'try', level: 2 } });
  first.app.tap('e2');
  first.app.tap('e4');
  await reply(first.engine, { from: 'e7', to: 'e5' }, first.app);
  first.app.tap('g1');
  first.app.tap('f3');
  await reply(first.engine, { from: 'b8', to: 'c6' }, first.app);
  assert.equal(first.app.undo().status, 'undone');
  assert.equal(first.app.undoRemaining, 2);
  assert.equal(first.app.moves.length, 2);

  const restored = new PracticeGame(first.storage, new FakeEngine());
  assert.equal(restored.undoRemaining, 2);
  assert.equal(restored.moves.length, 2);
  for (const remaining of [1, 0]) {
    restored.tap('g1');
    restored.tap('f3');
    await reply(restored.engine, { from: 'b8', to: 'c6' }, restored);
    assert.equal(restored.undo().status, 'undone');
    assert.equal(restored.undoRemaining, remaining);
  }
  assert.equal(restored.canUndo, false);
  assert.equal(restored.undo().status, 'no-undo');

  const solo = begin({ settings: { side: 'w', assistance: 'solo', level: 3 } });
  solo.app.tap('e2');
  solo.app.tap('e4');
  assert.equal(solo.app.canUndo, false);
  assert.equal(solo.app.undo().status, 'no-undo');
  assert.equal(solo.app.moves.length, 1);
});

test('换一种方式回到设置，并按新设置重新开局', async () => {
  const { app, engine } = begin();
  app.tap('e2');
  app.tap('e4');
  app.openSetup();
  assert.equal(app.started, false);
  assert.equal(app.moves.length, 0);
  app.start({ side: 'b', assistance: 'solo', level: 3 });
  assert.equal(app.started, true);
  assert.equal(app.settings.side, 'b');
  assert.equal(app.thinking, true);
  assert.equal(engine.requests.length, 2);
  engine.requests.at(-1).resolve({ from: 'e2', to: 'e4' });
  await app.engineTurn;
  assert.equal(app.playerTurn, true);
});

test('悔棋或重开后，旧引擎结果不能污染新局', async () => {
  const { app, engine } = begin();
  app.tap('e2');
  app.tap('e4');
  app.undo();
  assert.equal(app.moves.length, 0);
  const stale = engine.requests[0];
  const turn = app.engineTurn;
  stale.resolve({ from: 'e7', to: 'e5' });
  await turn;
  assert.equal(app.moves.length, 0);
  assert.equal(app.board.pieceAt('e5'), null);
  assert.equal(app.game.turn, 'w');

  app.tap('d2');
  app.tap('d4');
  app.restart();
  const staleAfterRestart = engine.requests.at(-1);
  const settled = app.engineTurn;
  staleAfterRestart.resolve({ from: 'd7', to: 'd5' });
  await settled;
  assert.equal(app.moves.length, 0);
  assert.equal(app.board.pieceAt('d5'), null);
});

test('刷新后恢复当前对局；引擎思考中刷新会重新请求走法', async () => {
  const storage = memory();
  const first = begin({ storage });
  first.app.tap('e2');
  first.app.tap('e4');
  await reply(first.engine, { from: 'e7', to: 'e5' }, first.app);

  const second = new PracticeGame(storage, new FakeEngine());
  assert.equal(second.started, true);
  assert.equal(second.moves.length, 2);
  assert.equal(second.board.pieceAt('e5').type, 'p');
  assert.equal(second.playerTurn, true);

  const thirdEngine = new FakeEngine();
  const third = new PracticeGame(storage, thirdEngine);
  assert.equal(third.started, true);
  third.tap('g1');
  third.tap('f3');
  assert.equal(thirdEngine.requests.length, 1);
  const afterReload = new PracticeGame(storage, new FakeEngine());
  assert.equal(afterReload.thinking, true);
  assert.equal(afterReload.engine.requests.length, 1);
  assert.deepEqual(
    afterReload.moves.map((move) => `${move.from}${move.to}`),
    ['e2e4', 'e7e5', 'g1f3'],
  );
});

test('损坏或未知组合的对局记录不恢复，也不覆盖原记录', () => {
  const storage = memory();
  storage.setItem(GAME_KEY, '{broken');
  const damaged = new PracticeGame(storage, new FakeEngine());
  assert.equal(damaged.started, false);
  assert.match(damaged.storageNotice, /无法读取/);
  assert.equal(storage.getItem(GAME_KEY), '{broken');

  seed(storage, { side: 'w', assistance: 'solo', level: 1 }, [{ from: 'e2', to: 'e4' }]);
  const unknown = new PracticeGame(storage, new FakeEngine());
  assert.equal(unknown.started, false);
});

test('将死时结束对局、给出结果与规则事实，并清除进行中的记录', () => {
  const storage = memory();
  // 1.f3 e5 2.g4 Qh4#（电脑将死执白的玩家）
  seed(storage, { side: 'w', assistance: 'learn', level: 1 }, [
    { from: 'f2', to: 'f3' },
    { from: 'e7', to: 'e5' },
    { from: 'g2', to: 'g4' },
    { from: 'd8', to: 'h4' },
  ]);
  const app = new PracticeGame(storage, new FakeEngine());
  assert.equal(app.ended, true);
  assert.equal(app.result.winner, 'b');
  assert.match(app.resultText, /电脑将死了你/);
  assert.ok(Array.isArray(app.review));
  assert.equal(storage.getItem(GAME_KEY), null);
});

test('三次重复时玩家可申请和棋；最高难度电脑会主动申请', () => {
  const storage = memory();
  const moves = [
    { from: 'g1', to: 'f3' },
    { from: 'g8', to: 'f6' },
    { from: 'f3', to: 'g1' },
    { from: 'f6', to: 'g8' },
    { from: 'g1', to: 'f3' },
    { from: 'g8', to: 'f6' },
    { from: 'f3', to: 'g1' },
    { from: 'f6', to: 'g8' },
  ];
  seed(storage, { side: 'w', assistance: 'learn', level: 1 }, moves);
  const player = new PracticeGame(storage, new FakeEngine());
  assert.equal(player.claimable, true);
  assert.equal(player.claimDraw(), true);
  assert.equal(player.ended, true);
  assert.equal(player.result.reason, 'claim');
  assert.match(player.resultText, /和棋/);
  assert.equal(storage.getItem(GAME_KEY), null);

  const engineStorage = memory();
  // 第 9 步白方重走 Nf3 后同一局面第三次出现，轮到电脑。
  seed(engineStorage, { side: 'w', assistance: 'solo', level: 3 }, [...moves, { from: 'g1', to: 'f3' }]);
  const engine = new FakeEngine();
  const computer = new PracticeGame(engineStorage, engine);
  assert.equal(computer.ended, true);
  assert.equal(computer.result.reason, 'claim');
  assert.match(computer.feedback, /电脑申请和棋/);
  assert.equal(engine.requests.length, 0);
});

test('辅助档位：跟我学显示可走位置，自己试按请求显示，小棋手不提供提示', () => {
  const learn = begin().app;
  learn.tap('e2');
  assert.deepEqual(learn.guideSquares, ['e3', 'e4']);
  assert.match(learn.hint(), /观察/);

  const tryMode = begin({ settings: { side: 'w', assistance: 'try', level: 2 } }).app;
  tryMode.tap('e2');
  assert.deepEqual(tryMode.guideSquares, []);
  assert.match(tryMode.hint(), /蓝圈/);
  assert.deepEqual(tryMode.hintSquares.sort(), ['e3', 'e4']);

  const solo = begin({ settings: { side: 'w', assistance: 'solo', level: 3 } }).app;
  solo.tap('e2');
  assert.equal(solo.hint(), '');
  assert.deepEqual(solo.guideSquares, []);
});

test('执黑时电脑先走，玩家只能在自己的回合落子', async () => {
  const { app, engine } = begin({ settings: { side: 'b', assistance: 'learn', level: 1 } });
  assert.equal(engine.requests.length, 1);
  assert.equal(app.thinking, true);
  assert.equal(app.tap('e7').status, 'wait');
  await reply(engine, { from: 'e2', to: 'e4' }, app);
  assert.equal(app.playerTurn, true);
  assert.equal(app.tap('e7').status, 'select');
  assert.equal(app.tap('e5').status, 'moved');
});

test('送子提醒只在跟我学出现，再点一次可以确认', () => {
  const fen = '7k/8/6p1/8/8/8/8/4K2Q w - - 0 1';
  const chess = new Chess(fen);
  const legal = chess.moves({ verbose: true }).find((move) => move.from === 'h1' && move.to === 'h5');
  chess.move(legal);
  assert.equal(losesMaterial(chess, legal), true);
  const safe = new Chess(fen);
  const quiet = safe.moves({ verbose: true }).find((move) => move.from === 'h1' && move.to === 'h2');
  safe.move(quiet);
  assert.equal(losesMaterial(safe, quiet), false);

  // A defended pawn attacked by a pawn is an even trade, not a hanging piece.
  const opening = new Chess();
  opening.move({ from: 'e2', to: 'e4' });
  const reply = new Chess(opening.fen());
  const d5 = reply.move({ from: 'd7', to: 'd5' });
  assert.equal(losesMaterial(reply, d5), false);
});

test('回顾事实：错过将死、吃到无保护棋子、丢子与成功应将', () => {
  const missed = new RulesGame('6k1/5ppp/8/8/8/8/8/R6K w - - 0 1');
  missed.move('a1', 'a2');
  missed.move('g8', 'f8');
  const missedFacts = reviewFacts(missed, 'w');
  assert.equal(missedFacts[0].kind, 'missed-mate');
  assert.deepEqual([missedFacts[0].from, missedFacts[0].to], ['a1', 'a8']);

  const won = new RulesGame('3r3k/8/8/8/8/8/8/3Q3K w - - 0 1');
  won.move('d1', 'd8');
  won.move('h8', 'h7');
  const wonFacts = reviewFacts(won, 'w');
  assert.equal(wonFacts[0].kind, 'won-piece');
  assert.equal(wonFacts[0].name, '黑车');

  const lost = new RulesGame('4k3/8/8/4p3/3Q4/8/8/4K3 b - - 0 1');
  lost.move('e5', 'd4');
  assert.deepEqual(
    reviewFacts(lost, 'w').map((fact) => fact.kind),
    ['lost-piece'],
  );

  const check = new RulesGame('4r2k/8/8/8/8/8/8/4K3 w - - 0 1');
  check.move('e1', 'd1');
  assert.deepEqual(
    reviewFacts(check, 'w').map((fact) => fact.kind),
    ['responded-check'],
  );
});

test('偏好按本机保存，下一局沿用，且只开放推荐组合', () => {
  const storage = memory();
  const { app } = begin({ storage, settings: { side: 'b', assistance: 'try', level: 2 } });
  assert.deepEqual(JSON.parse(storage.getItem(PREFERENCE_KEY)), { side: 'b', assistance: 'try', level: 2 });
  const next = new PracticeGame(storage, new FakeEngine());
  assert.deepEqual(next.settings, { side: 'b', assistance: 'try', level: 2 });
  assert.equal(next.started, false);
  assert.throws(() => app.start({ side: 'w', assistance: 'solo', level: 1 }), /无效的陪练设置/);
});

test('存储不可用时仍可开局和落子，并提示进度无法保存', () => {
  const app = new PracticeGame(null, new FakeEngine());
  app.start({ side: 'w', assistance: 'learn', level: 1 });
  assert.equal(app.started, true);
  assert.match(app.storageNotice, /无法保存/);
  app.tap('e2');
  app.tap('e4');
  assert.equal(app.moves.length, 1);
});

test('将死结束后写入对局历史，记录结果、走法与对局标识', () => {
  const storage = memory();
  seed(storage, { side: 'w', assistance: 'learn', level: 1 }, [
    { from: 'f2', to: 'f3' },
    { from: 'e7', to: 'e5' },
    { from: 'g2', to: 'g4' },
    { from: 'd8', to: 'h4' },
  ]);
  const app = new PracticeGame(storage, new FakeEngine());
  const { games } = loadPracticeHistory(storage);
  assert.equal(games.length, 1);
  assert.equal(games[0].id, app.gameId);
  assert.equal(games[0].settings.side, 'w');
  assert.deepEqual(games[0].result, { winner: 'b', reason: 'checkmate' });
  assert.equal(games[0].moves.length, 4);
  assert.equal(Number.isNaN(Date.parse(games[0].endedAt)), false);
  // Restoring the same finished game again must not add a second history entry.
  new PracticeGame(storage, new FakeEngine());
  assert.equal(loadPracticeHistory(storage).games.length, 1);
});

test('提前结束只在走过棋后写入历史；重新开始与换一种方式不写入', async () => {
  const finished = begin();
  finished.app.tap('e2');
  finished.app.tap('e4');
  await reply(finished.engine, { from: 'e7', to: 'e5' }, finished.app);
  finished.app.endPractice();
  const early = loadPracticeHistory(finished.storage).games;
  assert.equal(early.length, 1);
  assert.deepEqual(early[0].result, { winner: null, reason: 'early' });
  assert.equal(early[0].moves.length, 2);

  const empty = begin();
  empty.app.endPractice();
  assert.equal(loadPracticeHistory(empty.storage).games.length, 0);

  const abandoned = begin();
  abandoned.app.tap('e2');
  abandoned.app.tap('e4');
  await reply(abandoned.engine, { from: 'e7', to: 'e5' }, abandoned.app);
  abandoned.app.restart();
  abandoned.app.openSetup();
  assert.equal(loadPracticeHistory(abandoned.storage).games.length, 0);
});

test('对局标识随当前对局保存，读档沿用，重新开始换新标识', () => {
  const { app, storage } = begin();
  assert.equal(typeof app.gameId, 'string');
  app.tap('e2');
  app.tap('e4');
  assert.equal(JSON.parse(storage.getItem(GAME_KEY)).id, app.gameId);
  const restored = new PracticeGame(storage, new FakeEngine());
  assert.equal(restored.gameId, app.gameId);
  const previous = app.gameId;
  app.restart();
  assert.notEqual(app.gameId, previous);
  app.tap('e2');
  app.tap('e4');
  assert.equal(JSON.parse(storage.getItem(GAME_KEY)).id, app.gameId);
});

test('存储不可用时对局历史写入失败，但当前对局仍可结束', async () => {
  const engine = new FakeEngine();
  const app = new PracticeGame(null, engine);
  app.start({ side: 'w', assistance: 'learn', level: 1 });
  app.tap('e2');
  app.tap('e4');
  app.endPractice();
  assert.equal(app.ended, true);
  assert.match(app.storageNotice, /结果暂时无法保存/);
});

test('结束后先保存规则历史，分析完成后按 id 更新历史', async () => {
  const storage = memory();
  seed(storage, { side: 'w', assistance: 'learn', level: 1 }, HANGING_QUEEN);
  const engine = new AnalysisEngine([analysisResult(100, { from: 'h5', to: 'f3' }), analysisResult(300)]);
  const app = new PracticeGame(storage, engine);
  app.endPractice();
  assert.equal(app.ended, true);
  assert.equal(app.analysisStatus, 'running');
  assert.deepEqual(loadPracticeHistory(storage).games[0].analysis, []);

  engine.resolveNext();
  await flush();
  assert.equal(engine.analyzeCalls.length, 2);
  engine.resolveNext();
  await flush();

  assert.equal(app.analysisStatus, 'ready');
  assert.equal(app.analysis.length, 1);
  assert.deepEqual(app.analysis[0].suggested, { from: 'h5', to: 'f3' });
  const saved = loadPracticeHistory(storage).games[0];
  assert.equal(saved.analysis.length, 1);
  assert.deepEqual(saved.review, app.review);
});

test('重开或新对局会丢弃旧分析，不更新当前历史', async () => {
  const storage = memory();
  seed(storage, { side: 'w', assistance: 'learn', level: 1 }, HANGING_QUEEN);
  const engine = new AnalysisEngine([analysisResult(100, { from: 'h5', to: 'f3' }), analysisResult(300)]);
  const app = new PracticeGame(storage, engine);
  app.endPractice();
  app.restart();
  assert.equal(app.analysisStatus, 'idle');
  engine.resolveNext();
  await flush();
  assert.equal(engine.analyzeCalls.length, 1);
  assert.equal(app.analysisStatus, 'idle');
  assert.deepEqual(app.analysis, []);
  assert.deepEqual(loadPracticeHistory(storage).games[0].analysis, []);
});

test('分析失败或引擎没有分析能力时降级为 unavailable，规则事实仍保留', async () => {
  const storage = memory();
  seed(storage, { side: 'w', assistance: 'learn', level: 1 }, HANGING_QUEEN);
  const failing = new AnalysisEngine([]);
  failing.analyze = () => Promise.reject(new Error('analysis failed'));
  const app = new PracticeGame(storage, failing);
  app.endPractice();
  await flush();
  assert.equal(app.analysisStatus, 'unavailable');
  assert.ok(app.review.length >= 0);
  assert.deepEqual(loadPracticeHistory(storage).games[0].analysis, []);

  seed(storage, { side: 'w', assistance: 'learn', level: 1 }, HANGING_QUEEN);
  const second = new PracticeGame(storage, new FakeEngine());
  // A restored game is not automatically ended; finish it explicitly.
  second.endPractice();
  assert.equal(second.analysisStatus, 'unavailable');
  assert.ok(Array.isArray(second.review));
});

test('电脑最后一步走法随走棋和悔棋变化，并播报走了哪枚棋子', async () => {
  const { app, engine } = begin();
  assert.equal(app.lastEngineMove, null);
  app.tap('e2');
  app.tap('e4');
  assert.equal(app.lastEngineMove, null);
  await reply(engine, { from: 'e7', to: 'e5' }, app);
  assert.deepEqual(app.lastEngineMove, { from: 'e7', to: 'e5' });
  assert.match(app.feedback, /电脑走了：黑兵 e7→e5/);
  app.tap('g1');
  app.tap('f3');
  await reply(engine, { from: 'b8', to: 'c6' }, app);
  assert.deepEqual(app.lastEngineMove, { from: 'b8', to: 'c6' });
  app.undo();
  assert.deepEqual(app.lastEngineMove, { from: 'e7', to: 'e5' });
});

test('执黑时电脑的先手走法就是最后一步，玩家走棋不改变它', async () => {
  const { app, engine } = begin({ settings: { side: 'b', assistance: 'learn', level: 1 } });
  assert.equal(app.thinking, true);
  await reply(engine, { from: 'e2', to: 'e4' }, app);
  assert.deepEqual(app.lastEngineMove, { from: 'e2', to: 'e4' });
  app.tap('e7');
  app.tap('e5');
  assert.deepEqual(app.lastEngineMove, { from: 'e2', to: 'e4' });
  await reply(engine, { from: 'g1', to: 'f3' }, app);
  assert.deepEqual(app.lastEngineMove, { from: 'g1', to: 'f3' });
});

test('刷新恢复后仍能显示电脑最后一步；重新开始后清空', async () => {
  const white = memory();
  seed(white, { side: 'w', assistance: 'learn', level: 1 }, [
    { from: 'e2', to: 'e4' },
    { from: 'e7', to: 'e5' },
  ]);
  const restored = new PracticeGame(white, new FakeEngine());
  assert.deepEqual(restored.lastEngineMove, { from: 'e7', to: 'e5' });
  restored.restart();
  assert.equal(restored.lastEngineMove, null);

  const black = memory();
  seed(black, { side: 'b', assistance: 'learn', level: 1 }, [
    { from: 'e2', to: 'e4' },
    { from: 'd7', to: 'd5' },
  ]);
  const restoredBlack = new PracticeGame(black, new FakeEngine());
  assert.deepEqual(restoredBlack.lastEngineMove, { from: 'e2', to: 'e4' });
});

test('切换挂起：迟到的引擎走法与后台复盘被丢弃，恢复后只重新请求一次', async () => {
  const storage = memory();
  const engine = new AnalysisEngine([analysisResult(100, { from: 'h5', to: 'f3' }), analysisResult(300)]);
  const app = new PracticeGame(storage, engine);
  app.start({ side: 'w', assistance: 'learn', level: 1 });
  app.tap('e2');
  app.tap('e4');
  assert.equal(engine.requests.length, 1);
  app.suspend();
  assert.equal(app.tap('d2').status, 'wait');
  engine.requests[0].resolve({ from: 'e7', to: 'e5' });
  await app.engineTurn;
  assert.equal(app.moves.length, 1);
  assert.equal(app.thinking, false);
  app.resume();
  assert.equal(engine.requests.length, 2);
  engine.requests[1].resolve({ from: 'e7', to: 'e5' });
  await app.engineTurn;
  assert.equal(app.moves.length, 2);
  assert.deepEqual(app.moves[1], { from: 'e7', to: 'e5' });

  const storage2 = memory();
  seed(storage2, { side: 'w', assistance: 'learn', level: 1 }, HANGING_QUEEN);
  const engine2 = new AnalysisEngine([analysisResult(100, { from: 'h5', to: 'f3' }), analysisResult(300)]);
  const app2 = new PracticeGame(storage2, engine2);
  app2.endPractice();
  assert.equal(app2.analysisStatus, 'running');
  app2.suspend();
  assert.equal(app2.analysisStatus, 'idle');
  engine2.resolveNext();
  await flush();
  assert.equal(app2.analysisStatus, 'idle');
  assert.deepEqual(app2.analysis, []);
  const saved = loadPracticeHistory(storage2).games[0];
  assert.deepEqual(saved.analysis, []);
  assert.deepEqual(saved.review, app2.review);
});

test('保存失败时标记未保存，切换前 flush 重试设置、当前对局、结果与分析', async () => {
  const map = new Map();
  let fail = true;
  const storage = {
    getItem: (key) => map.get(key) ?? null,
    setItem: (key, value) => {
      if (fail) throw new Error('quota');
      map.set(key, value);
    },
    removeItem: (key) => map.delete(key),
  };
  const app = new PracticeGame(storage, new FakeEngine());
  app.start({ side: 'w', assistance: 'learn', level: 1 });
  assert.equal(app.hasUnsavedChanges(), true);
  app.tap('e2');
  app.tap('e4');
  assert.equal(app.hasUnsavedChanges(), true);
  assert.equal(app.flush(), false);
  fail = false;
  assert.equal(app.flush(), true);
  assert.equal(app.hasUnsavedChanges(), false);
  assert.equal(JSON.parse(map.get(GAME_KEY)).moves.length, 1);
  assert.deepEqual(JSON.parse(map.get(PREFERENCE_KEY)), { side: 'w', assistance: 'learn', level: 1 });

  // Finished game result retry: history write fails once, then flush stores it.
  const storage2 = memory();
  const originalSet = storage2.setItem;
  let blockHistory = true;
  const wrapped = {
    getItem: storage2.getItem,
    setItem: (key, value) => {
      if (blockHistory && key === 'chess-kids-practice-history-v1') throw new Error('quota');
      originalSet(key, value);
    },
    removeItem: () => {},
  };
  const finished = new PracticeGame(wrapped, new FakeEngine());
  finished.start({ side: 'w', assistance: 'learn', level: 1 });
  finished.tap('e2');
  finished.tap('e4');
  finished.endPractice();
  assert.equal(finished.hasUnsavedChanges(), true);
  assert.equal(finished.flush(), false);
  blockHistory = false;
  assert.equal(finished.flush(), true);
  assert.equal(finished.hasUnsavedChanges(), false);
  assert.equal(loadPracticeHistory(wrapped).games.length, 1);
});

test('学习会话保存失败时 flush 重试，仍失败则保留未保存标记', () => {
  const map = new Map();
  let fail = false;
  const storage = {
    getItem: (key) => map.get(key) ?? null,
    setItem: (key, value) => {
      if (fail) throw new Error('quota');
      map.set(key, value);
    },
    removeItem: (key) => map.delete(key),
  };
  const app = new LearningSession(storage);
  app.select('rook-vertical');
  fail = true;
  app.click('a5');
  assert.equal(app.hasUnsavedChanges(), true);
  assert.equal(app.flush(), false);
  fail = false;
  assert.equal(app.flush(), true);
  assert.equal(app.hasUnsavedChanges(), false);
  assert.equal(JSON.parse(map.get('chess-kids-lesson-v1')).moves.length, 1);
});

test('走子后记录音效事实：玩家与电脑双方，重开清空', async () => {
  const { app, engine } = begin();
  assert.equal(app.lastMoveFacts, null);
  app.tap('e2');
  app.tap('e4');
  assert.deepEqual(app.lastMoveFacts, { captured: false, castle: false, promotion: false, check: false });
  await reply(engine, { from: 'd7', to: 'd5' }, app);
  assert.deepEqual(app.lastMoveFacts, { captured: false, castle: false, promotion: false, check: false });
  app.tap('e4');
  // 「跟我学」档换子会先警告丢兵，再点一次才真正落子。
  assert.equal(app.tap('d5').status, 'warn');
  assert.equal(app.tap('d5').status, 'moved');
  assert.deepEqual(app.lastMoveFacts, { captured: true, castle: false, promotion: false, check: false });
  app.start({ side: 'w', assistance: 'learn', level: 1 });
  assert.equal(app.lastMoveFacts, null);
});
