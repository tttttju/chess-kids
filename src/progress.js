// Practice completion and mastery are distinct. Only independent results (a hint-free,
// error-free practice or an independent check) are recorded; practice mistakes are free.
export function freshProgress() {
  return { hintLevel: 0, practiceDone: false, checks: [] };
}

export function requestHint(progress) {
  return { ...progress, hintLevel: Math.min(3, progress.hintLevel + 1) };
}

// A calendar-day number keeps local midnight boundaries independent of DST.
export function localDay(date = new Date()) {
  return Date.UTC(date.getFullYear(), date.getMonth(), date.getDate()) / 86400000;
}

export function isRetestDue(progress, day = localDay()) {
  return isMastered(progress) && Number.isInteger(progress.dueDay) && progress.dueDay <= day;
}

export function completeAttempt(progress, phase, errors, day = localDay()) {
  const passed = errors === 0;
  if (phase !== 'check' && (!passed || progress.hintLevel > 0)) return { ...progress, practiceDone: true };
  const result = {
    ...progress,
    practiceDone: true,
    checks: [...progress.checks, passed].slice(-5),
    lastResultDay: day,
  };
  if (!passed) return { ...result, interval: 0, dueDay: null };
  if (!progress.interval || (phase === 'check' && isRetestDue(progress, day))) {
    const interval = progress.interval === 1 ? 3 : progress.interval ? 7 : 1;
    return { ...result, interval, dueDay: day + interval };
  }
  return result;
}

// Mastered after any pass, until the two most recent independent results both fail.
export function isMastered(progress) {
  const checks = progress?.checks || [];
  return checks.includes(true) && !(checks.length >= 2 && checks.at(-1) === false && checks.at(-2) === false);
}

// A demonstration stays on record across restarts until the lesson is mastered.
export function restartProgress(progress) {
  return { ...progress, hintLevel: isMastered(progress) ? 0 : progress.hintLevel };
}

export function lessonStatus(record) {
  const progress = record?.progress;
  if (isMastered(progress)) return 'mastered';
  if (progress?.practiceDone) return 'completed';
  if (record?.started || record?.phase === 'check' || progress?.hintLevel > 0) return 'practicing';
  return 'new';
}

export function summarizeLessons(records) {
  const counts = { new: 0, practicing: 0, completed: 0, mastered: 0 };
  for (const record of records) counts[lessonStatus(record)]++;
  return counts;
}

// Recently failed independent result, then completed but not mastered, then in
// progress, then the first lesson not yet started.
export function recommendLesson(lessons, records, day = localDay()) {
  const find = (predicate) => lessons.find((_, index) => predicate(records[index]));
  const due = records
    .filter((record) => isRetestDue(record?.progress, day))
    .sort((a, b) => a.progress.dueDay - b.progress.dueDay)[0];
  return (
    find((record) => record?.progress?.checks?.at(-1) === false) ||
    (due && lessons[records.indexOf(due)]) ||
    find((record) => lessonStatus(record) === 'completed') ||
    find((record) => lessonStatus(record) === 'practicing') ||
    find((record) => lessonStatus(record) === 'new') ||
    null
  );
}

// A knowledge point is mastered when every lesson teaching it is mastered.
export function knowledgeStatus(points, lessons, records) {
  return points.map((point) => {
    const statuses = lessons.flatMap((lesson, index) =>
      lesson.knowledge.includes(point.id) ? [lessonStatus(records[index])] : [],
    );
    const status =
      statuses.length && statuses.every((item) => item === 'mastered')
        ? 'mastered'
        : statuses.every((item) => item === 'new')
          ? 'new'
          : 'practicing';
    return { ...point, status };
  });
}

// Coarse difficulty estimate (1..3) derived from mode, goal type and scripted length.
export function lessonDifficulty(course) {
  if (!course || course.mode === 'diagram') return 1;
  const goalType = course.practice?.goal?.type;
  const scriptLen = course.practice?.script?.length || 0;
  if (goalType === 'endgame-win' || scriptLen >= 2) return 3;
  if (['tactic', 'principle', 'notation'].includes(goalType) || scriptLen === 1) return 2;
  return 1;
}

const STATUS_SCORE = { new: 0, practicing: 25, completed: 55, mastered: 90 };

// Per-knowledge mastery score (0..100), target difficulty (1..3) and review pressure.
// Pure logic used by adaptive daily practice; keeps 1/3/7-day retest intervals intact.
export function knowledgeMastery(points, lessons, records, mistakes = [], day = localDay()) {
  const base = knowledgeStatus(points, lessons, records);
  const mistakeList = Array.isArray(mistakes) ? mistakes : [];
  return base.map((point) => {
    const entries = lessons.flatMap((lesson, index) =>
      lesson.knowledge.includes(point.id) ? [{ lesson, record: records[index] }] : [],
    );
    const baseScore = entries.length
      ? entries.reduce((sum, { record }) => sum + (STATUS_SCORE[lessonStatus(record)] ?? 0), 0) / entries.length
      : 0;
    const recentFailures = entries.filter(({ record }) => record?.progress?.checks?.at(-1) === false).length;
    const cleanBonus =
      entries.length && entries.every(({ record }) => record?.progress?.checks?.at(-1) === true) ? 10 : 0;
    const unresolved = mistakeList.filter((item) => item && !item.resolved && item.knowledge === point.id);
    const weakCount = unresolved.length;
    const dueMistakes = unresolved.filter((item) => Number.isInteger(item.dueDay) && item.dueDay <= day).length;
    const dueRetests = entries.filter(({ record }) => isRetestDue(record?.progress, day)).length;
    const score = Math.max(0, Math.min(100, Math.round(baseScore + cleanBonus - recentFailures * 20 - weakCount * 10)));
    const targetDifficulty = score < 45 ? 1 : score < 80 ? 2 : 3;
    return { ...point, score, targetDifficulty, weakCount, dueCount: dueMistakes + dueRetests };
  });
}
