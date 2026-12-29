import { test } from 'node:test';
import assert from 'node:assert/strict';
import { RulesGame } from '../src/rules.js';
import { DiagramBoard } from '../src/diagram.js';
import { lessons } from '../src/courses.js';
import { LearningSession } from '../src/session.js';
import {
  causalForUnsafeMove,
  causalForPracticeHang,
  causalForAttackedSquare,
  causalForCastleBlocked,
  causalForPin,
  causalForCheck,
  causalForBlockedRay,
  causalForTacticSuccess,
  deriveStuckPieceCausal,
  deriveLessonCausal,
} from '../src/causal.js';
import { squareCenter, renderCausalOverlay, clearCausalOverlay } from '../src/ui/board-view.js';

const memory = () => {
  const map = new Map();
  return { map, getItem: (key) => map.get(key) ?? null, setItem: (key, value) => map.set(key, value) };
};

test('场景1：送子或不安全吃子生成红箭头与可重放的 counterDemo，优先选最低子力反吃', () => {
  // White queen on d1 captures d3, which is defended by both black pawn e4 and black rook d8.
  const board = new RulesGame('3rk3/8/8/8/4p3/3p4/8/3Q3K w - - 0 1');
  const causal = causalForUnsafeMove(board, 'd1', 'd3');
  assert.equal(causal.kind, 'hang');
  assert.deepEqual(causal.squares, [{ square: 'd3', tone: 'danger' }]);
  assert.equal(causal.arrows[0].from, 'e4');
  assert.equal(causal.arrows[0].to, 'd3');
  assert.equal(causal.arrows[0].tone, 'danger');
  assert.ok(causal.counterDemo);
  assert.deepEqual(causal.counterDemo.tryMove, { from: 'd1', to: 'd3' });
  assert.deepEqual(causal.counterDemo.replyMove, { from: 'e4', to: 'd3' });

  // Verify counterDemo tryMove + replyMove are both strictly legal on a clone.
  const probe = board.clone();
  assert.ok(probe.move(causal.counterDemo.tryMove.from, causal.counterDemo.tryMove.to));
  assert.ok(probe.move(causal.counterDemo.replyMove.from, causal.counterDemo.replyMove.to));
  assert.equal(probe.pieceAt('d3')?.color, 'b');

  // Safe move returns null.
  assert.equal(causalForUnsafeMove(board, 'd1', 'a1'), null);

  // Practice helper works symmetrically for Black moving into a white pawn capture.
  const blackTurn = new RulesGame('4k3/8/4n3/8/3P4/8/8/4K3 b - - 0 1');
  const blackHang = causalForPracticeHang(blackTurn, 'e6', 'c5');
  assert.equal(blackHang.kind, 'hang');
  assert.equal(blackHang.arrows[0].from, 'd4');
  assert.equal(blackHang.arrows[0].to, 'c5');
  assert.deepEqual(blackHang.counterDemo.tryMove, { from: 'e6', to: 'c5' });
  assert.deepEqual(blackHang.counterDemo.replyMove, { from: 'd4', to: 'c5' });

  // Post-move attacked-square helper returns danger arrow without counterDemo.
  const after = board.clone();
  after.move('d1', 'd3');
  const post = causalForAttackedSquare(after, 'd3');
  assert.equal(post.kind, 'hang');
  assert.equal(post.arrows[0].from, 'e4');
  assert.equal(post.arrows[0].to, 'd3');
  assert.equal(post.counterDemo, null);
});

test('场景2：易位受攻击与易位路径被棋子阻挡分别生成朱砂箭头与古铜虚线', () => {
  // f1 attacked by black rook on f3.
  const attacked = new RulesGame('4k3/8/8/8/8/3Q1r2/8/4K2R w K - 0 1');
  const c1 = causalForCastleBlocked(attacked, 'e1', 'g1');
  assert.equal(c1.kind, 'castle-blocked');
  assert.deepEqual(c1.arrows, [{ from: 'f3', to: 'f1', tone: 'danger' }]);
  assert.deepEqual(c1.squares, [{ square: 'f1', tone: 'danger' }]);
  assert.equal(c1.counterDemo, null);

  // Blocked by friendly knight on g1 (no enemy attack).
  const blocked = new RulesGame('4k3/8/8/8/8/8/8/4K1NR w K - 0 1');
  const c2 = causalForCastleBlocked(blocked, 'e1', 'g1');
  assert.equal(c2.kind, 'castle-blocked');
  assert.deepEqual(c2.arrows, [{ from: 'e1', to: 'g1', tone: 'block', dashed: true }]);
  assert.deepEqual(c2.squares, [{ square: 'g1', tone: 'block' }]);

  // Queenside blocked on d1 and b1: arrow points to nearest blocker d1, rings mark both.
  const qBlocked = new RulesGame('4k3/8/8/8/8/8/8/RN1QK3 w Q - 0 1');
  const c3 = causalForCastleBlocked(qBlocked, 'e1', 'c1');
  assert.equal(c3.kind, 'castle-blocked');
  assert.deepEqual(c3.arrows, [{ from: 'e1', to: 'd1', tone: 'block', dashed: true }]);
  assert.deepEqual(c3.squares, [
    { square: 'd1', tone: 'block' },
    { square: 'b1', tone: 'block' },
  ]);

  // Lost castling rights with clear, unattacked path yields null.
  const noRights = new RulesGame('4k3/8/8/8/8/8/8/4K2R w - - 0 1');
  assert.equal(causalForCastleBlocked(noRights, 'e1', 'g1'), null);
});

test('场景3：绝对牵制在点中僵死棋子及试图离开牵制线时均返回牵制虚线', () => {
  // White knight on e2 is absolutely pinned to white king e1 by black rook e8 (0 legal moves).
  const stuckPin = new RulesGame('4r2k/8/8/8/8/8/4N3/4K3 w - - 0 1');
  assert.equal(stuckPin.legalMoves('e2').length, 0);
  const fromTap = deriveStuckPieceCausal(stuckPin, 'e2');
  assert.equal(fromTap.kind, 'pin');
  assert.deepEqual(fromTap.arrows, [
    { from: 'e8', to: 'e2', tone: 'block', dashed: true },
    { from: 'e2', to: 'e1', tone: 'block', dashed: true },
  ]);
  assert.deepEqual(fromTap.squares, [
    { square: 'e2', tone: 'pin' },
    { square: 'e1', tone: 'danger' },
  ]);

  // White rook on e2 is pinned along e-file; it can move along e-file, but moving to a2 is illegal due to pin.
  const partialPin = new RulesGame('4r2k/8/8/8/8/8/4R3/4K3 w - - 0 1');
  assert.ok(partialPin.legalMoves('e2').length > 0);
  const offRay = deriveLessonCausal({
    boardBefore: partialPin,
    boardAfter: partialPin,
    goal: { type: 'reach', square: 'a2' },
    from: 'e2',
    to: 'a2',
    result: { status: 'illegal' },
  });
  assert.equal(offRay.kind, 'pin');
  assert.deepEqual(offRay.arrows, [
    { from: 'e8', to: 'e2', tone: 'block', dashed: true },
    { from: 'e2', to: 'e1', tone: 'block', dashed: true },
  ]);

  // Unpinned piece returns null.
  const free = new RulesGame('7k/8/8/8/8/8/4R3/4K3 w - - 0 1');
  assert.equal(causalForPin(free, 'e2'), null);
});

test('场景4：被将军时（含双将）非法走法标出全部将军棋子指向己方王', () => {
  // Single check by black rook on e8.
  const singleCheck = new RulesGame('4r2k/8/8/8/8/8/8/R3K3 w - - 0 1');
  const c1 = causalForCheck(singleCheck);
  assert.equal(c1.kind, 'check');
  assert.deepEqual(c1.arrows, [{ from: 'e8', to: 'e1', tone: 'danger' }]);
  assert.deepEqual(c1.squares, [
    { square: 'e8', tone: 'danger' },
    { square: 'e1', tone: 'danger' },
  ]);

  // Double check: black rook on e8 AND black bishop on b4 both check white king e1.
  const doubleCheck = new RulesGame('4r2k/8/8/8/1b6/8/8/R3K3 w - - 0 1');
  const c2 = deriveLessonCausal({
    boardBefore: doubleCheck,
    boardAfter: doubleCheck,
    goal: { type: 'escape-check' },
    from: 'a1',
    to: 'a2',
    result: { status: 'illegal' },
  });
  assert.equal(c2.kind, 'check');
  assert.deepEqual(c2.arrows, [
    { from: 'b4', to: 'e1', tone: 'danger' },
    { from: 'e8', to: 'e1', tone: 'danger' },
  ]);
  assert.deepEqual(c2.squares, [
    { square: 'b4', tone: 'danger' },
    { square: 'e8', tone: 'danger' },
    { square: 'e1', tone: 'danger' },
  ]);
});

test('场景5：直线/斜线棋子被阻挡在示意棋盘与实战棋盘上均指向第一个挡路棋子', () => {
  // DiagramBoard: rook on a1 trying to reach a7 with two blockers at a3 and a5 -> first blocker is a3.
  const diagram = new DiagramBoard({ a1: 'R', a3: 'P', a5: 'p' });
  const dRook = causalForBlockedRay(diagram, 'a1', 'a7');
  assert.equal(dRook.kind, 'blocked-ray');
  assert.deepEqual(dRook.arrows, [{ from: 'a1', to: 'a3', tone: 'block', dashed: true }]);
  assert.deepEqual(dRook.squares, [{ square: 'a3', tone: 'block' }]);

  // DiagramBoard: knight jumps over blockers -> null.
  const dKnight = new DiagramBoard({ b1: 'N', b2: 'P', c2: 'P' });
  assert.equal(causalForBlockedRay(dKnight, 'b1', 'c3'), null);

  // RulesGame: bishop on c1 blocked by white pawn on d2 trying to reach f4.
  const legal = new RulesGame('4k3/8/8/8/8/8/3P4/2B1K3 w - - 0 1');
  const lBishop = causalForBlockedRay(legal, 'c1', 'f4');
  assert.equal(lBishop.kind, 'blocked-ray');
  assert.deepEqual(lBishop.arrows, [{ from: 'c1', to: 'd2', tone: 'block', dashed: true }]);
  assert.deepEqual(lBishop.squares, [{ square: 'd2', tone: 'block' }]);
});

test('场景6：战术通关（捉双/牵制/串击/闪击）生成金色战术箭头指向真实目标', () => {
  // Fork: knight-fork-king (r3k3/5p2/8/3N4/8/8/8/4K3 w - - 0 1) -> Nd5-c7+
  const forkBefore = new RulesGame('r3k3/5p2/8/3N4/8/8/8/4K3 w - - 0 1');
  const forkAfter = forkBefore.clone();
  const forkMove = forkAfter.move('d5', 'c7');
  const forkCausal = causalForTacticSuccess({
    boardBefore: forkBefore,
    boardAfter: forkAfter,
    goal: { type: 'tactic', kind: 'fork' },
    move: forkMove,
  });
  assert.equal(forkCausal.kind, 'tactic-success');
  assert.deepEqual(forkCausal.arrows, [
    { from: 'c7', to: 'e8', tone: 'tactic' },
    { from: 'c7', to: 'a8', tone: 'tactic' },
  ]);

  // Pin: pin-absolute (4k3/8/4q3/8/8/8/8/R4K2 w - - 0 1) -> Ra1-e1
  const pinBefore = new RulesGame('4k3/8/4q3/8/8/8/8/R4K2 w - - 0 1');
  const pinAfter = pinBefore.clone();
  const pinMove = pinAfter.move('a1', 'e1');
  const pinCausal = causalForTacticSuccess({
    boardBefore: pinBefore,
    boardAfter: pinAfter,
    goal: { type: 'tactic', kind: 'pin' },
    move: pinMove,
  });
  assert.equal(pinCausal.kind, 'tactic-success');
  assert.deepEqual(pinCausal.arrows, [
    { from: 'e1', to: 'e6', tone: 'tactic' },
    { from: 'e6', to: 'e8', tone: 'tactic' },
  ]);
  assert.deepEqual(pinCausal.squares, [
    { square: 'e6', tone: 'tactic' },
    { square: 'e8', tone: 'tactic' },
  ]);

  // Skewer: skewer-king (6r1/5k2/8/8/8/8/2B5/4K3 w - - 0 1) -> Bc2-b3+
  const skewerBefore = new RulesGame('6r1/5k2/8/8/8/8/2B5/4K3 w - - 0 1');
  const skewerAfter = skewerBefore.clone();
  const skewerMove = skewerAfter.move('c2', 'b3');
  const skewerCausal = causalForTacticSuccess({
    boardBefore: skewerBefore,
    boardAfter: skewerAfter,
    goal: { type: 'tactic', kind: 'skewer' },
    move: skewerMove,
  });
  assert.equal(skewerCausal.kind, 'tactic-success');
  assert.deepEqual(skewerCausal.arrows, [
    { from: 'b3', to: 'f7', tone: 'tactic' },
    { from: 'f7', to: 'g8', tone: 'tactic' },
  ]);

  // Discovered: discovered-attack (4k3/4r3/8/8/4N3/8/8/4R1K1 w - - 0 1) -> Ne4-d6+
  const discBefore = new RulesGame('4k3/4r3/8/8/4N3/8/8/4R1K1 w - - 0 1');
  const discAfter = discBefore.clone();
  const discMove = discAfter.move('e4', 'd6');
  const discCausal = causalForTacticSuccess({
    boardBefore: discBefore,
    boardAfter: discAfter,
    goal: { type: 'tactic', kind: 'discovered' },
    move: discMove,
  });
  assert.equal(discCausal.kind, 'tactic-success');
  assert.deepEqual(discCausal.arrows, [
    { from: 'e1', to: 'e7', tone: 'tactic' },
    { from: 'd6', to: 'e8', tone: 'tactic' },
  ]);
});

test('SVG 中心坐标映射在白方视角与黑方翻转视角下均准确', () => {
  assert.deepEqual(squareCenter('a1', false), { x: 50, y: 750 });
  assert.deepEqual(squareCenter('h8', false), { x: 750, y: 50 });
  assert.deepEqual(squareCenter('e4', false), { x: 450, y: 450 });
  assert.deepEqual(squareCenter('a8', false), { x: 50, y: 50 });
  assert.deepEqual(squareCenter('h1', false), { x: 750, y: 750 });

  assert.deepEqual(squareCenter('a1', true), { x: 750, y: 50 });
  assert.deepEqual(squareCenter('h8', true), { x: 50, y: 750 });
  assert.deepEqual(squareCenter('e4', true), { x: 350, y: 350 });
  assert.deepEqual(squareCenter('a8', true), { x: 750, y: 750 });
  assert.deepEqual(squareCenter('h1', true), { x: 50, y: 50 });

  assert.equal(squareCenter('z9', false), null);
});

test('LearningSession 正确写入与清空 lastCausal 且绝不污染已保存的 record.moves', (t) => {
  const app = new LearningSession(memory());

  // 1) Unsafe capture in safe-capture lesson populates hang + counterDemo without mutating moves.
  app.select('safe-capture-quiz');
  app.click('d1');
  app.click('d5'); // defended by e6 pawn
  assert.equal(app.solved, false);
  assert.deepEqual(app.record.moves, []);
  assert.equal(app.lastCausal?.kind, 'hang');
  assert.equal(app.lastCausal.arrows[0].from, 'e6');
  assert.equal(app.lastCausal.arrows[0].to, 'd5');
  assert.deepEqual(app.lastCausal.counterDemo, {
    tryMove: { from: 'd1', to: 'd5' },
    replyMove: { from: 'e6', to: 'd5' },
  });

  // Hint clears lastCausal.
  app.hint();
  assert.equal(app.lastCausal, null);

  // 2) Castling through attack populates castle-blocked.
  app.select('castle-safety');
  assert.equal(app.lastCausal, null);
  app.click('e1');
  app.click('g1');
  assert.deepEqual(app.record.moves, []);
  assert.equal(app.lastCausal?.kind, 'castle-blocked');
  assert.equal(app.lastCausal.arrows[0].from, 'f3');
  assert.equal(app.lastCausal.arrows[0].to, 'f1');

  // clearCausal clears it cleanly.
  app.clearCausal();
  assert.equal(app.lastCausal, null);

  // 3) Tactic solved populates tactic-success, restart clears it.
  app.select('knight-fork-king');
  app.click('d5');
  app.click('c7');
  assert.equal(app.solved, true);
  assert.equal(app.lastCausal?.kind, 'tactic-success');
  assert.equal(app.lastCausal.arrows.length, 2);
  app.restart();
  assert.equal(app.lastCausal, null);

  // 4) Tapping a stuck pinned piece populates pin without counting an error or saving moves.
  const pinCourse = {
    ...lessons.find((c) => c.id === 'pin-absolute'),
    id: 'w2-stuck-pin-test',
    practice: { fen: '4r2k/8/8/8/8/8/4N3/4K3 w - - 0 1', goal: { type: 'escape-check' } },
    check: { fen: '4r2k/8/8/8/8/8/4N3/4K3 w - - 0 1', goal: { type: 'escape-check' } },
  };
  lessons.push(pinCourse);
  t.after(() => lessons.pop());
  app.select('w2-stuck-pin-test');
  app.click('e2');
  assert.equal(app.record.errors, 0);
  assert.deepEqual(app.record.moves, []);
  assert.equal(app.lastCausal?.kind, 'pin');
  assert.deepEqual(app.lastCausal.arrows, [
    { from: 'e8', to: 'e2', tone: 'block', dashed: true },
    { from: 'e2', to: 'e1', tone: 'block', dashed: true },
  ]);
});

test('renderCausalOverlay 与 clearCausalOverlay 正确构建和清理 SVG 叠加层', (t) => {
  const makeNode = (tag) => {
    const node = {
      tag,
      attrs: new Map(),
      dataset: {},
      children: [],
      parent: null,
      setAttribute(name, value) {
        this.attrs.set(name, value);
      },
      append(...items) {
        for (const item of items) {
          item.parent = this;
          this.children.push(item);
        }
      },
      remove() {
        if (!this.parent) return;
        this.parent.children = this.parent.children.filter((c) => c !== this);
        this.parent = null;
      },
      querySelectorAll(selector) {
        if (selector === ':scope > .board-causal-svg') {
          return this.children.filter((c) => c.attrs.get('class') === 'board-causal-svg');
        }
        return [];
      },
    };
    return node;
  };

  const prevDoc = globalThis.document;
  globalThis.document = { createElementNS: (_ns, tag) => makeNode(tag) };
  t.after(() => {
    globalThis.document = prevDoc;
  });

  const boardEl = makeNode('div');
  boardEl.id = 'practice-board';

  const svg = renderCausalOverlay(
    boardEl,
    {
      kind: 'pin',
      arrows: [
        { from: 'e8', to: 'e2', tone: 'block', dashed: true },
        { from: 'e2', to: 'e1', tone: 'block', dashed: true },
      ],
      squares: [
        { square: 'e2', tone: 'pin' },
        { square: 'e1', tone: 'danger' },
      ],
    },
    { flipped: true },
  );

  assert.ok(svg);
  assert.equal(svg.attrs.get('viewBox'), '0 0 800 800');
  assert.equal(svg.attrs.get('aria-hidden'), 'true');
  assert.equal(svg.dataset.kind, 'pin');
  const defs = svg.children.find((c) => c.tag === 'defs');
  assert.equal(defs.children.length, 1);
  assert.equal(defs.children[0].attrs.get('id'), 'practice-board-causal-head-block');
  const lines = svg.children.filter((c) => c.tag === 'line');
  assert.equal(lines.length, 4); // 2 arrows * (halo + shaft)
  assert.match(lines[1].attrs.get('class'), /causal-shaft-block is-dashed/);
  assert.equal(lines[1].attrs.get('marker-end'), 'url(#practice-board-causal-head-block)');

  // Re-rendering replaces prior overlay instead of stacking duplicates.
  renderCausalOverlay(boardEl, { kind: 'check', arrows: [{ from: 'e8', to: 'e1', tone: 'danger' }], squares: [] });
  assert.equal(boardEl.children.length, 1);

  clearCausalOverlay(boardEl);
  assert.equal(boardEl.children.length, 0);
});
