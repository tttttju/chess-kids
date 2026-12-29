// Practice game against the computer. This module owns the game state and the
// engine conversation; it never renders. Every engine move is re-validated by the
// rules module, and replies from an older version of the game are discarded.
import { RulesGame } from './rules.js';
import { pieces } from './courses.js';
import { text } from './text.js';
import { losesMaterial, reviewFacts, gameHighlights } from './review.js';
import {
  loadGame,
  saveGame,
  clearGame,
  loadPreferences,
  savePreferences,
  loadMistakes,
  saveMistakes,
  newGameId,
  savePracticeResult,
  updatePracticeAnalysis,
} from './storage.js';
import { pickAutoMistakeFromAnalysis, recordMistake } from './adaptive.js';
import { analyzeReview } from './review-analysis.js';
import {
  CENTER_GUIDE_SQUARES,
  isScenarioId,
  opponentById,
  resolveOpponent,
  scenarioById,
  scenarioFen,
} from './practice-scenarios.js';

export { OPPONENTS, PRACTICE_SCENARIOS } from './practice-scenarios.js';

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

// One plain sentence about the computer's move; a promotion is worth naming twice.
const engineMoveText = (played) => {
  const mover = nameOf({ color: played.color, type: played.piece || played.promotion });
  if (!played.promotion) return text.practice.engineMoved(mover, played.from, played.to);
  const queen = nameOf({ color: played.color, type: played.promotion });
  return text.practice.engineMovedPromotion(mover, queen, played.from, played.to);
};

const validCombo = (settings) => {
  if (!settings || !['w', 'b'].includes(settings.side)) return false;
  if (settings.scenarioId !== undefined && settings.scenarioId !== null && !isScenarioId(settings.scenarioId)) {
    return false;
  }
  if (settings.opponent !== undefined) {
    const opp = opponentById(settings.opponent);
    if (!opp) return false;
    if (settings.assistance !== undefined && settings.assistance !== opp.assistance) return false;
    if (settings.level !== undefined && Number(settings.level) !== opp.level) return false;
    return true;
  }
  return COMBOS.some((combo) => combo.assistance === settings.assistance && combo.level === Number(settings.level));
};

function normalizeSettings(settings) {
  const opp = settings.opponent !== undefined ? opponentById(settings.opponent) : null;
  const assistance = opp ? opp.assistance : settings.assistance;
  const level = opp ? opp.level : Number(settings.level);
  return {
    side: settings.side,
    assistance,
    level,
    ...(opp ? { opponent: opp.id } : {}),
    ...(isScenarioId(settings.scenarioId) ? { scenarioId: settings.scenarioId } : {}),
  };
}

export { losesMaterial, reviewFacts } from './review.js';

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
    this.analysisStatus = 'idle';
    this.analysis = [];
    this.highlights = [];
    this.lastEvent = null;
    this.lastMoveFacts = null;
    this.engineTurn = Promise.resolve();
    this.suspended = false;
    this.analysisVersion = 0;
    this.dirty = { game: false, settings: false, result: null, analysis: null };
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
      this.undoRemaining = Math.min(undoRemaining, this.undoLimit);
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
    this.opponent = resolveOpponent(this.settings);
    this.scenario = scenarioById(this.settings.scenarioId);
    this.gameId = null;
    this.game = new RulesGame(scenarioFen(this.settings.scenarioId, this.settings.side));
    this.moves = [];
    this.ended = false;
    this.result = null;
    this.highlights = [];
    this.lastEvent = null;
    this.lastMoveFacts = null;
    this.feedback = '';
    this.hintText = '';
    this.hintSquares = [];
    this.selected = null;
    this.thinking = false;
    this.engineFailed = false;
    this.warning = null;
    this.review = [];
    this.analysisStatus = 'idle';
    this.analysis = [];
    this.undoLimit = this.opponent.undoLimit;
    this.undoRemaining = this.undoLimit;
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
    this.dirty.settings = !savePreferences(this.storage, this.settings);
    this.storageNotice = this.dirty.settings ? text.storage.unavailable : text.practice.saved;
  }

  #save() {
    // An untouched board is not a game yet; do not resume it after a refresh.
    if (this.ended || !this.moves.length) {
      this.dirty.game = !clearGame(this.storage);
      if (this.dirty.game) this.storageNotice = text.storage.unavailable;
      return;
    }
    const saved = saveGame(
      this.storage,
      this.settings,
      this.moves,
      Number.isFinite(this.undoRemaining) ? this.undoRemaining : null,
      this.gameId,
    );
    this.dirty.game = !saved;
    if (!saved) this.storageNotice = text.storage.unavailable;
  }

  // Retry any failed saves before leaving or switching profiles.
  hasUnsavedChanges() {
    return Boolean(this.dirty.game || this.dirty.settings || this.dirty.result || this.dirty.analysis);
  }

  flush() {
    let ok = true;
    if (this.dirty.settings) {
      if (savePreferences(this.storage, this.settings)) this.dirty.settings = false;
      else ok = false;
    }
    if (this.dirty.game) {
      if (this.ended || !this.moves.length) {
        if (clearGame(this.storage)) this.dirty.game = false;
        else ok = false;
      } else if (
        saveGame(
          this.storage,
          this.settings,
          this.moves,
          Number.isFinite(this.undoRemaining) ? this.undoRemaining : null,
          this.gameId,
        )
      ) {
        this.dirty.game = false;
      } else {
        ok = false;
      }
    }
    if (this.dirty.result) {
      if (savePracticeResult(this.storage, this.dirty.result)) this.dirty.result = null;
      else ok = false;
    }
    if (this.dirty.analysis) {
      const { id, analysis } = this.dirty.analysis;
      if (updatePracticeAnalysis(this.storage, id, analysis)) this.dirty.analysis = null;
      else ok = false;
    }
    if (!ok) this.storageNotice = this.dirty.result ? text.storage.resultUnavailable : text.storage.unavailable;
    else if (this.started) this.storageNotice = text.practice.saved;
    return ok;
  }

  // Pause interaction and invalidate in-flight engine requests on profile switch.
  suspend() {
    if (this.suspended) return;
    this.suspended = true;
    this.cancelAnalysis();
    this.#invalidate();
  }

  resume() {
    if (!this.suspended) return;
    this.suspended = false;
    if (this.started && !this.ended && this.game.turn !== this.settings.side && !this.thinking) this.#think();
    this.onChange();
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
  // The computer's most recent move, derived from the move list so undo, restart,
  // a restored save and a finished game all agree without any extra state.
  get lastEngineMove() {
    const engineMovesEven = this.settings.side === 'b';
    for (let index = this.moves.length - 1; index >= 0; index--) {
      if ((index % 2 === 0) === engineMovesEven) {
        return { from: this.moves[index].from, to: this.moves[index].to };
      }
    }
    return null;
  }
  get opponentId() {
    return this.opponent?.id || resolveOpponent(this.settings).id;
  }
  get scenarioId() {
    return this.scenario?.id || null;
  }
  get centerGuideSquares() {
    if (!this.started || this.ended || !this.scenario?.centerGuidePlies) return [];
    return this.moves.length < this.scenario.centerGuidePlies ? CENTER_GUIDE_SQUARES : [];
  }
  get guideSquares() {
    if (!this.started || this.settings.assistance !== 'learn' || !this.playerTurn || !this.selected) return [];
    return [...new Set(this.game.legalMoves(this.selected).map((move) => move.to))];
  }
  get undoLabel() {
    return Number.isFinite(this.undoLimit) && this.undoLimit > 0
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
    if (!validCombo(settings)) throw new Error('无效的陪练设置');
    const next = normalizeSettings(settings);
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
    if (this.suspended) return { status: 'wait' };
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
    this.lastEvent = null;
    const mover = this.settings.side;
    const victimColor = mover === 'w' ? 'b' : 'w';
    const wasCheck = this.game.inCheck;
    const victimDefended = !played.captured || played.flags.includes('e') || this.game.game.isAttacked(to, victimColor);
    this.game.move(from, to, promotion);
    this.moves.push({ from, to, ...(promotion ? { promotion } : {}) });
    // Transient facts for the sound cue of the latest played move (either side).
    this.lastMoveFacts = {
      captured: Boolean(played.captured),
      castle: /[kq]/.test(played.flags || ''),
      promotion: Boolean(played.promotion),
      check: /[+#]/.test(played.san || ''),
    };
    this.lastEvent =
      wasCheck && !this.game.inCheck
        ? 'practice-responded-check'
        : played.captured && !victimDefended
          ? 'practice-won-piece'
          : 'practice-moved';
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
    if (!this.started || this.ended || this.thinking || this.suspended) return;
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
      reply = this.engine.request(fen, this.opponent?.engineProfile ?? this.settings.level);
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
        this.lastMoveFacts = {
          captured: Boolean(played.captured),
          castle: /[kq]/.test(played.flags || ''),
          promotion: Boolean(played.promotion),
          check: /[+#]/.test(played.san || ''),
        };
        this.feedback = engineMoveText(played);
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
    if (this.suspended || !this.started || this.ended || this.thinking || this.game.turn === this.settings.side) return;
    this.feedback = '';
    this.#think();
    this.onChange();
  }

  undo() {
    if (this.suspended) return { status: 'wait' };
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
    if (this.suspended || !this.started || this.ended || !this.playerTurn || this.settings.assistance === 'solo')
      return '';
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
    if (this.suspended || !this.claimable) return false;
    this.#finish('claim', text.practice.claimed);
    return true;
  }

  // Leave the board and show the setup screen again; the next game may use other settings.
  openSetup() {
    if (this.suspended || !this.started) return;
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
    if (this.suspended || !this.started || this.ended) return;
    this.#finish('early', text.practice.endedEarly);
  }

  cancelAnalysis() {
    this.analysisVersion++;
    if (this.analysisStatus !== 'running') return;
    this.analysisStatus = 'idle';
    this.analysis = [];
    try {
      this.engine.cancel?.();
    } catch {
      /* the worker may already be gone */
    }
    this.onChange();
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
    this.highlights = gameHighlights(this.game, this.settings.side);
    this.feedback = message || this.resultText;
    this.analysis = [];
    this.analysisStatus = 'idle';
    if (!this.gameId) this.gameId = newGameId();
    const id = this.gameId;
    // An abandoned empty board is not a game; only finished games with moves are kept.
    if (this.moves.length) {
      this.analysisStatus = typeof this.engine.analyze === 'function' ? 'running' : 'unavailable';
      const record = {
        id,
        endedAt: new Date().toISOString(),
        settings: { ...this.settings },
        result: { ...this.result },
        moves: this.moves.map((move) => ({ ...move })),
        review: this.review.map((fact) => ({ ...fact })),
        highlights: this.highlights.map((item) => ({ ...item })),
        analysis: [],
      };
      const saved = savePracticeResult(this.storage, record);
      if (!saved) {
        this.storageNotice = text.storage.resultUnavailable;
        this.dirty.result = record;
      } else {
        this.dirty.result = null;
      }
    }
    this.dirty.game = !clearGame(this.storage);
    this.onChange();
    if (this.analysisStatus === 'running') this.#analyzeReview(id);
  }

  #analyzeReview(id) {
    const game = this.game;
    const playerColor = this.settings.side;
    const facts = this.review;
    const token = ++this.analysisVersion;
    const isCurrent = () =>
      this.ended && this.gameId === id && this.analysisStatus === 'running' && this.analysisVersion === token;
    analyzeReview({
      game,
      playerColor,
      facts,
      isCurrent,
      analyze: (fen) => this.engine.analyze(fen),
    })
      .then(({ analysis, cancelled, failed }) => {
        if (cancelled || !isCurrent()) return;
        this.analysis = analysis;
        this.analysisStatus = analysis.length ? 'ready' : failed ? 'unavailable' : 'ready';
        if (analysis.length) {
          if (updatePracticeAnalysis(this.storage, id, analysis)) {
            this.dirty.analysis = null;
          } else {
            this.dirty.analysis = { id, analysis };
            this.storageNotice = text.storage.unavailable;
          }
          this.#autoEnrollMistake(analysis, playerColor);
        }
        this.onChange();
      })
      .catch(() => {
        if (!isCurrent()) return;
        this.analysisStatus = 'unavailable';
        this.onChange();
      });
  }

  #autoEnrollMistake(analysis, side) {
    if (!this.storage) return;
    try {
      const input = pickAutoMistakeFromAnalysis(analysis, side);
      if (!input) return;
      const current = loadMistakes(this.storage);
      saveMistakes(this.storage, recordMistake(current, input));
    } catch {
      /* mistakes notebook is non-authoritative and stays silent on failure */
    }
  }

  #result() {
    const status = this.game.status;
    if (status.result === 'checkmate') return { winner: this.game.turn === 'w' ? 'b' : 'w', reason: 'checkmate' };
    if (status.result) return { winner: null, reason: status.result };
    return { winner: null, reason: 'early' };
  }
}
