// Shared board rendering: squares, coordinates, drag support, mini boards and
// the promotion dialog. No chess rules or goal checks.
import { adjacentSquare } from '../navigation.js';
import { allSquares } from '../diagram.js';
import { piecesFromFen } from '../rules.js';
import { pieces } from '../courses.js';
import { createPieceSvg, createIconSvg } from '../pieces-svg.js';
import { $, element } from './dom.js';

export const RANKS = ['8', '7', '6', '5', '4', '3', '2', '1'];
export const FILES = ['A', 'B', 'C', 'D', 'E', 'F', 'G', 'H'];

export const boardSquares = [...allSquares].sort((a, b) => b[1] - a[1] || a.charCodeAt(0) - b.charCodeAt(0));

export function renderBoardCoords(ranksEl, filesEl, flipped = false) {
  if (ranksEl) {
    const ranks = flipped ? [...RANKS].reverse() : RANKS;
    ranksEl.replaceChildren(...ranks.map((label) => element('span', '', label)));
  }
  if (filesEl) {
    const files = flipped ? [...FILES].reverse() : FILES;
    filesEl.replaceChildren(...files.map((label) => element('span', '', label)));
  }
}

export function gridButtons(
  boardState,
  {
    selected,
    targets = new Set(),
    clues = new Set(),
    focus,
    onSquare,
    onNavigate,
    label,
    squares = boardSquares,
    flipped = false,
    lastMove = null,
  },
) {
  return squares.map((square) => {
    const occupant = boardState.pieceAt(square);
    const file = square.charCodeAt(0) - 97;
    const rank = Number(square[1]);
    const isLastMove = Boolean(lastMove) && (square === lastMove.from || square === lastMove.to);
    const button = document.createElement('button');
    button.dataset.square = square;
    button.tabIndex = square === focus ? 0 : -1;
    button.className = `square ${(file + rank) % 2 ? 'dark' : 'light'}${square === selected ? ' selected' : ''}${isLastMove ? ' last-move' : ''}`;
    button.setAttribute('aria-label', label(square, occupant, targets.has(square), clues.has(square), isLastMove));
    const showFile = flipped ? rank === 8 : rank === 1;
    const showRank = flipped ? square[0] === 'h' : square[0] === 'a';
    for (const [show, className, content] of [
      [showRank, 'coord coord-rank', String(rank)],
      [showFile, 'coord coord-file', square[0]],
    ]) {
      if (!show) continue;
      const coord = document.createElement('span');
      coord.className = className;
      coord.textContent = content;
      coord.setAttribute('aria-hidden', 'true');
      button.append(coord);
    }
    if (occupant) {
      const span = document.createElement('span');
      span.className = occupant.color === 'b' ? 'piece black-piece' : 'piece';
      const pieceSvg = createPieceSvg(occupant.type, occupant.color);
      if (pieceSvg) span.append(pieceSvg);
      button.append(span);
    }
    if (clues.has(square)) {
      const mark = document.createElement('span');
      mark.className = occupant ? 'clue clue-capture' : 'clue';
      mark.setAttribute('aria-hidden', 'true');
      button.append(mark);
    }
    if (targets.has(square)) {
      const mark = document.createElement('span');
      mark.className = 'star';
      mark.setAttribute('aria-hidden', 'true');
      const star = createIconSvg('star', { className: 'star-svg' });
      if (star) mark.append(star);
      button.append(mark);
    }
    button.addEventListener('click', () => onSquare(square));
    button.addEventListener('keydown', (event) => {
      const next = adjacentSquare(square, event.key, flipped);
      if (!next) return;
      event.preventDefault();
      onNavigate(next);
    });
    return button;
  });
}

// Pointer-based dragging is a supplement to clicking and the keyboard. It starts
// only on a piece the learner may move and reuses the existing select/drop paths,
// so rules, promotion and warnings stay in the session and practice modules.
export function attachDrag(container, { canStart, piece, version, select, drop }) {
  const THRESHOLD = 6;
  let drag = null;
  let suppressClick = false;

  const squareAt = (x, y) => {
    const target = document.elementFromPoint(x, y)?.closest?.('[data-square]');
    return target && container.contains(target) ? target : null;
  };
  const clearHighlight = () => {
    for (const node of container.querySelectorAll('.drag-over')) node.classList.remove('drag-over');
  };
  const cleanup = () => {
    if (!drag) return;
    drag.ghost?.remove();
    try {
      container.releasePointerCapture(drag.pointerId);
    } catch {
      /* the pointer may already be released */
    }
    clearHighlight();
    container.classList.remove('dragging');
    drag = null;
  };
  const allowNextClick = () => {
    setTimeout(() => {
      suppressClick = false;
    }, 0);
  };

  container.addEventListener('pointerdown', (event) => {
    if (drag || event.button !== 0) return;
    const button = event.target.closest?.('[data-square]');
    if (!button || !container.contains(button)) return;
    const square = button.dataset.square;
    if (!canStart(square)) return;
    drag = {
      pointerId: event.pointerId,
      from: square,
      x: event.clientX,
      y: event.clientY,
      lastX: event.clientX,
      lastY: event.clientY,
      active: false,
      version: version?.(),
      ghost: null,
    };
  });

  container.addEventListener('pointermove', (event) => {
    if (!drag || event.pointerId !== drag.pointerId) return;
    drag.lastX = event.clientX;
    drag.lastY = event.clientY;
    if (!drag.active) {
      if (Math.hypot(event.clientX - drag.x, event.clientY - drag.y) < THRESHOLD) return;
      if (version && version() !== drag.version) {
        cleanup();
        return;
      }
      drag.active = true;
      suppressClick = true;
      try {
        container.setPointerCapture(event.pointerId);
      } catch {
        /* synthetic pointers may not support capture */
      }
      select(drag.from);
      const button = container.querySelector(`[data-square="${drag.from}"]`);
      const size = button?.getBoundingClientRect().width || 40;
      const dragged = piece(drag.from);
      const ghost = document.createElement('span');
      ghost.className = dragged?.color === 'b' ? 'drag-ghost black-piece' : 'drag-ghost';
      if (dragged) {
        const svg = createPieceSvg(dragged.type, dragged.color);
        if (svg) ghost.append(svg);
      }
      ghost.style.width = `${size}px`;
      ghost.style.height = `${size}px`;
      ghost.setAttribute('aria-hidden', 'true');
      document.body.append(ghost);
      drag.ghost = ghost;
      container.classList.add('dragging');
    }
    event.preventDefault();
    if (drag.ghost) {
      drag.ghost.style.left = `${event.clientX}px`;
      drag.ghost.style.top = `${event.clientY}px`;
    }
    clearHighlight();
    squareAt(event.clientX, event.clientY)?.classList.add('drag-over');
  });

  container.addEventListener('pointerup', (event) => {
    if (!drag || event.pointerId !== drag.pointerId) return;
    const { active, from, lastX, lastY } = drag;
    cleanup();
    if (!active) return;
    // Touch pointerup may omit coordinates; the last pointermove is the drop point.
    const target = squareAt(lastX, lastY);
    if (target && target.dataset.square !== from) drop(from, target.dataset.square);
    allowNextClick();
  });

  container.addEventListener('pointercancel', () => {
    if (!drag) return;
    const active = drag.active;
    cleanup();
    if (active) allowNextClick();
  });

  container.addEventListener(
    'click',
    (event) => {
      if (!suppressClick) return;
      event.preventDefault();
      event.stopPropagation();
    },
    true,
  );

  window.addEventListener('keydown', (event) => {
    if (event.key !== 'Escape' || !drag) return;
    const active = drag.active;
    cleanup();
    if (active) allowNextClick();
  });

  return { cancel: cleanup };
}

export function miniBoard(fen) {
  const lookup = new Map(piecesFromFen(fen).map((piece) => [piece.square, piece]));
  const wrap = document.createElement('div');
  wrap.className = 'mini-board';
  wrap.setAttribute('aria-hidden', 'true');
  for (const square of boardSquares) {
    const file = square.charCodeAt(0) - 97;
    const rank = Number(square[1]);
    const cell = document.createElement('span');
    cell.className = (file + rank) % 2 ? 'mini-dark' : 'mini-light';
    const occupant = lookup.get(square);
    if (occupant) {
      cell.className += occupant.color === 'b' ? ' mini-piece black-piece' : ' mini-piece';
      const pieceSvg = createPieceSvg(occupant.type, occupant.color);
      if (pieceSvg) cell.append(pieceSvg);
    }
    wrap.append(cell);
  }
  return wrap;
}

export function askPromotion(promotions, onPick, dialog, color = 'w') {
  $('#promotion-options').replaceChildren(
    ...promotions.map((type) => {
      const option = document.createElement('button');
      option.className = 'secondary promo-card';
      const iconWrap = document.createElement('span');
      iconWrap.className = 'promo-piece';
      iconWrap.setAttribute('aria-hidden', 'true');
      const svg = createPieceSvg(type, color);
      if (svg) iconWrap.append(svg);
      option.append(iconWrap, element('span', 'promo-name', pieces[type].name));
      option.addEventListener('click', () => {
        dialog.close();
        onPick(type);
      });
      return option;
    }),
  );
  dialog.showModal();
}
