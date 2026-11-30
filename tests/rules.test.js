import { test } from 'node:test';
import assert from 'node:assert/strict';
import { RulesGame } from '../src/rules.js';

test('王安全：将军时不能走到攻击线上，可移王应将', () => {
  const game = new RulesGame('k3r3/8/8/8/8/8/8/4K3 w - - 0 1');
  assert.equal(game.inCheck, true);
  const before = game.fen;
  assert.equal(game.move('e1', 'e2'), null);
  assert.equal(game.fen, before);
  assert.ok(game.move('e1', 'd1'));
  assert.equal(game.inCheck, false);
});
test('非法走法不改变局面，对局历史可恢复并继续', () => {
  const game = new RulesGame();
  const initial = game.fen;
  assert.equal(game.move('e2', 'e5'), null);
  assert.equal(game.fen, initial);
  assert.ok(game.move('e2', 'e4'));
  assert.ok(game.move('e7', 'e5'));
  const restored = RulesGame.restore(game.snapshot());
  assert.equal(restored.fen, game.fen);
  assert.equal(restored.turn, 'w');
  assert.ok(restored.undo());
  assert.equal(restored.turn, 'b');
});
test('拒绝格式错误或包含非法走法的存档', () => {
  assert.throws(() => new RulesGame('not a fen'));
  assert.throws(() => RulesGame.restore({ version: 1, initialFen: null, moves: [{ from: 'e2', to: 'e5' }] }));
});

test('王车易位：不得经过受攻击的格子，合法易位后正确移动车', () => {
  const blocked = new RulesGame('k4r2/8/8/8/8/8/8/4K2R w K - 0 1');
  const before = blocked.fen;
  assert.equal(blocked.move('e1', 'g1'), null);
  assert.equal(blocked.fen, before);
  const clear = new RulesGame('k7/8/8/8/8/8/8/4K2R w K - 0 1');
  assert.ok(clear.move('e1', 'g1'));
  assert.equal(clear.pieceAt('g1').type, 'k');
  assert.equal(clear.pieceAt('f1').type, 'r');
  assert.equal(RulesGame.restore(clear.snapshot()).fen, clear.fen);
});
test('吃过路兵：正常吃子与暴露本方王的非法吃子', () => {
  const normal = new RulesGame('k7/8/8/3pP3/8/8/8/7K w - d6 0 1');
  assert.ok(normal.move('e5', 'd6'));
  assert.equal(normal.pieceAt('d5'), null);
  assert.equal(normal.pieceAt('d6').type, 'p');
  assert.equal(RulesGame.restore(normal.snapshot()).fen, normal.fen);
  const pinned = new RulesGame('k3r3/8/8/3pP3/8/8/8/4K3 w - d6 0 1');
  const before = pinned.fen;
  assert.equal(pinned.move('e5', 'd6'), null);
  assert.equal(pinned.fen, before);
});
test('兵可选择四种升变，未指定选择不得自动落子', () => {
  for (const promotion of ['q', 'r', 'b', 'n']) {
    const game = new RulesGame('7k/P7/8/8/8/8/8/7K w - - 0 1');
    const before = game.fen;
    assert.equal(game.move('a7', 'a8'), null);
    assert.equal(game.fen, before);
    assert.ok(game.move('a7', 'a8', promotion));
    assert.equal(game.pieceAt('a8').type, promotion);
    assert.equal(RulesGame.restore(game.snapshot()).pieceAt('a8').type, promotion);
  }
});
test('三次重复可供申请，恢复完整历史后仍可判断', () => {
  const game = new RulesGame();
  const cycle = [
    ['g1', 'f3'],
    ['g8', 'f6'],
    ['f3', 'g1'],
    ['f6', 'g8'],
  ];
  for (let i = 0; i < 2; i++) for (const [from, to] of cycle) assert.ok(game.move(from, to));
  assert.equal(game.canClaimThreefold, true);
  const restored = RulesGame.restore(game.snapshot());
  assert.equal(restored.canClaimThreefold, true);
  assert.ok(restored.move('e2', 'e4'));
});
test('区分将死、逼和与仅有基本棋子无法将死', () => {
  assert.equal(new RulesGame('7k/6Q1/6K1/8/8/8/8/8 b - - 0 1').status.result, 'checkmate');
  assert.equal(new RulesGame('7k/5Q2/6K1/8/8/8/8/8 b - - 0 1').status.result, 'stalemate');
  assert.equal(new RulesGame('7k/8/8/8/8/8/8/K7 w - - 0 1').status.result, 'insufficient_material');
});
test('五十步可申请，七十五步自动和棋，将死优先', () => {
  const claimable = new RulesGame('7k/8/8/8/8/8/8/KR6 w - - 100 1');
  assert.equal(claimable.status.result, null);
  assert.equal(claimable.status.canClaimFiftyMoves, true);
  assert.equal(new RulesGame('7k/8/8/8/8/8/8/KR6 w - - 150 1').status.result, 'seventy_five_moves');
  assert.equal(new RulesGame('7k/6Q1/6K1/8/8/8/8/8 b - - 150 1').status.result, 'checkmate');
});
test('五次重复自动和棋，三次重复仅可申请，刷新恢复历史不改变结果', () => {
  const game = new RulesGame();
  const cycle = [
    ['g1', 'f3'],
    ['g8', 'f6'],
    ['f3', 'g1'],
    ['f6', 'g8'],
  ];
  for (let i = 0; i < 2; i++) for (const [from, to] of cycle) assert.ok(game.move(from, to));
  assert.equal(game.status.result, null);
  assert.equal(game.status.canClaimThreefold, true);
  for (let i = 0; i < 2; i++) for (const [from, to] of cycle) assert.ok(game.move(from, to));
  assert.equal(game.status.result, 'fivefold_repetition');
  assert.deepEqual(RulesGame.restore(game.snapshot()).status, game.status);
});
test('易位受限的三种原因：无权利、正被将军、穿越受攻击格', () => {
  const moved = new RulesGame('k7/8/8/8/8/8/8/4K3 w - - 0 1');
  assert.deepEqual(moved.castleStatus('w', 'k'), { ok: false, reason: 'castleRights' });
  const checked = new RulesGame('k3r3/8/8/8/8/8/8/4K2R w K - 0 1');
  assert.deepEqual(checked.castleStatus('w', 'k'), { ok: false, reason: 'castleCheck' });
  const through = new RulesGame('k4r2/8/8/8/8/8/8/4K2R w K - 0 1');
  assert.deepEqual(through.castleStatus('w', 'k'), { ok: false, reason: 'castlePath' });
  const clear = new RulesGame('k7/8/8/8/8/8/8/4K2R w K - 0 1');
  assert.deepEqual(clear.castleStatus('w', 'k'), { ok: true, reason: null });
});
test('过路兵目标格随局面暴露，用于时机说明', () => {
  const fresh = new RulesGame('4k3/8/8/3Pp3/8/8/8/4K3 w - e6 0 1');
  assert.equal(fresh.epSquare, 'e6');
  fresh.move('d5', 'd6');
  assert.equal(fresh.epSquare, null);
});
