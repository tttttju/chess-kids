// Teaching logic shared by every lesson: goal checks, the solver behind clues and
// demonstrations, move attempts and replay of saved moves. It holds no UI state.
import { DiagramBoard } from './diagram.js';
import { RulesGame, pieceValue } from './rules.js';
import { lessons, pieces } from './courses.js';
import { text } from './text.js';

export function createBoard(course, phase) {
  const setup = course[phase];
  return course.mode === 'legal' ? new RulesGame(setup.fen) : new DiagramBoard(setup.board);
}

// Which phase a goal belongs to; tolerant of ad-hoc course objects in tests.
const setupFor = (course, goal) => (course.practice?.goal === goal ? course.practice : course.check);

// `board` is the position after `move` was played; `context.inCheckBefore` records
// whether the mover was in check before the move (capture-checker goals).
// Whether black can win material on a square (attacked and either undefended or
// only defended by a costlier piece). Used to reject "protect the knight" moves
// whose protector is itself taken at once, such as Rc1 walking into Bxc1 next to
// the defended knight.
function losesPiece(board, square) {
  const attackers = board.game.attackers(square, 'b');
  if (!attackers.length) return false;
  const defenders = board.game.attackers(square, 'w');
  if (!defenders.length) return true;
  const cheapest = Math.min(...attackers.map((from) => pieceValue(board.game.get(from))));
  return cheapest < pieceValue(board.game.get(square));
}

const SQUARE_FILES = 'abcdefgh';
const CENTER_SQUARES = new Set(['d4', 'e4', 'd5', 'e5']);
const MAX_ENDGAME_NODES = 25000;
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

const squareToCoords = (square) => [SQUARE_FILES.indexOf(square[0]), Number(square[1]) - 1];
const coordsToSquare = (file, rank) =>
  file >= 0 && file < 8 && rank >= 0 && rank < 8 ? `${SQUARE_FILES[file]}${rank + 1}` : null;
const rayDirectionsFor = (pieceType) =>
  pieceType === 'r'
    ? ORTHO_DIRS
    : pieceType === 'b'
      ? DIAG_DIRS
      : pieceType === 'q'
        ? [...ORTHO_DIRS, ...DIAG_DIRS]
        : [];
const positionKey = (chess) => chess.fen().split(' ').slice(0, 4).join(' ');
const uciOf = (move) => `${move.from}${move.to}${move.promotion || ''}`;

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

function captureRefutedOnChess(chess, square, capturedType = null, rejectEqualTrade = false) {
  const moved = chess.get(square);
  if (!moved || !chess.isAttacked(square, 'b')) return false;
  const captures = chess.moves({ verbose: true }).filter((reply) => reply.to === square);
  const capturedVal = capturedType ? pieceValue({ type: capturedType }) : 0;
  for (const reply of captures) {
    chess.move(reply);
    const hasRecapture = chess.moves({ verbose: true }).some((back) => back.to === square);
    chess.undo();
    if (rejectEqualTrade && !capturedType) {
      if (!hasRecapture || pieceValue({ type: reply.piece }) <= pieceValue(moved)) return true;
      continue;
    }
    const netLoss = hasRecapture
      ? pieceValue(moved) - pieceValue({ type: reply.piece }) - capturedVal
      : pieceValue(moved) - capturedVal;
    if (netLoss > 0) return true;
  }
  return false;
}

function losesNetMaterialOn(board, square, capturedType = null) {
  if (!board.game || !board.game.isAttacked(square, 'b')) return false;
  return captureRefutedOnChess(new RulesGame(board.fen).game, square, capturedType, false);
}

function tacticRefutedByCapture(board, square, capturedType = null) {
  if (!board.game || !board.game.isAttacked(square, 'b')) return false;
  return captureRefutedOnChess(new RulesGame(board.fen).game, square, capturedType, true);
}

function blackSquares(board) {
  const result = [];
  for (const row of board.game.board()) {
    for (const cell of row) {
      if (cell && cell.color === 'b') result.push({ square: cell.square, piece: cell });
    }
  }
  return result;
}

function whiteSquares(board) {
  const result = [];
  for (const row of board.game.board()) {
    for (const cell of row) {
      if (cell && cell.color === 'w') result.push({ square: cell.square, piece: cell });
    }
  }
  return result;
}

function isThreatenedTarget(board, attackerSquare, attackerPiece, targetSquare, targetPiece) {
  if (targetPiece.type === 'k') return true;
  if (pieceValue(targetPiece) > pieceValue(attackerPiece)) return true;
  return board.game.attackers(targetSquare, 'b').length === 0;
}

function evaluateTactic(goal, board, move, context = {}) {
  if (!board.game) return { met: false, reason: null };
  if (tacticRefutedByCapture(board, move.to, move.captured)) return { met: false, reason: 'tacticHung' };
  const moved = board.pieceAt(move.to);
  if (!moved) return { met: false, reason: null };
  const blacks = blackSquares(board);
  switch (goal.kind) {
    case 'fork': {
      const threatened = blacks
        .filter(({ square, piece }) => {
          if (piece.type === 'p' && !goal.includePawns && !goal.targets?.includes(square)) return false;
          if (!board.game.attackers(square, 'w').includes(move.to)) return false;
          return isThreatenedTarget(board, move.to, moved, square, piece);
        })
        .map(({ square }) => square);
      const met = goal.targets
        ? goal.targets.every((square) => threatened.includes(square))
        : threatened.length >= (goal.minTargets || 2);
      return met ? { met: true, reason: null } : { met: false, reason: 'tacticNotDouble' };
    }
    case 'pin': {
      for (const [df, dr] of rayDirectionsFor(move.piece)) {
        const hits = rayPieces(board, move.to, df, dr);
        if (hits.length < 2) continue;
        const [front, back] = hits;
        if (front.piece.color !== 'b' || front.piece.type === 'k' || back.piece.color !== 'b') continue;
        if (back.piece.type !== 'k' && pieceValue(back.piece) <= pieceValue(front.piece)) continue;
        if (goal.pinned && front.square !== goal.pinned) continue;
        if (goal.behind && back.square !== goal.behind) continue;
        return { met: true, reason: null };
      }
      return { met: false, reason: 'tacticNotPin' };
    }
    case 'skewer': {
      for (const [df, dr] of rayDirectionsFor(move.piece)) {
        const hits = rayPieces(board, move.to, df, dr);
        if (hits.length < 2) continue;
        const [front, back] = hits;
        if (front.piece.color !== 'b' || back.piece.color !== 'b') continue;
        if (front.piece.type !== 'k' && pieceValue(front.piece) < 5) continue;
        if (back.piece.type === 'p' && !goal.includePawns && goal.behind !== back.square) continue;
        if (front.piece.type !== 'k' && pieceValue(front.piece) <= pieceValue(back.piece)) continue;
        if (goal.front && front.square !== goal.front) continue;
        if (goal.behind && back.square !== goal.behind) continue;
        return { met: true, reason: null };
      }
      return { met: false, reason: 'tacticNotSkewer' };
    }
    case 'discovered': {
      const before = context.before;
      if (!before?.game) return { met: false, reason: 'tacticNotDiscovered' };
      const otherWhites = whiteSquares(board).filter(({ square }) => square !== move.to && square !== move.from);
      let revealedCheck = false;
      for (const { square: sSq, piece: sPiece } of otherWhites) {
        for (const { square: tSq, piece: tPiece } of blacks) {
          if (tPiece.type === 'p' && !goal.includePawns && tSq !== goal.target) continue;
          if (!board.game.attackers(tSq, 'w').includes(sSq)) continue;
          if (before.game.attackers(tSq, 'w').includes(sSq)) continue;
          const moverThreatensOther = blacks.some(
            ({ square: t2, piece: p2 }) =>
              t2 !== tSq &&
              (p2.type !== 'p' || goal.includePawns) &&
              board.game.attackers(t2, 'w').includes(move.to) &&
              isThreatenedTarget(board, move.to, moved, t2, p2),
          );
          if (goal.requireDouble) {
            if (tPiece.type === 'k' && board.inCheck) {
              revealedCheck = true;
              const capturedValuable = Boolean(move.captured && (move.captured !== 'p' || goal.includePawns));
              if (moverThreatensOther || capturedValuable) return { met: true, reason: null };
            }
            continue;
          }
          const uncoveredThreat = isThreatenedTarget(board, sSq, sPiece, tSq, tPiece);
          if (board.inCheck || moverThreatensOther || uncoveredThreat) return { met: true, reason: null };
        }
      }
      return { met: false, reason: revealedCheck ? 'tacticNotDouble' : 'tacticNotDiscovered' };
    }
    default:
      throw new Error(`未知的战术类型：${goal.kind}`);
  }
}

const isRimKnight = (move) => move.piece === 'n' && (move.to[0] === 'a' || move.to[0] === 'h');

function blocksUnmovedCenterPawn(board, move) {
  if (move.piece === 'p') return false;
  const d2 = board.pieceAt('d2');
  const e2 = board.pieceAt('e2');
  return (
    (move.to === 'd3' && d2?.type === 'p' && d2.color === 'w') ||
    (move.to === 'e3' && e2?.type === 'p' && e2.color === 'w')
  );
}

function evaluatePrinciple(goal, board, move, context = {}) {
  if (!board.game) return { met: false, reason: null };
  if (goal.requireSafe !== false && losesNetMaterialOn(board, move.to, move.captured)) {
    return { met: false, reason: 'principleHung' };
  }
  if ((goal.kind === 'center' || goal.kind === 'develop') && move.piece === 'q' && move.from === 'd1') {
    return { met: false, reason: 'principleEarlyQueen' };
  }
  switch (goal.kind) {
    case 'center': {
      if (isRimKnight(move)) return { met: false, reason: 'principleRimKnight' };
      if (blocksUnmovedCenterPawn(board, move)) return { met: false, reason: 'principleBlocksCenter' };
      const pawnToCenter = move.piece === 'p' && CENTER_SQUARES.has(move.to);
      const minorControlsCenter =
        (move.piece === 'n' || move.piece === 'b') &&
        move.from[1] === '1' &&
        [...CENTER_SQUARES].some((square) => board.game.attackers(square, 'w').includes(move.to));
      return pawnToCenter || minorControlsCenter
        ? { met: true, reason: null }
        : { met: false, reason: 'principleNotCenter' };
    }
    case 'develop': {
      if (move.piece !== 'n' && move.piece !== 'b') return { met: false, reason: 'principleNotMinor' };
      if (goal.forbidRepeat !== false && move.from[1] !== '1') return { met: false, reason: 'principleRepeatPiece' };
      if (move.to[1] === '1') return { met: false, reason: 'principleNotMinor' };
      if (isRimKnight(move)) return { met: false, reason: 'principleRimKnight' };
      if (blocksUnmovedCenterPawn(board, move)) return { met: false, reason: 'principleBlocksCenter' };
      return { met: true, reason: null };
    }
    case 'king-safety': {
      if (/[kq]/.test(move.flags || '')) return { met: true, reason: null };
      const canCastleNow = context.before?.allMoves().some((item) => /[kq]/.test(item.flags || ''));
      if (canCastleNow) return { met: false, reason: 'principleKingSafety' };
      const rights = context.before?.fen?.split(' ')[2] || '';
      const clearsK = rights.includes('K') && (move.from === 'f1' || move.from === 'g1');
      const clearsQ = rights.includes('Q') && (move.from === 'b1' || move.from === 'c1' || move.from === 'd1');
      if ((move.piece === 'n' || move.piece === 'b') && (clearsK || clearsQ)) {
        if (isRimKnight(move)) return { met: false, reason: 'principleRimKnight' };
        if (blocksUnmovedCenterPawn(board, move)) return { met: false, reason: 'principleBlocksCenter' };
        return { met: true, reason: null };
      }
      return { met: false, reason: 'principleKingSafety' };
    }
    default:
      throw new Error(`未知的开局原则类型：${goal.kind}`);
  }
}

function immediateWinChess(target, goalPiece, chess, move) {
  if (target === 'checkmate') return chess.isCheckmate();
  if (target === 'promote-safe') {
    if (!move.promotion || (goalPiece && move.promotion !== goalPiece)) return false;
    if (chess.isCheckmate()) return true;
    return !captureRefutedOnChess(chess, move.to, 0, false);
  }
  throw new Error(`未知的残局目标：${target}`);
}

function evaluateEndgameImmediate(goal, board, move) {
  if (!board.game) return { met: false, reason: null };
  const target = goal.target || 'checkmate';
  if (target === 'checkmate') return { met: board.status?.result === 'checkmate', reason: null };
  if (target === 'promote-safe') {
    if (!move.promotion || (goal.piece && move.promotion !== goal.piece)) return { met: false, reason: null };
    if (board.game.isCheckmate()) return { met: true, reason: null };
    if (losesNetMaterialOn(board, move.to, 0)) return { met: false, reason: 'endgameUnsafePromote' };
    return { met: true, reason: null };
  }
  throw new Error(`未知的残局目标：${target}`);
}

function movePriority(move) {
  let score = 0;
  if (move.promotion) score += 30;
  if (move.captured) score += 20;
  if (move.san?.includes('#')) score += 100;
  else if (move.san?.includes('+')) score += 10;
  return score;
}

function orderedMoves(chess) {
  return chess
    .moves({ verbose: true })
    .sort((a, b) => movePriority(b) - movePriority(a) || uciOf(a).localeCompare(uciOf(b)));
}

function canForceEndgameWin(chess, target, goalPiece, pliesLeft, tt, budget) {
  if (pliesLeft <= 0) return false;
  if (budget.nodes >= budget.limit) {
    budget.exhausted = true;
    return false;
  }
  if (pliesLeft === 1 && target === 'checkmate') {
    budget.nodes++;
    if (chess.turn() === 'w') return chess.moves().some((san) => san.endsWith('#'));
    const replies = chess.moves();
    if (!replies.length) return false;
    for (const reply of replies) {
      chess.move(reply);
      const stillForced = chess.moves().some((san) => san.endsWith('#'));
      chess.undo();
      if (!stillForced) return false;
    }
    return true;
  }
  const key = `${positionKey(chess)}|${pliesLeft}`;
  if (tt.has(key)) return tt.get(key);
  budget.nodes++;
  const moves = orderedMoves(chess);
  if (chess.turn() === 'w') {
    for (const candidate of moves) {
      const played = chess.move(candidate);
      let won = immediateWinChess(target, goalPiece, chess, played);
      if (!won && pliesLeft > 1 && !chess.isStalemate() && !chess.isInsufficientMaterial()) {
        won = canForceEndgameWin(chess, target, goalPiece, pliesLeft - 1, tt, budget);
      }
      chess.undo();
      if (won) {
        if (!budget.exhausted) tt.set(key, true);
        return true;
      }
    }
    if (!budget.exhausted) tt.set(key, false);
    return false;
  }
  if (!moves.length) {
    if (!budget.exhausted) tt.set(key, false);
    return false;
  }
  for (const reply of moves) {
    chess.move(reply);
    const stillForced =
      !chess.isStalemate() &&
      !chess.isInsufficientMaterial() &&
      canForceEndgameWin(chess, target, goalPiece, pliesLeft, tt, budget);
    chess.undo();
    if (!stillForced) {
      if (!budget.exhausted) tt.set(key, false);
      return false;
    }
  }
  if (!budget.exhausted) tt.set(key, true);
  return true;
}

function minMovesToForceWin(chess, target, goalPiece, maxPlies, tt, budget) {
  for (let depth = 1; depth <= maxPlies; depth++) {
    if (canForceEndgameWin(chess, target, goalPiece, depth, tt, budget)) return depth;
  }
  return Infinity;
}

function chooseEndgameReply(board, goal, remainingWhiteMoves, tt = new Map()) {
  const scratch = new RulesGame(board.fen).game;
  const target = goal.target || 'checkmate';
  const moves = scratch.moves({ verbose: true }).sort((a, b) => uciOf(a).localeCompare(uciOf(b)));
  let bestReply = null;
  let bestDist = -1;
  for (const reply of moves) {
    scratch.move(reply);
    const dist =
      scratch.isStalemate() || scratch.isInsufficientMaterial()
        ? Infinity
        : minMovesToForceWin(scratch, target, goal.piece, remainingWhiteMoves, tt, {
            nodes: 0,
            limit: MAX_ENDGAME_NODES,
            exhausted: false,
          });
    scratch.undo();
    if (dist === Infinity) return { forced: false, reply };
    if (dist > bestDist) {
      bestDist = dist;
      bestReply = reply;
    }
  }
  return { forced: Boolean(bestReply), reply: bestReply, dist: bestDist };
}

const PROMO_ORDER = { q: 0, r: 1, n: 2, b: 3 };
const whiteMoveCmp = (a, b) =>
  a.from.localeCompare(b.from) ||
  a.to.localeCompare(b.to) ||
  (PROMO_ORDER[a.promotion] ?? 9) - (PROMO_ORDER[b.promotion] ?? 9);

function solveEndgame(board, goal, remainingWhiteMoves) {
  const target = goal.target || 'checkmate';
  const probe = board.clone();
  const tt = new Map();
  const path = [];
  let rem = remainingWhiteMoves;
  while (rem > 0) {
    const scratch = new RulesGame(probe.fen).game;
    const moves = scratch.moves({ verbose: true }).sort(whiteMoveCmp);
    let best = null;
    if (target === 'checkmate') {
      best = moves.find((candidate) => candidate.san?.endsWith('#')) || null;
    } else {
      for (const candidate of moves) {
        const played = scratch.move(candidate);
        const immediate = immediateWinChess(target, goal.piece, scratch, played);
        scratch.undo();
        if (immediate) {
          best = candidate;
          break;
        }
      }
    }
    if (best) {
      path.push(play(probe, best));
      return path;
    }
    for (let depth = 2; depth <= rem && !best; depth++) {
      for (const candidate of moves) {
        scratch.move(candidate);
        const forced =
          target === 'checkmate' && depth === 2
            ? canForceEndgameWin(scratch, target, goal.piece, 1, tt, {
                nodes: 0,
                limit: MAX_ENDGAME_NODES,
                exhausted: false,
              })
            : !scratch.isStalemate() &&
              !scratch.isInsufficientMaterial() &&
              canForceEndgameWin(scratch, target, goal.piece, depth - 1, tt, {
                nodes: 0,
                limit: MAX_ENDGAME_NODES,
                exhausted: false,
              });
        scratch.undo();
        if (forced) {
          best = candidate;
          break;
        }
      }
    }
    if (!best) return null;
    path.push(play(probe, best));
    const reply = chooseEndgameReply(probe, goal, rem - 1, tt);
    if (!reply.forced || !reply.reply) return null;
    play(probe, reply.reply);
    rem--;
  }
  return null;
}

const stripCheck = (san) => String(san || '').replace(/[+#]+$/, '');
const sanMatches = (actual, expected) =>
  /[+#]$/.test(expected) ? actual === expected : stripCheck(actual) === expected;

function evaluateNotation(goal, board, move, context = {}) {
  if (!board.game) return { met: false, reason: null };
  if (goal.kind === 'choose-san') {
    const met =
      move.from === goal.from &&
      move.to === goal.to &&
      (!goal.promotion || move.promotion === goal.promotion) &&
      sanMatches(move.san, goal.san);
    return { met, reason: met ? null : 'notationPickChoice' };
  }
  if (goal.kind === 'play-san') {
    if (sanMatches(move.san, goal.san)) return { met: true, reason: null };
    const expected = context.before?.allMoves().find((item) => sanMatches(item.san, goal.san));
    if (expected && /[kq]/.test(expected.flags || '')) return { met: false, reason: 'notationNeedsCastle' };
    if (goal.san.includes('x') && !move.captured) return { met: false, reason: 'notationNeedsCapture' };
    if (goal.san.includes('=') && expected && move.promotion !== expected.promotion) {
      return { met: false, reason: 'notationWrongPromotion' };
    }
    if (expected && move.piece !== expected.piece) return { met: false, reason: 'notationWrongPiece' };
    return { met: false, reason: 'notationWrongSquare' };
  }
  throw new Error(`未知的记谱目标类型：${goal.kind}`);
}

export function notationChoiceReason(choice, goal) {
  const expected = goal?.san || '';
  if (expected.startsWith('O-') || expected.includes('=')) return 'notationChoiceSpecial';
  const pieceOf = (san) => san.match(/^[KQRBN]/)?.[0] || '';
  const squareOf = (san) => san.match(/[a-h][1-8]/)?.[0] || '';
  if (pieceOf(String(choice || '')) !== pieceOf(expected)) return 'notationChoicePiece';
  if (squareOf(String(choice || '')) !== squareOf(expected)) return 'notationChoiceSquare';
  return 'notationChoiceGeneric';
}

export function evaluateGoal(goal, board, move, context = {}) {
  if (!move) return { met: false, reason: null };
  const flags = move.flags || '';
  switch (goal.type) {
    case 'reach':
      return { met: move.to === goal.square && (!goal.piece || move.piece === goal.piece), reason: null };
    case 'capture':
      return { met: Boolean(move.captured) && (!goal.square || move.to === goal.square), reason: null };
    case 'escape-check':
      return { met: true, reason: null }; // Only legal moves are played, and the lesson starts in check.
    case 'safe-capture':
      return {
        met: Boolean(move.captured) && Boolean(board.game) && !board.game.isAttacked(move.to, board.turn),
        reason: null,
      };
    case 'capture-checker':
      // In check, every legal capture removes the checking piece: contact checks
      // cannot be blocked and the line to a line-piece checker is empty.
      return { met: Boolean(move.captured) && Boolean(context.inCheckBefore), reason: null };
    case 'defend': {
      if (!board.game) return { met: false, reason: null };
      const at = move.from === goal.square ? move.to : goal.square;
      const occupant = board.pieceAt(at);
      if (!occupant || occupant.color !== 'w') return { met: false, reason: null };
      // Being attacked is fine as long as a white piece can take back at once,
      // and that protector must not itself be left hanging.
      if (!board.game.isAttacked(at, board.turn)) return { met: true, reason: null };
      const defenders = board.game.attackers(at, 'w');
      if (!defenders.length) return { met: false, reason: null };
      return { met: defenders.every((square) => !losesPiece(board, square)), reason: null };
    }
    case 'checkmate':
      return { met: board.status?.result === 'checkmate', reason: null };
    case 'draw':
      return { met: board.status?.result === goal.result, reason: null };
    case 'promote':
      return { met: Boolean(move.promotion) && (!goal.piece || move.promotion === goal.piece), reason: null };
    case 'castle':
      return { met: /[kq]/.test(flags), reason: null };
    case 'en-passant':
      return { met: flags.includes('e'), reason: null };
    case 'claim-draw':
      return { met: false, reason: null }; // Completed from the panel once the claim is available.
    case 'tactic':
      return evaluateTactic(goal, board, move, context);
    case 'principle':
      return evaluatePrinciple(goal, board, move, context);
    case 'endgame-win':
      return evaluateEndgameImmediate(goal, board, move);
    case 'notation':
      return evaluateNotation(goal, board, move, context);
    default:
      throw new Error(`未知的目标类型：${goal.type}`);
  }
}

export function goalMet(goal, board, move, context = {}) {
  return evaluateGoal(goal, board, move, context).met;
}

// Claim-type goals finish through the panel button: true once the position allows it.
export function claimReady(goal, board) {
  const status = board.status;
  if (!status) return false;
  return goal.kind === 'fifty' ? status.canClaimFiftyMoves : status.canClaimThreefold;
}

const play = (board, move) => board.move(move.from, move.to, move.promotion);

// Shortest move sequence that reaches the goal, or null. Scripted lessons solve
// along their own script (child moves only); other legal lessons are one move.
export function solve(course, board, goal) {
  const setup = setupFor(course, goal);
  if (course.mode === 'legal') {
    const script = setup?.script;
    if (script && !script.some((step) => step.free)) {
      const probe = new RulesGame(setup.fen);
      const path = [];
      for (const step of script) {
        const wasCheck = Boolean(probe.inCheck);
        const child = probe.move(step.move.from, step.move.to);
        if (!child) return null;
        path.push(child);
        if (
          goal.type === 'claim-draw'
            ? claimReady(goal, probe)
            : goalMet(goal, probe, child, { inCheckBefore: wasCheck })
        )
          return path;
        if (!probe.move(step.reply.from, step.reply.to)) return null;
      }
      if (goal.type === 'claim-draw' && claimReady(goal, probe)) return path;
      // 脚本只负责铺垫；脚本结束后在合法着法中寻找达成目标的最后一步。
      for (const candidate of probe.allMoves()) {
        const next = probe.clone();
        const wasCheck = Boolean(next.inCheck);
        const played = play(next, candidate);
        if (goalMet(goal, next, played, { inCheckBefore: wasCheck, before: probe })) return [...path, played];
      }
      return null;
    }
    if (goal.type === 'endgame-win') {
      const remaining = Math.max(1, (goal.maxMoves || 2) - Math.floor(board.game.history().length / 2));
      return solveEndgame(board, goal, remaining);
    }
    for (const candidate of board.allMoves()) {
      const next = board.clone();
      const wasCheck = Boolean(next.inCheck);
      const played = play(next, candidate);
      if (
        goal.type === 'claim-draw'
          ? claimReady(goal, next)
          : goalMet(goal, next, played, { inCheckBefore: wasCheck, before: board })
      )
        return [played];
    }
    return null;
  }
  let frontier = [{ board, path: [] }];
  const seen = new Set([board.key]);
  while (frontier.length) {
    const following = [];
    for (const { board: current, path } of frontier) {
      for (const candidate of current.allMoves()) {
        const next = current.clone();
        const played = play(next, candidate);
        if (goalMet(goal, next, played)) return [...path, played];
        const key = next.key;
        if (seen.has(key)) continue;
        seen.add(key);
        following.push({ board: next, path: [...path, played] });
      }
    }
    frontier = following;
  }
  return null;
}

// Why a failed legal-mode move was rejected, for one-line explanations: castling
// restrictions and the single-move window of an en-passant capture.
function blockedReason(board, setup, from, to) {
  const piece = board.pieceAt(from);
  if (!piece) return null;
  if (piece.type === 'k' && piece.color === 'w' && from === 'e1' && (to === 'g1' || to === 'c1')) {
    const status = board.castleStatus('w', to === 'g1' ? 'k' : 'q');
    if (!status.ok) return status.reason;
  }
  const epTarget = setup?.fen?.split(' ')[3];
  if (
    setup?.goal?.type === 'en-passant' &&
    piece.type === 'p' &&
    epTarget &&
    epTarget !== '-' &&
    to === epTarget &&
    board.epSquare !== epTarget
  )
    return 'epExpired';
  return null;
}

// Deterministic reply for free script steps: the first legal move of the side to move.
function autoReply(board) {
  const [first] = board.allMoves();
  return first ? board.move(first.from, first.to) : null;
}

// Result status: illegal | limit (legal for the piece but the goal becomes impossible)
// | not-goal (legal lesson move that misses the goal) | moved | solved | stalemate.
// Scripted lessons also return `reply`, the scripted answer played after the move.
export function attempt(course, board, goal, from, to, promotion) {
  const setup = setupFor(course, goal);
  const script = course.mode === 'legal' ? setup?.script : undefined;
  const trial = board.clone();
  const inCheckBefore = Boolean(trial.inCheck);
  const played = trial.move(from, to, promotion);
  if (!played) {
    if (course.mode === 'legal' && promotion === undefined) {
      const promotions = board
        .legalMoves(from)
        .filter((move) => move.to === to && move.promotion)
        .map((move) => move.promotion);
      if (promotions.length) return { status: 'choose-promotion', promotions };
    }
    if (course.mode === 'legal') {
      const reason = blockedReason(board, setup, from, to);
      if (reason) return { status: reason === 'epExpired' ? 'limit' : 'illegal', reason };
    }
    return { status: 'illegal' };
  }
  const evalResult = evaluateGoal(goal, trial, played, { inCheckBefore, before: board });
  if (evalResult.met) {
    play(board, played);
    return { status: 'solved', move: played };
  }
  const checkMateGoal =
    goal.type === 'checkmate' || (goal.type === 'endgame-win' && (goal.target || 'checkmate') === 'checkmate');
  if (course.mode === 'legal' && checkMateGoal && trial.status?.result === 'stalemate') return { status: 'stalemate' };
  if (course.mode === 'legal' && goal.type === 'endgame-win') {
    if (evalResult.reason) return { status: 'limit', reason: evalResult.reason };
    const whiteMovesDone = Math.floor(board.game.history().length / 2);
    const remainingAfter = (goal.maxMoves || 2) - whiteMovesDone - 1;
    if (remainingAfter <= 0 || trial.status?.result) return { status: 'limit', reason: 'endgameMissedWin' };
    const response = chooseEndgameReply(trial, goal, remainingAfter);
    if (!response.forced || !response.reply) return { status: 'limit', reason: 'endgameMissedWin' };
    play(board, played);
    const reply = play(board, response.reply);
    return { status: 'moved', move: played, reply };
  }
  if (script) {
    const step = script[Math.floor(board.game.history().length / 2)];
    if (!step || (!step.free && (step.move.from !== from || step.move.to !== to))) {
      return { status: 'not-goal', reason: 'scriptLimit' };
    }
    play(board, played);
    const reply = step.free ? autoReply(board) : board.move(step.reply.from, step.reply.to);
    if (!reply) throw new Error(`演练回应不合法：${step.reply.from}${step.reply.to}`);
    return { status: 'moved', move: played, reply };
  }
  if (course.mode === 'legal') {
    if (goal.type === 'claim-draw' && claimReady(goal, trial)) {
      play(board, played);
      return { status: 'moved', move: played };
    }
    return { status: 'not-goal', ...(evalResult.reason ? { reason: evalResult.reason } : {}) };
  }
  if (!solve(course, trial, goal)) return { status: 'limit' };
  play(board, played);
  return { status: 'moved', move: played };
}

export function errorMessage(course, board, from, result) {
  const status = typeof result === 'string' ? result : result?.status;
  const reason = typeof result === 'string' ? null : result?.reason;
  if (reason) return text.feedback[reason] || text.feedback.lessonLimit;
  if (status === 'limit') return text.feedback.lessonLimit;
  if (status === 'not-goal') return text.feedback.legalNotGoal;
  if (status === 'stalemate') return text.feedback.stalemate;
  if (course.mode === 'legal') return course.illegal || text.feedback.illegal;
  return pieces[board.pieceAt(from)?.type]?.error || text.feedback.illegal;
}

// Rebuild the board from saved moves; throws when the record does not fit the lesson.
export function replay(course, phase, moves) {
  const setup = course[phase];
  const goal = setup.goal;
  if (!Array.isArray(moves)) throw new Error('Invalid lesson record');
  if (course.mode === 'legal') {
    if (goal.type === 'endgame-win') {
      const maxMoves = goal.maxMoves || 2;
      if (moves.length > maxMoves * 2 - 1) throw new Error('Invalid lesson record');
      const board = new RulesGame(setup.fen);
      let solved = false;
      for (let index = 0; index < moves.length; index++) {
        if (solved) throw new Error('Moves after completion');
        const move = moves[index];
        if (!move?.from || !move.to) throw new Error('Invalid lesson record');
        if (index % 2 === 0) {
          const played = board.move(move.from, move.to, move.promotion);
          if (!played) throw new Error('Invalid lesson move');
          if (evaluateEndgameImmediate(goal, board, played).met) solved = true;
          else if (index === moves.length - 1) throw new Error('Invalid lesson record');
        } else {
          const remaining = maxMoves - Math.floor(index / 2) - 1;
          if (remaining < 1) throw new Error('Invalid lesson record');
          const expected = chooseEndgameReply(board, goal, remaining);
          if (
            !expected.forced ||
            !expected.reply ||
            expected.reply.from !== move.from ||
            expected.reply.to !== move.to ||
            (expected.reply.promotion || undefined) !== (move.promotion || undefined)
          ) {
            throw new Error('Invalid lesson record');
          }
          if (!board.move(move.from, move.to, move.promotion)) throw new Error('Invalid lesson move');
        }
      }
      return { board, solved };
    }
    const script = setup.script;
    if (!script) {
      if (moves.length > 1) throw new Error('Invalid lesson record');
      const before = new RulesGame(setup.fen);
      const context = { inCheckBefore: before.inCheck, before };
      const board = RulesGame.restore({ version: 1, initialFen: setup.fen, moves });
      const last = board.game.history({ verbose: true }).at(-1);
      const met = last && (goal.type === 'claim-draw' ? claimReady(goal, board) : goalMet(goal, board, last, context));
      if (last && !met) throw new Error('Invalid lesson record');
      return { board, solved: Boolean(last) };
    }
    // Scripted lessons store both sides' moves in play order: child, reply, child, reply.
    const board = new RulesGame(setup.fen);
    let solved = false;
    for (let index = 0; index < moves.length; index++) {
      if (solved) throw new Error('Moves after completion');
      const step = script[Math.floor(index / 2)];
      const move = moves[index];
      if (!move?.from || !move.to || (index % 2 === 1 && !step)) throw new Error('Invalid lesson record');
      const wasCheck = Boolean(board.inCheck);
      const played = board.move(move.from, move.to, move.promotion);
      if (!played) throw new Error('Invalid lesson move');
      if (index % 2 === 0) {
        if (step && !step.free && (step.move.from !== move.from || step.move.to !== move.to))
          throw new Error('Invalid lesson record');
        const met =
          goal.type === 'claim-draw'
            ? claimReady(goal, board)
            : goalMet(goal, board, played, { inCheckBefore: wasCheck });
        if (met) solved = true;
        else if (!step) throw new Error('Invalid lesson record');
      } else if (!step.free && (step.reply.from !== move.from || step.reply.to !== move.to)) {
        throw new Error('Invalid lesson record');
      }
    }
    if (!solved && goal.type === 'claim-draw' && claimReady(goal, board)) solved = true;
    return { board, solved };
  }
  const board = createBoard(course, phase);
  let solved = false;
  for (const step of moves) {
    if (solved) throw new Error('Moves after completion');
    const played = step && board.move(step.from, step.to);
    if (!played) throw new Error('Invalid lesson move');
    solved = goalMet(goal, board, played);
  }
  return { board, solved };
}

export function movableSquares(board) {
  return [...new Set(board.allMoves().map((item) => item.from))];
}

// Destination squares from `from` that still lead to the goal.
export function clueSquares(course, board, goal, from) {
  const setup = setupFor(course, goal);
  const script = course.mode === 'legal' ? setup?.script : undefined;
  if (script) {
    const step = script[Math.floor(board.game.history().length / 2)];
    if (!step || step.free || step.move.from !== from) return [];
    return [step.move.to];
  }
  const squares = [];
  const endgameTT = goal.type === 'endgame-win' ? new Map() : null;
  const remainingAfter =
    goal.type === 'endgame-win' ? (goal.maxMoves || 2) - Math.floor(board.game.history().length / 2) - 1 : 0;
  for (const candidate of board.legalMoves(from)) {
    if (squares.includes(candidate.to)) continue;
    const next = board.clone();
    const wasCheck = Boolean(next.inCheck);
    const played = play(next, candidate);
    let met = evaluateGoal(goal, next, played, { inCheckBefore: wasCheck, before: board }).met;
    if (!met && course.mode === 'legal' && goal.type === 'endgame-win') {
      met =
        remainingAfter > 0 &&
        !next.status?.result &&
        canForceEndgameWin(
          new RulesGame(next.fen).game,
          goal.target || 'checkmate',
          goal.piece,
          remainingAfter,
          endgameTT,
          {
            nodes: 0,
            limit: MAX_ENDGAME_NODES,
            exhausted: false,
          },
        );
    } else if (!met && course.mode !== 'legal') {
      met = Boolean(solve(course, next, goal));
    }
    if (met) squares.push(candidate.to);
  }
  return squares;
}

export function demonstration(course, board, goal) {
  if (goal.type === 'notation' && goal.kind === 'choose-san') return text.demo.notation(goal.san);
  const path = solve(course, board, goal);
  if (!path) return text.demo.none;
  if (course.mode === 'legal' && path.length === 1 && goal.type !== 'claim-draw') {
    return text.demo.legal(pieces[path[0].piece].name, path[0].from, path[0].to);
  }
  if (
    course.mode === 'legal' &&
    path.length > 1 &&
    goal.type !== 'claim-draw' &&
    path.some((step, index) => index > 0 && step.from !== path[index - 1].to)
  ) {
    return text.demo.sequence(
      path.map((step) =>
        text.demo.step(
          pieces[step.piece].name,
          step.from,
          step.to,
          step.promotion ? pieces[step.promotion].name : null,
        ),
      ),
    );
  }
  const route = text.demo.path([path[0].from, ...path.map((step) => step.to)]);
  return goal.type === 'claim-draw' ? route + text.demo.claim : route;
}

export function nextLesson(id) {
  const index = lessons.findIndex((item) => item.id === id);
  return index >= 0 ? (lessons[index + 1] ?? null) : null;
}
