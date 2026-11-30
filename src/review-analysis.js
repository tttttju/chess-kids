// Candidate selection and score comparison for engine-assisted review. The module
// takes an injected `analyze(fen)` so Node tests never need a worker.
import { RulesGame } from './rules.js';
import { evaluate } from './engine-search.js';
import { findMate, losesMaterial } from './review.js';

export const REVIEW_THRESHOLD = 250;
export const REVIEW_MAX_ITEMS = 2;
export const REVIEW_MIN_DEPTH = 2;
const STATIC_CANDIDATE = 180;
const PRIORITY = { 'missed-mate': 0, 'material-loss': 1, 'position-loss': 2 };

const simple = (move) => ({
  from: move.from,
  to: move.to,
  ...(move.promotion ? { promotion: move.promotion } : {}),
});
const sameMove = (a, b) =>
  Boolean(a && b) && a.from === b.from && a.to === b.to && (a.promotion || undefined) === (b.promotion || undefined);
const moveKey = (move) => `${move.from}${move.to}${move.promotion || ''}`;
const scoreFor = (score, color) => (color === 'w' ? score : -score);

function legal(before, move) {
  if (!move) return false;
  const game = new RulesGame(before);
  return game
    .legalMoves(move.from)
    .some(
      (candidate) => candidate.to === move.to && (candidate.promotion || undefined) === (move.promotion || undefined),
    );
}

function collectCandidates(game, playerColor, facts) {
  const replay = new RulesGame(game.initialFen);
  const candidates = [];
  const factKeys = new Set(facts.map((fact) => `${fact.fen}|${fact.from}|${fact.to}`));
  game.game.history({ verbose: true }).forEach((move, index) => {
    const playerMoving = replay.turn === playerColor;
    const fen = replay.fen;
    if (playerMoving) {
      const played = simple(move);
      const piece = replay.game.get(move.from);
      const missed = findMate(replay.game);
      const after = replay.clone();
      const afterMove = after.move(move.from, move.to, move.promotion);
      const hanging = afterMove ? losesMaterial(after.game, afterMove) : false;
      const beforeScore = scoreFor(evaluate(replay.game), playerColor);
      const afterScore = afterMove ? scoreFor(evaluate(after.game), playerColor) : beforeScore;
      const staticLoss = beforeScore - afterScore;
      const base = {
        index,
        fen,
        afterFen: after.fen,
        played,
        pieceKey: piece ? `${piece.color}${piece.type}` : null,
      };
      if (!factKeys.has(`${fen}|${played.from}|${played.to}`)) {
        if (missed) {
          candidates.push({ ...base, kind: 'missed-mate', estimate: staticLoss });
        } else if (hanging) {
          candidates.push({ ...base, kind: 'material-loss', estimate: staticLoss });
        } else if (staticLoss >= STATIC_CANDIDATE) {
          candidates.push({ ...base, kind: 'position-loss', estimate: staticLoss });
        }
      }
    }
    replay.move(move.from, move.to, move.promotion);
  });
  const seen = new Set();
  return candidates
    .sort((a, b) => PRIORITY[a.kind] - PRIORITY[b.kind] || b.estimate - a.estimate)
    .filter((candidate) => {
      const key = `${candidate.fen}|${moveKey(candidate.played)}`;
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    });
}

function compare(candidate, before, after, { threshold, minDepth }) {
  if (!before || before.failed || before.terminal || !Number.isFinite(before.score)) return null;
  if (before.completedDepth < minDepth || !before.bestMove) return null;
  if (!legal(candidate.fen, before.bestMove) || !legal(candidate.fen, candidate.played)) return null;
  if (sameMove(before.bestMove, candidate.played)) return null;
  if (!after || after.failed || after.terminal || !Number.isFinite(after.score)) return null;
  if (after.completedDepth < minDepth) return null;

  const loss = before.score + after.score;
  if (candidate.kind !== 'missed-mate' && loss < threshold) return null;

  return {
    kind: candidate.kind,
    fen: candidate.fen,
    played: candidate.played,
    suggested: simple(before.bestMove),
    loss: Math.max(0, Math.round(loss)),
    completedDepth: Math.min(before.completedDepth, after.completedDepth),
    pieceKey: candidate.pieceKey,
  };
}

function dedupe(items, max = REVIEW_MAX_ITEMS) {
  const byPiece = new Map();
  for (const item of items) {
    const key = item.pieceKey || `${item.fen}|${moveKey(item.played)}`;
    const previous = byPiece.get(key);
    if (!previous || item.loss > previous.loss) byPiece.set(key, item);
  }
  return [...byPiece.values()]
    .sort((a, b) => PRIORITY[a.kind] - PRIORITY[b.kind] || b.loss - a.loss)
    .slice(0, max)
    .map((item) => {
      const copy = { ...item };
      delete copy.pieceKey;
      return copy;
    });
}

export async function analyzeReview({
  game,
  playerColor,
  analyze,
  facts = [],
  isCurrent = () => true,
  threshold = REVIEW_THRESHOLD,
  max = REVIEW_MAX_ITEMS,
  minDepth = REVIEW_MIN_DEPTH,
}) {
  if (typeof analyze !== 'function' || !game) return { analysis: [], cancelled: false, failed: 0 };
  if (!isCurrent()) return { analysis: [], cancelled: true, failed: 0 };
  const results = [];
  let failed = 0;
  for (const candidate of collectCandidates(game, playerColor, facts).slice(0, max)) {
    if (!isCurrent()) return { analysis: dedupe(results, max), cancelled: true, failed };
    try {
      const before = await analyze(candidate.fen);
      if (!isCurrent()) return { analysis: dedupe(results, max), cancelled: true, failed };
      const after = await analyze(candidate.afterFen);
      if (!isCurrent()) return { analysis: dedupe(results, max), cancelled: true, failed };
      const item = compare(candidate, before, after, { threshold, minDepth });
      if (item) results.push(item);
    } catch {
      failed++;
    }
  }
  return { analysis: dedupe(results, max), cancelled: false, failed };
}
