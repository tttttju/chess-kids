// Practice completion and mastery are distinct. Only independent results (a hint-free,
// error-free practice or an independent check) are recorded; practice mistakes are free.
export function freshProgress() {
  return { hintLevel: 0, practiceDone: false, checks: [] };
}

export function requestHint(progress) {
  return { ...progress, hintLevel: Math.min(3, progress.hintLevel + 1) };
}

export function completeAttempt(progress, phase, errors) {
  if (phase === 'check')
    return { ...progress, practiceDone: true, checks: [...progress.checks, errors === 0].slice(-5) };
  const independent = progress.hintLevel === 0 && errors === 0;
  return {
    ...progress,
    practiceDone: true,
    checks: independent ? [...progress.checks, true].slice(-5) : progress.checks,
  };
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
export function recommendLesson(lessons, records) {
  const find = (predicate) => lessons.find((_, index) => predicate(records[index]));
  return (
    find((record) => record?.progress?.checks?.at(-1) === false) ||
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
