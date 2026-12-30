// Interactive review-retry dialog (<dialog id="review-retry-dialog">).
// Rendering only: delegates move checking, hints and causal arrows to ReviewRetrySession.
import { pieces } from '../courses.js';
import { text } from '../text.js?v=editorial-v4';
import { ReviewRetrySession } from '../review-retry.js';
import { $, setButtonContent, openDialog, closeDialog, bindDialogClose } from './dom.js';
import {
  boardSquares,
  gridButtons,
  mountBoardSquares,
  renderBoardCoords,
  attachDrag,
  askPromotion,
  renderCausalOverlay,
  clearCausalOverlay,
  createBoardAnimator,
} from './board-view.js';

const dialog = $('#review-retry-dialog');
const board = $('#retry-board');
const promotionDialog = $('#promotion-dialog');

function retrySquareLabel(square, occupant, isTarget, isClue, isLastMove) {
  const piece = occupant
    ? `${occupant.color === 'w' ? text.white : text.black}${pieces[occupant.type].name}`
    : text.empty;
  return `${square}，${piece}${isClue ? text.clue : ''}${isLastMove ? text.lastMove : ''}`;
}

export function createReviewRetryDialog(ctx) {
  let session = null;
  let activeItem = null;
  let onSavedMistake = null;
  let onSolved = null;
  let focusedSquare = 'a1';
  let mistakeNote = '';
  let stampFresh = false;
  let retryDrag = null;
  const boardAnimator = createBoardAnimator();

  function fillText() {
    if (!dialog) return;
    $('#retry-tag').textContent = text.reviewRetry.dialogTag;
    $('#retry-title').textContent = text.reviewRetry.dialogTitle;
    setButtonContent($('#retry-hint'), 'hint', text.reviewRetry.hintBtn);
    setButtonContent($('#retry-reset'), 'restart', text.reviewRetry.resetBtn);
    $('#retry-add-mistake').textContent = text.reviewRetry.addMistake;
    $('#retry-close').textContent = text.reviewRetry.closeBtn;
  }

  function focusSquare(square) {
    focusedSquare = square;
    if (!board) return;
    for (const button of board.children) button.tabIndex = button.dataset.square === square ? 0 : -1;
    board.querySelector(`[data-square="${square}"]`)?.focus({ preventScroll: true });
  }

  function render(options) {
    if (!session || !board) return;
    const flipped = session.flipped;
    const clues = new Set([...session.guideSquares, ...session.clueSquares]);
    renderBoardCoords($('#retry-ranks'), $('#retry-files'), flipped);
    mountBoardSquares(
      board,
      gridButtons(session.board, {
        selected: session.selected,
        clues,
        squares: flipped ? [...boardSquares].reverse() : boardSquares,
        flipped,
        lastMove: session.lastMove,
        focus: focusedSquare,
        onSquare: (square) => tapSquare(square),
        onNavigate: focusSquare,
        label: retrySquareLabel,
      }),
    );
    boardAnimator.apply(board, session.board, {
      context: `retry:${session.fen}:${session.side}`,
      celebrateSquares: options?.celebrateSquares || [],
    });
    if (session.lastCausal) {
      renderCausalOverlay(board, session.lastCausal, { flipped });
    } else {
      clearCausalOverlay(board);
    }

    $('#retry-caption').textContent = text.reviewRetry.caption(session.side);
    $('#retry-feedback').textContent = session.feedback;
    $('#retry-hint-text').textContent = session.hintText;
    const noteEl = $('#retry-mistake-note');
    noteEl.hidden = !mistakeNote;
    noteEl.textContent = mistakeNote;
    $('#retry-hint').disabled = session.solved || session.hintLevel >= 2;

    const inMistakes = Boolean(ctx.isAnalysisInMistakes?.(activeItem, session.side));
    const addBtn = $('#retry-add-mistake');
    addBtn.textContent = inMistakes ? text.reviewRetry.inMistakes : text.reviewRetry.addMistake;
    addBtn.disabled = inMistakes;
    addBtn.setAttribute('aria-pressed', String(inMistakes));

    const stamp = $('#retry-stamp');
    if (stamp) {
      stamp.hidden = !session.solved;
      if (session.solved) {
        stamp.textContent = text.reviewRetry.fixedBadge;
        stamp.dataset.tone = 'passed';
        if (stampFresh) {
          stamp.classList.remove('is-fresh');
          void stamp.offsetWidth;
          stamp.classList.add('is-fresh');
          stampFresh = false;
        }
      }
    }
  }

  function tapSquare(square, promotion) {
    if (!session || ctx.state.switching || ctx.state.frozen) return;
    const wasSolved = session.solved;
    const result = session.tap(square, promotion);
    if (result?.status === 'choose-promotion') {
      askPromotion(result.promotions, (type) => tapSquare(square, type), promotionDialog, result.color || session.side);
      return;
    }
    const newlySolved = session.solved && !wasSolved;
    if (newlySolved) {
      stampFresh = true;
      ctx.state.feedback?.play('solved');
      onSolved?.(activeItem);
    } else if (result?.status === 'retry' || result?.status === 'same-mistake' || result?.status === 'illegal') {
      ctx.state.feedback?.play('gentle');
    } else if (result?.status === 'select') {
      ctx.state.feedback?.play('tap');
    }
    render({ celebrateSquares: newlySolved && session.lastMove?.to ? [session.lastMove.to] : [] });
    focusSquare(session.selected || square);
  }

  function open(item, side, callbacks) {
    if (!item || !dialog) return;
    const opts = typeof callbacks === 'function' ? { onSavedMistake: callbacks } : callbacks || {};
    activeItem = item;
    onSavedMistake = opts.onSavedMistake || null;
    onSolved = opts.onSolved || null;
    try {
      session = new ReviewRetrySession({ ...item, ...(side === 'w' || side === 'b' ? { side } : {}) });
    } catch {
      return;
    }
    focusedSquare = session.flipped ? 'h8' : 'a1';
    mistakeNote = '';
    stampFresh = false;
    boardAnimator.reset();
    openDialog(dialog, opts.opener);
    render();
  }

  function close() {
    retryDrag?.cancel();
    clearCausalOverlay(board);
    closeDialog(dialog);
  }

  function bindDrag() {
    if (!board) return;
    retryDrag = attachDrag(board, {
      canStart: (square) =>
        Boolean(
          session &&
          !session.solved &&
          !ctx.state.frozen &&
          !ctx.state.switching &&
          session.board.pieceAt(square)?.color === session.side,
        ),
      piece: (square) => session?.board.pieceAt(square) || null,
      version: () => session?.version ?? 0,
      select: (square) => tapSquare(square),
      drop: (from, to) => {
        boardAnimator.skipSlide();
        tapSquare(to);
      },
    });
  }

  function bindEvents() {
    if (!dialog) return;
    bindDialogClose(dialog);
    dialog.addEventListener('close', () => {
      retryDrag?.cancel();
      clearCausalOverlay(board);
    });
    $('#retry-hint').addEventListener('click', () => {
      if (!session) return;
      session.hint();
      render();
    });
    $('#retry-reset').addEventListener('click', () => {
      if (!session) return;
      boardAnimator.reset();
      session.reset();
      focusedSquare = session.flipped ? 'h8' : 'a1';
      render();
    });
    $('#retry-add-mistake').addEventListener('click', () => {
      if (!session || !activeItem) return;
      const saved = Boolean(ctx.addAnalysisToMistakes?.(activeItem, session.side));
      mistakeNote = saved ? text.reviewRetry.mistakeAdded : text.reviewRetry.mistakeAddFailed;
      if (saved) onSavedMistake?.(activeItem);
      render();
    });
    $('#retry-close').addEventListener('click', () => close());
  }

  return {
    fillText,
    open,
    close,
    cancelDrag: () => retryDrag?.cancel(),
    bindDrag,
    bindEvents,
  };
}
