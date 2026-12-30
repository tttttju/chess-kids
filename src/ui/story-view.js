// Interactive storybook shelf (on #catalog-view) and stage (#story-view).
// Rendering only — all rules, goals, clues and story progression stay in stories.js.
import { pieces } from '../courses.js';
import { STORIES, storyById } from '../stories.js';
import { sfxForMove } from '../feedback.js';
import { createPieceSvg } from '../pieces-svg.js';
import { text } from '../text.js?v=editorial-v4';
import { $, element, setButtonContent, stopSpeaking } from './dom.js';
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

const board = $('#story-board');
const promotionDialog = $('#promotion-dialog');

function squareLabel(square, occupant, isTarget, isClue, isLastMove) {
  const piece = occupant
    ? `${occupant.color === 'w' ? text.white : text.black}${pieces[occupant.type].name}`
    : text.empty;
  return `${square}，${piece}${isTarget ? text.target : ''}${isClue ? text.clue : ''}${isLastMove ? text.lastMove : ''}`;
}

export function createStoryView(ctx) {
  let focusedSquare = 'a1';
  let storyDrag = null;
  let causalTimer = null;
  const boardAnimator = createBoardAnimator();

  function clearCausalTimer() {
    clearTimeout(causalTimer);
    causalTimer = null;
  }

  function scheduleCausalAutoClear(keepPersistent = false) {
    clearCausalTimer();
    const session = ctx.state.story;
    if (!session?.lastCausal || keepPersistent) return;
    causalTimer = setTimeout(() => {
      causalTimer = null;
      clearCausalOverlay(board);
    }, 2600);
  }

  function setCompanion(mood, line) {
    const wrap = $('#story-companion');
    if (!wrap) return;
    wrap.dataset.mood = mood;
    $('#story-companion-face').src = `assets/companion/${mood}.webp`;
    $('#story-companion-line').textContent = line;
  }

  function fillText() {
    $('#stories-shelf-title').textContent = text.stories.shelfHeading;
    $('#stories-shelf-intro').textContent = text.stories.shelfIntro;
    $('#story-back-crumb').textContent = text.stories.backCrumb;
    $('#story-caption').textContent = text.stories.boardCaption;
    setButtonContent($('#story-hint'), 'hint', text.stories.hintButton);
    setButtonContent($('#story-reset'), 'restart', text.stories.resetChapter);
    $('#story-back-catalog').textContent = text.stories.backCatalog;
    renderShelf();
  }

  function renderShelf() {
    const grid = $('#stories-shelf-grid');
    if (!grid) return;
    const completed = ctx.state.story?.completedStories || new Set();
    const countEl = $('#stories-shelf-count');
    if (countEl) countEl.textContent = text.stories.shelfCount(completed.size, STORIES.length);

    grid.replaceChildren(
      ...STORIES.map((story) => {
        const done = completed.has(story.id);
        const item = document.createElement('li');
        item.className = `story-card${done ? ' is-completed' : ''}`;
        item.dataset.storyId = story.id;

        const link = document.createElement('a');
        link.className = 'story-card-link';
        link.href = `./#story?id=${encodeURIComponent(story.id)}`;

        const head = document.createElement('div');
        head.className = 'story-card-head';

        const emblem = document.createElement('span');
        emblem.className = 'story-card-emblem';
        emblem.setAttribute('aria-hidden', 'true');
        const svg = createPieceSvg(story.piece, done ? 'brass' : 'w');
        if (svg) emblem.append(svg);

        const meta = document.createElement('div');
        meta.className = 'story-card-meta';
        meta.append(element('span', 'story-card-era', story.era), element('h3', 'story-card-title', story.title));

        head.append(emblem, meta);

        const subtitle = element('p', 'story-card-subtitle', story.subtitle);

        const foot = document.createElement('div');
        foot.className = 'story-card-foot';
        foot.append(
          element('span', 'story-card-chapters', text.stories.chaptersCount(story.chapters.length)),
          element(
            'span',
            `story-card-cta${done ? ' is-done' : ''}`,
            done ? text.stories.completedBadge : text.stories.openButton,
          ),
        );

        link.append(head, subtitle, foot);
        item.append(link);
        return item;
      }),
    );
  }

  function renderSteps(session) {
    const list = $('#story-steps');
    if (!list) return;
    const { story, chapterIndex, solved } = session;
    list.replaceChildren(
      ...story.chapters.map((chapter, index) => {
        const li = document.createElement('li');
        const isCurrent = index === chapterIndex;
        const isDone = index < chapterIndex || (isCurrent && solved);
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = `story-step-pill${isCurrent ? ' is-current' : ''}${isDone ? ' is-done' : ''}`;
        btn.textContent = String(index + 1);
        btn.setAttribute('aria-label', text.stories.chapterPillLabel(index + 1, chapter.title, isDone));
        if (isCurrent) btn.setAttribute('aria-current', 'step');
        btn.addEventListener('click', () => {
          if (ctx.state.switching || ctx.state.frozen) return;
          clearCausalTimer();
          session.goToChapter(index);
          focusedSquare = session.selected || 'a1';
          boardAnimator.reset();
          setCompanion('greet', session.chapter.narration);
          render();
        });
        li.append(btn);
        return li;
      }),
    );
  }

  function focusSquare(square) {
    focusedSquare = square;
    for (const button of board.children) button.tabIndex = button.dataset.square === square ? 0 : -1;
    board.querySelector(`[data-square="${square}"]`)?.focus({ preventScroll: true });
  }

  function render({ celebrateSquares = [], newlySolved = false, persistCausal = false } = {}) {
    const session = ctx.state.story;
    if (!session?.story) return;
    const { story, chapter } = session;

    $('#story-title').textContent = story.title;
    $('#story-subtitle').textContent = story.subtitle;
    $('#story-step-indicator').textContent = text.stories.stepIndicator(session.chapterIndex + 1, session.chapterCount);
    $('#story-era').textContent = story.era;
    $('#story-chapter-title').textContent = chapter.title;
    $('#story-narration').textContent = chapter.narration;
    $('#story-instruction').textContent = chapter.instruction;
    $('#story-feedback').textContent = session.feedback;
    $('#story-hint-text').textContent = session.hintText;

    const afterNote = $('#story-after-note');
    afterNote.hidden = !session.solved;
    afterNote.textContent = session.solved ? chapter.afterNote : '';

    const stampEl = $('#story-stamp');
    if (stampEl) {
      const showStamp = session.isStoryComplete;
      stampEl.hidden = !showStamp;
      if (showStamp) {
        stampEl.textContent = text.stories.stampDone;
        stampEl.dataset.tone = 'mastered';
        stampEl.classList.remove('is-fresh');
        if (newlySolved) {
          void stampEl.offsetWidth;
          stampEl.classList.add('is-fresh');
        }
      }
    }

    const nextBtn = $('#story-next');
    nextBtn.hidden = !session.solved;
    if (session.solved) {
      if (session.isLastChapter) {
        const nextStory = storyById(session.nextStoryId());
        nextBtn.textContent = text.stories.nextStory(nextStory.title);
      } else {
        nextBtn.textContent = text.stories.nextChapter;
      }
    }
    $('#story-hint').disabled = session.solved || session.hintLevel >= 2;

    renderSteps(session);
    renderBoardCoords($('#story-ranks'), $('#story-files'), false);
    mountBoardSquares(
      board,
      gridButtons(session.board, {
        selected: session.selected && !session.solved ? session.selected : null,
        targets: new Set(),
        clues: new Set(session.clueSquares),
        lastMove: session.lastMove,
        focus: focusedSquare,
        onSquare: (square) => clickSquare(square),
        onNavigate: focusSquare,
        label: squareLabel,
      }),
    );
    boardAnimator.apply(board, session.board, {
      context: `story:${story.id}:${chapter.id}`,
      celebrateSquares,
    });
    renderCausalOverlay(board, session.lastCausal, { flipped: false });
    scheduleCausalAutoClear(persistCausal || session.solved);
  }

  function clickSquare(square, promotion) {
    const session = ctx.state.story;
    if (ctx.state.switching || ctx.state.frozen) return;
    clearCausalTimer();
    const before = {
      solved: session.solved,
      errors: session.errors,
      movesLen: session.moves.length,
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
    render({ celebrateSquares, newlySolved, persistCausal: newlySolved });
    focusSquare(square);

    if (newlySolved) {
      if (session.isStoryComplete) {
        setCompanion('celebrate', text.stories.companionStoryDone);
        ctx.state.feedback?.play('check-passed');
        renderShelf();
      } else {
        setCompanion('celebrate', text.stories.companionSolved);
        ctx.state.feedback?.play('solved');
      }
    } else if (session.errors > before.errors) {
      setCompanion('think', text.stories.companionBlocked);
      ctx.state.feedback?.play('blocked');
    } else if (session.moves.length > before.movesLen) {
      setCompanion('cheer', text.stories.keepGoing);
      ctx.state.feedback?.play(sfxForMove(session.lastMoveFacts));
    } else if (session.selected && session.selected !== before.selected) {
      ctx.state.feedback?.play('tap');
    }
  }

  function open(storyId) {
    const session = ctx.state.story;
    clearCausalTimer();
    session.open(storyId || STORIES[0].id);
    focusedSquare = session.selected || 'a1';
    boardAnimator.reset();
    setCompanion('greet', session.chapter.narration);
    render();
  }

  function bindDrag() {
    storyDrag = attachDrag(board, {
      canStart: (square) => {
        const session = ctx.state.story;
        return (
          !ctx.state.frozen &&
          !ctx.state.switching &&
          Boolean(session) &&
          !session.solved &&
          session.board?.pieceAt(square)?.color === 'w'
        );
      },
      piece: (square) => ctx.state.story?.board?.pieceAt(square),
      version: () => ctx.state.story?.moves.length || 0,
      select: (square) => clickSquare(square),
      drop: (from, to) => {
        boardAnimator.skipSlide();
        clickSquare(to);
      },
    });
  }

  function bindEvents() {
    $('#story-hint').addEventListener('click', () => {
      const session = ctx.state.story;
      if (ctx.state.switching || ctx.state.frozen || session.solved) return;
      clearCausalTimer();
      session.hint();
      setCompanion('hint', text.stories.companionHint);
      ctx.state.feedback?.play('tap');
      render({ persistCausal: true });
    });

    $('#story-reset').addEventListener('click', () => {
      const session = ctx.state.story;
      if (ctx.state.switching || ctx.state.frozen) return;
      clearCausalTimer();
      session.restartChapter();
      focusedSquare = session.selected || 'a1';
      boardAnimator.reset();
      setCompanion('greet', session.chapter.narration);
      render();
    });

    $('#story-next').addEventListener('click', () => {
      const session = ctx.state.story;
      if (ctx.state.switching || ctx.state.frozen) return;
      stopSpeaking();
      clearCausalTimer();
      if (session.isLastChapter) {
        const nextId = session.nextStoryId();
        window.location.hash = `#story?id=${encodeURIComponent(nextId)}`;
        return;
      }
      session.nextChapter();
      focusedSquare = session.selected || 'a1';
      boardAnimator.reset();
      setCompanion('greet', session.chapter.narration);
      render();
    });
  }

  return {
    fillText,
    renderShelf,
    open,
    render,
    bindDrag,
    bindEvents,
    cancelDrag: () => {
      clearCausalTimer();
      storyDrag?.cancel();
    },
  };
}
