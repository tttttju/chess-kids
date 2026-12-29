// Each lesson is stored as its own versioned record so one damaged record never
// affects another. Damaged records are kept untouched until an explicit restart.
import { Chess, validateFen } from 'chess.js';
import { freshProgress, isMastered, localDay } from './progress.js';
import { lessons } from './courses.js';
import { isOpponentId, isScenarioId } from './practice-scenarios.js';
import { text } from './text.js';

const KEY = 'chess-kids-lesson-v1';
const ACTIVE_KEY = 'chess-kids-active-lesson';
const GAME_KEY = 'chess-kids-game-v1';
const PREFERENCE_KEY = 'chess-kids-preferences-v1';
const HISTORY_KEY = 'chess-kids-practice-history-v1';
const FEEDBACK_KEY = 'chess-kids-feedback-v1';
const EVENTS_KEY = 'chess-kids-events-v1';
const MISTAKES_KEY = 'chess-kids-mistakes-v1';
const MISTAKES_VERSION = 1;
const MISTAKES_LIMIT = 100;
const GAME_MISTAKE_KINDS = ['missed-mate', 'material-loss', 'position-loss'];
const CORNER_KEY = 'chess-kids-corner-v1';
const CORNER_VERSION = 1;
const LOCAL_MATCH_KEY = 'chess-kids-local-match-v1';
const LOCAL_MATCH_VERSION = 1;
const LOCAL_MATCH_ORIENTATIONS = ['face-to-face', 'flip-turn'];
const LOCAL_MATCH_CHILD_SIDES = ['w', 'b', 'both'];
const LOCAL_MATCH_HANDICAPS = ['none', 'no-rook', 'no-queen'];
const LOCAL_MATCH_REASONS = [
  'checkmate',
  'stalemate',
  'insufficient_material',
  'seventy_five_moves',
  'fivefold_repetition',
  'claim',
  'resign',
  'early',
];
const ONLINE_SERVER_KEY = 'chess-kids-online-server-v1';
export const APPEARANCES = Object.freeze(['day', 'night']);
export const BOARD_THEMES = Object.freeze(['classic', 'meadow', 'walnut', 'theater', 'slate']);
export const COMPANION_ACCESSORIES = Object.freeze(['none', 'scarf', 'loupe', 'crown', 'compass']);
export const DEFAULT_CORNER = Object.freeze({
  appearance: 'day',
  boardTheme: 'classic',
  companionAccessory: 'none',
});
const VERSION = 3;
const GAME_VERSION = 1;
const HISTORY_VERSION = 1;
const HISTORY_LIMIT = 10;
const SIDES = ['w', 'b'];
const ASSISTANCE = ['learn', 'try', 'solo'];
const LEVELS = [1, 2, 3];
const SQUARE = /^[a-h][1-8]$/;
const canonicalMove = (move) => ({
  from: move.from,
  to: move.to,
  ...(move.promotion ? { promotion: move.promotion } : {}),
});
export const lessonKey = (id) => (id === 'rook-vertical' ? KEY : `${KEY}:${id}`);
const keyFor = lessonKey;

// Logical keys owned by one profile. Device-wide keys (online server, rules
// animation voice) and the profile catalog are intentionally not listed here.
export const STORAGE_KEYS = Object.freeze({
  lesson: KEY,
  activeLesson: ACTIVE_KEY,
  game: GAME_KEY,
  preferences: PREFERENCE_KEY,
  history: HISTORY_KEY,
  feedback: FEEDBACK_KEY,
  events: EVENTS_KEY,
  mistakes: MISTAKES_KEY,
  corner: CORNER_KEY,
  localMatch: LOCAL_MATCH_KEY,
  onlineServer: ONLINE_SERVER_KEY,
});
export const LESSON_IDS = Object.freeze(lessons.map((course) => course.id));
export const PERSONAL_KEYS = Object.freeze([
  ...new Set([
    ...lessons.map((course) => lessonKey(course.id)),
    ACTIVE_KEY,
    GAME_KEY,
    PREFERENCE_KEY,
    HISTORY_KEY,
    FEEDBACK_KEY,
    EVENTS_KEY,
    MISTAKES_KEY,
    CORNER_KEY,
    LOCAL_MATCH_KEY,
  ]),
]);
const PERSONAL_KEY_SET = new Set(PERSONAL_KEYS);
export const isPersonalKey = (key) => PERSONAL_KEY_SET.has(key);
export const DEVICE_KEYS = Object.freeze([ONLINE_SERVER_KEY, 'chess-kids-rules-voice-v1']);
export const isLessonId = (id) => LESSON_IDS.includes(id);

export function freshRecord() {
  return { version: VERSION, phase: 'practice', moves: [], errors: 0, started: false, progress: freshProgress() };
}

const validMove = (move) =>
  Boolean(move) &&
  SQUARE.test(move.from) &&
  SQUARE.test(move.to) &&
  (move.promotion === undefined || /^[qrbn]$/.test(move.promotion));
const validFen = (fen) => typeof fen === 'string' && validateFen(fen).ok;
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

const serializeLesson = (record) => ({
  version: VERSION,
  phase: record.phase,
  moves: record.moves.map(canonicalMove),
  errors: record.errors,
  started: record.started,
  progress: {
    hintLevel: record.progress.hintLevel,
    practiceDone: record.progress.practiceDone,
    checks: [...record.progress.checks],
    ...(record.progress.interval !== undefined ? { interval: record.progress.interval } : {}),
    ...(record.progress.dueDay !== undefined ? { dueDay: record.progress.dueDay } : {}),
    ...(record.progress.lastResultDay !== undefined ? { lastResultDay: record.progress.lastResultDay } : {}),
  },
});

// Read-only inspection shared by loaders and profile export/import. Never writes
// to storage; the returned `data` is the canonical saved record.
export function parseLessonRaw(course, raw) {
  if (raw == null) return { status: 'missing' };
  let data;
  try {
    data = JSON.parse(raw);
  } catch {
    return { status: 'damaged', reason: 'json' };
  }
  const record =
    data?.version === VERSION ? readCurrent(data) : [1, 2].includes(data?.version) ? readLegacy(data, course) : null;
  if (!record) return { status: 'damaged', reason: 'version' };
  if (record.recoveryRequired) return { status: 'damaged', reason: 'shape', record };
  let migratedJson = null;
  if (isMastered(record.progress) && record.progress.interval === undefined) {
    Object.assign(record.progress, { interval: 1, dueDay: localDay() + 1 });
    if (data.progress && typeof data.progress === 'object') {
      data.progress.interval = 1;
      data.progress.dueDay = record.progress.dueDay;
      migratedJson = JSON.stringify(data);
    }
  }
  return { status: 'ok', record, data: serializeLesson(record), migratedJson };
}

export function load(storage, course = lessons[0]) {
  let raw;
  try {
    if (!storage) throw new Error('Storage unavailable');
    raw = storage.getItem(keyFor(course.id));
  } catch {
    return { ...freshRecord(), storageStatus: 'unavailable' };
  }
  const parsed = parseLessonRaw(course, raw);
  if (parsed.status === 'missing') return { ...freshRecord(), storageStatus: 'ready' };
  if (parsed.status === 'damaged') {
    return parsed.record
      ? { ...parsed.record, storageStatus: 'damaged' }
      : { ...freshRecord(), recoveryRequired: true, storageStatus: 'damaged' };
  }
  const record = { ...parsed.record, storageStatus: 'saved' };
  if (parsed.migratedJson) {
    try {
      storage.setItem(keyFor(course.id), parsed.migratedJson);
    } catch {
      record.storageStatus = 'unavailable';
    }
  }
  return record;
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
  LEVELS.includes(settings.level) &&
  (settings.opponent === undefined || isOpponentId(settings.opponent)) &&
  (settings.scenarioId === undefined || settings.scenarioId === null || isScenarioId(settings.scenarioId));

const canonicalSettings = (settings) => ({
  side: settings.side,
  assistance: settings.assistance,
  level: settings.level,
  ...(isOpponentId(settings.opponent) ? { opponent: settings.opponent } : {}),
  ...(isScenarioId(settings.scenarioId) ? { scenarioId: settings.scenarioId } : {}),
});

export function newGameId() {
  if (globalThis.crypto?.randomUUID) return globalThis.crypto.randomUUID();
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
}

export function parsePreferencesRaw(raw) {
  if (raw == null) return { status: 'missing' };
  try {
    const data = JSON.parse(raw);
    if (validSettings(data)) {
      return { status: 'ok', data: canonicalSettings(data) };
    }
  } catch {
    /* damaged */
  }
  return { status: 'damaged' };
}

export function loadPreferences(storage) {
  try {
    const parsed = parsePreferencesRaw(storage.getItem(PREFERENCE_KEY));
    return parsed.status === 'ok' ? parsed.data : null;
  } catch {
    return null;
  }
}

export function savePreferences(storage, settings) {
  if (!validSettings(settings)) return false;
  try {
    storage.setItem(PREFERENCE_KEY, JSON.stringify(canonicalSettings(settings)));
    return true;
  } catch {
    return false;
  }
}

// Sound and motion preferences live in their own key so saving a game's setup
// (side, assistance, level) never overwrites them. Volume tiers were added with
// the sample-based sounds; records without them (older exports) default to mid.
const VOLUME_LEVELS = ['low', 'mid', 'high'];
const DEFAULT_FEEDBACK = {
  sound: true,
  motion: true,
  sfxVolume: 'mid',
  voiceVolume: 'mid',
  companionVoice: true,
  autoRead: true,
};

export function parseFeedbackRaw(raw) {
  if (raw == null) return { status: 'missing' };
  try {
    const data = JSON.parse(raw);
    if (
      data &&
      typeof data === 'object' &&
      !Array.isArray(data) &&
      data.version === 1 &&
      typeof data.sound === 'boolean' &&
      typeof data.motion === 'boolean' &&
      (data.sfxVolume === undefined || VOLUME_LEVELS.includes(data.sfxVolume)) &&
      (data.voiceVolume === undefined || VOLUME_LEVELS.includes(data.voiceVolume)) &&
      (data.companionVoice === undefined || typeof data.companionVoice === 'boolean') &&
      (data.autoRead === undefined || typeof data.autoRead === 'boolean')
    ) {
      return {
        status: 'ok',
        data: {
          version: 1,
          sound: data.sound,
          motion: data.motion,
          sfxVolume: data.sfxVolume ?? 'mid',
          voiceVolume: data.voiceVolume ?? 'mid',
          companionVoice: data.companionVoice ?? true,
          autoRead: data.autoRead ?? true,
        },
      };
    }
  } catch {
    /* damaged */
  }
  return { status: 'damaged' };
}

export function loadFeedbackPreferences(storage) {
  try {
    const parsed = parseFeedbackRaw(storage.getItem(FEEDBACK_KEY));
    return parsed.status === 'ok'
      ? {
          sound: parsed.data.sound,
          motion: parsed.data.motion,
          sfxVolume: parsed.data.sfxVolume,
          voiceVolume: parsed.data.voiceVolume,
          companionVoice: parsed.data.companionVoice,
          autoRead: parsed.data.autoRead,
        }
      : { ...DEFAULT_FEEDBACK };
  } catch {
    return { ...DEFAULT_FEEDBACK };
  }
}

export function saveFeedbackPreferences(storage, prefs) {
  try {
    storage.setItem(
      FEEDBACK_KEY,
      JSON.stringify({
        version: 1,
        sound: prefs?.sound !== false,
        motion: prefs?.motion !== false,
        sfxVolume: VOLUME_LEVELS.includes(prefs?.sfxVolume) ? prefs.sfxVolume : 'mid',
        voiceVolume: VOLUME_LEVELS.includes(prefs?.voiceVolume) ? prefs.voiceVolume : 'mid',
        companionVoice: prefs?.companionVoice !== false,
        autoRead: prefs?.autoRead !== false,
      }),
    );
    return true;
  } catch {
    return false;
  }
}

export function parseGameRaw(raw) {
  if (raw == null) return { status: 'missing' };
  let data;
  try {
    data = JSON.parse(raw);
  } catch {
    return { status: 'damaged', reason: 'json' };
  }
  if (!(data?.version === GAME_VERSION && validSettings(data.settings) && validMoves(data.moves))) {
    return { status: 'damaged', reason: 'shape' };
  }
  const undoRemaining = Number.isInteger(data.undoRemaining) && data.undoRemaining >= 0 ? data.undoRemaining : null;
  const storedId = typeof data.id === 'string' && data.id ? data.id : null;
  const record = {
    id: storedId || newGameId(),
    settings: canonicalSettings(data.settings),
    moves: data.moves.map(canonicalMove),
    undoRemaining,
  };
  const canonical = {
    version: GAME_VERSION,
    settings: { ...record.settings },
    moves: data.moves.map(canonicalMove),
  };
  if (storedId) canonical.id = storedId;
  if (undoRemaining !== null) canonical.undoRemaining = undoRemaining;
  return { status: 'ok', record, data: canonical };
}

export function loadGame(storage) {
  let raw;
  try {
    raw = storage.getItem(GAME_KEY);
  } catch {
    return { settings: null, moves: [], damaged: false, available: false };
  }
  const parsed = parseGameRaw(raw);
  if (parsed.status === 'missing') return null;
  if (parsed.status === 'ok') return { ...parsed.record, damaged: false, available: true };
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
// Learning event stream: append-only factual events kept per profile. It is
// non-authoritative (lessons, games and preferences stay the source of truth)
// and every entry is validated before it is stored or read back.
export const EVENT_LIMIT = 1000;
export const EVENT_KINDS = Object.freeze([
  'lesson-start',
  'lesson-error',
  'lesson-hint',
  'lesson-practice-pass',
  'lesson-check-pass',
  'lesson-check-fail',
  'lesson-skip',
  'lesson-restart',
  'practice-start',
  'practice-end',
  'daily-drill-complete',
]);
const EVENT_VERSION = 1;
const EVENT_PHASES = ['practice', 'check'];
const EVENT_FIELDS = {
  'lesson-start': ['lessonId', 'phase'],
  'lesson-error': ['lessonId', 'phase'],
  'lesson-hint': ['lessonId', 'level'],
  'lesson-practice-pass': ['lessonId', 'errors', 'hintLevel'],
  'lesson-check-pass': ['lessonId'],
  'lesson-check-fail': ['lessonId', 'errors'],
  'lesson-skip': ['lessonId'],
  'lesson-restart': ['lessonId'],
  'practice-start': ['side', 'assistance', 'level'],
  'practice-end': ['winner', 'reason', 'plies'],
  'daily-drill-complete': ['solved', 'clean'],
};
const isCount = (value, min = 0) => Number.isInteger(value) && value >= min;

// Returns a canonical event containing only the documented fact fields, or
// null when any field is missing, extra or out of range.
function canonicalEvent(event) {
  if (!event || typeof event !== 'object' || Array.isArray(event)) return null;
  const fields = EVENT_FIELDS[event.kind];
  if (!fields || !Number.isInteger(event.t) || event.t <= 0) return null;
  if (Object.keys(event).length !== fields.length + 2) return null;
  for (const field of fields) if (!Object.hasOwn(event, field)) return null;
  const base = { kind: event.kind, t: event.t };
  switch (event.kind) {
    case 'lesson-start':
    case 'lesson-error':
      if (!isLessonId(event.lessonId) || !EVENT_PHASES.includes(event.phase)) return null;
      return { ...base, lessonId: event.lessonId, phase: event.phase };
    case 'lesson-hint':
      if (!isLessonId(event.lessonId) || !isCount(event.level, 1) || event.level > 3) return null;
      return { ...base, lessonId: event.lessonId, level: event.level };
    case 'lesson-practice-pass':
      if (!isLessonId(event.lessonId) || !isCount(event.errors) || !isCount(event.hintLevel) || event.hintLevel > 3) {
        return null;
      }
      return {
        ...base,
        lessonId: event.lessonId,
        errors: event.errors,
        hintLevel: event.hintLevel,
      };
    case 'lesson-check-pass':
    case 'lesson-skip':
    case 'lesson-restart':
      if (!isLessonId(event.lessonId)) return null;
      return { ...base, lessonId: event.lessonId };
    case 'lesson-check-fail':
      if (!isLessonId(event.lessonId) || !isCount(event.errors, 1)) return null;
      return { ...base, lessonId: event.lessonId, errors: event.errors };
    case 'practice-start':
      if (!SIDES.includes(event.side) || !ASSISTANCE.includes(event.assistance) || !LEVELS.includes(event.level)) {
        return null;
      }
      return { ...base, side: event.side, assistance: event.assistance, level: event.level };
    case 'practice-end':
      if (
        (event.winner !== null && !SIDES.includes(event.winner)) ||
        !RESULT_REASONS.includes(event.reason) ||
        !isCount(event.plies)
      ) {
        return null;
      }
      return { ...base, winner: event.winner, reason: event.reason, plies: event.plies };
    case 'daily-drill-complete':
      if (!isCount(event.solved, 1) || !isCount(event.clean, 0) || event.clean > event.solved) return null;
      return { ...base, solved: event.solved, clean: event.clean };
    default:
      return null;
  }
}

function readEventStream(storage) {
  if (!storage) return { available: false, events: [], repair: false };
  let raw;
  try {
    raw = storage.getItem(EVENTS_KEY);
  } catch {
    return { available: false, events: [], repair: false };
  }
  if (raw == null) return { available: true, events: [], repair: false };
  let data;
  try {
    data = JSON.parse(raw);
  } catch {
    return { available: true, events: [], repair: true };
  }
  if (
    !data ||
    typeof data !== 'object' ||
    Array.isArray(data) ||
    data.version !== EVENT_VERSION ||
    !Array.isArray(data.events)
  ) {
    return { available: true, events: [], repair: true };
  }
  const events = [];
  for (const item of data.events) {
    const canonical = canonicalEvent(item);
    if (canonical) events.push(canonical);
  }
  const capped = events.slice(-EVENT_LIMIT);
  const extraTopLevel = Object.keys(data).some((key) => key !== 'version' && key !== 'events');
  return {
    available: true,
    events: capped,
    repair: extraTopLevel || capped.length !== data.events.length,
  };
}

function writeEventStream(storage, events) {
  try {
    storage.setItem(EVENTS_KEY, JSON.stringify({ version: EVENT_VERSION, events }));
    return true;
  } catch {
    return false;
  }
}

export function loadEvents(storage) {
  const stream = readEventStream(storage);
  if (stream.available && stream.repair) writeEventStream(storage, stream.events);
  return stream.events;
}

export function appendEvent(storage, event) {
  const canonical = canonicalEvent(event);
  if (!canonical) return false;
  const stream = readEventStream(storage);
  if (!stream.available) return false;
  const events = [...stream.events, canonical].slice(-EVENT_LIMIT);
  return writeEventStream(storage, events);
}

function validGameMistakePosition(fen, side, best) {
  if (!validFen(fen) || !SIDES.includes(side) || !validMove(best)) return false;
  try {
    const chess = new Chess(fen);
    if (chess.turn() !== side) return false;
    return chess
      .moves({ square: best.from, verbose: true })
      .some(
        (candidate) => candidate.to === best.to && (candidate.promotion || undefined) === (best.promotion || undefined),
      );
  } catch {
    return false;
  }
}

// Mistake notebook: non-authoritative profile-isolated personal key, capped and repaired silently.
function canonicalMistake(entry) {
  if (!entry || typeof entry !== 'object' || Array.isArray(entry)) return null;
  if (typeof entry.id !== 'string' || !entry.id || entry.id.length > 128) return null;
  if (typeof entry.knowledge !== 'string' || !entry.knowledge) return null;
  if (![1, 2, 3].includes(entry.difficulty)) return null;
  if (!isCount(entry.wrongCount, 1) || !isCount(entry.streak, 0)) return null;
  if (!Number.isInteger(entry.lastSeenDay) || !Number.isInteger(entry.dueDay)) return null;
  if (typeof entry.resolved !== 'boolean') return null;
  const base = {
    id: entry.id,
    knowledge: entry.knowledge,
    difficulty: entry.difficulty,
    wrongCount: entry.wrongCount,
    streak: entry.streak,
    lastSeenDay: entry.lastSeenDay,
    dueDay: entry.dueDay,
    resolved: entry.resolved,
  };
  if (entry.source === 'lesson') {
    if (!isLessonId(entry.lessonId)) return null;
    return { ...base, source: 'lesson', lessonId: entry.lessonId };
  }
  if (entry.source === 'generated') {
    if (typeof entry.template !== 'string' || !entry.template || !isCount(entry.seed, 0)) return null;
    return { ...base, source: 'generated', template: entry.template, seed: entry.seed >>> 0 };
  }
  if (entry.source === 'game') {
    if (!GAME_MISTAKE_KINDS.includes(entry.kind)) return null;
    if (!validMove(entry.played) || !validGameMistakePosition(entry.fen, entry.side, entry.best)) return null;
    return {
      ...base,
      source: 'game',
      fen: entry.fen,
      side: entry.side,
      played: canonicalMove(entry.played),
      best: canonicalMove(entry.best),
      kind: entry.kind,
    };
  }
  return null;
}

function capMistakes(entries) {
  return entries
    .slice()
    .sort((a, b) => Number(a.resolved) - Number(b.resolved) || b.lastSeenDay - a.lastSeenDay)
    .slice(0, MISTAKES_LIMIT);
}

function writeMistakes(storage, entries) {
  try {
    storage.setItem(MISTAKES_KEY, JSON.stringify({ version: MISTAKES_VERSION, entries }));
    return true;
  } catch {
    return false;
  }
}

export function loadMistakes(storage) {
  if (!storage) return [];
  let raw;
  try {
    raw = storage.getItem(MISTAKES_KEY);
  } catch {
    return [];
  }
  if (raw == null) return [];
  let data;
  try {
    data = JSON.parse(raw);
  } catch {
    writeMistakes(storage, []);
    return [];
  }
  if (
    !data ||
    typeof data !== 'object' ||
    Array.isArray(data) ||
    data.version !== MISTAKES_VERSION ||
    !Array.isArray(data.entries)
  ) {
    writeMistakes(storage, []);
    return [];
  }
  const cleaned = data.entries.map(canonicalMistake).filter(Boolean);
  const capped = capMistakes(cleaned);
  if (capped.length !== data.entries.length) writeMistakes(storage, capped);
  return capped;
}

export function saveMistakes(storage, entries) {
  if (!storage || !Array.isArray(entries)) return false;
  const cleaned = capMistakes(entries.map(canonicalMistake).filter(Boolean));
  return writeMistakes(storage, cleaned);
}

// Non-authoritative visual customization (board theme & companion accessory).
// Isolated per profile via PERSONAL_KEYS; corrupt values repair silently.
function writeCorner(storage, prefs) {
  try {
    storage.setItem(CORNER_KEY, JSON.stringify({ version: CORNER_VERSION, ...prefs }));
    return true;
  } catch {
    return false;
  }
}

export function loadCornerPreferences(storage) {
  if (!storage) return { ...DEFAULT_CORNER };
  let raw;
  try {
    raw = storage.getItem(CORNER_KEY);
  } catch {
    return { ...DEFAULT_CORNER };
  }
  if (raw == null) return { ...DEFAULT_CORNER };
  try {
    const data = JSON.parse(raw);
    if (
      !data ||
      typeof data !== 'object' ||
      Array.isArray(data) ||
      data.version !== CORNER_VERSION ||
      (data.appearance !== undefined && !APPEARANCES.includes(data.appearance)) ||
      !BOARD_THEMES.includes(data.boardTheme) ||
      !COMPANION_ACCESSORIES.includes(data.companionAccessory)
    ) {
      writeCorner(storage, DEFAULT_CORNER);
      return { ...DEFAULT_CORNER };
    }
    return {
      appearance: data.appearance ?? DEFAULT_CORNER.appearance,
      boardTheme: data.boardTheme,
      companionAccessory: data.companionAccessory,
    };
  } catch {
    writeCorner(storage, DEFAULT_CORNER);
    return { ...DEFAULT_CORNER };
  }
}

export function saveCornerPreferences(storage, prefs) {
  if (!storage || !prefs || typeof prefs !== 'object') return false;
  const appearance = APPEARANCES.includes(prefs.appearance) ? prefs.appearance : DEFAULT_CORNER.appearance;
  const boardTheme = BOARD_THEMES.includes(prefs.boardTheme) ? prefs.boardTheme : DEFAULT_CORNER.boardTheme;
  const companionAccessory = COMPANION_ACCESSORIES.includes(prefs.companionAccessory)
    ? prefs.companionAccessory
    : DEFAULT_CORNER.companionAccessory;
  return writeCorner(storage, { appearance, boardTheme, companionAccessory });
}

const FACT_KINDS = ['missed-mate', 'lost-piece', 'won-piece', 'responded-check'];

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

export const HISTORY_ANALYSIS_KINDS = Object.freeze(['good-move', 'missed-mate', 'material-loss', 'position-loss']);
export const HISTORY_ANALYSIS_GRADES = Object.freeze(['good', 'inaccuracy', 'blunder']);
export const HISTORY_ANALYSIS_LIMIT = 3;

export function normalizeAnalysisGrade(item) {
  if (HISTORY_ANALYSIS_GRADES.includes(item?.grade)) return item.grade;
  if (item?.kind === 'good-move') return 'good';
  if (item?.kind === 'missed-mate' || (Number.isFinite(item?.loss) && item.loss >= 250)) return 'blunder';
  return 'inaccuracy';
}

const validAnalysisItem = (item) =>
  Boolean(item) &&
  HISTORY_ANALYSIS_KINDS.includes(item.kind) &&
  (item.grade === undefined || HISTORY_ANALYSIS_GRADES.includes(item.grade)) &&
  validFen(item.fen) &&
  validMove(item.played) &&
  validMove(item.suggested) &&
  Number.isFinite(item.loss) &&
  item.loss >= 0 &&
  Number.isInteger(item.completedDepth) &&
  item.completedDepth >= 0;
const validAnalysis = (analysis) =>
  Array.isArray(analysis) && analysis.length <= HISTORY_ANALYSIS_LIMIT && analysis.every(validAnalysisItem);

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
const canonicalFact = (fact) => {
  const out = { kind: fact.kind, fen: fact.fen, from: fact.from, to: fact.to };
  if (fact.kind === 'missed-mate') out.victim = fact.victim;
  if (fact.kind === 'responded-check') return out;
  out.name = fact.name;
  out.square = fact.square;
  return out;
};
const canonicalAnalysisItem = (item) => ({
  ...(item.grade ? { grade: item.grade } : {}),
  kind: item.kind,
  fen: item.fen,
  played: canonicalMove(item.played),
  suggested: canonicalMove(item.suggested),
  loss: item.loss,
  completedDepth: item.completedDepth,
});
const canonicalHighlight = (item) => ({ kind: item.kind, count: item.count });
export const canonicalHistoryGame = (game) => ({
  id: game.id,
  endedAt: game.endedAt,
  settings: canonicalSettings(game.settings),
  result: { winner: game.result.winner, reason: game.result.reason },
  moves: game.moves.map(canonicalMove),
  review: game.review.map(canonicalFact),
  ...(game.highlights !== undefined ? { highlights: game.highlights.map(canonicalHighlight) } : {}),
  ...(game.analysis !== undefined ? { analysis: game.analysis.map(canonicalAnalysisItem) } : {}),
});

// Strict read used by profile export/import: any dropped or invalid game is
// reported instead of silently becoming an empty list.
export function parseHistoryRaw(raw) {
  if (raw == null) return { status: 'missing' };
  let data;
  try {
    data = JSON.parse(raw);
  } catch {
    return { status: 'damaged', reason: 'json' };
  }
  if (data?.version !== HISTORY_VERSION || !Array.isArray(data.games)) {
    return { status: 'damaged', reason: 'shape' };
  }
  if (data.games.length > HISTORY_LIMIT) {
    return { status: 'damaged', reason: 'limit', count: data.games.length };
  }
  const bad = [];
  const games = [];
  data.games.forEach((game, index) => {
    if (!validHistoryGame(game)) bad.push({ index, id: typeof game?.id === 'string' ? game.id : null });
    else games.push(canonicalHistoryGame(game));
  });
  if (bad.length) return { status: 'damaged', reason: 'games', bad };
  return { status: 'ok', data: { version: HISTORY_VERSION, games } };
}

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

// Local Pass & Play family match: non-authoritative personal key, isolated per
// profile via PERSONAL_KEYS, repaired silently on corruption, never throws.
const validLocalConfig = (config) =>
  Boolean(config) &&
  typeof config === 'object' &&
  !Array.isArray(config) &&
  LOCAL_MATCH_ORIENTATIONS.includes(config.orientation) &&
  LOCAL_MATCH_CHILD_SIDES.includes(config.childSide) &&
  typeof config.allowUndo === 'boolean' &&
  LOCAL_MATCH_HANDICAPS.includes(config.handicap);

const validLocalResult = (result) => {
  if (result === null) return true;
  if (!result || typeof result !== 'object' || Array.isArray(result)) return false;
  if (!LOCAL_MATCH_REASONS.includes(result.reason)) return false;
  if (result.reason === 'checkmate' || result.reason === 'resign') return SIDES.includes(result.winner);
  return result.winner === null;
};

function canonicalLocalMatch(data) {
  if (!data || typeof data !== 'object' || Array.isArray(data)) return null;
  if (data.version !== LOCAL_MATCH_VERSION) return null;
  if (!validLocalConfig(data.config)) return null;
  if (!validMoves(data.moves)) return null;
  if (typeof data.endedEarly !== 'boolean') return null;
  if (!validLocalResult(data.result)) return null;
  return {
    version: LOCAL_MATCH_VERSION,
    config: {
      orientation: data.config.orientation,
      childSide: data.config.childSide,
      allowUndo: data.config.allowUndo,
      handicap: data.config.handicap,
    },
    moves: data.moves.map(canonicalMove),
    endedEarly: data.endedEarly,
    result: data.result ? { winner: data.result.winner, reason: data.result.reason } : null,
  };
}

export function clearLocalMatch(storage) {
  if (!storage) return false;
  try {
    storage.removeItem(LOCAL_MATCH_KEY);
    return true;
  } catch {
    return false;
  }
}

export function loadLocalMatch(storage) {
  if (!storage) return null;
  let raw;
  try {
    raw = storage.getItem(LOCAL_MATCH_KEY);
  } catch {
    return null;
  }
  if (raw == null) return null;
  let parsed;
  try {
    parsed = JSON.parse(raw);
  } catch {
    clearLocalMatch(storage);
    return null;
  }
  const canonical = canonicalLocalMatch(parsed);
  if (!canonical) {
    clearLocalMatch(storage);
    return null;
  }
  return canonical;
}

export function saveLocalMatch(storage, data) {
  if (!storage) return false;
  const canonical = canonicalLocalMatch(data);
  if (!canonical) return false;
  try {
    storage.setItem(LOCAL_MATCH_KEY, JSON.stringify(canonical));
    return true;
  } catch {
    return false;
  }
}
