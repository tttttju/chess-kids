import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Chess } from 'chess.js';
import { chooseMove, evaluate, analyzePosition, LEVELS } from '../src/engine-search.js';
import { EngineClient } from '../src/engine.js';
import { CALIBRATION_POSITIONS, moveKey } from './engine-positions.js';

const steady = () => 0.5;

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
  const stale = client.request('fen-1', 1);
  const current = client.request('fen-2', 2);
  await assert.rejects(stale, /取消/);
  worker.onmessage({ data: { id: 1, move: { from: 'a1', to: 'a2' } } });
  worker.onmessage({ data: { id: 2, move: { from: 'b1', to: 'b2' } } });
  assert.deepEqual(await current, { from: 'b1', to: 'b2' });
});

test('取消和超时都会拒绝请求并终止工作线程', async () => {
  const worker = new FakeWorker();
  const client = new EngineClient(() => worker, { timeoutMs: 5 });
  const pending = client.request('fen', 1);
  client.cancel();
  await assert.rejects(pending, /取消/);
  assert.equal(worker.terminated, true);

  const timedOut = client.request('fen', 1);
  await assert.rejects(timedOut, /超时/);
});

test('工作线程报错时拒绝请求，下一次请求会重新创建线程', async () => {
  const workers = [];
  const client = new EngineClient(() => {
    const worker = new FakeWorker();
    workers.push(worker);
    return worker;
  });
  const pending = client.request('fen', 1);
  workers[0].onerror({ message: 'boom' });
  await assert.rejects(pending, /boom/);
  assert.equal(workers[0].terminated, true);
  const next = client.request('fen', 2);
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
  const first = client.request('fen-1', 1);
  workers[0].onmessage({ data: { id: 1, move: { from: 'e2', to: 'e4' } } });
  await first;
  const second = client.request('fen-2', 1);
  workers[0].onmessage({ data: { id: 2, move: { from: 'e7', to: 'e5' } } });
  await second;
  assert.equal(workers.length, 1);
  assert.equal(workers[0].terminated, false);
});

test('客户端区分走子与分析请求，并只解析对应结果', async () => {
  const workers = [];
  const client = new EngineClient(() => {
    const worker = new FakeWorker();
    workers.push(worker);
    return worker;
  });
  const move = client.request('fen-1', 1);
  const analysis = client.analyze('fen-1');
  await assert.rejects(move, /取消/);
  assert.equal(workers[1].messages.at(-1).type, 'analyze');
  const payload = { bestMove: { from: 'e2', to: 'e4' }, score: 120, completedDepth: 3 };
  workers[1].onmessage({ data: { id: 2, analysis: payload } });
  assert.deepEqual(await analysis, payload);
});
