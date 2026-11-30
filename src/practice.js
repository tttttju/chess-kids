// Practice game against the computer. This module owns the game state and the
// engine conversation; it never renders. Every engine move is re-validated by the
// rules module, and replies from an older version of the game are discarded.
import { RulesGame, pieceValue } from './rules.js';
import { pieces } from './courses.js';
import { text } from './text.js';
import {
  loadGame,
  saveGame,
  clearGame,
  loadPreferences,
  savePreferences,
  newGameId,
  savePracticeResult,
} from './storage.js';

export const COMBOS = [
  { assistance: 'learn', level: 1 },
  { assistance: 'try', level: 2 },
  { assistance: 'solo', level: 3 },
];
export const UNDO_LIMITS = { learn: Infinity, try: 3, solo: 0 };
const DRAW_RESULTS = {
  stalemate: 'stalemate',
  insufficient_material: 'insufficient',
  seventy_five_moves: 'seventyFive',
  fivefold_repetition: 'fivefold',
  claim: 'claim',
  early: 'early',
};

const nameOf = ({ color, type }) => (color === 'w' ? text.white : text.black) + pieces[type].name;

const validCombo = (settings) =>
  Boolean(settings) &&
  COMBOS.some((combo) => combo.assistance === settings.assistance && combo.level === settings.level) &&
  ['w', 'b'].includes(settings.side);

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

function findMate(chess) {
  for (const move of chess.moves({ verbose: true })) {
    chess.move({ from: move.from, to: move.to, ...(move.promotion ? { promotion: move.promotion } : {}) });
    const mate = chess.isCheckmate();
    chess.undo();
    if (mate) return move;
  }
  return null;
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
    const victimDefended = !move.captured || move.flags.includes('e') || replay.game.isAttacked(move.to, victimColor);
    replay.move(move.from, move.to, move.promotion);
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

function observation(game, side) {
  if (game.inCheck) return text.practice.hintCheck;
  const enemy = side === 'w' ? 'b' : 'w';
  for (const row of game.game.board()) {
    for (const piece of row) {
      if (piece && piece.color === side && game.game.isAttacked(piece.square, enemy)) {
        return text.practice.hintAttack(pieces[piece.type].name, piece.square);
      }
    }
  }
  if (game.allMoves().some((move) => move.captured && !game.game.isAttacked(move.to, enemy))) {
    return text.practice.hintCapture;
  }
  return text.practice.hintGeneral;
}

export class PracticeGame {
  constructor(storage, engine, { onChange } = {}) {
    this.storage = storage;
    this.engine = engine;
    this.onChange = onChange || (() => {});
    this.settings = loadPreferences(storage) || { side: 'w', assistance: 'learn', level: 1 };
    this.started = false;
    this.version = 0;
    this.gameId = null;
    this.storageNotice = '';
    this.engineTurn = Promise.resolve();
    this.#boot();
  }

  #boot() {
    const saved = loadGame(this.storage);
    if (!saved) return;
    this.storageNotice = saved.damaged
      ? text.practice.damaged
      : saved.available === false
        ? text.storage.unavailable
        : text.practice.saved;
    if (saved.damaged || !validCombo(saved.settings)) return;
    this.started = true;
    if (!this.#restore(saved.settings, saved.moves, saved.undoRemaining, saved.id)) {
      this.started = false;
      this.#resetState(saved.settings);
      return;
    }
    if (!this.ended && this.game.turn !== this.settings.side) this.#think();
  }

  #restore(settings, moves, undoRemaining = null, id = null) {
    this.#resetState(settings);
    this.gameId = id;
    if (Number.isInteger(undoRemaining)) {
      this.undoRemaining = Math.min(undoRemaining, UNDO_LIMITS[this.settings.assistance] ?? 0);
    }
    for (const move of moves) {
      if (!this.game.move(move.from, move.to, move.promotion)) {
        this.selected = null;
        return false;
      }
      this.moves.push(move);
    }
    if (this.game.status.result) this.#finish();
    return true;
  }

  #resetState(settings = this.settings) {
    this.#invalidate();
    this.settings = { ...settings };
    this.gameId = null;
    this.game = new RulesGame();
    this.moves = [];
    this.ended = false;
    this.result = null;
    this.feedback = '';
    this.hintText = '';
    this.hintSquares = [];
    this.selected = null;
    this.thinking = false;
    this.engineFailed = false;
    this.warning = null;
    this.review = [];
    this.undoRemaining = UNDO_LIMITS[this.settings.assistance] ?? 0;
  }

  #invalidate() {
    this.version++;
    this.thinking = false;
    try {
      this.engine.cancel?.();
    } catch {
      /* the worker may already be gone */
    }
  }

  #markSaved() {
    this.storageNotice = savePreferences(this.storage, this.settings) ? text.practice.saved : text.storage.unavailable;
  }

  #save() {
    // An untouched board is not a game yet; do not resume it after a refresh.
    if (this.ended || !this.moves.length) {
      if (!clearGame(this.storage)) this.storageNotice = text.storage.unavailable;
      return;
    }
    if (
      !saveGame(
        this.storage,
        this.settings,
        this.moves,
        Number.isFinite(this.undoRemaining) ? this.undoRemaining : null,
        this.gameId,
      )
    ) {
      this.storageNotice = text.storage.unavailable;
    }
  }

  get board() {
    return this.game;
  }
  get playerTurn() {
    return this.started && !this.ended && !this.thinking && this.game.turn === this.settings.side;
  }
  get claimable() {
    if (!this.started || this.ended || this.thinking) return false;
    if (this.game.turn !== this.settings.side) return false;
    const status = this.game.status;
    return status.canClaimThreefold || status.canClaimFiftyMoves;
  }
  get canUndo() {
    return this.started && !this.ended && this.undoRemaining > 0 && this.playerMoveCount > 0;
  }
  get playerMoveCount() {
    const playerIsWhite = this.settings.side === 'w';
    return this.moves.filter((_, index) => (index % 2 === 0) === playerIsWhite).length;
  }
  get guideSquares() {
    if (!this.started || this.settings.assistance !== 'learn' || !this.playerTurn || !this.selected) return [];
    return [...new Set(this.game.legalMoves(this.selected).map((move) => move.to))];
  }
  get undoLabel() {
    return this.settings.assistance === 'try' && this.undoRemaining !== Infinity
      ? text.practice.undoTry(this.undoRemaining)
      : text.practice.undo;
  }
  get resultText() {
    if (!this.started || !this.ended) return '';
    const { winner, reason } = this.result;
    if (winner === null) return text.practice.result[DRAW_RESULTS[reason] || 'claim'];
    return winner === this.settings.side ? text.practice.result.win : text.practice.result.lose;
  }
  get statusText() {
    if (!this.started) return '';
    if (this.ended) return this.resultText;
    if (this.thinking) return text.practice.thinking;
    return this.playerTurn ? text.practice.yourTurn : text.practice.engineTurn;
  }

  start(settings = this.settings) {
    const next = { side: settings.side, assistance: settings.assistance, level: Number(settings.level) };
    if (!validCombo(next)) throw new Error('无效的陪练设置');
    this.#resetState(next);
    this.gameId = newGameId();
    this.started = true;
    this.#markSaved();
    this.#save();
    if (this.game.turn !== next.side) this.#think();
    this.onChange();
    return this;
  }

  tap(square, promotion) {
    if (!this.started) return { status: 'inactive' };
    if (this.ended) {
      this.feedback = text.practice.endedTap;
      return { status: 'ended' };
    }
    if (this.thinking) {
      this.feedback = text.practice.thinking;
      return { status: 'wait' };
    }
    if (this.game.turn !== this.settings.side) {
      this.feedback = text.practice.engineTurn;
      return { status: 'wait' };
    }
    const piece = this.game.pieceAt(square);
    if (piece?.color === this.settings.side) {
      if (!this.game.legalMoves(square).length) {
        this.selected = null;
        this.warning = null;
        this.feedback = text.practice.cannotMove(pieces[piece.type].name);
        return { status: 'idle' };
      }
      this.selected = square;
      this.warning = null;
      this.hintText = '';
      this.hintSquares = [];
      this.feedback = text.practice.selectPiece(nameOf(piece));
      return { status: 'select', square };
    }
    if (!this.selected) {
      this.feedback = text.practice.pickPiece;
      return { status: 'idle' };
    }
    return this.#move(this.selected, square, promotion);
  }

  #move(from, to, promotion) {
    const trial = this.game.clone();
    const played = trial.move(from, to, promotion);
    if (!played) {
      if (promotion === undefined) {
        const promotions = this.game
          .legalMoves(from)
          .filter((move) => move.to === to && move.promotion)
          .map((move) => move.promotion);
        if (promotions.length) return { status: 'choose-promotion', promotions };
      }
      this.feedback = text.practice.illegal;
      return { status: 'illegal' };
    }
    const key = `${from}${to}${promotion || ''}`;
    if (this.settings.assistance === 'learn' && this.warning?.key !== key && losesMaterial(trial.game, played)) {
      this.warning = { key, from, to, promotion };
      this.feedback = text.practice.warnHang;
      return { status: 'warn' };
    }
    this.warning = null;
    this.game.move(from, to, promotion);
    this.moves.push({ from, to, ...(promotion ? { promotion } : {}) });
    this.selected = null;
    this.hintText = '';
    this.hintSquares = [];
    this.feedback = '';
    this.#save();
    if (this.game.status.result) {
      this.#finish();
      return { status: 'ended' };
    }
    this.#think();
    return { status: 'moved' };
  }

  #think() {
    if (!this.started || this.ended || this.thinking) return;
    if (this.game.turn === this.settings.side) return;
    const status = this.game.status;
    if (this.settings.level === 3 && (status.canClaimThreefold || status.canClaimFiftyMoves)) {
      this.#finish('claim', text.practice.engineClaimed);
      return;
    }
    const token = ++this.version;
    const fen = this.game.fen;
    this.thinking = true;
    this.engineFailed = false;
    this.onChange();
    let reply;
    try {
      reply = this.engine.request(fen, this.settings.level);
    } catch {
      this.#engineFailed();
      return;
    }
    this.engineTurn = Promise.resolve(reply)
      .then((move) => {
        if (token !== this.version || this.ended) return;
        this.thinking = false;
        if (!move) {
          this.#engineFailed();
          return;
        }
        const played = this.game.move(move.from, move.to, move.promotion);
        if (!played) {
          this.#engineFailed();
          return;
        }
        this.moves.push({
          from: played.from,
          to: played.to,
          ...(played.promotion ? { promotion: played.promotion } : {}),
        });
        this.#save();
        if (this.game.status.result) this.#finish();
        this.onChange();
      })
      .catch(() => {
        if (token !== this.version) return;
        this.#engineFailed();
      });
  }

  #engineFailed() {
    this.thinking = false;
    this.engineFailed = true;
    this.feedback = text.practice.failed;
    this.onChange();
  }

  retryEngine() {
    if (!this.started || this.ended || this.thinking || this.game.turn === this.settings.side) return;
    this.feedback = '';
    this.#think();
    this.onChange();
  }

  undo() {
    if (!this.canUndo) {
      this.feedback = text.practice.noUndo;
      return { status: 'no-undo' };
    }
    this.#invalidate();
    while (this.game.game.history().length) {
      this.game.undo();
      if (this.game.turn === this.settings.side) break;
    }
    this.moves = this.game.game
      .history({ verbose: true })
      .map(({ from, to, promotion }) => ({ from, to, ...(promotion ? { promotion } : {}) }));
    if (this.undoRemaining !== Infinity) this.undoRemaining--;
    this.selected = null;
    this.warning = null;
    this.hintText = '';
    this.hintSquares = [];
    this.thinking = false;
    this.engineFailed = false;
    this.feedback = text.practice.undone;
    this.#save();
    if (this.game.turn !== this.settings.side) this.#think();
    this.onChange();
    return { status: 'undone' };
  }

  hint() {
    if (!this.started || this.ended || !this.playerTurn || this.settings.assistance === 'solo') return '';
    if (this.settings.assistance === 'try' && this.selected) {
      this.hintSquares = [...new Set(this.game.legalMoves(this.selected).map((move) => move.to))];
      this.hintText = text.practice.hintMoves;
      return this.hintText;
    }
    this.hintSquares = [];
    this.hintText = observation(this.game, this.settings.side);
    return this.hintText;
  }

  claimDraw() {
    if (!this.claimable) return false;
    this.#finish('claim', text.practice.claimed);
    return true;
  }

  // Leave the board and show the setup screen again; the next game may use other settings.
  openSetup() {
    if (!this.started) return;
    this.#resetState(this.settings);
    this.started = false;
    clearGame(this.storage);
    this.onChange();
  }

  restart() {
    if (!this.started) return;
    this.#resetState(this.settings);
    this.gameId = newGameId();
    this.#markSaved();
    this.#save();
    if (this.game.turn !== this.settings.side) this.#think();
    this.onChange();
  }

  endPractice() {
    if (!this.started || this.ended) return;
    this.#finish('early', text.practice.endedEarly);
  }

  #finish(reason = null, message = '') {
    if (this.ended) return;
    this.#invalidate();
    this.thinking = false;
    this.ended = true;
    this.warning = null;
    this.hintText = '';
    this.hintSquares = [];
    this.result = reason === 'claim' || reason === 'early' ? { winner: null, reason } : this.#result();
    this.review = reviewFacts(this.game, this.settings.side);
    this.feedback = message || this.resultText;
    // An abandoned empty board is not a game; only finished games with moves are kept.
    if (this.moves.length) {
      const saved = savePracticeResult(this.storage, {
        id: this.gameId || newGameId(),
        endedAt: new Date().toISOString(),
        settings: { ...this.settings },
        result: this.result,
        moves: this.moves.map((move) => ({ ...move })),
        review: this.review.map((fact) => ({ ...fact })),
      });
      if (!saved) this.storageNotice = text.storage.resultUnavailable;
    }
    clearGame(this.storage);
    this.onChange();
  }

  #result() {
    const status = this.game.status;
    if (status.result === 'checkmate') return { winner: this.game.turn === 'w' ? 'b' : 'w', reason: 'checkmate' };
    if (status.result) return { winner: null, reason: status.result };
    return { winner: null, reason: 'early' };
  }
}
