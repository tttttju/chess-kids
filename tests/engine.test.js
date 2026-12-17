import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Chess } from 'chess.js';
import { chooseMove, evaluate, analyzePosition, LEVELS } from '../src/engine-search.js';
import { EngineClient } from '../src/engine.js';
import { CALIBRATION_POSITIONS, moveKey } from './engine-positions.js';

const steady = () => 0.5;
const FEN_A = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1';
const FEN_B = 'rnbqkbnr/pppppppp/8/8/4P3/8/PPPP1PPP/RNBQKBNR b KQkq e3 0 1';

function legalMoves(fen) {
  return new Chess(fen).moves({ verbose: true });
}

const isLegal = (fen, move) =>
  legalMoves(fen).some(
    (candidate) =>
      candidate.from === move.from &&
      candidate.to === move.to &&
      (candidate.promotion || undefined) === (move.promotion || undefined),
  );

test('三档难度都返回合法走法，终局局面返回 null', () => {
  const start = new Chess().fen();
  for (const level of [1, 2, 3]) {
    const move = chooseMove(start, { ...LEVELS[level], random: steady });
    assert.ok(move, `level ${level}`);
    assert.ok(isLegal(start, move), `level ${level} 返回非法走法 ${JSON.stringify(move)}`);
  }
  const mated = '7k/6Q1/6K1/8/8/8/8/8 b - - 0 1';
  assert.equal(new Chess(mated).isCheckmate(), true);
  assert.equal(chooseMove(mated, { ...LEVELS[1], random: steady }), null);
});

test('中等和最高难度找到一步将死', () => {
  const fen = '6k1/5ppp/8/8/8/8/8/R6K w - - 0 1';
  for (const level of [2, 3]) {
    const move = chooseMove(fen, { ...LEVELS[level], random: steady });
    assert.deepEqual([move.from, move.to], ['a1', 'a8'], `level ${level}`);
  }
});

test('低难度不会白送重子，仍然会吃掉能吃的棋子', () => {
  // 白后 d1 与黑车 d8 同线：沿 d 线随便走会被车吃掉，只有 Qxd8 是好棋。
  const fen = '3r3k/8/8/8/8/8/7P/3Q3K w - - 0 1';
  const move = chooseMove(fen, { ...LEVELS[1], random: steady });
  assert.deepEqual([move.from, move.to], ['d1', 'd8']);
});

test('评估从白方视角计算子力与位置，深搜受节点上限约束仍返回合法走法', () => {
  const start = new Chess();
  assert.equal(evaluate(start), 0);
  const material = new Chess('4k3/8/8/8/8/8/8/4K2Q w - - 0 1');
  assert.ok(evaluate(material) > 800);
  const stats = { nodes: 0 };
  const move = chooseMove(start.fen(), { depth: 5, nodeLimit: 40, quiescence: 1, random: steady, stats });
  assert.ok(isLegal(start.fen(), move));
  assert.ok(stats.nodes > 0);
});

test('分析接口返回合法建议、行动方视角评分和完成深度', () => {
  const start = new Chess().fen();
  const white = analyzePosition(start, { depth: 2, timeLimitMs: 0 });
  assert.equal(white.failed, false);
  assert.equal(white.terminal, null);
  assert.ok(white.bestMove);
  assert.ok(isLegal(start, white.bestMove));
  assert.equal(Number.isFinite(white.score), true);
  assert.ok(white.completedDepth >= 1);
  assert.ok(white.nodes > 0);

  const blackUp = '4k3/8/8/8/8/8/8/4K2q b - - 0 1';
  const black = analyzePosition(blackUp, { depth: 1, timeLimitMs: 0 });
  assert.ok(black.score > 800, `黑方视角应领先，实际 ${black.score}`);
});

test('分析接口区分将死、逼和与预算耗尽', () => {
  const mate = analyzePosition('6k1/5ppp/8/8/8/8/8/R6K w - - 0 1', { depth: 2, timeLimitMs: 0 });
  assert.deepEqual(mate.bestMove, { from: 'a1', to: 'a8' });
  assert.ok(mate.mateIn >= 1);
  assert.equal(mate.score > 90000, true);

  const mated = analyzePosition('7k/6Q1/6K1/8/8/8/8/8 b - - 0 1');
  assert.equal(mated.bestMove, null);
  assert.equal(mated.score, null);
  assert.equal(mated.terminal, 'checkmate');

  const stalemate = analyzePosition('7k/5Q2/6K1/8/8/8/8/8 b - - 0 1');
  assert.equal(stalemate.terminal, 'stalemate');

  const failed = analyzePosition(new Chess().fen(), {
    depth: 5,
    quiescence: 2,
    nodeLimit: 1,
    timeLimitMs: 1,
  });
  assert.equal(failed.failed, true);
  assert.equal(failed.bestMove, null);
  assert.equal(failed.completedDepth, 0);
});

test('固定局面集：每档返回合法走法，终局返回空，特殊走法与两步将杀符合预期', () => {
  for (const level of [1, 2, 3]) {
    for (const position of CALIBRATION_POSITIONS) {
      if (position.levels && !position.levels.includes(level)) continue;
      const label = `档位 ${level} / ${position.id}`;
      const move = chooseMove(position.fen, { ...LEVELS[level], random: steady });
      if (position.expectNull) {
        assert.equal(move, null, label);
        continue;
      }
      assert.ok(move, label);
      assert.ok(isLegal(position.fen, move), `${label} 返回非法走法 ${JSON.stringify(move)}`);
      if (Array.isArray(position.allowed)) {
        assert.ok(position.allowed.includes(moveKey(move)), `${label} 选择了 ${moveKey(move)}`);
      }
    }
  }
});

class FakeWorker {
  constructor() {
    this.messages = [];
    this.terminated = false;
  }
  postMessage(message) {
    this.messages.push(message);
  }
  terminate() {
    this.terminated = true;
  }
}

test('客户端只接受最新请求的结果，旧响应被丢弃', async () => {
  const worker = new FakeWorker();
  const client = new EngineClient(() => worker);
  const stale = client.request(FEN_A, 1);
  const current = client.request(FEN_B, 2);
  await assert.rejects(stale, /取消/);
  worker.onmessage({ data: { id: 1, move: { from: 'a1', to: 'a2' } } });
  worker.onmessage({ data: { id: 2, move: { from: 'b1', to: 'b2' } } });
  assert.deepEqual(await current, { from: 'b1', to: 'b2' });
});

test('取消和超时都会拒绝请求并终止工作线程', async () => {
  const worker = new FakeWorker();
  const client = new EngineClient(() => worker, { timeoutMs: 5 });
  const pending = client.request(FEN_A, 1);
  client.cancel();
  await assert.rejects(pending, /取消/);
  assert.equal(worker.terminated, true);

  const timedOut = client.request(FEN_A, 1);
  await assert.rejects(timedOut, /超时/);
});

test('工作线程报错时拒绝请求，下一次请求会重新创建线程', async () => {
  const workers = [];
  const client = new EngineClient(() => {
    const worker = new FakeWorker();
    workers.push(worker);
    return worker;
  });
  const pending = client.request(FEN_A, 1);
  workers[0].onerror({ message: 'boom' });
  await assert.rejects(pending, /boom/);
  assert.equal(workers[0].terminated, true);
  const next = client.request(FEN_B, 2);
  workers[1].onmessage({ data: { id: 2, move: { from: 'e2', to: 'e4' } } });
  assert.deepEqual(await next, { from: 'e2', to: 'e4' });
});

test('连续请求复用空闲的工作线程，只有搜索进行中才会重建', async () => {
  const workers = [];
  const client = new EngineClient(() => {
    const worker = new FakeWorker();
    workers.push(worker);
    return worker;
  });
  const first = client.request(FEN_A, 1);
  workers[0].onmessage({ data: { id: 1, move: { from: 'e2', to: 'e4' } } });
  await first;
  const second = client.request(FEN_B, 1);
  workers[0].onmessage({ data: { id: 2, move: { from: 'e7', to: 'e5' } } });
  await second;
  assert.equal(workers.length, 1);
  assert.equal(workers[0].terminated, false);
});

class FakeStockfishWorker {
  constructor() {
    this.commands = [];
    this.terminated = false;
    this.onmessage = null;
    this.onerror = null;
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

async function readyClient(client, getWorker) {
  const ready = client.warmup();
  const worker = getWorker();
  worker.emit('uciok');
  worker.emit('readyok');
  assert.equal(await ready, true);
  return worker;
}

test('中等和最高难度走子与分析交给 Stockfish，只解析对应结果且旧回复被丢弃', async () => {
  const local = new FakeWorker();
  const stockfish = new FakeStockfishWorker();
  const client = new EngineClient(() => local, { stockfish: () => stockfish });
  await readyClient(client, () => stockfish);

  const move = client.request(FEN_A, 2);
  assert.ok(stockfish.commands.includes('setoption name Skill Level value 3'));
  assert.ok(stockfish.commands.includes(`position fen ${FEN_A}`));
  assert.equal(stockfish.commands.at(-1), 'go movetime 500');
  const analysis = client.analyze(FEN_A);
  await assert.rejects(move, /取消/);
  assert.ok(stockfish.commands.includes('stop'), '取消时应发送 stop');
  assert.equal(stockfish.terminated, false, '取消不应终止 Stockfish 线程');
  // The new analysis starts only after the stopped search reports its late bestmove.
  stockfish.emit('info depth 8 score cp 30 nodes 900');
  stockfish.emit('bestmove e2e4');
  await Promise.resolve();
  assert.equal(stockfish.commands.at(-1), 'go depth 14 movetime 1500');
  stockfish.emit('info depth 14 score cp -34 nodes 63435 pv f1c4 d8e7');
  stockfish.emit('bestmove f1c4 ponder d8e7');
  const payload = await analysis;
  assert.deepEqual(payload.bestMove, { from: 'f1', to: 'c4' });
  assert.equal(payload.score, -34);
  assert.equal(payload.completedDepth, 14);
  assert.equal(payload.nodes, 63435);
  assert.equal(local.messages.length, 0, 'Stockfish 可用时不应使用自研引擎');
});

test('未进入陪练页时不加载 Stockfish，中等难度直接使用自研引擎', async () => {
  const local = new FakeWorker();
  let created = 0;
  const client = new EngineClient(() => local, {
    stockfish: () => {
      created++;
      return new FakeStockfishWorker();
    },
  });
  const move = client.request(FEN_A, 2);
  assert.equal(created, 0);
  assert.equal(local.messages.at(-1).level, 2);
  local.onmessage({ data: { id: local.messages.at(-1).id, move: { from: 'g1', to: 'f3' } } });
  assert.deepEqual(await move, { from: 'g1', to: 'f3' });
  assert.equal(await client.analyze(FEN_A), null);
  assert.equal(created, 0);
});

test('Stockfish 握手失败时走法退回自研引擎，分析只保留规则事实', async () => {
  const local = new FakeWorker();
  const stockfish = [];
  const client = new EngineClient(() => local, {
    stockfish: () => {
      const worker = new FakeStockfishWorker();
      stockfish.push(worker);
      return worker;
    },
  });
  const ready = client.warmup();
  stockfish[0].onerror({ message: '引擎文件加载失败' });
  assert.equal(await ready, false);
  const move = client.request(FEN_A, 2);
  assert.equal(stockfish.length, 1);
  assert.equal(local.messages.at(-1).level, 2);
  local.onmessage({ data: { id: local.messages.at(-1).id, move: { from: 'g1', to: 'f3' } } });
  assert.deepEqual(await move, { from: 'g1', to: 'f3' });
  assert.equal(await client.analyze(FEN_A), null);
  assert.equal(local.messages.length, 1, '分析退回时不应使用自研引擎');
});

test('Stockfish 请求超时后终止线程并退回自研引擎，下一次请求会重建线程', async () => {
  const local = new FakeWorker();
  const stockfish = [];
  const client = new EngineClient(() => local, {
    timeoutMs: 20,
    stockfish: () => {
      const worker = new FakeStockfishWorker();
      stockfish.push(worker);
      return worker;
    },
  });
  await readyClient(client, () => stockfish[0]);
  const move = client.request(FEN_A, 3);
  await new Promise((resolve) => setTimeout(resolve, 40));
  assert.equal(stockfish[0].terminated, true);
  assert.equal(local.messages.at(-1).level, 3);
  local.onmessage({ data: { id: local.messages.at(-1).id, move: { from: 'e7', to: 'e5' } } });
  assert.deepEqual(await move, { from: 'e7', to: 'e5' });

  const next = client.request(FEN_B, 3);
  assert.equal(stockfish.length, 2, '超时后下一次请求应重新创建 Stockfish 线程');
  assert.deepEqual(stockfish[1].commands, ['uci']);
  stockfish[1].emit('uciok');
  stockfish[1].emit('readyok');
  await Promise.resolve();
  stockfish[1].emit('bestmove d2d4');
  assert.deepEqual(await next, { from: 'd2', to: 'd4' });
});

test('分析请求超时后终止 Stockfish 并只保留规则事实', async () => {
  const local = new FakeWorker();
  let stockfish;
  const client = new EngineClient(() => local, {
    timeoutMs: 20,
    stockfish: () => (stockfish = new FakeStockfishWorker()),
  });
  await readyClient(client, () => stockfish);
  const analysis = client.analyze(FEN_A);
  await new Promise((resolve) => setTimeout(resolve, 40));
  assert.equal(await analysis, null);
  assert.equal(stockfish.terminated, true);
  assert.equal(local.messages.length, 0);
});

test('终止客户端会关闭 Stockfish 线程，再次预热时重新创建', async () => {
  const stockfish = [];
  const client = new EngineClient(() => new FakeWorker(), {
    stockfish: () => {
      const worker = new FakeStockfishWorker();
      stockfish.push(worker);
      return worker;
    },
  });
  await readyClient(client, () => stockfish[0]);
  const move = client.request(FEN_A, 2);
  client.terminate();
  await assert.rejects(move, /取消/);
  assert.equal(stockfish[0].terminated, true);
  const ready = client.warmup();
  assert.equal(stockfish.length, 2);
  stockfish[1].emit('uciok');
  stockfish[1].emit('readyok');
  assert.equal(await ready, true);
});
