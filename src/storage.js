// Each lesson is stored as its own versioned record so one damaged record never
// affects another. Damaged records are kept untouched until an explicit restart.
import { freshProgress } from './progress.js';
import { lessons } from './courses.js';
import { text } from './text.js';

const KEY = 'chess-kids-lesson-v1';
const ACTIVE_KEY = 'chess-kids-active-lesson';
const GAME_KEY = 'chess-kids-game-v1';
const PREFERENCE_KEY = 'chess-kids-preferences-v1';
const VERSION = 3;
const GAME_VERSION = 1;
const SIDES = ['w', 'b'];
const ASSISTANCE = ['learn', 'try', 'solo'];
const LEVELS = [1, 2, 3];
const SQUARE = /^[a-h][1-8]$/;
const keyFor = (id) => (id === 'rook-vertical' ? KEY : `${KEY}:${id}`);

export function freshRecord() {
  return { version: VERSION, phase: 'practice', moves: [], errors: 0, started: false, progress: freshProgress() };
}

const validMoves = (moves) =>
  Array.isArray(moves) &&
  moves.every(
    (item) =>
      item &&
      SQUARE.test(item.from) &&
      SQUARE.test(item.to) &&
      (item.promotion === undefined || /^[qrbn]$/.test(item.promotion)),
  );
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
      return { settings: data.settings, moves: data.moves, undoRemaining, damaged: false, available: true };
    }
  } catch {
    /* fall through */
  }
  return { settings: null, moves: [], damaged: true, available: true };
}

export function saveGame(storage, settings, moves, undoRemaining = null) {
  if (!validSettings(settings) || !validMoves(moves)) return false;
  const record = { version: GAME_VERSION, settings, moves };
  if (Number.isInteger(undoRemaining) && undoRemaining >= 0) record.undoRemaining = undoRemaining;
  try {
    storage.setItem(GAME_KEY, JSON.stringify(record));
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
