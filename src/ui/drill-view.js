// Adaptive daily drill & mistake notebook review page. Rendering only:
// delegates all rules, hints and mistake tracking to DrillSession.
import { pieces } from '../courses.js';
import { text } from '../text.js?v=editorial-v4';
import { $, setButtonContent, stopSpeaking } from './dom.js';
import {
  boardSquares,
  gridButtons,
  mountBoardSquares,
  renderBoardCoords,
  attachDrag,
  askPromotion,
  createBoardAnimator,
  renderCausalOverlay,
  clearCausalOverlay,
} from './board-view.js';

const board = $('#drill-board');
const promotionDialog = $('#promotion-dialog');

function squareLabel(square, occupant, isTarget, isClue, isLastMove) {
  const piece = occupant
    ? `${occupant.color === 'w' ? text.white : text.black}${pieces[occupant.type].name}`
    : text.empty;
  return `${square}，${piece}${isTarget ? text.target : ''}${isClue ? text.clue : ''}${isLastMove ? text.lastMove : ''}`;
}

export function createDrillView(ctx) {
  let focusedSquare = 'a1';
  let drillDrag = null;
  let completionRecorded = false;
  const boardAnimator = createBoardAnimator();

  function fillText() {
    $('#drill-back-home').textContent = text.pages.home;
    setButtonContent($('#drill-hint'), 'hint', text.button.hint);
    $('#drill-skip').textContent = text.adaptive.skipQuestion;
    $('#drill-claim').textContent = text.button.claimDraw;
    $('#drill-again').textContent = text.adaptive.restartDrill;
    $('#drill-home').textContent = text.adaptive.backHome;
    $('#drill-done-title').textContent = text.adaptive.doneTitle;
    $('#drill-done-note').textContent = text.adaptive.doneCleanNote;
  }

  function showCompanion(kind) {
    const reaction = ctx.companion.lesson.react(kind);
    if (!reaction) return;
    const wrap = $('#drill-companion');
    wrap.dataset.mood = reaction.mood;
    $('#drill-companion-face').src = `assets/companion/${reaction.mood}.webp`;
    $('#drill-companion-line').textContent = reaction.line;
  }

  function recordCompletionIfDone() {
    const drill = ctx.state.drill;
    if (!drill.finished || drill.mode !== 'daily' || completionRecorded) return;
    const { solvedCount, cleanCount } = drill.progress;
    if (solvedCount < 1) return;
    completionRecorded = true;
    ctx.recordEvent('daily-drill-complete', { solved: solvedCount, clean: cleanCount });
  }

  function renderNotationChoices(drill) {
    const box = $('#drill-notation-choices');
    if (!box) return;
    const choices = drill.notationChoices;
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

  function render(options) {
    const drill = ctx.state.drill;
    const isMistake = drill.mode === 'mistake';
    $('#drill-title').textContent = isMistake ? text.adaptive.mistakesModeTitle : text.pages.drill;
    const prog = drill.progress;
    $('#drill-position').textContent = prog.total ? text.adaptive.position(prog.current, prog.total) : '';

    const stage = $('#drill-stage');
    const summary = $('#drill-summary');
    if (drill.finished || !drill.current) {
      stage.hidden = true;
      summary.hidden = false;
      $('#drill-done-title').textContent = prog.total ? text.adaptive.doneTitle : text.adaptive.emptyTitle;
      $('#drill-done-summary').textContent = prog.total
        ? text.adaptive.doneSummary(prog.solvedCount, prog.total, prog.cleanCount)
        : '';
      const drillStamp = $('#drill-stamp');
      if (drillStamp) {
        const showStamp = prog.total > 0 && prog.solvedCount > 0;
        drillStamp.hidden = !showStamp;
        if (showStamp) {
          const sweep = prog.cleanCount === prog.total;
          drillStamp.textContent = sweep ? text.appearance.stampSweep : text.appearance.stampPassed;
          drillStamp.dataset.tone = sweep ? 'mastered' : 'passed';
          drillStamp.classList.remove('is-fresh');
          void drillStamp.offsetWidth;
          drillStamp.classList.add('is-fresh');
        }
      }
      recordCompletionIfDone();
      return;
    }
    stage.hidden = false;
    summary.hidden = true;

    const item = drill.current;
    const isGameMistake = item.mistakeSource === 'game';
    $('#drill-badge').textContent = isGameMistake
      ? text.adaptive.badges.game
      : text.adaptive.badges[item.source] || text.adaptive.badges.lesson;
    $('#drill-item-title').textContent = item.title;
    $('#drill-instruction').textContent = drill.instruction;
    $('#drill-caption').textContent = isGameMistake ? text.mode.legal.caption : text.mode[item.course.mode].caption;
    $('#drill-feedback').textContent = drill.feedback;
    $('#drill-hint-text').textContent = drill.hintText;
    const isLast = drill.index + 1 >= drill.items.length;
    const nextBtn = $('#drill-next');
    nextBtn.hidden = !drill.solved;
    nextBtn.textContent = isLast ? text.adaptive.finishDrill : text.adaptive.nextQuestion;
    $('#drill-claim').hidden = !drill.claimable;
    $('#drill-hint').disabled = drill.solved || drill.hintLevel >= (drill.retrySession ? 2 : 3);
    $('#drill-skip').hidden = drill.solved;
    renderNotationChoices(drill);

    const flipped = drill.flipped;
    const clues = new Set([...(drill.retrySession?.guideSquares || []), ...drill.clueSquares]);
    renderBoardCoords($('#drill-ranks'), $('#drill-files'), flipped);
    mountBoardSquares(
      board,
      gridButtons(drill.board, {
        selected: drill.previewMove ? drill.previewMove.from : drill.selected && !drill.solved ? drill.selected : null,
        targets: new Set(drill.targetSquares),
        clues,
        squares: flipped ? [...boardSquares].reverse() : boardSquares,
        flipped,
        lastMove: drill.lastMove,
        focus: focusedSquare,
        onSquare: (square) => clickSquare(square),
        onNavigate: focusSquare,
        label: squareLabel,
      }),
    );
    boardAnimator.apply(board, drill.board, {
      context: `drill:${item.id}`,
      celebrateSquares: options?.celebrateSquares || [],
    });
    if (drill.lastCausal) {
      renderCausalOverlay(board, drill.lastCausal, { flipped });
    } else {
      clearCausalOverlay(board);
    }
  }

  function focusSquare(square) {
    focusedSquare = square;
    for (const button of board.children) button.tabIndex = button.dataset.square === square ? 0 : -1;
    board.querySelector(`[data-square="${square}"]`)?.focus({ preventScroll: true });
  }

  function announceOutcome(before) {
    const drill = ctx.state.drill;
    const currentKey = drill.board?.key ?? drill.board?.fen;
    if (drill.solved && !before.solved) {
      showCompanion(drill.itemErrors === 0 && !drill.usedDemo ? 'lesson-check-passed' : 'lesson-solved');
      ctx.state.feedback.play('solved');
    } else if (drill.itemErrors > before.errors) {
      showCompanion('lesson-blocked');
      ctx.state.feedback.play('gentle');
    } else if (currentKey !== before.key) {
      showCompanion('lesson-progress');
      ctx.state.feedback.play('move');
    } else if (drill.selected && drill.selected !== before.selected) {
      showCompanion('lesson-select');
    }
  }

  function clickSquare(square, promotion) {
    const drill = ctx.state.drill;
    if (ctx.state.switching || ctx.state.frozen || drill.finished) return;
    const before = {
      solved: drill.solved,
      errors: drill.itemErrors,
      key: drill.board?.key ?? drill.board?.fen,
      selected: drill.selected,
    };
    const result = drill.click(square, promotion);
    if (result?.status === 'choose-promotion') {
      askPromotion(result.promotions, (type) => clickSquare(square, type), promotionDialog, drill.side);
      focusSquare(square);
      return;
    }
    const newlySolved = drill.solved && !before.solved;
    render({ celebrateSquares: newlySolved ? [drill.lastMove?.to || square].filter(Boolean) : [] });
    focusSquare(square);
    announceOutcome(before);
  }

  function chooseNotation(choice) {
    const drill = ctx.state.drill;
    if (ctx.state.switching || ctx.state.frozen || drill.finished) return;
    const before = {
      solved: drill.solved,
      errors: drill.itemErrors,
      key: drill.board?.key,
      selected: drill.selected,
    };
    drill.chooseNotation(choice);
    const newlySolved = drill.solved && !before.solved;
    render({ celebrateSquares: newlySolved ? [drill.lastMove?.to].filter(Boolean) : [] });
    announceOutcome(before);
  }

  function openDaily(seedOffset = 0) {
    const session = ctx.state.session;
    const records = ctx.lessons.map((course) => session.read(course));
    completionRecorded = false;
    ctx.state.drill.startDaily(records, { seedOffset });
    focusedSquare = ctx.state.drill.selected || (ctx.state.drill.flipped ? 'h8' : 'a1');
    boardAnimator.reset();
    ctx.companion.lesson.reset();
    showCompanion('lesson-welcome');
    render();
  }

  function openMistake(entry) {
    completionRecorded = false;
    ctx.state.drill.startMistake(entry);
    focusedSquare = ctx.state.drill.selected || (ctx.state.drill.flipped ? 'h8' : 'a1');
    boardAnimator.reset();
    ctx.companion.lesson.reset();
    showCompanion('lesson-welcome');
    render();
  }

  function bindDrag() {
    drillDrag = attachDrag(board, {
      canStart: (square) => {
        const drill = ctx.state.drill;
        return (
          !ctx.state.frozen &&
          !ctx.state.switching &&
          !drill.finished &&
          !drill.solved &&
          !drill.notationChoices.length &&
          drill.board?.pieceAt(square)?.color === drill.side
        );
      },
      piece: (square) => ctx.state.drill.board?.pieceAt(square),
      version: () => ctx.state.drill.moves.length,
      select: (square) => clickSquare(square),
      drop: (from, to) => {
        boardAnimator.skipSlide();
        clickSquare(to);
      },
    });
  }

  function bindEvents() {
    let extraSeed = 0;
    $('#drill-hint').addEventListener('click', () => {
      ctx.state.drill.hint();
      render();
      showCompanion('lesson-hint');
    });
    $('#drill-claim').addEventListener('click', () => {
      const before = {
        solved: ctx.state.drill.solved,
        errors: ctx.state.drill.itemErrors,
        key: ctx.state.drill.board?.key,
      };
      ctx.state.drill.claim();
      render();
      announceOutcome(before);
    });
    $('#drill-next').addEventListener('click', () => {
      stopSpeaking();
      ctx.state.drill.next();
      focusedSquare = ctx.state.drill.selected || (ctx.state.drill.flipped ? 'h8' : 'a1');
      boardAnimator.reset();
      if (!ctx.state.drill.finished) showCompanion('lesson-welcome');
      render();
    });
    $('#drill-skip').addEventListener('click', () => {
      stopSpeaking();
      ctx.state.drill.skip();
      focusedSquare = ctx.state.drill.selected || (ctx.state.drill.flipped ? 'h8' : 'a1');
      boardAnimator.reset();
      if (!ctx.state.drill.finished) showCompanion('lesson-skipped');
      render();
    });
    $('#drill-again').addEventListener('click', () => {
      extraSeed++;
      openDaily(extraSeed);
    });
  }

  return {
    fillText,
    openDaily,
    openMistake,
    render,
    bindDrag,
    bindEvents,
    cancelDrag: () => {
      drillDrag?.cancel();
      clearCausalOverlay(board);
    },
  };
}
