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

function slideKind(fromPiece, toPiece, isCapture) {
  if (fromPiece.type === 'p' && toPiece.type !== 'p') return 'promote';
  if (isCapture) return 'capture';
  if (fromPiece.type === 'n') return 'knight';
  return 'move';
}

function findCheckedKingSquare(snapshot, boardState) {
  if (!boardState?.inCheck || !snapshot) return null;
  const turn = boardState.turn;
  for (const [square, piece] of snapshot) {
    if (piece.type === 'k' && piece.color === turn) return square;
  }
  return null;
}

const EMPTY_EFFECTS = Object.freeze({
  slides: [],
  capture: null,
  captureOrigin: null,
  capturedPiece: null,
  castling: false,
  promotion: null,
  checkSquare: null,
});

// Pure visual diff between two board snapshots with rich effect metadata
// (knight leap, capture + en-passant victim square, castling, promotion, check).
// Contains no chess rules: only compares snapshots and reads boardState.inCheck.
export function describeBoardEffects(prev, next, boardState = null) {
  if (!prev || !next) return { ...EMPTY_EFFECTS, slides: [] };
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
    if (from.piece.color === to.piece.color && (from.piece.type === to.piece.type || from.piece.type === 'p')) {
      const isCapture = Boolean(to.replaced && to.replaced.color !== to.piece.color);
      const isPromotion = from.piece.type === 'p' && to.piece.type !== 'p';
      return {
        slides: [
          {
            from: from.square,
            to: to.square,
            delay: 0,
            piece: to.piece,
            kind: slideKind(from.piece, to.piece, isCapture),
          },
        ],
        capture: isCapture ? to.square : null,
        captureOrigin: isCapture ? to.square : null,
        capturedPiece: isCapture ? to.replaced : null,
        castling: false,
        promotion: isPromotion ? { square: to.square, fromPiece: from.piece, toPiece: to.piece } : null,
        checkSquare: findCheckedKingSquare(next, boardState),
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
        slides: [{ from: mover.square, to: to.square, delay: 0, piece: to.piece, kind: 'capture' }],
        capture: to.square,
        captureOrigin: victim.square,
        capturedPiece: victim.piece,
        castling: false,
        promotion: null,
        checkSquare: findCheckedKingSquare(next, boardState),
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
        if (!match) return { ...EMPTY_EFFECTS, slides: [] };
        used.add(landed.indexOf(match));
        slides.push({ from: from.square, to: match.square, delay: 0, piece: match.piece, kind: 'castle' });
      }
      return {
        slides,
        capture: null,
        captureOrigin: null,
        capturedPiece: null,
        castling: true,
        promotion: null,
        checkSquare: findCheckedKingSquare(next, boardState),
      };
    }
    if (vacated[0].piece.color !== vacated[1].piece.color && landed[0].piece.color !== landed[1].piece.color) {
      const slides = [];
      let capture = null;
      let captureOrigin = null;
      let capturedPiece = null;
      let promotion = null;
      for (const color of ['w', 'b']) {
        const from = vacated.find((entry) => entry.piece.color === color);
        const to = landed.find((entry) => entry.piece.color === color);
        if (!from || !to) return { ...EMPTY_EFFECTS, slides: [] };
        if (from.piece.type !== to.piece.type && from.piece.type !== 'p') return { ...EMPTY_EFFECTS, slides: [] };
        const isCapture = Boolean(to.replaced && to.replaced.color !== color);
        const isPromotion = from.piece.type === 'p' && to.piece.type !== 'p';
        slides.push({
          from: from.square,
          to: to.square,
          delay: color === 'b' ? 70 : 0,
          piece: to.piece,
          kind: slideKind(from.piece, to.piece, isCapture),
        });
        if (isCapture) {
          capture = to.square;
          captureOrigin = to.square;
          capturedPiece = to.replaced;
        }
        if (isPromotion) {
          promotion = { square: to.square, fromPiece: from.piece, toPiece: to.piece };
        }
      }
      return {
        slides,
        capture,
        captureOrigin,
        capturedPiece,
        castling: false,
        promotion,
        checkSquare: findCheckedKingSquare(next, boardState),
      };
    }
  }
  return { ...EMPTY_EFFECTS, slides: [] };
}

// Pure visual diff between two board snapshots. Detects single-step piece
// motion (normal move, capture, promotion, en passant, castling, or a scripted
// two-ply reply pair) without embedding chess rules.
export function diffBoardMotion(prev, next) {
  const fx = describeBoardEffects(prev, next);
  return {
    slides: fx.slides.map(({ from, to, delay }) => ({ from, to, delay })),
    capture: fx.capture,
    capturedPiece: fx.capturedPiece,
  };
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

function squarePercentCenter(container, squareEl) {
  const width = container.clientWidth;
  const height = container.clientHeight;
  if (!width || !height || !squareEl) return null;
  return {
    x: ((squareEl.offsetLeft + squareEl.offsetWidth / 2) / width) * 100,
    y: ((squareEl.offsetTop + squareEl.offsetHeight / 2) / height) * 100,
    sqPx: Math.max(24, squareEl.offsetWidth || width / 8),
  };
}

function drawMoveTrail(container, fromEl, toEl, { delay = 0, kind = 'move' } = {}) {
  const p1 = squarePercentCenter(container, fromEl);
  const p2 = squarePercentCenter(container, toEl);
  if (!p1 || !p2) return;
  const dist = Math.hypot(p2.x - p1.x, p2.y - p1.y);
  if (dist < 2) return;
  const archLift =
    kind === 'knight'
      ? Math.min(12.5, dist * 0.28)
      : kind === 'castle'
        ? Math.min(6.5, dist * 0.16)
        : Math.min(5.5, dist * 0.14);
  const mx = (p1.x + p2.x) / 2;
  const my = (p1.y + p2.y) / 2 - archLift;

  const svg = document.createElementNS(SVG_NS, 'svg');
  svg.setAttribute('class', `board-trail-svg board-trail-${kind}`);
  svg.setAttribute('viewBox', '0 0 100 100');
  svg.setAttribute('preserveAspectRatio', 'none');
  svg.setAttribute('aria-hidden', 'true');

  const d = `M ${p1.x.toFixed(2)} ${p1.y.toFixed(2)} Q ${mx.toFixed(2)} ${my.toFixed(2)} ${p2.x.toFixed(2)} ${p2.y.toFixed(2)}`;

  const glow = document.createElementNS(SVG_NS, 'path');
  glow.setAttribute('class', 'board-trail-glow');
  glow.setAttribute('d', d);

  const path = document.createElementNS(SVG_NS, 'path');
  path.setAttribute('class', 'board-trail-path');
  path.setAttribute('d', d);

  const dot = document.createElementNS(SVG_NS, 'circle');
  dot.setAttribute('class', 'board-trail-dot');
  dot.setAttribute('cx', p1.x.toFixed(2));
  dot.setAttribute('cy', p1.y.toFixed(2));
  dot.setAttribute('r', kind === 'capture' ? '1.9' : '1.65');

  svg.append(glow, path, dot);

  // Subtle trailing sparkles along the flight arc.
  const moteFractions = kind === 'knight' ? [0.28, 0.5, 0.72] : kind === 'move' ? [0.42, 0.7] : [0.35, 0.65];
  for (let i = 0; i < moteFractions.length; i++) {
    const t = moteFractions[i];
    const u = 1 - t;
    const tx = u * u * p1.x + 2 * u * t * mx + t * t * p2.x;
    const ty = u * u * p1.y + 2 * u * t * my + t * t * p2.y;
    const mote = document.createElementNS(SVG_NS, 'circle');
    mote.setAttribute('class', 'board-trail-mote');
    mote.setAttribute('cx', tx.toFixed(2));
    mote.setAttribute('cy', ty.toFixed(2));
    mote.setAttribute('r', kind === 'knight' && i === 1 ? '1.55' : '1.05');
    svg.append(mote);
  }

  container.append(svg);

  if (typeof svg.animate === 'function') {
    const pathLen = typeof path.getTotalLength === 'function' ? path.getTotalLength() : dist * 1.1;
    if (pathLen > 0) {
      glow.style.strokeDasharray = `${pathLen.toFixed(1)}`;
      glow.animate([{ strokeDashoffset: pathLen }, { strokeDashoffset: 0 }], {
        duration: kind === 'knight' ? 220 : 185,
        delay,
        easing: 'cubic-bezier(0.22, 1, 0.36, 1)',
        fill: 'both',
      });
    }
    const fade = svg.animate(
      [{ opacity: 0 }, { opacity: 0.96, offset: 0.18 }, { opacity: 0.72, offset: 0.56 }, { opacity: 0 }],
      { duration: kind === 'capture' || kind === 'knight' ? 420 : 370, delay, easing: 'ease-out', fill: 'forwards' },
    );
    const drop = () => svg.remove();
    fade.onfinish = drop;
    fade.oncancel = drop;
  } else {
    svg.remove();
  }
}

const BURST_PRESETS = {
  settle: {
    duration: 380,
    rings: [{ className: 'fx-ring-gold', from: 0.42, to: 1.18, duration: 350 }],
    particles: [
      { angle: -145, dist: 0.46, size: 7, shape: 'dot', tone: 'gold', lift: -5 },
      { angle: -35, dist: 0.46, size: 7, shape: 'dot', tone: 'ivory', lift: -5 },
      { angle: 35, dist: 0.44, size: 6.5, shape: 'dot', tone: 'gold', lift: 3 },
      { angle: 145, dist: 0.44, size: 6.5, shape: 'dot', tone: 'ivory', lift: 3 },
    ],
  },
  knight: {
    duration: 460,
    rings: [{ className: 'fx-ring-gold', from: 0.36, to: 1.32, duration: 400 }],
    particles: [
      { angle: -155, dist: 0.58, size: 10, shape: 'star', tone: 'gold', lift: -10 },
      { angle: -90, dist: 0.64, size: 12, shape: 'star', tone: 'ivory', lift: -15 },
      { angle: -25, dist: 0.58, size: 10, shape: 'star', tone: 'gold', lift: -10 },
      { angle: 30, dist: 0.52, size: 8, shape: 'diamond', tone: 'gold', lift: 3 },
      { angle: 150, dist: 0.52, size: 8, shape: 'diamond', tone: 'ivory', lift: 3 },
    ],
  },
  capture: {
    duration: 540,
    halo: { className: 'fx-halo-capture', duration: 390 },
    rings: [
      { className: 'fx-ring-crimson', from: 0.32, to: 1.46, duration: 450 },
      { className: 'fx-ring-gold', from: 0.22, to: 1.14, duration: 360, delay: 45 },
    ],
    particles: [
      { angle: -162, dist: 0.74, size: 11, shape: 'diamond', tone: 'crimson', lift: -8 },
      { angle: -118, dist: 0.84, size: 13.5, shape: 'star', tone: 'gold', lift: -12 },
      { angle: -72, dist: 0.78, size: 10.5, shape: 'diamond', tone: 'ivory', lift: -12 },
      { angle: -28, dist: 0.82, size: 13, shape: 'star', tone: 'crimson', lift: -8 },
      { angle: 18, dist: 0.72, size: 10.5, shape: 'diamond', tone: 'gold', lift: 3 },
      { angle: 66, dist: 0.72, size: 9, shape: 'dot', tone: 'crimson', lift: 5 },
      { angle: 114, dist: 0.72, size: 10.5, shape: 'diamond', tone: 'gold', lift: 5 },
      { angle: 158, dist: 0.7, size: 9, shape: 'dot', tone: 'ivory', lift: 3 },
    ],
  },
  castle: {
    duration: 560,
    halo: { className: 'fx-halo-emerald', duration: 420 },
    rings: [
      { className: 'fx-ring-emerald', from: 0.34, to: 1.38, duration: 460 },
      { className: 'fx-ring-gold', from: 0.45, to: 1.12, duration: 370, delay: 60 },
    ],
    particles: [
      { angle: -140, dist: 0.62, size: 11, shape: 'diamond', tone: 'emerald', lift: -14 },
      { angle: -90, dist: 0.68, size: 13, shape: 'star', tone: 'gold', lift: -22 },
      { angle: -40, dist: 0.62, size: 11, shape: 'diamond', tone: 'emerald', lift: -14 },
      { angle: 25, dist: 0.54, size: 8.5, shape: 'diamond', tone: 'gold', lift: -5 },
      { angle: 155, dist: 0.54, size: 8.5, shape: 'diamond', tone: 'gold', lift: -5 },
    ],
  },
  promote: {
    duration: 720,
    halo: { className: 'fx-halo-promote', duration: 560 },
    rings: [
      { className: 'fx-ring-gold', from: 0.25, to: 1.58, duration: 540 },
      { className: 'fx-ring-ivory', from: 0.2, to: 1.24, duration: 420, delay: 75 },
    ],
    particles: [
      { angle: -135, dist: 0.78, size: 12.5, shape: 'star', tone: 'gold', lift: -28 },
      { angle: -112, dist: 0.9, size: 15, shape: 'star', tone: 'ivory', lift: -38 },
      { angle: -90, dist: 0.96, size: 16.5, shape: 'star', tone: 'gold', lift: -46 },
      { angle: -68, dist: 0.9, size: 14.5, shape: 'star', tone: 'ivory', lift: -38 },
      { angle: -45, dist: 0.78, size: 12.5, shape: 'star', tone: 'gold', lift: -28 },
      { angle: -160, dist: 0.68, size: 10.5, shape: 'diamond', tone: 'gold', lift: -16 },
      { angle: -20, dist: 0.68, size: 10.5, shape: 'diamond', tone: 'gold', lift: -16 },
      { angle: 30, dist: 0.6, size: 9, shape: 'diamond', tone: 'ivory', lift: -7 },
      { angle: 150, dist: 0.6, size: 9, shape: 'diamond', tone: 'ivory', lift: -7 },
      { angle: 90, dist: 0.54, size: 8.5, shape: 'dot', tone: 'gold', lift: -3 },
    ],
  },
  check: {
    duration: 580,
    halo: { className: 'fx-halo-check', duration: 440 },
    rings: [
      { className: 'fx-ring-crimson', from: 0.34, to: 1.56, duration: 480 },
      { className: 'fx-ring-crimson', from: 0.28, to: 1.24, duration: 380, delay: 85 },
    ],
    particles: [
      { angle: -150, dist: 0.78, size: 12, shape: 'diamond', tone: 'crimson', lift: -8 },
      { angle: -90, dist: 0.86, size: 13.5, shape: 'star', tone: 'gold', lift: -12 },
      { angle: -30, dist: 0.78, size: 12, shape: 'diamond', tone: 'crimson', lift: -8 },
      { angle: 30, dist: 0.76, size: 11.5, shape: 'diamond', tone: 'crimson', lift: 5 },
      { angle: 90, dist: 0.8, size: 12.5, shape: 'star', tone: 'gold', lift: 8 },
      { angle: 150, dist: 0.76, size: 11.5, shape: 'diamond', tone: 'crimson', lift: 5 },
    ],
  },
  celebrate: {
    duration: 800,
    halo: { className: 'fx-halo-promote', duration: 600 },
    rings: [
      { className: 'fx-ring-gold', from: 0.28, to: 1.64, duration: 580 },
      { className: 'fx-ring-emerald', from: 0.32, to: 1.34, duration: 480, delay: 95 },
    ],
    particles: [
      { angle: -155, dist: 0.84, size: 12.5, shape: 'star', tone: 'gold', lift: -24 },
      { angle: -130, dist: 0.96, size: 14, shape: 'diamond', tone: 'emerald', lift: -36 },
      { angle: -108, dist: 1.02, size: 15.5, shape: 'star', tone: 'ivory', lift: -46 },
      { angle: -90, dist: 1.08, size: 16.5, shape: 'star', tone: 'gold', lift: -52 },
      { angle: -72, dist: 1.02, size: 15, shape: 'diamond', tone: 'emerald', lift: -46 },
      { angle: -50, dist: 0.96, size: 14, shape: 'star', tone: 'gold', lift: -36 },
      { angle: -25, dist: 0.84, size: 12.5, shape: 'star', tone: 'ivory', lift: -24 },
      { angle: 15, dist: 0.76, size: 10.5, shape: 'diamond', tone: 'gold', lift: -10 },
      { angle: 55, dist: 0.68, size: 9.5, shape: 'dot', tone: 'emerald', lift: -3 },
      { angle: 125, dist: 0.68, size: 9.5, shape: 'dot', tone: 'gold', lift: -3 },
      { angle: 165, dist: 0.76, size: 10.5, shape: 'diamond', tone: 'ivory', lift: -10 },
    ],
  },
};

function spawnMoveBurst(container, squareEl, presetName, { delay = 0 } = {}) {
  const preset = BURST_PRESETS[presetName];
  const center = squarePercentCenter(container, squareEl);
  if (!preset || !center) return;

  const burst = document.createElement('span');
  burst.className = `board-fx-burst board-fx-${presetName}`;
  burst.setAttribute('aria-hidden', 'true');
  burst.style.left = `${center.x.toFixed(2)}%`;
  burst.style.top = `${center.y.toFixed(2)}%`;
  burst.style.setProperty('--fx-sq', `${center.sqPx}px`);
  container.append(burst);

  if (typeof burst.animate !== 'function') {
    burst.remove();
    return;
  }

  let maxEnd = delay + preset.duration;

  if (preset.halo) {
    const halo = document.createElement('span');
    halo.className = `fx-halo ${preset.halo.className}`;
    burst.append(halo);
    halo.animate(
      [
        { transform: 'translate(-50%, -50%) scale(0.35)', opacity: 0 },
        { transform: 'translate(-50%, -50%) scale(1.05)', opacity: 0.92, offset: 0.28 },
        { transform: 'translate(-50%, -50%) scale(1.38)', opacity: 0 },
      ],
      { duration: preset.halo.duration, delay, easing: 'cubic-bezier(0.22, 1, 0.36, 1)', fill: 'both' },
    );
  }

  for (const ringSpec of preset.rings || []) {
    const ring = document.createElement('span');
    ring.className = `fx-ring ${ringSpec.className}`;
    burst.append(ring);
    const rDelay = delay + (ringSpec.delay || 0);
    maxEnd = Math.max(maxEnd, rDelay + ringSpec.duration);
    ring.animate(
      [
        { transform: `translate(-50%, -50%) scale(${ringSpec.from})`, opacity: 0.96, easing: 'ease-out' },
        {
          transform: `translate(-50%, -50%) scale(${((ringSpec.from + ringSpec.to) * 0.52).toFixed(2)})`,
          opacity: 0.86,
          offset: 0.48,
          easing: 'ease-in',
        },
        { transform: `translate(-50%, -50%) scale(${ringSpec.to})`, opacity: 0 },
      ],
      { duration: ringSpec.duration, delay: rDelay, fill: 'both' },
    );
  }

  const radiusBase = Math.min(72, Math.max(32, center.sqPx * 0.92));
  for (let i = 0; i < (preset.particles || []).length; i++) {
    const spec = preset.particles[i];
    const spark = document.createElement('span');
    spark.className = `fx-spark fx-shape-${spec.shape} fx-tone-${spec.tone}`;
    spark.style.width = `${spec.size}px`;
    spark.style.height = `${spec.size}px`;
    burst.append(spark);

    const rad = (spec.angle * Math.PI) / 180;
    const tx = Math.cos(rad) * radiusBase * spec.dist;
    const ty = Math.sin(rad) * radiusBase * spec.dist + (spec.lift || 0);
    const peakX = tx * 0.62;
    const peakY = ty * 0.62 - (spec.lift < -12 ? 9 : 3);
    const holdX = tx * 0.88;
    const holdY = ty * 0.88 - (spec.lift < -12 ? 4 : 1);
    const spin = (i % 2 ? 1 : -1) * (spec.shape === 'star' ? 95 : 130);
    const pDelay = delay + (i % 3) * 18;
    const pDuration = preset.duration - 40 + (i % 3) * 28;
    maxEnd = Math.max(maxEnd, pDelay + pDuration);

    spark.animate(
      [
        {
          transform: 'translate(-50%, -50%) translate3d(0, 0, 0) scale(0.3) rotate(0deg)',
          opacity: 0,
          easing: 'cubic-bezier(0.16, 1, 0.3, 1)',
        },
        {
          transform: `translate(-50%, -50%) translate3d(${peakX.toFixed(1)}px, ${peakY.toFixed(1)}px, 0) scale(1.18) rotate(${(spin * 0.45).toFixed(0)}deg)`,
          opacity: 1,
          offset: 0.28,
          easing: 'ease-out',
        },
        {
          transform: `translate(-50%, -50%) translate3d(${holdX.toFixed(1)}px, ${holdY.toFixed(1)}px, 0) scale(0.95) rotate(${(spin * 0.8).toFixed(0)}deg)`,
          opacity: 0.92,
          offset: 0.66,
          easing: 'ease-in',
        },
        {
          transform: `translate(-50%, -50%) translate3d(${tx.toFixed(1)}px, ${ty.toFixed(1)}px, 0) scale(0.25) rotate(${spin}deg)`,
          opacity: 0,
        },
      ],
      { duration: pDuration, delay: pDelay, fill: 'both' },
    );
  }

  // Master lifetime animation guarantees clean DOM removal once all sparks finish.
  const lifetime = burst.animate([{ opacity: 1 }, { opacity: 1 }], { duration: maxEnd + 30 });
  const drop = () => burst.remove();
  lifetime.onfinish = drop;
  lifetime.oncancel = drop;
}

function pulseBoardFrame(container, tone) {
  const frame = container?.closest?.('.board-frame');
  if (!frame) return;
  const cls = tone === 'check' ? 'is-impact-check' : 'is-impact-capture';
  frame.classList.remove('is-impact-capture', 'is-impact-check');
  void frame.offsetWidth;
  frame.classList.add(cls);
  const clear = () => frame.classList.remove(cls);
  frame.addEventListener('animationend', clear, { once: true });
  setTimeout(clear, 360);
}

export function clearMoveEffects(container) {
  if (!container) return;
  for (const node of container.querySelectorAll(':scope > .board-trail-svg, :scope > .board-fx-burst')) {
    node.remove();
  }
}

// Replaces board square buttons while preserving in-flight move trails and
// particle bursts so selecting the next piece never clips an active effect.
export function mountBoardSquares(container, buttons) {
  if (!container) return;
  const liveFx = [...container.querySelectorAll(':scope > .board-trail-svg, :scope > .board-fx-burst')];
  container.replaceChildren(...buttons, ...liveFx);
}

export function createBoardAnimator() {
  let prevSnapshot = null;
  let prevContext = null;
  let skipMode = null; // null | 'settle' | 'silent'

  return {
    skipSlide({ silent = false } = {}) {
      skipMode = silent ? 'silent' : 'settle';
    },
    reset() {
      prevSnapshot = null;
      prevContext = null;
      skipMode = null;
    },
    apply(container, boardState, { context = '', celebrateSquares = [] } = {}) {
      const nextSnapshot = snapshotBoard(boardState);
      if (container && (prevContext !== context || skipMode === 'silent' || prefersReducedMotion())) {
        clearMoveEffects(container);
      }
      const shouldAnimate =
        Boolean(prevSnapshot) && prevContext === context && skipMode !== 'silent' && !prefersReducedMotion();
      if (shouldAnimate && container) {
        const effects = describeBoardEffects(prevSnapshot, nextSnapshot, boardState);
        const { slides, capture, captureOrigin, capturedPiece, castling, promotion, checkSquare } = effects;
        const isFaceToFace = container.classList.contains('face-to-face');

        for (const slide of slides) {
          const fromEl = container.querySelector(`[data-square="${slide.from}"]`);
          const toEl = container.querySelector(`[data-square="${slide.to}"]`);
          const pieceEl = toEl?.querySelector('.piece');
          if (!fromEl || !toEl || !pieceEl || typeof pieceEl.animate !== 'function') continue;

          const baseRotate = isFaceToFace && pieceEl.classList.contains('black-piece') ? 'rotate(180deg) ' : '';
          const slideDelay = slide.delay || 0;
          const isPromotedTarget = Boolean(promotion && promotion.square === slide.to);

          if (skipMode === 'settle') {
            // Drag-drop: skip from->to translation and trail, keep crisp drop settle & impact FX.
            toEl.classList.add('is-landing');
            const settleAnim = pieceEl.animate(
              isPromotedTarget
                ? [
                    { transform: `${baseRotate}scale(0.72)` },
                    { transform: `${baseRotate}scale(1.18)`, offset: 0.48 },
                    { transform: `${baseRotate}scale(0.96)`, offset: 0.82 },
                    { transform: `${baseRotate}scale(1)` },
                  ]
                : [
                    { transform: `${baseRotate}translate3d(0, -3px, 0) scale(1.07)` },
                    { transform: `${baseRotate}translate3d(0, 0, 0) scale(0.95)`, offset: 0.55 },
                    { transform: `${baseRotate}translate3d(0, 0, 0) scale(1)` },
                  ],
              { duration: isPromotedTarget ? 280 : 155, easing: 'cubic-bezier(0.22, 1, 0.36, 1)' },
            );
            const clear = () => toEl.classList.remove('is-landing');
            settleAnim.onfinish = clear;
            settleAnim.oncancel = clear;
          } else {
            const dx = fromEl.offsetLeft - toEl.offsetLeft;
            const dy = fromEl.offsetTop - toEl.offsetTop;
            if (!dx && !dy) continue;

            drawMoveTrail(container, fromEl, toEl, { delay: slideDelay, kind: slide.kind });
            fromEl.classList.add('is-origin');
            toEl.classList.add('is-landing');

            let keyframes;
            let duration = 200;
            if (slide.kind === 'knight') {
              const tilt = dx > 0 ? -7 : 7;
              duration = 235;
              keyframes = [
                { transform: `${baseRotate}translate3d(${dx}px, ${dy}px, 0) scale(1)` },
                {
                  transform: `${baseRotate}translate3d(${Math.round(dx * 0.48)}px, ${Math.round(dy * 0.48 - 15)}px, 0) scale(1.14) rotate(${tilt}deg)`,
                  offset: 0.46,
                },
                { transform: `${baseRotate}translate3d(0, 0, 0) scale(0.94)`, offset: 0.86 },
                { transform: `${baseRotate}translate3d(0, 0, 0) scale(1)` },
              ];
            } else if (isPromotedTarget) {
              duration = 260;
              keyframes = [
                { transform: `${baseRotate}translate3d(${dx}px, ${dy}px, 0) scale(0.88)` },
                {
                  transform: `${baseRotate}translate3d(${Math.round(dx * 0.4)}px, ${Math.round(dy * 0.4 - 8)}px, 0) scale(1.06)`,
                  offset: 0.4,
                },
                { transform: `${baseRotate}translate3d(0, -3px, 0) scale(1.18)`, offset: 0.76 },
                { transform: `${baseRotate}translate3d(0, 0, 0) scale(1)` },
              ];
            } else if (slide.kind === 'castle') {
              duration = 225;
              keyframes = [
                { transform: `${baseRotate}translate3d(${dx}px, ${dy}px, 0) scale(1)` },
                {
                  transform: `${baseRotate}translate3d(${Math.round(dx * 0.48)}px, ${Math.round(dy * 0.48 - 7)}px, 0) scale(1.09)`,
                  offset: 0.48,
                },
                { transform: `${baseRotate}translate3d(0, 0, 0) scale(0.97)`, offset: 0.86 },
                { transform: `${baseRotate}translate3d(0, 0, 0) scale(1)` },
              ];
            } else {
              keyframes = [
                { transform: `${baseRotate}translate3d(${dx}px, ${dy}px, 0) scale(1)` },
                {
                  transform: `${baseRotate}translate3d(${Math.round(dx * 0.46)}px, ${Math.round(dy * 0.46 - 7)}px, 0) scale(1.09)`,
                  offset: 0.46,
                },
                { transform: `${baseRotate}translate3d(0, 0, 0) scale(0.96)`, offset: 0.86 },
                { transform: `${baseRotate}translate3d(0, 0, 0) scale(1)` },
              ];
            }

            const anim = pieceEl.animate(keyframes, {
              duration,
              delay: slideDelay,
              easing: 'cubic-bezier(0.22, 1, 0.36, 1)',
              fill: slideDelay ? 'backwards' : 'none',
            });
            const clear = () => {
              toEl.classList.remove('is-landing');
              fromEl.classList.remove('is-origin');
            };
            anim.onfinish = clear;
            anim.oncancel = clear;
          }

          // Landing burst per move kind (avoid stacking plain settle on top of capture/promotion/castle).
          const impactDelay = skipMode === 'settle' ? 0 : slideDelay + (slide.kind === 'knight' ? 145 : 115);
          if (castling) {
            spawnMoveBurst(container, toEl, 'castle', { delay: impactDelay });
          } else if (isPromotedTarget) {
            spawnMoveBurst(container, toEl, 'promote', { delay: impactDelay });
          } else if (capture && capture === slide.to) {
            // Capture burst is emitted below so en-passant & normal captures share one burst.
          } else if (slide.kind === 'knight') {
            spawnMoveBurst(container, toEl, 'knight', { delay: impactDelay });
          } else {
            spawnMoveBurst(container, toEl, 'settle', { delay: impactDelay });
          }
        }

        if (capture) {
          const capEl = container.querySelector(`[data-square="${capture}"]`);
          const victimEl = container.querySelector(`[data-square="${captureOrigin || capture}"]`) || capEl;
          if (capEl) {
            capEl.classList.add('is-capture');
            const capDelay = skipMode === 'settle' ? 0 : 105;
            spawnMoveBurst(container, capEl, 'capture', { delay: capDelay });
            pulseBoardFrame(container, 'capture');
            if (capturedPiece && victimEl) {
              const ghost = document.createElement('span');
              ghost.className = 'captured-ghost';
              ghost.setAttribute('aria-hidden', 'true');
              const ghostSvg = createPieceSvg(capturedPiece.type, capturedPiece.color);
              if (ghostSvg) {
                ghost.append(ghostSvg);
                victimEl.append(ghost);
                if (typeof ghost.animate === 'function') {
                  const dir = capturedPiece.color === 'b' ? 1 : -1;
                  const exitAnim = ghost.animate(
                    [
                      { transform: 'translate3d(0, 0, 0) rotate(0deg) scale(1)', opacity: 0.92 },
                      {
                        transform: `translate3d(${dir * 10}px, -18px, 0) rotate(${dir * 20}deg) scale(0.62)`,
                        opacity: 0,
                      },
                    ],
                    {
                      duration: 260,
                      delay: skipMode === 'settle' ? 0 : 50,
                      easing: 'cubic-bezier(0.22, 1, 0.36, 1)',
                      fill: 'forwards',
                    },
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

        if (checkSquare) {
          const kingEl = container.querySelector(`[data-square="${checkSquare}"]`);
          if (kingEl) {
            spawnMoveBurst(container, kingEl, 'check', { delay: skipMode === 'settle' ? 40 : 130 });
            pulseBoardFrame(container, 'check');
          }
        }

        for (const sq of celebrateSquares) {
          const sqEl = container.querySelector(`[data-square="${sq}"]`);
          if (sqEl) {
            sqEl.classList.add('is-celebrate');
            spawnMoveBurst(container, sqEl, 'celebrate', { delay: skipMode === 'settle' ? 30 : 110 });
          }
        }
      }
      prevSnapshot = nextSnapshot;
      prevContext = context;
      skipMode = null;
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
