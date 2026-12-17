// Each lesson is stored as its own versioned record so one damaged record never
// affects another. Damaged records are kept untouched until an explicit restart.
import { validateFen } from 'chess.js';
import { freshProgress, isMastered, localDay } from './progress.js';
import { lessons } from './courses.js';
import { text } from './text.js';

const KEY = 'chess-kids-lesson-v1';
const ACTIVE_KEY = 'chess-kids-active-lesson';
const GAME_KEY = 'chess-kids-game-v1';
const PREFERENCE_KEY = 'chess-kids-preferences-v1';
const HISTORY_KEY = 'chess-kids-practice-history-v1';
const FEEDBACK_KEY = 'chess-kids-feedback-v1';
const ONLINE_SERVER_KEY = 'chess-kids-online-server-v1';
const VERSION = 3;
const GAME_VERSION = 1;
const HISTORY_VERSION = 1;
const HISTORY_LIMIT = 10;
const SIDES = ['w', 'b'];
const ASSISTANCE = ['learn', 'try', 'solo'];
const LEVELS = [1, 2, 3];
const SQUARE = /^[a-h][1-8]$/;
const keyFor = (id) => (id === 'rook-vertical' ? KEY : `${KEY}:${id}`);

export function freshRecord() {
  return { version: VERSION, phase: 'practice', moves: [], errors: 0, started: false, progress: freshProgress() };
}

const validMove = (move) =>
  Boolean(move) &&
  SQUARE.test(move.from) &&
  SQUARE.test(move.to) &&
  (move.promotion === undefined || /^[qrbn]$/.test(move.promotion));
const validMoves = (moves) => Array.isArray(moves) && moves.every(validMove);
const validChecks = (checks) =>
  Array.isArray(checks) && checks.length <= 5 && checks.every((value) => typeof value === 'boolean');
const validProgress = (p) =>
  p &&
  Number.isInteger(p.hintLevel) &&
  p.hintLevel >= 0 &&
  p.hintLevel <= 3 &&
  typeof p.practiceDone === 'boolean' &&
  validChecks(p.checks);

function readCurrent(data) {
  const base =
    ['practice', 'check'].includes(data.phase) &&
    validMoves(data.moves) &&
    Number.isInteger(data.errors) &&
    data.errors >= 0 &&
    typeof data.started === 'boolean';
  const record = freshRecord();
  if (base) Object.assign(record, { phase: data.phase, moves: data.moves, errors: data.errors, started: data.started });
  const progressValid = validProgress(data.progress);
  if (progressValid) record.progress = data.progress;
  if (!base || !progressValid) return { ...record, recoveryRequired: true, storageStatus: 'damaged' };
  return { ...record, storageStatus: 'saved' };
}

// Versions 1 and 2 stored the piece square (diagram) or a game snapshot (legal).
function readLegacy(data, course) {
  if (!SQUARE.test(data.position) || typeof data.completed !== 'boolean') return null;
  const p = data.progress;
  const valid =
    p &&
    Number.isInteger(p.hintLevel) &&
    p.hintLevel >= 0 &&
    p.hintLevel <= 3 &&
    ['completed', 'mastered', 'checking'].every((key) => typeof p[key] === 'boolean') &&
    p.completed === data.completed &&
    (p.checks === undefined || validChecks(p.checks)) &&
    (p.checkFailed === undefined || typeof p.checkFailed === 'boolean');
  const old = valid ? { ...p } : { hintLevel: 0, completed: data.completed, mastered: false, checking: false };
  if (data.version === 1) {
    // Legacy completions cleared the challenge flag. Recover it from the goal.
    if (data.completed && course && data.position === course.check.goal.square) old.checking = true;
    if (old.mastered && old.hintLevel > 0 && !old.checking) old.mastered = false;
  }
  const checks = [...(old.checks || [])];
  if (old.mastered && !checks.includes(true)) checks.push(true);
  const phase = old.checking ? 'check' : 'practice';
  let moves = [];
  if (course?.mode === 'legal') moves = validMoves(data.game?.moves) ? data.game.moves : [];
  else if (course) {
    const [start] = Object.keys(course[phase].board);
    if (data.position !== start) moves = [{ from: start, to: data.position }];
  }
  const progress = {
    hintLevel: old.hintLevel,
    practiceDone: old.completed || old.checking || old.mastered,
    checks: checks.slice(-5),
    ...(Number.isInteger(old.dueDay) ? { interval: 1, dueDay: old.dueDay } : {}),
  };
  const record = { ...freshRecord(), phase, moves, started: data.started === true, progress, legacy: true };
  return valid || !p
    ? { ...record, storageStatus: 'saved' }
    : { ...record, progress: freshProgress(), recoveryRequired: true, storageStatus: 'damaged' };
}

export function load(storage, course = lessons[0]) {
  let raw;
  try {
    if (!storage) throw new Error('Storage unavailable');
    raw = storage.getItem(keyFor(course.id));
  } catch {
    return { ...freshRecord(), storageStatus: 'unavailable' };
  }
  if (raw == null) return { ...freshRecord(), storageStatus: 'ready' };
  try {
    const data = JSON.parse(raw);
    const record =
      data?.version === VERSION ? readCurrent(data) : [1, 2].includes(data?.version) ? readLegacy(data, course) : null;
    if (record && !record.recoveryRequired && isMastered(record.progress) && record.progress.interval === undefined) {
      Object.assign(record.progress, { interval: 1, dueDay: localDay() + 1 });
      // Preserve legacy board recovery until the learner next saves a move.
      data.progress.interval = 1;
      data.progress.dueDay = record.progress.dueDay;
      try {
        storage.setItem(keyFor(course.id), JSON.stringify(data));
      } catch {
        record.storageStatus = 'unavailable';
      }
    }
    if (record) return record;
  } catch {
    /* fall through to damaged */
  }
  return { ...freshRecord(), recoveryRequired: true, storageStatus: 'damaged' };
}

export function save(storage, record, id = lessons[0].id) {
  if (record.recoveryRequired) return false;
  // These fields are runtime-only and must not be written to the saved record.
  // eslint-disable-next-line no-unused-vars
  const { storageStatus, recoveryRequired, legacy, ...data } = record;
  try {
    storage.setItem(keyFor(id), JSON.stringify({ ...data, version: VERSION }));
    return true;
  } catch {
    return false;
  }
}

export function loadActiveLesson(storage) {
  try {
    const id = storage.getItem(ACTIVE_KEY);
    return lessons.find((item) => item.id === id) || lessons[0];
  } catch {
    return lessons[0];
  }
}

export function saveActiveLesson(storage, id) {
  try {
    storage.setItem(ACTIVE_KEY, id);
    return true;
  } catch {
    return false;
  }
}

export function storageMessage(status) {
  return text.storage[status] || text.storage.unavailable;
}

// Practice preferences and the current game live in their own keys, like lessons.
const validSettings = (settings) =>
  Boolean(settings) &&
  SIDES.includes(settings.side) &&
  ASSISTANCE.includes(settings.assistance) &&
  LEVELS.includes(settings.level);

export function newGameId() {
  if (globalThis.crypto?.randomUUID) return globalThis.crypto.randomUUID();
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
}

export function loadPreferences(storage) {
  try {
    const data = JSON.parse(storage.getItem(PREFERENCE_KEY));
    return validSettings(data) ? { side: data.side, assistance: data.assistance, level: data.level } : null;
  } catch {
    return null;
  }
}

export function savePreferences(storage, settings) {
  if (!validSettings(settings)) return false;
  try {
    storage.setItem(PREFERENCE_KEY, JSON.stringify(settings));
    return true;
  } catch {
    return false;
  }
}

// Sound and motion preferences live in their own key so saving a game's setup
// (side, assistance, level) never overwrites them.
export function loadFeedbackPreferences(storage) {
  try {
    const data = JSON.parse(storage.getItem(FEEDBACK_KEY));
    return { sound: data?.sound !== false, motion: data?.motion !== false };
  } catch {
    return { sound: true, motion: true };
  }
}

export function saveFeedbackPreferences(storage, prefs) {
  try {
    storage.setItem(
      FEEDBACK_KEY,
      JSON.stringify({ version: 1, sound: prefs?.sound !== false, motion: prefs?.motion !== false }),
    );
    return true;
  } catch {
    return false;
  }
}

export function loadGame(storage) {
  let raw;
  try {
    raw = storage.getItem(GAME_KEY);
  } catch {
    return { settings: null, moves: [], damaged: false, available: false };
  }
  if (raw == null) return null;
  try {
    const data = JSON.parse(raw);
    if (data?.version === GAME_VERSION && validSettings(data.settings) && validMoves(data.moves)) {
      const undoRemaining = Number.isInteger(data.undoRemaining) && data.undoRemaining >= 0 ? data.undoRemaining : null;
      // Version 1 records predate ids; issue one so a finished game can be stored once.
      const id = typeof data.id === 'string' && data.id ? data.id : newGameId();
      return { id, settings: data.settings, moves: data.moves, undoRemaining, damaged: false, available: true };
    }
  } catch {
    /* fall through */
  }
  return { settings: null, moves: [], damaged: true, available: true };
}

export function saveGame(storage, settings, moves, undoRemaining = null, id = null) {
  if (!validSettings(settings) || !validMoves(moves)) return false;
  const record = { version: GAME_VERSION, settings, moves };
  if (id) record.id = id;
  if (Number.isInteger(undoRemaining) && undoRemaining >= 0) record.undoRemaining = undoRemaining;
  try {
    storage.setItem(GAME_KEY, JSON.stringify(record));
    return true;
  } catch {
    return false;
  }
}

const RESULT_REASONS = [
  'checkmate',
  'stalemate',
  'insufficient_material',
  'seventy_five_moves',
  'fivefold_repetition',
  'claim',
  'early',
];
const FACT_KINDS = ['missed-mate', 'lost-piece', 'won-piece', 'responded-check'];
const validFen = (fen) => typeof fen === 'string' && validateFen(fen).ok;

const validResult = (result) =>
  Boolean(result) &&
  RESULT_REASONS.includes(result.reason) &&
  (result.reason === 'checkmate' ? SIDES.includes(result.winner) : result.winner === null);

const validFact = (fact) => {
  if (!fact || !FACT_KINDS.includes(fact.kind) || !validFen(fact.fen)) return false;
  if (!SQUARE.test(fact.from) || !SQUARE.test(fact.to)) return false;
  if (fact.kind === 'missed-mate') return SIDES.includes(fact.victim);
  if (fact.kind === 'responded-check') return true;
  return typeof fact.name === 'string' && fact.name.length > 0 && SQUARE.test(fact.square);
};

const HISTORY_ANALYSIS_KINDS = ['missed-mate', 'material-loss', 'position-loss'];
const validAnalysisItem = (item) =>
  Boolean(item) &&
  HISTORY_ANALYSIS_KINDS.includes(item.kind) &&
  validFen(item.fen) &&
  validMove(item.played) &&
  validMove(item.suggested) &&
  Number.isFinite(item.loss) &&
  item.loss >= 0 &&
  Number.isInteger(item.completedDepth) &&
  item.completedDepth >= 0;
const validAnalysis = (analysis) =>
  Array.isArray(analysis) && analysis.length <= 2 && analysis.every(validAnalysisItem);

const validHistoryBase = (game) =>
  Boolean(game) &&
  typeof game.id === 'string' &&
  game.id.length > 0 &&
  typeof game.endedAt === 'string' &&
  !Number.isNaN(Date.parse(game.endedAt)) &&
  validSettings(game.settings) &&
  validResult(game.result) &&
  validMoves(game.moves) &&
  Array.isArray(game.review) &&
  game.review.length <= 2 &&
  game.review.every(validFact);

const HIGHLIGHT_KINDS = ['responded-check', 'won-piece', 'gave-check', 'castled', 'promoted'];
const validHighlights = (highlights) =>
  Array.isArray(highlights) &&
  highlights.length <= 5 &&
  highlights.every(
    (item) => Boolean(item) && HIGHLIGHT_KINDS.includes(item.kind) && Number.isInteger(item.count) && item.count >= 1,
  );

const validHistoryGame = (game) =>
  validHistoryBase(game) &&
  (game.highlights === undefined || validHighlights(game.highlights)) &&
  (game.analysis === undefined || validAnalysis(game.analysis));

// Invalid analysis or highlights are dropped without discarding the saved game and rule facts.
const readHistoryGame = (game) =>
  validHistoryBase(game)
    ? {
        ...game,
        highlights: validHighlights(game.highlights) ? game.highlights : [],
        analysis: validAnalysis(game.analysis) ? game.analysis : [],
      }
    : null;

// History is kept apart from the current game so a damaged list never blocks play.
export function loadPracticeHistory(storage) {
  let raw;
  try {
    raw = storage.getItem(HISTORY_KEY);
  } catch {
    return { games: [], damaged: false, available: false };
  }
  if (raw == null) return { games: [], damaged: false, available: true };
  try {
    const data = JSON.parse(raw);
    if (data?.version === HISTORY_VERSION && Array.isArray(data.games)) {
      const games = data.games.map(readHistoryGame).filter(Boolean).slice(0, HISTORY_LIMIT);
      return { games, damaged: games.length !== data.games.length, available: true };
    }
  } catch {
    /* fall through to damaged */
  }
  return { games: [], damaged: true, available: true };
}

export function savePracticeResult(storage, record) {
  if (!validHistoryGame(record)) return false;
  const current = loadPracticeHistory(storage);
  if (!current.available) return false;
  const games = [record, ...current.games.filter((game) => game.id !== record.id)].slice(0, HISTORY_LIMIT);
  try {
    storage.setItem(HISTORY_KEY, JSON.stringify({ version: HISTORY_VERSION, games }));
    return true;
  } catch {
    return false;
  }
}

// Idempotently add engine review to an already-saved game. Older records keep working.
export function updatePracticeAnalysis(storage, id, analysis) {
  if (typeof id !== 'string' || !validAnalysis(analysis)) return false;
  const current = loadPracticeHistory(storage);
  if (!current.available) return false;
  const index = current.games.findIndex((game) => game.id === id);
  if (index < 0) return false;
  const games = current.games.map((game, position) => (position === index ? { ...game, analysis } : game));
  try {
    storage.setItem(HISTORY_KEY, JSON.stringify({ version: HISTORY_VERSION, games }));
    return true;
  } catch {
    return false;
  }
}

// Only the relay address is kept; online games themselves are never stored.
export function loadOnlineServer(storage) {
  try {
    const value = storage.getItem(ONLINE_SERVER_KEY);
    return typeof value === 'string' && /^wss?:\/\/\S+$/i.test(value) ? value : null;
  } catch {
    return null;
  }
}

export function saveOnlineServer(storage, url) {
  if (typeof url !== 'string' || !/^wss?:\/\/\S+$/i.test(url)) return false;
  try {
    storage.setItem(ONLINE_SERVER_KEY, url);
    return true;
  } catch {
    return false;
  }
}

export function clearGame(storage) {
  try {
    storage.removeItem(GAME_KEY);
    return true;
  } catch {
    return false;
  }
}
