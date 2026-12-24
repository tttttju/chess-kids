// Candidate selection and three-tier score comparison for engine-assisted
// review (good / inaccuracy / blunder). Takes an injected `analyze(fen)` so
// Node tests never need a worker.
import { RulesGame, pieceValue } from './rules.js';
import { evaluate } from './engine-search.js';
import { findMate, isCapturedPieceDefended, losesMaterial } from './review.js';

export const REVIEW_GOOD_MAX_LOSS = 35;
export const REVIEW_INACCURACY_THRESHOLD = 120;
export const REVIEW_BLUNDER_THRESHOLD = 250;
export const REVIEW_THRESHOLD = REVIEW_BLUNDER_THRESHOLD;
export const REVIEW_MAX_GOOD = 1;
export const REVIEW_MAX_IMPROVE = 2;
export const REVIEW_MAX_ITEMS = 3;
export const REVIEW_MIN_DEPTH = 2;
export const INACCURACY_MIN_BEFORE_SCORE = -600;
export const GOOD_MIN_AFTER_SCORE = -150;

const STATIC_PROBLEM_CANDIDATE = 100;
const GOOD_STATIC_MAX_LOSS = 20;
const GOOD_STATIC_JUMP = 150;
const GRADE_PRIORITY = { blunder: 0, inaccuracy: 1, good: 2 };
const PRIORITY = { 'missed-mate': 0, 'material-loss': 1, 'position-loss': 2, 'good-move': 3 };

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

// Low-cost static check for skipping a safe free capture or favorable trade.
function missedFreeCapture(replay, played) {
  if (played.captured) return 0;
  let bestMissed = 0;
  for (const move of replay.allMoves()) {
    if (!move.captured) continue;
    const trial = replay.clone();
    const result = trial.move(move.from, move.to, move.promotion);
    if (!result || losesMaterial(trial.game, result)) continue;
    const capturedValue = pieceValue({ type: result.captured });
    const moverValue = pieceValue({ type: result.piece });
    if (!isCapturedPieceDefended(trial, result) || capturedValue > moverValue) {
      const gain = (!isCapturedPieceDefended(trial, result) ? capturedValue : capturedValue - moverValue) * 100;
      if (gain > bestMissed) bestMissed = gain;
    }
  }
  return bestMissed;
}

function collectCandidates(game, playerColor, facts) {
  const replay = new RulesGame(game.initialFen);
  const problemCandidates = [];
  const goodCandidates = [];
  const factKeys = new Set(facts.map((fact) => `${fact.fen}|${fact.from}|${fact.to}`));
  game.game.history({ verbose: true }).forEach((move, index) => {
    const playerMoving = replay.turn === playerColor;
    const fen = replay.fen;
    if (playerMoving) {
      const played = simple(move);
      const piece = replay.game.get(move.from);
      const legalCount = replay.allMoves().length;
      const wasInCheck = replay.inCheck;
      const missed = findMate(replay.game);
      const beforeScore = scoreFor(evaluate(replay.game), playerColor);
      const after = replay.clone();
      const afterMove = after.move(move.from, move.to, move.promotion);
      const hanging = afterMove ? losesMaterial(after.game, afterMove) : false;
      const afterScore = afterMove ? scoreFor(evaluate(after.game), playerColor) : beforeScore;
      const staticLoss = beforeScore - afterScore;
      const staticGain = afterScore - beforeScore;
      const base = {
        index,
        fen,
        afterFen: after.fen,
        played,
        pieceKey: piece ? `${piece.color}${piece.type}` : null,
      };
      if (!factKeys.has(`${fen}|${played.from}|${played.to}`)) {
        const isMatePlayed = Boolean(afterMove && after.game.isCheckmate());
        let isProblem = false;
        if (missed && !isMatePlayed) {
          problemCandidates.push({ ...base, kind: 'missed-mate', estimate: staticLoss });
          isProblem = true;
        } else if (hanging) {
          problemCandidates.push({ ...base, kind: 'material-loss', estimate: staticLoss });
          isProblem = true;
        } else if (!isMatePlayed) {
          const missedCap = missedFreeCapture(replay, move);
          if (staticLoss >= STATIC_PROBLEM_CANDIDATE || missedCap >= STATIC_PROBLEM_CANDIDATE) {
            problemCandidates.push({ ...base, kind: 'position-loss', estimate: Math.max(staticLoss, missedCap) });
            isProblem = true;
          }
        }
        if (!isProblem && legalCount >= 2 && staticLoss <= GOOD_STATIC_MAX_LOSS) {
          let goodWeight = 0;
          if (isMatePlayed) goodWeight = 5;
          else if (move.promotion) goodWeight = 4;
          else if (move.captured && staticGain >= 0) goodWeight = 3;
          else if (wasInCheck && !after.inCheck) goodWeight = 2;
          else if (after.inCheck && staticGain >= 0) goodWeight = 1;
          else if (staticGain >= GOOD_STATIC_JUMP) goodWeight = 1;
          if (goodWeight > 0) {
            goodCandidates.push({ ...base, kind: 'good-move', goodWeight, estimate: staticGain });
          }
        }
      }
    }
    replay.move(move.from, move.to, move.promotion);
  });

  const seenProblems = new Set();
  const dedupedProblems = problemCandidates
    .sort((a, b) => PRIORITY[a.kind] - PRIORITY[b.kind] || b.estimate - a.estimate)
    .filter((candidate) => {
      const key = `${candidate.fen}|${moveKey(candidate.played)}`;
      if (seenProblems.has(key)) return false;
      seenProblems.add(key);
      return true;
    });

  const problemIndices = new Set(dedupedProblems.map((candidate) => candidate.index));
  const seenGood = new Set();
  const dedupedGood = goodCandidates
    .filter((candidate) => !problemIndices.has(candidate.index))
    .sort((a, b) => b.goodWeight - a.goodWeight || b.estimate - a.estimate)
    .filter((candidate) => {
      const key = `${candidate.fen}|${moveKey(candidate.played)}`;
      if (seenGood.has(key)) return false;
      seenGood.add(key);
      return true;
    });

  return { problemCandidates: dedupedProblems, goodCandidates: dedupedGood };
}

function compareProblem(candidate, before, after, { blunderThreshold, inaccuracyThreshold, minDepth }) {
  if (!before || before.failed || before.terminal || !Number.isFinite(before.score)) return null;
  if (before.completedDepth < minDepth || !before.bestMove) return null;
  if (!legal(candidate.fen, before.bestMove) || !legal(candidate.fen, candidate.played)) return null;
  if (sameMove(before.bestMove, candidate.played)) return null;
  if (!after || after.failed || after.terminal || !Number.isFinite(after.score)) return null;
  if (after.completedDepth < minDepth) return null;

  const loss = before.score + after.score;
  let grade = null;
  if (candidate.kind === 'missed-mate' || loss >= blunderThreshold) grade = 'blunder';
  else if (loss >= inaccuracyThreshold && before.score >= INACCURACY_MIN_BEFORE_SCORE) grade = 'inaccuracy';
  if (!grade) return null;

  return {
    grade,
    kind: candidate.kind,
    fen: candidate.fen,
    played: candidate.played,
    suggested: simple(before.bestMove),
    loss: Math.max(0, Math.round(loss)),
    completedDepth: Math.min(before.completedDepth, after.completedDepth),
    pieceKey: candidate.pieceKey,
  };
}

function stripPieceKey(item) {
  const copy = { ...item };
  delete copy.pieceKey;
  return copy;
}

function combineResults(goodItems, problemItems, { max, maxGood, maxImprove }) {
  const goods = goodItems.slice(0, maxGood);
  const byPiece = new Map();
  for (const item of problemItems) {
    const key = item.pieceKey || `${item.fen}|${moveKey(item.played)}`;
    const previous = byPiece.get(key);
    if (!previous || item.loss > previous.loss) byPiece.set(key, item);
  }
  const improves = [...byPiece.values()]
    .sort(
      (a, b) =>
        GRADE_PRIORITY[a.grade] - GRADE_PRIORITY[b.grade] || PRIORITY[a.kind] - PRIORITY[b.kind] || b.loss - a.loss,
    )
    .slice(0, maxImprove);
  return [...goods, ...improves].slice(0, max).map(stripPieceKey);
}

export async function analyzeReview({
  game,
  playerColor,
  analyze,
  facts = [],
  isCurrent = () => true,
  threshold,
  blunderThreshold,
  inaccuracyThreshold,
  goodMaxLoss = REVIEW_GOOD_MAX_LOSS,
  max = REVIEW_MAX_ITEMS,
  maxGood = REVIEW_MAX_GOOD,
  maxImprove = REVIEW_MAX_IMPROVE,
  minDepth = REVIEW_MIN_DEPTH,
}) {
  if (typeof analyze !== 'function' || !game) return { analysis: [], cancelled: false, failed: 0 };
  if (!isCurrent()) return { analysis: [], cancelled: true, failed: 0 };

  let effectiveBlunder;
  let effectiveInaccuracy;
  if (blunderThreshold === undefined && inaccuracyThreshold === undefined && threshold !== undefined) {
    effectiveBlunder = threshold;
    effectiveInaccuracy = threshold;
  } else {
    effectiveBlunder = blunderThreshold ?? threshold ?? REVIEW_BLUNDER_THRESHOLD;
    effectiveInaccuracy = inaccuracyThreshold ?? REVIEW_INACCURACY_THRESHOLD;
  }

  const { problemCandidates, goodCandidates } = collectCandidates(game, playerColor, facts);
  const problemResults = [];
  const goodResults = [];
  let failed = 0;
  const finish = (cancelled) => ({
    analysis: combineResults(goodResults, problemResults, { max, maxGood, maxImprove }),
    cancelled,
    failed,
  });

  for (const candidate of problemCandidates.slice(0, Math.min(maxImprove, max))) {
    if (!isCurrent()) return finish(true);
    try {
      const before = await analyze(candidate.fen);
      if (!isCurrent()) return finish(true);
      const after = await analyze(candidate.afterFen);
      if (!isCurrent()) return finish(true);
      const item = compareProblem(candidate, before, after, {
        blunderThreshold: effectiveBlunder,
        inaccuracyThreshold: effectiveInaccuracy,
        minDepth,
      });
      if (item) problemResults.push(item);
    } catch {
      failed++;
    }
  }

  for (const candidate of goodCandidates.slice(0, Math.min(maxGood, max))) {
    if (!isCurrent()) return finish(true);
    try {
      const before = await analyze(candidate.fen);
      if (!isCurrent()) return finish(true);
      if (!before || before.failed || before.terminal || !Number.isFinite(before.score)) continue;
      if (before.completedDepth < minDepth || !before.bestMove) continue;
      if (!legal(candidate.fen, before.bestMove) || !legal(candidate.fen, candidate.played)) continue;
      if (before.score < GOOD_MIN_AFTER_SCORE) continue;
      if (sameMove(before.bestMove, candidate.played)) {
        goodResults.push({
          grade: 'good',
          kind: 'good-move',
          fen: candidate.fen,
          played: candidate.played,
          suggested: candidate.played,
          loss: 0,
          completedDepth: before.completedDepth,
          pieceKey: candidate.pieceKey,
        });
        continue;
      }
      const after = await analyze(candidate.afterFen);
      if (!isCurrent()) return finish(true);
      if (after?.terminal === 'checkmate') {
        goodResults.push({
          grade: 'good',
          kind: 'good-move',
          fen: candidate.fen,
          played: candidate.played,
          suggested: candidate.played,
          loss: 0,
          completedDepth: before.completedDepth,
          pieceKey: candidate.pieceKey,
        });
        continue;
      }
      if (!after || after.failed || after.terminal || !Number.isFinite(after.score)) continue;
      if (after.completedDepth < minDepth) continue;
      if (-after.score < GOOD_MIN_AFTER_SCORE) continue;
      const loss = Math.max(0, Math.round(before.score + after.score));
      if (loss > goodMaxLoss) continue;
      goodResults.push({
        grade: 'good',
        kind: 'good-move',
        fen: candidate.fen,
        played: candidate.played,
        suggested: simple(before.bestMove),
        loss,
        completedDepth: Math.min(before.completedDepth, after.completedDepth),
        pieceKey: candidate.pieceKey,
      });
    } catch {
      failed++;
    }
  }

  return finish(false);
}
