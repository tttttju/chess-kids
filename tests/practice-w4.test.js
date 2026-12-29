import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, statSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { RulesGame } from '../src/rules.js';
import { chooseMove, LEVELS } from '../src/engine-search.js';
import { StockfishSession } from '../src/stockfish.js';
import { EngineClient } from '../src/engine.js';
import { PracticeGame, OPPONENTS, PRACTICE_SCENARIOS } from '../src/practice.js';
import { resolveOpponent, scenarioFen, CENTER_GUIDE_SQUARES } from '../src/practice-scenarios.js';
import { loadGame, loadPreferences } from '../src/storage.js';
import { validateImportData } from '../src/profile-backup.js';
import { text } from '../src/text.js';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');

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
  cancel() {}
}

class FakeWorker {
  constructor() {
    this.commands = [];
    this.terminated = false;
  }
  postMessage(command) {
    this.commands.push(command);
  }
  terminate() {
    this.terminated = true;
  }
  emit(line) {
    this.onmessage?.({ data: line });
  }
}

test('6 位平滑梯度微缩木雕对手配置完整、肖像文件存在且兼容旧档映射', () => {
  assert.equal(OPPONENTS.length, 6);
  assert.deepEqual(
    OPPONENTS.map((o) => o.id),
    ['sprout', 'pony', 'owl', 'bishop', 'knight', 'tower'],
  );
  assert.deepEqual(
    OPPONENTS.map((o) => o.tier),
    [1, 2, 3, 4, 5, 6],
  );
  for (const opp of OPPONENTS) {
    assert.ok(text.practice.opponents[opp.id]?.name, `缺少对手文案：${opp.id}`);
    const file = join(root, 'assets', 'opponents', `${opp.portrait}.webp`);
    assert.ok(existsSync(file), `缺少对手肖像文件：${file}`);
    const kb = statSync(file).size / 1024;
    assert.ok(kb > 1 && kb <= 12, `对手肖像体积超出预算：${opp.portrait}.webp (${kb.toFixed(1)} KB)`);
  }
  // Legacy settings without `opponent` resolve cleanly to the 3 original opponents.
  assert.equal(resolveOpponent({ side: 'w', assistance: 'learn', level: 1 }).id, 'pony');
  assert.equal(resolveOpponent({ side: 'w', assistance: 'try', level: 2 }).id, 'bishop');
  assert.equal(resolveOpponent({ side: 'w', assistance: 'solo', level: 3 }).id, 'tower');
});

test('6 个热身小实战场景双色开局 FEN 均完全合法、含双方王且未终局', () => {
  assert.equal(PRACTICE_SCENARIOS.length, 6);
  for (const scenario of PRACTICE_SCENARIOS) {
    assert.ok(text.practice.scenarios[scenario.id]?.name, `缺少场景文案：${scenario.id}`);
    for (const side of ['w', 'b']) {
      const fen = scenarioFen(scenario.id, side);
      const game = new RulesGame(fen);
      assert.equal(game.turn, 'w', `${scenario.id} (${side}) 开局应白先`);
      assert.equal(game.inCheck, false, `${scenario.id} (${side}) 开局不应已将军`);
      assert.equal(game.status.result, null, `${scenario.id} (${side}) 开局不应已终局`);
      assert.ok(game.allMoves().length >= 3, `${scenario.id} (${side}) 合法着法过少`);
      assert.equal(game.game.findPiece({ type: 'k', color: 'w' }).length, 1);
      assert.equal(game.game.findPiece({ type: 'k', color: 'b' }).length, 1);
    }
  }
  // Asymmetric scenario mirrors colors when learner picks Black.
  const blackRooks = new RulesGame(scenarioFen('two-rooks', 'b'));
  assert.equal(blackRooks.pieceAt('a8')?.type, 'r');
  assert.equal(blackRooks.pieceAt('a8')?.color, 'b');
  assert.equal(blackRooks.pieceAt('h8')?.type, 'r');
  assert.equal(blackRooks.pieceAt('h8')?.color, 'b');
});

test('新对手悔棋额度、引擎档位路由、持久化恢复与开局占中心 8 步指引正确', async () => {
  const storage = memory();
  const engine = new FakeEngine();
  const app = new PracticeGame(storage, engine);

  // Owl: 5 undos, routes 'owl' profile
  app.start({ side: 'w', opponent: 'owl', scenarioId: 'two-rooks' });
  assert.equal(app.opponentId, 'owl');
  assert.equal(app.scenarioId, 'two-rooks');
  assert.equal(app.undoLimit, 5);
  assert.equal(app.undoRemaining, 5);
  assert.equal(app.board.pieceAt('a1')?.type, 'r');
  assert.equal(app.board.pieceAt('h1')?.type, 'r');
  assert.equal(app.board.pieceAt('d1'), null);

  assert.equal(app.tap('a1').status, 'select');
  assert.equal(app.tap('a4').status, 'moved');
  assert.equal(engine.requests.at(-1).level, 'owl');
  engine.requests.at(-1).resolve({ from: 'e5', to: 'd5' });
  await app.engineTurn;

  // Saved game & preferences preserve opponent and scenarioId.
  const saved = loadGame(storage);
  assert.equal(saved.settings.opponent, 'owl');
  assert.equal(saved.settings.scenarioId, 'two-rooks');
  assert.equal(loadPreferences(storage).opponent, 'owl');

  // Reloading restores scenario board + undo count cleanly.
  const reloaded = new PracticeGame(storage, new FakeEngine());
  assert.equal(reloaded.started, true);
  assert.equal(reloaded.opponentId, 'owl');
  assert.equal(reloaded.scenarioId, 'two-rooks');
  assert.equal(reloaded.board.pieceAt('a4')?.type, 'r');
  assert.equal(reloaded.undo().status, 'undone');
  assert.equal(reloaded.undoRemaining, 4);

  // Knight: 1 undo limit, routes 'knight' profile, solo assistance
  const engineK = new FakeEngine();
  const appK = new PracticeGame(memory(), engineK);
  appK.start({ side: 'w', opponent: 'knight' });
  assert.equal(appK.undoLimit, 1);
  assert.equal(appK.tap('e2').status, 'select');
  assert.equal(appK.tap('e4').status, 'moved');
  assert.equal(engineK.requests.at(-1).level, 'knight');
  engineK.requests.at(-1).resolve({ from: 'e7', to: 'e5' });
  await appK.engineTurn;
  assert.equal(appK.undo().status, 'undone');
  assert.equal(appK.undoRemaining, 0);
  assert.equal(appK.canUndo, false);

  // Opening-center: 4 center guide squares for plies 0..7, cleared at ply 8.
  const engineO = new FakeEngine();
  const appO = new PracticeGame(memory(), engineO);
  appO.start({ side: 'w', opponent: 'sprout', scenarioId: 'opening-center' });
  assert.deepEqual(appO.centerGuideSquares, CENTER_GUIDE_SQUARES);
  const openingPairs = [
    [['e2', 'e4'], { from: 'e7', to: 'e5' }],
    [['g1', 'f3'], { from: 'b8', to: 'c6' }],
    [['f1', 'c4'], { from: 'g8', to: 'f6' }],
    [['d2', 'd3'], { from: 'f8', to: 'c5' }],
  ];
  for (let i = 0; i < openingPairs.length; i++) {
    const [[from, to], reply] = openingPairs[i];
    assert.equal(appO.centerGuideSquares.length, 4);
    appO.tap(from);
    appO.tap(to);
    assert.equal(engineO.requests.at(-1).level, 'sprout');
    engineO.requests.at(-1).resolve(reply);
    await appO.engineTurn;
  }
  assert.equal(appO.moves.length, 8);
  assert.deepEqual(appO.centerGuideSquares, []);
});

test('StockfishSession 为 owl / knight 发送对应 Skill Level 与深度，不可用时平滑退回自研引擎', async () => {
  const workers = [];
  const session = new StockfishSession(() => {
    const w = new FakeWorker();
    workers.push(w);
    return w;
  });
  const ready = session.warmup();
  workers[0].emit('uciok');
  workers[0].emit('readyok');
  await ready;

  const startFen = new RulesGame().fen;
  const pOwl = session.move(startFen, 'owl');
  assert.ok(workers[0].commands.includes('setoption name Skill Level value 0'));
  assert.ok(workers[0].commands.includes('go depth 5 movetime 180'));
  workers[0].emit('bestmove e2e4');
  assert.deepEqual(await pOwl, { from: 'e2', to: 'e4' });

  workers[0].commands.length = 0;
  const pKnight = session.move(startFen, 'knight');
  assert.ok(workers[0].commands.includes('setoption name Skill Level value 6'));
  assert.ok(workers[0].commands.includes('go depth 10 movetime 400'));
  workers[0].emit('bestmove d2d4');
  assert.deepEqual(await pKnight, { from: 'd2', to: 'd4' });

  // EngineClient fallback when Stockfish unavailable maps owl -> 1, knight -> 2, sprout -> sprout
  const localSeen = [];
  const client = new EngineClient(
    () => {
      const w = {
        onmessage: null,
        onerror: null,
        postMessage({ id, fen, level }) {
          localSeen.push(level);
          const move = chooseMove(fen, LEVELS[level] || LEVELS[1]);
          queueMicrotask(() => w.onmessage?.({ data: { id, move } }));
        },
        terminate() {},
      };
      return w;
    },
    {
      stockfish: () => {
        throw new Error('offline');
      },
    },
  );
  await client.warmup();
  assert.ok(await client.request(startFen, 'sprout'));
  assert.ok(await client.request(startFen, 'owl'));
  assert.ok(await client.request(startFen, 'knight'));
  assert.deepEqual(localSeen, ['sprout', 1, 2]);
  client.terminate();
});

test('单档备份校验完整支持热身小实战（scenarioId）与新对手（opponent）存档重放', () => {
  const data = {
    lessons: {},
    activeLesson: null,
    game: {
      version: 1,
      id: 'mini-1',
      settings: { side: 'w', assistance: 'try', level: 2, opponent: 'owl', scenarioId: 'two-rooks' },
      moves: [
        { from: 'a1', to: 'a4' },
        { from: 'e5', to: 'd5' },
      ],
      undoRemaining: 5,
    },
    history: {
      version: 1,
      games: [
        {
          id: 'mini-h1',
          endedAt: '2026-12-29T08:00:00.000Z',
          settings: { side: 'w', assistance: 'learn', level: 1, opponent: 'sprout', scenarioId: 'pawn-race' },
          result: { winner: 'w', reason: 'checkmate' },
          moves: [
            { from: 'e2', to: 'e4' },
            { from: 'e7', to: 'e5' },
          ],
          review: [],
          highlights: [],
          analysis: [],
        },
      ],
    },
    preferences: { side: 'w', assistance: 'solo', level: 3, opponent: 'knight' },
    feedback: null,
  };
  const checked = validateImportData(data);
  assert.equal(checked.ok, true, JSON.stringify(checked));
  assert.equal(checked.data.game.settings.scenarioId, 'two-rooks');
  assert.equal(checked.data.game.settings.opponent, 'owl');
  assert.equal(checked.data.preferences.opponent, 'knight');
});
