// Deterministic, solver-verified puzzle generator built on top of RulesGame and
// the lesson solver. Pure logic: no DOM, no engine, fixed seeds are reproducible.
import { RulesGame } from './rules.js';
import { createBoard, solve, attempt, replay, goalMet } from './lesson.js';

const FILES = 'abcdefgh';
const RANKS = '12345678';
const KNIGHT_OFFSETS = [
  [1, 2],
  [2, 1],
  [2, -1],
  [1, -2],
  [-1, -2],
  [-2, -1],
  [-2, 1],
  [-1, 2],
];

const toSquare = (f, r) => (f >= 0 && f < 8 && r >= 0 && r < 8 ? `${FILES[f]}${r + 1}` : null);
const fromSquare = (sq) => [FILES.indexOf(sq[0]), Number(sq[1]) - 1];
const chebyshev = (a, b) => {
  const [af, ar] = fromSquare(a);
  const [bf, br] = fromSquare(b);
  return Math.max(Math.abs(af - bf), Math.abs(ar - br));
};
const kingsApart = (a, b) => chebyshev(a, b) >= 2;

function mulberry32(seed) {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const randInt = (rng, max) => Math.floor(rng() * max);
const pick = (rng, list) => list[randInt(rng, list.length)];
const shuffle = (rng, list) => {
  const copy = [...list];
  for (let i = copy.length - 1; i > 0; i--) {
    const j = randInt(rng, i + 1);
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
};

export function buildFen(placements, turn = 'w') {
  const rows = [];
  for (let r = 7; r >= 0; r--) {
    let empty = 0;
    let row = '';
    for (let f = 0; f < 8; f++) {
      const piece = placements[`${FILES[f]}${RANKS[r]}`];
      if (piece) {
        if (empty) {
          row += String(empty);
          empty = 0;
        }
        row += piece;
      } else {
        empty++;
      }
    }
    if (empty) row += String(empty);
    rows.push(row);
  }
  return `${rows.join('/')} ${turn} - - 0 1`;
}

function knightMovesFrom(square) {
  const [f, r] = fromSquare(square);
  return KNIGHT_OFFSETS.map(([df, dr]) => toSquare(f + df, r + dr)).filter(Boolean);
}

function buildMateInOneRook(rng) {
  const bkFile = 1 + randInt(rng, 6); // b8..g8
  const bk = toSquare(bkFile, 7);
  const wkFile = randInt(rng, 8);
  const wkRank = randInt(rng, 2); // rank 1..2
  const wk = toSquare(wkFile, wkRank);
  const wrFiles = [...Array(8).keys()].filter((f) => f !== bkFile && Math.abs(f - wkFile) >= 0);
  const wrFile = pick(rng, wrFiles);
  const wrRank = randInt(rng, 6); // rank 1..6
  const wr = toSquare(wrFile, wrRank);
  if (wr === wk) return null;
  const placements = {
    [bk]: 'k',
    [toSquare(bkFile - 1, 6)]: 'p',
    [toSquare(bkFile, 6)]: 'p',
    [toSquare(bkFile + 1, 6)]: 'p',
    [wk]: 'K',
    [wr]: 'R',
  };
  return { fen: buildFen(placements), goal: { type: 'checkmate' } };
}

function buildMateInOneQueen(rng) {
  const bkFile = randInt(rng, 8);
  const bk = toSquare(bkFile, 7); // rank 8
  const wk = toSquare(bkFile, 5); // rank 6 directly facing
  const qSquares = [];
  for (let r = 0; r < 5; r++) {
    for (let f = 0; f < 8; f++) {
      const sq = toSquare(f, r);
      if (f === bkFile) continue; // avoid starting check
      if (Math.abs(f - bkFile) === 7 - r) continue;
      if (sq !== wk && kingsApart(wk, bk)) qSquares.push(sq);
    }
  }
  const wq = pick(rng, qSquares);
  return { fen: buildFen({ [bk]: 'k', [wk]: 'K', [wq]: 'Q' }), goal: { type: 'checkmate' } };
}

function buildKnightFork(rng) {
  const forkFile = 2 + randInt(rng, 4); // c..f
  const forkRank = 2 + randInt(rng, 4); // 3..6
  const forkSq = toSquare(forkFile, forkRank);
  const jumps = shuffle(rng, knightMovesFrom(forkSq));
  if (jumps.length < 3) return null;
  const bk = jumps[0];
  const heavyCandidates = jumps.slice(1).filter((sq) => {
    const [hf, hr] = fromSquare(sq);
    return hf !== forkFile && hr !== forkRank; // rook/queen won't just take forkSq straight
  });
  if (!heavyCandidates.length) return null;
  const heavyType = pick(rng, ['r', 'q']);
  const heavySq = heavyCandidates[0];
  if (heavyType === 'q') {
    const [hf, hr] = fromSquare(heavySq);
    if (Math.abs(hf - forkFile) === Math.abs(hr - forkRank)) return null;
  }
  const knightCandidates = jumps.filter((sq) => sq !== bk && sq !== heavySq && !knightMovesFrom(sq).includes(bk));
  if (!knightCandidates.length) return null;
  const wn = pick(rng, knightCandidates);
  const wkCandidates = [];
  for (let r = 0; r < 2; r++) {
    for (let f = 0; f < 8; f++) {
      const sq = toSquare(f, r);
      if (sq !== bk && sq !== heavySq && sq !== wn && kingsApart(sq, bk)) wkCandidates.push(sq);
    }
  }
  if (!wkCandidates.length) return null;
  const wk = pick(rng, wkCandidates);
  return {
    fen: buildFen({ [bk]: 'k', [heavySq]: heavyType, [wn]: 'N', [wk]: 'K' }),
    goal: { type: 'tactic', kind: 'fork' },
  };
}

function buildSafeCapture(rng) {
  const qFile = 2 + randInt(rng, 4); // c..f
  const qRank = 1 + randInt(rng, 3); // 2..4
  const wq = toSquare(qFile, qRank);
  const freeFile = pick(
    rng,
    [0, 1, 2, 3, 4, 5, 6, 7].filter((f) => f !== qFile),
  );
  const freeRank = 4 + randInt(rng, 3); // 5..7
  const freeSq = toSquare(freeFile, qRank); // along same rank
  const guardFile = pick(
    rng,
    [0, 1, 2, 3, 4, 5, 6, 7].filter((f) => f !== qFile && Math.abs(f - freeFile) >= 2),
  );
  const decoySq = toSquare(guardFile, Math.min(6, qRank + Math.abs(guardFile - qFile)));
  const [df, dr] = fromSquare(decoySq);
  if (Math.abs(df - qFile) !== Math.abs(dr - qRank) || dr >= 7) return null;
  const pawnFile = df > 0 ? df - 1 : df + 1;
  const guardPawnSq = toSquare(pawnFile, dr + 1);
  if (!guardPawnSq || chebyshev(guardPawnSq, freeSq) <= 1) return null;
  const bkCandidates = [0, 7].filter((f) => f !== qFile && f !== freeFile && f !== pawnFile);
  if (!bkCandidates.length) return null;
  const bkFile = pick(rng, bkCandidates);
  const bk = toSquare(bkFile, 7);
  const wkCandidates = [];
  for (let r = 0; r < 2; r++) {
    for (let f = 0; f < 8; f++) {
      const sq = toSquare(f, r);
      if (sq !== wq && sq !== freeSq && sq !== decoySq && sq !== guardPawnSq && kingsApart(sq, bk)) {
        wkCandidates.push(sq);
      }
    }
  }
  if (!wkCandidates.length) return null;
  const wk = pick(rng, wkCandidates);
  const freePiece = pick(rng, ['n', 'b', 'p']);
  const decoyPiece = pick(rng, ['n', 'b', 'p']);
  const placements = {
    [wk]: 'K',
    [wq]: 'Q',
    [bk]: 'k',
    [freeSq]: freePiece,
    [decoySq]: decoyPiece,
    [guardPawnSq]: 'p',
  };
  if (Math.abs(freeFile - qFile) === 0 || freeRank < 0) return null;
  return { fen: buildFen(placements), goal: { type: 'safe-capture' } };
}

function buildPinLine(rng) {
  const file = 2 + randInt(rng, 4); // c..f
  const bk = toSquare(file, 7); // rank 8
  const midRank = 4 + randInt(rng, 2); // 5..6
  const midSq = toSquare(file, midRank);
  const midPiece = pick(rng, ['n', 'q']);
  const wrFiles = [...Array(8).keys()].filter((f) => f !== file);
  const wr = toSquare(pick(rng, wrFiles), 0);
  const wkCandidates = [];
  for (const offset of [-1, 1]) {
    const f = file + offset;
    if (f >= 0 && f < 8) {
      const sq = toSquare(f, 0);
      if (sq !== wr) wkCandidates.push(sq);
    }
  }
  const wk = midPiece === 'q' ? pick(rng, wkCandidates) : toSquare(file === 0 ? 7 : 0, 0);
  if (wk === wr || wk === midSq || !kingsApart(wk, bk)) return null;
  return {
    fen: buildFen({ [bk]: 'k', [midSq]: midPiece, [wr]: 'R', [wk]: 'K' }),
    goal: { type: 'tactic', kind: 'pin' },
  };
}

function buildPawnPromoteRace(rng) {
  const pFile = randInt(rng, 8);
  const wp = toSquare(pFile, 5); // rank 6
  const promoSq = toSquare(pFile, 7);
  const bkCandidates = [];
  for (let r = 0; r < 6; r++) {
    for (let f = 0; f < 8; f++) {
      const sq = toSquare(f, r);
      if (sq !== wp && chebyshev(sq, promoSq) >= 3 && chebyshev(sq, wp) >= 2) bkCandidates.push(sq);
    }
  }
  if (!bkCandidates.length) return null;
  const bk = pick(rng, bkCandidates);
  const wkCandidates = [];
  for (let r = 0; r < 3; r++) {
    for (let f = 0; f < 8; f++) {
      const sq = toSquare(f, r);
      if (sq !== wp && sq !== bk && kingsApart(sq, bk)) wkCandidates.push(sq);
    }
  }
  if (!wkCandidates.length) return null;
  const wk = pick(rng, wkCandidates);
  return {
    fen: buildFen({ [wp]: 'P', [bk]: 'k', [wk]: 'K' }),
    goal: { type: 'endgame-win', target: 'promote-safe', maxMoves: 2, piece: 'q' },
  };
}

const TEMPLATE_BUILDERS = {
  'mate-in-one-rook': buildMateInOneRook,
  'mate-in-one-queen': buildMateInOneQueen,
  'knight-fork': buildKnightFork,
  'safe-capture': buildSafeCapture,
  'pin-line': buildPinLine,
  'pawn-promote-race': buildPawnPromoteRace,
};

export const TEMPLATES = Object.freeze([
  { id: 'mate-in-one-rook', knowledge: 'checkmate', piece: 'r', baseDifficulty: 1 },
  { id: 'mate-in-one-queen', knowledge: 'checkmate', piece: 'q', baseDifficulty: 1 },
  { id: 'knight-fork', knowledge: 'tactic-fork', piece: 'n', baseDifficulty: 2 },
  { id: 'safe-capture', knowledge: 'capture-safety', piece: 'q', baseDifficulty: 1 },
  { id: 'pin-line', knowledge: 'tactic-pin', piece: 'r', baseDifficulty: 2 },
  { id: 'pawn-promote-race', knowledge: 'endgame-promotion', piece: 'p', baseDifficulty: 2 },
]);

function countWinningFirstMoves(course, board, goal) {
  const seen = new Set();
  const allMoves = board.allMoves();
  for (const candidate of allMoves) {
    const key = `${candidate.from}${candidate.to}`;
    if (seen.has(key)) continue;
    if (goal.type === 'endgame-win') {
      const probe = board.clone();
      const res = attempt(course, probe, goal, candidate.from, candidate.to, candidate.promotion);
      if (res.status === 'solved' || res.status === 'moved') seen.add(key);
    } else {
      const next = board.clone();
      const inCheckBefore = Boolean(next.inCheck);
      const played = next.move(candidate.from, candidate.to, candidate.promotion);
      if (played && goalMet(goal, next, played, { inCheckBefore, before: board })) seen.add(key);
    }
  }
  return { solutionCount: seen.size, legalMoveCount: allMoves.length };
}

export function generatePuzzle(templateId, seed = 1) {
  const template = TEMPLATES.find((item) => item.id === templateId);
  const builder = TEMPLATE_BUILDERS[templateId];
  if (!template || !builder) throw new Error(`未知的题库模板：${templateId}`);
  const normalizedSeed = seed >>> 0;
  const rng = mulberry32(normalizedSeed);

  for (let tries = 0; tries < 80; tries++) {
    const spec = builder(rng);
    if (!spec) continue;
    let board;
    try {
      board = new RulesGame(spec.fen);
    } catch {
      continue;
    }
    const [blackKing] = board.game.findPiece({ type: 'k', color: 'b' });
    if (!blackKing || board.game.isAttacked(blackKing, 'w') || board.status.result) continue;

    const id = `gen-${templateId}-${normalizedSeed}`;
    const course = {
      id,
      mode: 'legal',
      piece: template.piece,
      practice: { fen: spec.fen, goal: spec.goal },
      check: { fen: spec.fen, goal: { ...spec.goal } },
    };
    const path = solve(course, createBoard(course, 'practice'), course.practice.goal);
    if (!path || !path.length) continue;

    const { solutionCount, legalMoveCount } = countWinningFirstMoves(
      course,
      createBoard(course, 'practice'),
      course.practice.goal,
    );
    if (solutionCount < 1 || solutionCount >= legalMoveCount) continue;

    const live = createBoard(course, 'practice');
    const playedMoves = [];
    let lastResult = null;
    let valid = true;
    for (const step of path) {
      lastResult = attempt(course, live, course.practice.goal, step.from, step.to, step.promotion);
      if (lastResult.status !== 'moved' && lastResult.status !== 'solved') {
        valid = false;
        break;
      }
      playedMoves.push({ from: step.from, to: step.to, ...(step.promotion ? { promotion: step.promotion } : {}) });
      if (lastResult.reply) {
        playedMoves.push({
          from: lastResult.reply.from,
          to: lastResult.reply.to,
          ...(lastResult.reply.promotion ? { promotion: lastResult.reply.promotion } : {}),
        });
      }
    }
    if (!valid || lastResult?.status !== 'solved') continue;
    try {
      if (!replay(course, 'practice', playedMoves).solved) continue;
    } catch {
      continue;
    }

    const difficulty = Math.min(
      3,
      Math.max(1, template.baseDifficulty + (path.length > 1 ? 1 : 0) - (solutionCount >= 3 ? 1 : 0)),
    );
    return {
      id,
      template: templateId,
      seed: normalizedSeed,
      knowledge: [template.knowledge],
      mode: 'legal',
      piece: template.piece,
      fen: spec.fen,
      goal: spec.goal,
      solution: path.map(({ from, to, promotion }) => ({ from, to, ...(promotion ? { promotion } : {}) })),
      solutionCount,
      steps: path.length,
      difficulty,
    };
  }
  return null;
}

export function generateBatch({ templates = TEMPLATES.map((t) => t.id), count = 100, baseSeed = 1 } = {}) {
  const results = [];
  const seenFens = new Set();
  let offset = 0;
  const maxAttempts = count * 12 + 40;
  while (results.length < count && offset < maxAttempts) {
    const templateId = templates[offset % templates.length];
    const seed = (baseSeed + offset) >>> 0;
    offset++;
    const puzzle = generatePuzzle(templateId, seed);
    if (!puzzle || seenFens.has(puzzle.fen)) continue;
    seenFens.add(puzzle.fen);
    results.push(puzzle);
  }
  return results;
}
