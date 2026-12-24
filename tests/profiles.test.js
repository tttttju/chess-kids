import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  PROFILES_KEY,
  PROFILE_DATA_PREFIX,
  PROFILE_TARGET_KEY,
  LEGACY_PROFILE_ID,
  AVATAR_IDS,
  MAX_PROFILES,
  validateName,
  normalizeName,
  hasNameConflict,
  graphemeCount,
  freshCatalog,
  validateCatalog,
  profileStorage,
  physicalKey,
  clearProfileData,
  isProfileId,
  avatarPiece,
  isCustomAvatar,
  isAvatarValue,
  MAX_CUSTOM_AVATAR_LENGTH,
} from '../src/profiles.js';
import { ProfileSession, profileLockName } from '../src/profile-session.js';
import { LearningSession } from '../src/session.js';
import { PracticeGame } from '../src/practice.js';
import {
  PERSONAL_KEYS,
  STORAGE_KEYS,
  lessonKey,
  loadPracticeHistory,
  loadFeedbackPreferences,
  loadPreferences,
} from '../src/storage.js';
import { lessons } from '../src/courses.js';
import { createStore, createSessionStore, createLocks, sequenceIds, fixedNow } from './profile-helpers.js';

const tick = () => new Promise((resolve) => setTimeout(resolve, 0));
const lesson = (id) => lessons.find((course) => course.id === id);
const isUuid = (value) => /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/.test(value);
const savedLesson = (overrides = {}) => ({
  version: 3,
  phase: 'practice',
  moves: [{ from: 'a1', to: 'a5' }],
  errors: 0,
  started: true,
  progress: { hintLevel: 0, practiceDone: true, checks: [true], interval: 1, dueDay: 26000 },
  ...overrides,
});

const boot = async ({
  store = createStore(),
  locks = createLocks(),
  sessionStore = createSessionStore(),
  newId = sequenceIds(),
  now = fixedNow(),
  onBindingLost = null,
} = {}) => {
  const session = new ProfileSession({ rawStorage: store, locks, sessionStore, newId, now, onBindingLost });
  const info = await session.start();
  return { session, info, store, locks, sessionStore, newId };
};

test('昵称去空白并 NFC 规范化，限制 1–12 个可见字素并拒绝控制字符与方向覆盖符', () => {
  assert.equal(normalizeName('  小雨  '), '小雨');
  assert.equal(validateName('  e\u0301  ').name, '\u00e9');
  assert.equal(graphemeCount('👨‍👩‍👧‍👦'), 1);
  assert.equal(validateName('一二三四五六七八九十十一二').ok, false);
  assert.equal(validateName('一二三四五六七八九十甲乙').ok, true);
  assert.equal(validateName('ab').name, 'ab');
  assert.equal(validateName('a'.repeat(13)).reason, 'length');
  assert.equal(validateName('a\nb').reason, 'characters');
  assert.equal(validateName('a\u202eb').reason, 'characters');
  assert.equal(validateName('a\u2066b').reason, 'characters');
  assert.equal(validateName('   ').reason, 'empty');
  assert.equal(validateName(42).reason, 'type');
  assert.equal(hasNameConflict([{ id: 'legacy', name: 'Alice' }], 'aLICE'), true);
  assert.equal(hasNameConflict([{ id: 'legacy', name: '小雨' }], '小雨', 'legacy'), false);
  assert.deepEqual(AVATAR_IDS, ['pawn', 'knight', 'bishop', 'rook', 'queen', 'king']);
  assert.equal(avatarPiece('knight'), 'n');
  assert.equal(AVATAR_IDS.length, 6);
});

const CUSTOM_PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=',
  'base64',
);
const CUSTOM_PNG_URL = `data:image/png;base64,${CUSTOM_PNG.toString('base64')}`;
const CUSTOM_JPEG_URL = `data:image/jpeg;base64,${Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10]).toString('base64')}`;
const CUSTOM_WEBP_URL = `data:image/webp;base64,${Buffer.from('RIFF\x10\x00\x00\x00WEBPVP8 ').toString('base64')}`;

test('自定义头像只接受小尺寸 PNG/JPEG/WebP data URL，拒绝 SVG、外链、伪造魔数与超长数据', () => {
  assert.equal(isCustomAvatar(CUSTOM_PNG_URL), true);
  assert.equal(isCustomAvatar(CUSTOM_JPEG_URL), true);
  assert.equal(isCustomAvatar(CUSTOM_WEBP_URL), true);
  assert.equal(isAvatarValue(CUSTOM_PNG_URL), true);
  assert.equal(isAvatarValue('knight'), true);
  assert.equal(isCustomAvatar('data:image/svg+xml;base64,PHN2Zz48L3N2Zz4='), false);
  assert.equal(isCustomAvatar('https://example.com/avatar.png'), false);
  assert.equal(isCustomAvatar('javascript:alert(1)'), false);
  assert.equal(isCustomAvatar('data:image/gif;base64,R0lGODlhAQABAAAAACw='), false);
  assert.equal(isCustomAvatar('data:image/png;base64,AAAA'), false);
  assert.equal(isCustomAvatar(`data:image/png;base64,${'A'.repeat(MAX_CUSTOM_AVATAR_LENGTH)}`), false);
  assert.equal(isAvatarValue('not-an-avatar'), false);
  const base = freshCatalog();
  const id = '00000000-0000-4000-8000-000000000001';
  const catalog = { ...base, profiles: [...base.profiles, { id, name: '小雨', avatar: CUSTOM_PNG_URL }] };
  const checked = validateCatalog(catalog);
  assert.equal(checked.ok, true);
  assert.equal(checked.catalog.profiles[1].avatar, CUSTOM_PNG_URL);
  assert.equal(
    validateCatalog({
      ...base,
      profiles: [...base.profiles, { id, name: '小雨', avatar: 'data:image/svg+xml;base64,PHN2Zz48L3N2Zz4=' }],
    }).ok,
    false,
  );
});

test('目录校验拒绝重复名、重叠待清理、非法 ID 与未规范化昵称', () => {
  assert.equal(validateCatalog(freshCatalog()).ok, true);
  const base = freshCatalog();
  assert.equal(validateCatalog({ ...base, version: 2 }).code, 'version');
  assert.equal(validateCatalog({ ...base, profiles: [] }).ok, false);
  const id = '00000000-0000-4000-8000-000000000001';
  const catalog = {
    ...base,
    profiles: [
      ...base.profiles,
      { id, name: 'Alice', avatar: 'knight' },
      { id: '00000000-0000-4000-8000-000000000002', name: 'alice', avatar: 'pawn' },
    ],
  };
  assert.equal(validateCatalog(catalog).ok, false);
  assert.equal(
    validateCatalog({
      ...base,
      profiles: [...base.profiles, { id, name: 'A', avatar: 'knight' }],
      pendingCleanup: [id],
    }).ok,
    false,
  );
  assert.equal(validateCatalog({ ...base, profiles: [{ id: 'legacy', name: ' 小棋手', avatar: 'rook' }] }).ok, false);
  assert.equal(validateCatalog({ ...base, profiles: [{ id: 'legacy', name: '小棋手', avatar: 'horse' }] }).ok, false);
});

test('默认档直接映射原键，新档写入独立命名空间，未知键和设备键被拒绝', () => {
  const store = createStore();
  const legacy = profileStorage(store, LEGACY_PROFILE_ID);
  const game = JSON.stringify({ version: 1, settings: { side: 'w', assistance: 'learn', level: 1 }, moves: [] });
  legacy.setItem(STORAGE_KEYS.game, game);
  assert.equal(store.getItem('chess-kids-game-v1'), game);
  assert.equal(legacy.getItem(STORAGE_KEYS.preferences), null);
  assert.equal(legacy.getItem('chess-kids-online-server-v1'), null);
  assert.throws(() => legacy.setItem('chess-kids-online-server-v1', 'ws://x'));
  assert.throws(() => legacy.removeItem('unknown-key'));

  const id = '00000000-0000-4000-8000-0000000000aa';
  assert.equal(isProfileId(id), true);
  assert.equal(isUuid(id), true);
  const other = profileStorage(store, id);
  other.setItem(lessonKey('rook-vertical'), '{"version":3}');
  assert.equal(store.getItem(`${PROFILE_DATA_PREFIX}${id}:${lessonKey('rook-vertical')}`), '{"version":3}');
  assert.equal(store.getItem(lessonKey('rook-vertical')), null);
  assert.equal(other.getItem(lessonKey('rook-vertical')), '{"version":3}');
  // New profiles never fall back to the default profile's records.
  assert.equal(other.getItem(STORAGE_KEYS.game), null);
  assert.equal(PERSONAL_KEYS.includes(lessonKey('rook-vertical')), true);
  assert.equal(PERSONAL_KEYS.includes(lessonKey('bishop-diagonal')), true);
});

test('清理档案只删除已登记的个人键，保留目录、设备键和其他档案', () => {
  const store = createStore({
    'chess-kids-online-server-v1': 'ws://relay',
    'chess-kids-rules-voice-v1': '{"enabled":false}',
    'other-app-key': 'keep',
    [PROFILES_KEY]: '{"catalog":true}',
  });
  const id = '00000000-0000-4000-8000-000000000001';
  const legacy = profileStorage(store, LEGACY_PROFILE_ID);
  legacy.setItem(STORAGE_KEYS.feedback, '{"version":1,"sound":false,"motion":true}');
  legacy.setItem(STORAGE_KEYS.corner, '{"version":1,"boardTheme":"walnut","companionAccessory":"scarf"}');
  legacy.setItem(lessonKey('rook-vertical'), '{"version":3}');
  const other = profileStorage(store, id);
  other.setItem(STORAGE_KEYS.feedback, '{"version":1,"sound":true,"motion":true}');
  other.setItem(STORAGE_KEYS.corner, '{"version":1,"boardTheme":"slate","companionAccessory":"crown"}');
  const cleaned = clearProfileData(store, LEGACY_PROFILE_ID);
  assert.equal(cleaned.ok, true);
  assert.equal(store.getItem(STORAGE_KEYS.feedback), null);
  assert.equal(store.getItem(STORAGE_KEYS.corner), null);
  assert.equal(store.getItem(lessonKey('rook-vertical')), null);
  assert.equal(store.getItem('chess-kids-online-server-v1'), 'ws://relay');
  assert.equal(store.getItem('chess-kids-rules-voice-v1'), '{"enabled":false}');
  assert.equal(store.getItem('other-app-key'), 'keep');
  assert.equal(store.getItem(PROFILES_KEY), '{"catalog":true}');
  assert.equal(store.getItem(physicalKey(id, STORAGE_KEYS.feedback)), '{"version":1,"sound":true,"motion":true}');
  assert.equal(
    store.getItem(physicalKey(id, STORAGE_KEYS.corner)),
    '{"version":1,"boardTheme":"slate","companionAccessory":"crown"}',
  );
});

test('首次启动建立默认档并接管原键，连续启动只有一份默认档且不重写旧记录', async () => {
  const rawLesson = JSON.stringify(savedLesson());
  const store = createStore({
    [lessonKey('rook-vertical')]: rawLesson,
    [STORAGE_KEYS.activeLesson]: 'rook-vertical',
    [STORAGE_KEYS.onlineServer]: 'ws://relay',
  });
  const first = await boot({ store });
  assert.equal(first.info.state, 'bound');
  assert.equal(first.info.profile.id, 'legacy');
  assert.equal(first.info.profile.name, '小棋手');
  assert.deepEqual(JSON.parse(store.getItem(PROFILES_KEY)).profiles, [
    { id: 'legacy', name: '小棋手', avatar: 'rook' },
  ]);
  assert.equal(store.getItem(lessonKey('rook-vertical')), rawLesson);
  assert.equal(first.session.storage.getItem(lessonKey('rook-vertical')), rawLesson);
  assert.equal(first.session.storage.getItem(STORAGE_KEYS.onlineServer), null);
  first.session.dispose();
  await tick();

  const second = await boot({ store, locks: first.locks });
  assert.equal(second.info.state, 'bound');
  assert.deepEqual(second.info.profile, { id: 'legacy', name: '小棋手', avatar: 'rook' });
  const rawCatalog = JSON.parse(store.getItem(PROFILES_KEY));
  assert.equal(rawCatalog.revision, 1);
  assert.equal(rawCatalog.profiles.length, 1);
});

test('目录已存在时绝不重新创建默认档，旧选择失效回到首个有效档并提示', async () => {
  const id = '00000000-0000-4000-8000-000000000010';
  const catalog = {
    version: 1,
    revision: 4,
    lastActiveId: '00000000-0000-4000-8000-000000000099',
    profiles: [{ id, name: '小林', avatar: 'knight' }],
    pendingCleanup: [],
  };
  const store = createStore({ [PROFILES_KEY]: JSON.stringify(catalog) });
  const { info, store: same } = await boot({ store });
  assert.equal(info.state, 'bound');
  assert.equal(info.profile.id, id);
  assert.ok(info.warnings.includes('stale-active'));
  const written = JSON.parse(same.getItem(PROFILES_KEY));
  assert.equal(written.lastActiveId, id);
  assert.equal(written.revision, 5);
  assert.equal(
    written.profiles.some((profile) => profile.id === 'legacy'),
    false,
  );
});

test('目录损坏、版本过新、孤立数据与读取异常：进入临时内存练习并保留原始数据', async () => {
  const legacyLesson = JSON.stringify(savedLesson());
  const cases = [
    {
      label: 'damaged',
      store: createStore({ [PROFILES_KEY]: '{broken', [lessonKey('rook-vertical')]: legacyLesson }),
      reason: 'damaged',
      rescue: true,
    },
    {
      label: 'version',
      store: createStore({ [PROFILES_KEY]: JSON.stringify({ ...freshCatalog(), version: 2 }) }),
      reason: 'version',
      rescue: true,
    },
    {
      label: 'orphaned',
      store: createStore({
        [physicalKey('00000000-0000-4000-8000-000000000001', STORAGE_KEYS.game)]: '{"version":1}',
      }),
      reason: 'orphaned',
      rescue: true,
    },
  ];
  for (const item of cases) {
    const before = new Map(item.store.map);
    const { info, session } = await boot({ store: item.store });
    assert.equal(info.state, 'temporary', item.label);
    assert.equal(info.reason, item.reason, item.label);
    assert.equal(info.rescueAvailable, item.rescue, item.label);
    assert.ok(info.warnings.includes(`temporary-${item.reason}`), item.label);
    // Temporary practice uses memory storage and never writes or deletes old keys.
    const learning = new LearningSession(session.storage);
    learning.select('rook-vertical');
    learning.click('a5');
    assert.equal(session.storage.getItem(lessonKey('rook-vertical')) !== null, true);
    const after = new Map(item.store.map);
    assert.deepEqual([...after.entries()].sort(), [...before.entries()].sort(), item.label);
    const dump = session.rescueDump();
    assert.equal(dump.format, 'chess-kids-rescue');
    assert.ok(dump.entries.length >= 1, item.label);
    assert.equal(item.store.getItem(PROFILES_KEY), before.get(PROFILES_KEY) ?? null, item.label);
  }
});

test('存储读取异常时不写入旧键，临时练习只在内存中保存', async () => {
  const store = createStore({});
  store.hooks.beforeGet = (key) => {
    if (key === PROFILES_KEY) throw new Error('denied');
  };
  const { info, session } = await boot({ store });
  assert.equal(info.state, 'temporary');
  assert.equal(info.reason, 'unavailable');
  assert.equal(info.rescueAvailable, false);
  session.storage.setItem(STORAGE_KEYS.feedback, '{"version":1,"sound":false,"motion":true}');
  assert.equal(session.storage.getItem(STORAGE_KEYS.feedback), '{"version":1,"sound":false,"motion":true}');
  assert.equal(store.map.size, 0);

  const nullBoot = await boot({ store: null });
  assert.equal(nullBoot.info.state, 'temporary');
  assert.equal(nullBoot.info.reason, 'unavailable');
});

test('缺少目录但写入失败时保留可读的旧记录并以只读方式启动', async () => {
  const rawLesson = JSON.stringify(savedLesson());
  const store = createStore({ [lessonKey('rook-vertical')]: rawLesson });
  store.hooks.beforeSet = (key) => {
    if (key === PROFILES_KEY) throw new Error('quota');
  };
  const { info, session } = await boot({ store });
  assert.equal(info.state, 'bound');
  assert.ok(info.warnings.includes('unwritable'));
  assert.equal(info.readOnlyCatalog, true);
  assert.equal(info.catalogWritable, false);
  assert.equal(session.storage.getItem(lessonKey('rook-vertical')), rawLesson);
  assert.equal(store.getItem(PROFILES_KEY), null);
  const created = await session.createProfile({ name: '小雨', avatar: 'knight' });
  assert.equal(created.ok, false);
});

test('双档隔离：A 的课程、对局、偏好与声音不会出现在 B，切回 A 后完整恢复', async () => {
  const { session, store, locks, sessionStore } = await boot();
  const aStorage = session.storage;
  const learningA = new LearningSession(aStorage);
  learningA.select('rook-vertical');
  learningA.click('a5');
  const practiceA = new PracticeGame(aStorage, { request: () => Promise.resolve(null), cancel() {} });
  practiceA.start({ side: 'w', assistance: 'learn', level: 1 });
  practiceA.tap('e2');
  practiceA.tap('e4');
  aStorage.setItem(STORAGE_KEYS.feedback, JSON.stringify({ version: 1, sound: false, motion: true }));
  const raw = store.getItem(lessonKey('rook-vertical'));

  const created = await session.createProfile({ name: '小林', avatar: 'knight' });
  assert.equal(created.ok, true);
  assert.equal(isUuid(created.profile.id), true);
  assert.notEqual(created.profile.id, 'legacy');
  assert.equal(isUuid(created.profile.id), true);
  const prepared = await session.prepareSwitch(created.profile.id);
  assert.equal(prepared.ok, true);
  const committed = await prepared.commit();
  assert.equal(committed.ok, true);
  assert.equal(sessionStore.getItem(PROFILE_TARGET_KEY), created.profile.id);
  prepared.release();
  session.dispose();
  await tick();

  const second = await boot({ store, locks, sessionStore });
  assert.equal(second.info.state, 'bound');
  assert.equal(second.info.profile.id, created.profile.id);
  assert.equal(sessionStore.getItem(PROFILE_TARGET_KEY), created.profile.id);
  const bStorage = second.session.storage;
  assert.equal(new LearningSession(bStorage).read(lesson('rook-vertical')).moves.length, 0);
  assert.equal(bStorage.getItem(STORAGE_KEYS.game), null);
  assert.equal(bStorage.getItem(STORAGE_KEYS.preferences), null);
  assert.equal(bStorage.getItem(STORAGE_KEYS.feedback), null);
  // Device-level relay address is shared and never mapped through profile storage.
  store.setItem(STORAGE_KEYS.onlineServer, 'ws://relay');
  assert.equal(store.getItem(STORAGE_KEYS.onlineServer), 'ws://relay');
  assert.equal(bStorage.getItem(STORAGE_KEYS.onlineServer), null);

  const learningB = new LearningSession(bStorage);
  learningB.select('rook-vertical');
  learningB.click('a5');
  assert.equal(store.getItem(lessonKey('rook-vertical')), raw);
  assert.notEqual(store.getItem(physicalKey(created.profile.id, lessonKey('rook-vertical'))), null);
  assert.equal((await second.session.updateProfile(created.profile.id, { name: '小林', avatar: 'queen' })).ok, true);
  second.session.dispose();
  await tick();

  // Switch back to A and verify every item.
  const third = await boot({ store, locks, sessionStore });
  assert.equal(third.info.profile.id, created.profile.id);
  const backSwitch = await third.session.prepareSwitch('legacy');
  assert.ok((await backSwitch.commit()).ok);
  backSwitch.release();
  third.session.dispose();
  await tick();
  const back = await boot({ store, locks, sessionStore });
  assert.equal(back.info.profile.id, 'legacy');
  const restored = new LearningSession(back.session.storage);
  restored.select('rook-vertical');
  assert.equal(restored.solved, true);
  assert.equal(restored.read(lesson('rook-vertical')).moves.length, 1);
  assert.equal(
    back.session.storage.getItem(STORAGE_KEYS.feedback),
    JSON.stringify({ version: 1, sound: false, motion: true }),
  );
  const restoredPractice = new PracticeGame(back.session.storage, {
    request: () => new Promise(() => {}),
    cancel() {},
  });
  assert.equal(restoredPractice.moves.length, 1);
  assert.equal(restoredPractice.moves[0].to, 'e4');
});

test('占用检测：其他标签页打开同一档时只停在选择器，切换其他档成功且不切走在用标签页', async () => {
  const locks = createLocks();
  const store = createStore();
  const first = await boot({ store, locks });
  assert.equal(first.info.state, 'bound');
  const second = await boot({ store, locks, newId: sequenceIds() });
  assert.equal(second.info.state, 'gate');
  assert.equal(second.info.occupiedId, 'legacy');
  assert.equal(second.session.storage, null);
  // The occupied page can still create and switch to another profile.
  const created = await second.session.createProfile({ name: '小雨', avatar: 'knight' });
  assert.equal(created.ok, true);
  const prepared = await second.session.prepareSwitch(created.profile.id);
  assert.equal(prepared.ok, true);
  const committed = await prepared.commit();
  assert.equal(committed.ok, true);
  // The first page still uses legacy and merely refreshes its catalog view.
  const refreshed = await first.session.refreshCatalog();
  assert.equal(refreshed.status, 'ok');
  assert.equal(first.session.profile.id, 'legacy');
  assert.equal(first.session.profileId, 'legacy');
  // Another page cannot open the profile currently held by a live tab.
  first.session.dispose();
  first.locks.forceLose(profileLockName('legacy'));
  await tick();
  second.session.dispose();
  await tick();
  const store2 = createStore();
  const locks2 = createLocks();
  const a = await boot({ store: store2, locks: locks2 });
  const b = await boot({ store: store2, locks: locks2 });
  assert.equal(a.info.state, 'bound');
  assert.equal(b.info.state, 'gate');
  const occupied = await b.session.prepareSwitch('legacy');
  assert.equal(occupied.ok, false);
  assert.equal(occupied.reason, 'occupied');
});

test('新建、编辑与容量规则：同名忽略大小写，UUID 冲突跳过，编辑不改 ID 与记录', async () => {
  const { session } = await boot();
  assert.equal((await session.createProfile({ name: 'Alice', avatar: 'knight' })).ok, true);
  assert.equal((await session.createProfile({ name: ' aLICE ', avatar: 'pawn' })).reason, 'duplicate');
  assert.equal((await session.createProfile({ name: '', avatar: 'pawn' })).reason, 'empty');
  assert.equal((await session.createProfile({ name: '小雨', avatar: 'horse' })).reason, 'avatar');

  session.newId = () => '00000000-0000-4000-8000-0000000000ff';
  while (session.profiles().length < MAX_PROFILES) {
    const next = session.profiles().length;
    session.newId = () => `00000000-0000-4000-8000-${String(next).padStart(12, '0')}`;
    assert.equal((await session.createProfile({ name: `棋手${next}`, avatar: 'rook' })).ok, true);
  }
  assert.equal(session.profiles().length, MAX_PROFILES);
  assert.equal((await session.createProfile({ name: '超员', avatar: 'rook' })).reason, 'full');

  const target = session.profiles()[1];
  const storage = profileStorage(session.rawStorage, target.id);
  storage.setItem(lessonKey('rook-vertical'), JSON.stringify(savedLesson()));
  const edited = await session.updateProfile(target.id, { name: '小雨', avatar: 'queen' });
  assert.equal(edited.ok, true);
  assert.equal(edited.profile.id, target.id);
  assert.equal(edited.profile.name, '小雨');
  assert.equal(storage.getItem(lessonKey('rook-vertical')), JSON.stringify(savedLesson()));
  assert.equal((await session.updateProfile(target.id, { name: '小棋手', avatar: 'queen' })).reason, 'duplicate');
});

test('新建与编辑档案可保存、更换及还原自定义头像', async () => {
  const { session, store } = await boot();
  const created = await session.createProfile({ name: '小雨', avatar: CUSTOM_PNG_URL });
  assert.equal(created.ok, true);
  assert.equal(created.profile.avatar, CUSTOM_PNG_URL);
  assert.equal(JSON.parse(store.getItem(PROFILES_KEY)).profiles[1].avatar, CUSTOM_PNG_URL);
  const edited = await session.updateProfile(created.profile.id, { name: '小雨', avatar: CUSTOM_JPEG_URL });
  assert.equal(edited.ok, true);
  assert.equal(edited.profile.avatar, CUSTOM_JPEG_URL);
  const preset = await session.updateProfile(created.profile.id, { name: '小雨', avatar: 'knight' });
  assert.equal(preset.ok, true);
  assert.equal(preset.profile.avatar, 'knight');
  assert.equal(
    (await session.updateProfile(created.profile.id, { name: '小雨', avatar: 'https://x/y.png' })).reason,
    'avatar',
  );
});

test('切换预占失败立即释放；提交失败保留原档；无锁时版本变化停止', async () => {
  const locks = createLocks();
  const { session, store, sessionStore } = await boot({ locks });
  const created = await session.createProfile({ name: '小雨', avatar: 'knight' });
  // Another tab holds the target profile lock.
  let releaseBlocker;
  const blocker = locks.request(profileLockName(created.profile.id), { mode: 'exclusive' }, () => {
    return new Promise((resolve) => {
      releaseBlocker = resolve;
    });
  });
  await tick();
  const blocked = await session.prepareSwitch(created.profile.id);
  assert.equal(blocked.ok, false);
  assert.equal(blocked.reason, 'occupied');
  assert.equal(locks.isHeld(profileLockName(created.profile.id)), true);
  releaseBlocker();
  await blocker;
  await tick();
  const prepared = await session.prepareSwitch(created.profile.id);
  assert.equal(prepared.ok, true);
  const changed = { ...JSON.parse(store.getItem(PROFILES_KEY)), revision: 99 };
  // Force a catalog write failure at commit; the old page keeps its profile.
  store.hooks.beforeSet = (key) => {
    if (key === PROFILES_KEY) throw new Error('quota');
  };
  const failed = await prepared.commit();
  assert.equal(failed.ok, false);
  assert.equal(failed.reason, 'write');
  assert.equal(session.profileId, 'legacy');
  assert.equal(sessionStore.getItem(PROFILE_TARGET_KEY), 'legacy');
  store.hooks.beforeSet = null;
  void changed;

  // Without Web Locks, a concurrent catalog revision stops mutations.
  session.dispose();
  await tick();
  const noLocks = await boot({ store, locks: null });
  assert.equal(noLocks.info.state, 'bound');
  assert.ok(noLocks.info.warnings.includes('single-page'));
  assert.equal(noLocks.session.canEditCatalog, true);
  const raw = JSON.parse(store.getItem(PROFILES_KEY));
  store.setItem(PROFILES_KEY, JSON.stringify({ ...raw, revision: raw.revision + 1 }));
  const conflict = await noLocks.session.updateProfile('legacy', { name: '改名', avatar: 'rook' });
  assert.equal(conflict.ok, false);
  assert.equal(conflict.reason, 'conflict');
});

test('删除：当前档与占用档不可删；清理只删个人键；待清理标记中断续做；默认档刷新不复活', async () => {
  const locks = createLocks();
  const store = createStore({ [STORAGE_KEYS.onlineServer]: 'ws://relay' });
  const { session } = await boot({ store, locks });
  const created = await session.createProfile({ name: '小雨', avatar: 'knight' });
  assert.equal((await session.deleteProfile('legacy')).reason, 'current');
  assert.equal((await session.deleteProfile('missing-id')).reason, 'missing');

  // Occupy the target with another tab's lock: delete must refuse.
  let releaseOccupant;
  const occupant = locks.request(profileLockName(created.profile.id), { mode: 'exclusive' }, () => {
    return new Promise((resolve) => {
      releaseOccupant = resolve;
    });
  });
  await tick();
  assert.equal((await session.deleteProfile(created.profile.id)).reason, 'occupied');
  releaseOccupant();
  await occupant;

  // A failing cleanup leaves the profile removed and pendingCleanup recorded.
  const targetKey = physicalKey(created.profile.id, STORAGE_KEYS.feedback);
  profileStorage(store, created.profile.id).setItem(
    STORAGE_KEYS.feedback,
    JSON.stringify({ version: 1, sound: false, motion: true }),
  );
  store.hooks.beforeRemove = (key) => {
    if (key === targetKey) throw new Error('denied');
  };
  const partial = await session.deleteProfile(created.profile.id);
  assert.equal(partial.ok, true);
  assert.equal(partial.fullyCleaned, false);
  let rawCatalog = JSON.parse(store.getItem(PROFILES_KEY));
  assert.equal(
    rawCatalog.profiles.some((profile) => profile.id === created.profile.id),
    false,
  );
  assert.ok(rawCatalog.pendingCleanup.includes(created.profile.id));
  assert.notEqual(store.getItem(targetKey), null);
  store.hooks.beforeRemove = null;
  session.dispose();
  await tick();

  // Next startup under the catalog lock finishes the cleanup idempotently.
  const next = await boot({ store, locks });
  assert.equal(next.info.state, 'bound');
  rawCatalog = JSON.parse(store.getItem(PROFILES_KEY));
  assert.deepEqual(rawCatalog.pendingCleanup, []);
  assert.equal(store.getItem(targetKey), null);

  // Create another profile, switch to it, then delete the default legacy profile.
  store.setItem(lessonKey('rook-vertical'), JSON.stringify(savedLesson()));
  store.setItem('chess-kids-rules-voice-v1', '{"enabled":false}');
  const secondCreated = await next.session.createProfile({ name: '小林', avatar: 'rook' });
  const prepared = await next.session.prepareSwitch(secondCreated.profile.id);
  const committed = await prepared.commit();
  assert.equal(committed.ok, true);
  prepared.release();
  next.session.dispose();
  await tick();
  const bound = await boot({ store, locks, sessionStore: createSessionStore() });
  assert.equal(bound.info.profile.id, secondCreated.profile.id);
  assert.equal(store.getItem(STORAGE_KEYS.onlineServer), 'ws://relay');
  assert.equal(store.getItem('chess-kids-rules-voice-v1'), '{"enabled":false}');
  const deleted = await bound.session.deleteProfile('legacy');
  assert.equal(deleted.ok, true);
  assert.equal(deleted.fullyCleaned, true);
  assert.equal(store.getItem(lessonKey('rook-vertical')), null);
  assert.equal(store.getItem(STORAGE_KEYS.activeLesson), null);
  assert.equal(store.getItem(STORAGE_KEYS.onlineServer), 'ws://relay');
  assert.equal(store.getItem('chess-kids-rules-voice-v1'), '{"enabled":false}');
  bound.session.dispose();
  await tick();
  const refresh = await boot({ store, locks, sessionStore: createSessionStore() });
  assert.equal(refresh.info.state, 'bound');
  assert.equal(refresh.info.profile.id, secondCreated.profile.id);
  assert.equal(
    refresh.session.profiles().some((profile) => profile.id === 'legacy'),
    false,
  );
});

test('删除的恰好是上次选择但非当前绑定的档案时，默认选择回到有效档案', async () => {
  const locks = createLocks();
  const store = createStore();
  const first = await boot({ store, locks });
  const created = await first.session.createProfile({ name: '小雨', avatar: 'knight' });
  // Another page last selected 小雨, while this bound page still uses legacy.
  const raw = JSON.parse(store.getItem(PROFILES_KEY));
  store.setItem(PROFILES_KEY, JSON.stringify({ ...raw, lastActiveId: created.profile.id }));
  const refreshed = await first.session.refreshCatalog();
  assert.equal(refreshed.status, 'ok');
  const deleted = await first.session.deleteProfile(created.profile.id);
  assert.equal(deleted.ok, true);
  assert.equal(deleted.fullyCleaned, true);
  const catalog = JSON.parse(store.getItem(PROFILES_KEY));
  assert.equal(catalog.lastActiveId, 'legacy');
  assert.equal(catalog.profiles.length, 1);
  assert.equal(catalog.profiles[0].id, 'legacy');
});

test('无 Web Locks 时禁用删除且启动时不跨页清理待清理数据', async () => {
  const ghost = '00000000-0000-4000-8000-0000000000ee';
  const store = createStore({
    [PROFILES_KEY]: JSON.stringify({
      version: 1,
      revision: 2,
      lastActiveId: 'legacy',
      profiles: [{ id: 'legacy', name: '小棋手', avatar: 'rook' }],
      pendingCleanup: [ghost],
    }),
    [physicalKey(ghost, STORAGE_KEYS.feedback)]: '{"version":1,"sound":true,"motion":true}',
  });
  const { info, session } = await boot({ store, locks: null });
  assert.equal(info.state, 'bound');
  assert.equal((await session.deleteProfile('legacy')).reason, 'locks-unsupported');
  assert.notEqual(store.getItem(physicalKey(ghost, STORAGE_KEYS.feedback)), null);
  assert.ok(JSON.parse(store.getItem(PROFILES_KEY)).pendingCleanup.includes(ghost));
});

test('其他标签页删除当前档、损坏目录或丢失锁时冻结旧写入并通知重新选择', async () => {
  const locks = createLocks();
  const store = createStore();
  const lost = [];
  const first = await boot({ store, locks, onBindingLost: (reason) => lost.push(reason) });
  const rawCatalog = JSON.parse(store.getItem(PROFILES_KEY));
  const otherId = '00000000-0000-4000-8000-0000000000bb';
  // Another tab published a catalog without the bound profile.
  store.setItem(
    PROFILES_KEY,
    JSON.stringify({
      ...rawCatalog,
      revision: rawCatalog.revision + 1,
      lastActiveId: otherId,
      profiles: [{ id: otherId, name: '小林', avatar: 'knight' }],
    }),
  );
  const refreshed = await first.session.refreshCatalog();
  assert.equal(refreshed.status, 'lost');
  assert.equal(refreshed.reason, 'removed');
  assert.deepEqual(lost, ['removed']);
  assert.throws(() => first.session.storage.setItem(STORAGE_KEYS.feedback, '{}'));
  // Reads are still allowed; writes are refused.
  assert.equal(first.session.storage.getItem(STORAGE_KEYS.feedback), null);

  // Catalog corruption while bound freezes writes too.
  const secondLost = [];
  const store2 = createStore();
  const second = await boot({ store: store2, locks: createLocks(), onBindingLost: (r) => secondLost.push(r) });
  store2.setItem(PROFILES_KEY, '{broken');
  const damaged = await second.session.recheckBinding();
  assert.equal(damaged.status, 'lost');
  assert.equal(damaged.reason, 'catalog');
  assert.deepEqual(secondLost, ['catalog']);
  assert.throws(() => second.session.storage.setItem(STORAGE_KEYS.feedback, '{}'));

  // Losing the profile write lock is detected by querying held locks.
  const thirdLost = [];
  const locks3 = createLocks();
  const third = await boot({ store: createStore(), locks: locks3, onBindingLost: (r) => thirdLost.push(r) });
  locks3.forceLose(profileLockName('legacy'));
  const lockLost = await third.session.recheckBinding();
  assert.equal(lockLost.status, 'lost');
  assert.equal(lockLost.reason, 'lock');
  assert.deepEqual(thirdLost, ['lock']);
  await tick();
});

test('旧用户升级：v3 课程、当前课、未完成对局、历史、偏好与声音由默认档原样接管', async () => {
  const game = {
    version: 1,
    id: 'legacy-game-1',
    settings: { side: 'w', assistance: 'try', level: 2 },
    moves: [
      { from: 'e2', to: 'e4' },
      { from: 'e7', to: 'e5' },
    ],
    undoRemaining: 2,
  };
  const history = {
    version: 1,
    games: [
      {
        id: 'old-game',
        endedAt: '2026-12-18T08:00:00.000Z',
        settings: { side: 'w', assistance: 'learn', level: 1 },
        result: { winner: null, reason: 'early' },
        moves: [{ from: 'd2', to: 'd4' }],
        review: [],
        highlights: [{ kind: 'gave-check', count: 1 }],
        analysis: [],
      },
    ],
  };
  const raw = {
    [lessonKey('rook-vertical')]: JSON.stringify(savedLesson()),
    [STORAGE_KEYS.activeLesson]: 'rook-vertical',
    [STORAGE_KEYS.game]: JSON.stringify(game),
    [STORAGE_KEYS.history]: JSON.stringify(history),
    [STORAGE_KEYS.preferences]: JSON.stringify({ side: 'w', assistance: 'try', level: 2 }),
    [STORAGE_KEYS.feedback]: JSON.stringify({ version: 1, sound: false, motion: false }),
  };
  const store = createStore({ ...raw, [STORAGE_KEYS.onlineServer]: 'ws://relay' });
  const first = await boot({ store });
  assert.equal(first.info.state, 'bound');
  const storage = first.session.storage;
  const learning = new LearningSession(storage);
  assert.equal(learning.course.id, 'rook-vertical');
  assert.equal(learning.status, 'mastered');
  assert.equal(learning.progress.dueDay, 26000);
  const practice = new PracticeGame(storage, { request: () => new Promise(() => {}), cancel() {} });
  assert.equal(practice.gameId, 'legacy-game-1');
  assert.equal(practice.moves.length, 2);
  assert.equal(practice.undoRemaining, 2);
  assert.equal(loadPreferences(storage).level, 2);
  assert.deepEqual(loadFeedbackPreferences(storage), {
    sound: false,
    motion: false,
    sfxVolume: 'mid',
    voiceVolume: 'mid',
    companionVoice: true,
    autoRead: true,
  });
  assert.equal(loadPracticeHistory(storage).games[0].id, 'old-game');
  assert.equal(loadPracticeHistory(storage).games[0].highlights[0].kind, 'gave-check');
  // Legacy takeover does not copy or rewrite old keys.
  for (const [key, value] of Object.entries(raw)) {
    assert.equal(store.getItem(key), value, key);
  }
  assert.equal(
    [...store.map.keys()].some((key) => key.startsWith(PROFILE_DATA_PREFIX)),
    false,
  );
  assert.equal(store.getItem(STORAGE_KEYS.onlineServer), 'ws://relay');
  first.session.dispose();
  await tick();
  const second = await boot({ store, locks: first.locks });
  assert.equal(second.info.state, 'bound');
  assert.equal(JSON.parse(store.getItem(PROFILES_KEY)).profiles.length, 1);
});

test('两个标签页各自打开不同档案：数据独立写入，编辑只刷新另一页的档案元数据', async () => {
  const locks = createLocks();
  const store = createStore();
  const sessionStore = createSessionStore();
  const first = await boot({ store, locks, sessionStore });
  const created = await first.session.createProfile({ name: '小林', avatar: 'knight' });
  // Publish the new active selection the way a second tab would open it.
  const catalog = JSON.parse(store.getItem(PROFILES_KEY));
  store.setItem(PROFILES_KEY, JSON.stringify({ ...catalog, lastActiveId: created.profile.id }));
  const second = await boot({
    store,
    locks,
    sessionStore: createSessionStore(),
    newId: sequenceIds('90000000-0000-4000-8000-'),
  });
  assert.equal(first.info.state, 'bound');
  assert.equal(second.info.state, 'bound');
  assert.equal(second.info.profile.id, created.profile.id);

  // Both pages write their own records at the same time without collision.
  first.session.storage.setItem(lessonKey('rook-vertical'), JSON.stringify(savedLesson()));
  second.session.storage.setItem(lessonKey('bishop-diagonal'), JSON.stringify(savedLesson([{ from: 'c1', to: 'f4' }])));
  first.session.storage.setItem(STORAGE_KEYS.feedback, JSON.stringify({ version: 1, sound: false, motion: true }));
  second.session.storage.setItem(STORAGE_KEYS.feedback, JSON.stringify({ version: 1, sound: true, motion: false }));
  assert.equal(first.session.storage.getItem(lessonKey('rook-vertical')), JSON.stringify(savedLesson()));
  assert.equal(second.session.storage.getItem(lessonKey('rook-vertical')), null);
  assert.equal(
    second.session.storage.getItem(lessonKey('bishop-diagonal')),
    JSON.stringify(savedLesson([{ from: 'c1', to: 'f4' }])),
  );
  assert.equal(first.session.storage.getItem(lessonKey('bishop-diagonal')), null);

  // Editing the second profile from its page updates catalog metadata; the first page refreshes without switching.
  const edited = await second.session.updateProfile(created.profile.id, { name: '小雨', avatar: 'queen' });
  assert.equal(edited.ok, true);
  const refreshed = await first.session.refreshCatalog();
  assert.equal(refreshed.status, 'ok');
  assert.equal(first.session.profile.id, 'legacy');
  assert.equal(first.session.profiles().find((profile) => profile.id === created.profile.id).name, '小雨');
  assert.equal(first.session.storage.getItem(lessonKey('rook-vertical')), JSON.stringify(savedLesson()));
  second.session.dispose();
  first.session.dispose();
  await tick();
});

test('标签页刷新保留本页身份，不改写其他页面最后选择的棋手', async () => {
  const a = await boot();
  const { store, locks, sessionStore } = a;
  const { profile } = await a.session.createProfile({ name: '小林', avatar: 'rook' });
  const b = await boot({ store, locks });
  const change = await b.session.prepareSwitch(profile.id);
  assert.equal((await change.commit()).ok, true);
  change.release();
  b.session.dispose();
  a.session.dispose();
  await tick();
  const refreshed = await boot({ store, locks, sessionStore });
  assert.equal(refreshed.session.profileId, 'legacy');
  const fresh = await boot({ store, locks });
  assert.equal(fresh.session.profileId, profile.id);
  fresh.session.dispose();
  refreshed.session.dispose();
  await tick();
  const deleted = await boot({ store: createStore(), sessionStore: fresh.sessionStore });
  assert.equal(deleted.info.state, 'gate');
  assert.equal(deleted.session.storage, null);
});

test('拒绝纯不可见昵称，允许中文和组合表情', () => {
  for (const name of ['\u200b', '\u200d\ufe0f', ' \u0301 ', '\u2800']) assert.equal(validateName(name).ok, false);
  assert.equal(validateName('小雨👨‍👩‍👧').ok, true);
});

test('已存的不可见昵称使用不重名的显示名，保留原档案和记录', async () => {
  const catalog = freshCatalog();
  catalog.profiles[0].name = '\u200b';
  catalog.profiles.push({ id: sequenceIds()(), name: '小棋手1', avatar: 'rook' });
  const store = createStore({ [PROFILES_KEY]: JSON.stringify(catalog), [STORAGE_KEYS.feedback]: 'saved' });
  const { session, info } = await boot({ store });
  assert.equal(info.profile.name, '小棋手2');
  assert.equal(session.storage.getItem(STORAGE_KEYS.feedback), 'saved');
  assert.equal(store.getItem(PROFILES_KEY), JSON.stringify(catalog));
  session.dispose();
});

test('非字符串头像不能被隐式转换成棋子 ID 或导致目录读取抛错', () => {
  for (const avatar of [['rook'], { toString: 1 }, null]) {
    assert.equal(isAvatarValue(avatar), false);
    assert.equal(avatarPiece(avatar), null);
    const catalog = freshCatalog();
    catalog.profiles[0].avatar = avatar;
    assert.equal(validateCatalog(catalog).code, 'avatar');
  }
});
