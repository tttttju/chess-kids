// Pure chess-to-visual causal derivation for board overlays. No DOM, no UI state.
import { pieceValue } from './rules.js';

const FILES = 'abcdefgh';
const SQUARE_RE = /^[a-h][1-8]$/;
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
const ALL_DIRS = [...ORTHO_DIRS, ...DIAG_DIRS];
const PROMO_RANK = { q: 0, r: 1, b: 2, n: 3 };

function isSquare(square) {
  return typeof square === 'string' && SQUARE_RE.test(square);
}

function squareToCoords(square) {
  return [FILES.indexOf(square[0]), Number(square[1]) - 1];
}

function coordsToSquare(file, rank) {
  return file >= 0 && file < 8 && rank >= 0 && rank < 8 ? `${FILES[file]}${rank + 1}` : null;
}

function isLegalBoard(board) {
  return Boolean(board?.game && typeof board.fen === 'string');
}

function rayDirectionsFor(pieceType) {
  if (pieceType === 'r') return ORTHO_DIRS;
  if (pieceType === 'b') return DIAG_DIRS;
  if (pieceType === 'q') return ALL_DIRS;
  return [];
}

function rayPieces(board, from, df, dr) {
  const [f0, r0] = squareToCoords(from);
  const hits = [];
  for (let step = 1; step < 8; step++) {
    const square = coordsToSquare(f0 + df * step, r0 + dr * step);
    if (!square) break;
    const piece = board.pieceAt(square);
    if (piece) hits.push({ square, piece });
  }
  return hits;
}

function simpleMove(move) {
  return {
    from: move.from,
    to: move.to,
    ...(move.promotion ? { promotion: move.promotion } : {}),
  };
}

function findKing(board, color) {
  for (const row of board.game.board()) {
    for (const cell of row) {
      if (cell && cell.color === color && cell.type === 'k') return cell.square;
    }
  }
  return null;
}

function piecesOfColor(board, color) {
  const result = [];
  for (const row of board.game.board()) {
    for (const cell of row) {
      if (cell && cell.color === color) result.push({ square: cell.square, piece: cell });
    }
  }
  return result;
}

function dedupeArrows(arrows) {
  const seen = new Set();
  const out = [];
  for (const arrow of arrows) {
    const key = `${arrow.from}:${arrow.to}:${arrow.tone}:${Boolean(arrow.dashed)}`;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(arrow);
  }
  return out;
}

function dedupeSquares(squares) {
  const seen = new Set();
  const out = [];
  for (const entry of squares) {
    const key = `${entry.square}:${entry.tone}`;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(entry);
  }
  return out;
}

function onSameLine(a, b, c) {
  const [fa, ra] = squareToCoords(a);
  const [fb, rb] = squareToCoords(b);
  const [fc, rc] = squareToCoords(c);
  const dx1 = fb - fa;
  const dy1 = rb - ra;
  const dx2 = fc - fa;
  const dy2 = rc - ra;
  return dx1 * dy2 - dy1 * dx2 === 0;
}

function isPseudoLegalMove(board, from, to) {
  if (!isSquare(from) || !isSquare(to) || from === to) return false;
  const piece = board.pieceAt(from);
  if (!piece) return false;
  const target = board.pieceAt(to);
  if (target && target.color === piece.color) return false;
  const [f0, r0] = squareToCoords(from);
  const [f1, r1] = squareToCoords(to);
  const df = f1 - f0;
  const dr = r1 - r0;
  const af = Math.abs(df);
  const ar = Math.abs(dr);
  switch (piece.type) {
    case 'p': {
      const dir = piece.color === 'w' ? 1 : -1;
      const startRank = piece.color === 'w' ? 1 : 6;
      if (df === 0 && dr === dir && !target) return true;
      if (df === 0 && dr === dir * 2 && r0 === startRank && !target) {
        const mid = coordsToSquare(f0, r0 + dir);
        return Boolean(mid && !board.pieceAt(mid));
      }
      if (af === 1 && dr === dir) {
        return Boolean(target || (isLegalBoard(board) && board.epSquare === to));
      }
      return false;
    }
    case 'n':
      return (af === 1 && ar === 2) || (af === 2 && ar === 1);
    case 'k':
      return af <= 1 && ar <= 1;
    case 'r':
    case 'b':
    case 'q': {
      const ortho = df === 0 || dr === 0;
      const diag = af === ar;
      if (piece.type === 'r' && !ortho) return false;
      if (piece.type === 'b' && !diag) return false;
      if (piece.type === 'q' && !ortho && !diag) return false;
      const sf = Math.sign(df);
      const sr = Math.sign(dr);
      const steps = Math.max(af, ar);
      for (let step = 1; step < steps; step++) {
        const sq = coordsToSquare(f0 + sf * step, r0 + sr * step);
        if (sq && board.pieceAt(sq)) return false;
      }
      return true;
    }
    default:
      return false;
  }
}

// Scenario 1: Hanging piece or unsafe capture — simulates the move on a clone
// and derives the best enemy counter-capture plus a non-destructive counter demo.
export function causalForUnsafeMove(board, from, to, promotion) {
  if (!isLegalBoard(board) || !isSquare(from) || !isSquare(to)) return null;
  const trial = board.clone();
  const played = trial.move(from, to, promotion);
  if (!played) return null;

  const isDoublePawnPush = played.piece === 'p' && Math.abs(Number(from[1]) - Number(to[1])) === 2;
  let captures = trial.allMoves().filter((reply) => reply.to === to);
  if (!captures.length && isDoublePawnPush) {
    captures = trial.allMoves().filter((reply) => reply.flags?.includes('e') && reply.to[0] === to[0]);
  }
  if (!captures.length) return null;

  // Deduplicate promotion variants from the same origin square (prefer queen).
  const byFrom = new Map();
  for (const reply of captures) {
    const existing = byFrom.get(reply.from);
    if (!existing || (PROMO_RANK[reply.promotion] ?? 9) < (PROMO_RANK[existing.promotion] ?? 9)) {
      byFrom.set(reply.from, reply);
    }
  }

  const movedVal = pieceValue({ type: played.promotion || played.piece });
  const capturedVal = played.captured ? pieceValue({ type: played.captured }) : 0;

  const scored = [...byFrom.values()].map((reply) => {
    const attackerVal = pieceValue({ type: reply.piece });
    const afterReply = trial.clone();
    afterReply.move(reply.from, reply.to, reply.promotion);
    const hasRecapture = afterReply.allMoves().some((back) => back.to === reply.to);
    const netLoss = hasRecapture ? movedVal - attackerVal - capturedVal : movedVal - capturedVal;
    return { reply, attackerVal, hasRecapture, netLoss };
  });

  scored.sort(
    (a, b) =>
      b.netLoss - a.netLoss ||
      Number(a.hasRecapture) - Number(b.hasRecapture) ||
      a.attackerVal - b.attackerVal ||
      a.reply.from.localeCompare(b.reply.from),
  );

  const best = scored[0];
  const shown = scored.slice(0, 2);
  return {
    kind: 'hang',
    arrows: dedupeArrows(shown.map(({ reply }) => ({ from: reply.from, to: reply.to, tone: 'danger' }))),
    squares: dedupeSquares([{ square: to, tone: 'danger' }]),
    counterDemo: {
      tryMove: simpleMove(played),
      replyMove: simpleMove(best.reply),
    },
  };
}

export function causalForPracticeHang(boardBefore, from, to, promotion) {
  return causalForUnsafeMove(boardBefore, from, to, promotion);
}

// Alternate helper when only the post-move board is available (no counterDemo).
export function causalForAttackedSquare(boardAfter, square) {
  if (!isLegalBoard(boardAfter) || !isSquare(square)) return null;
  const target = boardAfter.pieceAt(square);
  if (!target) return null;
  const enemy = target.color === 'w' ? 'b' : 'w';

  let attackerSquares;
  if (boardAfter.turn === enemy) {
    const captures = boardAfter.allMoves().filter((move) => move.to === square);
    const unique = [...new Set(captures.map((move) => move.from))];
    attackerSquares = unique.sort(
      (a, b) => pieceValue(boardAfter.pieceAt(a)) - pieceValue(boardAfter.pieceAt(b)) || a.localeCompare(b),
    );
  } else {
    attackerSquares = boardAfter.game
      .attackers(square, enemy)
      .sort((a, b) => pieceValue(boardAfter.pieceAt(a)) - pieceValue(boardAfter.pieceAt(b)) || a.localeCompare(b));
  }
  if (!attackerSquares.length) return null;
  return {
    kind: 'hang',
    arrows: dedupeArrows(attackerSquares.slice(0, 2).map((from) => ({ from, to: square, tone: 'danger' }))),
    squares: [{ square, tone: 'danger' }],
    counterDemo: null,
  };
}

// Scenario 2: Castling attempt blocked by enemy attack on king/transit square
// or by a piece sitting between king and rook.
export function causalForCastleBlocked(board, from, to) {
  if (!isLegalBoard(board) || !isSquare(from) || !isSquare(to)) return null;
  const piece = board.pieceAt(from);
  if (!piece || piece.type !== 'k') return null;

  const isWhite = piece.color === 'w';
  const expectedFrom = isWhite ? 'e1' : 'e8';
  if (from !== expectedFrom) return null;

  const kingsideTo = isWhite ? 'g1' : 'g8';
  const queensideTo = isWhite ? 'c1' : 'c8';
  if (to !== kingsideTo && to !== queensideTo) return null;

  const side = to === kingsideTo ? 'k' : 'q';
  const enemy = isWhite ? 'b' : 'w';
  const checkPath = isWhite
    ? side === 'k'
      ? ['e1', 'f1', 'g1']
      : ['e1', 'd1', 'c1']
    : side === 'k'
      ? ['e8', 'f8', 'g8']
      : ['e8', 'd8', 'c8'];
  const between = isWhite
    ? side === 'k'
      ? ['f1', 'g1']
      : ['d1', 'c1', 'b1']
    : side === 'k'
      ? ['f8', 'g8']
      : ['d8', 'c8', 'b8'];

  const attackArrows = [];
  const attackedSquares = [];
  for (const sq of checkPath) {
    const attackers = board.game.attackers(sq, enemy).sort((a, b) => a.localeCompare(b));
    if (!attackers.length) continue;
    attackedSquares.push({ square: sq, tone: 'danger' });
    for (const attacker of attackers) {
      attackArrows.push({ from: attacker, to: sq, tone: 'danger' });
    }
  }
  if (attackArrows.length) {
    return {
      kind: 'castle-blocked',
      arrows: dedupeArrows(attackArrows),
      squares: dedupeSquares(attackedSquares),
      counterDemo: null,
    };
  }

  const blockers = between.filter((sq) => Boolean(board.pieceAt(sq)));
  if (blockers.length) {
    return {
      kind: 'castle-blocked',
      arrows: [{ from, to: blockers[0], tone: 'block', dashed: true }],
      squares: dedupeSquares(blockers.map((square) => ({ square, tone: 'block' }))),
      counterDemo: null,
    };
  }

  return null;
}

// Scenario 3: Absolute pin — enemy sliding piece aligned with friendly piece and own king.
export function causalForPin(board, from) {
  if (!isLegalBoard(board) || !isSquare(from)) return null;
  const piece = board.pieceAt(from);
  if (!piece || piece.type === 'k') return null;

  const color = piece.color;
  const enemy = color === 'w' ? 'b' : 'w';
  const kingSquare = findKing(board, color);
  if (!kingSquare) return null;

  const [kf, kr] = squareToCoords(kingSquare);
  const [pf, pr] = squareToCoords(from);
  const df = pf - kf;
  const dr = pr - kr;
  if (df === 0 && dr === 0) return null;
  const ortho = df === 0 || dr === 0;
  const diag = Math.abs(df) === Math.abs(dr);
  if (!ortho && !diag) return null;

  const sf = Math.sign(df);
  const sr = Math.sign(dr);
  const hits = rayPieces(board, kingSquare, sf, sr);
  if (hits.length < 2 || hits[0].square !== from) return null;

  const pinner = hits[1];
  if (pinner.piece.color !== enemy) return null;
  const validSlider = ortho
    ? pinner.piece.type === 'r' || pinner.piece.type === 'q'
    : pinner.piece.type === 'b' || pinner.piece.type === 'q';
  if (!validSlider) return null;

  return {
    kind: 'pin',
    arrows: [
      { from: pinner.square, to: from, tone: 'block', dashed: true },
      { from, to: kingSquare, tone: 'block', dashed: true },
    ],
    squares: [
      { square: from, tone: 'pin' },
      { square: kingSquare, tone: 'danger' },
    ],
    counterDemo: null,
  };
}

// Scenario 4: In check — highlights every checking enemy piece pointing to the king.
export function causalForCheck(board) {
  if (!isLegalBoard(board) || !board.inCheck) return null;
  const color = board.turn;
  const enemy = color === 'w' ? 'b' : 'w';
  const kingSquare = findKing(board, color);
  if (!kingSquare) return null;

  const checkers = board.game.attackers(kingSquare, enemy).sort((a, b) => a.localeCompare(b));
  if (!checkers.length) return null;

  return {
    kind: 'check',
    arrows: checkers.map((from) => ({ from, to: kingSquare, tone: 'danger' })),
    squares: dedupeSquares([
      ...checkers.map((square) => ({ square, tone: 'danger' })),
      { square: kingSquare, tone: 'danger' },
    ]),
    counterDemo: null,
  };
}

// Scenario 5: Sliding piece blocked along ray — works on both DiagramBoard and RulesGame.
export function causalForBlockedRay(board, from, to) {
  if (!board || typeof board.pieceAt !== 'function' || !isSquare(from) || !isSquare(to) || from === to) return null;
  const piece = board.pieceAt(from);
  if (!piece || !['r', 'b', 'q'].includes(piece.type)) return null;

  const [f0, r0] = squareToCoords(from);
  const [f1, r1] = squareToCoords(to);
  const df = f1 - f0;
  const dr = r1 - r0;
  const ortho = df === 0 || dr === 0;
  const diag = Math.abs(df) === Math.abs(dr);
  if (piece.type === 'r' && !ortho) return null;
  if (piece.type === 'b' && !diag) return null;
  if (piece.type === 'q' && !ortho && !diag) return null;

  const sf = Math.sign(df);
  const sr = Math.sign(dr);
  const steps = Math.max(Math.abs(df), Math.abs(dr));
  for (let step = 1; step < steps; step++) {
    const sq = coordsToSquare(f0 + sf * step, r0 + sr * step);
    if (sq && board.pieceAt(sq)) {
      return {
        kind: 'blocked-ray',
        arrows: [{ from, to: sq, tone: 'block', dashed: true }],
        squares: [{ square: sq, tone: 'block' }],
        counterDemo: null,
      };
    }
  }
  return null;
}

function isThreatenedTarget(board, attackerPiece, targetSquare, targetPiece, enemyColor) {
  if (targetPiece.type === 'k') return true;
  if (pieceValue(targetPiece) > pieceValue(attackerPiece)) return true;
  return board.game.attackers(targetSquare, enemyColor).length === 0;
}

function targetSortWeight(piece) {
  return piece.type === 'k' ? 100 : pieceValue(piece);
}

// Scenario 6: Tactic solved celebration — draws golden tactical arrows to true targets.
export function causalForTacticSuccess({ boardBefore, boardAfter, goal, move }) {
  if (goal?.type !== 'tactic' || !isLegalBoard(boardAfter) || !isSquare(move?.to)) return null;
  const moved = boardAfter.pieceAt(move.to);
  if (!moved) return null;

  const moverColor = moved.color;
  const enemyColor = moverColor === 'w' ? 'b' : 'w';
  const enemies = piecesOfColor(boardAfter, enemyColor);

  switch (goal.kind) {
    case 'fork': {
      const targets = enemies
        .filter(({ square, piece }) => {
          if (piece.type === 'p' && !goal.includePawns && !goal.targets?.includes(square)) return false;
          if (!boardAfter.game.attackers(square, moverColor).includes(move.to)) return false;
          return isThreatenedTarget(boardAfter, moved, square, piece, enemyColor);
        })
        .sort((a, b) => targetSortWeight(b.piece) - targetSortWeight(a.piece) || a.square.localeCompare(b.square));
      if (targets.length < 2) return null;
      return {
        kind: 'tactic-success',
        arrows: targets.map(({ square }) => ({ from: move.to, to: square, tone: 'tactic' })),
        squares: dedupeSquares([
          { square: move.to, tone: 'tactic' },
          ...targets.map(({ square }) => ({ square, tone: 'tactic' })),
        ]),
        counterDemo: null,
      };
    }

    case 'pin': {
      for (const [df, dr] of rayDirectionsFor(moved.type)) {
        const hits = rayPieces(boardAfter, move.to, df, dr);
        if (hits.length < 2) continue;
        const [front, back] = hits;
        if (front.piece.color !== enemyColor || front.piece.type === 'k' || back.piece.color !== enemyColor) continue;
        if (back.piece.type !== 'k' && pieceValue(back.piece) <= pieceValue(front.piece)) continue;
        if (goal.pinned && front.square !== goal.pinned) continue;
        if (goal.behind && back.square !== goal.behind) continue;
        return {
          kind: 'tactic-success',
          arrows: [
            { from: move.to, to: front.square, tone: 'tactic' },
            { from: front.square, to: back.square, tone: 'tactic' },
          ],
          squares: [
            { square: front.square, tone: 'tactic' },
            { square: back.square, tone: 'tactic' },
          ],
          counterDemo: null,
        };
      }
      return null;
    }

    case 'skewer': {
      for (const [df, dr] of rayDirectionsFor(moved.type)) {
        const hits = rayPieces(boardAfter, move.to, df, dr);
        if (hits.length < 2) continue;
        const [front, back] = hits;
        if (front.piece.color !== enemyColor || back.piece.color !== enemyColor) continue;
        if (front.piece.type !== 'k' && pieceValue(front.piece) < 5) continue;
        if (back.piece.type === 'p' && !goal.includePawns && goal.behind !== back.square) continue;
        if (front.piece.type !== 'k' && pieceValue(front.piece) <= pieceValue(back.piece)) continue;
        if (goal.front && front.square !== goal.front) continue;
        if (goal.behind && back.square !== goal.behind) continue;
        return {
          kind: 'tactic-success',
          arrows: [
            { from: move.to, to: front.square, tone: 'tactic' },
            { from: front.square, to: back.square, tone: 'tactic' },
          ],
          squares: [
            { square: front.square, tone: 'tactic' },
            { square: back.square, tone: 'tactic' },
          ],
          counterDemo: null,
        };
      }
      return null;
    }

    case 'discovered': {
      if (!isLegalBoard(boardBefore)) return null;
      const otherAllies = piecesOfColor(boardAfter, moverColor).filter(
        ({ square }) => square !== move.to && square !== move.from,
      );
      const discoveredHits = [];
      for (const { square: sSq, piece: sPiece } of otherAllies) {
        for (const { square: tSq, piece: tPiece } of enemies) {
          if (tPiece.type === 'p' && !goal.includePawns && tSq !== goal.target) continue;
          if (!boardAfter.game.attackers(tSq, moverColor).includes(sSq)) continue;
          if (boardBefore.game.attackers(tSq, moverColor).includes(sSq)) continue;
          const isExplicit = goal.target === tSq;
          discoveredHits.push({
            slider: sSq,
            target: tSq,
            weight:
              (isExplicit ? 1000 : 0) +
              targetSortWeight(tPiece) +
              (isThreatenedTarget(boardAfter, sPiece, tSq, tPiece, enemyColor) ? 20 : 0),
          });
        }
      }
      if (!discoveredHits.length) return null;
      discoveredHits.sort((a, b) => b.weight - a.weight || a.target.localeCompare(b.target));
      const primary = discoveredHits[0];

      const arrows = [{ from: primary.slider, to: primary.target, tone: 'tactic' }];
      const squares = [{ square: primary.target, tone: 'tactic' }];

      const moverTargets = enemies
        .filter(
          ({ square, piece }) =>
            square !== primary.target &&
            (piece.type !== 'p' || goal.includePawns) &&
            boardAfter.game.attackers(square, moverColor).includes(move.to) &&
            isThreatenedTarget(boardAfter, moved, square, piece, enemyColor),
        )
        .sort((a, b) => targetSortWeight(b.piece) - targetSortWeight(a.piece) || a.square.localeCompare(b.square));
      if (moverTargets.length) {
        arrows.push({ from: move.to, to: moverTargets[0].square, tone: 'tactic' });
        squares.push({ square: moverTargets[0].square, tone: 'tactic' });
      }

      return {
        kind: 'tactic-success',
        arrows: dedupeArrows(arrows),
        squares: dedupeSquares(squares),
        counterDemo: null,
      };
    }

    default:
      return null;
  }
}

// Stuck piece selection helper (e.g. tapping a pinned white piece with 0 legal moves).
export function deriveStuckPieceCausal(board, square) {
  if (!isLegalBoard(board) || !isSquare(square)) return null;
  if (board.legalMoves(square).length > 0) return null;
  const pin = causalForPin(board, square);
  if (pin) return pin;
  if (board.inCheck) return causalForCheck(board);
  return null;
}

const HANG_REASONS = new Set(['tacticHung', 'principleHung', 'endgameUnsafePromote']);

// Top-level lesson dispatcher for rejected attempts and solved tactic moves.
export function deriveLessonCausal({ boardBefore, boardAfter, goal, from, to, promotion, result } = {}) {
  if (!result || !boardBefore) return null;

  if (result.status === 'solved') {
    if (goal?.type === 'tactic') {
      return causalForTacticSuccess({ boardBefore, boardAfter, goal, move: result.move });
    }
    return null;
  }

  if (result.status === 'not-goal' || result.status === 'limit') {
    if (goal?.type === 'safe-capture' || HANG_REASONS.has(result.reason) || goal?.type === 'defend') {
      return causalForUnsafeMove(boardBefore, from, to, promotion);
    }
    return null;
  }

  if (result.status === 'illegal') {
    if (isLegalBoard(boardBefore)) {
      const castle = causalForCastleBlocked(boardBefore, from, to);
      if (castle) return castle;

      if (boardBefore.inCheck) {
        const check = causalForCheck(boardBefore);
        if (check) return check;
      }

      const pin = causalForPin(boardBefore, from);
      if (pin) {
        const kingSquare = findKing(boardBefore, boardBefore.pieceAt(from).color);
        const offPinLine = Boolean(kingSquare && isSquare(to) && !onSameLine(kingSquare, from, to));
        if (offPinLine && (boardBefore.legalMoves(from).length === 0 || isPseudoLegalMove(boardBefore, from, to))) {
          return pin;
        }
      }
    }

    return causalForBlockedRay(boardBefore, from, to);
  }

  return null;
}
