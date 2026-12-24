// Daily tasks, piece codex, growth badges and My Corner unlock rules.
// Derived purely from local learning records and facts; no DOM, no chess rules.
import { lessons } from './courses.js';
import { isMastered, isRetestDue, lessonStatus, localDay, recommendLesson } from './progress.js';
import { regionFor } from './map.js';

const TASK_IDS = ['practice', 'check', 'game'];

const RULES_REGION_IDS = new Set(['meadow', 'village', 'pasture', 'mountain', 'garden', 'castle']);
const OPENING_KNOWLEDGE_IDS = new Set(['opening-center', 'opening-develop', 'opening-safety']);

export const PIECE_GUIDE = Object.freeze([
  Object.freeze({
    id: 'r',
    piece: 'r',
    knowledge: Object.freeze(['rook-move', 'rook-capture']),
    guideLesson: 'rook-vertical',
  }),
  Object.freeze({
    id: 'b',
    piece: 'b',
    knowledge: Object.freeze(['bishop-move']),
    guideLesson: 'bishop-diagonal',
  }),
  Object.freeze({
    id: 'n',
    piece: 'n',
    knowledge: Object.freeze(['knight-move']),
    guideLesson: 'knight-jump',
  }),
  Object.freeze({
    id: 'q',
    piece: 'q',
    knowledge: Object.freeze(['queen-move']),
    guideLesson: 'queen-movement',
  }),
  Object.freeze({
    id: 'k',
    piece: 'k',
    knowledge: Object.freeze(['king-move', 'castling']),
    guideLesson: 'king-step',
  }),
  Object.freeze({
    id: 'p',
    piece: 'p',
    knowledge: Object.freeze(['pawn-move', 'pawn-capture', 'promotion']),
    guideLesson: 'pawn-forward',
  }),
]);

export const BADGE_DEFS = Object.freeze([
  Object.freeze({ id: 'first-step', icon: 'flag' }),
  Object.freeze({ id: 'piece-collector', icon: 'book' }),
  Object.freeze({ id: 'independent-spark', icon: 'star' }),
  Object.freeze({ id: 'rules-graduate', icon: 'crown' }),
  Object.freeze({ id: 'tactics-eye', icon: 'piece:n' }),
  Object.freeze({ id: 'endgame-finisher', icon: 'piece:r' }),
  Object.freeze({ id: 'opening-planner', icon: 'piece:b' }),
  Object.freeze({ id: 'notation-reader', icon: 'list' }),
  Object.freeze({ id: 'mistake-graduate', icon: 'check' }),
  Object.freeze({ id: 'first-game', icon: 'play' }),
  Object.freeze({ id: 'checkmate-artist', icon: 'piece:q' }),
  Object.freeze({ id: 'calm-defender', icon: 'piece:k' }),
]);

export const CORNER_APPEARANCES = Object.freeze(['day', 'night']);

export const CORNER_THEMES = Object.freeze([
  Object.freeze({ id: 'classic', needCompleted: 0 }),
  Object.freeze({ id: 'meadow', needCompleted: 1 }),
  Object.freeze({ id: 'walnut', needCompleted: 5 }),
  Object.freeze({ id: 'theater', needCompleted: 10 }),
  Object.freeze({ id: 'slate', needCompleted: 15 }),
]);

export const CORNER_ACCESSORIES = Object.freeze([
  Object.freeze({ id: 'none', icon: null, needMastered: 0 }),
  Object.freeze({ id: 'scarf', icon: 'ribbon', needMastered: 3 }),
  Object.freeze({ id: 'loupe', icon: 'loupe', needMastered: 10 }),
  Object.freeze({ id: 'crown', icon: 'crown', needMastered: 25 }),
  Object.freeze({ id: 'compass', icon: 'compass', needMastered: 45 }),
]);

const isDoneStatus = (status) => status === 'completed' || status === 'mastered';

function lessonStatuses(records) {
  const list = Array.isArray(records) ? records : [];
  return lessons.map((course, index) => ({
    course,
    status: lessonStatus(list[index]),
  }));
}

export function dailyTasks(events, records, day = localDay()) {
  const list = Array.isArray(events) ? events : [];
  const todayKinds = new Set(
    list
      .filter((event) => event && Number.isFinite(event.t) && localDay(new Date(event.t)) === day)
      .map((event) => event.kind),
  );
  const drillDone = todayKinds.has('daily-drill-complete');
  const done = {
    practice: todayKinds.has('lesson-practice-pass') || drillDone,
    check: todayKinds.has('lesson-check-pass'),
    game: todayKinds.has('practice-end'),
  };

  const recordList = Array.isArray(records) ? records : [];
  const recommended = recommendLesson(lessons, recordList, day);
  const allMastered =
    recordList.length >= lessons.length && lessons.every((_, index) => isMastered(recordList[index]?.progress));
  const lesson = recommended || lessons[0];
  const lessonIndex = lessons.indexOf(lesson);
  const progress = recordList[lessonIndex]?.progress;
  const retest = isRetestDue(progress, day) || progress?.checks?.at(-1) === false;
  const lessonHref = `?lesson=${encodeURIComponent(lesson.id)}`;

  const tasks = TASK_IDS.map((id) => {
    if (id === 'game') return { id, done: done.game, href: './#practice' };
    const href = id === 'check' && retest ? `${lessonHref}&retest=1` : lessonHref;
    return {
      id,
      done: done[id],
      lessonId: lesson.id,
      href,
      ...(id === 'practice' ? { review: allMastered } : {}),
    };
  });

  return {
    day,
    allMastered,
    allDone: tasks.every((task) => task.done),
    drillDone,
    tasks,
  };
}

export function pieceGuideStatus(records) {
  const items = lessonStatuses(records);
  return PIECE_GUIDE.map((entry) => {
    const knowledgeSet = new Set(entry.knowledge);
    const matching = items.filter(({ course }) => course.knowledge.some((id) => knowledgeSet.has(id)));
    const doneCount = matching.filter(({ status }) => isDoneStatus(status)).length;
    const masteredCount = matching.filter(({ status }) => status === 'mastered').length;
    const total = matching.length;
    const status = masteredCount === total && total > 0 ? 'mastered' : doneCount > 0 ? 'collected' : 'locked';
    const firstUnmastered = matching.find(({ status: itemStatus }) => itemStatus !== 'mastered');
    return {
      id: entry.id,
      piece: entry.piece,
      status,
      doneCount,
      masteredCount,
      total,
      guideLesson: entry.guideLesson,
      reviewLessonId: firstUnmastered ? firstUnmastered.course.id : entry.guideLesson,
    };
  });
}

export function evaluateBadges({ records = [], history = [], mistakes = [], events = [] } = {}) {
  const items = lessonStatuses(records);
  const codex = pieceGuideStatus(records);
  const historyGames = Array.isArray(history) ? history : Array.isArray(history?.games) ? history.games : [];
  const mistakeList = Array.isArray(mistakes) ? mistakes : [];
  const eventList = Array.isArray(events) ? events : [];

  const doneCount = items.filter(({ status }) => isDoneStatus(status)).length;
  const masteredCount = items.filter(({ status }) => status === 'mastered').length;
  const rulesItems = items.filter(({ course }) => RULES_REGION_IDS.has(regionFor(course).id));
  const workshopMastered = items.filter(
    ({ course, status }) => regionFor(course).id === 'workshop' && status === 'mastered',
  ).length;
  const towerMastered = items.filter(
    ({ course, status }) => regionFor(course).id === 'tower' && status === 'mastered',
  ).length;
  const openingMastered = items.filter(
    ({ course, status }) => OPENING_KNOWLEDGE_IDS.has(course.knowledge?.[0]) && status === 'mastered',
  ).length;
  const notationItems = items.filter(({ course }) => course.knowledge.includes('notation'));
  const checkResponses = historyGames.reduce((sum, game) => {
    const list = Array.isArray(game?.highlights) ? game.highlights : [];
    const entry = list.find((item) => item?.kind === 'responded-check');
    return sum + (entry && Number.isInteger(entry.count) && entry.count > 0 ? entry.count : 0);
  }, 0);

  const earnedMap = {
    'first-step': doneCount >= 1,
    'piece-collector': codex.every((entry) => entry.status !== 'locked'),
    'independent-spark': masteredCount >= 5,
    'rules-graduate': rulesItems.length > 0 && rulesItems.every(({ status }) => isDoneStatus(status)),
    'tactics-eye': workshopMastered >= 3,
    'endgame-finisher': towerMastered >= 2,
    'opening-planner': openingMastered >= 2,
    'notation-reader': notationItems.length > 0 && notationItems.every(({ status }) => status === 'mastered'),
    'mistake-graduate': mistakeList.some((entry) => entry && entry.resolved === true),
    'first-game':
      historyGames.some((game) => game?.result?.reason && game.result.reason !== 'early') ||
      eventList.some((event) => event?.kind === 'practice-end' && event.reason && event.reason !== 'early'),
    'checkmate-artist': historyGames.some(
      (game) => game?.result?.reason === 'checkmate' && game.result.winner === game.settings?.side,
    ),
    'calm-defender': checkResponses >= 3,
  };

  const badges = BADGE_DEFS.map((def) => ({
    id: def.id,
    icon: def.icon,
    earned: Boolean(earnedMap[def.id]),
  }));
  return {
    earnedCount: badges.filter((badge) => badge.earned).length,
    total: badges.length,
    badges,
  };
}

export function cornerCatalog(records) {
  const items = lessonStatuses(records);
  const completedCount = items.filter(({ status }) => isDoneStatus(status)).length;
  const masteredCount = items.filter(({ status }) => status === 'mastered').length;
  return {
    completedCount,
    masteredCount,
    themes: CORNER_THEMES.map((theme) => ({
      ...theme,
      unlocked: completedCount >= theme.needCompleted,
    })),
    accessories: CORNER_ACCESSORIES.map((item) => ({
      ...item,
      unlocked: masteredCount >= item.needMastered,
    })),
  };
}

export function resolveCornerPrefs(prefs, records) {
  const catalog = cornerCatalog(records);
  const appearance = CORNER_APPEARANCES.includes(prefs?.appearance) ? prefs.appearance : 'day';
  const theme = catalog.themes.find((item) => item.id === prefs?.boardTheme && item.unlocked);
  const accessory = catalog.accessories.find((item) => item.id === prefs?.companionAccessory && item.unlocked);
  return {
    appearance,
    boardTheme: theme ? theme.id : 'classic',
    companionAccessory: accessory ? accessory.id : 'none',
  };
}
