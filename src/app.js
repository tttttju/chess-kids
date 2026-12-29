// Composition root: owns business state (session, practice, feedback, engine and
// the profile session) and wires the ui/ view modules together. Rendering and
// per-page event binding live in src/ui/*; chess rules stay out of this file.
import { lessons } from './courses.js';
import { text } from './text.js?v=editorial-v4';
import { ensurePieceDefs, createPieceSvg, createIconSvg } from './pieces-svg.js';
import { isRetestDue } from './progress.js';
import { LearningSession } from './session.js';
import { EngineClient } from './engine.js';
import { createStockfishWorker } from './stockfish.js';
import { PracticeGame } from './practice.js';
import {
  appendEvent,
  loadCornerPreferences,
  loadFeedbackPreferences,
  loadMistakes,
  saveCornerPreferences,
  saveFeedbackPreferences,
  saveMistakes,
} from './storage.js';
import { CORNER_ACCESSORIES, resolveCornerPrefs } from './rewards.js';
import { lessonDifficulty } from './progress.js';
import {
  recordMistake,
  recordCleanPass,
  lessonMistakeId,
  gameMistakeId,
  analysisItemToMistakeInput,
} from './adaptive.js';
import { DrillSession } from './drill.js';
import { StorySession } from './stories.js';
import { PwaController } from './pwa.js';
import { ProfileSession } from './profile-session.js';
import { CompanionSpeaker } from './companion.js';
import { Feedback } from './feedback.js';
import { VoicePlayer, textHash } from './voice-player.js';
import { $, stopSpeaking, setStopSpeakingHandler } from './ui/dom.js';
import { LectureReader } from './lecture-voice.js';
import { createOverviewView } from './ui/overview-view.js';
import { createLessonView, promotionDialog } from './ui/lesson-view.js';
import { createPracticeView } from './ui/practice-view.js';
import { createOnlineView } from './ui/online-view.js';
import { createDrillView } from './ui/drill-view.js';
import { createStoryView } from './ui/story-view.js';
import { createProfileView } from './ui/profile-view.js';
import { createReviewRetryDialog } from './ui/review-retry-dialog.js';

let rawStorage;
try {
  rawStorage = window.localStorage;
} catch {
  rawStorage = null;
}
const searchParams = new URLSearchParams(window.location.search);
const linkedLesson = searchParams.get('lesson');
const prefersReducedMotion = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false;
const lessonCompanion = new CompanionSpeaker();
const practiceCompanion = new CompanionSpeaker();

// Mutable shared state: views read through `ctx.state` on every render so
// profile switches and rebinding stay visible without re-creating views.
const state = {
  rawStorage,
  storage: null,
  session: null,
  drill: null,
  story: null,
  practice: null,
  engine: null,
  feedback: null,
  voice: null,
  pwa: null,
  profileSession: null,
  switching: false,
  frozen: false,
};

// Shows the companion's current face and line. Called only from factual events.
// Appends one factual learning event to the local stream. Shared by the same
// state exits that announce companion lines; it never throws or blocks play.
function recordEvent(kind, fields = {}) {
  if (!state.storage) return false;
  return appendEvent(state.storage, { kind, t: Date.now(), ...fields });
}

function showCompanion(which, kind, facts, speakVoice = true) {
  const speaker = which === 'lesson' ? lessonCompanion : practiceCompanion;
  const reaction = speaker.react(kind, facts);
  if (!reaction) return;
  const prefix = which === 'lesson' ? '#lesson-companion' : '#practice-companion';
  $(prefix).dataset.mood = reaction.mood;
  $(prefix + '-face').src = `assets/companion/${reaction.mood}.webp`;
  $(prefix + '-line').textContent = reaction.line;
  // Selection bubbles get a soft tap; moves and outcomes have their own cues.
  if (kind === 'lesson-select' || kind === 'practice-select') state.feedback?.play('tap');
  // 豆豆开口时停掉正在播的讲义朗读，保证全站同时只有一条人声；
  // 但选中棋子的轻气泡在讲义播放中只亮文字、不插话（避免首次点棋子打断刚解锁的说明朗读）。
  const lectureSpeaking = Boolean(state.lecture?.speaking);
  const isSelectBubble = kind === 'lesson-select' || kind === 'practice-select';
  const voiceWillSpeak = Boolean(state.voice && speakVoice && state.voice.enabled && state.voice.unlocked);
  if (isSelectBubble && lectureSpeaking) return;
  if (voiceWillSpeak && lectureSpeaking) state.lecture.cancel();
  // 豆豆开口：事件即播、新事件打断旧语音、绝不阻塞操作。带数字亮点的输棋
  // 台词只读固定片段（前缀 + 夸奖），亮点数字显示在屏幕上不朗读。
  if (state.voice && speakVoice) {
    if (kind === 'practice-lose' && facts?.highlights?.length) {
      state.voice.say([textHash(text.companionSegments.prefix), textHash(text.companionSegments.praise)]);
    } else {
      state.voice.say(textHash(reaction.line));
    }
  }
}

const engine = new EngineClient(() => new Worker(new URL('./engine-worker.js', import.meta.url), { type: 'module' }), {
  stockfish: createStockfishWorker,
});
state.engine = engine;
// The practice page is the only page that loads Stockfish; start the handshake
// before the practice session restores a saved game so its first move can use it.
if (window.location.hash === '#practice') engine.warmup();

let feedbackDirty = false;

function flushBusiness() {
  let ok = true;
  if (state.session?.hasUnsavedChanges() && !state.session.flush()) ok = false;
  if (state.practice?.hasUnsavedChanges() && !state.practice.flush()) ok = false;
  if (views.online?.flushLocal && !views.online.flushLocal()) ok = false;
  if (feedbackDirty) {
    if (saveFeedbackPreferences(state.storage, state.feedback.prefs)) feedbackDirty = false;
    else ok = false;
  }
  return ok;
}

// Cancels transient interactions (drag, timers, speech, late analysis) before a
// profile switch, a binding loss or navigation away from a page.
function pauseTransient() {
  stopSpeaking();
  state.voice?.cancel();
  views.lesson?.cancelDrag();
  views.drill?.cancelDrag();
  views.story?.cancelDrag();
  views.practice?.cancelDrag();
  views.online?.cancelDrag();
  views.retryDialog?.cancelDrag();
  views.retryDialog?.close();
  views.online?.suspendLocal?.();
  views.lesson?.closePreview();
  views.practice?.cancelIdle();
  state.practice?.cancelAnalysis();
  state.practice?.suspend();
}

let pendingMistakeReview = null;

function noteLessonMistake(course) {
  if (!state.storage || !course) return;
  const current = loadMistakes(state.storage);
  const next = recordMistake(current, {
    source: 'lesson',
    lessonId: course.id,
    knowledge: course.knowledge[0],
    difficulty: lessonDifficulty(course),
  });
  saveMistakes(state.storage, next);
}

function noteLessonCleanPass(course) {
  if (!state.storage || !course) return;
  const current = loadMistakes(state.storage);
  const next = recordCleanPass(current, lessonMistakeId(course.id));
  saveMistakes(state.storage, next);
}

function startMistakeReview(entry) {
  pendingMistakeReview = entry;
  if (window.location.hash === '#drill') showPage();
  else window.location.hash = '#drill';
}

function isAnalysisInMistakes(item, side) {
  if (!state.storage || !item) return false;
  const input = analysisItemToMistakeInput(item, side);
  if (!input) return false;
  const id = gameMistakeId(input.fen, input.best);
  return loadMistakes(state.storage).some((entry) => entry && !entry.resolved && entry.id === id);
}

function addAnalysisToMistakes(item, side) {
  if (!state.storage || !item) return false;
  const input = analysisItemToMistakeInput(item, side);
  if (!input) return false;
  const current = loadMistakes(state.storage);
  return saveMistakes(state.storage, recordMistake(current, input));
}

function openReviewRetry(item, side, callbacks) {
  views.retryDialog?.open(item, side, callbacks);
}

function syncThemeToggle(appearance) {
  const btn = $('#theme-toggle');
  if (!btn) return;
  const isNight = appearance === 'night';
  btn.setAttribute('aria-pressed', String(isNight));
  const label = isNight ? text.appearance.toDay : text.appearance.toNight;
  btn.setAttribute('aria-label', label);
  btn.title = label;
  const icon = createIconSvg(isNight ? 'sun' : 'moon');
  btn.replaceChildren(...(icon ? [icon] : []));
}

function applyCorner() {
  if (!state.session || !state.storage) return;
  const records = lessons.map((course) => state.session.read(course));
  const resolved = resolveCornerPrefs(loadCornerPreferences(state.storage), records);
  document.documentElement.dataset.appearance = resolved.appearance;
  document.documentElement.dataset.boardTheme = resolved.boardTheme;
  const themeMeta = document.querySelector('meta[name="theme-color"]');
  if (themeMeta) themeMeta.setAttribute('content', resolved.appearance === 'night' ? '#0b1512' : '#173b32');
  syncThemeToggle(resolved.appearance);
  const accessoryDef = CORNER_ACCESSORIES.find((item) => item.id === resolved.companionAccessory);
  for (const badge of document.querySelectorAll('.companion-accessory')) {
    if (!accessoryDef?.icon) {
      badge.hidden = true;
      badge.replaceChildren();
      delete badge.dataset.accessory;
    } else {
      badge.hidden = false;
      badge.dataset.accessory = accessoryDef.id;
      const icon = createIconSvg(accessoryDef.icon);
      badge.replaceChildren(...(icon ? [icon] : []));
    }
  }
}

const views = {};
const ctx = {
  state,
  views,
  lessons,
  showCompanion,
  recordEvent,
  noteLessonMistake,
  noteLessonCleanPass,
  startMistakeReview,
  openReviewRetry,
  addAnalysisToMistakes,
  addAnalysisToMistake: addAnalysisToMistakes,
  isAnalysisInMistakes,
  hasAnalysisMistake: isAnalysisInMistakes,
  applyCorner,
  companion: { lesson: lessonCompanion, practice: practiceCompanion },
  flushBusiness,
  invalidateTransient: pauseTransient,
  pauseTransient,
};

const profileView = createProfileView(ctx);
ctx.profileView = profileView;

ensurePieceDefs();
const brandSeal = $('#brand-seal');
if (brandSeal) {
  const sealPiece = createPieceSvg('n', 'brass');
  if (sealPiece) brandSeal.replaceChildren(sealPiece);
}

function fillStaticText() {
  for (const element of document.querySelectorAll('[data-copy]')) {
    element.textContent = text.pages[element.dataset.copy];
  }
  $('#overview').textContent = text.pages.overview(lessons.length);
  $('#change-course').textContent = text.pages.catalog;
  $('#home-progress').setAttribute('aria-label', text.pages.growth);
  $('#promotion-title').textContent = text.promotionTitle;
  $('#promotion-cancel').textContent = text.button.cancel;
  $('#about-title').textContent = text.about.title;
  $('#about-stockfish').textContent = text.about.stockfish;
  $('#about-project').textContent = text.about.project;
  $('#about-stockfish-link').textContent = text.about.stockfishSource;
  $('#about-stockfishjs-link').textContent = text.about.stockfishJsSource;
  $('#about-copying').textContent = text.about.copying;
  $('#about-repo-link').textContent = text.about.projectRepo;
  $('#about-feedback-link').textContent = text.about.feedback;
  $('#pwa-update-text').textContent = text.pwa.updateReady;
  $('#pwa-update-apply').textContent = text.pwa.updateNow;
  $('#pwa-update-dismiss').textContent = text.pwa.updateLater;
  views.overview.fillText();
  views.lesson.fillText();
  views.drill.fillText();
  views.story.fillText();
  views.practice.fillText();
  views.online.fillText();
  views.retryDialog.fillText();
}

function initBusiness() {
  state.session = new LearningSession(state.storage);
  state.drill = new DrillSession(state.storage);
  state.story = new StorySession();
  if (linkedLesson) state.session.select(linkedLesson);
  if (linkedLesson === state.session.course.id && searchParams.has('retest')) {
    if (
      (isRetestDue(state.session.progress) || state.session.progress.checks.at(-1) === false) &&
      (state.session.phase !== 'check' || state.session.solved)
    ) {
      state.session.check();
    }
  }
  state.feedback = new Feedback({
    prefs: loadFeedbackPreferences(state.storage),
    reducedMotion: prefersReducedMotion,
    audioFactory: () => {
      const AudioContextClass = window.AudioContext || window.webkitAudioContext;
      return AudioContextClass ? new AudioContextClass() : null;
    },
    fetcher: (url) => fetch(url),
    onChange: (prefs) => {
      feedbackDirty = !saveFeedbackPreferences(state.storage, prefs);
      state.voice?.setEnabled(prefs.companionVoice);
      state.voice?.refreshVolume();
      state.lecture?.setAutoRead(prefs.autoRead);
      state.lecturePlayer?.refreshVolume();
    },
  });
  // 豆豆语音：与规则动画同一女童声线，事件即播。配音播放时压低音效 6 dB。
  state.voice = new VoicePlayer({
    baseUrl: 'assets/audio/companion/',
    audioFactory: (src) => new Audio(src),
    enabled: state.feedback.prefs.companionVoice,
    volume: () => state.feedback.voiceGainValue,
    onActive: (active) => state.feedback.duck(active),
  });
  fetch('assets/audio/companion/manifest.json')
    .then((response) => (response.ok ? response.json() : null))
    .then((manifest) => {
      if (manifest?.version === 1 && Array.isArray(manifest.clips)) {
        state.voice?.setClips(
          manifest.clips.map((clip) => ({ id: clip.textHash, file: clip.file, seconds: clip.seconds, group: 'all' })),
        );
      }
    })
    .catch(() => {});
  // 第三期：讲义朗读（同一女童声线）。自动朗读与豆豆语音共用配音音量；
  // 豆豆开口即停讲义，讲义开播即停豆豆。按关卡 group 懒加载预加载当前关片段。
  const lecturePlayer = new VoicePlayer({
    baseUrl: 'assets/audio/lecture/',
    audioFactory: (src) => new Audio(src),
    volume: () => state.feedback.voiceGainValue,
    onActive: (active) => {
      views.lesson?.syncSpeakButton?.();
      views.practice?.syncSpeakButton?.();
      if (active) state.voice?.cancel();
    },
  });
  state.lecturePlayer = lecturePlayer;
  state.lecture = new LectureReader({ player: lecturePlayer, autoRead: state.feedback.prefs.autoRead });
  setStopSpeakingHandler(() => state.lecture?.cancel());
  fetch('assets/audio/lecture/manifest.json')
    .then((response) => (response.ok ? response.json() : null))
    .then((manifest) => {
      if (manifest?.version === 1 && Array.isArray(manifest.clips)) state.lecture?.setClips(manifest.clips);
    })
    .catch(() => {});
  // Autoplay policy: decode the sound samples only after the first real gesture.
  // Before that (or on any failure) play() falls back to the synthesized tones.
  const unlockFeedback = () => {
    state.feedback?.unlock();
    state.voice?.unlock();
    state.lecture?.unlock();
  };
  window.addEventListener('pointerdown', unlockFeedback, { once: true });
  window.addEventListener('keydown', unlockFeedback, { once: true });
  if (window.location.hash === '#practice') engine.warmup();
  state.practice = new PracticeGame(state.storage, engine);
  state.practice.onChange = () => views.practice.onChange();

  views.overview = createOverviewView(ctx);
  views.lesson = createLessonView(ctx);
  views.drill = createDrillView(ctx);
  views.story = createStoryView(ctx);
  views.practice = createPracticeView(ctx);
  views.online = createOnlineView(ctx);
  views.retryDialog = createReviewRetryDialog(ctx);
  views.lesson.setInitialFocus(state.session.selected || 'a1');
  views.practice.resetFocus();
  views.overview.bindEvents();
  views.lesson.bindDrag();
  views.lesson.bindEvents();
  views.drill.bindDrag();
  views.drill.bindEvents();
  views.story.bindDrag();
  views.story.bindEvents();
  views.practice.bindDrag();
  views.practice.bindEvents();
  views.online.bindDrag();
  views.online.bindEvents();
  views.retryDialog.bindDrag();
  views.retryDialog.bindEvents();
  $('#promotion-cancel').addEventListener('click', () => promotionDialog.close());
  $('#pwa-update-apply').addEventListener('click', () => {
    if (state.switching) {
      $('#pwa-update-text').textContent = text.pwa.switchingWait;
      return;
    }
    if (views.online?.isBusy() && !window.confirm(text.pwa.confirmLeaveOnline)) return;
    flushBusiness();
    state.pwa?.applyUpdate();
  });
  $('#pwa-update-dismiss').addEventListener('click', () => state.pwa?.dismissUpdate());
  $('#theme-toggle')?.addEventListener('click', () => {
    if (!state.storage || !state.session || state.switching || state.frozen) return;
    const records = lessons.map((course) => state.session.read(course));
    const current = resolveCornerPrefs(loadCornerPreferences(state.storage), records);
    const nextAppearance = current.appearance === 'night' ? 'day' : 'night';
    saveCornerPreferences(state.storage, { ...current, appearance: nextAppearance });
    applyCorner();
    if (!$('#growth-view')?.hidden) views.overview?.render();
  });
  fillStaticText();
  applyCorner();
  if (state.pwa) {
    if (document.readyState === 'complete') state.pwa.start();
    else window.addEventListener('load', () => state.pwa?.start(), { once: true });
  }
}

function syncPwaUi() {
  const banner = $('#pwa-update-banner');
  if (banner && state.pwa) {
    banner.hidden = !(state.pwa.updateReady && !state.pwa.updateDismissed);
    if (!banner.hidden) $('#pwa-update-text').textContent = text.pwa.updateReady;
  }
  if (!$('#growth-view')?.hidden) views.overview?.renderOfflineCard?.();
  if (!$('#online-view')?.hidden) views.online?.syncOfflineNotice?.();
}

async function bootApp() {
  state.pwa = new PwaController({
    onChange: syncPwaUi,
    onReload: () => window.location.reload(),
  });
  profileView.fillProfileText();
  profileView.bindProfileEvents();
  let sessionStore;
  try {
    sessionStore = window.sessionStorage;
  } catch {
    sessionStore = null;
  }
  state.profileSession = new ProfileSession({
    rawStorage,
    sessionStore,
    locks: window.navigator?.locks ?? null,
    onCatalogChange: () => profileView.handleCatalogChange(),
    onBindingLost: (reason) => profileView.handleBindingLost(reason),
  });
  const info = await state.profileSession.start();
  profileView.noteSessionStart(info);
  profileView.bindGlobalProfileWatchers();
  if (info.state === 'gate') {
    $('#profile-chip').hidden = true;
    $('.main-nav').hidden = true;
    $('#profile-gate').hidden = false;
    document.title = `${text.profiles.gateTitle} · ${text.pages.brand}`;
    profileView.renderGate(info);
    return;
  }
  state.frozen = false;
  state.storage = info.storage;
  document.querySelector('main').inert = false;
  document.querySelector('.main-nav').inert = false;
  profileView.renderProfileChip();
  profileView.renderProfileBanner();
  initBusiness();
  showPage();
  window.addEventListener('hashchange', showPage);
  document.addEventListener('click', (event) => {
    if (activeView !== 'online' || !views.online?.isMatchActive?.()) return;
    const link = event.target?.closest?.('a[href]');
    if (!link) return;
    const href = link.getAttribute('href') || '';
    if (href.startsWith('#online') || href.startsWith('./#online')) return;
    if (!window.confirm(text.online.confirmLeave)) {
      event.preventDefault();
      event.stopPropagation();
    } else {
      confirmedOnlineLeave = true;
    }
  });
  window.addEventListener('beforeunload', (event) => {
    if (!views.online?.isMatchActive?.()) return;
    event.preventDefault();
    event.returnValue = '';
  });
}

let activeView = null;
let lastOnlineHash = '#online';
let confirmedOnlineLeave = false;
let revertingOnlineHash = false;

function showPage() {
  if (revertingOnlineHash) {
    revertingOnlineHash = false;
    return;
  }
  state.voice?.cancel();
  const [hash, hashQuery = ''] = window.location.hash.slice(1).split('?');
  const hashParams = new URLSearchParams(hashQuery);
  const familyMode = hash === 'online' && hashParams.get('mode') === 'family';
  const requestedRoom = hash === 'online' ? hashParams.get('room') : null;
  const requestedServer = hash === 'online' ? hashParams.get('server') : null;
  const requestedGrowthTab = hash === 'growth' ? hashParams.get('tab') : null;
  const requestedStory = hash === 'story' ? hashParams.get('id') : null;
  const catalog = ['courses', 'diagram', 'legal'].includes(hash);
  if (hash === 'diagram' || hash === 'legal') views.overview.setCatalogMode('list');
  if (requestedGrowthTab) views.overview.setGrowthTab(requestedGrowthTab);
  const lesson = lessons.some((course) => course.id === linkedLesson) || hash === 'board';
  const view = catalog
    ? 'catalog'
    : hash === 'growth'
      ? 'growth'
      : hash === 'profiles'
        ? 'profiles'
        : hash === 'practice'
          ? 'practice'
          : hash === 'online'
            ? 'online'
            : hash === 'drill'
              ? 'drill'
              : hash === 'story'
                ? 'story'
                : lesson
                  ? 'lesson'
                  : 'home';
  if (activeView === 'online' && view !== 'online' && views.online?.isMatchActive?.()) {
    const allowed = confirmedOnlineLeave || window.confirm(text.online.confirmLeave);
    confirmedOnlineLeave = false;
    if (!allowed) {
      revertingOnlineHash = true;
      window.location.hash = lastOnlineHash;
      return;
    }
  }
  confirmedOnlineLeave = false;
  if (view === 'online') lastOnlineHash = window.location.hash || '#online';
  $('#profile-gate').hidden = true;
  for (const name of ['home', 'catalog', 'growth', 'profiles', 'practice', 'online', 'lesson', 'drill', 'story']) {
    $('#' + name + '-view').hidden = name !== view;
  }
  const isCatalogChild = view === 'lesson' || view === 'drill' || view === 'story';
  for (const link of document.querySelectorAll('[data-nav]')) {
    if (link.dataset.nav === (isCatalogChild ? 'catalog' : view)) {
      link.setAttribute('aria-current', isCatalogChild ? 'location' : 'page');
    } else link.removeAttribute('aria-current');
  }
  if (view !== 'lesson') {
    views.lesson.cancelDrag();
    state.lecture?.onRoute({ onLesson: false });
  }
  if (view !== 'drill') views.drill.cancelDrag();
  if (view !== 'story') views.story.cancelDrag();
  if (view !== 'practice') {
    views.practice.cancelDrag();
    state.practice?.cancelAnalysis();
  }
  if (view !== 'online') views.online.onHide();
  if (view === 'practice') engine.warmup();
  else if (activeView === 'practice' || activeView === 'online') engine.terminate();
  activeView = view;
  if (view === 'practice') {
    views.practice.render();
  } else if (view === 'online') {
    views.online.render({ family: familyMode, room: requestedRoom, server: requestedServer });
  } else if (view === 'profiles') {
    stopSpeaking();
    views.practice.cancelIdle();
    profileView.renderProfilesView();
  } else {
    stopSpeaking();
    views.practice.cancelIdle();
    if (view === 'lesson') {
      lessonCompanion.reset();
      views.lesson.render();
      showCompanion('lesson', state.session.solved ? 'lesson-already-solved' : 'lesson-welcome');
      recordEvent('lesson-start', { lessonId: state.session.course.id, phase: state.session.phase });
    } else if (view === 'drill') {
      if (pendingMistakeReview) {
        const entry = pendingMistakeReview;
        pendingMistakeReview = null;
        views.drill.openMistake(entry);
      } else {
        views.drill.openDaily();
      }
    } else if (view === 'story') {
      views.story.open(requestedStory);
    } else {
      if (view === 'catalog') {
        views.overview.resetMapScroll();
        views.overview.render();
        views.story.renderShelf();
      } else {
        views.overview.render();
      }
    }
  }
  if (view === 'lesson') {
    // 先 onRoute 决定自动朗读：若即将自动朗读说明，豆豆开场白只显示不发声，避免叠声。
    const willAutoRead = Boolean(state.lecture?.autoRead && state.lecture?.player.unlocked);
    state.lecture?.onRoute({
      onLesson: true,
      courseId: state.session.course.id,
      instruction: state.session.instruction,
    });
    if (willAutoRead) state.voice?.cancel();
  }
  applyCorner();
  const title =
    view === 'lesson'
      ? state.session.course.title
      : view === 'story'
        ? state.story?.story?.title || text.stories.shelfHeading
        : text.pages[view];
  document.title = `${title} · ${text.pages.brand}`;
  if (hash === 'diagram' || hash === 'legal') document.getElementById(hash).scrollIntoView();
  else window.scrollTo({ top: 0 });
}

// Read-only pre-paint hint so reloading in night mode never flashes a white
// masthead while Web Locks resolves; applyCorner() re-syncs authoritatively.
(function preloadAppearance() {
  if (!rawStorage) return;
  try {
    const cat = JSON.parse(rawStorage.getItem('chess-kids-profiles-v1') || 'null');
    const activeId = typeof cat?.activeId === 'string' ? cat.activeId : 'legacy';
    const key =
      activeId === 'legacy' ? 'chess-kids-corner-v1' : `chess-kids-profile-v1:${activeId}:chess-kids-corner-v1`;
    const corner = JSON.parse(rawStorage.getItem(key) || 'null');
    if (corner?.appearance === 'night') {
      document.documentElement.dataset.appearance = 'night';
      document.querySelector('meta[name="theme-color"]')?.setAttribute('content', '#0b1512');
    }
  } catch {
    /* ignore pre-paint hint errors */
  }
})();

bootApp();
