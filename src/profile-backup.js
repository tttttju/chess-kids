// Single-profile JSON backup, strict import preview/validation and raw rescue
// dumps. Pure data logic: no DOM, no engine startup.
import { lessons } from './courses.js';
import { isMastered } from './progress.js';
import { replay } from './lesson.js';
import { RulesGame } from './rules.js';
import { scenarioFen } from './practice-scenarios.js';
import {
  parseLessonRaw,
  parseGameRaw,
  parseHistoryRaw,
  parsePreferencesRaw,
  parseFeedbackRaw,
  isLessonId,
  PERSONAL_KEYS,
  STORAGE_KEYS,
  lessonKey,
} from './storage.js';
import {
  MAX_CUSTOM_AVATAR_LENGTH,
  isAvatarValue,
  validateName,
  nameKey,
  profileDataKeyIds,
  physicalKey,
} from './profiles.js';

export const MAX_BACKUP_BYTES = 2 * 1024 * 1024;
export const BACKUP_FORMAT = 'chess-kids-profile';
export const BACKUP_VERSION = 1;
export const RESCUE_FORMAT = 'chess-kids-rescue';

export const LIMITS = Object.freeze({
  lessons: lessons.length,
  lessonMoves: 200,
  gameMoves: 1024,
  historyGames: 10,
  reviewFacts: 2,
  highlights: 5,
  analysis: 3,
  checks: 5,
  errors: 1_000_000,
  undoRemaining: 100_000,
  completedDepth: 100,
  loss: 1_000_000,
  idLength: 128,
  endedAtLength: 64,
  fenLength: 100,
  pieceNameLength: 32,
  maxString: 4096,
  maxArray: 2048,
  maxKeys: 64,
  maxDepth: 16,
});

const DANGEROUS_KEYS = new Set(['__proto__', 'constructor', 'prototype']);
const isPlainObject = (value) =>
  Boolean(value) &&
  typeof value === 'object' &&
  !Array.isArray(value) &&
  Object.getPrototypeOf(value) === Object.prototype;
const hasOwn = (object, key) => Object.prototype.hasOwnProperty.call(object, key);
const fail = (reason, entry = null, extra = {}) => ({ ok: false, reason, entry, ...extra });

function scanStructure(root) {
  const stack = [{ value: root, path: '$', depth: 0 }];
  while (stack.length) {
    const { value, path, depth } = stack.pop();
    if (depth > LIMITS.maxDepth) return { ok: false, reason: 'structure', path };
    if (typeof value === 'string') {
      const limit = path === '$.profile.avatar' ? MAX_CUSTOM_AVATAR_LENGTH : LIMITS.maxString;
      if (value.length > limit) return { ok: false, reason: 'structure', path };
      continue;
    }
    if (typeof value === 'number') {
      if (!Number.isFinite(value) || Math.abs(value) > 1e9) return { ok: false, reason: 'structure', path };
      continue;
    }
    if (value === null || typeof value === 'boolean') continue;
    if (Array.isArray(value)) {
      if (value.length > LIMITS.maxArray) return { ok: false, reason: 'structure', path };
      for (let index = 0; index < value.length; index++) {
        stack.push({ value: value[index], path: `${path}[${index}]`, depth: depth + 1 });
      }
      continue;
    }
    if (typeof value === 'object') {
      const keys = Object.keys(value);
      if (keys.length > LIMITS.maxKeys) return { ok: false, reason: 'structure', path };
      for (const key of keys) {
        if (DANGEROUS_KEYS.has(key)) return { ok: false, reason: 'unsafe', path: `${path}.${key}` };
        stack.push({ value: value[key], path: `${path}.${key}`, depth: depth + 1 });
      }
      continue;
    }
    return { ok: false, reason: 'structure', path };
  }
  return { ok: true };
}

// eslint-disable-next-line no-control-regex
const CONTROL_CHARS = /[\u0000-\u001f\u007f]/;
const validShortId = (value) =>
  typeof value === 'string' && value.length > 0 && value.length <= LIMITS.idLength && !CONTROL_CHARS.test(value);
const validFenLength = (fen) => typeof fen === 'string' && fen.length <= LIMITS.fenLength;

function replayableMoves(moves, initialFen) {
  try {
    const game = new RulesGame(initialFen);
    for (const move of moves) {
      if (!move || !game.move(move.from, move.to, move.promotion)) return false;
    }
    return true;
  } catch {
    return false;
  }
}

function lessonReplayable(course, record) {
  try {
    replay(course, record.phase, record.moves);
    return true;
  } catch {
    return false;
  }
}

function validateGameEntry(game) {
  if (!isPlainObject(game)) return fail('game', { type: 'game' });
  if (Array.isArray(game.moves) && game.moves.length > LIMITS.gameMoves) {
    return fail('limit', { type: 'game' });
  }
  if (hasOwn(game, 'id') && game.id !== undefined && game.id !== null && !validShortId(game.id)) {
    return fail('game', { type: 'game' });
  }
  if (
    hasOwn(game, 'undoRemaining') &&
    game.undoRemaining !== undefined &&
    game.undoRemaining !== null &&
    !(Number.isInteger(game.undoRemaining) && game.undoRemaining >= 0 && game.undoRemaining <= LIMITS.undoRemaining)
  ) {
    return fail('game', { type: 'game' });
  }
  let parsed;
  try {
    parsed = parseGameRaw(JSON.stringify(game));
  } catch {
    return fail('game', { type: 'game' });
  }
  if (parsed.status !== 'ok') return fail('game', { type: 'game' });
  const initialFen = scenarioFen(parsed.data.settings.scenarioId, parsed.data.settings.side);
  if (!replayableMoves(parsed.data.moves, initialFen)) return fail('moves', { type: 'game' });
  return { ok: true, data: parsed.data };
}

function validateHistoryEntry(history) {
  if (!isPlainObject(history)) return fail('history', { type: 'history' });
  if (Array.isArray(history.games) && history.games.length > LIMITS.historyGames) {
    return fail('limit', { type: 'history' });
  }
  let parsed;
  try {
    parsed = parseHistoryRaw(JSON.stringify(history));
  } catch {
    return fail('history', { type: 'history' });
  }
  if (parsed.status !== 'ok') {
    if (parsed.reason === 'limit') return fail('limit', { type: 'history' });
    if (parsed.reason === 'games' && parsed.bad?.length) {
      return fail('history', { type: 'historyGame', index: parsed.bad[0].index });
    }
    return fail('history', { type: 'history' });
  }
  const seen = new Set();
  for (let index = 0; index < parsed.data.games.length; index++) {
    const game = parsed.data.games[index];
    if (!validShortId(game.id)) return fail('history', { type: 'historyGame', index });
    if (seen.has(game.id)) return fail('duplicateGame', { type: 'historyGame', index });
    seen.add(game.id);
    if (typeof game.endedAt !== 'string' || game.endedAt.length > LIMITS.endedAtLength) {
      return fail('history', { type: 'historyGame', index });
    }
    for (const fact of game.review) {
      if (!validFenLength(fact.fen)) return fail('history', { type: 'historyGame', index });
      if (fact.name !== undefined && (typeof fact.name !== 'string' || fact.name.length > LIMITS.pieceNameLength)) {
        return fail('history', { type: 'historyGame', index });
      }
    }
    for (const item of game.analysis || []) {
      if (!validFenLength(item.fen)) return fail('history', { type: 'historyGame', index });
      if (!Number.isInteger(item.completedDepth) || item.completedDepth > LIMITS.completedDepth) {
        return fail('history', { type: 'historyGame', index });
      }
      if (!Number.isFinite(item.loss) || item.loss < 0 || item.loss > LIMITS.loss) {
        return fail('history', { type: 'historyGame', index });
      }
    }
    const initialFen = scenarioFen(game.settings.scenarioId, game.settings.side);
    if (!replayableMoves(game.moves, initialFen)) return fail('moves', { type: 'historyGame', index });
  }
  return { ok: true, data: parsed.data };
}

// Validate an already-parsed snapshot data block and rebuild it from the
// whitelist. Returns canonical data ready to write into a new profile.
const DATA_FIELDS = ['lessons', 'activeLesson', 'game', 'history', 'preferences', 'feedback'];
const calendarDay = (value) => Number.isInteger(value) && Math.abs(value) <= 100_000_000;

function validSchedule({ interval, dueDay, lastResultDay }) {
  if (lastResultDay !== undefined && !calendarDay(lastResultDay)) return false;
  if (interval === undefined) return dueDay === undefined;
  if (interval === 0) return dueDay === null;
  return [1, 3, 7].includes(interval) && calendarDay(dueDay);
}

export function validateImportData(data) {
  if (!isPlainObject(data)) return fail('invalid', { type: 'file' });
  if (hasOwn(data, 'format') || hasOwn(data, 'entries')) return fail('invalid', { type: 'file' });
  const scan = scanStructure(data);
  if (!scan.ok) return fail(scan.reason, { type: 'file' }, { path: scan.path });
  if (
    Object.keys(data).length !== DATA_FIELDS.length ||
    !DATA_FIELDS.every((key) => hasOwn(data, key) && data[key] !== undefined)
  ) {
    return fail('invalid', { type: 'file' });
  }
  if (!isPlainObject(data.lessons)) return fail('lessons', { type: 'lessons' });
  const rawLessons = data.lessons;
  for (const key of Object.keys(rawLessons)) {
    if (!isLessonId(key)) return fail('unknownCourse', { type: 'lesson', id: key });
  }
  const lessonsOut = {};
  for (const course of lessons) {
    if (!hasOwn(rawLessons, course.id)) continue;
    const value = rawLessons[course.id];
    if (!isPlainObject(value)) return fail('lessons', { type: 'lesson', id: course.id });
    if (Array.isArray(value.moves) && value.moves.length > LIMITS.lessonMoves) {
      return fail('limit', { type: 'lesson', id: course.id });
    }
    let parsed;
    try {
      parsed = parseLessonRaw(course, JSON.stringify(value));
    } catch {
      return fail('lessons', { type: 'lesson', id: course.id });
    }
    if (parsed.status !== 'ok') return fail('lessons', { type: 'lesson', id: course.id });
    if (parsed.record.errors > LIMITS.errors) return fail('limit', { type: 'lesson', id: course.id });
    if (!validSchedule(parsed.data.progress) || (value.version === 3 && !validSchedule(value.progress)))
      return fail('lessons', { type: 'lesson', id: course.id });
    if (!lessonReplayable(course, parsed.record)) return fail('moves', { type: 'lesson', id: course.id });
    lessonsOut[course.id] = parsed.data;
  }

  let activeLesson = null;
  if (data.activeLesson !== null) {
    if (typeof data.activeLesson !== 'string' || !isLessonId(data.activeLesson)) {
      return fail('activeLesson', { type: 'activeLesson' });
    }
    activeLesson = data.activeLesson;
  }

  let game = null;
  if (data.game !== null) {
    const checked = validateGameEntry(data.game);
    if (!checked.ok) return checked;
    game = checked.data;
  }

  const checkedHistory = validateHistoryEntry(data.history);
  if (!checkedHistory.ok) return checkedHistory;
  const history = checkedHistory.data;

  if (game?.id && history.games.some((item) => item.id === game.id)) {
    return fail('duplicateGame', { type: 'game' });
  }

  let preferences = null;
  if (data.preferences !== null) {
    if (!isPlainObject(data.preferences)) return fail('preferences', { type: 'preferences' });
    const parsed = parsePreferencesRaw(JSON.stringify(data.preferences));
    if (parsed.status !== 'ok') return fail('preferences', { type: 'preferences' });
    preferences = parsed.data;
  }

  let feedback = null;
  if (data.feedback !== null) {
    if (!isPlainObject(data.feedback)) return fail('feedback', { type: 'feedback' });
    const parsed = parseFeedbackRaw(JSON.stringify(data.feedback));
    if (parsed.status !== 'ok') return fail('feedback', { type: 'feedback' });
    feedback = parsed.data;
  }

  return {
    ok: true,
    data: { lessons: lessonsOut, activeLesson, game, history, preferences, feedback },
  };
}

export function previewProfileImport(text, { catalog = null, byteLength = null } = {}) {
  if (typeof text !== 'string') return fail('json', { type: 'file' });
  let size = byteLength;
  if (!Number.isInteger(size)) {
    try {
      size = new TextEncoder().encode(text).byteLength;
    } catch {
      size = text.length;
    }
  }
  if (size > MAX_BACKUP_BYTES) return fail('tooLarge', { type: 'file' });
  let parsed;
  try {
    parsed = JSON.parse(text);
  } catch {
    return fail('json', { type: 'file' });
  }
  const scan = scanStructure(parsed);
  if (!scan.ok) return fail(scan.reason, { type: 'file' }, { path: scan.path });
  if (!isPlainObject(parsed)) return fail('format', { type: 'file' });
  if (parsed.format !== BACKUP_FORMAT) return fail('format', { type: 'file' });
  if (parsed.version !== BACKUP_VERSION) return fail('version', { type: 'file' });
  if (
    typeof parsed.exportedAt !== 'string' ||
    parsed.exportedAt.length > LIMITS.endedAtLength ||
    Number.isNaN(Date.parse(parsed.exportedAt))
  ) {
    return fail('exportedAt', { type: 'file' });
  }
  if (!isPlainObject(parsed.profile)) return fail('profile', { type: 'profile' });
  const nameChecked = validateName(parsed.profile.name);
  if (!nameChecked.ok) return fail('name', { type: 'profile', field: 'name' });
  if (!isAvatarValue(parsed.profile.avatar)) return fail('avatar', { type: 'profile', field: 'avatar' });
  const checked = validateImportData(parsed.data);
  if (!checked.ok) return checked;
  const data = checked.data;
  let mastered = 0;
  for (const record of Object.values(data.lessons)) {
    if (isMastered(record.progress)) mastered++;
  }
  const nameConflict = catalog
    ? (catalog.profiles || []).some((profile) => nameKey(profile.name) === nameKey(nameChecked.name))
    : false;
  return {
    ok: true,
    preview: {
      name: nameChecked.name,
      avatar: parsed.profile.avatar,
      exportedAt: parsed.exportedAt,
      mastered,
      gameCount: data.history.games.length,
      hasGame: Boolean(data.game && data.game.moves.length),
      data,
      nameConflict,
      byteLength: size,
    },
  };
}

const readPhysical = (rawStorage, key) => {
  try {
    return { ok: true, value: rawStorage.getItem(key) };
  } catch {
    return { ok: false, value: null };
  }
};

export function exportProfileSnapshot(rawStorage, profileId, profile, { now = () => new Date() } = {}) {
  const damaged = [];
  const read = (logicalKey) => readPhysical(rawStorage, physicalKey(profileId, logicalKey));

  const lessonsOut = {};
  for (const course of lessons) {
    const got = read(lessonKey(course.id));
    if (!got.ok) {
      damaged.push({ type: 'lesson', id: course.id, reason: 'unavailable' });
      continue;
    }
    const parsed = parseLessonRaw(course, got.value);
    if (parsed.status === 'missing') continue;
    if (parsed.status === 'damaged') {
      damaged.push({ type: 'lesson', id: course.id, reason: parsed.reason });
      continue;
    }
    if (parsed.record.moves.length > LIMITS.lessonMoves) {
      damaged.push({ type: 'lesson', id: course.id, reason: 'limit' });
      continue;
    }
    if (parsed.record.errors > LIMITS.errors || !lessonReplayable(course, parsed.record)) {
      damaged.push({ type: 'lesson', id: course.id, reason: 'moves' });
      continue;
    }
    lessonsOut[course.id] = parsed.data;
  }

  let activeLesson = null;
  const activeRaw = read(STORAGE_KEYS.activeLesson);
  if (!activeRaw.ok) damaged.push({ type: 'activeLesson', reason: 'unavailable' });
  else if (activeRaw.value != null) {
    if (isLessonId(activeRaw.value)) activeLesson = activeRaw.value;
    else damaged.push({ type: 'activeLesson', reason: 'invalid' });
  }

  let game = null;
  const gameRaw = read(STORAGE_KEYS.game);
  if (!gameRaw.ok) damaged.push({ type: 'game', reason: 'unavailable' });
  else {
    const parsed = parseGameRaw(gameRaw.value);
    if (parsed.status === 'damaged') damaged.push({ type: 'game', reason: parsed.reason });
    else if (parsed.status === 'ok') {
      if (
        parsed.data.moves.length > LIMITS.gameMoves ||
        (parsed.data.id !== undefined && !validShortId(parsed.data.id)) ||
        (parsed.data.undoRemaining !== undefined && parsed.data.undoRemaining > LIMITS.undoRemaining) ||
        !replayableMoves(parsed.data.moves)
      ) {
        damaged.push({ type: 'game', reason: 'moves' });
      } else {
        game = parsed.data;
      }
    }
  }

  let history = { version: 1, games: [] };
  const historyRaw = read(STORAGE_KEYS.history);
  if (!historyRaw.ok) damaged.push({ type: 'history', reason: 'unavailable' });
  else {
    const parsed = parseHistoryRaw(historyRaw.value);
    if (parsed.status === 'damaged') {
      if (parsed.reason === 'games' && parsed.bad?.length) {
        for (const item of parsed.bad) damaged.push({ type: 'historyGame', index: item.index, reason: 'invalid' });
      } else {
        damaged.push({ type: 'history', reason: parsed.reason });
      }
    } else if (parsed.status === 'ok') {
      const seen = new Set();
      let broken = false;
      for (let index = 0; index < parsed.data.games.length; index++) {
        const entry = parsed.data.games[index];
        if (
          !validShortId(entry.id) ||
          seen.has(entry.id) ||
          entry.moves.length > LIMITS.gameMoves ||
          !entry.review.every((fact) => validFenLength(fact.fen)) ||
          (entry.analysis || []).some(
            (item) =>
              !validFenLength(item.fen) ||
              item.completedDepth > LIMITS.completedDepth ||
              item.loss < 0 ||
              item.loss > LIMITS.loss,
          ) ||
          !replayableMoves(entry.moves)
        ) {
          damaged.push({ type: 'historyGame', index, reason: 'invalid' });
          broken = true;
          continue;
        }
        seen.add(entry.id);
      }
      if (!broken) history = parsed.data;
    }
  }
  if (game?.id && history.games.some((item) => item.id === game.id)) {
    damaged.push({ type: 'game', reason: 'duplicateGame' });
  }

  let preferences = null;
  const prefRaw = read(STORAGE_KEYS.preferences);
  if (!prefRaw.ok) damaged.push({ type: 'preferences', reason: 'unavailable' });
  else {
    const parsed = parsePreferencesRaw(prefRaw.value);
    if (parsed.status === 'damaged') damaged.push({ type: 'preferences', reason: 'invalid' });
    else if (parsed.status === 'ok') preferences = parsed.data;
  }

  let feedback = null;
  const feedbackRaw = read(STORAGE_KEYS.feedback);
  if (!feedbackRaw.ok) damaged.push({ type: 'feedback', reason: 'unavailable' });
  else {
    const parsed = parseFeedbackRaw(feedbackRaw.value);
    if (parsed.status === 'damaged') damaged.push({ type: 'feedback', reason: 'invalid' });
    else if (parsed.status === 'ok') feedback = parsed.data;
  }

  const snapshot = {
    format: BACKUP_FORMAT,
    version: BACKUP_VERSION,
    exportedAt: now().toISOString(),
    profile: { name: profile.name, avatar: profile.avatar },
    data: { lessons: lessonsOut, activeLesson, game, history, preferences, feedback },
  };
  // Validate the exact pretty-printed file, including its UTF-8 size, before offering it.
  if (!damaged.length) {
    const result = previewProfileImport(JSON.stringify(snapshot, null, 2));
    if (result.ok) return { ok: true, snapshot };
    damaged.push({ ...result.entry, reason: result.reason });
  }
  return { ok: false, reason: 'damaged', damaged, rescue: createRescueDump(rawStorage, { profileId, now }) };
}

// Write a validated snapshot's data into an already-isolated profile storage
// adapter, reading each key back immediately.
export function writeProfileData(storage, data) {
  const writes = [];
  for (const course of lessons) {
    if (!hasOwn(data.lessons, course.id)) continue;
    writes.push([lessonKey(course.id), JSON.stringify(data.lessons[course.id])]);
  }
  if (data.activeLesson != null) writes.push([STORAGE_KEYS.activeLesson, data.activeLesson]);
  if (data.game != null) writes.push([STORAGE_KEYS.game, JSON.stringify(data.game)]);
  if (data.history != null) writes.push([STORAGE_KEYS.history, JSON.stringify(data.history)]);
  if (data.preferences != null) writes.push([STORAGE_KEYS.preferences, JSON.stringify(data.preferences)]);
  if (data.feedback != null) writes.push([STORAGE_KEYS.feedback, JSON.stringify(data.feedback)]);
  const writtenKeys = [];
  for (const [key, value] of writes) {
    try {
      storage.setItem(key, value);
      const readback = storage.getItem(key);
      if (readback !== value) return { ok: false, key, reason: 'verify', writtenKeys };
    } catch {
      return { ok: false, key, reason: 'write', writtenKeys };
    }
    writtenKeys.push(key);
  }
  return { ok: true, writtenKeys };
}

export function profileSummary(rawStorage, profileId) {
  let mastered = 0;
  let historyCount = 0;
  let hasGame = false;
  let damaged = false;
  for (const course of lessons) {
    const got = readPhysical(rawStorage, physicalKey(profileId, lessonKey(course.id)));
    if (!got.ok) {
      damaged = true;
      continue;
    }
    const parsed = parseLessonRaw(course, got.value);
    if (parsed.status === 'damaged') damaged = true;
    else if (parsed.status === 'ok' && isMastered(parsed.record.progress)) mastered++;
  }
  const historyRaw = readPhysical(rawStorage, physicalKey(profileId, STORAGE_KEYS.history));
  if (!historyRaw.ok) damaged = true;
  else {
    const parsed = parseHistoryRaw(historyRaw.value);
    if (parsed.status === 'damaged') damaged = true;
    else if (parsed.status === 'ok') historyCount = parsed.data.games.length;
  }
  const gameRaw = readPhysical(rawStorage, physicalKey(profileId, STORAGE_KEYS.game));
  if (!gameRaw.ok) damaged = true;
  else {
    const parsed = parseGameRaw(gameRaw.value);
    if (parsed.status === 'damaged') damaged = true;
    else if (parsed.status === 'ok' && parsed.data.moves.length) hasGame = true;
  }
  return { mastered, historyCount, hasGame, damaged };
}

export function createRescueDump(rawStorage, { profileId = null, now = () => new Date() } = {}) {
  const entries = [];
  const seen = new Set();
  const add = (key) => {
    if (!rawStorage || seen.has(key)) return;
    seen.add(key);
    const got = readPhysical(rawStorage, key);
    if (got.ok && got.value != null) entries.push({ key, value: got.value });
  };
  if (profileId) {
    for (const logical of PERSONAL_KEYS) add(physicalKey(profileId, logical));
    for (const item of profileDataKeyIds(rawStorage)) {
      if (item.id === profileId) add(item.key);
    }
  } else {
    for (const item of profileDataKeyIds(rawStorage)) add(item.key);
    for (const logical of PERSONAL_KEYS) add(logical);
    for (const extra of ['chess-kids-profiles-v1', 'chess-kids-online-server-v1', 'chess-kids-rules-voice-v1'])
      add(extra);
    let rawKeys = null;
    try {
      if (typeof rawStorage?.length === 'number' && typeof rawStorage?.key === 'function') {
        rawKeys = [];
        for (let index = 0; index < rawStorage.length; index++) {
          const key = rawStorage.key(index);
          if (typeof key === 'string') rawKeys.push(key);
        }
      }
    } catch {
      rawKeys = null;
    }
    if (rawKeys) for (const key of rawKeys) add(key);
  }
  return {
    format: RESCUE_FORMAT,
    version: 1,
    exportedAt: now().toISOString(),
    ...(profileId ? { profileId } : {}),
    entries,
  };
}
