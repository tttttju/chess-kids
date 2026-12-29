// Pure interactive review retry engine and state controller. No DOM, no engine worker.
import { RulesGame, pieceValue } from './rules.js';
import { pieces } from './courses.js';
import { text } from './text.js';
import { losesMaterial, isCapturedPieceDefended } from './review.js';
import { evaluate } from './engine-search.js';
import { causalForUnsafeMove } from './causal.js';

const MATERIAL_IMPROVE_CP = 180;
const POSITION_IMPROVE_CP = 200;
const POSITION_BEST_TOLERANCE_CP = 60;

const simpleMove = (move) => ({
  from: move.from,
  to: move.to,
  ...(move.promotion ? { promotion: move.promotion } : {}),
});

export function bestMoveOf(item) {
  return item?.best || item?.suggested || null;
}

export function sameMove(a, b) {
  return (
    Boolean(a && b) && a.from === b.from && a.to === b.to && (a.promotion || undefined) === (b.promotion || undefined)
  );
}

const scoreFor = (chess, side) => (side === 'w' ? evaluate(chess) : -evaluate(chess));

function isSquareLosingMaterial(chess, square) {
  return Boolean(square) && losesMaterial(chess, { to: square });
}

export function evaluateRetryMove(item, move) {
  if (!item?.fen || !move?.from || !move?.to) return { status: 'illegal' };
  let game;
  try {
    game = new RulesGame(item.fen);
  } catch {
    return { status: 'illegal' };
  }
  const side = game.turn;
  const trial = game.clone();
  const playedMove = trial.move(move.from, move.to, move.promotion);
  if (!playedMove) return { status: 'illegal' };

  const played = item.played || null;
  const best = bestMoveOf(item);
  const kind = item.kind || 'position-loss';

  if (played && sameMove(playedMove, played)) {
    return { status: 'same-mistake' };
  }

  // 1. Exact match with engine suggestion / best move.
  if (best && sameMove(playedMove, best)) {
    return { status: 'solved', match: 'best' };
  }

  // 2. Delivering checkmate on missed-mate (or any checkmate on material-loss).
  if (kind === 'missed-mate' && trial.game.isCheckmate()) {
    return { status: 'solved', match: 'mate' };
  }

  const candidateHangs = losesMaterial(trial.game, playedMove);
  const candidateScore = scoreFor(trial.game, side);

  let playedScore = null;
  if (played) {
    const afterPlayed = game.clone();
    if (afterPlayed.move(played.from, played.to, played.promotion)) {
      playedScore = scoreFor(afterPlayed.game, side);
    }
  }

  let bestScore = null;
  if (best) {
    const afterBest = game.clone();
    if (afterBest.move(best.from, best.to, best.promotion)) {
      bestScore = scoreFor(afterBest.game, side);
    }
  }

  // 3. Material-loss: generous safe alternative acceptance.
  if (kind === 'material-loss') {
    if (trial.game.isCheckmate()) return { status: 'solved', match: 'mate' };
    if (!candidateHangs) {
      const safeEqualOrBetterCapture =
        Boolean(playedMove.captured) &&
        (pieceValue({ type: playedMove.captured }) >= pieceValue({ type: playedMove.piece }) ||
          !isCapturedPieceDefended(trial, playedMove));
      const rescuedHungPiece =
        Boolean(played) &&
        (playedMove.from === played.from ||
          (isSquareLosingMaterial(game.game, played.from) && !isSquareLosingMaterial(trial.game, played.from)));
      const staticImproved = playedScore !== null && candidateScore - playedScore >= MATERIAL_IMPROVE_CP;
      if (safeEqualOrBetterCapture || rescuedHungPiece || staticImproved) {
        return { status: 'solved', match: 'alternative' };
      }
    }
  }

  // 4. Position-loss: checkmate or safe move with clear static improvement near best.
  if (kind === 'position-loss') {
    if (trial.game.isCheckmate()) return { status: 'solved', match: 'alternative' };
    if (
      !candidateHangs &&
      playedScore !== null &&
      candidateScore - playedScore >= POSITION_IMPROVE_CP &&
      (bestScore === null || candidateScore >= bestScore - POSITION_BEST_TOLERANCE_CP)
    ) {
      return { status: 'solved', match: 'alternative' };
    }
  }

  // 5. Not solved: attach danger causal arrow when the attempted move hangs material.
  const causal = candidateHangs ? causalForUnsafeMove(game, move.from, move.to, move.promotion) : null;
  return { status: 'retry', causal };
}

export class ReviewRetrySession {
  constructor(item) {
    if (!item?.fen) throw new Error('无效的复盘局面');
    this.item = item;
    this.fen = item.fen;
    this.played = item.played ? simpleMove(item.played) : null;
    this.best = bestMoveOf(item) ? simpleMove(bestMoveOf(item)) : null;
    this.kind = item.kind || 'position-loss';
    this.grade = item.grade || (this.kind === 'missed-mate' ? 'blunder' : 'inaccuracy');
    const initialBoard = new RulesGame(this.fen);
    this.side = item.side === 'w' || item.side === 'b' ? item.side : initialBoard.turn;
    this.flipped = this.side === 'b';
    this.version = 0;
    this.board = initialBoard;
    this.selected = null;
    this.solved = false;
    this.solvedMove = null;
    this.matchKind = null;
    this.attempts = 0;
    this.hintLevel = 0;
    this.moves = [];
    this.feedback = '';
    this.lastCausal = null;
    this.reset();
  }

  #baseCausal() {
    const arrows = [];
    const squares = [];
    if (this.played) {
      arrows.push({ from: this.played.from, to: this.played.to, tone: 'danger', dashed: true });
      squares.push({ square: this.played.to, tone: 'danger' });
    }
    if (this.hintLevel >= 2 && this.best) {
      arrows.push({ from: this.best.from, to: this.best.to, tone: 'guide' });
    }
    if (!arrows.length && !squares.length) return null;
    return {
      kind: this.hintLevel >= 2 && this.best ? 'retry-hint' : 'retry-played',
      arrows,
      squares,
    };
  }

  get instruction() {
    return text.reviewRetry.intro(this.kind, this.played?.from, this.played?.to);
  }

  get lastMove() {
    return this.solvedMove ? { from: this.solvedMove.from, to: this.solvedMove.to } : null;
  }

  get guideSquares() {
    if (this.solved || !this.selected) return [];
    return [...new Set(this.board.legalMoves(this.selected).map((move) => move.to))];
  }

  get clueSquares() {
    if (this.solved || this.hintLevel < 1 || !this.best) return [];
    if (this.hintLevel === 1) return [this.best.from];
    return [this.best.from, this.best.to];
  }

  get hintText() {
    if (this.solved || this.hintLevel < 1 || !this.best) return '';
    const piece = this.board.pieceAt(this.best.from);
    const name = piece ? pieces[piece.type].name : '';
    if (this.hintLevel === 1) return text.reviewRetry.hintFrom(name, this.best.from);
    return text.reviewRetry.hintMove(name, this.best.from, this.best.to);
  }

  reset() {
    this.board = new RulesGame(this.fen);
    this.selected = null;
    this.solved = false;
    this.solvedMove = null;
    this.matchKind = null;
    this.attempts = 0;
    this.hintLevel = 0;
    this.moves = [];
    this.version++;
    this.feedback = this.instruction;
    this.lastCausal = this.#baseCausal();
  }

  hint() {
    if (this.solved) return this.hintLevel;
    this.hintLevel = Math.min(2, this.hintLevel + 1);
    this.lastCausal = this.#baseCausal();
    return this.hintLevel;
  }

  tap(square, promotion) {
    if (this.solved) {
      this.feedback = text.reviewRetry.alreadySolved;
      return { status: 'solved', match: this.matchKind };
    }
    const piece = this.board.pieceAt(square);
    if (piece?.color === this.side) {
      if (!this.board.legalMoves(square).length) {
        this.selected = null;
        this.feedback = text.reviewRetry.cannotMove(pieces[piece.type].name);
        return { status: 'idle' };
      }
      this.selected = square;
      this.feedback = text.reviewRetry.selectPiece(pieces[piece.type].name);
      return { status: 'select', square };
    }
    if (!this.selected) {
      this.feedback = text.reviewRetry.pickPiece(this.side);
      return { status: 'idle' };
    }

    const from = this.selected;
    if (promotion === undefined) {
      const promotions = this.board
        .legalMoves(from)
        .filter((move) => move.to === square && move.promotion)
        .map((move) => move.promotion);
      if (promotions.length) return { status: 'choose-promotion', promotions, color: this.side };
    }

    const move = { from, to: square, ...(promotion ? { promotion } : {}) };
    const result = evaluateRetryMove({ fen: this.fen, played: this.played, best: this.best, kind: this.kind }, move);
    if (result.status === 'illegal') {
      this.feedback = text.reviewRetry.illegal;
      return result;
    }

    this.attempts++;
    if (result.status === 'same-mistake') {
      this.selected = null;
      this.feedback = text.reviewRetry.sameMistake(from, square);
      this.lastCausal = this.#baseCausal();
      return result;
    }
    if (result.status === 'retry') {
      this.selected = null;
      this.feedback = result.causal ? text.reviewRetry.retryUnsafe : text.reviewRetry.retry;
      this.lastCausal = result.causal || this.#baseCausal();
      return result;
    }

    const applied = this.board.move(from, square, promotion);
    const moved = simpleMove(applied);
    this.solved = true;
    this.solvedMove = moved;
    this.matchKind = result.match;
    this.moves.push(moved);
    this.selected = null;
    this.version++;
    this.lastCausal = {
      kind: 'retry-solved',
      arrows: [{ from: moved.from, to: moved.to, tone: 'tactic' }],
      squares: [{ square: moved.to, tone: 'tactic' }],
    };
    if (result.match === 'best') {
      this.feedback = text.reviewRetry.solvedBest(moved.from, moved.to);
    } else if (result.match === 'mate') {
      this.feedback = text.reviewRetry.solvedMate(moved.from, moved.to);
    } else {
      this.feedback = text.reviewRetry.solvedAlternative(moved.from, moved.to, this.best?.from, this.best?.to);
    }
    return { status: 'solved', match: result.match, move: moved };
  }
}
