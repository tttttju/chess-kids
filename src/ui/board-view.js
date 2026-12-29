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

export function snapshotBoard(boardState) {
  const map = new Map();
  if (!boardState) return map;
  for (const square of boardSquares) {
    const piece = boardState.pieceAt(square);
    if (piece) map.set(square, { color: piece.color, type: piece.type });
  }
  return map;
}

function samePiece(a, b) {
  return Boolean(a && b) && a.color === b.color && a.type === b.type;
}

// Pure visual diff between two board snapshots. Detects single-step piece
// motion (normal move, capture, promotion, en passant, castling, or a scripted
// two-ply reply pair) without embedding chess rules.
export function diffBoardMotion(prev, next) {
  if (!prev || !next) return { slides: [], capture: null, capturedPiece: null };
  const vacated = [];
  const landed = [];
  for (const square of boardSquares) {
    const before = prev.get(square) || null;
    const after = next.get(square) || null;
    if (samePiece(before, after)) continue;
    if (before && !after) vacated.push({ square, piece: before });
    else if (after) landed.push({ square, piece: after, replaced: before });
  }
  if (vacated.length === 1 && landed.length === 1) {
    const from = vacated[0];
    const to = landed[0];
    if (from.piece.color === to.piece.color) {
      const isCapture = Boolean(to.replaced && to.replaced.color !== to.piece.color);
      return {
        slides: [{ from: from.square, to: to.square, delay: 0 }],
        capture: isCapture ? to.square : null,
        capturedPiece: isCapture ? to.replaced : null,
      };
    }
  }
  // En passant: moving pawn vacates origin and opposing pawn disappears from adjacent file.
  if (vacated.length === 2 && landed.length === 1 && !landed[0].replaced) {
    const to = landed[0];
    const mover = vacated.find((entry) => samePiece(entry.piece, to.piece));
    const victim = vacated.find((entry) => entry !== mover && entry.piece.color !== to.piece.color);
    if (mover && victim && to.piece.type === 'p' && victim.piece.type === 'p') {
      return {
        slides: [{ from: mover.square, to: to.square, delay: 0 }],
        capture: to.square,
        capturedPiece: victim.piece,
      };
    }
  }
  // Castling (same-color king + rook) or scripted two-ply reply (one white + one black).
  if (vacated.length === 2 && landed.length === 2) {
    const allSameColor =
      vacated[0].piece.color === vacated[1].piece.color &&
      landed[0].piece.color === vacated[0].piece.color &&
      landed[1].piece.color === vacated[0].piece.color &&
      !landed[0].replaced &&
      !landed[1].replaced;
    if (allSameColor) {
      const used = new Set();
      const slides = [];
      for (const from of vacated) {
        const match = landed.find((to, index) => !used.has(index) && samePiece(from.piece, to.piece));
        if (!match) return { slides: [], capture: null, capturedPiece: null };
        used.add(landed.indexOf(match));
        slides.push({ from: from.square, to: match.square, delay: 0 });
      }
      return { slides, capture: null, capturedPiece: null };
    }
    if (vacated[0].piece.color !== vacated[1].piece.color && landed[0].piece.color !== landed[1].piece.color) {
      const slides = [];
      let capture = null;
      let capturedPiece = null;
      for (const color of ['w', 'b']) {
        const from = vacated.find((entry) => entry.piece.color === color);
        const to = landed.find((entry) => entry.piece.color === color);
        if (!from || !to) return { slides: [], capture: null, capturedPiece: null };
        slides.push({ from: from.square, to: to.square, delay: color === 'b' ? 70 : 0 });
        if (to.replaced && to.replaced.color !== color) {
          capture = to.square;
          capturedPiece = to.replaced;
        }
      }
      return { slides, capture, capturedPiece };
    }
  }
  return { slides: [], capture: null, capturedPiece: null };
}

function prefersReducedMotion() {
  return (
    document.documentElement.classList.contains('reduce-motion') ||
    Boolean(window.matchMedia?.('(prefers-reduced-motion: reduce)').matches)
  );
}

const SVG_NS = 'http://www.w3.org/2000/svg';
const SQUARE_RE = /^[a-h][1-8]$/;
const CAUSAL_TONES = new Set(['danger', 'guide', 'tactic', 'block']);
const SQUARE_TONES = new Set(['danger', 'block', 'pin', 'tactic']);

// Pure coordinate mapping onto an 800x800 SVG board viewBox (each square 100x100).
export function squareCenter(square, flipped = false) {
  if (typeof square !== 'string' || !SQUARE_RE.test(square)) return null;
  const file = square.charCodeAt(0) - 97;
  const rank = Number(square[1]) - 1;
  const col = flipped ? 7 - file : file;
  const row = flipped ? rank : 7 - rank;
  return { x: col * 100 + 50, y: row * 100 + 50 };
}

export function clearCausalOverlay(container) {
  if (!container) return;
  for (const node of container.querySelectorAll(':scope > .board-causal-svg')) node.remove();
}

// Renders declarative causal arrows and square highlights inside a `.board` container.
// Pure UI renderer: no chess rules or goal checks.
export function renderCausalOverlay(container, causal, { flipped = false } = {}) {
  clearCausalOverlay(container);
  if (!container || !causal) return null;
  const arrows = Array.isArray(causal.arrows) ? causal.arrows : [];
  const squares = Array.isArray(causal.squares) ? causal.squares : [];
  if (!arrows.length && !squares.length) return null;

  const svg = document.createElementNS(SVG_NS, 'svg');
  svg.setAttribute('class', 'board-causal-svg');
  svg.setAttribute('viewBox', '0 0 800 800');
  svg.setAttribute('aria-hidden', 'true');
  if (causal.kind) svg.dataset.kind = causal.kind;

  const idPrefix = `${container.id || 'board'}-causal-head`;
  const usedTones = new Set(arrows.map((item) => (CAUSAL_TONES.has(item?.tone) ? item.tone : 'danger')));
  if (usedTones.size) {
    const defs = document.createElementNS(SVG_NS, 'defs');
    for (const tone of usedTones) {
      const marker = document.createElementNS(SVG_NS, 'marker');
      marker.setAttribute('id', `${idPrefix}-${tone}`);
      marker.setAttribute('viewBox', '0 0 34 34');
      marker.setAttribute('markerWidth', '34');
      marker.setAttribute('markerHeight', '34');
      marker.setAttribute('refX', '24');
      marker.setAttribute('refY', '17');
      marker.setAttribute('orient', 'auto');
      marker.setAttribute('markerUnits', 'userSpaceOnUse');

      const head = document.createElementNS(SVG_NS, 'path');
      head.setAttribute('d', 'M 4 5 L 30 17 L 4 29 L 11 17 Z');
      head.setAttribute('class', `causal-head causal-head-${tone}`);
      marker.append(head);
      defs.append(marker);
    }
    svg.append(defs);
  }

  for (const entry of squares) {
    const center = squareCenter(entry?.square, flipped);
    if (!center) continue;
    const tone = SQUARE_TONES.has(entry.tone) ? entry.tone : 'danger';

    const wash = document.createElementNS(SVG_NS, 'rect');
    wash.setAttribute('x', String(center.x - 46));
    wash.setAttribute('y', String(center.y - 46));
    wash.setAttribute('width', '92');
    wash.setAttribute('height', '92');
    wash.setAttribute('rx', '10');
    wash.setAttribute('class', `causal-square causal-square-${tone}`);

    const ring = document.createElementNS(SVG_NS, 'circle');
    ring.setAttribute('cx', String(center.x));
    ring.setAttribute('cy', String(center.y));
    ring.setAttribute('r', '42');
    ring.setAttribute('class', `causal-ring causal-ring-${tone}`);

    svg.append(wash, ring);
  }

  for (const item of arrows) {
    const p1 = squareCenter(item?.from, flipped);
    const p2 = squareCenter(item?.to, flipped);
    if (!p1 || !p2) continue;
    const dx = p2.x - p1.x;
    const dy = p2.y - p1.y;
    const dist = Math.hypot(dx, dy);
    if (dist < 1) continue;

    const ux = dx / dist;
    const uy = dy / dist;
    const startTrim = Math.min(22, dist * 0.25);
    const endTrim = Math.min(28, dist * 0.3);
    const x1 = (p1.x + ux * startTrim).toFixed(1);
    const y1 = (p1.y + uy * startTrim).toFixed(1);
    const x2 = (p2.x - ux * endTrim).toFixed(1);
    const y2 = (p2.y - uy * endTrim).toFixed(1);

    const tone = CAUSAL_TONES.has(item.tone) ? item.tone : 'danger';
    const dashed = Boolean(item.dashed);

    const halo = document.createElementNS(SVG_NS, 'line');
    halo.setAttribute('x1', x1);
    halo.setAttribute('y1', y1);
    halo.setAttribute('x2', x2);
    halo.setAttribute('y2', y2);
    halo.setAttribute('class', `causal-shaft-halo${dashed ? ' is-dashed' : ''}`);

    const line = document.createElementNS(SVG_NS, 'line');
    line.setAttribute('x1', x1);
    line.setAttribute('y1', y1);
    line.setAttribute('x2', x2);
    line.setAttribute('y2', y2);
    line.setAttribute('class', `causal-shaft causal-shaft-${tone}${dashed ? ' is-dashed' : ''}`);
    line.setAttribute('marker-end', `url(#${idPrefix}-${tone})`);

    svg.append(halo, line);
  }

  container.append(svg);
  return svg;
}

function drawMoveTrail(container, fromEl, toEl, delay = 0) {
  const width = container.clientWidth;
  const height = container.clientHeight;
  if (!width || !height) return;
  const x1 = ((fromEl.offsetLeft + fromEl.offsetWidth / 2) / width) * 100;
  const y1 = ((fromEl.offsetTop + fromEl.offsetHeight / 2) / height) * 100;
  const x2 = ((toEl.offsetLeft + toEl.offsetWidth / 2) / width) * 100;
  const y2 = ((toEl.offsetTop + toEl.offsetHeight / 2) / height) * 100;
  const dist = Math.hypot(x2 - x1, y2 - y1);
  if (dist < 2) return;
  const mx = (x1 + x2) / 2;
  const my = (y1 + y2) / 2 - Math.min(5.5, dist * 0.14);

  const svg = document.createElementNS(SVG_NS, 'svg');
  svg.setAttribute('class', 'board-trail-svg');
  svg.setAttribute('viewBox', '0 0 100 100');
  svg.setAttribute('preserveAspectRatio', 'none');
  svg.setAttribute('aria-hidden', 'true');

  const path = document.createElementNS(SVG_NS, 'path');
  path.setAttribute('class', 'board-trail-path');
  path.setAttribute(
    'd',
    `M ${x1.toFixed(2)} ${y1.toFixed(2)} Q ${mx.toFixed(2)} ${my.toFixed(2)} ${x2.toFixed(2)} ${y2.toFixed(2)}`,
  );

  const dot = document.createElementNS(SVG_NS, 'circle');
  dot.setAttribute('class', 'board-trail-dot');
  dot.setAttribute('cx', x1.toFixed(2));
  dot.setAttribute('cy', y1.toFixed(2));
  dot.setAttribute('r', '1.65');

  svg.append(path, dot);
  container.append(svg);

  if (typeof svg.animate === 'function') {
    const fade = svg.animate(
      [{ opacity: 0 }, { opacity: 0.92, offset: 0.2 }, { opacity: 0.65, offset: 0.58 }, { opacity: 0 }],
      { duration: 360, delay, easing: 'ease-out', fill: 'forwards' },
    );
    const drop = () => svg.remove();
    fade.onfinish = drop;
    fade.oncancel = drop;
  } else {
    svg.remove();
  }
}

export function createBoardAnimator() {
  let prevSnapshot = null;
  let prevContext = null;
  let skipNextSlide = false;

  return {
    skipSlide() {
      skipNextSlide = true;
    },
    reset() {
      prevSnapshot = null;
      prevContext = null;
      skipNextSlide = false;
    },
    apply(container, boardState, { context = '', celebrateSquares = [] } = {}) {
      const nextSnapshot = snapshotBoard(boardState);
      const shouldAnimate = Boolean(prevSnapshot) && prevContext === context && !prefersReducedMotion();
      if (shouldAnimate && container) {
        const { slides, capture, capturedPiece } = diffBoardMotion(prevSnapshot, nextSnapshot);
        if (!skipNextSlide) {
          for (const slide of slides) {
            const fromEl = container.querySelector(`[data-square="${slide.from}"]`);
            const toEl = container.querySelector(`[data-square="${slide.to}"]`);
            const pieceEl = toEl?.querySelector('.piece');
            if (!fromEl || !toEl || !pieceEl || typeof pieceEl.animate !== 'function') continue;
            const dx = fromEl.offsetLeft - toEl.offsetLeft;
            const dy = fromEl.offsetTop - toEl.offsetTop;
            if (!dx && !dy) continue;
            drawMoveTrail(container, fromEl, toEl, slide.delay || 0);
            toEl.classList.add('is-landing');
            const anim = pieceEl.animate(
              [
                { transform: `translate3d(${dx}px, ${dy}px, 0) scale(1)` },
                {
                  transform: `translate3d(${Math.round(dx * 0.46)}px, ${Math.round(dy * 0.46 - 6)}px, 0) scale(1.08)`,
                  offset: 0.46,
                },
                { transform: 'translate3d(0, 0, 0) scale(0.97)', offset: 0.86 },
                { transform: 'translate3d(0, 0, 0) scale(1)' },
              ],
              {
                duration: 190,
                delay: slide.delay || 0,
                easing: 'cubic-bezier(0.22, 1, 0.36, 1)',
                fill: slide.delay ? 'backwards' : 'none',
              },
            );
            const clear = () => toEl.classList.remove('is-landing');
            anim.onfinish = clear;
            anim.oncancel = clear;
          }
        }
        if (capture) {
          const capEl = container.querySelector(`[data-square="${capture}"]`);
          if (capEl) {
            capEl.classList.add('is-capture');
            if (capturedPiece) {
              const ghost = document.createElement('span');
              ghost.className = 'captured-ghost';
              ghost.setAttribute('aria-hidden', 'true');
              const ghostSvg = createPieceSvg(capturedPiece.type, capturedPiece.color);
              if (ghostSvg) {
                ghost.append(ghostSvg);
                capEl.append(ghost);
                if (typeof ghost.animate === 'function') {
                  const exitAnim = ghost.animate(
                    [
                      { transform: 'translate3d(0, 0, 0) rotate(0deg) scale(1)', opacity: 0.88 },
                      { transform: 'translate3d(6px, -14px, 0) rotate(12deg) scale(0.72)', opacity: 0 },
                    ],
                    { duration: 220, easing: 'cubic-bezier(0.22, 1, 0.36, 1)', fill: 'forwards' },
                  );
                  const drop = () => ghost.remove();
                  exitAnim.onfinish = drop;
                  exitAnim.oncancel = drop;
                } else {
                  ghost.remove();
                }
              }
            }
          }
        }
        for (const sq of celebrateSquares) {
          container.querySelector(`[data-square="${sq}"]`)?.classList.add('is-celebrate');
        }
      }
      prevSnapshot = nextSnapshot;
      prevContext = context;
      skipNextSlide = false;
    },
  };
}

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
    const inCheck = Boolean(boardState.inCheck) && occupant?.type === 'k' && occupant?.color === boardState.turn;
    const button = document.createElement('button');
    button.dataset.square = square;
    button.tabIndex = square === focus ? 0 : -1;
    button.className = `square ${(file + rank) % 2 ? 'dark' : 'light'}${square === selected ? ' selected' : ''}${isLastMove ? ' last-move' : ''}${inCheck ? ' in-check' : ''}`;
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
      mark.className = occupant ? 'star star-occupied' : 'star star-empty';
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
