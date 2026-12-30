// Lesson page: task panel, board, click/keyboard play and lesson drag.
// Rendering only — goals, hints and errors stay in the session module.
import { lessons, pieces } from '../courses.js';
import { text } from '../text.js?v=editorial-v4';
import { nextLesson } from '../lesson.js';
import { previewChapterFor } from '../lesson-preview.js';
import { sfxForMove } from '../feedback.js';
import { $, setButtonContent } from './dom.js';
import {
  gridButtons,
  mountBoardSquares,
  renderBoardCoords,
  attachDrag,
  askPromotion,
  createBoardAnimator,
  renderCausalOverlay,
  clearCausalOverlay,
} from './board-view.js';
import { selectCourse } from './lesson-nav.js';

const board = $('#board');
const promotionDialog = $('#promotion-dialog');
const previewDialog = $('#lesson-preview-dialog');
const previewFrame = $('#lesson-preview-frame');

function squareLabel(square, occupant, isTarget, isClue, isLastMove) {
  const piece = occupant
    ? `${occupant.color === 'w' ? text.white : text.black}${pieces[occupant.type].name}`
    : text.empty;
  return `${square}，${piece}${isTarget ? text.target : ''}${isClue ? text.clue : ''}${isLastMove ? text.lastMove : ''}`;
}

export function createLessonView(ctx) {
  let focusedSquare = 'a1';
  let lessonDrag = null;
  let causalTimer = null;
  let demoTimers = [];
  let demoActive = false;
  const boardAnimator = createBoardAnimator();

  function isReducedMotion() {
    return (
      document.documentElement.classList.contains('reduce-motion') ||
      Boolean(window.matchMedia?.('(prefers-reduced-motion: reduce)').matches)
    );
  }

  function clearCausalTimer() {
    clearTimeout(causalTimer);
    causalTimer = null;
  }

  function syncCounterDemoButton() {
    const btn = $('#lesson-counter-demo');
    if (!btn) return;
    const session = ctx.state.session;
    const hasDemo = Boolean(session?.lastCausal?.counterDemo) && !session.solved;
    btn.hidden = !hasDemo;
    btn.disabled = demoActive;
    btn.textContent = demoActive ? text.causal.playingCounter : text.causal.showCounter;
  }

  function cancelCounterDemo({ restore = false } = {}) {
    for (const timer of demoTimers) clearTimeout(timer);
    demoTimers = [];
    if (!demoActive) return;
    demoActive = false;
    boardAnimator.reset();
    syncCounterDemoButton();
    if (restore) renderBoard();
  }

  function scheduleCausalAutoClear() {
    clearCausalTimer();
    if (!ctx.state.session?.lastCausal || demoActive) return;
    causalTimer = setTimeout(() => {
      causalTimer = null;
      if (!demoActive) clearCausalOverlay(board);
    }, 2600);
  }

  function fillText() {
    $('#task-tag').textContent = text.task;
    setButtonContent($('#how-to'), 'help', text.pages.howToToggle);
    $('#how-to-body').textContent = text.howToBody;
    setButtonContent($('#hint-button'), 'hint', text.button.hint);
    $('#skip-button').textContent = text.button.skip;
    $('#claim-button').textContent = text.button.claimDraw;
    const counterBtn = $('#lesson-counter-demo');
    if (counterBtn) counterBtn.textContent = text.causal.showCounter;
    setButtonContent($('#preview-button'), 'play', text.button.preview);
    $('#lesson-preview-close').textContent = text.preview.close;
    $('#lesson-preview-full').textContent = text.preview.openFull;
    setButtonContent($('#speak-button'), 'speak', text.button.speak);
    $('#speak-button').hidden = false;
  }

  function closePreview() {
    if (previewFrame) previewFrame.src = 'about:blank';
    if (previewDialog?.open) previewDialog.close();
  }

  function openPreview() {
    cancelCounterDemo({ restore: false });
    clearCausalTimer();
    const chapter = previewChapterFor(ctx.state.session.course);
    if (!chapter || !previewDialog || !previewFrame) return;
    $('#lesson-preview-title').textContent = text.preview.title(chapter.title);
    previewFrame.title = text.preview.frameTitle;
    previewFrame.src = chapter.embedHref;
    $('#lesson-preview-full').href = chapter.href;
    previewDialog.showModal();
  }

  function renderNotationChoices(session) {
    const box = $('#notation-choices');
    if (!box) return;
    const choices = session.notationChoices;
    box.hidden = !choices.length;
    if (!choices.length) {
      box.replaceChildren();
      return;
    }
    box.setAttribute('aria-label', text.notation.choicesLabel);
    box.replaceChildren(
      ...choices.map((choice) => {
        const button = document.createElement('button');
        button.type = 'button';
        button.className = 'secondary notation-choice';
        button.dataset.choice = choice;
        button.textContent = choice;
        button.addEventListener('click', () => chooseNotation(choice));
        return button;
      }),
    );
  }

  function renderPanel({ newlySolved = false } = {}) {
    const session = ctx.state.session;
    const { progress, course, status } = session;
    const stampEl = $('#lesson-stamp');
    if (stampEl) {
      const showStamp = status === 'mastered' || session.solved;
      stampEl.hidden = !showStamp;
      if (showStamp) {
        const mastered = status === 'mastered';
        stampEl.textContent = mastered ? text.appearance.stampMastered : text.appearance.stampPassed;
        stampEl.dataset.tone = mastered ? 'mastered' : 'passed';
        stampEl.classList.remove('is-fresh');
        if (newlySolved) {
          void stampEl.offsetWidth;
          stampEl.classList.add('is-fresh');
        }
      }
    }
    $('#lesson-title').textContent = course.title;
    $('#instruction').textContent = session.instruction;
    syncSpeakButton();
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
    syncCounterDemoButton();
    hintButton.disabled = !session.hintsAvailable || progress.hintLevel >= 3;
    const previewButton = $('#preview-button');
    if (previewButton) previewButton.hidden = !previewChapterFor(course);
    renderNotationChoices(session);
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
    mountBoardSquares(
      board,
      gridButtons(session.board, {
        selected: session.previewMove
          ? session.previewMove.from
          : session.selected && !session.solved
            ? session.selected
            : null,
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
    renderCausalOverlay(board, session.lastCausal, { flipped: false });
    scheduleCausalAutoClear();
  }

  function playCounterDemo() {
    const session = ctx.state.session;
    const causal = session?.lastCausal;
    const demo = causal?.counterDemo;
    if (!demo || session.solved || !session.board?.clone || ctx.state.switching || ctx.state.frozen) return;
    clearCausalTimer();
    if (isReducedMotion()) {
      renderCausalOverlay(board, causal, { flipped: false });
      scheduleCausalAutoClear();
      return;
    }
    cancelCounterDemo({ restore: false });
    const preview = session.board.clone();
    const tried = preview.move(demo.tryMove.from, demo.tryMove.to, demo.tryMove.promotion);
    if (!tried) return;

    demoActive = true;
    syncCounterDemoButton();
    const context = `${session.course.id}:${session.phase}`;
    const renderPreview = (previewBoard, overlay, lastMove) => {
      board.replaceChildren(
        ...gridButtons(previewBoard, {
          selected: null,
          targets: new Set(),
          clues: new Set(),
          lastMove,
          focus: focusedSquare,
          onSquare: (square) => {
            cancelCounterDemo({ restore: false });
            clickSquare(square);
          },
          onNavigate: focusSquare,
          label: squareLabel,
        }),
      );
      boardAnimator.apply(board, previewBoard, { context });
      renderCausalOverlay(board, overlay, { flipped: false });
    };

    renderPreview(preview, causal, { from: demo.tryMove.from, to: demo.tryMove.to });

    demoTimers.push(
      setTimeout(() => {
        if (!demoActive) return;
        const replied = preview.move(demo.replyMove.from, demo.replyMove.to, demo.replyMove.promotion);
        if (!replied) {
          cancelCounterDemo({ restore: true });
          return;
        }
        renderPreview(
          preview,
          {
            kind: 'hang',
            arrows: [{ from: demo.replyMove.from, to: demo.replyMove.to, tone: 'danger' }],
            squares: [{ square: demo.replyMove.to, tone: 'danger' }],
            counterDemo: null,
          },
          { from: demo.replyMove.from, to: demo.replyMove.to },
        );
      }, 450),
    );

    demoTimers.push(
      setTimeout(() => {
        if (!demoActive) return;
        demoActive = false;
        demoTimers = [];
        boardAnimator.reset();
        render();
      }, 1100),
    );
  }

  function render(options) {
    renderPanel(options);
    renderBoard(options);
  }

  function afterAction() {
    render();
    focusSquare(ctx.state.session.selected || focusedSquare);
  }

  function clickSquare(square, promotion) {
    const session = ctx.state.session;
    if (ctx.state.switching || ctx.state.frozen) return;
    cancelCounterDemo({ restore: false });
    clearCausalTimer();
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
    render({ celebrateSquares, newlySolved });
    focusSquare(square);
    announceLessonTap(before);
  }

  function chooseNotation(choice) {
    const session = ctx.state.session;
    if (ctx.state.switching || ctx.state.frozen) return;
    cancelCounterDemo({ restore: false });
    clearCausalTimer();
    const before = {
      solved: session.solved,
      errors: session.record.errors,
      key: session.board.key,
      selected: session.selected,
    };
    session.chooseNotation(choice);
    const newlySolved = session.solved && !before.solved;
    const celebrateSquares = newlySolved ? [session.lastMove?.to].filter(Boolean) : [];
    render({ celebrateSquares, newlySolved });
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
          ctx.noteLessonCleanPass?.(session.course);
          ctx.showCompanion('lesson', 'lesson-check-passed');
        } else {
          ctx.recordEvent('lesson-check-fail', { lessonId, errors: session.record.errors });
          ctx.noteLessonMistake?.(session.course);
          ctx.showCompanion('lesson', 'lesson-check-soft');
        }
      } else {
        ctx.recordEvent('lesson-practice-pass', {
          lessonId,
          errors: session.record.errors,
          hintLevel: session.progress.hintLevel,
        });
        if (session.record.errors > 0 || session.progress.hintLevel >= 3) {
          ctx.noteLessonMistake?.(session.course);
        }
        ctx.showCompanion('lesson', 'lesson-solved');
      }
      ctx.state.feedback.play(session.phase === 'check' && session.record.errors === 0 ? 'check-passed' : 'solved');
      return;
    }
    if (session.record.errors > before.errors) {
      ctx.recordEvent('lesson-error', { lessonId, phase: session.phase });
      ctx.showCompanion('lesson', 'lesson-blocked');
      ctx.state.feedback.play('blocked');
    } else if (session.board.key !== before.key) {
      ctx.showCompanion('lesson', 'lesson-progress');
      ctx.state.feedback.play(sfxForMove(session.lastMoveFacts));
    } else if (session.selected && session.selected !== before.selected) {
      ctx.showCompanion('lesson', 'lesson-select');
    }
  }

  function bindDrag() {
    const session = ctx.state.session;
    lessonDrag = attachDrag(board, {
      canStart: (square) =>
        !demoActive &&
        !ctx.state.frozen &&
        !ctx.state.switching &&
        !session.solved &&
        !session.notationChoices.length &&
        session.board.pieceAt(square)?.color === 'w',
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
      cancelCounterDemo({ restore: false });
      clearCausalTimer();
      const next = nextLesson(ctx.state.session.course.id);
      if (next) selectCourse(next);
      else window.location.assign('./#courses');
    });
    $('#lesson-counter-demo')?.addEventListener('click', playCounterDemo);
    $('#hint-button').addEventListener('click', () => {
      cancelCounterDemo({ restore: false });
      clearCausalTimer();
      const session = ctx.state.session;
      const beforeLevel = session.progress.hintLevel;
      session.hint();
      if (session.progress.hintLevel > beforeLevel) {
        ctx.recordEvent('lesson-hint', { lessonId: session.course.id, level: session.progress.hintLevel });
        if (session.progress.hintLevel === 3) ctx.noteLessonMistake?.(session.course);
      }
      render();
      ctx.showCompanion('lesson', 'lesson-hint');
    });
    $('#check-button').addEventListener('click', () => {
      cancelCounterDemo({ restore: false });
      clearCausalTimer();
      ctx.state.session.check();
      afterAction();
      if (ctx.state.session.phase === 'check') ctx.showCompanion('lesson', 'lesson-check-start');
    });
    $('#skip-button').addEventListener('click', () => {
      cancelCounterDemo({ restore: false });
      clearCausalTimer();
      const session = ctx.state.session;
      const skipping = session.phase === 'check' && !session.solved;
      session.skipCheck();
      if (skipping) ctx.recordEvent('lesson-skip', { lessonId: session.course.id });
      afterAction();
      ctx.showCompanion('lesson', 'lesson-skipped');
    });
    $('#claim-button').addEventListener('click', () => {
      cancelCounterDemo({ restore: false });
      clearCausalTimer();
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
          ctx.noteLessonCleanPass?.(session.course);
          ctx.showCompanion('lesson', 'lesson-check-passed');
        } else {
          ctx.recordEvent('lesson-check-fail', { lessonId, errors });
          ctx.noteLessonMistake?.(session.course);
          ctx.showCompanion('lesson', 'lesson-check-soft');
        }
      } else {
        ctx.recordEvent('lesson-practice-pass', { lessonId, errors, hintLevel: session.progress.hintLevel });
        if (errors > 0 || session.progress.hintLevel >= 3) ctx.noteLessonMistake?.(session.course);
        ctx.showCompanion('lesson', 'lesson-solved');
      }
      ctx.state.feedback.play(session.phase === 'check' && errors === 0 ? 'check-passed' : 'solved');
    });
    $('#reset').addEventListener('click', () => {
      cancelCounterDemo({ restore: false });
      clearCausalTimer();
      const session = ctx.state.session;
      const lessonId = session.course.id;
      session.restart();
      boardAnimator.reset();
      ctx.recordEvent('lesson-restart', { lessonId });
      afterAction();
      ctx.showCompanion('lesson', 'lesson-restarted');
    });
    $('#preview-button')?.addEventListener('click', openPreview);
    $('#lesson-preview-close')?.addEventListener('click', closePreview);
    previewDialog?.addEventListener('close', () => {
      if (previewFrame) previewFrame.src = 'about:blank';
    });
    $('#speak-button').addEventListener('click', () => {
      ctx.state.lecture?.toggle([
        ctx.state.session.instruction,
        ctx.state.session.feedback,
        ctx.state.session.hintText,
      ]);
    });
  }

  function syncSpeakButton() {
    const speaking = Boolean(ctx.state.lecture?.speaking);
    setButtonContent($('#speak-button'), 'speak', speaking ? text.button.stopSpeak : text.button.speak);
    $('#speak-button').setAttribute('aria-pressed', speaking ? 'true' : 'false');
  }

  return {
    fillText,
    render,
    syncSpeakButton,
    focusSquare,
    setInitialFocus: (square) => {
      focusedSquare = square;
    },
    bindDrag,
    bindEvents,
    closePreview,
    cancelDrag: () => {
      lessonDrag?.cancel();
      clearCausalTimer();
      cancelCounterDemo({ restore: false });
      clearCausalOverlay(board);
    },
  };
}

export { promotionDialog };
