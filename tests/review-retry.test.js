import { test } from 'node:test';
import assert from 'node:assert/strict';
import { evaluateRetryMove, ReviewRetrySession, bestMoveOf } from '../src/review-retry.js';
import { PracticeGame } from '../src/practice.js';
import { LocalMatch } from '../src/local-match.js';
import { loadMistakes } from '../src/storage.js';

const memory = () => {
  const map = new Map();
  return {
    map,
    getItem: (key) => map.get(key) ?? null,
    setItem: (key, value) => map.set(key, String(value)),
    removeItem: (key) => map.delete(key),
  };
};

const flushMicrotasks = () => new Promise((resolve) => setTimeout(resolve, 10));

test('ReviewRetrySession：精确最佳着法通过并更新棋盘与战术因果箭头', () => {
  // White rook can deliver back-rank mate on a8; player played a1-a2.
  const item = {
    grade: 'blunder',
    kind: 'missed-mate',
    fen: '6k1/5ppp/8/8/8/8/8/R6K w - - 0 1',
    played: { from: 'a1', to: 'a2' },
    suggested: { from: 'a1', to: 'a8' },
    loss: 900,
    completedDepth: 12,
  };
  assert.deepEqual(bestMoveOf(item), { from: 'a1', to: 'a8' });

  const session = new ReviewRetrySession(item);
  assert.equal(session.side, 'w');
  assert.equal(session.flipped, false);
  assert.equal(session.solved, false);
  assert.equal(session.lastCausal.kind, 'retry-played');
  assert.equal(session.lastCausal.arrows[0].dashed, true);
  assert.equal(session.lastCausal.arrows[0].from, 'a1');
  assert.equal(session.lastCausal.arrows[0].to, 'a2');

  assert.equal(session.tap('a1').status, 'select');
  assert.ok(session.guideSquares.includes('a8'));
  const res = session.tap('a8');
  assert.equal(res.status, 'solved');
  assert.equal(res.match, 'best');
  assert.equal(session.solved, true);
  assert.equal(session.matchKind, 'best');
  assert.equal(session.attempts, 1);
  assert.equal(session.lastCausal.kind, 'retry-solved');
  assert.equal(session.lastCausal.arrows[0].tone, 'tactic');
  assert.equal(session.board.pieceAt('a8')?.type, 'r');
});

test('ReviewRetrySession：missed-mate 接受任意其他一步将死作为合法替代解', () => {
  // Two white rooks on a2 and b1 can both mate on the 8th rank.
  const item = {
    grade: 'blunder',
    kind: 'missed-mate',
    fen: '6k1/5ppp/8/8/8/8/R7/1R5K w - - 0 1',
    played: { from: 'a2', to: 'a3' },
    best: { from: 'a2', to: 'a8' },
  };
  const session = new ReviewRetrySession(item);
  session.tap('b1');
  const res = session.tap('b8');
  assert.equal(res.status, 'solved');
  assert.equal(res.match, 'mate');
  assert.equal(session.solved, true);
  assert.equal(session.matchKind, 'mate');
});

test('ReviewRetrySession：material-loss 接受安全脱险与安全等值吃子的替代好棋', () => {
  // White rook on d4 is attacked by Black bishop on g7; played d4-d5 hangs to e6 pawn.
  const rescueItem = {
    grade: 'blunder',
    kind: 'material-loss',
    fen: '6k1/5pbp/4p3/8/3R4/8/5PPP/6K1 w - - 0 1',
    played: { from: 'd4', to: 'd5' },
    suggested: { from: 'd4', to: 'd1' },
  };
  const session = new ReviewRetrySession(rescueItem);
  session.tap('d4');
  // Moving the rook to another safe square d2 rescues it without hanging.
  const res = session.tap('d2');
  assert.equal(res.status, 'solved');
  assert.equal(res.match, 'alternative');
  assert.equal(session.solved, true);

  // Safe equal/greater capture alternative: White rook on d4 can safely take undefended rook on a4.
  const captureItem = {
    grade: 'blunder',
    kind: 'material-loss',
    fen: '6k1/5ppp/4p3/8/r2R4/8/5PPP/6K1 w - - 0 1',
    played: { from: 'd4', to: 'd5' },
    suggested: { from: 'd4', to: 'd8' },
  };
  const capRes = evaluateRetryMove(captureItem, { from: 'd4', to: 'a4' });
  assert.equal(capRes.status, 'solved');
  assert.equal(capRes.match, 'alternative');
});

test('ReviewRetrySession：重复原失误温和提示 same-mistake，送子错招返回危险反吃箭头', () => {
  // White rook on d1; Black pawn on e6 attacks d5 and f5; Black knight on c6 attacks d4.
  const item = {
    grade: 'blunder',
    kind: 'material-loss',
    fen: '6k1/5ppp/2n1p3/8/8/8/5PPP/3R2K1 w - - 0 1',
    played: { from: 'd1', to: 'd5' },
    suggested: { from: 'd1', to: 'd8' },
  };
  const session = new ReviewRetrySession(item);

  // Replaying the exact mistake returns same-mistake.
  session.tap('d1');
  const same = session.tap('d5');
  assert.equal(same.status, 'same-mistake');
  assert.equal(session.solved, false);
  assert.equal(session.attempts, 1);
  assert.equal(session.lastCausal.kind, 'retry-played');

  // Playing another hanging move (d1-d4, taken by knight c6) returns retry with danger causal arrow.
  session.tap('d1');
  const hang = session.tap('d4');
  assert.equal(hang.status, 'retry');
  assert.ok(hang.causal);
  assert.equal(hang.causal.kind, 'hang');
  assert.ok(hang.causal.arrows.some((arrow) => arrow.from === 'c6' && arrow.to === 'd4' && arrow.tone === 'danger'));
  assert.equal(session.lastCausal.kind, 'hang');
});

test('ReviewRetrySession：两级提示逐级高亮起子格与目标格并叠加引导箭头，reset 完整重置', () => {
  const item = {
    grade: 'blunder',
    kind: 'missed-mate',
    fen: '6k1/5ppp/8/8/8/8/8/R6K w - - 0 1',
    played: { from: 'a1', to: 'a2' },
    suggested: { from: 'a1', to: 'a8' },
  };
  const session = new ReviewRetrySession(item);
  assert.equal(session.hintLevel, 0);
  assert.deepEqual(session.clueSquares, []);
  assert.equal(session.hintText, '');

  session.hint();
  assert.equal(session.hintLevel, 1);
  assert.deepEqual(session.clueSquares, ['a1']);
  assert.ok(session.hintText.includes('a1'));

  session.hint();
  assert.equal(session.hintLevel, 2);
  assert.deepEqual(session.clueSquares, ['a1', 'a8']);
  assert.ok(session.hintText.includes('a8'));
  assert.ok(
    session.lastCausal.arrows.some((arrow) => arrow.from === 'a1' && arrow.to === 'a8' && arrow.tone === 'guide'),
  );

  // Further hint calls stay capped at 2.
  session.hint();
  assert.equal(session.hintLevel, 2);

  // Solve then reset restores initial state.
  session.tap('a1');
  session.tap('a8');
  assert.equal(session.solved, true);
  session.reset();
  assert.equal(session.solved, false);
  assert.equal(session.hintLevel, 0);
  assert.equal(session.attempts, 0);
  assert.equal(session.lastCausal.kind, 'retry-played');
  assert.equal(session.board.pieceAt('a1')?.type, 'r');
});

test('ReviewRetrySession：黑方视角自动翻转且支持黑方走子与兵升变', () => {
  // Black pawn on a2 can promote on a1 (mate or huge gain); played Kh7.
  const item = {
    grade: 'blunder',
    kind: 'position-loss',
    fen: '7k/6pp/8/8/8/8/p5PP/5R1K b - - 0 1',
    played: { from: 'h8', to: 'g8' },
    suggested: { from: 'a2', to: 'a1', promotion: 'q' },
  };
  const session = new ReviewRetrySession(item);
  assert.equal(session.side, 'b');
  assert.equal(session.flipped, true);

  // Tapping opponent White piece is ignored.
  assert.equal(session.tap('f1').status, 'idle');
  assert.equal(session.selected, null);

  // Select Black pawn and move to a1 without promotion -> asks for promotion.
  assert.equal(session.tap('a2').status, 'select');
  const ask = session.tap('a1');
  assert.equal(ask.status, 'choose-promotion');
  assert.equal(ask.color, 'b');
  assert.ok(ask.promotions.includes('q'));

  const solved = session.tap('a1', 'q');
  assert.equal(solved.status, 'solved');
  assert.equal(solved.match, 'best');
  assert.equal(session.solved, true);
  assert.equal(session.board.pieceAt('a1')?.type, 'q');
  assert.equal(session.board.pieceAt('a1')?.color, 'b');
});

test('PracticeGame 后台分析自动收录最多 1 条 blunder 进错题本，且去重、不收录 inaccuracy/good、存储失败静默', async () => {
  // Quick game where White plays a hanging rook/queen blunder before game ends early.
  const storage = memory();
  const engineMoves = [
    { from: 'e7', to: 'e5' },
    { from: 'd7', to: 'd6' },
  ];
  let moveIdx = 0;
  const fakeEngine = {
    request: async () => engineMoves[moveIdx++] || null,
    cancel: () => {},
    analyze: async (fen) => {
      // Score from side to move: before White's 2nd move (d1-h5? or f1-a6 hanging)
      // Give a huge positive score before White's blunder and a huge positive score for Black after it.
      if (fen.includes(' w ')) {
        return {
          bestMove: { from: 'g1', to: 'f3' },
          score: 300,
          completedDepth: 10,
          failed: false,
          terminal: null,
        };
      }
      return {
        bestMove: { from: 'b7', to: 'a6' },
        score: 400,
        completedDepth: 10,
        failed: false,
        terminal: null,
      };
    },
  };

  const practice = new PracticeGame(storage, fakeEngine);
  practice.start({ side: 'w', assistance: 'try', level: 2 });
  practice.tap('e2');
  practice.tap('e4');
  await practice.engineTurn;
  // White plays Bf1-a6 (hangs bishop to b7xa6 -> material-loss blunder!)
  practice.tap('f1');
  practice.tap('a6');
  await practice.engineTurn;
  practice.endPractice();
  await flushMicrotasks();

  assert.equal(practice.analysisStatus, 'ready');
  assert.ok(practice.analysis.length >= 1);
  assert.equal(practice.analysis[0].grade, 'blunder');

  const mistakes = loadMistakes(storage);
  assert.equal(mistakes.length, 1);
  assert.equal(mistakes[0].source, 'game');
  assert.equal(mistakes[0].side, 'w');
  assert.deepEqual(mistakes[0].best, { from: 'g1', to: 'f3' });

  // Running the exact same blunder again deduplicates rather than adding a second entry.
  moveIdx = 0;
  practice.start({ side: 'w', assistance: 'try', level: 2 });
  practice.tap('e2');
  practice.tap('e4');
  await practice.engineTurn;
  practice.tap('f1');
  practice.tap('a6');
  await practice.engineTurn;
  practice.endPractice();
  await flushMicrotasks();

  const deduped = loadMistakes(storage);
  assert.equal(deduped.length, 1);
  assert.equal(deduped[0].wrongCount, 2);

  // Inaccuracy-only game (loss = 150, < 250) must NOT auto-enroll.
  const storageInacc = memory();
  let inaccMoveIdx = 0;
  const inaccEngine = {
    request: async () => engineMoves[inaccMoveIdx++] || null,
    cancel: () => {},
    analyze: async (fen) => {
      if (fen.includes(' w ')) {
        return {
          bestMove: { from: 'g1', to: 'f3' },
          score: 100,
          completedDepth: 10,
          failed: false,
          terminal: null,
        };
      }
      return {
        bestMove: { from: 'b7', to: 'a6' },
        score: 50,
        completedDepth: 10,
        failed: false,
        terminal: null,
      };
    },
  };
  const p2 = new PracticeGame(storageInacc, inaccEngine);
  p2.start({ side: 'w', assistance: 'try', level: 2 });
  p2.tap('e2');
  p2.tap('e4');
  await p2.engineTurn;
  p2.tap('f1');
  p2.tap('a6');
  await p2.engineTurn;
  p2.endPractice();
  await flushMicrotasks();

  assert.ok(p2.analysis.some((a) => a.grade === 'inaccuracy'));
  assert.equal(loadMistakes(storageInacc).length, 0);

  // Storage throwing during mistake save stays completely silent.
  let throwIdx = 0;
  const throwingStorage = {
    getItem: () => null,
    setItem: () => {
      throw new Error('quota');
    },
    removeItem: () => {},
  };
  const p3 = new PracticeGame(throwingStorage, {
    ...fakeEngine,
    request: async () => engineMoves[throwIdx++] || null,
  });
  p3.start({ side: 'w', assistance: 'try', level: 2 });
  p3.tap('e2');
  p3.tap('e4');
  await p3.engineTurn;
  p3.tap('f1');
  p3.tap('a6');
  await p3.engineTurn;
  p3.endPractice();
  await flushMicrotasks();
  assert.equal(p3.analysisStatus, 'ready');
});

test('LocalMatch 自然结束分析后自动收录 1 条 blunder，且尊重 reviewSide 并对存储异常静默', async () => {
  const storage = memory();
  // Fool's mate: 1. f3 e5 2. g4 Qh4# — childSide='w' reviews White; White's 2.g4 loses mate in 1.
  // Before 2. g4, White could play e2-e4 (score 0); after 2. g4, Black has mate (+10000).
  const fakeEngine = {
    warmup: async () => true,
    cancel: () => {},
    analyze: async (fen) => {
      if (fen.includes(' w ')) {
        return {
          bestMove: { from: 'e2', to: 'e4' },
          score: 0,
          completedDepth: 10,
          failed: false,
          terminal: null,
        };
      }
      return {
        bestMove: { from: 'd8', to: 'h4' },
        score: 900,
        completedDepth: 10,
        failed: false,
        terminal: null,
      };
    },
  };

  // Play a game where White hangs a bishop on move 2 then gets mated by Black's queen on f2/h4:
  // 1. e4 e5 2. Ba6 (hanging!) Qh4 3. g3 Qxe4+ 4. Ne2 ... simpler: 1. f3 e5 2. Ba6 Qh4+ 3. g3 ...
  // Even simpler: 1. f3 e5 2. g4 (static drop? g4 doesn't hang piece, let's check: f2-f3 then Bb5/a6 hangs!).
  // 1. e3 e5 2. Ba6 (material-loss candidate!) Qh4 3. g3 Qe4 4. f3 ... or 1. f3 e5 2. g4?
  // Let's play: 1. f3 e5 2. e4 Qh4+ 3. g3 ... no, let's do:
  // 1. e3 e5 2. Qh5 (not hanging) -> Let's do Fool's Mate with a hanging move first:
  // 1. f3 e5 2. Nc3 a6 3. Nb5 (hangs knight to a6 pawn -> material-loss!) c6 4. g4 Qh4# (checkmate).
  const match = new LocalMatch(storage, fakeEngine);
  match.start({ orientation: 'face-to-face', childSide: 'w', allowUndo: true, handicap: 'none' });
  const sequence = [
    ['f2', 'f3'],
    ['e7', 'e5'],
    ['b1', 'c3'],
    ['a7', 'a6'],
    ['c3', 'b5'],
    ['c7', 'c6'],
    ['g2', 'g4'],
    ['d8', 'h4'],
  ];
  for (const [from, to] of sequence) {
    match.tap(from);
    match.tap(to);
  }
  assert.equal(match.ended, true);
  assert.equal(match.result.reason, 'checkmate');
  await match.analysisPromise;

  assert.equal(match.analysisStatus, 'ready');
  assert.ok(match.analysis.length >= 1);
  const mistakes = loadMistakes(storage);
  assert.equal(mistakes.length, 1);
  assert.equal(mistakes[0].source, 'game');
  assert.equal(mistakes[0].side, 'w');
  assert.equal(mistakes[0].kind, 'material-loss');

  // Throwing storage stays silent during LocalMatch auto-enrollment.
  const denied = {
    getItem: () => null,
    setItem: () => {
      throw new Error('denied');
    },
    removeItem: () => {},
  };
  const match2 = new LocalMatch(denied, fakeEngine);
  match2.start({ orientation: 'face-to-face', childSide: 'w', allowUndo: true, handicap: 'none' });
  for (const [from, to] of sequence) {
    match2.tap(from);
    match2.tap(to);
  }
  await match2.analysisPromise;
  assert.equal(match2.analysisStatus, 'ready');
});
