import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  LocalMatch,
  DEFAULT_LOCAL_CONFIG,
  handicapFen,
  sanitizeRoomCode,
  extractRoomCode,
  hasConfusingRoomChars,
  isValidRoomCode,
  buildInviteUrl,
} from '../src/local-match.js';
import { RulesGame } from '../src/rules.js';
import {
  STORAGE_KEYS,
  PERSONAL_KEYS,
  isPersonalKey,
  loadLocalMatch,
  saveLocalMatch,
  clearLocalMatch,
} from '../src/storage.js';
import { profileStorage } from '../src/profiles.js';

function memoryStorage(initial = {}) {
  const data = new Map(Object.entries(initial));
  return {
    getItem: (key) => (data.has(key) ? data.get(key) : null),
    setItem: (key, value) => data.set(key, String(value)),
    removeItem: (key) => data.delete(key),
    _map: data,
  };
}

function playMoves(match, moves) {
  let last = null;
  for (const [from, to, promotion] of moves) {
    const sel = match.tap(from);
    assert.equal(sel.status, 'select', `应可选中 ${from}`);
    last = match.tap(to, promotion);
    assert.ok(last.status === 'moved' || last.status === 'ended', `走子 ${from}-${to} 失败：${last.status}`);
  }
  return last;
}

const tick = () => new Promise((resolve) => setTimeout(resolve, 0));

test('亲子让子开局：3 档让子在白方、黑方、双方视角下均生成合法 FEN、移除正确棋子并匹配易位权', () => {
  assert.equal(handicapFen('none', 'w'), undefined);
  assert.equal(handicapFen('none', 'b'), undefined);

  const cases = [
    { handicap: 'no-rook', childSide: 'w', missing: 'a8', castling: 'KQk', legalCount: 20 },
    { handicap: 'no-rook', childSide: 'both', missing: 'a8', castling: 'KQk', legalCount: 20 },
    { handicap: 'no-queen', childSide: 'w', missing: 'd8', castling: 'KQkq', legalCount: 20 },
    { handicap: 'no-queen', childSide: 'both', missing: 'd8', castling: 'KQkq', legalCount: 20 },
    { handicap: 'no-rook', childSide: 'b', missing: 'a1', castling: 'Kkq', legalCount: 20 },
    { handicap: 'no-queen', childSide: 'b', missing: 'd1', castling: 'KQkq', legalCount: 21 },
  ];

  for (const item of cases) {
    const fen = handicapFen(item.handicap, item.childSide);
    assert.equal(typeof fen, 'string');
    const game = new RulesGame(fen);
    assert.equal(game.pieceAt(item.missing), null, `${item.handicap}/${item.childSide} 应移除 ${item.missing}`);
    assert.equal(game.fen.split(' ')[2], item.castling, `${item.handicap}/${item.childSide} 易位权不匹配`);
    assert.equal(game.allMoves().length, item.legalCount);
  }

  // Starting a match with handicap uses the handicap board.
  const store = memoryStorage();
  const match = new LocalMatch(store);
  match.start({ ...DEFAULT_LOCAL_CONFIG, childSide: 'w', handicap: 'no-queen' });
  assert.equal(match.board.pieceAt('d8'), null);
  assert.equal(match.board.pieceAt('d1')?.type, 'q');
});

test('视角与辅助格规则：face-to-face 固定棋盘并标记旋转黑子，flip-turn 随回合翻转，childSide 控制辅助格', () => {
  const store = memoryStorage();
  const match = new LocalMatch(store);

  // Face-to-face + childSide 'w'
  match.start({ orientation: 'face-to-face', childSide: 'w', allowUndo: true, handicap: 'none' });
  assert.equal(match.flipped, false);
  assert.equal(match.rotateBlackPieces, true);
  match.tap('e2');
  assert.ok(match.guideSquares.includes('e4'));
  match.tap('e4');
  assert.equal(match.turn, 'b');
  assert.equal(match.flipped, false);
  assert.equal(match.rotateBlackPieces, true);
  // Black does not get guide squares when childSide === 'w'
  match.tap('e7');
  assert.deepEqual(match.guideSquares, []);

  // Flip-turn + childSide 'b'
  match.start({ orientation: 'flip-turn', childSide: 'b', allowUndo: true, handicap: 'none' });
  assert.equal(match.flipped, false);
  assert.equal(match.rotateBlackPieces, false);
  match.tap('e2');
  assert.deepEqual(match.guideSquares, []);
  match.tap('e4');
  assert.equal(match.turn, 'b');
  assert.equal(match.flipped, true);
  match.tap('e7');
  assert.ok(match.guideSquares.includes('e5'));
  match.tap('e5');
  assert.equal(match.flipped, false);

  // childSide 'both' shows guides for both sides
  match.start({ orientation: 'face-to-face', childSide: 'both', allowUndo: true, handicap: 'none' });
  match.tap('e2');
  assert.ok(match.guideSquares.includes('e4'));
  match.tap('e4');
  match.tap('e7');
  assert.ok(match.guideSquares.includes('e5'));
});

test('完整棋规：王车易位、吃过路兵、升变选择、三次重复申请和棋与将死/逼和终局判定', () => {
  const store = memoryStorage();
  const match = new LocalMatch(store);

  // Castling + En passant
  match.start(DEFAULT_LOCAL_CONFIG);
  playMoves(match, [
    ['e2', 'e4'],
    ['a7', 'a6'],
    ['e4', 'e5'],
    ['d7', 'd5'],
    ['e5', 'd6'], // en passant
    ['e7', 'e6'],
    ['g1', 'f3'],
    ['b8', 'c6'],
    ['f1', 'e2'],
    ['g8', 'f6'],
    ['e1', 'g1'], // white kingside castle
  ]);
  assert.equal(match.board.pieceAt('d5'), null);
  assert.equal(match.board.pieceAt('d6')?.type, 'p');
  assert.equal(match.board.pieceAt('g1')?.type, 'k');
  assert.equal(match.board.pieceAt('f1')?.type, 'r');
  assert.equal(match.lastMoveFacts.castle, true);

  // Promotion choice flow
  match.restart();
  playMoves(match, [
    ['a2', 'a4'],
    ['b7', 'b5'],
    ['a4', 'b5'],
    ['a7', 'a6'],
    ['b5', 'a6'],
    ['b8', 'c6'],
    ['a6', 'a7'],
    ['c6', 'b8'],
  ]);
  match.tap('a7');
  const ask = match.tap('b8');
  assert.equal(ask.status, 'choose-promotion');
  assert.equal(ask.color, 'w');
  assert.deepEqual(ask.promotions.sort(), ['b', 'n', 'q', 'r']);
  const promoted = match.tap('b8', 'q');
  assert.equal(promoted.status, 'moved');
  assert.equal(match.board.pieceAt('b8')?.type, 'q');
  assert.equal(match.lastMoveFacts.promotion, true);

  // Threefold repetition draw claim
  match.restart();
  playMoves(match, [
    ['g1', 'f3'],
    ['g8', 'f6'],
    ['f3', 'g1'],
    ['f6', 'g8'],
    ['g1', 'f3'],
    ['g8', 'f6'],
    ['f3', 'g1'],
    ['f6', 'g8'],
  ]);
  assert.equal(match.claimable, true);
  assert.equal(match.claimDraw(), true);
  assert.equal(match.ended, true);
  assert.equal(match.endedEarly, false);
  assert.deepEqual(match.result, { winner: null, reason: 'claim' });

  // Checkmate (Fool's mate)
  match.restart();
  const mate = playMoves(match, [
    ['f2', 'f3'],
    ['e7', 'e5'],
    ['g2', 'g4'],
    ['d8', 'h4'],
  ]);
  assert.equal(mate.status, 'ended');
  assert.equal(match.ended, true);
  assert.equal(match.endedEarly, false);
  assert.deepEqual(match.result, { winner: 'b', reason: 'checkmate' });

  // Stalemate (shortest known 10-move stalemate: Sam Loyd)
  match.restart();
  const stale = playMoves(match, [
    ['e2', 'e3'],
    ['a7', 'a5'],
    ['d1', 'h5'],
    ['a8', 'a6'],
    ['h5', 'a5'],
    ['h7', 'h5'],
    ['h2', 'h4'],
    ['a6', 'h6'],
    ['a5', 'c7'],
    ['f7', 'f6'],
    ['c7', 'd7'],
    ['e8', 'f7'],
    ['d7', 'b7'],
    ['d8', 'd3'],
    ['b7', 'b8'],
    ['d3', 'h7'],
    ['b8', 'c8'],
    ['f7', 'g6'],
    ['c8', 'e6'],
  ]);
  assert.equal(stale.status, 'ended');
  assert.deepEqual(match.result, { winner: null, reason: 'stalemate' });
});

test('五十步规则可申请和棋', () => {
  const store = memoryStorage();
  const match = new LocalMatch(store);
  match.start(DEFAULT_LOCAL_CONFIG);
  // Open rook files so 4 independent pieces per side can toggle in a Gray code
  // (period 16 for White, period 14 for Black -> lcm = 112 > 50, zero 5-fold repeat).
  playMoves(match, [
    ['a2', 'a3'],
    ['a7', 'a6'],
    ['h2', 'h3'],
    ['h7', 'h6'],
  ]);
  const whiteToggles = [
    ['a1', 'a2'],
    ['h1', 'h2'],
    ['b1', 'c3'],
    ['g1', 'f3'],
  ];
  const blackToggles = [
    ['a8', 'a7'],
    ['h8', 'h7'],
    ['b8', 'c6'],
    ['g8', 'f6'],
  ];
  // 16-state and 14-state 4-bit Gray cycles (indices of bit flipped at each step)
  const whiteBits = [3, 2, 3, 1, 3, 2, 3, 0, 3, 2, 3, 1, 3, 2, 3, 0];
  const blackBits = [3, 2, 3, 1, 3, 2, 3, 0, 3, 2, 3, 1, 2, 0];
  const wPos = [0, 0, 0, 0];
  const bPos = [0, 0, 0, 0];
  for (let i = 0; i < 50; i++) {
    const wb = whiteBits[i % whiteBits.length];
    const [wf, wt] = wPos[wb] === 0 ? whiteToggles[wb] : [whiteToggles[wb][1], whiteToggles[wb][0]];
    wPos[wb] ^= 1;
    match.tap(wf);
    const wr = match.tap(wt);
    assert.equal(wr.status, 'moved', `白方第 ${i + 1} 步 ${wf}-${wt} 失败`);

    const bb = blackBits[i % blackBits.length];
    const [bf, bt] = bPos[bb] === 0 ? blackToggles[bb] : [blackToggles[bb][1], blackToggles[bb][0]];
    bPos[bb] ^= 1;
    match.tap(bf);
    const br = match.tap(bt);
    assert.equal(br.status, 'moved', `黑方第 ${i + 1} 步 ${bf}-${bt} 失败`);
  }
  assert.equal(match.board.status.canClaimFiftyMoves, true);
  assert.equal(match.claimable, true);
  assert.equal(match.claimDraw(), true);
  assert.deepEqual(match.result, { winner: null, reason: 'claim' });
});

test('悔棋开关、认输、重开与关闭行为', () => {
  const store = memoryStorage();
  const match = new LocalMatch(store);

  // allowUndo = true: pops 1 ply per undo
  match.start({ ...DEFAULT_LOCAL_CONFIG, allowUndo: true });
  playMoves(match, [
    ['e2', 'e4'],
    ['e7', 'e5'],
  ]);
  assert.equal(match.moves.length, 2);
  assert.equal(match.canUndo, true);
  assert.equal(match.undo().status, 'undone');
  assert.equal(match.moves.length, 1);
  assert.equal(match.turn, 'b');
  assert.equal(match.undo().status, 'undone');
  assert.equal(match.moves.length, 0);
  assert.equal(match.canUndo, false);

  // allowUndo = false: blocked
  match.start({ ...DEFAULT_LOCAL_CONFIG, allowUndo: false });
  playMoves(match, [['e2', 'e4']]);
  assert.equal(match.canUndo, false);
  assert.equal(match.undo().status, 'no-undo');
  assert.equal(match.moves.length, 1);

  // resign ends early and disables undo
  match.restart({ allowUndo: true });
  playMoves(match, [['e2', 'e4']]); // now Black's turn
  assert.equal(match.resign(), true);
  assert.equal(match.ended, true);
  assert.equal(match.endedEarly, true);
  assert.deepEqual(match.result, { winner: 'w', reason: 'resign' });
  assert.equal(match.canUndo, false);
  assert.equal(match.undo().status, 'no-undo');

  // close() clears ended game from storage, keeps unfinished game for resume
  match.close();
  assert.equal(match.started, false);
  assert.equal(loadLocalMatch(store), null);

  match.start(DEFAULT_LOCAL_CONFIG);
  playMoves(match, [['d2', 'd4']]);
  match.close();
  assert.equal(match.started, false);
  assert.equal(match.hasSavedGame, true);
  assert.equal(match.savedPlies, 1);
  assert.equal(match.resumeSaved(), true);
  assert.equal(match.started, true);
  assert.equal(match.moves.length, 1);
  assert.equal(match.board.pieceAt('d4')?.type, 'p');
});

test('存储隔离、持久化往返、损坏修复、不可用降级与脏写 flush', () => {
  assert.equal(STORAGE_KEYS.localMatch, 'chess-kids-local-match-v1');
  assert.ok(PERSONAL_KEYS.includes(STORAGE_KEYS.localMatch));
  assert.equal(isPersonalKey(STORAGE_KEYS.localMatch), true);

  // Profile isolation via profileStorage
  const raw = memoryStorage();
  const p1 = profileStorage(raw, 'legacy');
  const p2 = profileStorage(raw, '00000000-0000-4000-8000-000000000002');
  const m1 = new LocalMatch(p1);
  m1.start({ orientation: 'flip-turn', childSide: 'b', allowUndo: false, handicap: 'no-rook' });
  playMoves(m1, [['e2', 'e4']]);
  assert.notEqual(loadLocalMatch(p1), null);
  assert.equal(loadLocalMatch(p2), null);

  // Round-trip reload into a new LocalMatch instance
  const restored = new LocalMatch(p1);
  assert.equal(restored.hasSavedGame, true);
  assert.equal(restored.savedPlies, 1);
  assert.equal(restored.resumeSaved(), true);
  assert.deepEqual(restored.config, {
    orientation: 'flip-turn',
    childSide: 'b',
    allowUndo: false,
    handicap: 'no-rook',
  });
  assert.equal(restored.board.pieceAt('a1'), null);
  assert.equal(restored.board.pieceAt('e4')?.type, 'p');

  // Corruption recovery (broken JSON, wrong version, bad config, illegal moves)
  p1.setItem(STORAGE_KEYS.localMatch, '{broken');
  assert.equal(loadLocalMatch(p1), null);
  assert.equal(p1.getItem(STORAGE_KEYS.localMatch), null);

  p1.setItem(STORAGE_KEYS.localMatch, JSON.stringify({ version: 99, config: DEFAULT_LOCAL_CONFIG, moves: [] }));
  assert.equal(loadLocalMatch(p1), null);

  assert.equal(
    saveLocalMatch(p1, {
      version: 1,
      config: { ...DEFAULT_LOCAL_CONFIG, handicap: 'invalid' },
      moves: [],
      endedEarly: false,
      result: null,
    }),
    false,
  );

  // Illegal move sequence in saved JSON is cleared on LocalMatch boot
  saveLocalMatch(p1, {
    version: 1,
    config: DEFAULT_LOCAL_CONFIG,
    moves: [{ from: 'e2', to: 'e6' }],
    endedEarly: false,
    result: null,
  });
  const badBoot = new LocalMatch(p1);
  assert.equal(badBoot.hasSavedGame, false);
  assert.equal(loadLocalMatch(p1), null);

  // Unavailable storage never throws
  const brokenStorage = {
    getItem() {
      throw new Error('denied');
    },
    setItem() {
      throw new Error('quota');
    },
    removeItem() {
      throw new Error('denied');
    },
  };
  assert.equal(loadLocalMatch(brokenStorage), null);
  assert.equal(clearLocalMatch(brokenStorage), false);
  const offlineMatch = new LocalMatch(brokenStorage);
  offlineMatch.start(DEFAULT_LOCAL_CONFIG);
  playMoves(offlineMatch, [['e2', 'e4']]);
  assert.equal(offlineMatch.hasUnsavedChanges(), true);
  assert.equal(offlineMatch.flush(), false);

  // Transient write failure recovered by flush()
  let failWrites = true;
  const flakyBase = memoryStorage();
  const flaky = {
    getItem: (k) => flakyBase.getItem(k),
    setItem: (k, v) => {
      if (failWrites) throw new Error('busy');
      flakyBase.setItem(k, v);
    },
    removeItem: (k) => {
      if (failWrites) throw new Error('busy');
      flakyBase.removeItem(k);
    },
  };
  const mFlaky = new LocalMatch(flaky);
  mFlaky.start(DEFAULT_LOCAL_CONFIG);
  playMoves(mFlaky, [['e2', 'e4']]);
  assert.equal(mFlaky.hasUnsavedChanges(), true);
  failWrites = false;
  assert.equal(mFlaky.flush(), true);
  assert.equal(mFlaky.hasUnsavedChanges(), false);
  assert.equal(loadLocalMatch(flaky)?.moves.length, 1);
});

test('终局亮点、规则事实、后台本地引擎复盘、取消防串台与失败优雅降级', async () => {
  const store = memoryStorage();
  let warmups = 0;
  let cancels = 0;

  // Natural end (checkmate with a clear blunder candidate so analyzeReview invokes analyzer)
  const blunderMateMoves = [
    ['e2', 'e4'],
    ['e7', 'e5'],
    ['d1', 'h5'],
    ['b8', 'c6'],
    ['h5', 'e5'], // hangs queen to Nc6xe5 (problem candidate!)
    ['c6', 'e5'],
    ['f2', 'f3'],
    ['f8', 'c5'],
    ['g2', 'g4'],
    ['d8', 'h4'], // check
    ['e1', 'e2'],
    ['h4', 'f2'], // check
    ['e2', 'd1'],
    ['f2', 'f1'], // checkmate
  ];

  // Fake engine that returns high-loss evaluation for white's hanging queen move
  const fakeEngine = {
    warmup: async () => {
      warmups++;
      return true;
    },
    cancel: () => {
      cancels++;
    },
    analyze: async (fen) => {
      const turn = fen.split(' ')[1];
      const game = new RulesGame(fen);
      const all = game.allMoves();
      if (!all.length) return { terminal: 'checkmate', score: -10000, completedDepth: 6, bestMove: null };
      if (turn === 'w') {
        const safe = all.find((m) => !(m.from === 'h5' && m.to === 'e5')) || all[0];
        return { score: 50, completedDepth: 8, bestMove: { from: safe.from, to: safe.to } };
      }
      return { score: 900, completedDepth: 8, bestMove: { from: all[0].from, to: all[0].to } };
    },
  };

  const match = new LocalMatch(store, fakeEngine);
  // Creating or starting a match must NOT warm up Stockfish
  assert.equal(warmups, 0);
  match.start({ ...DEFAULT_LOCAL_CONFIG, childSide: 'w' });
  assert.equal(warmups, 0);

  // Resign (not natural end) must NOT warm up Stockfish
  playMoves(match, [
    ['e2', 'e4'],
    ['d7', 'd5'],
    ['e4', 'd5'],
  ]);
  match.resign();
  assert.equal(warmups, 0);
  assert.equal(match.analysisStatus, 'idle');

  // Natural end triggers lazy warmup + background review analysis
  match.restart({ childSide: 'w' });
  playMoves(match, blunderMateMoves);
  assert.equal(match.ended, true);
  assert.equal(match.endedEarly, false);
  assert.equal(warmups, 1);
  assert.equal(match.analysisStatus, 'running');
  await match.analysisPromise;
  assert.equal(match.analysisStatus, 'ready');
  assert.ok(match.review.length > 0);
  assert.ok(match.highlights.length > 0);
  assert.ok(match.analysis.length > 0);
  assert.ok(match.analysis.some((item) => item.grade === 'blunder'));

  // Verify childSide 'b' computes highlights from Black's perspective
  match.restart({ childSide: 'b' });
  playMoves(match, [
    ['e2', 'e4'],
    ['e7', 'e5'],
    ['f2', 'f4'],
    ['d8', 'h4'], // Black gives check
    ['g2', 'g3'],
    ['h4', 'f4'], // Black wins undefended pawn
  ]);
  match.resign();
  assert.equal(match.reviewSide, 'b');
  assert.ok(match.highlights.some((h) => h.kind === 'gave-check' || h.kind === 'won-piece'));

  // Stale / cancelled analysis reply must be discarded
  let resolveSlow;
  const slowEngine = {
    warmup: async () => true,
    cancel: () => {
      cancels++;
    },
    analyze: () =>
      new Promise((resolve) => {
        resolveSlow = resolve;
      }),
  };
  const mSlow = new LocalMatch(store, slowEngine);
  mSlow.start({ ...DEFAULT_LOCAL_CONFIG, childSide: 'w' });
  playMoves(mSlow, blunderMateMoves);
  assert.equal(mSlow.analysisStatus, 'running');
  const prevCancels = cancels;
  mSlow.cancelAnalysis();
  assert.equal(mSlow.analysisStatus, 'idle');
  assert.ok(cancels > prevCancels);
  resolveSlow?.({ score: 500, completedDepth: 6, bestMove: { from: 'e2', to: 'e4' } });
  await tick();
  assert.equal(mSlow.analysisStatus, 'idle');
  assert.deepEqual(mSlow.analysis, []);

  // Graceful fallback when engine returns null (offline / Stockfish unavailable)
  const nullEngine = {
    warmup: async () => true,
    analyze: async () => null,
  };
  const mNull = new LocalMatch(store, nullEngine);
  mNull.start({ ...DEFAULT_LOCAL_CONFIG, childSide: 'w' });
  playMoves(mNull, blunderMateMoves);
  await mNull.analysisPromise;
  assert.equal(mNull.analysisStatus, 'unavailable');
  assert.deepEqual(mNull.analysis, []);

  // Graceful fallback when warmup fails / throws
  const failingEngine = {
    warmup: async () => {
      throw new Error('offline');
    },
    analyze: async () => {
      throw new Error('offline');
    },
  };
  const mFail = new LocalMatch(store, failingEngine);
  mFail.start({ ...DEFAULT_LOCAL_CONFIG, childSide: 'w' });
  playMoves(mFail, blunderMateMoves);
  await mFail.analysisPromise;
  assert.equal(mFail.analysisStatus, 'unavailable');
  assert.deepEqual(mFail.analysis, []);
});

test('邀请链接生成与房间码清洗校验', () => {
  assert.equal(sanitizeRoomCode('  ab-23!cd '), 'AB23CD');
  assert.equal(sanitizeRoomCode('o1i0abcdefgh'), 'ABCDEF');
  assert.equal(sanitizeRoomCode(null), '');
  assert.equal(isValidRoomCode('AB23CD'), true);
  assert.equal(isValidRoomCode('AB23C'), false);
  assert.equal(isValidRoomCode('AB01CD'), false);

  assert.equal(
    buildInviteUrl({ origin: 'https://example.github.io', pathname: '/chess-kids/', room: 'ab23cd' }),
    'https://example.github.io/chess-kids/#online?room=AB23CD&mode=family',
  );
  assert.equal(
    buildInviteUrl({ origin: 'http://localhost:8000', pathname: '/', room: 'K7M9P2', mode: '' }),
    'http://localhost:8000/#online?room=K7M9P2',
  );
  assert.equal(
    buildInviteUrl({
      origin: 'https://example.github.io',
      pathname: '/chess-kids/',
      room: 'K7M9P2',
      server: 'wss://relay.example.com/',
    }),
    'https://example.github.io/chess-kids/#online?room=K7M9P2&mode=family&server=wss%3A%2F%2Frelay.example.com',
  );
  assert.equal(
    buildInviteUrl({
      origin: 'https://example.github.io',
      pathname: '/',
      room: 'K7M9P2',
      server: 'http://not-ws.test',
    }),
    'https://example.github.io/#online?room=K7M9P2&mode=family',
  );
  assert.equal(buildInviteUrl({ origin: 'https://example.com', pathname: '/', room: 'BAD' }), '');

  // extractRoomCode handles pasted invite links, WeChat snippets, hyphens & normal typing
  assert.equal(extractRoomCode('https://example.com/#online?room=k7m9p2&mode=family'), 'K7M9P2');
  assert.equal(extractRoomCode('来下一盘国际象棋！房间码：K7M-9P2 快点进来'), 'K7M9P2');
  assert.equal(extractRoomCode('  k7m 9p2  '), 'K7M9P2');
  assert.equal(extractRoomCode('ab2'), 'AB2');
  assert.equal(hasConfusingRoomChars('AB01'), true);
  assert.equal(hasConfusingRoomChars('ABOI'), true);
  assert.equal(hasConfusingRoomChars('K7M9P2'), false);
  assert.equal(hasConfusingRoomChars('https://example.com/#online?room=K7M9P2'), false);
});
