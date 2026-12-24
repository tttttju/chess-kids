// Pure DOM builders for shared Staunton chess pieces and crisp UI icons.
// No chess rules, no game state.

export const SVG_NS = 'http://www.w3.org/2000/svg';
export const PIECE_TYPES = ['p', 'r', 'n', 'b', 'q', 'k'];
export const ICON_NAMES = [
  'star',
  'check',
  'crown',
  'hint',
  'speak',
  'undo',
  'restart',
  'flag',
  'settings',
  'map',
  'list',
  'book',
  'play',
  'copy',
  'help',
  'ribbon',
  'loupe',
  'compass',
  'sun',
  'moon',
];

const PIECE_GRADIENTS = [
  {
    // Four-stop warm ivory: lit top-left, bright face, body, shaded base —
    // reads as turned bone/porcelain instead of a flat sticker.
    id: 'g-day-ivory',
    stops: [
      ['0', '#ffffff'],
      ['.38', '#f8efd9'],
      ['.72', '#e4d2aa'],
      ['1', '#b99d68'],
    ],
  },
  {
    // Four-stop ebony with a crisp top-left reflection so dark pieces keep their
    // sculpted edges on both daylight and evening theater squares.
    id: 'g-day-onyx',
    stops: [
      ['0', '#5e786e'],
      ['.46', '#283b35'],
      ['.8', '#121d1a'],
      ['1', '#09100e'],
    ],
  },
  {
    id: 'g-day-brass',
    stops: [
      ['0', '#f4de9c'],
      ['.55', '#b68a3c'],
      ['1', '#7c5a20'],
    ],
  },
];

// Silhouettes match rules-animation.html so the daylight book and evening
// theater share one sculptural Staunton language.
const PIECE_SHAPES = {
  p: [
    ['path', { d: 'M19.3 21.5C19 26 17 28.5 15.5 32h14c-1.5-3.5-3.5-6-3.8-10.5z' }],
    ['path', { d: 'M16.5 20.4q6-2.2 12 0v2.1q-6-1.6-12 0z' }],
    ['circle', { cx: '22.5', cy: '13.6', r: '5.2' }],
  ],
  r: [
    ['path', { d: 'M15.5 32l1.3-13.5h11.4L29.5 32z' }],
    ['path', { d: 'M12.5 18.5v-9h4.2v3h3.4v-3h4.8v3h3.4v-3h4.2v9z' }],
  ],
  b: [
    ['path', { d: 'M17 32c1.8-2 2.6-3.6 2.8-5.5h5.4c.2 1.9 1 3.5 2.8 5.5z' }],
    [
      'path',
      {
        d: 'M22.5 8.2c4.6 3.6 6.8 7.4 6.8 10.9 0 3.3-2.6 6.1-6.8 6.1s-6.8-2.8-6.8-6.1c0-3.5 2.2-7.3 6.8-10.9z',
      },
    ],
    ['path', { d: 'M16 25h13v2.4H16z' }],
    ['circle', { cx: '22.5', cy: '6.6', r: '1.9' }],
    [
      'path',
      {
        d: 'M24.3 12.8l-3.6 5.4',
        fill: 'none',
        stroke: 'var(--eye)',
        'stroke-width': '1.3',
        'stroke-linecap': 'round',
      },
    ],
  ],
  n: [
    [
      'path',
      {
        d: 'M15 32c.2-6.5 4-9.5 5-13.6-2.4 1.6-4.6 3.6-7.2 3.4-2.2-.2-2.9-2.3-1.8-4.1l6-7.4.9-4.3 3.3 2.7c7 .6 11.3 6.3 11.3 14.3 0 3.6-.9 6.6-1.5 9z',
      },
    ],
    [
      'path',
      {
        d: 'M22.4 11.8c3.8 1.7 6.2 5.7 6.3 11.2',
        fill: 'none',
        stroke: 'var(--eye)',
        'stroke-width': '.9',
        'stroke-linecap': 'round',
        opacity: '.65',
      },
    ],
    ['circle', { cx: '17.5', cy: '13.7', r: '1.1', fill: 'var(--eye)', stroke: 'none' }],
  ],
  q: [
    ['path', { d: 'M11.5 14 16 28h13l4.5-14-5 7-.5-10-3.5 9-2-10-2 10-3.5-9-.5 10z' }],
    ['path', { d: 'M16 28h13l1 4H15z' }],
    ['circle', { cx: '11.5', cy: '12.6', r: '1.8' }],
    ['circle', { cx: '17', cy: '9.6', r: '1.8' }],
    ['circle', { cx: '22.5', cy: '8.6', r: '1.8' }],
    ['circle', { cx: '28', cy: '9.6', r: '1.8' }],
    ['circle', { cx: '33.5', cy: '12.6', r: '1.8' }],
  ],
  k: [
    ['path', { d: 'M21.4 3.5h2.2v2.8h2.8v2.2h-2.8v8h-2.2v-8h-2.8V6.3h2.8z' }],
    [
      'path',
      {
        d: 'M22.5 16.5c3.2-3.6 9.5-2.6 9.5 2.2 0 3.6-2.6 6.2-3 9.3H16c-.4-3.1-3-5.7-3-9.3 0-4.8 6.3-5.8 9.5-2.2z',
      },
    ],
    [
      'path',
      {
        d: 'M22.5 17.5V27',
        fill: 'none',
        stroke: 'var(--eye)',
        'stroke-width': '.9',
        'stroke-linecap': 'round',
        opacity: '.65',
      },
    ],
    ['path', { d: 'M16 28h13l1 4H15z' }],
  ],
};

const ICON_SHAPES = {
  star: [
    [
      'path',
      {
        d: 'M10 2.2l2.15 4.85 5.25.55-3.95 3.55 1.15 5.2L10 13.75 5.4 16.35l1.15-5.2L2.6 7.6l5.25-.55z',
        fill: 'currentColor',
        stroke: 'currentColor',
        'stroke-width': '1.2',
        'stroke-linejoin': 'round',
      },
    ],
  ],
  check: [['path', { d: 'M4.2 10.4l3.9 3.9 7.7-8.4' }]],
  crown: [
    ['path', { d: 'M3.5 14.5L4.5 7l4 3.5L10 5l1.5 5.5L15.5 7l1 7.5z' }],
    ['path', { d: 'M4 16.5h12' }],
  ],
  hint: [
    ['path', { d: 'M10 3.2a4.6 4.6 0 0 0-2.7 8.3c.6.5 1 1.1 1.1 1.8h3.2c.1-.7.5-1.3 1.1-1.8A4.6 4.6 0 0 0 10 3.2z' }],
    ['path', { d: 'M8.4 15.6h3.2M8.9 17.5h2.2' }],
  ],
  speak: [
    ['path', { d: 'M3.5 8.2h3.2l4.1-3.4v10.4l-4.1-3.4H3.5z' }],
    ['path', { d: 'M13.6 7.4a3.6 3.6 0 0 1 0 5.2M15.7 5.4a6.4 6.4 0 0 1 0 9.2' }],
  ],
  undo: [
    ['path', { d: 'M6.8 6.2L3.5 9.2l3.3 3.1' }],
    ['path', { d: 'M4 9.2h7.6a4.4 4.4 0 1 1 0 8.8H9.2' }],
  ],
  restart: [
    ['path', { d: 'M15.5 6.5A6.2 6.2 0 1 0 16 12' }],
    ['path', { d: 'M16 3.4v3.4h-3.4' }],
  ],
  flag: [
    ['path', { d: 'M5 17.2V3.2' }],
    ['path', { d: 'M5 3.6h9.5l-2 3.2 2 3.2H5' }],
  ],
  settings: [
    ['circle', { cx: '10', cy: '10', r: '2.6' }],
    [
      'path',
      {
        d: 'M10 3v1.8M10 15.2V17M3 10h1.8M15.2 10H17M5.1 5.1l1.3 1.3M13.6 13.6l1.3 1.3M14.9 5.1l-1.3 1.3M6.4 13.6l-1.3 1.3',
      },
    ],
  ],
  map: [
    ['path', { d: 'M3.2 4.8l4.5-1.5 4.6 1.7 4.5-1.5v11.7l-4.5 1.5-4.6-1.7-4.5 1.5z' }],
    ['path', { d: 'M7.7 3.3V15M12.3 5v11.7' }],
  ],
  list: [
    ['path', { d: 'M7 5.5h9.5M7 10h9.5M7 14.5h9.5' }],
    ['circle', { cx: '4', cy: '5.5', r: '1', fill: 'currentColor', stroke: 'none' }],
    ['circle', { cx: '4', cy: '10', r: '1', fill: 'currentColor', stroke: 'none' }],
    ['circle', { cx: '4', cy: '14.5', r: '1', fill: 'currentColor', stroke: 'none' }],
  ],
  book: [
    ['path', { d: 'M3.5 4.5h5.2a2.2 2.2 0 0 1 1.3.5v10.8a2.2 2.2 0 0 0-1.3-.4H3.5z' }],
    ['path', { d: 'M16.5 4.5h-5.2a2.2 2.2 0 0 0-1.3.5v10.8a2.2 2.2 0 0 1 1.3-.4h5.2z' }],
  ],
  play: [
    [
      'path',
      {
        d: 'M6 4.4l9.5 5.6L6 15.6z',
        fill: 'currentColor',
        stroke: 'currentColor',
        'stroke-width': '1.2',
        'stroke-linejoin': 'round',
      },
    ],
  ],
  copy: [
    ['rect', { x: '7', y: '6.5', width: '9', height: '10.5', rx: '1.4' }],
    ['path', { d: 'M5 13.5H4.4A1.4 1.4 0 0 1 3 12.1V4.4A1.4 1.4 0 0 1 4.4 3h6.7a1.4 1.4 0 0 1 1.4 1.4V5' }],
  ],
  help: [
    ['circle', { cx: '10', cy: '10', r: '7' }],
    ['path', { d: 'M8 7.8a2.2 2.2 0 0 1 4.1 1c0 1.4-2.1 1.8-2.1 3' }],
    ['circle', { cx: '10', cy: '14.3', r: '.8', fill: 'currentColor', stroke: 'none' }],
  ],
  ribbon: [
    ['path', { d: 'M10 9.6C7.6 6.8 4.4 6.2 3.6 8.2c-.8 1.9 1.6 3.7 6.4 2.2z' }],
    ['path', { d: 'M10 9.6c2.4-2.8 5.6-3.4 6.4-1.4.8 1.9-1.6 3.7-6.4 2.2z' }],
    ['path', { d: 'M8.9 10.6L6.6 16.4l2.7-1.6 1.5 1.8' }],
    ['path', { d: 'M11.1 10.6l2.3 5.8-2.7-1.6' }],
    ['circle', { cx: '10', cy: '10', r: '1.5', fill: 'currentColor', stroke: 'none' }],
  ],
  loupe: [
    ['circle', { cx: '9', cy: '9', r: '4.6' }],
    ['path', { d: 'M12.4 12.4l4.1 4.1' }],
    ['path', { d: 'M7.2 7.2a2.6 2.6 0 0 1 2.4-.9' }],
  ],
  compass: [
    ['circle', { cx: '10', cy: '10', r: '7' }],
    ['path', { d: 'M13.2 6.8l-1.9 4.5-4.5 1.9 1.9-4.5z' }],
    ['circle', { cx: '10', cy: '10', r: '.9', fill: 'currentColor', stroke: 'none' }],
  ],
  sun: [
    ['circle', { cx: '10', cy: '10', r: '3.6' }],
    [
      'path',
      {
        d: 'M10 2.6v1.9M10 15.5v1.9M2.6 10h1.9M15.5 10h1.9M4.8 4.8l1.35 1.35M13.85 13.85l1.35 1.35M15.2 4.8l-1.35 1.35M6.15 13.85l-1.35 1.35',
      },
    ],
  ],
  moon: [
    [
      'path',
      {
        d: 'M14.8 12.6A5.9 5.9 0 0 1 7.4 5.2a6.2 6.2 0 1 0 7.4 7.4z',
      },
    ],
  ],
};

function svgEl(doc, tag, attrs = {}) {
  const node = doc.createElementNS(SVG_NS, tag);
  for (const [key, value] of Object.entries(attrs)) node.setAttribute(key, String(value));
  return node;
}

/** Build the hidden SVG containing gradients and Staunton piece symbols. */
export function createPieceDefsSvg(doc = document) {
  const svg = svgEl(doc, 'svg', {
    id: 'chess-piece-defs',
    class: 'svg-defs',
    width: '0',
    height: '0',
    'aria-hidden': 'true',
  });
  const defs = svgEl(doc, 'defs');

  for (const grad of PIECE_GRADIENTS) {
    const el = svgEl(doc, 'linearGradient', { id: grad.id, x1: '0', y1: '0', x2: '1', y2: '1' });
    for (const [offset, color] of grad.stops) {
      el.append(svgEl(doc, 'stop', { offset, 'stop-color': color }));
    }
    defs.append(el);
  }

  const base = svgEl(doc, 'g', { id: 'piece-base' });
  base.append(
    svgEl(doc, 'path', { d: 'M15 32h15l1.5 3.6h-18z' }),
    svgEl(doc, 'path', { d: 'M10.5 39.5v-2.5q0-1.4 1.4-1.4h21.2q1.4 0 1.4 1.4v2.5z' }),
  );
  defs.append(base);

  for (const type of PIECE_TYPES) {
    const symbol = svgEl(doc, 'symbol', { id: `piece-${type}`, viewBox: '0 0 45 45' });
    for (const [tag, attrs] of PIECE_SHAPES[type]) {
      symbol.append(svgEl(doc, tag, attrs));
    }
    symbol.append(svgEl(doc, 'use', { href: '#piece-base' }));
    defs.append(symbol);
  }

  svg.append(defs);
  return svg;
}

/** Ensure the shared SVG piece definitions exist once inside the document. */
export function ensurePieceDefs(root = document.body, doc = document) {
  if (!doc || !root) return null;
  const existing = doc.getElementById?.('chess-piece-defs');
  if (existing) return existing;
  const defsSvg = createPieceDefsSvg(doc);
  root.prepend ? root.prepend(defsSvg) : root.append(defsSvg);
  return defsSvg;
}

/** Create a crisp Staunton chess piece <svg> referencing the shared <symbol>. */
export function createPieceSvg(type, tone = 'w', { className = '', doc = document } = {}) {
  if (!PIECE_TYPES.includes(type)) return null;
  const classes = ['piece-svg', `piece-svg-${tone}`, className].filter(Boolean).join(' ');
  const svg = svgEl(doc, 'svg', {
    viewBox: '0 0 45 45',
    class: classes,
    'aria-hidden': 'true',
  });
  svg.append(svgEl(doc, 'use', { href: `#piece-${type}` }));
  return svg;
}

/** Create a crisp 20×20 editorial line SVG icon. */
export function createIconSvg(name, { className = '', doc = document } = {}) {
  const shapes = ICON_SHAPES[name];
  if (!shapes) return null;
  const classes = ['ui-icon', `ui-icon-${name}`, className].filter(Boolean).join(' ');
  const svg = svgEl(doc, 'svg', {
    viewBox: '0 0 20 20',
    class: classes,
    fill: 'none',
    stroke: 'currentColor',
    'stroke-width': '1.65',
    'stroke-linecap': 'round',
    'stroke-linejoin': 'round',
    'aria-hidden': 'true',
  });
  for (const [tag, attrs] of shapes) {
    svg.append(svgEl(doc, tag, attrs));
  }
  return svg;
}
