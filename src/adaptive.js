// Adaptive daily practice and mistakes notebook logic. Pure module: no DOM, no engine.
import { lessons, knowledge } from './courses.js';
import { lessonStatus, isRetestDue, localDay, lessonDifficulty, knowledgeMastery } from './progress.js';
import { TEMPLATES, generatePuzzle } from './puzzle-generator.js';
import { RulesGame } from './rules.js';
import { normalizeAnalysisGrade } from './storage.js';
import { textHash } from './voice-player.js';
import { text } from './text.js';

export const DAILY_DRILL_COUNT = 5;

const GAME_MISTAKE_KINDS = ['missed-mate', 'material-loss', 'position-loss'];
const AUTO_MISTAKE_PRIORITY = { 'missed-mate': 0, 'material-loss': 1, 'position-loss': 2 };

const simpleMove = (move) => ({
  from: move.from,
  to: move.to,
  ...(move.promotion ? { promotion: move.promotion } : {}),
});

export const lessonMistakeId = (lessonId) => `lesson:${lessonId}`;
export const generatedMistakeId = (template, seed) => `gen:${template}:${seed >>> 0}`;
export const gameMistakeId = (fen, best) =>
  `game:${textHash(String(fen || ''))}:${best?.from || ''}${best?.to || ''}${best?.promotion || ''}`;

export function knowledgeForAnalysisKind(kind) {
  if (kind === 'missed-mate') return 'checkmate';
  if (kind === 'material-loss') return 'capture-safety';
  return 'tactic-combo';
}

export function analysisItemToMistakeInput(item, side) {
  if (!item || typeof item !== 'object') return null;
  const grade = normalizeAnalysisGrade(item);
  if (grade === 'good' || item.kind === 'good-move') return null;
  const best = item.best || item.suggested;
  if (!item.fen || !item.played || !best) return null;
  let resolvedSide = side === 'w' || side === 'b' ? side : null;
  if (!resolvedSide) {
    try {
      resolvedSide = new RulesGame(item.fen).turn;
    } catch {
      return null;
    }
  }
  const kind = GAME_MISTAKE_KINDS.includes(item.kind) ? item.kind : 'position-loss';
  return {
    source: 'game',
    fen: item.fen,
    side: resolvedSide,
    played: simpleMove(item.played),
    best: simpleMove(best),
    kind,
    knowledge: knowledgeForAnalysisKind(kind),
    difficulty: kind === 'missed-mate' ? 2 : grade === 'blunder' ? 2 : 3,
  };
}

export function pickAutoMistakeFromAnalysis(analysis, side) {
  if (!Array.isArray(analysis) || !analysis.length) return null;
  const blunders = analysis
    .filter((item) => item && normalizeAnalysisGrade(item) === 'blunder' && item.kind !== 'good-move')
    .sort(
      (a, b) =>
        (AUTO_MISTAKE_PRIORITY[a.kind] ?? 9) - (AUTO_MISTAKE_PRIORITY[b.kind] ?? 9) ||
        (Number(b.loss) || 0) - (Number(a.loss) || 0),
    );
  for (const candidate of blunders) {
    const input = analysisItemToMistakeInput(candidate, side);
    if (input) return input;
  }
  return null;
}

export function generatedToCourse(puzzle) {
  return {
    id: puzzle.id,
    title: text.adaptive.templateTitles[puzzle.template] || puzzle.id,
    knowledge: puzzle.knowledge,
    mode: 'legal',
    piece: puzzle.piece,
    instruction: text.adaptive.templateInstructions[puzzle.template] || '',
    hints: text.adaptive.templateHints[puzzle.template] || [],
    practice: { fen: puzzle.fen, goal: puzzle.goal },
    check: { fen: puzzle.fen, goal: { ...puzzle.goal } },
  };
}

export function recordMistake(mistakes, item, day = localDay()) {
  const list = Array.isArray(mistakes) ? mistakes.slice() : [];
  if (!item || (item.source !== 'lesson' && item.source !== 'generated' && item.source !== 'game')) return list;
  let id;
  let updated;
  if (item.source === 'lesson') {
    id = lessonMistakeId(item.lessonId);
    const index = list.findIndex((entry) => entry && entry.id === id);
    const existing = index >= 0 ? list[index] : null;
    updated = {
      id,
      source: 'lesson',
      lessonId: item.lessonId,
      knowledge: item.knowledge,
      difficulty: item.difficulty || 1,
      wrongCount: (existing?.wrongCount || 0) + 1,
      streak: 0,
      lastSeenDay: day,
      dueDay: day + 1,
      resolved: false,
    };
    if (index >= 0) list[index] = updated;
    else list.push(updated);
    return list;
  }
  if (item.source === 'generated') {
    id = generatedMistakeId(item.template, item.seed);
    const index = list.findIndex((entry) => entry && entry.id === id);
    const existing = index >= 0 ? list[index] : null;
    updated = {
      id,
      source: 'generated',
      template: item.template,
      seed: item.seed >>> 0,
      knowledge: item.knowledge,
      difficulty: item.difficulty || 2,
      wrongCount: (existing?.wrongCount || 0) + 1,
      streak: 0,
      lastSeenDay: day,
      dueDay: day + 1,
      resolved: false,
    };
    if (index >= 0) list[index] = updated;
    else list.push(updated);
    return list;
  }
  const best = item.best || item.suggested;
  if (!item.fen || !item.side || !item.played || !best || !GAME_MISTAKE_KINDS.includes(item.kind)) return list;
  id = gameMistakeId(item.fen, best);
  const index = list.findIndex((entry) => entry && entry.id === id);
  const existing = index >= 0 ? list[index] : null;
  updated = {
    id,
    source: 'game',
    fen: item.fen,
    side: item.side,
    played: simpleMove(item.played),
    best: simpleMove(best),
    kind: item.kind,
    knowledge: item.knowledge || knowledgeForAnalysisKind(item.kind),
    difficulty: item.difficulty || 2,
    wrongCount: (existing?.wrongCount || 0) + 1,
    streak: 0,
    lastSeenDay: day,
    dueDay: day + 1,
    resolved: false,
  };
  if (index >= 0) list[index] = updated;
  else list.push(updated);
  return list;
}

export function recordCleanPass(mistakes, id, day = localDay()) {
  const list = Array.isArray(mistakes) ? mistakes.slice() : [];
  const index = list.findIndex((entry) => entry && entry.id === id && !entry.resolved);
  if (index < 0) return list;
  const entry = list[index];
  const streak = entry.streak + 1;
  const resolved = streak >= 2;
  list[index] = {
    ...entry,
    streak,
    resolved,
    lastSeenDay: day,
    dueDay: resolved ? day : day + 3,
  };
  return list;
}

export function activeMistakes(mistakes, day = localDay()) {
  const list = Array.isArray(mistakes) ? mistakes : [];
  return list
    .filter((entry) => entry && !entry.resolved)
    .slice()
    .sort((a, b) => {
      const aDue = a.dueDay <= day ? 0 : 1;
      const bDue = b.dueDay <= day ? 0 : 1;
      if (aDue !== bDue) return aDue - bDue;
      if (b.wrongCount !== a.wrongCount) return b.wrongCount - a.wrongCount;
      if (b.lastSeenDay !== a.lastSeenDay) return b.lastSeenDay - a.lastSeenDay;
      return a.id.localeCompare(b.id);
    });
}

export function materializeMistake(entry) {
  if (!entry) return null;
  if (entry.source === 'lesson') {
    const course = lessons.find((item) => item.id === entry.lessonId);
    if (!course) return null;
    return {
      id: entry.id,
      source: 'mistake',
      mistakeId: entry.id,
      mistakeSource: 'lesson',
      lessonId: course.id,
      title: course.title,
      knowledge: course.knowledge[0],
      difficulty: entry.difficulty,
      course,
      phase: 'check',
    };
  }
  if (entry.source === 'generated') {
    const puzzle = generatePuzzle(entry.template, entry.seed);
    if (!puzzle) return null;
    const course = generatedToCourse(puzzle);
    return {
      id: entry.id,
      source: 'mistake',
      mistakeId: entry.id,
      mistakeSource: 'generated',
      template: entry.template,
      seed: entry.seed >>> 0,
      title: course.title,
      knowledge: puzzle.knowledge[0],
      difficulty: puzzle.difficulty,
      course,
      phase: 'practice',
    };
  }
  if (entry.source === 'game') {
    if (!entry.fen || !entry.played || !entry.best) return null;
    return {
      id: entry.id,
      source: 'mistake',
      mistakeId: entry.id,
      mistakeSource: 'game',
      fen: entry.fen,
      side: entry.side,
      played: entry.played,
      best: entry.best,
      kind: entry.kind,
      title: text.adaptive.gameMistakeTitles[entry.kind] || text.adaptive.gameMistakeTitles['position-loss'],
      knowledge: entry.knowledge,
      difficulty: entry.difficulty,
      course: null,
      phase: 'practice',
    };
  }
  return null;
}

export function buildDailyDrill({
  records = [],
  mistakes = [],
  day = localDay(),
  count = DAILY_DRILL_COUNT,
  seedOffset = 0,
} = {}) {
  const mastery = knowledgeMastery(knowledge, lessons, records, mistakes, day);
  const byKnowledge = new Map(mastery.map((item) => [item.id, item]));
  const picked = [];
  const usedIds = new Set();
  const usedFens = new Set();

  // Slot group 1: up to 2 active mistakes (due ones prioritized).
  for (const entry of activeMistakes(mistakes, day)) {
    if (picked.length >= Math.min(2, count)) break;
    const item = materializeMistake(entry);
    if (!item || usedIds.has(item.id)) continue;
    const fen = item.fen || item.course?.[item.phase]?.fen;
    if (fen && usedFens.has(fen)) continue;
    usedIds.add(item.id);
    if (item.lessonId) usedIds.add(lessonMistakeId(item.lessonId));
    if (fen) usedFens.add(fen);
    picked.push(item);
  }

  // Slot group 2: up to 2 adaptive generated puzzles targeting weak knowledge points.
  const rotate = Math.abs(Math.trunc(day + seedOffset));
  const rankedTemplates = TEMPLATES.map((template, index) => {
    const info = byKnowledge.get(template.knowledge);
    const score = info?.score ?? 0;
    const target = info?.targetDifficulty ?? 1;
    const weakCount = info?.weakCount ?? 0;
    const rank = score + Math.abs(template.baseDifficulty - target) * 12 - weakCount * 15;
    return { template, rank, tie: (index + rotate) % TEMPLATES.length };
  }).sort((a, b) => a.rank - b.rank || a.tie - b.tie);

  const genTarget = Math.min(picked.length + 2, count);
  for (let slot = 0; slot < rankedTemplates.length && picked.length < genTarget; slot++) {
    const template = rankedTemplates[slot].template;
    const seed = (day * 97 + seedOffset * 13 + slot * 7 + 1) >>> 0;
    const puzzle = generatePuzzle(template.id, seed);
    if (!puzzle || usedFens.has(puzzle.fen)) continue;
    const mistakeId = generatedMistakeId(puzzle.template, puzzle.seed);
    if (usedIds.has(mistakeId)) continue;
    usedIds.add(mistakeId);
    usedFens.add(puzzle.fen);
    const course = generatedToCourse(puzzle);
    picked.push({
      id: puzzle.id,
      source: 'generated',
      mistakeId,
      mistakeSource: 'generated',
      template: puzzle.template,
      seed: puzzle.seed,
      title: course.title,
      knowledge: puzzle.knowledge[0],
      difficulty: puzzle.difficulty,
      course,
      phase: 'practice',
    });
  }

  // Slot group 3: fill remaining slots with highest-priority lessons.
  const rankedLessons = lessons
    .map((course, index) => {
      const record = records[index];
      const status = lessonStatus(record);
      const progress = record?.progress;
      const info = byKnowledge.get(course.knowledge[0]);
      const weakness = info ? 100 - info.score : 100;
      const failedLast = progress?.checks?.at(-1) === false ? 100 : 0;
      const retest = isRetestDue(progress, day) ? 80 : 0;
      const diffFit = lessonDifficulty(course) === (info?.targetDifficulty ?? 1) ? 15 : 0;
      const statusBoost = status === 'completed' ? 25 : status === 'practicing' ? 20 : status === 'new' ? 10 : 0;
      const priority = failedLast + retest + weakness * 0.6 + diffFit + statusBoost;
      return { course, status, priority, tie: (index + rotate) % lessons.length };
    })
    .filter(({ course }) => !usedIds.has(lessonMistakeId(course.id)))
    .sort((a, b) => b.priority - a.priority || a.tie - b.tie);

  for (const { course, status } of rankedLessons) {
    if (picked.length >= count) break;
    const phase = status === 'new' || status === 'practicing' ? 'practice' : 'check';
    const fen = course[phase]?.fen;
    if (fen && usedFens.has(fen)) continue;
    const mistakeId = lessonMistakeId(course.id);
    usedIds.add(mistakeId);
    if (fen) usedFens.add(fen);
    picked.push({
      id: `lesson-drill:${course.id}:${phase}`,
      source: 'lesson',
      mistakeId,
      mistakeSource: 'lesson',
      lessonId: course.id,
      title: course.title,
      knowledge: course.knowledge[0],
      difficulty: lessonDifficulty(course),
      course,
      phase,
    });
  }

  return picked;
}
