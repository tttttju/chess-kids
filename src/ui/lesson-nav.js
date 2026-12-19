// Lesson links and retest helpers shared by the overview and lesson views.
import { isRetestDue } from '../progress.js';

export const lessonHref = (course) => `?lesson=${encodeURIComponent(course.id)}`;

export function selectCourse(course) {
  window.location.assign(lessonHref(course));
}

export function needsRetest(record) {
  return isRetestDue(record.progress) || record.progress.checks.at(-1) === false;
}
