import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { Chess } from 'chess.js';
import { analyzeReply, parseBestMove, parseInfo, StockfishSession, STOCKFISH_DEFAULTS } from '../src/stockfish.js';
import { EngineClient } from '../src/engine.js';
import { PracticeGame } from '../src/practice.js';

const require = createRequire(import.meta.url);
const initStockfish = require('stockfish');

const flush = () => new Promise((resolve) => setTimeout(resolve, 0));

const FEN_WHITE = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1';
const FEN_BLACK = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR b KQkq - 0 1';
const FEN_REVIEW = '6k1/5ppp/8/8/8/8/8/R6K w - - 0 1';
const FEN_KINGS = '4k3/8/8/8/8/8/8/4K3 w - - 0 1';

const legalMoves = (fen) => new Chess(fen).moves({ verbose: true });
const isLegal = (fen, move) =>
  legalMoves(fen).some(
    (candidate) =>
      candidate.from === move.from &&
      candidate.to === move.to &&
      (candidate.promotion || undefined) === (move.promotion || undefined),
  );

class FakeStockfishWorker {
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
  fail(message) {
    this.onerror?.({ message });
  }
}

function startedSession(options = {}, extra = {}) {
  const workers = [];
  const session = new StockfishSession(() => {
    const worker = new FakeStockfishWorker();
    workers.push(worker);
    return worker;
  }, options);
  const ready = session.warmup();
  workers[0].emit('uciok');
  workers[0].emit('readyok');
  return { session, workers, ready, ...extra };
}

test('解析 Stockfish 走法回复，支持升变与无走法', () => {
  assert.deepEqual(parseBestMove('bestmove e2e4 ponder e7e5'), { none: false, move: { from: 'e2', to: 'e4' } });
  assert.deepEqual(parseBestMove('bestmove e7e8q'), { none: false, move: { from: 'e7', to: 'e8', promotion: 'q' } });
  assert.deepEqual(parseBestMove('bestmove (none)'), { none: true, move: null });
  assert.deepEqual(parseBestMove('bestmove 0000'), { none: true, move: null });
  assert.equal(parseBestMove('info depth 1 score cp 20'), null);
  assert.equal(parseBestMove('bestmove 0000x'), null);
});

test('解析 info 行的评分、将杀步数与节点数，忽略界限和不完整行', () => {
  assert.deepEqual(
    parseInfo('info depth 12 seldepth 16 multipv 1 score cp -34 nodes 38076 nps 242522 time 157 pv f1c4 g7g6'),
    { depth: 12, cp: -34, nodes: 38076 },
  );
  assert.deepEqual(parseInfo('info depth 9 score mate 3 nodes 1200 pv a1a8'), { depth: 9, mate: 3, nodes: 1200 });
  assert.deepEqual(parseInfo('info depth 4 score mate -2 nodes 500'), { depth: 4, mate: -2, nodes: 500 });
  assert.equal(parseInfo('info depth 14 score cp 20 upperbound nodes 191682 pv e2e4'), null);
  assert.equal(parseInfo('info string NNUE evaluation using nn-61e7af4bb97d.nnue'), null);
  assert.equal(parseInfo('info depth 3 seldepth 4 currmove e2e4'), null);
});

test('分析回复保持行动方视角评分，并将将杀换算为现有评分约定', () => {
  const normal = analyzeReply(
    [
      'info depth 10 score cp 15 nodes 1000 pv e2e4',
      'info depth 12 seldepth 16 score cp -25 nodes 2977 pv f1c4 g7g6',
      'info depth 14 score cp 20 upperbound nodes 191682 pv e2e4',
      'bestmove f1c4 ponder d8e7',
    ],
    { depth: 14 },
  );
  assert.deepEqual(normal.bestMove, { from: 'f1', to: 'c4' });
  assert.equal(normal.score, -25);
  assert.equal(normal.completedDepth, 12);
  assert.equal(normal.nodes, 2977);
  assert.equal(normal.aborted, true);
  assert.equal(normal.failed, false);
  assert.equal(normal.terminal, null);
  assert.equal(normal.mateIn, null);
  assert.equal(normal.matedIn, null);

  const blackPerspective = analyzeReply(['info depth 8 score cp 320 nodes 50', 'bestmove h1h2'], { depth: 8 });
  assert.equal(blackPerspective.score, 320, '评分应保持行动方（这里黑方）视角，不能翻转');
  assert.equal(blackPerspective.aborted, false);

  const mate = analyzeReply(['info depth 6 score mate 2 nodes 10', 'bestmove a1a8'], { depth: 6 });
  assert.equal(mate.mateIn, 2);
  assert.equal(mate.matedIn, null);
  assert.ok(mate.score > 90000, `将杀评分应接近上限（${mate.score}）`);

  const mated = analyzeReply(['info depth 6 score mate -3 nodes 12', 'bestmove a1a2'], { depth: 6 });
  assert.equal(mated.matedIn, 3);
  assert.equal(mated.mateIn, null);
  assert.ok(mated.score < -90000, `被杀评分应接近下限（${mated.score}）`);
});

test('分析回复区分将死、逼和与失败信息', () => {
  const checkmate = analyzeReply(['info depth 0 score mate 0', 'bestmove (none)']);
  assert.equal(checkmate.terminal, 'checkmate');
  assert.equal(checkmate.bestMove, null);
  assert.equal(checkmate.score, null);
  assert.equal(checkmate.failed, false);

  const stalemate = analyzeReply(['info depth 0 score cp 0', 'bestmove (none)']);
  assert.equal(stalemate.terminal, 'stalemate');
  assert.equal(stalemate.failed, false);

  const illegal = analyzeReply([
    'info string CRITICAL ERROR: Command `` failed. Reason: Invalid FEN. Invalid piece: o',
    'info depth 0 score cp 0',
    'bestmove (none)',
  ]);
  assert.equal(illegal.failed, true);
  assert.equal(illegal.bestMove, null);
  assert.equal(illegal.score, null);
  assert.equal(illegal.completedDepth, 0);
  assert.equal(illegal.terminal, null);

  const noReply = analyzeReply(['info depth 5 score cp 10 nodes 100']);
  assert.equal(noReply.failed, true);
});

test('握手后按档位设置技能，走法请求发送局面与思考时间', async () => {
  const workers = [];
  const session = new StockfishSession(() => {
    const worker = new FakeStockfishWorker();
    workers.push(worker);
    return worker;
  });
  const ready = session.warmup();
  assert.deepEqual(workers[0].commands, ['uci']);
  workers[0].emit('uciok');
  await flush();
  assert.equal(workers[0].commands.at(-1), 'isready');
  workers[0].emit('readyok');
  await ready;
  assert.equal(session.disabled, false);

  const medium = session.move(FEN_WHITE, 2);
  assert.deepEqual(workers[0].commands.slice(-3), [
    `setoption name Skill Level value ${STOCKFISH_DEFAULTS.mediumSkill}`,
    `position fen ${FEN_WHITE}`,
    `go movetime ${STOCKFISH_DEFAULTS.moveTimeMs}`,
  ]);
  workers[0].emit('info depth 3 score cp 10 nodes 10');
  workers[0].emit('bestmove e2e4 ponder e7e5');
  assert.deepEqual(await medium, { from: 'e2', to: 'e4' });

  const top = session.move(FEN_BLACK, 3);
  assert.deepEqual(workers[0].commands.slice(-3), [
    `setoption name Skill Level value ${STOCKFISH_DEFAULTS.fullSkill}`,
    `position fen ${FEN_BLACK}`,
    `go movetime ${STOCKFISH_DEFAULTS.moveTimeMs}`,
  ]);
  workers[0].emit('bestmove e7e8q');
  assert.deepEqual(await top, { from: 'e7', to: 'e8', promotion: 'q' });
  session.terminate();
});

test('分析请求发送深度与时间上限并解析回复', async () => {
  const { session, workers, ready } = startedSession();
  await ready;
  const analysis = session.analyze(FEN_REVIEW);
  assert.deepEqual(workers[0].commands.slice(-2), [`position fen ${FEN_REVIEW}`, 'go depth 14 movetime 1500']);
  workers[0].emit('info depth 7 score cp 12 nodes 500 pv e2e4 e7e5');
  workers[0].emit('info depth 14 score cp -34 nodes 63435 pv f1c4 d8e7');
  workers[0].emit('bestmove f1c4 ponder d8e7');
  const result = await analysis;
  assert.deepEqual(result.bestMove, { from: 'f1', to: 'c4' });
  assert.equal(result.score, -34);
  assert.equal(result.completedDepth, 14);
  assert.equal(result.nodes, 63435);
  assert.equal(result.aborted, false);
  assert.equal(result.failed, false);
  session.terminate();
});

test('取消时发送 stop 并保留线程，迟到的回复不会落到下一次请求', async () => {
  const { session, workers, ready } = startedSession();
  await ready;
  const first = session.move(FEN_WHITE, 2);
  session.cancel();
  await assert.rejects(first, /取消/);
  assert.equal(workers[0].commands.at(-1), 'stop');
  assert.equal(workers[0].terminated, false);

  const second = session.move(FEN_BLACK, 2);
  workers[0].emit('info depth 5 score cp 5 nodes 10');
  workers[0].emit('bestmove a2a3');
  workers[0].emit('bestmove g1f3 ponder d7d5');
  assert.deepEqual(await second, { from: 'g1', to: 'f3' });
  assert.equal(workers.length, 1);
  session.terminate();
});

test('超时中止会终止线程，下一次请求重新创建并重新握手', async () => {
  const { session, workers, ready } = startedSession();
  await ready;
  const pending = session.move(FEN_WHITE, 3);
  session.abort(new Error('引擎计算超时'));
  await assert.rejects(pending, /超时/);
  assert.equal(workers[0].terminated, true);

  const next = session.move(FEN_BLACK, 3);
  assert.equal(workers.length, 2);
  assert.deepEqual(workers[1].commands, ['uci']);
  workers[1].emit('uciok');
  workers[1].emit('readyok');
  await flush();
  workers[1].emit('bestmove d2d4');
  assert.deepEqual(await next, { from: 'd2', to: 'd4' });
  session.terminate();
});

test('创建线程失败或握手超时后标记不可用，不再反复创建', async () => {
  let created = 0;
  const failing = new StockfishSession(() => {
    created++;
    throw new Error('worker 不可用');
  });
  await assert.rejects(failing.warmup(), /worker 不可用/);
  assert.equal(failing.disabled, true);
  await assert.rejects(failing.move(FEN_KINGS, 2), /不可用/);
  assert.equal(created, 1);

  const workers = [];
  const slow = new StockfishSession(
    () => {
      const worker = new FakeStockfishWorker();
      workers.push(worker);
      return worker;
    },
    { handshakeTimeoutMs: 10 },
  );
  await assert.rejects(slow.warmup(), /超时/);
  assert.equal(slow.disabled, true);
  assert.equal(workers[0].terminated, true);
  await assert.rejects(slow.warmup(), /不可用/);
  assert.equal(workers.length, 1);
});

test('引擎报错或拒绝局面时结束本次请求，下一次请求重建线程', async () => {
  const { session, workers, ready } = startedSession();
  await ready;
  const malformed = session.move('not-a-fen', 3);
  await assert.rejects(malformed, /拒绝/);
  assert.equal(workers[0].terminated, true);
  assert.equal(session.disabled, false);

  const rejected = session.move(FEN_KINGS, 3);
  assert.equal(workers.length, 2);
  workers[1].emit('uciok');
  workers[1].emit('readyok');
  await flush();
  workers[1].emit('info string CRITICAL ERROR: Command `` failed. Reason: Unsupported position.');
  await assert.rejects(rejected, /拒绝/);
  assert.equal(workers[1].terminated, true);
  assert.equal(session.disabled, false);

  const next = session.move(FEN_BLACK, 3);
  assert.equal(workers.length, 3);
  workers[2].emit('uciok');
  workers[2].emit('readyok');
  await flush();
  workers[2].emit('bestmove d2d4');
  assert.deepEqual(await next, { from: 'd2', to: 'd4' });

  const crashed = session.move(FEN_KINGS, 3);
  workers[2].fail('wasm abort');
  await assert.rejects(crashed, /wasm abort/);
  assert.equal(workers[2].terminated, true);
  assert.equal(workers.length, 3);
  assert.equal(session.disabled, false);
  session.terminate();
});

test('握手完成前到达的请求会等待，期间取消不会发送搜索命令', async () => {
  const workers = [];
  const session = new StockfishSession(() => {
    const worker = new FakeStockfishWorker();
    workers.push(worker);
    return worker;
  });
  const pending = session.move(FEN_WHITE, 2);
  assert.deepEqual(workers[0].commands, ['uci']);
  session.cancel();
  await assert.rejects(pending, /取消/);
  workers[0].emit('uciok');
  workers[0].emit('readyok');
  await flush();
  assert.equal(
    workers[0].commands.some((command) => command.startsWith('go ')),
    false,
  );
  session.terminate();
});

test('退回自研引擎后，主线程仍会验证电脑走法并拒绝非法走法', async () => {
  const map = new Map();
  const storage = {
    getItem: (key) => map.get(key) ?? null,
    setItem: (key, value) => map.set(key, value),
    removeItem: (key) => map.delete(key),
  };
  const local = {
    messages: [],
    onmessage: null,
    onerror: null,
    postMessage(message) {
      this.messages.push(message);
    },
    terminate() {},
  };
  const engine = new EngineClient(() => local, {
    stockfish: () => {
      throw new Error('no stockfish');
    },
  });
  assert.equal(await engine.warmup(), false);
  const app = new PracticeGame(storage, engine);
  app.start({ side: 'w', assistance: 'try', level: 2 });
  app.tap('e2');
  assert.equal(app.tap('e4').status, 'moved');
  const request = local.messages.at(-1);
  assert.equal(request.level, 2);
  local.onmessage({ data: { id: request.id, move: { from: 'e7', to: 'e4' } } });
  await app.engineTurn;
  assert.equal(app.engineFailed, true);
  assert.equal(app.moves.length, 1);
});

// Node integration: runs the same lite single-threaded Stockfish build wrapped
// in a Worker-like transport, so the session code is exercised end to end.
// The npm package can only be initialized once per process, so transports share
// one engine and rebind its listener when the session recreates a thread.
let sharedEngine = null;
const getSharedEngine = () => {
  if (!sharedEngine) sharedEngine = initStockfish('lite-single');
  return sharedEngine;
};

function createNodeStockfishWorker() {
  const worker = { onmessage: null, onerror: null, terminated: false, engine: null };
  const queue = [];
  worker.postMessage = (command) => {
    if (worker.terminated) return;
    if (worker.engine) worker.engine.sendCommand(command);
    else queue.push(command);
  };
  worker.terminate = () => {
    worker.terminated = true;
  };
  getSharedEngine()
    .then((engine) => {
      if (worker.terminated) return;
      worker.engine = engine;
      engine.listener = (line) => {
        if (!worker.terminated) worker.onmessage?.({ data: line });
      };
      for (const command of queue.splice(0)) engine.sendCommand(command);
    })
    .catch((error) => worker.onerror?.({ message: error.message }));
  return worker;
}

test('集成：Stockfish 返回合法走法并找到一步将死', async () => {
  const session = new StockfishSession(createNodeStockfishWorker, { moveTimeMs: 300 });
  await session.warmup();
  const start = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1';
  const move = await session.move(start, 2);
  assert.ok(move);
  assert.ok(isLegal(start, move), `返回了非法走法 ${JSON.stringify(move)}`);
  const mate = await session.move('6k1/5ppp/8/8/8/8/8/R6K w - - 0 1', 3);
  assert.deepEqual([mate.from, mate.to], ['a1', 'a8']);
  session.terminate();
});

test('集成：Stockfish 分析给出行动方视角评分、将杀和终局', async () => {
  const session = new StockfishSession(createNodeStockfishWorker, { reviewDepth: 10, reviewTimeMs: 800 });
  await session.warmup();
  const mate = await session.analyze('6k1/5ppp/8/8/8/8/8/R6K w - - 0 1');
  assert.deepEqual(mate.bestMove, { from: 'a1', to: 'a8' });
  assert.ok(mate.mateIn >= 1);
  assert.ok(mate.score > 90000);
  assert.equal(mate.failed, false);
  assert.ok(mate.completedDepth >= 1);
  assert.ok(isLegal('6k1/5ppp/8/8/8/8/8/R6K w - - 0 1', mate.bestMove));

  const blackUp = await session.analyze('4k3/8/8/7q/8/8/8/4K3 b - - 0 1');
  assert.ok(blackUp.score > 500, `黑方视角应领先，实际 ${blackUp.score}`);

  const mated = await session.analyze('7k/6Q1/6K1/8/8/8/8/8 b - - 0 1');
  assert.equal(mated.terminal, 'checkmate');
  assert.equal(mated.bestMove, null);

  const stalemate = await session.analyze('7k/5Q2/6K1/8/8/8/8/8 b - - 0 1');
  assert.equal(stalemate.terminal, 'stalemate');
  session.terminate();
});

test('集成：Stockfish 可以被停止，非法局面按失败处理', async () => {
  const transports = [];
  const session = new StockfishSession(
    () => {
      const worker = createNodeStockfishWorker();
      transports.push(worker);
      return worker;
    },
    { moveTimeMs: 3000 },
  );
  await session.warmup();
  const slow = session.move('rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1', 3);
  await new Promise((resolve) => setTimeout(resolve, 60));
  session.cancel();
  await assert.rejects(slow, /取消/);
  assert.equal(transports[0].terminated, false);

  const quick = await session.move('6k1/5ppp/8/8/8/8/8/R6K w - - 0 1', 3);
  assert.deepEqual([quick.from, quick.to], ['a1', 'a8']);

  await assert.rejects(session.move('not-a-fen', 3), /拒绝|失败|无法/);
  assert.equal(transports[0].terminated, true);
  session.terminate();
});
