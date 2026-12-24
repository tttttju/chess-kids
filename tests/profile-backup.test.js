import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  MAX_BACKUP_BYTES,
  exportProfileSnapshot,
  previewProfileImport,
  validateImportData,
  writeProfileData,
  profileSummary,
  createRescueDump,
} from '../src/profile-backup.js';
import { ProfileSession, profileLockName } from '../src/profile-session.js';
import {
  PROFILES_KEY,
  PROFILE_DATA_PREFIX,
  profileStorage,
  physicalKey,
  freshCatalog,
  readCatalog,
  MAX_CUSTOM_AVATAR_LENGTH,
} from '../src/profiles.js';
import { LearningSession } from '../src/session.js';
import { PracticeGame } from '../src/practice.js';
import { loadPracticeHistory } from '../src/storage.js';
import { STORAGE_KEYS, lessonKey, PERSONAL_KEYS } from '../src/storage.js';
import { createStore, createSessionStore, createLocks, sequenceIds, fixedNow } from './profile-helpers.js';

const NOW = fixedNow('2026-12-19T08:00:00.000Z');
const CUSTOM_PNG_BYTES = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=',
  'base64',
);
const CUSTOM_PNG_URL = `data:image/png;base64,${CUSTOM_PNG_BYTES.toString('base64')}`;
const lessonRecord = (moves, overrides = {}) => ({
  version: 3,
  phase: 'practice',
  moves,
  errors: 0,
  started: true,
  progress: { hintLevel: 0, practiceDone: true, checks: [true], interval: 3, dueDay: 26001 },
  ...overrides,
});
const settings = { side: 'w', assistance: 'try', level: 2 };
const historyGame = (id, overrides = {}) => ({
  id,
  endedAt: '2026-12-18T08:00:00.000Z',
  settings,
  result: { winner: null, reason: 'early' },
  moves: [
    { from: 'e2', to: 'e4' },
    { from: 'e7', to: 'e5' },
  ],
  review: [
    {
      kind: 'responded-check',
      fen: '4r2k/8/8/8/8/8/8/4K3 w - - 0 1',
      from: 'e1',
      to: 'd1',
    },
  ],
  ...overrides,
});
const analysisItem = {
  kind: 'material-loss',
  fen: '6k1/5ppp/8/8/8/8/8/R6K w - - 0 1',
  played: { from: 'a1', to: 'a2' },
  suggested: { from: 'a1', to: 'a8' },
  loss: 400,
  completedDepth: 3,
};
const snapshotData = () => ({
  lessons: {
    'rook-vertical': lessonRecord([{ from: 'a1', to: 'a5' }]),
    'bishop-diagonal': lessonRecord([{ from: 'c1', to: 'f4' }], {
      progress: { hintLevel: 0, practiceDone: true, checks: [true], interval: 7, dueDay: 26005 },
    }),
  },
  activeLesson: 'bishop-diagonal',
  game: {
    version: 1,
    id: 'current-game-1',
    settings: { side: 'w', assistance: 'learn', level: 1 },
    moves: [
      { from: 'd2', to: 'd4' },
      { from: 'e7', to: 'e5' },
    ],
    undoRemaining: 2,
  },
  history: {
    version: 1,
    games: [
      historyGame('game-a', {
        highlights: [{ kind: 'won-piece', count: 2 }],
        analysis: [analysisItem],
      }),
      historyGame('game-b', { result: { winner: 'w', reason: 'checkmate' } }),
    ],
  },
  preferences: { side: 'b', assistance: 'try', level: 2 },
  feedback: {
    version: 1,
    sound: false,
    motion: true,
    sfxVolume: 'mid',
    voiceVolume: 'mid',
    companionVoice: true,
    autoRead: true,
  },
});

const snapshotJson = (data = snapshotData(), profile = { name: '小雨', avatar: 'knight' }) =>
  JSON.stringify({
    format: 'chess-kids-profile',
    version: 1,
    exportedAt: NOW().toISOString(),
    profile,
    data,
  });

const seedStorage = (storage, data) => {
  for (const [id, record] of Object.entries(data.lessons)) {
    storage.setItem(lessonKey(id), JSON.stringify(record));
  }
  if (data.activeLesson) storage.setItem(STORAGE_KEYS.activeLesson, data.activeLesson);
  if (data.game) storage.setItem(STORAGE_KEYS.game, JSON.stringify(data.game));
  if (data.history) storage.setItem(STORAGE_KEYS.history, JSON.stringify(data.history));
  if (data.preferences) storage.setItem(STORAGE_KEYS.preferences, JSON.stringify(data.preferences));
  if (data.feedback) storage.setItem(STORAGE_KEYS.feedback, JSON.stringify(data.feedback));
};

const boot = async ({
  store = createStore(),
  locks = createLocks(),
  sessionStore = createSessionStore(),
  newId = sequenceIds(),
} = {}) => {
  const session = new ProfileSession({ rawStorage: store, locks, sessionStore, newId, now: NOW });
  const info = await session.start();
  return { session, info, store, locks, sessionStore, newId };
};

test('单档导出包含课程、当前课程、对局、历史分析与亮点、偏好和声音，排除目录、设备键和其他档案', async () => {
  const store = createStore({
    [STORAGE_KEYS.onlineServer]: 'ws://relay.example',
    'chess-kids-rules-voice-v1': '{"enabled":false}',
  });
  const { session } = await boot({ store });
  const data = snapshotData();
  seedStorage(session.storage, data);
  const other = await session.createProfile({ name: '小林', avatar: 'pawn' });
  profileStorage(store, other.profile.id).setItem(
    STORAGE_KEYS.feedback,
    JSON.stringify({ version: 1, sound: true, motion: false }),
  );
  const exported = await session.exportProfile('legacy');
  assert.equal(exported.ok, true);
  const snapshot = exported.snapshot;
  assert.equal(snapshot.format, 'chess-kids-profile');
  assert.equal(snapshot.version, 1);
  assert.equal(snapshot.exportedAt, '2026-12-19T08:00:00.000Z');
  assert.deepEqual(snapshot.profile, { name: '小棋手', avatar: 'rook' });
  assert.deepEqual(Object.keys(snapshot.data.lessons), ['rook-vertical', 'bishop-diagonal']);
  assert.equal(snapshot.data.activeLesson, 'bishop-diagonal');
  assert.equal(snapshot.data.game.id, 'current-game-1');
  assert.equal(snapshot.data.game.moves.length, 2);
  assert.equal(snapshot.data.game.undoRemaining, 2);
  assert.equal(snapshot.data.history.games.length, 2);
  assert.deepEqual(snapshot.data.history.games[0].analysis, [analysisItem]);
  assert.deepEqual(snapshot.data.history.games[0].highlights, [{ kind: 'won-piece', count: 2 }]);
  assert.deepEqual(snapshot.data.preferences, { side: 'b', assistance: 'try', level: 2 });
  assert.deepEqual(snapshot.data.feedback, {
    version: 1,
    sound: false,
    motion: true,
    sfxVolume: 'mid',
    voiceVolume: 'mid',
    companionVoice: true,
    autoRead: true,
  });
  const text = JSON.stringify(snapshot);
  assert.equal(text.includes('ws://relay.example'), false);
  assert.equal(text.includes('chess-kids-profiles'), false);
  assert.equal(text.includes(other.profile.id), false);
  assert.equal(text.includes('chess-kids-profile-v1:'), false);

  // Exporting another profile needs its write lock when locks are available.
  const otherExport = await session.exportProfile(other.profile.id);
  assert.equal(otherExport.ok, true);
  assert.equal(otherExport.snapshot.profile.name, '小林');
  assert.equal(otherExport.snapshot.data.history.games.length, 0);
  let release;
  const occupied = session.locks.request(profileLockName(other.profile.id), { mode: 'exclusive' }, () => {
    return new Promise((resolve) => {
      release = resolve;
    });
  });
  await Promise.resolve();
  const blocked = await session.exportProfile(other.profile.id);
  assert.equal(blocked.ok, false);
  assert.equal(blocked.reason, 'occupied');
  release();
  await occupied;
});

test('损坏数据不会静默变空：导出列出受影响项目并给出只读救援文件，救援文件不能当普通备份导入', async () => {
  const store = createStore();
  const { session } = await boot({ store });
  session.storage.setItem(lessonKey('rook-vertical'), JSON.stringify(lessonRecord([{ from: 'a1', to: 'a5' }])));
  session.storage.setItem(lessonKey('bishop-diagonal'), '{broken');
  session.storage.setItem(STORAGE_KEYS.game, '{"version":1,"settings":null}');
  session.storage.setItem(
    STORAGE_KEYS.history,
    JSON.stringify({ version: 1, games: [{ ...historyGame('g1'), analysis: [{ kind: 'bad' }] }] }),
  );
  session.storage.setItem(STORAGE_KEYS.preferences, '{"side":"w"}');
  session.storage.setItem(STORAGE_KEYS.activeLesson, 'not-a-lesson');
  const result = await session.exportProfile('legacy');
  assert.equal(result.ok, false);
  assert.equal(result.reason, 'damaged');
  const kinds = result.damaged.map((item) => `${item.type}:${item.id ?? item.index ?? ''}`);
  for (const expected of ['lesson:bishop-diagonal', 'activeLesson:', 'game:', 'historyGame:0', 'preferences:']) {
    assert.ok(
      kinds.some((kind) => kind.startsWith(expected)),
      `${expected} not in ${kinds}`,
    );
  }
  assert.equal(result.rescue.format, 'chess-kids-rescue');
  assert.ok(result.rescue.entries.some((entry) => entry.value === '{broken'));
  assert.equal(
    result.rescue.entries.some((entry) => entry.key === PROFILES_KEY),
    false,
  );
  // Rescue files are not profile backups.
  const preview = previewProfileImport(JSON.stringify(result.rescue));
  assert.equal(preview.ok, false);
  assert.equal(preview.reason, 'format');
  assert.equal(validateImportData(result.rescue).ok, false);
});

test('导入预检：报告掌握数、对局数、续局与同名；按白名单重建并限制越界数据', () => {
  const catalog = {
    profiles: [
      { id: 'legacy', name: '小雨', avatar: 'rook' },
      { id: '00000000-0000-4000-8000-000000000002', name: '小林', avatar: 'pawn' },
    ],
  };
  const ok = previewProfileImport(snapshotJson(), { catalog });
  assert.equal(ok.ok, true);
  assert.equal(ok.preview.name, '小雨');
  assert.equal(ok.preview.avatar, 'knight');
  assert.equal(ok.preview.mastered, 2);
  assert.equal(ok.preview.gameCount, 2);
  assert.equal(ok.preview.hasGame, true);
  assert.equal(ok.preview.nameConflict, true);
  assert.equal(ok.preview.byteLength > 0, true);

  // Extra harmless fields are dropped by the whitelist rebuild.
  const raw = JSON.parse(snapshotJson());
  raw.extra = 'ignored';
  raw.profile.extra = 'ignored';
  raw.data.lessons['rook-vertical'].extra = 'ignored';
  const rebuilt = previewProfileImport(JSON.stringify(raw));
  assert.equal(rebuilt.ok, true);
  assert.equal('extra' in rebuilt.preview.data, false);
  assert.equal('extra' in rebuilt.preview.data.lessons['rook-vertical'], false);
  assert.deepEqual(rebuilt.preview.data.lessons['rook-vertical'], lessonRecord([{ from: 'a1', to: 'a5' }]));

  const sizeFirst = previewProfileImport('not json', { byteLength: MAX_BACKUP_BYTES + 1 });
  assert.equal(sizeFirst.reason, 'tooLarge');
  assert.equal(previewProfileImport('{broken').reason, 'json');
  assert.equal(previewProfileImport('[]').reason, 'format');
  assert.equal(
    previewProfileImport(JSON.stringify({ ...JSON.parse(snapshotJson()), format: 'other' })).reason,
    'format',
  );
  assert.equal(previewProfileImport(JSON.stringify({ ...JSON.parse(snapshotJson()), version: 2 })).reason, 'version');
  assert.equal(
    previewProfileImport(JSON.stringify({ ...JSON.parse(snapshotJson()), exportedAt: 'not-a-date' })).reason,
    'exportedAt',
  );
  assert.equal(previewProfileImport(snapshotJson(undefined, { name: 'a\nb', avatar: 'knight' })).reason, 'name');
  assert.equal(previewProfileImport(snapshotJson(undefined, { name: '小雨', avatar: 'horse' })).reason, 'avatar');
  assert.equal(
    previewProfileImport(snapshotJson(undefined, { name: '小雨', avatar: 'https://example.com/a.png' })).reason,
    'avatar',
  );
  assert.equal(
    previewProfileImport(
      snapshotJson(undefined, { name: '小雨', avatar: 'data:image/svg+xml;base64,PHN2Zz48L3N2Zz4=' }),
    ).reason,
    'avatar',
  );
  const customAvatar = previewProfileImport(snapshotJson(undefined, { name: '小雨', avatar: CUSTOM_PNG_URL }));
  assert.equal(customAvatar.ok, true);
  assert.equal(customAvatar.preview.avatar, CUSTOM_PNG_URL);
  const paddedBase64 = Buffer.concat([CUSTOM_PNG_BYTES, Buffer.alloc(4000, 0)]).toString('base64');
  const paddedAvatar = `data:image/png;base64,${paddedBase64}`;
  assert.equal(paddedAvatar.length > 4096 && paddedAvatar.length <= MAX_CUSTOM_AVATAR_LENGTH, true);
  assert.equal(previewProfileImport(snapshotJson(undefined, { name: '小雨', avatar: paddedAvatar })).ok, true);
  const oversizedAvatar = `data:image/png;base64,${'A'.repeat(MAX_CUSTOM_AVATAR_LENGTH)}`;
  assert.equal(previewProfileImport(snapshotJson(undefined, { name: '小雨', avatar: oversizedAvatar })).ok, false);
  assert.equal(
    previewProfileImport(snapshotJson(undefined, { name: '一二三四五六七八九十甲乙丙', avatar: 'pawn' })).reason,
    'name',
  );
  const unsafe = snapshotJson().replace('"data":{', '"data":{"__proto__":{"polluted":true},');
  const unsafeResult = previewProfileImport(unsafe);
  assert.equal(unsafeResult.ok, false);
  assert.equal(unsafeResult.reason, 'unsafe');

  const unknownCourse = snapshotData();
  unknownCourse.lessons['not-a-course'] = lessonRecord([]);
  const unknown = previewProfileImport(snapshotJson(unknownCourse));
  assert.equal(unknown.reason, 'unknownCourse');
  assert.deepEqual(unknown.entry, { type: 'lesson', id: 'not-a-course' });

  const tooManyGames = snapshotData();
  tooManyGames.history.games = Array.from({ length: 11 }, (_, index) => historyGame(`g-${index}`));
  const limit = previewProfileImport(snapshotJson(tooManyGames));
  assert.equal(limit.reason, 'limit');
  assert.equal(limit.entry.type, 'history');

  const duplicate = snapshotData();
  duplicate.history.games = [historyGame('same'), historyGame('same')];
  const dup = previewProfileImport(snapshotJson(duplicate));
  assert.equal(dup.reason, 'duplicateGame');
  assert.deepEqual(dup.entry, { type: 'historyGame', index: 1 });

  const dupCurrent = snapshotData();
  dupCurrent.game.id = 'game-a';
  const dupCross = previewProfileImport(snapshotJson(dupCurrent));
  assert.equal(dupCross.reason, 'duplicateGame');
  assert.deepEqual(dupCross.entry, { type: 'game' });

  const badLessonMove = snapshotData();
  badLessonMove.lessons['rook-vertical'] = lessonRecord([{ from: 'a1', to: 'b2' }]);
  const illegalLesson = previewProfileImport(snapshotJson(badLessonMove));
  assert.equal(illegalLesson.reason, 'moves');
  assert.deepEqual(illegalLesson.entry, { type: 'lesson', id: 'rook-vertical' });

  const badGameMove = snapshotData();
  badGameMove.game.moves = [{ from: 'e2', to: 'e5' }];
  const illegalGame = previewProfileImport(snapshotJson(badGameMove));
  assert.equal(illegalGame.reason, 'moves');
  assert.deepEqual(illegalGame.entry, { type: 'game' });

  const badHistoryMove = snapshotData();
  badHistoryMove.history.games[1] = historyGame('game-b', { moves: [{ from: 'e2', to: 'e5' }] });
  const illegalHistory = previewProfileImport(snapshotJson(badHistoryMove));
  assert.equal(illegalHistory.reason, 'moves');
  assert.deepEqual(illegalHistory.entry, { type: 'historyGame', index: 1 });

  const badHint = snapshotData();
  badHint.lessons['rook-vertical'].progress.hintLevel = 9;
  assert.equal(previewProfileImport(snapshotJson(badHint)).reason, 'lessons');
  const hugeErrors = snapshotData();
  hugeErrors.lessons['rook-vertical'].errors = 1000001;
  assert.equal(previewProfileImport(snapshotJson(hugeErrors)).reason, 'limit');
  const tooManyMoves = snapshotData();
  tooManyMoves.lessons['rook-vertical'].moves = Array.from({ length: 201 }, () => ({ from: 'a1', to: 'a5' }));
  assert.equal(previewProfileImport(snapshotJson(tooManyMoves)).reason, 'limit');
  const badActive = snapshotData();
  badActive.activeLesson = 'nope';
  assert.equal(previewProfileImport(snapshotJson(badActive)).reason, 'activeLesson');
  const badPrefs = snapshotData();
  badPrefs.preferences = { side: 'x', assistance: 'learn', level: 1 };
  assert.equal(previewProfileImport(snapshotJson(badPrefs)).reason, 'preferences');
  const badFeedback = snapshotData();
  badFeedback.feedback = { version: 1, sound: 'yes', motion: true };
  assert.equal(previewProfileImport(snapshotJson(badFeedback)).reason, 'feedback');
});

test('导入始终创建副本：新 UUID、保留原选择与全部业务记录、同名需改名', async () => {
  const sourceStore = createStore();
  const source = await boot({ store: sourceStore });
  seedStorage(source.session.storage, snapshotData());
  assert.equal((await source.session.updateProfile('legacy', { name: '小雨', avatar: 'knight' })).ok, true);
  const exported = await source.session.exportProfile('legacy');
  assert.equal(exported.ok, true);
  const text = JSON.stringify(exported.snapshot);

  const store = createStore();
  const target = await boot({ store });
  // Default name 小棋手 conflicts with source 小雨? Rename default first so we can test duplicate too.
  let preview = previewProfileImport(text, { catalog: target.session.catalog });
  assert.equal(preview.ok, true);
  assert.equal(preview.preview.nameConflict, false);
  const duplicateName = await target.session.importProfile(preview.preview, { name: '小棋手' });
  assert.equal(duplicateName.ok, false);
  assert.equal(duplicateName.reason, 'duplicate');
  const badName = await target.session.importProfile(preview.preview, { name: '' });
  assert.equal(badName.reason, 'empty');

  const imported = await target.session.importProfile(preview.preview);
  assert.equal(imported.ok, true);
  const id = imported.profile.id;
  assert.match(id, /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
  assert.equal(id === 'legacy', false);
  assert.equal(target.session.profile.id, 'legacy');
  assert.equal(target.session.profileId, 'legacy');
  const catalog = JSON.parse(store.getItem(PROFILES_KEY));
  assert.equal(catalog.lastActiveId, 'legacy');
  assert.deepEqual(catalog.pendingCleanup, []);
  assert.equal(catalog.profiles.length, 2);
  assert.equal(catalog.profiles[1].name, '小雨');
  assert.equal(catalog.profiles[1].avatar, 'knight');

  // Business records are equivalent after restoring through the normal modules.
  const importedStorage = profileStorage(store, id);
  const roundTrip = exportProfileSnapshot(store, id, imported.profile, { now: NOW });
  assert.equal(roundTrip.ok, true);
  assert.deepEqual(roundTrip.snapshot.data, exported.snapshot.data);
  const learning = new LearningSession(importedStorage);
  assert.equal(learning.course.id, 'bishop-diagonal');
  assert.equal(learning.status, 'mastered');
  learning.select('rook-vertical');
  assert.equal(learning.solved, true);
  assert.equal(learning.progress.interval, 3);
  assert.equal(learning.progress.dueDay, 26001);
  const practice = new PracticeGame(importedStorage, { request: () => new Promise(() => {}), cancel() {} });
  assert.equal(practice.started, true);
  assert.equal(practice.gameId, 'current-game-1');
  assert.equal(practice.moves.length, 2);
  assert.equal(practice.undoRemaining, 2);
  const history = loadPracticeHistory(importedStorage);
  assert.equal(history.games.length, 2);
  assert.deepEqual(history.games[0].analysis, [analysisItem]);
  assert.deepEqual(history.games[0].highlights, [{ kind: 'won-piece', count: 2 }]);
  assert.equal(new LearningSession(importedStorage).read(learning.course).progress.checks[0], true);

  // Importing the same file again creates another copy; an identical name must be renamed.
  const conflict = previewProfileImport(text, { catalog: target.session.catalog });
  assert.equal(conflict.ok, true);
  assert.equal(conflict.preview.nameConflict, true);
  assert.equal((await target.session.importProfile(conflict.preview, { name: '小雨' })).reason, 'duplicate');
  const renamed = await target.session.importProfile(conflict.preview, { name: '小雨副本' });
  assert.equal(renamed.ok, true);
  assert.notEqual(renamed.profile.id, id);
  assert.equal(renamed.profile.name, '小雨副本');
});

test('导入副本保留自定义头像并随导出再次保留', async () => {
  const sourceStore = createStore();
  const source = await boot({ store: sourceStore });
  assert.equal((await source.session.updateProfile('legacy', { name: '小雨', avatar: CUSTOM_PNG_URL })).ok, true);
  const exported = await source.session.exportProfile('legacy');
  assert.equal(exported.ok, true);
  assert.equal(exported.snapshot.profile.avatar, CUSTOM_PNG_URL);

  const targetStore = createStore();
  const target = await boot({ store: targetStore });
  const preview = previewProfileImport(JSON.stringify(exported.snapshot), { catalog: target.session.catalog });
  assert.equal(preview.ok, true);
  assert.equal(preview.preview.avatar, CUSTOM_PNG_URL);
  const imported = await target.session.importProfile(preview.preview);
  assert.equal(imported.ok, true);
  assert.equal(imported.profile.avatar, CUSTOM_PNG_URL);
  assert.equal(JSON.parse(targetStore.getItem(PROFILES_KEY)).profiles[1].avatar, CUSTOM_PNG_URL);
  const roundTrip = exportProfileSnapshot(targetStore, imported.profile.id, imported.profile, { now: NOW });
  assert.equal(roundTrip.ok, true);
  assert.equal(roundTrip.snapshot.profile.avatar, CUSTOM_PNG_URL);
});

test('单档备份支持 3 条三档复盘往返，且兼容旧版无 grade 备份', async () => {
  const gradedAnalysis = [
    {
      grade: 'good',
      kind: 'good-move',
      fen: '6k1/5ppp/8/8/8/8/8/R6K w - - 0 1',
      played: { from: 'a1', to: 'a8' },
      suggested: { from: 'a1', to: 'a8' },
      loss: 0,
      completedDepth: 14,
    },
    {
      grade: 'blunder',
      kind: 'material-loss',
      fen: '6k1/5ppp/8/8/8/8/8/R6K w - - 0 1',
      played: { from: 'a1', to: 'a2' },
      suggested: { from: 'a1', to: 'a8' },
      loss: 400,
      completedDepth: 14,
    },
    {
      grade: 'inaccuracy',
      kind: 'position-loss',
      fen: '6k1/5ppp/8/8/8/8/8/R6K w - - 0 1',
      played: { from: 'a1', to: 'b1' },
      suggested: { from: 'a1', to: 'a8' },
      loss: 160,
      completedDepth: 14,
    },
  ];
  const data = snapshotData();
  data.history.games[0].analysis = gradedAnalysis;
  const store = createStore();
  const source = await boot({ store });
  seedStorage(source.session.storage, data);
  const exported = await source.session.exportProfile('legacy');
  assert.equal(exported.ok, true);
  assert.deepEqual(exported.snapshot.data.history.games[0].analysis, gradedAnalysis);

  const preview = previewProfileImport(JSON.stringify(exported.snapshot), { catalog: source.session.catalog });
  assert.equal(preview.ok, true);
  assert.deepEqual(preview.preview.data.history.games[0].analysis, gradedAnalysis);

  // Reject 4 analysis entries in import validation.
  const tooMany = structuredClone(exported.snapshot);
  tooMany.data.history.games[0].analysis.push(gradedAnalysis[0]);
  assert.equal(previewProfileImport(JSON.stringify(tooMany), { catalog: source.session.catalog }).ok, false);
});

test('导入失败注入：任一写入步骤失败都不损伤原档，待清理数据下次启动幂等清除', async () => {
  const baseStore = createStore({
    [lessonKey('rook-vertical')]: JSON.stringify(lessonRecord([{ from: 'a1', to: 'a5' }])),
  });
  // Establish the catalog on the base store.
  const seed = await boot({ store: baseStore });
  seed.session.dispose();
  await new Promise((resolve) => setTimeout(resolve, 0));
  const baseEntries = [...baseStore.map.entries()].sort();
  const preview = previewProfileImport(
    snapshotJson({
      lessons: { 'bishop-diagonal': lessonRecord([{ from: 'c1', to: 'f4' }]) },
      activeLesson: 'bishop-diagonal',
      game: snapshotData().game,
      history: { version: 1, games: [historyGame('g-step')] },
      preferences: { side: 'w', assistance: 'learn', level: 1 },
      feedback: { version: 1, sound: true, motion: false },
    }),
    { catalog: freshCatalog() },
  );
  assert.equal(preview.ok, true);

  // Count the writes a successful import performs.
  const measureStore = createStore(Object.fromEntries(baseStore.map));
  const measured = await boot({ store: measureStore, newId: sequenceIds('10000000-0000-4000-8000-') });
  let writes = 0;
  measureStore.hooks.beforeSet = () => {
    writes++;
  };
  const measuredImport = await measured.session.importProfile(preview.preview);
  assert.equal(measuredImport.ok, true);
  const totalWrites = writes;
  assert.ok(totalWrites >= 4);

  for (let step = 1; step <= totalWrites; step++) {
    const store = createStore(Object.fromEntries(baseStore.map));
    let count = 0;
    store.hooks.beforeSet = () => {
      count++;
      if (count === step) throw new Error('disk full');
    };
    const run = await boot({ store, newId: sequenceIds('20000000-0000-4000-8000-') });
    const result = await run.session.importProfile(preview.preview);
    assert.equal(result.ok, false, `step ${step}`);
    assert.ok(['write', 'pending'].includes(result.reason), `step ${step}: ${result.reason}`);
    const read = readCatalog(store);
    assert.equal(read.status, 'ok', `step ${step} catalog intact`);
    assert.equal(read.catalog.profiles.length, 1, `step ${step} no profile published`);
    assert.equal(read.catalog.pendingCleanup.length, 0, `step ${step} pending cleaned`);
    const leftovers = [...store.map.keys()].filter((key) => key.startsWith(PROFILE_DATA_PREFIX));
    assert.deepEqual(leftovers, [], `step ${step} isolated data cleaned`);
    for (const [key, value] of baseEntries) {
      if (key === PROFILES_KEY) continue;
      assert.equal(store.getItem(key), value, `step ${step} original ${key}`);
    }
    assert.equal(read.catalog.profiles[0].id, 'legacy', `step ${step}`);
  }
});

test('导入失败且清理失败时保留待清理标记；只有目录重新读取确认后才清理；中断后从启动续做', async () => {
  const store = createStore();
  const seed = await boot({ store });
  seed.session.dispose();
  await new Promise((resolve) => setTimeout(resolve, 0));
  const preview = previewProfileImport(snapshotJson(), { catalog: freshCatalog() });
  const locks = createLocks();
  const run = await boot({ store, locks, newId: sequenceIds('30000000-0000-4000-8000-') });
  let failNext = false;
  let failRemoves = false;
  store.hooks.beforeSet = () => {
    if (failNext) throw new Error('disk full');
  };
  store.hooks.beforeRemove = (key) => {
    if (failRemoves && key.startsWith(PROFILE_DATA_PREFIX)) throw new Error('denied');
  };
  failNext = true;
  // The first catalog write is the registration step; let it pass, fail the next data write.
  let sets = 0;
  store.hooks.beforeSet = () => {
    sets++;
    if (sets === 2) throw new Error('disk full');
  };
  failRemoves = true;
  const failed = await run.session.importProfile(preview.preview);
  assert.equal(failed.ok, false);
  assert.equal(failed.reason, 'pending');
  const pendingId = failed.pendingId;
  assert.ok(pendingId);
  const catalog = JSON.parse(store.getItem(PROFILES_KEY));
  assert.ok(catalog.pendingCleanup.includes(pendingId));
  assert.equal(
    catalog.profiles.some((profile) => profile.id === pendingId),
    false,
  );
  assert.equal(store.getItem(physicalKey(pendingId, STORAGE_KEYS.game)), null);
  // Leave some isolated data behind to be cleaned on the next startup.
  store.setItem(
    physicalKey(pendingId, STORAGE_KEYS.feedback),
    JSON.stringify({ version: 1, sound: true, motion: true }),
  );
  store.hooks.beforeSet = null;
  store.hooks.beforeRemove = null;
  run.session.dispose();
  await new Promise((resolve) => setTimeout(resolve, 0));
  const next = await boot({ store, locks });
  assert.equal(next.info.state, 'bound');
  const cleaned = JSON.parse(store.getItem(PROFILES_KEY));
  assert.deepEqual(cleaned.pendingCleanup, []);
  assert.equal(store.getItem(physicalKey(pendingId, STORAGE_KEYS.feedback)), null);
});

test('目录最终提交结果不明时重新读取确认，已发布就不清理；无法确认则保留数据与标记', async () => {
  const baseStore = createStore();
  const seed = await boot({ store: baseStore });
  seed.session.dispose();
  await new Promise((resolve) => setTimeout(resolve, 0));
  const baseMap = Object.fromEntries(baseStore.map);

  // The final catalog write lands, but the immediate read-back fails once.
  const store = createStore(baseMap);
  let catalogSet = 0;
  let catalogGetAfterFinal = false;
  store.hooks.beforeSet = (key) => {
    if (key === PROFILES_KEY) catalogSet++;
  };
  store.hooks.beforeGet = (key) => {
    if (key === PROFILES_KEY && catalogSet === 2 && !catalogGetAfterFinal) {
      catalogGetAfterFinal = true;
      throw new Error('read failed once');
    }
  };
  const run = await boot({ store, newId: sequenceIds('40000000-0000-4000-8000-') });
  const preview = previewProfileImport(snapshotJson(), { catalog: freshCatalog() });
  const published = await run.session.importProfile(preview.preview, { name: '小雨' });
  assert.equal(published.ok, true);
  assert.equal(catalogGetAfterFinal, true);
  assert.equal(published.profile.name, '小雨');
  const catalog = JSON.parse(store.map.get(PROFILES_KEY));
  assert.equal(catalog.profiles.length, 2);
  assert.deepEqual(catalog.pendingCleanup, []);
  assert.notEqual(store.getItem(physicalKey(published.profile.id, STORAGE_KEYS.game)), null);

  // If the catalog stays unreadable, do not delete the new profile data.
  const store2 = createStore(baseMap);
  let setCount = 0;
  store2.hooks.beforeSet = (key) => {
    if (key === PROFILES_KEY) setCount++;
    if (key === PROFILES_KEY && setCount === 2) throw new Error('write failed');
  };
  store2.hooks.beforeGet = (key) => {
    if (key === PROFILES_KEY && setCount >= 2) throw new Error('read failed');
  };
  const run2 = await boot({ store: store2, newId: sequenceIds('50000000-0000-4000-8000-') });
  const uncertain = await run2.session.importProfile(preview.preview, { name: '小雨' });
  assert.equal(uncertain.ok, false);
  assert.equal(uncertain.reason, 'uncertain');
  const pendingId = uncertain.pendingId;
  assert.ok(store2.map.has(physicalKey(pendingId, STORAGE_KEYS.game)));
});

test('无 Web Locks 时导入仍做版本复检，竞争出现即停止', async () => {
  const store = createStore();
  const seed = await boot({ store });
  seed.session.dispose();
  await new Promise((resolve) => setTimeout(resolve, 0));
  const run = await boot({ store, locks: null });
  const preview = previewProfileImport(snapshotJson(), { catalog: freshCatalog() });
  const raw = JSON.parse(store.getItem(PROFILES_KEY));
  store.setItem(PROFILES_KEY, JSON.stringify({ ...raw, revision: raw.revision + 1 }));
  const conflict = await run.session.importProfile(preview.preview);
  assert.equal(conflict.ok, false);
  assert.equal(conflict.reason, 'conflict');
  assert.equal(
    [...store.map.keys()].some((key) => key.startsWith(PROFILE_DATA_PREFIX)),
    false,
  );
});

test('档案摘要统计掌握数、历史对局数、续局与损坏标志', async () => {
  const store = createStore();
  const { session } = await boot({ store });
  seedStorage(session.storage, snapshotData());
  assert.deepEqual(profileSummary(store, 'legacy'), {
    mastered: 2,
    historyCount: 2,
    hasGame: true,
    damaged: false,
  });
  session.storage.setItem(lessonKey('rook-vertical'), '{broken');
  assert.equal(profileSummary(store, 'legacy').damaged, true);
});

test('导入数据写回助手逐键回读核对，失败时报告写入位置', () => {
  const store = createStore();
  const adapter = profileStorage(store, '00000000-0000-4000-8000-0000000000cc');
  const checked = validateImportData(snapshotData());
  assert.equal(checked.ok, true);
  const result = writeProfileData(adapter, checked.data);
  assert.equal(result.ok, true);
  assert.ok(result.writtenKeys.includes(lessonKey('rook-vertical')));
  assert.ok(result.writtenKeys.includes(STORAGE_KEYS.history));

  const store2 = createStore();
  const adapter2 = profileStorage(store2, '00000000-0000-4000-8000-0000000000cd');
  let calls = 0;
  store2.hooks.beforeSet = () => {
    calls++;
    if (calls === 3) throw new Error('full');
  };
  const failed = writeProfileData(adapter2, checked.data);
  assert.equal(failed.ok, false);
  assert.equal(failed.reason, 'write');
  assert.equal(failed.key, result.writtenKeys[2]);
});

test('救援文件包含原始键值；指定档案时只含该档案的个人键', () => {
  const store = createStore({
    [PROFILES_KEY]: '{"version":1}',
    [STORAGE_KEYS.onlineServer]: 'ws://relay',
    [lessonKey('rook-vertical')]: '{broken',
  });
  const dump = createRescueDump(store, { profileId: 'legacy', now: NOW });
  assert.equal(dump.format, 'chess-kids-rescue');
  assert.equal(dump.profileId, 'legacy');
  assert.ok(dump.entries.some((entry) => entry.key === lessonKey('rook-vertical') && entry.value === '{broken'));
  assert.equal(
    dump.entries.some((entry) => entry.key === STORAGE_KEYS.onlineServer),
    false,
  );
  assert.equal(
    dump.entries.every((entry) => PERSONAL_KEYS.includes(entry.key)),
    true,
  );
  const full = createRescueDump(store, { now: NOW });
  assert.ok(full.entries.some((entry) => entry.key === STORAGE_KEYS.onlineServer));
  assert.ok(full.entries.some((entry) => entry.key === PROFILES_KEY));
});

test('备份不能把缺字段或拼错的业务字段解释为空档案', () => {
  for (const key of Object.keys(snapshotData())) {
    const data = snapshotData();
    delete data[key];
    assert.equal(previewProfileImport(snapshotJson(data)).ok, false, key);
  }
  assert.equal(validateImportData({ lesson: { abc: 123 } }).ok, false);
  assert.equal(validateImportData({ ...snapshotData(), lesson: {} }).ok, false);
});

test('拒绝损坏的复习间隔和日期，合法的失败记录可再次导入', () => {
  for (const patch of [
    { interval: -80 },
    { interval: 2 },
    { dueDay: 'oops' },
    { dueDay: null },
    { lastResultDay: {} },
    { lastResultDay: 1.5 },
  ]) {
    const data = snapshotData();
    Object.assign(data.lessons['rook-vertical'].progress, patch);
    assert.equal(previewProfileImport(snapshotJson(data)).ok, false, JSON.stringify(patch));
  }
  const store = createStore();
  const data = snapshotData();
  Object.assign(data.lessons['rook-vertical'].progress, {
    checks: [false],
    interval: 0,
    dueDay: null,
    lastResultDay: 26000,
  });
  assert.ok(writeProfileData(store, data).ok);
  const exported = exportProfileSnapshot(store, 'legacy', { name: '小林', avatar: 'rook' });
  assert.ok(exported.ok);
  assert.deepEqual(previewProfileImport(JSON.stringify(exported.snapshot, null, 2)).preview.data, data);
});

test('无法原样导回的异常日期不生成普通备份，保留救援数据', () => {
  const data = snapshotData();
  data.lessons['rook-vertical'].progress.lastResultDay = 'oops';
  const store = createStore();
  assert.ok(writeProfileData(store, data).ok);
  const exported = exportProfileSnapshot(store, 'legacy', { name: '小林', avatar: 'rook' });
  assert.equal(exported.ok, false);
  assert.equal(exported.damaged[0].id, 'rook-vertical');
  assert.ok(exported.rescue);
});

test('备份中的非字符串头像和只有 PNG 签名的残缺图片返回头像错误', () => {
  for (const avatar of [['rook'], { toString: 1 }, null, 'data:image/png;base64,iVBORw0KGgo=']) {
    assert.equal(previewProfileImport(snapshotJson(undefined, { name: '小雨', avatar })).reason, 'avatar');
  }
});
