// Deterministic, solver-verified puzzle generator built on top of RulesGame and
// the lesson solver. Pure logic: no DOM, no engine, fixed seeds are reproducible.
import { RulesGame } from './rules.js';
import { createBoard, solve, attempt, replay, goalMet } from './lesson.js';

const FILES = 'abcdefgh';
const RANKS = '12345678';
const ORTHO_DIRS = [
  [1, 0],
  [-1, 0],
  [0, 1],
  [0, -1],
];
const DIAG_DIRS = [
  [1, 1],
  [1, -1],
  [-1, 1],
  [-1, -1],
];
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

function symCoords(f, r, sym) {
  let x = sym & 1 ? 7 - f : f;
  let y = r;
  const rot = (sym >> 1) & 3;
  if (rot === 1) [x, y] = [7 - y, x];
  else if (rot === 2) [x, y] = [7 - x, 7 - y];
  else if (rot === 3) [x, y] = [y, 7 - x];
  return [x, y];
}

const symSquare = (f, r, sym) => {
  const [x, y] = symCoords(f, r, sym);
  return toSquare(x, y);
};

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

export function buildFen(placements, turn = 'w', epSquare = '-') {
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
  return `${rows.join('/')} ${turn} - ${epSquare || '-'} 0 1`;
}

function knightMovesFrom(square) {
  const [f, r] = fromSquare(square);
  return KNIGHT_OFFSETS.map(([df, dr]) => toSquare(f + df, r + dr)).filter(Boolean);
}

function sliderTargetsFrom(square, dirs) {
  const [f0, r0] = fromSquare(square);
  const squares = [];
  for (const [df, dr] of dirs) {
    for (let step = 1; step < 8; step++) {
      const sq = toSquare(f0 + df * step, r0 + dr * step);
      if (!sq) break;
      squares.push(sq);
    }
  }
  return squares;
}

function squaresBetween(a, b) {
  const [af, ar] = fromSquare(a);
  const [bf, br] = fromSquare(b);
  const df = Math.sign(bf - af);
  const dr = Math.sign(br - ar);
  if (df === 0 && dr === 0) return [];
  if (df !== 0 && dr !== 0 && Math.abs(bf - af) !== Math.abs(br - ar)) return [];
  const list = [];
  let f = af + df;
  let r = ar + dr;
  while (f !== bf || r !== br) {
    list.push(toSquare(f, r));
    f += df;
    r += dr;
  }
  return list;
}

function onSameLine(a, b) {
  const [af, ar] = fromSquare(a);
  const [bf, br] = fromSquare(b);
  return af === bf || ar === br || Math.abs(af - bf) === Math.abs(ar - br);
}

function onSameDiag(a, b) {
  const [af, ar] = fromSquare(a);
  const [bf, br] = fromSquare(b);
  return Math.abs(af - bf) === Math.abs(ar - br);
}

function onSameOrtho(a, b) {
  const [af, ar] = fromSquare(a);
  const [bf, br] = fromSquare(b);
  return af === bf || ar === br;
}

function hasMateInOne(board) {
  return board.game.moves().some((san) => san.endsWith('#'));
}

function hasStalemateMove(board) {
  const scratch = new RulesGame(board.fen).game;
  for (const move of scratch.moves({ verbose: true })) {
    scratch.move(move);
    const stale = scratch.isStalemate();
    scratch.undo();
    if (stale) return true;
  }
  return false;
}

// ============================================================================
// Existing 6 templates (preserve IDs and exact deterministic behavior)
// ============================================================================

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

// ============================================================================
// 12 new templates (W5-A): mate models (+5), classic tactics (+5), rules/endgame (+2)
// ============================================================================

function buildMateLadder(rng) {
  const sym = randInt(rng, 8);
  const bkFile = randInt(rng, 8);
  const r1Files = [...Array(8).keys()].filter((f) => Math.abs(f - bkFile) >= 2);
  const r1f = pick(rng, r1Files);
  const r2Files = r1Files.filter((f) => f !== r1f);
  if (!r2Files.length) return null;
  const r2f = pick(rng, r2Files);
  const r2r = randInt(rng, 6); // rank 1..6 (0..5)
  const wkCandidates = [];
  for (let r = 0; r < 5; r++) {
    for (let f = 0; f < 8; f++) {
      if (f === r2f) continue; // keep mating rook's file open
      if (f === r1f && r === 6) continue;
      wkCandidates.push([f, r]);
    }
  }
  const [wkf, wkr] = pick(rng, wkCandidates);
  const bk = symSquare(bkFile, 7, sym);
  const r1 = symSquare(r1f, 6, sym);
  const r2 = symSquare(r2f, r2r, sym);
  const wk = symSquare(wkf, wkr, sym);
  if (new Set([bk, r1, r2, wk]).size !== 4 || !kingsApart(wk, bk)) return null;
  return { fen: buildFen({ [bk]: 'k', [r1]: 'R', [r2]: 'R', [wk]: 'K' }), goal: { type: 'checkmate' } };
}

function buildMateKiss(rng) {
  const supporterType = pick(rng, ['b', 'n', 'p']);
  const sym = supporterType === 'p' ? randInt(rng, 2) : randInt(rng, 8);
  const bkFile = supporterType === 'p' ? 1 + randInt(rng, 6) : randInt(rng, 8);
  const kissF = bkFile;
  const kissR = 6;
  const bkCanon = toSquare(bkFile, 7);
  const kissCanon = toSquare(kissF, kissR);

  let supCanon = null;
  let supChar;
  if (supporterType === 'p') {
    supChar = 'P';
    const pFile = bkFile + pick(rng, [-1, 1]);
    supCanon = toSquare(pFile, 5);
  } else if (supporterType === 'b') {
    supChar = 'B';
    const cands = [];
    for (const df of [-1, 1]) {
      for (let d = 1; d <= 5; d++) {
        const sq = toSquare(kissF + df * d, kissR - d);
        if (sq) cands.push(sq);
      }
    }
    supCanon = pick(rng, cands);
  } else {
    supChar = 'N';
    const cands = knightMovesFrom(kissCanon).filter((sq) => fromSquare(sq)[1] <= 5);
    supCanon = pick(rng, cands);
  }
  if (!supCanon) return null;

  const qCands = [];
  for (let f = 0; f < 8; f++) {
    if (f !== kissF) qCands.push(toSquare(f, kissR));
  }
  for (const [df, dr] of DIAG_DIRS) {
    for (let d = 1; d < 8; d++) {
      const sq = toSquare(kissF + df * d, kissR + dr * d);
      if (!sq) break;
      if (fromSquare(sq)[1] === 7) continue; // avoid rank 8
      qCands.push(sq);
    }
  }
  const validQ = qCands.filter((sq) => {
    if (sq === supCanon || sq === bkCanon || onSameLine(sq, bkCanon)) return false;
    return !squaresBetween(sq, kissCanon).includes(supCanon);
  });
  if (!validQ.length) return null;
  const qCanon = pick(rng, validQ);

  const blocked = new Set([
    bkCanon,
    kissCanon,
    supCanon,
    qCanon,
    ...squaresBetween(qCanon, kissCanon),
    ...(supporterType === 'b' ? squaresBetween(supCanon, kissCanon) : []),
  ]);
  const wkCands = [];
  for (let r = 0; r < 3; r++) {
    for (let f = 0; f < 8; f++) {
      const sq = toSquare(f, r);
      if (!blocked.has(sq) && kingsApart(sq, bkCanon)) wkCands.push(sq);
    }
  }
  if (!wkCands.length) return null;
  const wkCanon = pick(rng, wkCands);

  const mapSq = (sq) => {
    const [f, r] = fromSquare(sq);
    return symSquare(f, r, sym);
  };
  const placements = {
    [mapSq(bkCanon)]: 'k',
    [mapSq(supCanon)]: supChar,
    [mapSq(qCanon)]: 'Q',
    [mapSq(wkCanon)]: 'K',
  };
  return { fen: buildFen(placements), goal: { type: 'checkmate' } };
}

function buildMateSmotheredBasic(rng) {
  const flipH = randInt(rng, 2);
  const flipV = randInt(rng, 2);
  const mapCoord = (f, r) => toSquare(flipH ? 7 - f : f, flipV ? 7 - r : r);

  const bk = mapCoord(7, 7);
  const cornerBlocker = mapCoord(6, 7);
  const g7 = mapCoord(6, 6);
  const h7 = mapCoord(7, 6);
  const mateSq = mapCoord(5, 6);
  const blockerPiece = pick(rng, ['r', 'n']);

  const occupied = new Set([bk, cornerBlocker, g7, h7, mateSq]);
  const wnCands = knightMovesFrom(mateSq).filter((sq) => !occupied.has(sq));
  if (!wnCands.length) return null;
  const wn = pick(rng, wnCands);

  const [bf, br] = fromSquare(cornerBlocker);
  const [g7f, g7r] = fromSquare(g7);
  const [h7f, h7r] = fromSquare(h7);
  const pawnDanger = new Set(
    [
      toSquare(g7f - 1, g7r - 1),
      toSquare(g7f + 1, g7r - 1),
      toSquare(h7f - 1, h7r - 1),
      toSquare(h7f + 1, h7r - 1),
    ].filter(Boolean),
  );
  const wkCands = [];
  for (let r = 0; r < 8; r++) {
    for (let f = 0; f < 8; f++) {
      const sq = toSquare(f, r);
      if (occupied.has(sq) || sq === wn || !kingsApart(sq, bk)) continue;
      if (blockerPiece === 'r' && (f === bf || r === br)) continue;
      if (blockerPiece === 'n' && knightMovesFrom(cornerBlocker).includes(sq)) continue;
      if (pawnDanger.has(sq)) continue;
      wkCands.push(sq);
    }
  }
  if (!wkCands.length) return null;
  const wk = pick(rng, wkCands);
  const placements = {
    [bk]: 'k',
    [cornerBlocker]: blockerPiece,
    [g7]: 'p',
    [h7]: 'p',
    [wn]: 'N',
    [wk]: 'K',
  };
  return { fen: buildFen(placements), goal: { type: 'checkmate' } };
}

function buildMateInTwoRook(rng) {
  const sym = randInt(rng, 8);
  const variant = randInt(rng, 3);
  let placements;
  if (variant === 0) {
    // Two-rook ladder mate in 2: bk on rank 7, r1 cuts rank 6, r2 checks rank 7 -> r1 mates rank 8.
    const bkFile = 4 + randInt(rng, 4);
    const r1f = randInt(rng, 3);
    const r2f = pick(
      rng,
      [0, 1, 2].filter((f) => f !== r1f),
    );
    const r2r = randInt(rng, 5);
    const wkf = 3 + randInt(rng, 5);
    const wkr = randInt(rng, 4);
    const bk = symSquare(bkFile, 6, sym);
    const r1 = symSquare(r1f, 5, sym);
    const r2 = symSquare(r2f, r2r, sym);
    const wk = symSquare(wkf, wkr, sym);
    if (new Set([bk, r1, r2, wk]).size !== 4 || !kingsApart(wk, bk)) return null;
    placements = { [bk]: 'k', [r1]: 'R', [r2]: 'R', [wk]: 'K' };
  } else if (variant === 1) {
    // Corner king + single rook box mate in 2 (Kf7 or rook waiting move).
    const bk = symSquare(7, 7, sym);
    const wk = symSquare(5, 5, sym);
    const wr = randInt(rng, 2) ? symSquare(6, randInt(rng, 5), sym) : symSquare(randInt(rng, 5), 6, sym);
    placements = { [bk]: 'k', [wk]: 'K', [wr]: 'R' };
  } else {
    // Near-corner opposition step (Kg6 -> Kh8/Kf8 -> Ra8#).
    const bk = symSquare(6, 7, sym);
    const wk = symSquare(5, 5, sym);
    const wr = symSquare(randInt(rng, 5), randInt(rng, 5), sym);
    if (wr === wk) return null;
    placements = { [bk]: 'k', [wk]: 'K', [wr]: 'R' };
  }
  return {
    fen: buildFen(placements),
    goal: { type: 'endgame-win', target: 'checkmate', maxMoves: 2 },
  };
}

function buildMateInTwoQueen(rng) {
  const sym = randInt(rng, 8);
  const variant = randInt(rng, 2);
  let bk;
  let wk;
  let wq;
  if (variant === 0) {
    // Queen already cuts off rank 7; king steps from rank 5 to rank 6 to set up kiss mate.
    const bkFile = 1 + randInt(rng, 6);
    const wkFile = Math.max(0, Math.min(7, bkFile + pick(rng, [-1, 0, 1])));
    const qFiles = [...Array(8).keys()].filter((f) => Math.abs(f - bkFile) >= 2);
    const qf = pick(rng, qFiles);
    bk = symSquare(bkFile, 7, sym);
    wk = symSquare(wkFile, 4, sym);
    wq = symSquare(qf, 6, sym);
  } else {
    // Corner box mate in 2: queen cuts g-file or rank 7 while king steps closer.
    const [wkf, wkr] = pick(rng, [
      [4, 5],
      [5, 4],
      [4, 4],
    ]);
    bk = symSquare(7, 7, sym);
    wk = symSquare(wkf, wkr, sym);
    wq = randInt(rng, 2) ? symSquare(6, randInt(rng, 5), sym) : symSquare(randInt(rng, 5), 6, sym);
  }
  if (new Set([bk, wk, wq]).size !== 3 || !kingsApart(wk, bk)) return null;
  return {
    fen: buildFen({ [bk]: 'k', [wk]: 'K', [wq]: 'Q' }),
    goal: { type: 'endgame-win', target: 'checkmate', maxMoves: 2 },
  };
}

function buildPinWin(rng) {
  const [df, dr] = pick(rng, DIAG_DIRS);
  const kf = randInt(rng, 8);
  const kr = randInt(rng, 8);
  const bk = toSquare(kf, kr);
  const step1 = 1 + randInt(rng, 3);
  const step2 = step1 + 1 + randInt(rng, 4);
  const midSq = toSquare(kf + df * step1, kr + dr * step1);
  const pinSq = toSquare(kf + df * step2, kr + dr * step2);
  if (!midSq || !pinSq) return null;

  const midType = pick(rng, ['r', 'n', 'q']);
  const [pf, pr] = fromSquare(pinSq);
  const [pdf, pdr] = pick(rng, [
    [-df, dr],
    [df, -dr],
  ]);
  const wbCands = [];
  for (let d = 1; d <= 5; d++) {
    const sq = toSquare(pf + pdf * d, pr + pdr * d);
    if (!sq) break;
    if (sq !== bk && sq !== midSq && !onSameDiag(sq, bk)) wbCands.push(sq);
  }
  if (!wbCands.length) return null;
  const wb = pick(rng, wbCands);

  const placements = { [bk]: 'k', [midSq]: midType, [wb]: 'B' };
  const forbidden = new Set([bk, midSq, pinSq, wb, ...squaresBetween(bk, pinSq), ...squaresBetween(wb, pinSq)]);

  if (midType === 'q') {
    // Support the pinning bishop with a white pawn so Qxg? loses the queen.
    const pawnCands = [toSquare(pf - 1, pr - 1), toSquare(pf + 1, pr - 1)].filter(
      (sq) => sq && !forbidden.has(sq) && fromSquare(sq)[1] >= 1 && fromSquare(sq)[1] <= 5 && chebyshev(sq, bk) >= 2,
    );
    if (!pawnCands.length) return null;
    const wp = pick(rng, pawnCands);
    placements[wp] = 'P';
    forbidden.add(wp);
  }

  const wkCands = [];
  for (let r = 0; r < 8; r++) {
    for (let f = 0; f < 8; f++) {
      const sq = toSquare(f, r);
      if (forbidden.has(sq) || !kingsApart(sq, bk)) continue;
      if (midType === 'r' && onSameOrtho(sq, midSq)) continue;
      if (midType === 'q' && onSameLine(sq, midSq)) continue;
      if (midType === 'n' && knightMovesFrom(midSq).includes(sq)) continue;
      wkCands.push(sq);
    }
  }
  if (!wkCands.length) return null;
  placements[pick(rng, wkCands)] = 'K';
  return { fen: buildFen(placements), goal: { type: 'tactic', kind: 'pin' } };
}

function buildSkewerHeavy(rng) {
  const attackerType = pick(rng, ['b', 'r']);
  const [df, dr] = pick(rng, attackerType === 'b' ? DIAG_DIRS : ORTHO_DIRS);
  const sf = randInt(rng, 8);
  const sr = randInt(rng, 8);
  const skewerSq = toSquare(sf, sr);
  const step1 = 2 + randInt(rng, 3); // distance >= 2 so black king cannot capture attacker
  const step2 = 1 + randInt(rng, 3);
  const bk = toSquare(sf + df * step1, sr + dr * step1);
  const backSq = toSquare(sf + df * (step1 + step2), sr + dr * (step1 + step2));
  if (!bk || !backSq) return null;

  const backType = pick(rng, ['r', 'q']);
  const perpDirs =
    attackerType === 'b'
      ? [
          [-df, dr],
          [df, -dr],
        ]
      : [
          [dr, df],
          [-dr, -df],
        ];
  const [pdf, pdr] = pick(rng, perpDirs);
  const attCands = [];
  for (let d = 1; d <= 5; d++) {
    const sq = toSquare(sf + pdf * d, sr + pdr * d);
    if (!sq) break;
    if (sq === bk || sq === backSq) continue;
    if (attackerType === 'b' ? onSameDiag(sq, bk) : onSameOrtho(sq, bk)) continue;
    attCands.push(sq);
  }
  if (!attCands.length) return null;
  const attSq = pick(rng, attCands);

  const forbidden = new Set([
    skewerSq,
    bk,
    backSq,
    attSq,
    ...squaresBetween(skewerSq, backSq),
    ...squaresBetween(attSq, skewerSq),
  ]);
  const wkCands = [];
  for (let r = 0; r < 8; r++) {
    for (let f = 0; f < 8; f++) {
      const sq = toSquare(f, r);
      if (forbidden.has(sq) || !kingsApart(sq, bk)) continue;
      if (backType === 'r' && onSameOrtho(sq, backSq)) continue;
      if (backType === 'q' && onSameLine(sq, backSq)) continue;
      wkCands.push(sq);
    }
  }
  if (!wkCands.length) return null;
  const wk = pick(rng, wkCands);
  const placements = {
    [bk]: 'k',
    [backSq]: backType,
    [attSq]: attackerType.toUpperCase(),
    [wk]: 'K',
  };
  return {
    fen: buildFen(placements),
    piece: attackerType,
    goal: { type: 'tactic', kind: 'skewer' },
  };
}

function buildDiscoveredCheck(rng) {
  const [sliderChar, blockerChar] = pick(rng, [
    ['R', 'N'],
    ['B', 'N'],
    ['R', 'B'],
  ]);
  const [df, dr] = pick(rng, sliderChar === 'R' ? ORTHO_DIRS : DIAG_DIRS);
  const sf = randInt(rng, 8);
  const sr = randInt(rng, 8);
  const sliderSq = toSquare(sf, sr);
  const s1 = 1 + randInt(rng, 3);
  const s2 = 1 + randInt(rng, 3);
  const blockerSq = toSquare(sf + df * s1, sr + dr * s1);
  const bk = toSquare(sf + df * (s1 + s2), sr + dr * (s1 + s2));
  if (!blockerSq || !bk) return null;

  const raySet = new Set([sliderSq, blockerSq, bk, ...squaresBetween(sliderSq, bk)]);
  const rawDests = blockerChar === 'N' ? knightMovesFrom(blockerSq) : sliderTargetsFrom(blockerSq, DIAG_DIRS);
  const destCands = rawDests.filter((sq) => !raySet.has(sq) && chebyshev(sq, bk) >= 2);
  if (!destCands.length) return null;
  const destSq = pick(rng, destCands);

  const targetType = pick(rng, ['q', 'r']);
  const captureDirectly = randInt(rng, 2) === 0;
  let targetSq = destSq;
  if (!captureDirectly) {
    const attackPool = blockerChar === 'N' ? knightMovesFrom(destSq) : sliderTargetsFrom(destSq, DIAG_DIRS);
    const targetCands = attackPool.filter((sq) => {
      if (raySet.has(sq) || sq === destSq || chebyshev(sq, bk) < 2) return false;
      if (targetType === 'r' && onSameOrtho(sq, sliderSq)) return false;
      if (targetType === 'q' && onSameLine(sq, sliderSq)) return false;
      return true;
    });
    if (!targetCands.length) return null;
    targetSq = pick(rng, targetCands);
  } else {
    if (targetType === 'r' && onSameOrtho(targetSq, sliderSq)) return null;
    if (targetType === 'q' && onSameLine(targetSq, sliderSq)) return null;
  }

  const forbidden = new Set([
    ...raySet,
    destSq,
    targetSq,
    ...squaresBetween(blockerSq, destSq),
    ...squaresBetween(destSq, targetSq),
  ]);
  const wkCands = [];
  for (let r = 0; r < 8; r++) {
    for (let f = 0; f < 8; f++) {
      const sq = toSquare(f, r);
      if (forbidden.has(sq) || !kingsApart(sq, bk)) continue;
      if (targetType === 'r' && onSameOrtho(sq, targetSq)) continue;
      if (targetType === 'q' && onSameLine(sq, targetSq)) continue;
      wkCands.push(sq);
    }
  }
  if (!wkCands.length) return null;
  const wk = pick(rng, wkCands);
  const placements = {
    [sliderSq]: sliderChar,
    [blockerSq]: blockerChar,
    [bk]: 'k',
    [targetSq]: targetType,
    [wk]: 'K',
  };
  return {
    fen: buildFen(placements),
    piece: blockerChar.toLowerCase(),
    goal: { type: 'tactic', kind: 'discovered', requireDouble: true },
  };
}

function buildRemoveDefender(rng) {
  const flipH = randInt(rng, 2);
  const mapCoord = (f, r) => toSquare(flipH ? 7 - f : f, r);

  // Classic adjacent-queen + pawn mating net on g7 (or mirrored b7):
  // both flanking black pawns (f7, h7) are blocked so black cannot create luft or block g7,
  // while black's sole defender of g7 must be captured on move 1 before Qg7#.
  const bk = mapCoord(6, 7); // g8
  const br = mapCoord(5, 7); // f8
  const bpF7 = mapCoord(5, 6); // f7
  const bpH7 = mapCoord(7, 6); // h7
  const mateSq = mapCoord(6, 6); // g7

  const swapQueenPawn = randInt(rng, 2) === 0;
  const wp = swapQueenPawn ? mapCoord(7, 5) : mapCoord(5, 5); // h6 or f6
  const wq = swapQueenPawn ? mapCoord(5, 5) : mapCoord(7, 5); // f6 or h6

  const defSpecs = [
    { type: 'r', coord: [6, 0] },
    { type: 'r', coord: [6, 1] },
    { type: 'r', coord: [6, 2] },
    { type: 'r', coord: [6, 3] },
    { type: 'r', coord: [6, 4] },
    { type: 'n', coord: [4, 7] },
    { type: 'n', coord: [4, 5] },
    { type: 'n', coord: [5, 4] },
    { type: 'n', coord: [7, 4] },
  ];
  const validDefs = defSpecs.filter((item) => {
    const sq = mapCoord(item.coord[0], item.coord[1]);
    if (sq === wq || sq === wp) return false;
    if (onSameLine(wq, sq)) return false;
    return true;
  });
  if (!validDefs.length) return null;
  const def = pick(rng, validDefs);
  const defSq = mapCoord(def.coord[0], def.coord[1]);

  const defRay = new Set(squaresBetween(defSq, mateSq));
  const occupied = new Set([bk, br, bpF7, bpH7, wp, wq, mateSq, defSq]);
  const capType = pick(rng, ['R', 'B']);
  const rawCaps = sliderTargetsFrom(defSq, capType === 'R' ? ORTHO_DIRS : DIAG_DIRS);
  const capCands = rawCaps.filter((sq) => {
    if (occupied.has(sq) || defRay.has(sq)) return false;
    if (capType === 'R' && onSameOrtho(sq, bk)) return false;
    if (capType === 'B' && onSameDiag(sq, bk)) return false;
    if (squaresBetween(sq, defSq).some((mid) => occupied.has(mid))) return false;
    if (fromSquare(sq)[1] >= 6) return false;
    return true;
  });
  if (!capCands.length) return null;
  const capSq = pick(rng, capCands);

  const forbidden = new Set([...occupied, capSq, ...squaresBetween(capSq, defSq), ...squaresBetween(defSq, mateSq)]);
  const wkCands = [];
  for (let r = 0; r < 2; r++) {
    for (let f = 0; f < 8; f++) {
      const sq = toSquare(f, r);
      if (forbidden.has(sq) || !kingsApart(sq, bk)) continue;
      if (onSameOrtho(sq, br)) continue;
      if (def.type === 'r' && onSameOrtho(sq, defSq)) continue;
      if (def.type === 'b' && onSameDiag(sq, defSq)) continue;
      if (def.type === 'n' && knightMovesFrom(defSq).includes(sq)) continue;
      wkCands.push(sq);
    }
  }
  if (!wkCands.length) return null;
  const wk = pick(rng, wkCands);
  const placements = {
    [bk]: 'k',
    [br]: 'r',
    [bpF7]: 'p',
    [bpH7]: 'p',
    [wp]: 'P',
    [wq]: 'Q',
    [defSq]: def.type,
    [capSq]: capType,
    [wk]: 'K',
  };
  return {
    fen: buildFen(placements),
    piece: capType.toLowerCase(),
    goal: { type: 'endgame-win', target: 'checkmate', maxMoves: 2 },
  };
}

function buildDeflectionMate(rng) {
  const flipH = randInt(rng, 2);
  const mapCoord = (f, r) => toSquare(flipH ? 7 - f : f, r);

  // Corner deflection sacrifice: Q*8+!! (non-capture check) lures rook off rank 7, then Rg7# (or Rb7#).
  const bk = mapCoord(7, 7); // h8
  const bpH7 = mapCoord(7, 6); // h7
  const wpH6 = mapCoord(7, 5); // h6 (blocks h7 and protects g7)
  const mateSq = mapCoord(6, 6); // g7
  const g8Sq = mapCoord(6, 7); // g8

  const defFile = randInt(rng, 6); // a7..f7
  const br = mapCoord(defFile, 6);
  const lureSq = mapCoord(defFile, 7);
  const wrRank = randInt(rng, 5); // g1..g5
  const wr = mapCoord(6, wrRank);

  const wrRay = new Set([wr, mateSq, g8Sq, ...squaresBetween(wr, g8Sq)]);
  const occupied = new Set([bk, bpH7, wpH6, mateSq, g8Sq, br, lureSq, wr]);

  const wqCands = [];
  for (const df of [-1, 1]) {
    for (let d = 2; d <= 5; d++) {
      const f = defFile + d * df;
      const r = 7 - d;
      if (f < 0 || f > 5 || r < 0 || r > 5) continue;
      const sq = mapCoord(f, r);
      if (occupied.has(sq) || wrRay.has(sq)) continue;
      if (onSameLine(sq, bk) || onSameLine(sq, bpH7) || onSameLine(sq, g8Sq)) continue;
      if (squaresBetween(sq, lureSq).some((mid) => occupied.has(mid))) continue;
      wqCands.push(sq);
    }
  }
  if (!wqCands.length) return null;
  const wq = pick(rng, wqCands);

  const forbidden = new Set([...occupied, ...wrRay, wq, ...squaresBetween(wq, lureSq), ...squaresBetween(br, mateSq)]);
  const wkCands = [];
  for (let r = 0; r < 2; r++) {
    for (let f = 0; f < 6; f++) {
      const sq = mapCoord(f, r);
      if (forbidden.has(sq) || onSameOrtho(sq, br) || !kingsApart(sq, bk)) continue;
      wkCands.push(sq);
    }
  }
  if (!wkCands.length) return null;
  const wk = pick(rng, wkCands);

  const placements = {
    [bk]: 'k',
    [bpH7]: 'p',
    [wpH6]: 'P',
    [br]: 'r',
    [wr]: 'R',
    [wq]: 'Q',
    [wk]: 'K',
  };
  return {
    fen: buildFen(placements),
    goal: { type: 'endgame-win', target: 'checkmate', maxMoves: 2 },
  };
}

function buildEnPassantWin(rng) {
  const wpFile = randInt(rng, 8);
  const dirs = [];
  if (wpFile > 0) dirs.push(-1);
  if (wpFile < 7) dirs.push(1);
  const bpFile = wpFile + pick(rng, dirs);

  const wp = toSquare(wpFile, 4); // rank 5
  const bp = toSquare(bpFile, 4); // rank 5
  const epSquare = toSquare(bpFile, 5); // rank 6
  const epOrigin = toSquare(bpFile, 6); // rank 7 (must stay empty)

  const bkCands = [];
  for (let r = 6; r < 8; r++) {
    for (let f = 0; f < 8; f++) {
      const sq = toSquare(f, r);
      if (sq === epOrigin || chebyshev(sq, epSquare) < 2 || chebyshev(sq, wp) < 2) continue;
      bkCands.push(sq);
    }
  }
  if (!bkCands.length) return null;
  const bk = pick(rng, bkCands);

  const wkCands = [];
  for (let r = 0; r < 3; r++) {
    for (let f = 0; f < 8; f++) {
      const sq = toSquare(f, r);
      if (sq !== wp && sq !== bp && kingsApart(sq, bk)) wkCands.push(sq);
    }
  }
  if (!wkCands.length) return null;
  const wk = pick(rng, wkCands);

  const placements = { [wp]: 'P', [bp]: 'p', [bk]: 'k', [wk]: 'K' };

  // Add one extra friendly pawn and optionally one non-defending black pawn for realistic endgame variety.
  const extraWhiteCands = [];
  for (let r = 1; r < 4; r++) {
    for (let f = 0; f < 8; f++) {
      const sq = toSquare(f, r);
      if (!placements[sq] && sq !== epSquare && sq !== epOrigin) extraWhiteCands.push(sq);
    }
  }
  if (extraWhiteCands.length) placements[pick(rng, extraWhiteCands)] = 'P';

  if (randInt(rng, 2) === 0) {
    const extraBlackCands = [];
    for (let r = 5; r < 7; r++) {
      for (let f = 0; f < 8; f++) {
        const sq = toSquare(f, r);
        if (placements[sq] || sq === epSquare || sq === epOrigin) continue;
        if (r === 6 && Math.abs(f - bpFile) === 1) continue; // keep epSquare safe
        if (r === 5 && Math.abs(f - wpFile) === 1) continue; // keep wp safe
        extraBlackCands.push(sq);
      }
    }
    if (extraBlackCands.length) placements[pick(rng, extraBlackCands)] = 'p';
  }

  return {
    fen: buildFen(placements, 'w', epSquare),
    epSquare,
    goal: { type: 'en-passant' },
  };
}

function buildAvoidStalemateWin(rng) {
  const sym = randInt(rng, 8);
  const variant = randInt(rng, 2);
  let placements;
  if (variant === 0) {
    // Queen + King vs corner King: Qf7 / Kf7 stalemate traps while Qg7# mates.
    const bk = symSquare(7, 7, sym);
    const [wkf, wkr] = pick(rng, [
      [5, 5],
      [6, 5],
    ]);
    const wk = symSquare(wkf, wkr, sym);
    const wq = symSquare(randInt(rng, 5), 6, sym);
    placements = { [bk]: 'k', [wk]: 'K', [wq]: 'Q' };
  } else {
    // Queen + Rook vs corner King: Rook cuts rank 7, Queen has stalemate traps on g-file / f7 while mating on rank 8 or g7.
    const bk = symSquare(7, 7, sym);
    const rf = randInt(rng, 5);
    const wr = symSquare(rf, 6, sym);
    const qCands = [];
    for (let r = 0; r < 5; r++) {
      for (let f = 0; f < 6; f++) {
        if (f === rf) continue;
        if (f === r) continue; // avoid a1-h8 starting check
        if (r - f === 1) continue; // avoid pre-attacking g8
        qCands.push([f, r]);
      }
    }
    const [qf, qr] = pick(rng, qCands);
    const wq = symSquare(qf, qr, sym);
    const wkCands = [];
    for (let r = 0; r < 3; r++) {
      for (let f = 0; f < 5; f++) {
        if (f === qf || (f === rf && r === 6)) continue;
        wkCands.push([f, r]);
      }
    }
    const [wkf, wkr] = pick(rng, wkCands);
    const wk = symSquare(wkf, wkr, sym);
    if (new Set([bk, wr, wq, wk]).size !== 4 || !kingsApart(wk, bk)) return null;
    placements = { [bk]: 'k', [wr]: 'R', [wq]: 'Q', [wk]: 'K' };
  }
  return { fen: buildFen(placements), goal: { type: 'checkmate' } };
}

const TEMPLATE_BUILDERS = {
  'mate-in-one-rook': buildMateInOneRook,
  'mate-in-one-queen': buildMateInOneQueen,
  'knight-fork': buildKnightFork,
  'safe-capture': buildSafeCapture,
  'pin-line': buildPinLine,
  'pawn-promote-race': buildPawnPromoteRace,
  'mate-ladder': buildMateLadder,
  'mate-kiss': buildMateKiss,
  'mate-smothered-basic': buildMateSmotheredBasic,
  'mate-in-two-rook': buildMateInTwoRook,
  'mate-in-two-queen': buildMateInTwoQueen,
  'pin-win': buildPinWin,
  'skewer-heavy': buildSkewerHeavy,
  'discovered-check': buildDiscoveredCheck,
  'remove-defender': buildRemoveDefender,
  'deflection-mate': buildDeflectionMate,
  'en-passant-win': buildEnPassantWin,
  'avoid-stalemate-win': buildAvoidStalemateWin,
};

const TEMPLATE_RULES = {
  'mate-ladder': { maxSolutions: 2, forbidStartCheck: true },
  'mate-kiss': { maxSolutions: 2, forbidStartCheck: true },
  'mate-smothered-basic': { maxSolutions: 2, forbidStartCheck: true },
  'mate-in-two-rook': { exactSteps: 2, forbidStartCheck: true },
  'mate-in-two-queen': { exactSteps: 2, forbidStartCheck: true },
  'pin-win': { maxSolutions: 2, forbidStartCheck: true },
  'skewer-heavy': { maxSolutions: 2, forbidStartCheck: true },
  'discovered-check': { maxSolutions: 4, forbidStartCheck: true },
  'remove-defender': { exactSteps: 2, firstMoveCapture: 'required', forbidStartCheck: true },
  'deflection-mate': { exactSteps: 2, firstMoveCapture: 'forbidden', forbidStartCheck: true },
  'en-passant-win': { requireEpSafe: true, forbidStartCheck: true },
  'avoid-stalemate-win': { maxSolutions: 2, requireStalemateTrap: true, forbidStartCheck: true },
};

export const TEMPLATES = Object.freeze([
  { id: 'mate-in-one-rook', knowledge: 'checkmate', piece: 'r', baseDifficulty: 1 },
  { id: 'mate-in-one-queen', knowledge: 'checkmate', piece: 'q', baseDifficulty: 1 },
  { id: 'knight-fork', knowledge: 'tactic-fork', piece: 'n', baseDifficulty: 2 },
  { id: 'safe-capture', knowledge: 'capture-safety', piece: 'q', baseDifficulty: 1 },
  { id: 'pin-line', knowledge: 'tactic-pin', piece: 'r', baseDifficulty: 2 },
  { id: 'pawn-promote-race', knowledge: 'endgame-promotion', piece: 'p', baseDifficulty: 2 },
  { id: 'mate-ladder', knowledge: 'endgame-mate', piece: 'r', baseDifficulty: 1 },
  { id: 'mate-kiss', knowledge: 'checkmate', piece: 'q', baseDifficulty: 1 },
  { id: 'mate-smothered-basic', knowledge: 'checkmate', piece: 'n', baseDifficulty: 2 },
  { id: 'mate-in-two-rook', knowledge: 'endgame-mate', piece: 'r', baseDifficulty: 3 },
  { id: 'mate-in-two-queen', knowledge: 'endgame-mate', piece: 'q', baseDifficulty: 2 },
  { id: 'pin-win', knowledge: 'tactic-pin', piece: 'b', baseDifficulty: 2 },
  { id: 'skewer-heavy', knowledge: 'tactic-skewer', piece: 'b', baseDifficulty: 2 },
  { id: 'discovered-check', knowledge: 'tactic-skewer', piece: 'n', baseDifficulty: 3 },
  { id: 'remove-defender', knowledge: 'tactic-combo', piece: 'r', baseDifficulty: 3 },
  { id: 'deflection-mate', knowledge: 'tactic-combo', piece: 'q', baseDifficulty: 3 },
  { id: 'en-passant-win', knowledge: 'pawn-capture', piece: 'p', baseDifficulty: 2 },
  { id: 'avoid-stalemate-win', knowledge: 'stalemate', piece: 'q', baseDifficulty: 2 },
]);

function countWinningFirstMoves(course, board, goal, rules = null) {
  const seen = new Set();
  const winningMoves = [];
  const allMoves = board.allMoves();
  const violates = (move) => {
    if (!rules) return false;
    if (rules.maxSolutions && seen.size > rules.maxSolutions) return true;
    if (rules.firstMoveCapture === 'required' && !move.captured) return true;
    if (rules.firstMoveCapture === 'forbidden' && move.captured) return true;
    return false;
  };
  if (goal.type === 'checkmate') {
    for (const candidate of allMoves) {
      const key = `${candidate.from}${candidate.to}`;
      if (seen.has(key)) continue;
      if (candidate.san?.endsWith('#')) {
        seen.add(key);
        winningMoves.push(candidate);
        if (violates(candidate))
          return { solutionCount: seen.size, legalMoveCount: allMoves.length, winningMoves, aborted: true };
      }
    }
    return { solutionCount: seen.size, legalMoveCount: allMoves.length, winningMoves, aborted: false };
  }
  if (goal.type === 'endgame-win' && (goal.target || 'checkmate') === 'checkmate' && (goal.maxMoves || 2) === 2) {
    const scratch = new RulesGame(board.fen).game;
    for (const candidate of allMoves) {
      const key = `${candidate.from}${candidate.to}`;
      if (seen.has(key)) continue;
      if (candidate.san?.endsWith('#')) {
        seen.add(key);
        winningMoves.push(candidate);
        if (violates(candidate))
          return { solutionCount: seen.size, legalMoveCount: allMoves.length, winningMoves, aborted: true };
        continue;
      }
      scratch.move(candidate);
      const replies = scratch.moves();
      let forced = replies.length > 0;
      for (const reply of replies) {
        scratch.move(reply);
        const mates = scratch.moves().some((san) => san.endsWith('#'));
        scratch.undo();
        if (!mates) {
          forced = false;
          break;
        }
      }
      scratch.undo();
      if (forced) {
        seen.add(key);
        winningMoves.push(candidate);
        if (violates(candidate))
          return { solutionCount: seen.size, legalMoveCount: allMoves.length, winningMoves, aborted: true };
      }
    }
    return { solutionCount: seen.size, legalMoveCount: allMoves.length, winningMoves, aborted: false };
  }
  for (const candidate of allMoves) {
    const key = `${candidate.from}${candidate.to}`;
    if (seen.has(key)) continue;
    if (goal.type === 'endgame-win') {
      const probe = board.clone();
      const res = attempt(course, probe, goal, candidate.from, candidate.to, candidate.promotion);
      if (res.status === 'solved' || res.status === 'moved') {
        seen.add(key);
        winningMoves.push(res.move || candidate);
        if (violates(res.move || candidate))
          return { solutionCount: seen.size, legalMoveCount: allMoves.length, winningMoves, aborted: true };
      }
    } else {
      const next = board.clone();
      const inCheckBefore = Boolean(next.inCheck);
      const played = next.move(candidate.from, candidate.to, candidate.promotion);
      if (played && goalMet(goal, next, played, { inCheckBefore, before: board })) {
        seen.add(key);
        winningMoves.push(played);
        if (violates(played))
          return { solutionCount: seen.size, legalMoveCount: allMoves.length, winningMoves, aborted: true };
      }
    }
  }
  return { solutionCount: seen.size, legalMoveCount: allMoves.length, winningMoves, aborted: false };
}

export function generatePuzzle(templateId, seed = 1) {
  const template = TEMPLATES.find((item) => item.id === templateId);
  const builder = TEMPLATE_BUILDERS[templateId];
  if (!template || !builder) throw new Error(`未知的题库模板：${templateId}`);
  const rules = TEMPLATE_RULES[templateId] || null;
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
    if (rules?.forbidStartCheck && board.inCheck) continue;
    if (spec.epSquare && board.epSquare !== spec.epSquare) continue;
    if (rules?.exactSteps === 2 && spec.goal.target === 'checkmate' && hasMateInOne(board)) continue;
    if (rules?.requireStalemateTrap && !hasStalemateMove(board)) continue;

    const id = `gen-${templateId}-${normalizedSeed}`;
    const piece = spec.piece || template.piece;
    const course = {
      id,
      mode: 'legal',
      piece,
      practice: { fen: spec.fen, goal: spec.goal },
      check: { fen: spec.fen, goal: { ...spec.goal } },
    };
    let path;
    let solutionCount;
    let legalMoveCount;
    let winningMoves;
    let aborted;
    if (rules?.exactSteps === 2) {
      ({ solutionCount, legalMoveCount, winningMoves, aborted } = countWinningFirstMoves(
        course,
        createBoard(course, 'practice'),
        course.practice.goal,
        rules,
      ));
      if (aborted || solutionCount < 1 || solutionCount >= legalMoveCount) continue;
      if (rules.maxSolutions && solutionCount > rules.maxSolutions) continue;
      if (rules.firstMoveCapture === 'required' && !winningMoves.every((m) => Boolean(m.captured))) continue;
      if (rules.firstMoveCapture === 'forbidden' && !winningMoves.every((m) => !m.captured)) continue;
      path = solve(course, createBoard(course, 'practice'), course.practice.goal);
      if (!path || path.length !== rules.exactSteps) continue;
    } else {
      path = solve(course, createBoard(course, 'practice'), course.practice.goal);
      if (!path || !path.length) continue;
      if (rules?.exactSteps && path.length !== rules.exactSteps) continue;
      if (rules?.firstMoveCapture === 'required' && !path[0].captured) continue;
      if (rules?.firstMoveCapture === 'forbidden' && path[0].captured) continue;
      if (rules?.requireEpSafe) {
        if (!path[0].flags?.includes('e')) continue;
        const afterEp = board.clone();
        afterEp.move(path[0].from, path[0].to, path[0].promotion);
        if (afterEp.game.isAttacked(path[0].to, 'b')) continue;
      }

      ({ solutionCount, legalMoveCount, winningMoves, aborted } = countWinningFirstMoves(
        course,
        createBoard(course, 'practice'),
        course.practice.goal,
        rules,
      ));
      if (aborted || solutionCount < 1 || solutionCount >= legalMoveCount) continue;
      if (rules?.maxSolutions && solutionCount > rules.maxSolutions) continue;
      if (rules?.firstMoveCapture === 'required' && !winningMoves.every((m) => Boolean(m.captured))) continue;
      if (rules?.firstMoveCapture === 'forbidden' && !winningMoves.every((m) => !m.captured)) continue;
    }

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
      piece,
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
