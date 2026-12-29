// Self-developed shallow search for the practice engine. It works on legal positions
// only (never on lesson diagrams) and imports chess.js by relative path so the same
// module runs inside the module worker, where the page's import map is not inherited.
import { Chess } from '../node_modules/chess.js/dist/esm/chess.js';

const VALUES = { p: 100, n: 320, b: 330, r: 500, q: 900, k: 0 };
const MATE = 100000;
const INFINITY = 1e9;
const ABORT = Symbol('search-abort');

// Piece-square tables from White's view, indexed [rank - 1][file] with rank 1 first.
const TABLES = {
  p: [
    [0, 0, 0, 0, 0, 0, 0, 0],
    [5, 10, 10, -20, -20, 10, 10, 5],
    [5, -5, -10, 0, 0, -10, -5, 5],
    [0, 0, 0, 20, 20, 0, 0, 0],
    [5, 5, 10, 25, 25, 10, 5, 5],
    [10, 10, 20, 30, 30, 20, 10, 10],
    [50, 50, 50, 50, 50, 50, 50, 50],
    [0, 0, 0, 0, 0, 0, 0, 0],
  ],
  n: [
    [-50, -40, -30, -30, -30, -30, -40, -50],
    [-40, -20, 0, 5, 5, 0, -20, -40],
    [-30, 5, 10, 15, 15, 10, 5, -30],
    [-30, 0, 15, 20, 20, 15, 0, -30],
    [-30, 5, 15, 20, 20, 15, 5, -30],
    [-30, 0, 10, 15, 15, 10, 0, -30],
    [-40, -20, 0, 0, 0, 0, -20, -40],
    [-50, -40, -30, -30, -30, -30, -40, -50],
  ],
  b: [
    [-20, -10, -10, -10, -10, -10, -10, -20],
    [-10, 0, 0, 0, 0, 0, 0, -10],
    [-10, 0, 5, 10, 10, 5, 0, -10],
    [-10, 5, 5, 10, 10, 5, 5, -10],
    [-10, 0, 10, 10, 10, 10, 0, -10],
    [-10, 10, 10, 10, 10, 10, 10, -10],
    [-10, 5, 0, 0, 0, 0, 5, -10],
    [-20, -10, -10, -10, -10, -10, -10, -20],
  ],
  r: [
    [0, 0, 0, 5, 5, 0, 0, 0],
    [-5, 0, 0, 0, 0, 0, 0, -5],
    [-5, 0, 0, 0, 0, 0, 0, -5],
    [-5, 0, 0, 0, 0, 0, 0, -5],
    [-5, 0, 0, 0, 0, 0, 0, -5],
    [-5, 0, 0, 0, 0, 0, 0, -5],
    [5, 10, 10, 10, 10, 10, 10, 5],
    [0, 0, 0, 0, 0, 0, 0, 0],
  ],
  q: [
    [-20, -10, -10, -5, -5, -10, -10, -20],
    [-10, 0, 5, 0, 0, 0, 0, -10],
    [-10, 5, 5, 5, 5, 5, 0, -10],
    [0, 0, 5, 5, 5, 5, 0, -5],
    [-5, 0, 5, 5, 5, 5, 0, -5],
    [-10, 0, 5, 5, 5, 5, 0, -10],
    [-10, 0, 0, 0, 0, 0, 0, -10],
    [-20, -10, -10, -5, -5, -10, -10, -20],
  ],
  k: [
    [20, 30, 10, 0, 0, 10, 30, 20],
    [20, 20, 0, 0, 0, 0, 20, 20],
    [-10, -20, -20, -20, -20, -20, -20, -10],
    [-20, -30, -30, -40, -40, -30, -30, -20],
    [-30, -40, -40, -50, -50, -40, -40, -30],
    [-30, -40, -40, -50, -50, -40, -40, -30],
    [-30, -40, -40, -50, -50, -40, -40, -30],
    [-30, -40, -40, -50, -50, -40, -40, -30],
  ],
};

// Score in centipawns from White's point of view.
export function evaluate(chess) {
  let score = 0;
  for (const row of chess.board()) {
    for (const piece of row) {
      if (!piece) continue;
      const file = piece.square.charCodeAt(0) - 97;
      const rank = Number(piece.square[1]) - 1;
      const table = TABLES[piece.type];
      const bonus = table[piece.color === 'w' ? rank : 7 - rank][file];
      const value = VALUES[piece.type] + bonus;
      score += piece.color === 'w' ? value : -value;
    }
  }
  return score;
}

const simple = (move) => ({ from: move.from, to: move.to, ...(move.promotion ? { promotion: move.promotion } : {}) });

const moveWeight = (move) =>
  (move.captured ? 10 * VALUES[move.captured] - VALUES[move.piece] : 0) + (move.promotion ? VALUES[move.promotion] : 0);

const ordered = (moves) => [...moves].sort((a, b) => moveWeight(b) - moveWeight(a));

function spend(budget) {
  budget.nodes++;
  if (budget.nodes > budget.limit) throw ABORT;
  if (budget.deadline !== Infinity && (budget.nodes & 63) === 0 && Date.now() > budget.deadline) throw ABORT;
}

function sideScore(chess) {
  return evaluate(chess) * (chess.turn() === 'w' ? 1 : -1);
}

function quiescence(chess, alpha, beta, qDepth, context) {
  spend(context.budget);
  const moves = chess.moves({ verbose: true });
  if (!moves.length) return chess.isCheck() ? -MATE + context.ply : 0;
  if (qDepth <= 0) return sideScore(chess);
  const inCheck = chess.isCheck();
  let best = inCheck ? -INFINITY : sideScore(chess);
  if (!inCheck) {
    if (best >= beta) return best;
    if (best > alpha) alpha = best;
  }
  const candidates = inCheck ? moves : moves.filter((move) => move.captured || move.promotion);
  for (const move of ordered(candidates)) {
    chess.move(simple(move));
    context.ply++;
    const score = -quiescence(chess, -beta, -alpha, qDepth - 1, context);
    context.ply--;
    chess.undo();
    if (score > best) best = score;
    if (best > alpha) alpha = best;
    if (alpha >= beta) break;
  }
  return best;
}

function negamax(chess, depth, alpha, beta, context) {
  spend(context.budget);
  const moves = chess.moves({ verbose: true });
  if (!moves.length) return chess.isCheck() ? -MATE + context.ply : 0;
  if (depth <= 0)
    return context.quiescence > 0 ? quiescence(chess, alpha, beta, context.quiescence, context) : sideScore(chess);
  let best = -INFINITY;
  for (const move of ordered(moves)) {
    chess.move(simple(move));
    context.ply++;
    const score = -negamax(chess, depth - 1, -beta, -alpha, context);
    context.ply--;
    chess.undo();
    if (score > best) best = score;
    if (best > alpha) alpha = best;
    if (alpha >= beta) break;
  }
  return best;
}

function terminalOf(chess) {
  if (chess.isCheckmate()) return 'checkmate';
  if (chess.isStalemate()) return 'stalemate';
  if (chess.isInsufficientMaterial()) return 'insufficient_material';
  if (chess.isDraw()) return 'draw';
  return null;
}

// Shared iterative-deepening root search. `chooseMove` keeps its fallback and
// randomized band; `analyzePosition` reports the last fully completed depth.
function searchRoot(fen, options = {}) {
  const { depth = 2, nodeLimit = 20000, timeLimitMs = 0, quiescence = 0 } = options;
  const chess = new Chess(fen);
  const root = chess.moves({ verbose: true });
  if (!root.length) {
    return { chess, root, scores: null, completedDepth: 0, aborted: false, nodes: 0, terminal: terminalOf(chess) };
  }
  const budget = {
    nodes: 0,
    limit: Math.max(nodeLimit, root.length + 8),
    deadline: timeLimitMs > 0 ? Date.now() + timeLimitMs : Infinity,
  };
  const context = { budget, quiescence, ply: 1 };
  let scores = null;
  let completedDepth = 0;
  let aborted = false;
  for (let level = 1; level <= depth; level++) {
    const current = [];
    try {
      for (const move of ordered(root)) {
        chess.move(simple(move));
        current.push({ move: simple(move), score: -negamax(chess, level - 1, -INFINITY, INFINITY, context) });
        chess.undo();
      }
    } catch (error) {
      if (error !== ABORT) throw error;
      aborted = true;
      break;
    }
    scores = current;
    completedDepth = level;
    if (Date.now() > budget.deadline) {
      aborted = level < depth;
      break;
    }
  }
  return {
    chess,
    root,
    scores,
    completedDepth,
    aborted: aborted || completedDepth < depth,
    nodes: budget.nodes,
    terminal: null,
  };
}

// Search every root move up to `depth` (iterative deepening) and choose one.
// `margin` keeps low levels inside a band around the best move; `weighted` picks by
// weight inside that band instead of always taking the very best move.
export function chooseMove(fen, options = {}) {
  const { margin = 0, weighted = false, random = Math.random, stats = null } = options;
  const result = searchRoot(fen, options);
  const { chess, root } = result;
  if (!root.length) return null;
  let scores = result.scores;
  if (!scores) {
    // The budget ran out before depth one finished; fall back to static evaluation.
    scores = root.map((move) => {
      chess.move(simple(move));
      const score = sideScore(chess);
      chess.undo();
      return { move: simple(move), score };
    });
  }
  const best = Math.max(...scores.map((item) => item.score));
  if (stats) {
    stats.nodes = result.nodes;
    stats.completedDepth = result.completedDepth;
    stats.aborted = result.aborted;
  }
  const pool = scores.filter((item) => item.score >= best - margin);
  if (!weighted || pool.length === 1) {
    const top = Math.max(...pool.map((item) => item.score));
    const tied = pool.filter((item) => item.score === top);
    const index = Math.min(tied.length - 1, Math.floor(random() * tied.length));
    return tied[index].move;
  }
  const floor = best - margin;
  const weights = pool.map((item) => Math.max(1, item.score - floor + 8));
  let roll = random() * weights.reduce((sum, weight) => sum + weight, 0);
  for (let index = 0; index < pool.length; index++) {
    roll -= weights[index];
    if (roll <= 0) return pool[index].move;
  }
  return pool.at(-1).move;
}

// A review-oriented analysis: deterministic best move, score for the side to move,
// completed depth and mate distance. The review profile was calibrated to finish
// depth two on typical midgame positions within the per-request budget.
export const REVIEW_ANALYSIS = { depth: 2, quiescence: 0, nodeLimit: 12000, timeLimitMs: 3200 };

export function analyzePosition(fen, options = {}) {
  const result = searchRoot(fen, { ...REVIEW_ANALYSIS, ...options });
  if (result.terminal) {
    return {
      bestMove: null,
      score: null,
      completedDepth: 0,
      nodes: result.nodes,
      aborted: false,
      failed: false,
      terminal: result.terminal,
    };
  }
  if (!result.scores || result.completedDepth === 0) {
    return {
      bestMove: null,
      score: null,
      completedDepth: 0,
      nodes: result.nodes,
      aborted: true,
      failed: true,
      terminal: null,
    };
  }
  let best = result.scores[0];
  for (const item of result.scores) {
    if (item.score > best.score) best = item;
  }
  const score = best.score;
  return {
    bestMove: best.move,
    score,
    completedDepth: result.completedDepth,
    nodes: result.nodes,
    aborted: result.aborted,
    failed: false,
    terminal: null,
    mateIn: score >= MATE - 1000 ? Math.max(1, Math.ceil((MATE - score) / 2)) : null,
    matedIn: score <= -MATE + 1000 ? Math.max(1, Math.ceil((MATE + score) / 2)) : null,
  };
}

// Difficulty presets used by the worker. `sprout` stays extra gentle (depth 1
// with wide weighted band) so brand-new learners can win their first full game.
// Levels 1–3 keep the calibrated self-developed search presets.
export const LEVELS = {
  sprout: { depth: 1, quiescence: 0, nodeLimit: 600, timeLimitMs: 400, margin: 220, weighted: true },
  1: { depth: 2, quiescence: 0, nodeLimit: 3000, timeLimitMs: 800, margin: 80, weighted: true },
  2: { depth: 2, quiescence: 1, nodeLimit: 6000, timeLimitMs: 1200, margin: 0, weighted: false },
  3: { depth: 3, quiescence: 0, nodeLimit: 20000, timeLimitMs: 2000, margin: 0, weighted: false },
};
