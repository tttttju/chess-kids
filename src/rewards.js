// Daily tasks are derived entirely from today's local learning events; there
// is no reward state to save, claim, reset or lose. Pure logic, no DOM.
import { lessons } from './courses.js';
import { isMastered, isRetestDue, localDay, recommendLesson } from './progress.js';

const TASK_IDS = ['practice', 'check', 'game'];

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
