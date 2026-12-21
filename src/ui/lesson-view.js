// Lesson page: task panel, board, click/keyboard play and lesson drag.
// Rendering only — goals, hints and errors stay in the session module.
import { lessons, pieces } from '../courses.js';
import { text } from '../text.js?v=editorial-v4';
import { nextLesson } from '../lesson.js';
import { $, setButtonContent, stopSpeaking } from './dom.js';
import { gridButtons, renderBoardCoords, attachDrag, askPromotion, createBoardAnimator } from './board-view.js';
import { selectCourse } from './lesson-nav.js';

const board = $('#board');
const promotionDialog = $('#promotion-dialog');

function squareLabel(square, occupant, isTarget, isClue, isLastMove) {
  const piece = occupant
    ? `${occupant.color === 'w' ? text.white : text.black}${pieces[occupant.type].name}`
    : text.empty;
  return `${square}，${piece}${isTarget ? text.target : ''}${isClue ? text.clue : ''}${isLastMove ? text.lastMove : ''}`;
}

export function createLessonView(ctx) {
  let focusedSquare = 'a1';
  let lessonDrag = null;
  const boardAnimator = createBoardAnimator();

  function fillText() {
    $('#task-tag').textContent = text.task;
    setButtonContent($('#how-to'), 'help', text.pages.howToToggle);
    $('#how-to-body').textContent = text.howToBody;
    setButtonContent($('#hint-button'), 'hint', text.button.hint);
    $('#skip-button').textContent = text.button.skip;
    $('#claim-button').textContent = text.button.claimDraw;
    setButtonContent($('#speak-button'), 'speak', text.button.speak);
    $('#speak-button').hidden = !('speechSynthesis' in window);
  }

  function renderPanel() {
    const session = ctx.state.session;
    const { progress, course, status } = session;
    $('#lesson-title').textContent = course.title;
    $('#instruction').textContent = session.instruction;
    $('#caption').textContent = text.mode[course.mode].caption;
    $('#task-heading').textContent = text.mode[course.mode].heading;
    $('#hint-text').textContent = session.hintText;
    $('#feedback').textContent = session.feedback;
    $('#storage').textContent = session.storageNotice;
    setButtonContent(
      $('#reset'),
      'restart',
      session.record.recoveryRequired ? text.button.restartDamaged : text.button.restart,
    );
    $('#lesson-number').textContent = text.pages.position(lessons.indexOf(course) + 1, lessons.length);
    const next = nextLesson(course.id);
    const nextButton = $('#next-button');
    nextButton.textContent = next ? text.pages.nextLesson(next.title) : text.pages.catalog;
    const checkButton = $('#check-button');
    const skipButton = $('#skip-button');
    const claimButton = $('#claim-button');
    const hintButton = $('#hint-button');
    const checking = session.phase === 'check';
    nextButton.hidden = !progress.practiceDone;
    checkButton.hidden = !progress.practiceDone || (checking && !session.solved);
    checkButton.textContent = checking || status === 'mastered' ? text.button.checkAgain : text.button.check;
    skipButton.hidden = !checking || session.solved;
    claimButton.hidden = !session.claimable;
    hintButton.disabled = !session.hintsAvailable || progress.hintLevel >= 3;
    $('#progress').textContent =
      checking && !session.solved ? text.progress.checking : text.progress[status] || text.progress.practicing;
  }

  function focusSquare(square) {
    focusedSquare = square;
    for (const button of board.children) button.tabIndex = button.dataset.square === square ? 0 : -1;
    board.querySelector(`[data-square="${square}"]`)?.focus({ preventScroll: true });
  }

  function renderBoard({ celebrateSquares = [] } = {}) {
    const session = ctx.state.session;
    renderBoardCoords($('#lesson-ranks'), $('#lesson-files'), false);
    board.replaceChildren(
      ...gridButtons(session.board, {
        selected: session.selected && !session.solved ? session.selected : null,
        targets: new Set(session.targetSquares),
        clues: new Set(session.clueSquares),
        lastMove: session.lastMove,
        focus: focusedSquare,
        onSquare: (square) => clickSquare(square),
        onNavigate: focusSquare,
        label: squareLabel,
      }),
    );
    boardAnimator.apply(board, session.board, {
      context: `${session.course.id}:${session.phase}`,
      celebrateSquares,
    });
  }

  function render(options) {
    renderPanel();
    renderBoard(options);
  }

  function afterAction() {
    render();
    focusSquare(ctx.state.session.selected || focusedSquare);
  }

  function clickSquare(square, promotion) {
    const session = ctx.state.session;
    if (ctx.state.switching || ctx.state.frozen) return;
    const before = {
      solved: session.solved,
      errors: session.record.errors,
      key: session.board.key,
      selected: session.selected,
    };
    const result = session.click(square, promotion);
    if (result?.status === 'choose-promotion') {
      askPromotion(result.promotions, (type) => clickSquare(square, type), promotionDialog);
      focusSquare(square);
      return;
    }
    const newlySolved = session.solved && !before.solved;
    const celebrateSquares = newlySolved ? [session.lastMove?.to || square].filter(Boolean) : [];
    render({ celebrateSquares });
    focusSquare(square);
    announceLessonTap(before);
  }

  // The companion only reacts after the session has already decided the outcome.
  function announceLessonTap(before) {
    const session = ctx.state.session;
    const lessonId = session.course.id;
    if (session.solved && !before.solved) {
      if (session.phase === 'check') {
        if (session.record.errors === 0) {
          ctx.recordEvent('lesson-check-pass', { lessonId });
          ctx.showCompanion('lesson', 'lesson-check-passed');
        } else {
          ctx.recordEvent('lesson-check-fail', { lessonId, errors: session.record.errors });
          ctx.showCompanion('lesson', 'lesson-check-soft');
        }
      } else {
        ctx.recordEvent('lesson-practice-pass', {
          lessonId,
          errors: session.record.errors,
          hintLevel: session.progress.hintLevel,
        });
        ctx.showCompanion('lesson', 'lesson-solved');
      }
      ctx.state.feedback.play('solved');
      return;
    }
    if (session.record.errors > before.errors) {
      ctx.recordEvent('lesson-error', { lessonId, phase: session.phase });
      ctx.showCompanion('lesson', 'lesson-blocked');
      ctx.state.feedback.play('gentle');
    } else if (session.board.key !== before.key) {
      ctx.showCompanion('lesson', 'lesson-progress');
      ctx.state.feedback.play('move');
    } else if (session.selected && session.selected !== before.selected) {
      ctx.showCompanion('lesson', 'lesson-select');
    }
  }

  function bindDrag() {
    const session = ctx.state.session;
    lessonDrag = attachDrag(board, {
      canStart: (square) =>
        !ctx.state.frozen && !ctx.state.switching && !session.solved && session.board.pieceAt(square)?.color === 'w',
      piece: (square) => session.board.pieceAt(square),
      version: () => session.record.moves.length,
      select: (square) => clickSquare(square),
      drop: (from, to) => {
        boardAnimator.skipSlide();
        clickSquare(to);
      },
    });
  }

  function bindEvents() {
    $('#next-button').addEventListener('click', () => {
      const next = nextLesson(ctx.state.session.course.id);
      if (next) selectCourse(next);
      else window.location.assign('./#courses');
    });
    $('#hint-button').addEventListener('click', () => {
      const session = ctx.state.session;
      const beforeLevel = session.progress.hintLevel;
      session.hint();
      if (session.progress.hintLevel > beforeLevel) {
        ctx.recordEvent('lesson-hint', { lessonId: session.course.id, level: session.progress.hintLevel });
      }
      render();
      ctx.showCompanion('lesson', 'lesson-hint');
    });
    $('#check-button').addEventListener('click', () => {
      ctx.state.session.check();
      afterAction();
      if (ctx.state.session.phase === 'check') ctx.showCompanion('lesson', 'lesson-check-start');
    });
    $('#skip-button').addEventListener('click', () => {
      const session = ctx.state.session;
      const skipping = session.phase === 'check' && !session.solved;
      session.skipCheck();
      if (skipping) ctx.recordEvent('lesson-skip', { lessonId: session.course.id });
      afterAction();
      ctx.showCompanion('lesson', 'lesson-skipped');
    });
    $('#claim-button').addEventListener('click', () => {
      const session = ctx.state.session;
      const beforeSolved = session.solved;
      const errors = session.record.errors;
      const lessonId = session.course.id;
      session.claim();
      afterAction();
      if (!session.solved || beforeSolved) return;
      if (session.phase === 'check') {
        if (errors === 0) {
          ctx.recordEvent('lesson-check-pass', { lessonId });
          ctx.showCompanion('lesson', 'lesson-check-passed');
        } else {
          ctx.recordEvent('lesson-check-fail', { lessonId, errors });
          ctx.showCompanion('lesson', 'lesson-check-soft');
        }
      } else {
        ctx.recordEvent('lesson-practice-pass', { lessonId, errors, hintLevel: session.progress.hintLevel });
        ctx.showCompanion('lesson', 'lesson-solved');
      }
      ctx.state.feedback.play('solved');
    });
    $('#reset').addEventListener('click', () => {
      const session = ctx.state.session;
      const lessonId = session.course.id;
      session.restart();
      boardAnimator.reset();
      ctx.recordEvent('lesson-restart', { lessonId });
      afterAction();
      ctx.showCompanion('lesson', 'lesson-restarted');
    });
    $('#speak-button').addEventListener('click', () => {
      const session = ctx.state.session;
      stopSpeaking();
      const utterance = new SpeechSynthesisUtterance(`${session.instruction} ${session.feedback} ${session.hintText}`);
      utterance.lang = 'zh-CN';
      speechSynthesis.speak(utterance);
    });
  }

  return {
    fillText,
    render,
    focusSquare,
    setInitialFocus: (square) => {
      focusedSquare = square;
    },
    bindDrag,
    bindEvents,
    cancelDrag: () => lessonDrag?.cancel(),
  };
}

export { promotionDialog };
