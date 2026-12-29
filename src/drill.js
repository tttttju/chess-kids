// Session controller for adaptive daily drills and mistake notebook reviews.
// Reuses src/lesson.js for all rules, clues, attempts and demonstrations; no DOM.
import { pieces } from './courses.js';
import { text } from './text.js';
import { localDay } from './progress.js';
import {
  createBoard,
  attempt,
  errorMessage,
  movableSquares,
  clueSquares,
  demonstration,
  claimReady,
  notationChoiceReason,
} from './lesson.js';
import { loadMistakes, saveMistakes } from './storage.js';
import { buildDailyDrill, activeMistakes, materializeMistake, recordMistake, recordCleanPass } from './adaptive.js';
import { ReviewRetrySession } from './review-retry.js';

export class DrillSession {
  constructor(storage) {
    this.storage = storage;
    this.mode = 'daily';
    this.items = [];
    this.index = 0;
    this.results = [];
    this.day = localDay();
    this.mistakes = loadMistakes(storage);
    this.finished = false;
    this.board = null;
    this.retrySession = null;
    this.moves = [];
    this.selected = null;
    this.solved = false;
    this.itemErrors = 0;
    this.hintLevel = 0;
    this.usedDemo = false;
    this.feedback = '';
  }

  startDaily(records, { day = localDay(), seedOffset = 0 } = {}) {
    this.mode = 'daily';
    this.day = day;
    this.mistakes = loadMistakes(this.storage);
    this.items = buildDailyDrill({ records, mistakes: this.mistakes, day, seedOffset });
    this.index = 0;
    this.results = [];
    this.finished = !this.items.length;
    this.#openCurrent();
  }

  startMistake(entry, { day = localDay() } = {}) {
    this.mode = 'mistake';
    this.day = day;
    this.mistakes = loadMistakes(this.storage);
    const ordered = activeMistakes(this.mistakes, day);
    const target = ordered.find((item) => item.id === entry?.id) || entry;
    const queue = target ? [target, ...ordered.filter((item) => item.id !== target.id)] : ordered;
    this.items = queue.map(materializeMistake).filter(Boolean);
    this.index = 0;
    this.results = [];
    this.finished = !this.items.length;
    this.#openCurrent();
  }

  #openCurrent() {
    const item = this.current;
    if (!item) {
      this.retrySession = null;
      this.board = null;
      this.moves = [];
      this.selected = null;
      this.solved = false;
      this.itemErrors = 0;
      this.hintLevel = 0;
      this.usedDemo = false;
      this.feedback = '';
      return;
    }
    if (item.mistakeSource === 'game') {
      this.retrySession = new ReviewRetrySession(item);
      this.board = this.retrySession.board;
      this.moves = this.retrySession.moves;
      this.selected = this.retrySession.selected;
      this.solved = false;
      this.itemErrors = 0;
      this.hintLevel = 0;
      this.usedDemo = false;
      this.feedback = this.retrySession.feedback;
      return;
    }
    this.retrySession = null;
    this.board = createBoard(item.course, item.phase);
    this.moves = [];
    this.solved = false;
    this.itemErrors = 0;
    this.hintLevel = 0;
    this.usedDemo = false;
    const movables = movableSquares(this.board);
    this.selected = movables.length === 1 ? movables[0] : null;
    this.feedback = this.#welcome();
  }

  #welcome() {
    if (this.notationChoices.length) return text.feedback.notationPickChoice;
    const piece = this.selected && this.board?.pieceAt(this.selected);
    return piece ? text.feedback.welcome(pieces[piece.type].name) : text.feedback.welcomeMany;
  }

  get current() {
    return this.items[this.index] || null;
  }
  get course() {
    return this.current?.course || null;
  }
  get phase() {
    return this.current?.phase || 'practice';
  }
  get goal() {
    return this.course?.[this.phase]?.goal || null;
  }
  get flipped() {
    return Boolean(this.retrySession?.flipped);
  }
  get lastCausal() {
    return this.retrySession?.lastCausal || null;
  }
  get side() {
    return this.retrySession?.side || 'w';
  }
  get instruction() {
    if (this.retrySession) return this.retrySession.instruction;
    if (!this.course) return '';
    return this.course[this.phase]?.instruction || this.course.instruction || '';
  }
  get lastMove() {
    if (this.retrySession) return this.retrySession.lastMove;
    const move = this.moves.at(-1);
    return move ? { from: move.from, to: move.to } : null;
  }
  get notationChoices() {
    return this.goal?.type === 'notation' && this.goal.kind === 'choose-san' && !this.solved ? this.goal.choices : [];
  }
  get previewMove() {
    return this.goal?.type === 'notation' && this.goal.kind === 'choose-san' && !this.solved
      ? { from: this.goal.from, to: this.goal.to }
      : null;
  }
  get targetSquares() {
    if (this.previewMove) return [this.previewMove.to];
    return this.goal?.square && !this.solved ? [this.goal.square] : [];
  }
  get claimable() {
    return this.goal?.type === 'claim-draw' && !this.solved && claimReady(this.goal, this.board);
  }
  get clueSquares() {
    if (this.retrySession) return this.retrySession.clueSquares;
    if (this.solved || this.hintLevel < 2 || !this.course) return [];
    const from = this.selected ? [this.selected] : movableSquares(this.board);
    return [...new Set(from.flatMap((square) => clueSquares(this.course, this.board, this.goal, square)))];
  }
  get hintText() {
    if (this.retrySession) return this.retrySession.hintText;
    if (this.solved || !this.hintLevel || !this.course) return '';
    if (this.hintLevel === 3) return demonstration(this.course, this.board, this.goal);
    const hints = this.course.hints || pieces[this.course.piece]?.hints || [];
    return hints[this.hintLevel - 1] || '';
  }
  get progress() {
    const solvedCount = this.results.filter((entry) => entry.solved).length;
    const cleanCount = this.results.filter((entry) => entry.solved && entry.clean).length;
    return {
      current: this.items.length ? Math.min(this.index + 1, this.items.length) : 0,
      total: this.items.length,
      solvedCount,
      cleanCount,
    };
  }

  #persistSolvedOutcome() {
    const item = this.current;
    if (!item) return;
    const clean = this.itemErrors === 0 && !this.usedDemo;
    this.results.push({ id: item.id, solved: true, clean });
    if (clean) {
      this.mistakes = recordCleanPass(this.mistakes, item.mistakeId, this.day);
    } else {
      this.mistakes = recordMistake(
        this.mistakes,
        item.mistakeSource === 'game'
          ? {
              source: 'game',
              fen: item.fen,
              side: item.side,
              played: item.played,
              best: item.best,
              kind: item.kind,
              knowledge: item.knowledge,
              difficulty: item.difficulty,
            }
          : item.mistakeSource === 'generated'
            ? {
                source: 'generated',
                template: item.template,
                seed: item.seed,
                knowledge: item.knowledge,
                difficulty: item.difficulty,
              }
            : {
                source: 'lesson',
                lessonId: item.lessonId,
                knowledge: item.knowledge,
                difficulty: item.difficulty,
              },
        this.day,
      );
    }
    saveMistakes(this.storage, this.mistakes);
  }

  click(square, promotion) {
    if (this.finished || !this.current) return;
    if (this.solved) {
      this.feedback = text.feedback.alreadySolved;
      return;
    }
    if (this.retrySession) {
      const result = this.retrySession.tap(square, promotion);
      if (result?.status === 'choose-promotion') return result;
      this.board = this.retrySession.board;
      this.moves = this.retrySession.moves;
      this.selected = this.retrySession.selected;
      this.feedback = this.retrySession.feedback;
      if (result?.status === 'same-mistake' || result?.status === 'retry' || result?.status === 'illegal') {
        this.itemErrors++;
      }
      if (result?.status === 'solved' && !this.solved) {
        this.solved = true;
        this.#persistSolvedOutcome();
      }
      return result;
    }
    if (this.notationChoices.length) {
      this.feedback = text.feedback.notationPickChoice;
      return;
    }
    const piece = this.board.pieceAt(square);
    if (piece?.color === 'w') {
      if (this.board.legalMoves(square).length) {
        this.selected = square;
        this.feedback = text.feedback.selected(pieces[piece.type].name);
      } else {
        this.feedback = text.feedback.pieceStuck(pieces[piece.type].name);
      }
      return;
    }
    if (!this.selected) {
      this.feedback = text.feedback.pickPiece;
      return;
    }
    const from = this.selected;
    const result = attempt(this.course, this.board, this.goal, from, square, promotion);
    if (result.status === 'choose-promotion') return result;
    if (result.status === 'moved' || result.status === 'solved') {
      const { to, promotion: promoted } = result.move;
      this.moves.push({ from, to, ...(promoted ? { promotion: promoted } : {}) });
      if (result.reply) {
        this.moves.push({
          from: result.reply.from,
          to: result.reply.to,
          ...(result.reply.promotion ? { promotion: result.reply.promotion } : {}),
        });
      }
      this.selected = this.course.mode === 'legal' ? null : to;
    } else {
      this.itemErrors++;
      this.feedback = errorMessage(this.course, this.board, from, result);
      return;
    }
    if (result.status === 'moved') {
      this.feedback = this.goal.type === 'claim-draw' ? text.feedback.claimReady(this.goal.kind) : text.feedback.goOn;
      return;
    }
    this.solved = true;
    this.#persistSolvedOutcome();
    this.feedback =
      this.itemErrors === 0 && !this.usedDemo ? text.feedback.checkPassed : text.feedback.checkFinishedWithErrors;
  }

  chooseNotation(choice) {
    if (this.finished || this.solved || !this.notationChoices.length) return;
    if (choice !== this.goal.san) {
      this.itemErrors++;
      this.feedback = text.feedback[notationChoiceReason(choice, this.goal)] || text.feedback.notationChoiceGeneric;
      return;
    }
    const { from, to, promotion } = this.goal;
    const result = attempt(this.course, this.board, this.goal, from, to, promotion);
    if (result.status !== 'solved') return;
    this.moves.push({ from, to, ...(promotion ? { promotion } : {}) });
    this.solved = true;
    this.selected = null;
    this.#persistSolvedOutcome();
    this.feedback =
      this.itemErrors === 0 && !this.usedDemo ? text.feedback.checkPassed : text.feedback.checkFinishedWithErrors;
  }

  hint() {
    if (this.finished || this.solved || !this.current) return;
    if (this.retrySession) {
      this.retrySession.hint();
      this.hintLevel = this.retrySession.hintLevel;
      if (this.hintLevel >= 2) this.usedDemo = true;
      return;
    }
    this.hintLevel = Math.min(3, this.hintLevel + 1);
    if (this.hintLevel === 3) this.usedDemo = true;
  }

  claim() {
    if (!this.claimable) return;
    this.solved = true;
    this.#persistSolvedOutcome();
    this.feedback =
      this.itemErrors === 0 && !this.usedDemo ? text.feedback.checkPassed : text.feedback.checkFinishedWithErrors;
  }

  next() {
    if (this.finished) return;
    if (this.index + 1 >= this.items.length) {
      this.finished = true;
      return;
    }
    this.index++;
    this.#openCurrent();
  }

  skip() {
    if (this.finished || !this.current) return;
    if (!this.solved) this.results.push({ id: this.current.id, solved: false, clean: false });
    this.next();
  }
}
