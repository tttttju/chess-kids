// This module is exclusively for legal chess positions, not lesson diagrams.
// Preserve the initial FEN and the complete move history when saving a game.
import { Chess, validateFen } from 'chess.js';

const PIECE_VALUE = { p: 1, n: 3, b: 3, r: 5, q: 9, k: 0 };

// Relative piece value for teaching comparisons (not an engine evaluation).
export function pieceValue(piece) {
  return PIECE_VALUE[piece?.type] ?? 0;
}

// Occupied squares of a FEN, for rendering a saved position without holding rules state.
export function piecesFromFen(fen) {
  return new Chess(fen)
    .board()
    .flatMap((row) =>
      row.flatMap((piece) => (piece ? [{ square: piece.square, color: piece.color, type: piece.type }] : [])),
    );
}

export class RulesGame {
  constructor(initialFen) {
    if (initialFen !== undefined) {
      const result = validateFen(initialFen);
      if (!result.ok) throw new Error(`无效的棋盘局面：${result.error}`);
    }
    this.initialFen = initialFen;
    this.game = initialFen === undefined ? new Chess() : new Chess(initialFen);
  }
  get fen() {
    return this.game.fen();
  }
  get turn() {
    return this.game.turn();
  }
  get inCheck() {
    return this.game.isCheck();
  }
  get epSquare() {
    const field = this.fen.split(' ')[3];
    return field === '-' ? null : field;
  }
  // Why a castling attempt by `color` toward `side` is impossible; lesson feedback only.
  castleStatus(color = 'w', side = 'k') {
    const rights = this.fen.split(' ')[2] || '-';
    const letter = color === 'w' ? (side === 'k' ? 'K' : 'Q') : side === 'k' ? 'k' : 'q';
    if (!rights.includes(letter)) return { ok: false, reason: 'castleRights' };
    if (this.game.isCheck()) return { ok: false, reason: 'castleCheck' };
    const path =
      color === 'w'
        ? side === 'k'
          ? ['e1', 'f1', 'g1']
          : ['e1', 'd1', 'c1']
        : side === 'k'
          ? ['e8', 'f8', 'g8']
          : ['e8', 'd8', 'c8'];
    const enemy = color === 'w' ? 'b' : 'w';
    if (path.some((square) => this.game.isAttacked(square, enemy))) return { ok: false, reason: 'castlePath' };
    return { ok: true, reason: null };
  }
  // A claimable draw is exposed as an option, not automatically ended.
  get canClaimThreefold() {
    return this.game.isThreefoldRepetition();
  }
  get status() {
    // Reconstruct repetitions from the initial position and complete history.
    // chess.js FEN retains an en-passant square only when a legal capture exists.
    const history = this.game.history({ verbose: true });
    const replay = this.initialFen === undefined ? new Chess() : new Chess(this.initialFen);
    const positionKey = (game) => game.fen().split(' ').slice(0, 4).join(' ');
    const counts = new Map();
    const count = () => {
      const key = positionKey(replay);
      counts.set(key, (counts.get(key) || 0) + 1);
    };
    count();
    for (const step of history) {
      replay.move({ from: step.from, to: step.to, ...(step.promotion ? { promotion: step.promotion } : {}) });
      count();
    }
    const repetitions = counts.get(positionKey(replay));
    const halfmoves = Number(this.fen.split(' ')[4]);
    let result = null;
    if (this.game.isCheckmate()) result = 'checkmate';
    else if (this.game.isStalemate()) result = 'stalemate';
    else if (this.game.isInsufficientMaterial()) result = 'insufficient_material';
    else if (halfmoves >= 150) result = 'seventy_five_moves';
    else if (repetitions >= 5) result = 'fivefold_repetition';
    return {
      result,
      canClaimThreefold: !result && repetitions >= 3,
      canClaimFiftyMoves: !result && halfmoves >= 100,
    };
  }
  pieceAt(square) {
    return this.game.get(square) || null;
  }
  legalMoves(square) {
    return this.game.moves({ square, verbose: true });
  }
  allMoves() {
    return this.game.moves({ verbose: true });
  }
  // A position-only copy for searching candidate moves; history is not carried over.
  clone() {
    return new RulesGame(this.fen);
  }
  move(from, to, promotion) {
    try {
      return this.game.move({ from, to, ...(promotion ? { promotion } : {}) });
    } catch {
      return null;
    }
  }
  undo() {
    return this.game.undo();
  }
  snapshot() {
    return {
      version: 1,
      initialFen: this.initialFen ?? null,
      moves: this.game
        .history({ verbose: true })
        .map(({ from, to, promotion }) => ({ from, to, ...(promotion ? { promotion } : {}) })),
    };
  }
  static restore(snapshot) {
    if (snapshot?.version !== 1 || !Array.isArray(snapshot.moves)) throw new Error('无效的对局记录');
    const game = new RulesGame(snapshot.initialFen ?? undefined);
    for (const move of snapshot.moves) {
      if (!move || !game.move(move.from, move.to, move.promotion)) throw new Error('对局记录包含非法走法');
    }
    return game;
  }
}
