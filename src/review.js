// Rule-checkable review facts shared by practice and engine-assisted review.
// Nothing here uses engine scores or DOM.
import { RulesGame, pieceValue } from './rules.js';
import { pieces } from './courses.js';
import { text } from './text.js';

const nameOf = ({ color, type }) => (color === 'w' ? text.white : text.black) + pieces[type].name;
const simpleMove = (move) => ({
  from: move.from,
  to: move.to,
  ...(move.promotion ? { promotion: move.promotion } : {}),
});

// Would this move let the opponent win material on the destination square? Used only
// for the "learn" reminder; the move stays legal and can be confirmed by tapping again.
export function losesMaterial(chess, move) {
  const moved = chess.get(move.to);
  if (!moved) return false;
  const enemy = moved.color === 'w' ? 'b' : 'w';
  const attackers = chess.attackers(move.to, enemy);
  if (!attackers.length) return false;
  const defenders = chess.attackers(move.to, moved.color);
  if (!defenders.length) return true;
  // chess.js returns attacker squares, so resolve them before comparing values.
  const cheapestAttacker = Math.min(...attackers.map((square) => pieceValue(chess.get(square))));
  return cheapestAttacker < pieceValue(moved);
}

export function findMate(chess) {
  for (const move of chess.moves({ verbose: true })) {
    chess.move(simpleMove(move));
    const mate = chess.isCheckmate();
    chess.undo();
    if (mate) return move;
  }
  return null;
}

// Was the piece captured on `move.to` actually defended? Called after the capture
// has been replayed, so protection rays blocked by the capturing piece itself
// (X-ray) and replies made illegal by a discovered check are both judged from the
// real resulting position. En passant never answers on the destination square.
export function isCapturedPieceDefended(replay, move) {
  if (!move.captured || move.flags.includes('e')) return true;
  return replay.game.moves({ verbose: true }).some((reply) => reply.to === move.to);
}

// Up to two rule-checkable facts for the end-of-game review, with the position
// before the move and the move itself. No engine evaluation is involved.
export function reviewFacts(game, playerColor) {
  const facts = [];
  const replay = new RulesGame(game.initialFen);
  for (const move of game.game.history({ verbose: true })) {
    const mover = replay.turn;
    const playerMoving = mover === playerColor;
    const victimColor = mover === 'w' ? 'b' : 'w';
    const fen = replay.fen;
    const wasCheck = replay.inCheck;
    const missed = playerMoving ? findMate(replay.game) : null;
    replay.move(move.from, move.to, move.promotion);
    const victimDefended = isCapturedPieceDefended(replay, move);
    if (playerMoving) {
      if (missed && !replay.game.isCheckmate()) {
        facts.push({ kind: 'missed-mate', fen, from: missed.from, to: missed.to, victim: victimColor });
      }
      if (move.captured && !victimDefended) {
        facts.push({
          kind: 'won-piece',
          fen,
          name: nameOf({ color: victimColor, type: move.captured }),
          square: move.to,
          from: move.from,
          to: move.to,
        });
      }
      if (wasCheck && !replay.inCheck) {
        facts.push({ kind: 'responded-check', fen, from: move.from, to: move.to });
      }
    } else if (move.captured && !victimDefended) {
      facts.push({
        kind: 'lost-piece',
        fen,
        name: nameOf({ color: playerColor, type: move.captured }),
        square: move.to,
        from: move.from,
        to: move.to,
      });
    }
  }
  const priority = { 'missed-mate': 0, 'lost-piece': 1, 'won-piece': 2, 'responded-check': 3 };
  return facts.sort((a, b) => priority[a.kind] - priority[b.kind]).slice(0, 2);
}

// Positive, rule-checkable facts the player achieved in a finished game. Counts are
// derived from the move history alone and can be recomputed from the saved game.
export const HIGHLIGHT_ORDER = ['responded-check', 'won-piece', 'gave-check', 'castled', 'promoted'];

export function gameHighlights(game, playerColor) {
  const counts = new Map();
  const add = (kind) => counts.set(kind, (counts.get(kind) || 0) + 1);
  const replay = new RulesGame(game.initialFen);
  for (const move of game.game.history({ verbose: true })) {
    const mover = replay.turn;
    const wasCheck = replay.inCheck;
    replay.move(move.from, move.to, move.promotion);
    const victimDefended = isCapturedPieceDefended(replay, move);
    if (mover !== playerColor) continue;
    if (wasCheck && !replay.inCheck) add('responded-check');
    if (move.captured && !victimDefended) add('won-piece');
    if (move.promotion) add('promoted');
    if (move.flags.includes('k') || move.flags.includes('q')) add('castled');
    if (replay.inCheck && !replay.game.isCheckmate()) add('gave-check');
  }
  return HIGHLIGHT_ORDER.filter((kind) => counts.has(kind))
    .slice(0, 3)
    .map((kind) => ({ kind, count: counts.get(kind) }));
}
