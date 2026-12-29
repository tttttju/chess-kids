import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  STORAGE_KEYS,
  PERSONAL_KEYS,
  isPersonalKey,
  load,
  save,
  freshRecord,
  loadGame,
  saveGame,
  loadPracticeHistory,
  savePracticeResult,
  updatePracticeAnalysis,
  loadCornerPreferences,
  saveCornerPreferences,
  loadMistakes,
  saveMistakes,
  normalizeAnalysisGrade,
} from '../src/storage.js';
import { localDay } from '../src/progress.js';
import { lessons } from '../src/courses.js';

const GAME_KEY = 'chess-kids-game-v1';
const HISTORY_KEY = 'chess-kids-practice-history-v1';
const settings = { side: 'w', assistance: 'learn', level: 1 };
const historyRecord = (id, overrides = {}) => ({
  id,
  endedAt: '2026-11-30T08:00:00.000Z',
  settings,
  result: { winner: null, reason: 'early' },
  moves: [{ from: 'e2', to: 'e4' }],
  review: [],
  ...overrides,
});

const memory = () => {
  const map = new Map();
  return { map, getItem: (key) => map.get(key) ?? null, setItem: (key, value) => map.set(key, value) };
};
const fixed = (raw) => ({
  getItem: () => raw,
  setItem() {
    throw new Error('should not write');
  },
});
const lesson = (id) => lessons.find((course) => course.id === id);

test('保存并恢复记录，不同课程互不覆盖', () => {
  const storage = memory();
  const record = { ...freshRecord(), moves: [{ from: 'a4', to: 'h4' }], started: true };
  assert.equal(save(storage, record, 'rook-horizontal'), true);
  assert.deepEqual(load(storage, lesson('rook-horizontal')).moves, record.moves);
  assert.deepEqual(load(storage, lesson('rook-vertical')).moves, []);
});

test('存储访问异常与内容损坏分开处理，损坏时不写入', () => {
  const denied = load({
    getItem() {
      throw new Error('denied');
    },
  });
  assert.equal(denied.storageStatus, 'unavailable');
  assert.notEqual(denied.recoveryRequired, true);
  const broken = load(fixed('{bad'));
  assert.equal(broken.recoveryRequired, true);
  assert.equal(broken.storageStatus, 'damaged');
  assert.equal(save(null, freshRecord()), false);
  assert.equal(save(memory(), broken), false);
});

test('进度字段损坏时保留可恢复的走子记录并标记', () => {
  const raw = JSON.stringify({ ...freshRecord(), moves: [{ from: 'a1', to: 'a3' }], progress: { hintLevel: 999 } });
  const record = load(fixed(raw));
  assert.deepEqual(record.moves, [{ from: 'a1', to: 'a3' }]);
  assert.equal(record.recoveryRequired, true);
  assert.equal(record.progress.hintLevel, 0);
});

test('旧版走法练习存档迁移为走子记录，保留掌握和挑战阶段', () => {
  const v2 = {
    version: 2,
    position: 'h1',
    completed: true,
    started: true,
    progress: { hintLevel: 1, completed: true, mastered: true, checking: true, checkFailed: false, checks: [true] },
  };
  const record = load(fixed(JSON.stringify(v2)), lesson('rook-vertical'));
  assert.equal(record.phase, 'check');
  assert.deepEqual(record.moves, [{ from: 'a1', to: 'h1' }]);
  assert.deepEqual(record.progress, {
    hintLevel: 1,
    practiceDone: true,
    checks: [true],
    interval: 1,
    dueDay: localDay() + 1,
  });
  assert.equal(record.legacy, true);
});

test('第一版存档从目标格恢复挑战阶段，用过提示的掌握不保留', () => {
  const raw = (p) =>
    JSON.stringify({
      version: 1,
      position: p.position,
      completed: true,
      progress: { hintLevel: p.hintLevel, completed: true, mastered: true, checking: false },
    });
  const challenge = load(fixed(raw({ position: 'h1', hintLevel: 1 })), lesson('rook-vertical'));
  assert.equal(challenge.phase, 'check');
  assert.deepEqual(challenge.progress.checks, [true]);
  const assisted = load(fixed(raw({ position: 'a5', hintLevel: 2 })), lesson('rook-vertical'));
  assert.equal(assisted.phase, 'practice');
  assert.deepEqual(assisted.progress.checks, []);
});

test('旧版实战关卡存档迁移完整走子记录', () => {
  const v2 = {
    version: 2,
    position: 'f1',
    completed: true,
    started: true,
    progress: { hintLevel: 1, completed: true, mastered: false, checking: false, checks: [] },
    game: { version: 1, initialFen: 'k3r3/8/8/8/8/8/8/4K3 w - - 0 1', moves: [{ from: 'e1', to: 'f1' }] },
  };
  const record = load(fixed(JSON.stringify(v2)), lesson('king-safety-check'));
  assert.deepEqual(record.moves, [{ from: 'e1', to: 'f1' }]);
  assert.equal(record.progress.practiceDone, true);
});

test('旧版进度字段损坏时标记需要恢复并保留位置', () => {
  const raw = JSON.stringify({ version: 1, position: 'b2', completed: false, progress: { hintLevel: 'bad' } });
  const record = load(fixed(raw), lesson('rook-vertical'));
  assert.equal(record.recoveryRequired, true);
  assert.deepEqual(record.moves, [{ from: 'a1', to: 'b2' }]);
  assert.equal(record.progress.hintLevel, 0);
});

test('对局历史按新到旧保存，同一标识不重复，最多保留十局', () => {
  const storage = memory();
  for (let index = 0; index < 12; index++) {
    assert.equal(savePracticeResult(storage, historyRecord(`game-${index}`)), true);
  }
  const loaded = loadPracticeHistory(storage);
  assert.equal(loaded.available, true);
  assert.equal(loaded.damaged, false);
  assert.equal(loaded.games.length, 10);
  assert.equal(loaded.games[0].id, 'game-11');
  assert.equal(loaded.games.at(-1).id, 'game-2');

  assert.equal(savePracticeResult(storage, historyRecord('game-11')), true);
  const deduped = loadPracticeHistory(storage);
  assert.equal(deduped.games.filter((game) => game.id === 'game-11').length, 1);
  assert.equal(deduped.games[0].id, 'game-11');
});

test('对局历史保留结果、走法与规则事实', () => {
  const storage = memory();
  const fact = {
    kind: 'responded-check',
    fen: '4r2k/8/8/8/8/8/8/4K3 w - - 0 1',
    from: 'e1',
    to: 'd1',
  };
  const record = historyRecord('checked', {
    result: { winner: 'w', reason: 'checkmate' },
    review: [fact],
  });
  assert.equal(savePracticeResult(storage, record), true);
  const [saved] = loadPracticeHistory(storage).games;
  assert.deepEqual(saved.result, { winner: 'w', reason: 'checkmate' });
  assert.deepEqual(saved.review, [fact]);
});

test('损坏的对局历史只影响展示，原始记录不被覆盖', () => {
  const storage = memory();
  storage.setItem(HISTORY_KEY, '{broken');
  const broken = loadPracticeHistory(storage);
  assert.deepEqual(broken.games, []);
  assert.equal(broken.damaged, true);
  assert.equal(storage.getItem(HISTORY_KEY), '{broken');

  const valid = historyRecord('valid');
  storage.setItem(HISTORY_KEY, JSON.stringify({ version: 1, games: [valid, { id: 'bad' }] }));
  const partial = loadPracticeHistory(storage);
  assert.deepEqual(
    partial.games.map((game) => game.id),
    ['valid'],
  );
  assert.equal(partial.damaged, true);
  assert.equal(storage.getItem(HISTORY_KEY), JSON.stringify({ version: 1, games: [valid, { id: 'bad' }] }));
});

test('对局历史不可用时不读取也不写入', () => {
  const denied = {
    getItem() {
      throw new Error('denied');
    },
    setItem() {
      throw new Error('denied');
    },
  };
  const loaded = loadPracticeHistory(denied);
  assert.equal(loaded.available, false);
  assert.deepEqual(loaded.games, []);
  assert.equal(savePracticeResult(denied, historyRecord('denied')), false);
});

test('当前对局缺少标识时补发，保存后恢复同一标识', () => {
  const storage = memory();
  storage.setItem(GAME_KEY, JSON.stringify({ version: 1, settings, moves: [] }));
  const loaded = loadGame(storage);
  assert.equal(typeof loaded.id, 'string');
  assert.ok(loaded.id.length > 0);
  assert.equal(saveGame(storage, settings, [], null, loaded.id), true);
  assert.equal(loadGame(storage).id, loaded.id);
});

test('对局历史保存可选分析结果，并按 id 幂等更新', () => {
  const storage = memory();
  const analysis = [
    {
      kind: 'material-loss',
      fen: '6k1/5ppp/8/8/8/8/8/R6K w - - 0 1',
      played: { from: 'a1', to: 'a2' },
      suggested: { from: 'a1', to: 'a8' },
      loss: 400,
      completedDepth: 3,
    },
  ];
  const record = historyRecord('reviewed', { analysis });
  assert.equal(savePracticeResult(storage, record), true);
  assert.deepEqual(loadPracticeHistory(storage).games[0].analysis, analysis);

  const updated = [{ ...analysis[0], loss: 320 }];
  assert.equal(updatePracticeAnalysis(storage, 'reviewed', updated), true);
  assert.deepEqual(loadPracticeHistory(storage).games[0].analysis, updated);
  assert.equal(updatePracticeAnalysis(storage, 'reviewed', updated), true);
  assert.equal(loadPracticeHistory(storage).games.length, 1);
  assert.equal(updatePracticeAnalysis(storage, 'missing', updated), false);
  assert.equal(updatePracticeAnalysis(storage, 'reviewed', [{ kind: 'bad' }]), false);
});

test('分析字段损坏时丢弃分析但保留对局与规则事实', () => {
  const storage = memory();
  const record = historyRecord('kept');
  storage.setItem(HISTORY_KEY, JSON.stringify({ version: 1, games: [{ ...record, analysis: [{ kind: 'bad' }] }] }));
  const loaded = loadPracticeHistory(storage);
  assert.equal(loaded.games.length, 1);
  assert.deepEqual(loaded.games[0].analysis, []);
  assert.deepEqual(loaded.games[0].moves, record.moves);
});

test('三档复盘支持 good-move、grade 和最多 3 条记录，旧记录无 grade 时兼容推导', () => {
  const storage = memory();
  const fen = '6k1/5ppp/8/8/8/8/8/R6K w - - 0 1';
  const analysis = [
    {
      grade: 'good',
      kind: 'good-move',
      fen,
      played: { from: 'a1', to: 'a8' },
      suggested: { from: 'a1', to: 'a8' },
      loss: 0,
      completedDepth: 14,
    },
    {
      grade: 'blunder',
      kind: 'material-loss',
      fen,
      played: { from: 'a1', to: 'a2' },
      suggested: { from: 'a1', to: 'a8' },
      loss: 400,
      completedDepth: 14,
    },
    {
      grade: 'inaccuracy',
      kind: 'position-loss',
      fen,
      played: { from: 'a1', to: 'b1' },
      suggested: { from: 'a1', to: 'a8' },
      loss: 160,
      completedDepth: 14,
    },
  ];
  assert.equal(savePracticeResult(storage, historyRecord('graded', { analysis })), true);
  assert.deepEqual(loadPracticeHistory(storage).games[0].analysis, analysis);

  // Reject 4 entries or unknown grade.
  assert.equal(updatePracticeAnalysis(storage, 'graded', [...analysis, analysis[0]]), false);
  assert.equal(updatePracticeAnalysis(storage, 'graded', [{ ...analysis[0], grade: 'super' }]), false);

  assert.equal(normalizeAnalysisGrade({ kind: 'good-move', loss: 0 }), 'good');
  assert.equal(normalizeAnalysisGrade({ kind: 'missed-mate', loss: 0 }), 'blunder');
  assert.equal(normalizeAnalysisGrade({ kind: 'material-loss', loss: 300 }), 'blunder');
  assert.equal(normalizeAnalysisGrade({ kind: 'position-loss', loss: 150 }), 'inaccuracy');
  assert.equal(normalizeAnalysisGrade({ grade: 'good', kind: 'position-loss', loss: 200 }), 'good');
});

test('小天地装扮键纳入个人键隔离，读写、损坏修复与不可用降级正常', () => {
  assert.equal(STORAGE_KEYS.corner, 'chess-kids-corner-v1');
  assert.ok(PERSONAL_KEYS.includes(STORAGE_KEYS.corner));
  assert.equal(isPersonalKey(STORAGE_KEYS.corner), true);

  const storage = memory();
  assert.deepEqual(loadCornerPreferences(storage), {
    appearance: 'day',
    boardTheme: 'classic',
    companionAccessory: 'none',
  });
  assert.equal(
    saveCornerPreferences(storage, { appearance: 'night', boardTheme: 'theater', companionAccessory: 'scarf' }),
    true,
  );
  assert.deepEqual(loadCornerPreferences(storage), {
    appearance: 'night',
    boardTheme: 'theater',
    companionAccessory: 'scarf',
  });

  // Older v1 corner records without `appearance` keep their theme/accessory and default to daylight.
  storage.setItem(
    STORAGE_KEYS.corner,
    JSON.stringify({ version: 1, boardTheme: 'meadow', companionAccessory: 'loupe' }),
  );
  assert.deepEqual(loadCornerPreferences(storage), {
    appearance: 'day',
    boardTheme: 'meadow',
    companionAccessory: 'loupe',
  });

  // Invalid fields fall back safely when saving.
  assert.equal(
    saveCornerPreferences(storage, { appearance: 'neon', boardTheme: 'unknown', companionAccessory: 'bad' }),
    true,
  );
  assert.deepEqual(loadCornerPreferences(storage), {
    appearance: 'day',
    boardTheme: 'classic',
    companionAccessory: 'none',
  });

  // Corrupt JSON repairs silently to defaults.
  storage.setItem(STORAGE_KEYS.corner, '{broken');
  assert.deepEqual(loadCornerPreferences(storage), {
    appearance: 'day',
    boardTheme: 'classic',
    companionAccessory: 'none',
  });
  assert.deepEqual(JSON.parse(storage.getItem(STORAGE_KEYS.corner)), {
    version: 1,
    appearance: 'day',
    boardTheme: 'classic',
    companionAccessory: 'none',
  });

  // Storage throwing returns default and false without throwing.
  const denied = {
    getItem() {
      throw new Error('denied');
    },
    setItem() {
      throw new Error('denied');
    },
  };
  assert.deepEqual(loadCornerPreferences(denied), {
    appearance: 'day',
    boardTheme: 'classic',
    companionAccessory: 'none',
  });
  assert.equal(saveCornerPreferences(denied, { boardTheme: 'walnut', companionAccessory: 'scarf' }), false);
});

test('错题本 source: game 支持合法局面往返读写，并静默丢弃非法 FEN / 错执棋方 / 非法最佳着法', () => {
  const storage = memory();
  const whiteMateFen = '6k1/5ppp/8/8/8/8/8/R6K w - - 0 1';
  const blackPromoFen = '7k/6pp/8/8/8/8/p5PP/5R1K b - - 0 1';

  const validWhite = {
    id: 'game:11111111:a1a8',
    source: 'game',
    fen: whiteMateFen,
    side: 'w',
    played: { from: 'a1', to: 'a2' },
    best: { from: 'a1', to: 'a8' },
    kind: 'missed-mate',
    knowledge: 'checkmate',
    difficulty: 2,
    wrongCount: 1,
    streak: 0,
    lastSeenDay: 20450,
    dueDay: 20451,
    resolved: false,
  };
  const validBlackPromo = {
    id: 'game:22222222:a2a1q',
    source: 'game',
    fen: blackPromoFen,
    side: 'b',
    played: { from: 'h8', to: 'g8' },
    best: { from: 'a2', to: 'a1', promotion: 'q' },
    kind: 'position-loss',
    knowledge: 'tactic-combo',
    difficulty: 3,
    wrongCount: 1,
    streak: 0,
    lastSeenDay: 20451,
    dueDay: 20452,
    resolved: false,
  };

  assert.equal(saveMistakes(storage, [validWhite, validBlackPromo]), true);
  const loaded = loadMistakes(storage);
  assert.equal(loaded.length, 2);
  assert.deepEqual(
    loaded.find((item) => item.id === validWhite.id),
    validWhite,
  );
  assert.deepEqual(
    loaded.find((item) => item.id === validBlackPromo.id),
    validBlackPromo,
  );

  // Inject corrupted entries alongside a valid one: illegal FEN, wrong turn, illegal best move, unknown kind.
  const corruptList = [
    validWhite,
    { ...validWhite, id: 'game:bad-fen', fen: 'not-a-fen' },
    { ...validWhite, id: 'game:wrong-side', side: 'b' },
    { ...validWhite, id: 'game:illegal-best', best: { from: 'a1', to: 'h8' } },
    { ...validWhite, id: 'game:bad-kind', kind: 'good-move' },
    { ...validWhite, id: 'game:bad-played', played: { from: 'z9', to: 'a2' } },
  ];
  storage.setItem(STORAGE_KEYS.mistakes, JSON.stringify({ version: 1, entries: corruptList }));
  const cleaned = loadMistakes(storage);
  assert.equal(cleaned.length, 1);
  assert.equal(cleaned[0].id, validWhite.id);
});
