// Maps basic lessons to their matching chapter in rules-animation.html so
// learners can preview the rule without leaving the lesson page. Pure logic.
import { CH } from './rules-animation-courses.js';

const KNOWLEDGE_CHAPTER = {
  'board-basics': 0,
  turns: 0,
  'pawn-move': 1,
  'pawn-capture': 1,
  'rook-move': 2,
  'rook-capture': 2,
  'bishop-move': 3,
  'knight-move': 4,
  'queen-move': 5,
  'king-move': 6,
  castling: 7,
  promotion: 9,
  'escape-check': 10,
  'block-check': 10,
  checkmate: 10,
  stalemate: 10,
  draws: 11,
};

export function previewChapterFor(course) {
  if (!course) return null;
  let index = null;
  if (course.id?.includes('en-passant')) index = 8;
  else {
    const primary = course.knowledge?.[0];
    if (primary && Object.hasOwn(KNOWLEDGE_CHAPTER, primary)) index = KNOWLEDGE_CHAPTER[primary];
  }
  if (index === null || !CH[index]) return null;
  return {
    index,
    title: CH[index].title,
    motto: CH[index].motto,
    href: `rules-animation.html?chapter=${index}`,
    embedHref: `rules-animation.html?chapter=${index}&embed=1`,
  };
}
