// Adventure map model: groups lessons into the six regions of the miniature
// kingdom and attaches the same status the catalog list uses. No chess rules, no DOM.
import { lessonStatus, recommendLesson, isRetestDue, localDay } from './progress.js';
import { text } from './text.js';

// Ordered from the starting meadow (bottom of the map) to the castle (top).
// A lesson belongs to the region of its first knowledge point.
export const REGIONS = [
  { id: 'meadow', knowledge: ['board-basics', 'turns'] },
  { id: 'village', knowledge: ['rook-move', 'rook-capture', 'capture-safety'] },
  { id: 'pasture', knowledge: ['knight-move', 'escape-check', 'block-check'] },
  { id: 'mountain', knowledge: ['bishop-move', 'queen-move', 'king-move', 'checkmate', 'stalemate'] },
  { id: 'garden', knowledge: ['pawn-move', 'pawn-capture', 'promotion'] },
  { id: 'castle', knowledge: ['castling', 'draws'] },
  { id: 'workshop', knowledge: ['tactic-fork', 'tactic-pin', 'tactic-skewer', 'tactic-combo'] },
  { id: 'tower', knowledge: ['endgame-mate', 'endgame-promotion'] },
  { id: 'camp', knowledge: ['opening-center', 'opening-develop', 'opening-safety', 'notation'] },
];

export function regionFor(course) {
  const primary = course?.knowledge?.[0];
  return REGIONS.find((region) => region.knowledge.includes(primary)) || REGIONS.at(-1);
}

// Stations keep course order inside each region. `isNext` matches recommendLesson.
export function buildMap(lessons, records, day = localDay()) {
  const recommended = recommendLesson(lessons, records, day);
  const stations = lessons.map((course, index) => {
    const record = records[index];
    const due = isRetestDue(record?.progress, day);
    return {
      id: course.id,
      index,
      title: course.title,
      piece: course.piece,
      status: lessonStatus(record),
      due,
      isNext: recommended?.id === course.id,
      href: `?lesson=${encodeURIComponent(course.id)}${due ? '&retest=1' : ''}`,
    };
  });
  const regions = REGIONS.map((region) => {
    const items = stations.filter((_, index) => regionFor(lessons[index]).id === region.id);
    const done = items.filter((item) => item.status === 'completed' || item.status === 'mastered').length;
    return { id: region.id, title: text.map.regions[region.id], items, done, total: items.length };
  });
  return { regions, stations, next: stations.find((station) => station.isNext) || null };
}
