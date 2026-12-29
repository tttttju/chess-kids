// Offline Pass & Play family match controller and online invite-link helpers.
// Drives RulesGame for every move and persists to chess-kids-local-match-v1;
// never touches the DOM and never warms up Stockfish until a game naturally ends.
import { RulesGame } from './rules.js';
import { pieces } from './courses.js';
import { text } from './text.js';
import { reviewFacts, gameHighlights } from './review.js';
import { analyzeReview } from './review-analysis.js';
import { loadLocalMatch, saveLocalMatch, clearLocalMatch, loadMistakes, saveMistakes } from './storage.js';
import { pickAutoMistakeFromAnalysis, recordMistake } from './adaptive.js';

export const LOCAL_ORIENTATIONS = Object.freeze(['face-to-face', 'flip-turn']);
export const LOCAL_CHILD_SIDES = Object.freeze(['w', 'b', 'both']);
export const LOCAL_HANDICAPS = Object.freeze(['none', 'no-rook', 'no-queen']);
export const DEFAULT_LOCAL_CONFIG = Object.freeze({
  orientation: 'face-to-face',
  childSide: 'w',
  allowUndo: true,
  handicap: 'none',
});

const DRAW_RESULT_KEYS = {
  stalemate: 'stalemate',
  insufficient_material: 'insufficient',
  seventy_five_moves: 'seventyFive',
  fivefold_repetition: 'fivefold',
  claim: 'claim',
  early: 'early',
};

const opponentOf = (color) => (color === 'w' ? 'b' : 'w');
const nameOf = ({ color, type }) => (color === 'w' ? text.white : text.black) + pieces[type].name;
const simpleMove = (move) => ({
  from: move.from,
  to: move.to,
  ...(move.promotion ? { promotion: move.promotion } : {}),
});

// Standard legal handicap FENs with matching castling rights.
// When childSide is 'w' or 'both', parent plays Black (remove a8 rook or d8 queen).
// When childSide is 'b', parent plays White (remove a1 rook or d1 queen).
export function handicapFen(handicap = 'none', childSide = 'w') {
  if (handicap === 'none') return undefined;
  const parentIsWhite = childSide === 'b';
  if (handicap === 'no-rook') {
    return parentIsWhite
      ? 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/1NBQKBNR w Kkq - 0 1'
      : '1nbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQk - 0 1';
  }
  if (handicap === 'no-queen') {
    return parentIsWhite
      ? 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNB1KBNR w KQkq - 0 1'
      : 'rnb1kbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1';
  }
  return undefined;
}

export function normalizeLocalConfig(input = {}) {
  return {
    orientation: LOCAL_ORIENTATIONS.includes(input?.orientation) ? input.orientation : DEFAULT_LOCAL_CONFIG.orientation,
    childSide: LOCAL_CHILD_SIDES.includes(input?.childSide) ? input.childSide : DEFAULT_LOCAL_CONFIG.childSide,
    allowUndo: typeof input?.allowUndo === 'boolean' ? input.allowUndo : DEFAULT_LOCAL_CONFIG.allowUndo,
    handicap: LOCAL_HANDICAPS.includes(input?.handicap) ? input.handicap : DEFAULT_LOCAL_CONFIG.handicap,
  };
}

// Room code sanitization, extraction & invite link builder shared with online-view.js.
const ROOM_CODE_PATTERN = /^[A-HJ-NP-Z2-9]{6}$/;
const ROOM_QUERY_PATTERN = /[?&#]room=([^&#\s]+)/i;
const ROOM_TOKEN_PATTERN =
  /(?:^|[^A-Za-z0-9])([A-HJ-NP-Za-hj-np-z2-9]{3}[\s-]?[A-HJ-NP-Za-hj-np-z2-9]{3})(?:$|[^A-Za-z0-9])/;
const CONFUSING_CHARS_PATTERN = /[01OoIi]/;

export function sanitizeRoomCode(raw) {
  if (typeof raw !== 'string') return '';
  return raw
    .trim()
    .toUpperCase()
    .replace(/[^A-HJ-NP-Z2-9]/g, '')
    .slice(0, 6);
}

export function isValidRoomCode(code) {
  return typeof code === 'string' && ROOM_CODE_PATTERN.test(code);
}

// Extracts a 6-character room code from pasted invite links, WeChat snippets
// (e.g. "房间码：K7M-2QX") or normal incremental typing.
export function extractRoomCode(raw) {
  if (typeof raw !== 'string') return '';
  const queryMatch = raw.match(ROOM_QUERY_PATTERN);
  if (queryMatch) {
    try {
      const fromQuery = sanitizeRoomCode(decodeURIComponent(queryMatch[1]));
      if (isValidRoomCode(fromQuery)) return fromQuery;
    } catch {
      /* fall through to token scan */
    }
  }
  const tokenMatch = raw.match(ROOM_TOKEN_PATTERN);
  if (tokenMatch) {
    const candidate = sanitizeRoomCode(tokenMatch[1]);
    if (isValidRoomCode(candidate)) return candidate;
  }
  return sanitizeRoomCode(raw);
}

export function hasConfusingRoomChars(raw) {
  if (typeof raw !== 'string') return false;
  const trimmed = raw.trim();
  if (!trimmed || trimmed.length > 16 || /^https?:\/\//i.test(trimmed)) return false;
  return CONFUSING_CHARS_PATTERN.test(trimmed);
}

export function buildInviteUrl({ origin = '', pathname = '/', room = '', mode = 'family', server = '' } = {}) {
  const code = sanitizeRoomCode(room);
  if (!isValidRoomCode(code)) return '';
  const safePath = typeof pathname === 'string' && pathname ? pathname : '/';
  const safeOrigin = typeof origin === 'string' ? origin : '';
  const parts = [`room=${code}`];
  if (mode) parts.push(`mode=${encodeURIComponent(mode)}`);
  const cleanServer = typeof server === 'string' ? server.trim().replace(/\/+$/, '') : '';
  if (/^wss?:\/\/\S+$/i.test(cleanServer)) {
    parts.push(`server=${encodeURIComponent(cleanServer)}`);
  }
  return `${safeOrigin}${safePath}#online?${parts.join('&')}`;
}

function replaySavedRecord(saved) {
  if (!saved) return null;
  let game;
  try {
    game = new RulesGame(handicapFen(saved.config.handicap, saved.config.childSide));
  } catch {
    return null;
  }
  const moves = [];
  for (const move of saved.moves) {
    const played = game.move(move.from, move.to, move.promotion);
    if (!played) return null;
    moves.push(simpleMove(played));
  }
  return { game, moves };
}

export class LocalMatch {
  constructor(storage, engine = null, { onChange } = {}) {
    this.storage = storage;
    this.engine = engine;
    this.onChange = onChange || (() => {});
    this.config = { ...DEFAULT_LOCAL_CONFIG };
    this.started = false;
    this.ended = false;
    this.endedEarly = false;
    this.result = null;
    this.game = new RulesGame();
    this.moves = [];
    this.selected = null;
    this.feedback = '';
    this.lastMoveFacts = null;
    this.review = [];
    this.highlights = [];
    this.analysis = [];
    this.analysisStatus = 'idle';
    this.analysisPromise = null;
    this.version = 0;
    this.analysisVersion = 0;
    this.suspended = false;
    this.dirty = false;
    this.savedRecord = null;
    this.#boot();
  }

  #boot() {
    const saved = loadLocalMatch(this.storage);
    if (!saved) return;
    const replayed = replaySavedRecord(saved);
    if (!replayed) {
      clearLocalMatch(this.storage);
      return;
    }
    this.config = { ...saved.config };
    if (!saved.result && !saved.endedEarly && replayed.moves.length > 0 && !replayed.game.status.result) {
      this.savedRecord = saved;
    }
  }

  get board() {
    return this.game;
  }
  get turn() {
    return this.game.turn;
  }
  get hasSavedGame() {
    return Boolean(this.savedRecord && this.savedRecord.moves.length > 0);
  }
  get savedPlies() {
    return this.savedRecord?.moves.length ?? 0;
  }
  get flipped() {
    if (this.config.orientation === 'face-to-face') return false;
    if (this.ended) return this.config.childSide === 'b';
    return this.game.turn === 'b';
  }
  get rotateBlackPieces() {
    return this.config.orientation === 'face-to-face';
  }
  get reviewSide() {
    return this.config.childSide === 'b' ? 'b' : 'w';
  }
  get lastMove() {
    const move = this.moves.at(-1);
    return move ? { from: move.from, to: move.to } : null;
  }
  get guideSquares() {
    if (!this.started || this.ended || !this.selected) return [];
    const show = this.config.childSide === 'both' || this.config.childSide === this.game.turn;
    if (!show) return [];
    return [...new Set(this.game.legalMoves(this.selected).map((move) => move.to))];
  }
  get claimable() {
    if (!this.started || this.ended) return false;
    const status = this.game.status;
    return status.canClaimThreefold || status.canClaimFiftyMoves;
  }
  get canUndo() {
    return this.started && !this.ended && this.config.allowUndo && this.moves.length > 0;
  }
  get resultText() {
    if (!this.started || !this.ended || !this.result) return '';
    const { winner, reason } = this.result;
    if (reason === 'checkmate') {
      return winner === 'w' ? text.localMatch.result.winWhite : text.localMatch.result.winBlack;
    }
    if (reason === 'resign') {
      return winner === 'w' ? text.localMatch.result.resignBlack : text.localMatch.result.resignWhite;
    }
    return text.localMatch.result[DRAW_RESULT_KEYS[reason] || 'claim'];
  }
  get statusText() {
    if (!this.started) return '';
    if (this.ended) return this.resultText;
    return text.localMatch.turn(this.game.turn);
  }

  #buildRecord() {
    return {
      version: 1,
      config: { ...this.config },
      moves: this.moves.map(simpleMove),
      endedEarly: this.endedEarly,
      result: this.result ? { winner: this.result.winner, reason: this.result.reason } : null,
    };
  }

  #save() {
    const record = this.#buildRecord();
    if (!this.ended && this.moves.length > 0) this.savedRecord = record;
    else this.savedRecord = null;
    if (!this.moves.length && !this.ended) {
      const ok = clearLocalMatch(this.storage);
      this.dirty = !ok && Boolean(this.storage);
      return ok;
    }
    const ok = saveLocalMatch(this.storage, record);
    this.dirty = !ok && Boolean(this.storage);
    return ok;
  }

  #resetBoard(config = this.config) {
    this.cancelAnalysis();
    this.version++;
    this.config = normalizeLocalConfig(config);
    this.game = new RulesGame(handicapFen(this.config.handicap, this.config.childSide));
    this.moves = [];
    this.selected = null;
    this.ended = false;
    this.endedEarly = false;
    this.result = null;
    this.feedback = '';
    this.lastMoveFacts = null;
    this.review = [];
    this.highlights = [];
    this.analysis = [];
    this.analysisStatus = 'idle';
    this.analysisPromise = null;
  }

  start(config = this.config) {
    this.#resetBoard(config);
    this.started = true;
    this.savedRecord = null;
    this.#save();
    this.onChange();
    return this;
  }

  resumeSaved() {
    const saved = this.savedRecord || loadLocalMatch(this.storage);
    if (!saved || saved.result || saved.endedEarly || !saved.moves.length) return false;
    const replayed = replaySavedRecord(saved);
    if (!replayed || replayed.game.status.result) {
      this.savedRecord = null;
      clearLocalMatch(this.storage);
      return false;
    }
    this.cancelAnalysis();
    this.version++;
    this.config = { ...saved.config };
    this.game = replayed.game;
    this.moves = replayed.moves;
    this.started = true;
    this.ended = false;
    this.endedEarly = false;
    this.result = null;
    this.selected = null;
    this.feedback = '';
    this.lastMoveFacts = null;
    this.review = [];
    this.highlights = [];
    this.analysis = [];
    this.analysisStatus = 'idle';
    this.analysisPromise = null;
    this.savedRecord = saved;
    this.onChange();
    return true;
  }

  restart(newConfig = null) {
    this.#resetBoard(newConfig ? { ...this.config, ...newConfig } : this.config);
    this.started = true;
    this.savedRecord = null;
    this.#save();
    this.onChange();
    return this;
  }

  close() {
    this.cancelAnalysis();
    const wasEnded = this.ended;
    const hadMoves = this.moves.length > 0;
    const activeRecord = !wasEnded && hadMoves ? this.#buildRecord() : null;
    this.started = false;
    this.selected = null;
    this.feedback = '';
    this.lastMoveFacts = null;
    this.savedRecord = activeRecord;
    if (wasEnded) {
      clearLocalMatch(this.storage);
      this.dirty = false;
    }
    this.onChange();
  }

  tap(square, promotion) {
    if (!this.started) return { status: 'inactive' };
    if (this.suspended) return { status: 'wait' };
    if (this.ended) {
      this.feedback = text.localMatch.endedTap;
      return { status: 'ended' };
    }
    const turn = this.game.turn;
    const piece = this.game.pieceAt(square);
    if (piece?.color === turn) {
      if (!this.game.legalMoves(square).length) {
        this.selected = null;
        this.feedback = text.localMatch.cannotMove(nameOf(piece));
        return { status: 'idle' };
      }
      this.selected = square;
      this.feedback = text.localMatch.selectPiece(nameOf(piece));
      return { status: 'select', square };
    }
    if (!this.selected) {
      this.feedback = text.localMatch.pickPiece(turn);
      return { status: 'idle' };
    }
    return this.#move(this.selected, square, promotion);
  }

  #move(from, to, promotion) {
    const turn = this.game.turn;
    const trial = this.game.clone();
    const candidate = trial.move(from, to, promotion);
    if (!candidate) {
      if (promotion === undefined) {
        const promotions = this.game
          .legalMoves(from)
          .filter((move) => move.to === to && move.promotion)
          .map((move) => move.promotion);
        if (promotions.length) return { status: 'choose-promotion', promotions, color: turn };
      }
      this.feedback = text.localMatch.illegal;
      return { status: 'illegal' };
    }
    const played = this.game.move(from, to, promotion);
    this.moves.push(simpleMove(played));
    this.lastMoveFacts = {
      captured: Boolean(played.captured),
      castle: /[kq]/.test(played.flags || ''),
      promotion: Boolean(played.promotion),
      check: /[+#]/.test(played.san || ''),
    };
    this.selected = null;
    this.feedback = '';
    this.version++;
    if (this.game.status.result) {
      this.#finish(null, { natural: true });
      return { status: 'ended' };
    }
    this.#save();
    this.onChange();
    return { status: 'moved' };
  }

  undo() {
    if (this.suspended) return { status: 'wait' };
    if (!this.started || this.ended || !this.config.allowUndo || !this.moves.length) {
      if (this.started && !this.ended && !this.config.allowUndo) {
        this.feedback = text.localMatch.noUndo;
      }
      return { status: 'no-undo' };
    }
    this.game.undo();
    this.moves.pop();
    this.selected = null;
    this.lastMoveFacts = null;
    this.feedback = text.localMatch.undone;
    this.version++;
    this.#save();
    this.onChange();
    return { status: 'undone' };
  }

  claimDraw() {
    if (this.suspended || !this.claimable) return false;
    this.#finish({ winner: null, reason: 'claim' }, { natural: true });
    return true;
  }

  resign() {
    if (this.suspended || !this.started || this.ended) return false;
    const winner = opponentOf(this.game.turn);
    this.#finish({ winner, reason: 'resign' }, { natural: false });
    return true;
  }

  hasUnsavedChanges() {
    return Boolean(this.dirty);
  }

  flush() {
    if (!this.dirty) return true;
    if (!this.started && !this.hasSavedGame) {
      const ok = clearLocalMatch(this.storage);
      if (ok) this.dirty = false;
      return ok;
    }
    const record = this.started ? this.#buildRecord() : this.savedRecord;
    if (!record) {
      this.dirty = false;
      return true;
    }
    const ok = saveLocalMatch(this.storage, record);
    if (ok) this.dirty = false;
    return ok;
  }

  cancelAnalysis() {
    this.analysisVersion++;
    if (this.analysisStatus !== 'running') return;
    this.analysisStatus = 'idle';
    this.analysis = [];
    this.analysisPromise = null;
    try {
      this.engine?.cancel?.();
    } catch {
      /* worker may already be terminated */
    }
    this.onChange();
  }

  suspend() {
    if (this.suspended) return;
    this.suspended = true;
    this.cancelAnalysis();
  }

  resume() {
    if (!this.suspended) return;
    this.suspended = false;
    this.onChange();
  }

  #naturalResult() {
    const status = this.game.status;
    if (status.result === 'checkmate') {
      return { winner: opponentOf(this.game.turn), reason: 'checkmate' };
    }
    if (status.result) return { winner: null, reason: status.result };
    return { winner: null, reason: 'early' };
  }

  #finish(explicitResult, { natural }) {
    if (this.ended) return;
    this.ended = true;
    this.endedEarly = !natural;
    this.selected = null;
    this.result = explicitResult || this.#naturalResult();
    this.feedback = this.resultText;
    this.review = this.moves.length ? reviewFacts(this.game, this.reviewSide) : [];
    this.highlights = this.moves.length ? gameHighlights(this.game, this.reviewSide) : [];
    this.analysis = [];
    this.analysisStatus = 'idle';
    this.analysisPromise = null;
    this.#save();
    if (natural && this.moves.length && this.engine && typeof this.engine.analyze === 'function') {
      this.analysisStatus = 'running';
      this.onChange();
      this.#runAnalysis();
      return;
    }
    this.onChange();
  }

  #runAnalysis() {
    const token = ++this.analysisVersion;
    const game = this.game;
    const playerColor = this.reviewSide;
    const facts = this.review;
    const isCurrent = () =>
      this.started &&
      this.ended &&
      !this.suspended &&
      this.analysisStatus === 'running' &&
      this.analysisVersion === token;

    let sawResult = false;
    let sawNull = false;
    const analyze = async (fen) => {
      const result = await this.engine.analyze(fen);
      if (result && !result.failed) sawResult = true;
      else sawNull = true;
      return result;
    };

    this.analysisPromise = (async () => {
      try {
        if (typeof this.engine.warmup === 'function') {
          const ready = await this.engine.warmup();
          if (!isCurrent()) return;
          if (ready === false) {
            this.analysisStatus = 'unavailable';
            this.onChange();
            return;
          }
        }
        const { analysis, cancelled, failed } = await analyzeReview({
          game,
          playerColor,
          facts,
          isCurrent,
          analyze,
        });
        if (cancelled || !isCurrent()) return;
        this.analysis = analysis;
        if (analysis.length) {
          this.analysisStatus = 'ready';
          this.#autoEnrollMistake(analysis, playerColor);
        } else if (failed > 0 || (sawNull && !sawResult)) this.analysisStatus = 'unavailable';
        else this.analysisStatus = 'ready';
        this.onChange();
      } catch {
        if (!isCurrent()) return;
        this.analysisStatus = 'unavailable';
        this.onChange();
      }
    })();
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
}
