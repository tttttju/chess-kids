// Parent weekly report derived from the local learning event stream. Pure
// functions: no DOM and no chess rules. Every number is reproducible from the
// events in the rolling seven-day window; practice history only confirms the
// learner's side when an event stream starts in the middle of a game.
import { lessons } from './courses.js';
import { localDay } from './progress.js';

const WINDOW_DAYS = 7;
const LESSONS_BY_ID = new Map(lessons.map((course, index) => [course.id, { course, index }]));

const eventDay = (event) => localDay(new Date(event.t));
const inWindow = (dayNumber, today) => dayNumber <= today && dayNumber >= today - (WINDOW_DAYS - 1);

function matchHistoryGame(event, games, used) {
  for (const game of games) {
    if (!game || used.has(game)) continue;
    const endedAt = Date.parse(game.endedAt);
    if (!Number.isFinite(endedAt) || Math.abs(endedAt - event.t) > 5 * 60 * 1000) continue;
    if (game.result?.reason !== event.reason || game.result?.winner !== event.winner) continue;
    if (!Array.isArray(game.moves) || game.moves.length !== event.plies) continue;
    return game;
  }
  return null;
}

export function weeklyReport(events, records, games = [], day = localDay()) {
  // `records` is accepted for the shared report signature; error rankings come
  // straight from lesson-error events and keep their factual lesson ids.
  void records;
  const list = Array.isArray(events) ? events : [];
  const history = Array.isArray(games) ? games : [];
  const timed = list
    .filter((event) => event && typeof event.kind === 'string' && Number.isFinite(event.t))
    .map((event) => ({ event, day: eventDay(event) }));
  const windowEvents = timed.filter((item) => inWindow(item.day, day));

  const daysActive = Array.from({ length: WINDOW_DAYS }, (_, index) => {
    const dayNumber = day - (WINDOW_DAYS - 1) + index;
    return windowEvents.some((item) => item.day === dayNumber);
  });

  const starts = new Set();
  let checksPassed = 0;
  let checksTried = 0;
  let hintsUsed = 0;
  const errorsByLesson = new Map();
  for (const { event } of windowEvents) {
    if (event.kind === 'lesson-start') starts.add(event.lessonId);
    else if (event.kind === 'lesson-check-pass') {
      checksPassed++;
      checksTried++;
    } else if (event.kind === 'lesson-check-fail') checksTried++;
    else if (event.kind === 'lesson-hint') hintsUsed++;
    else if (event.kind === 'lesson-error' && LESSONS_BY_ID.has(event.lessonId)) {
      errorsByLesson.set(event.lessonId, (errorsByLesson.get(event.lessonId) || 0) + 1);
    }
  }

  // Pair each finished game with the most recent practice-start side, and let a
  // matching history record confirm the side when the stream was truncated.
  const ordered = [...timed].sort((a, b) => a.event.t - b.event.t);
  const usedGames = new Set();
  let currentSide = null;
  let finishedTotal = 0;
  let win = 0;
  let draw = 0;
  let lose = 0;
  let early = 0;
  for (const { event, day: dayNumber } of ordered) {
    if (event.kind === 'practice-start') {
      currentSide = event.side;
      continue;
    }
    if (event.kind !== 'practice-end' || !inWindow(dayNumber, day)) continue;
    finishedTotal++;
    const matched = matchHistoryGame(event, history, usedGames);
    if (matched) usedGames.add(matched);
    const side = matched?.settings?.side || currentSide;
    if (event.reason === 'early') early++;
    else if (event.winner === null) draw++;
    else if (side) {
      if (event.winner === side) win++;
      else lose++;
    } else if (event.winner === 'w') win++;
    else lose++;
  }

  const practiceAgain = [...errorsByLesson]
    .map(([lessonId, errors]) => {
      const entry = LESSONS_BY_ID.get(lessonId);
      return {
        lessonId,
        title: entry.course.title,
        errors,
        href: `?lesson=${encodeURIComponent(lessonId)}`,
        order: entry.index,
      };
    })
    .sort((a, b) => b.errors - a.errors || a.order - b.order)
    .slice(0, 3)
    .map((item) => ({ lessonId: item.lessonId, title: item.title, errors: item.errors, href: item.href }));

  return {
    empty: windowEvents.length === 0,
    daysActive,
    lessonsTouched: starts.size,
    checksPassed,
    checksTried,
    hintsUsed,
    gamesFinished: { total: finishedTotal, win, draw, lose, early },
    practiceAgain,
  };
}
