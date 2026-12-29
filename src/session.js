// The single owner of learning state, shared by the page and workflow tests. The
// board is rebuilt from the saved moves only when the record changes, never on read.
import { lessons, pieces } from './courses.js';
import { text } from './text.js';
import {
  createBoard,
  replay,
  attempt,
  errorMessage,
  movableSquares,
  clueSquares,
  demonstration,
  claimReady,
  notationChoiceReason,
} from './lesson.js';
import { load, save, freshRecord, loadActiveLesson, saveActiveLesson, storageMessage } from './storage.js';
import { requestHint, completeAttempt, restartProgress, lessonStatus } from './progress.js';
import { deriveLessonCausal, deriveStuckPieceCausal } from './causal.js';

export class LearningSession {
  constructor(storage) {
    this.storage = storage;
    this.records = new Map();
    this.dirty = false;
    this.course = loadActiveLesson(storage);
    this.#open();
  }

  read(course) {
    if (!this.records.has(course.id)) this.records.set(course.id, load(this.storage, course));
    return this.records.get(course.id);
  }

  #open() {
    this.record = this.read(this.course);
    this.#rebuild();
    this.feedback = this.welcome();
    this.lastMoveFacts = null;
    this.lastCausal = null;
  }

  clearCausal() {
    this.lastCausal = null;
  }

  #rebuild() {
    const { course, record } = this;
    try {
      ({ board: this.board, solved: this.solved } = replay(course, record.phase, record.moves));
    } catch {
      // Legacy positions that cannot be replayed restart the board but keep progress.
      if (!record.legacy) {
        record.recoveryRequired = true;
        record.storageStatus = 'damaged';
      }
      record.moves = [];
      this.board = createBoard(course, record.phase);
      this.solved = false;
    }
    this.selected = this.#autoSelect();
  }

  #autoSelect() {
    const squares = movableSquares(this.board);
    return squares.length === 1 ? squares[0] : null;
  }

  get progress() {
    return this.record.progress;
  }
  get phase() {
    return this.record.phase;
  }
  get goal() {
    return this.course[this.phase].goal;
  }
  get status() {
    return lessonStatus(this.record);
  }
  get instruction() {
    return this.course[this.phase].instruction || this.course.instruction;
  }
  // The most recent move played, including a scripted reply, so the lesson board can
  // show where the last piece came from. Derived from the saved move list, so a
  // rebuild after refresh, a phase change or a restart keeps it correct.
  get lastMove() {
    const move = this.record.moves.at(-1);
    return move ? { from: move.from, to: move.to } : null;
  }
  get targetSquares() {
    if (this.previewMove) return [this.previewMove.to];
    return this.goal.square && !this.solved ? [this.goal.square] : [];
  }
  get notationChoices() {
    return this.goal.type === 'notation' && this.goal.kind === 'choose-san' && !this.solved ? this.goal.choices : [];
  }
  get previewMove() {
    return this.goal.type === 'notation' && this.goal.kind === 'choose-san' && !this.solved
      ? { from: this.goal.from, to: this.goal.to }
      : null;
  }
  get hintsAvailable() {
    return this.phase === 'practice' && !this.solved;
  }
  get storageNotice() {
    return storageMessage(this.record.storageStatus);
  }

  // Claim-type goals finish from the panel once the position allows the claim.
  get claimable() {
    return this.goal.type === 'claim-draw' && !this.solved && claimReady(this.goal, this.board);
  }

  get clueSquares() {
    if (!this.hintsAvailable || this.progress.hintLevel < 2) return [];
    const from = this.selected ? [this.selected] : movableSquares(this.board);
    return [...new Set(from.flatMap((square) => clueSquares(this.course, this.board, this.goal, square)))];
  }

  get hintText() {
    if (!this.hintsAvailable || !this.progress.hintLevel) return '';
    if (this.progress.hintLevel === 3) return demonstration(this.course, this.board, this.goal);
    const hints = this.course.hints || pieces[this.course.piece].hints;
    return hints[this.progress.hintLevel - 1];
  }

  welcome() {
    if (this.solved) return text.feedback.welcomeSolved;
    if (this.notationChoices.length) return text.feedback.notationPickChoice;
    const piece = this.selected && this.board.pieceAt(this.selected);
    return piece ? text.feedback.welcome(pieces[piece.type].name) : text.feedback.welcomeMany;
  }

  select(id) {
    const course = lessons.find((item) => item.id === id);
    if (!course) return;
    this.course = course;
    this.#open();
    if (!saveActiveLesson(this.storage, id) && !this.record.recoveryRequired) {
      this.record.storageStatus = 'unavailable';
      this.dirty = true;
    }
  }

  persist() {
    this.records.set(this.course.id, this.record);
    if (this.record.recoveryRequired) return;
    const saved = save(this.storage, this.record, this.course.id);
    const activeSaved = saveActiveLesson(this.storage, this.course.id);
    this.record.storageStatus = saved && activeSaved ? 'saved' : 'unavailable';
    this.dirty = !(saved && activeSaved);
  }

  hasUnsavedChanges() {
    return this.dirty;
  }

  // Retry a failed save before switching profiles; returns true when safe to leave.
  flush() {
    if (!this.dirty) return true;
    if (this.record.recoveryRequired) {
      this.dirty = false;
      return true;
    }
    this.persist();
    return !this.dirty;
  }

  click(square, promotion) {
    if (this.solved) {
      this.feedback = text.feedback.alreadySolved;
      return;
    }
    if (this.notationChoices.length) {
      this.feedback = text.feedback.notationPickChoice;
      return;
    }
    this.lastCausal = null;
    const piece = this.board.pieceAt(square);
    // Tapping any own piece is a selection attempt, never a mistake.
    if (piece?.color === 'w') {
      if (this.board.legalMoves(square).length) {
        this.selected = square;
        this.feedback = text.feedback.selected(pieces[piece.type].name);
      } else {
        this.feedback = text.feedback.pieceStuck(pieces[piece.type].name);
        this.lastCausal = deriveStuckPieceCausal(this.board, square);
      }
      return;
    }
    if (!this.selected) {
      this.feedback = text.feedback.pickPiece;
      return;
    }
    const { record } = this;
    const from = this.selected;
    const boardBefore = this.board.clone();
    const result = attempt(this.course, this.board, this.goal, from, square, promotion);
    if (result.status === 'choose-promotion') return result;
    record.started = true;
    if (result.status === 'moved' || result.status === 'solved') {
      const { to, promotion: promoted } = result.move;
      // Transient facts for the sound cue of this action only; never persisted.
      this.lastMoveFacts = {
        captured: Boolean(result.move.captured),
        castle: /[kq]/.test(result.move.flags || ''),
        promotion: Boolean(promoted),
        check: /[+#]/.test(result.move.san || ''),
      };
      record.moves = [...record.moves, { from, to, ...(promoted ? { promotion: promoted } : {}) }];
      if (result.reply) {
        record.moves = [
          ...record.moves,
          {
            from: result.reply.from,
            to: result.reply.to,
            ...(result.reply.promotion ? { promotion: result.reply.promotion } : {}),
          },
        ];
      }
      this.selected = this.course.mode === 'legal' ? null : to;
    } else {
      record.errors++;
      this.feedback = errorMessage(this.course, this.board, from, result);
    }
    if (result.status === 'moved') {
      this.feedback = this.goal.type === 'claim-draw' ? text.feedback.claimReady(this.goal.kind) : text.feedback.goOn;
    }
    if (result.status === 'solved') {
      this.solved = true;
      record.progress = completeAttempt(this.progress, this.phase, record.errors);
      this.feedback =
        this.phase === 'practice'
          ? text.feedback.solved
          : record.errors
            ? text.feedback.checkFinishedWithErrors
            : text.feedback.checkPassed;
    }
    if (result.status !== 'moved') {
      this.lastCausal = deriveLessonCausal({
        boardBefore,
        boardAfter: this.board,
        course: this.course,
        goal: this.goal,
        from,
        to: square,
        promotion,
        result,
      });
    }
    this.persist();
  }

  hint() {
    if (!this.hintsAvailable) return;
    this.lastCausal = null;
    this.record.progress = requestHint(this.progress);
    this.record.started = true;
    this.persist();
  }

  chooseNotation(choice) {
    if (this.solved || !this.notationChoices.length) return;
    this.lastCausal = null;
    const { record } = this;
    record.started = true;
    if (choice !== this.goal.san) {
      record.errors++;
      this.feedback = text.feedback[notationChoiceReason(choice, this.goal)] || text.feedback.notationChoiceGeneric;
      this.persist();
      return;
    }
    const { from, to, promotion } = this.goal;
    const result = attempt(this.course, this.board, this.goal, from, to, promotion);
    if (result.status !== 'solved') return;
    record.moves = [...record.moves, { from, to, ...(promotion ? { promotion } : {}) }];
    this.solved = true;
    this.selected = null;
    record.progress = completeAttempt(this.progress, this.phase, record.errors);
    this.feedback =
      this.phase === 'practice'
        ? text.feedback.solved
        : record.errors
          ? text.feedback.checkFinishedWithErrors
          : text.feedback.checkPassed;
    this.persist();
  }

  // Completing a claim-type goal: the child presses 申请和棋 when it becomes available.
  claim() {
    if (!this.claimable) return;
    this.lastCausal = null;
    this.solved = true;
    this.record.progress = completeAttempt(this.progress, this.phase, this.record.errors);
    this.feedback =
      this.phase === 'practice'
        ? text.feedback.solved
        : this.record.errors
          ? text.feedback.checkFinishedWithErrors
          : text.feedback.checkPassed;
    this.persist();
  }

  #enter(phase, feedback) {
    Object.assign(this.record, { phase, moves: [], errors: 0, started: true });
    this.#rebuild();
    this.feedback = feedback;
    this.lastCausal = null;
    this.persist();
  }

  check() {
    if (this.progress.practiceDone) this.#enter('check', text.feedback.checkStart);
  }

  // Skipping a challenge records nothing.
  skipCheck() {
    if (this.phase === 'check' && !this.solved) this.#enter('practice', text.feedback.skipped);
  }

  restart() {
    this.record = { ...freshRecord(), started: true, progress: restartProgress(this.progress), storageStatus: 'ready' };
    this.#rebuild();
    this.feedback = text.feedback.restarted;
    this.lastCausal = null;
    this.persist();
  }
}
