// Fixed positions used by both the engine tests and `npm run calibrate`.
// `allowed: 'legal'` accepts any legal move; otherwise list move keys as
// `fromto` or `fromtopromotion`. `expectNull` marks a finished position.
export const CALIBRATION_POSITIONS = [
  {
    id: 'start',
    category: '合法与终局',
    fen: 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1',
    allowed: 'legal',
  },
  {
    id: 'checkmate',
    category: '合法与终局',
    fen: '7k/6Q1/6K1/8/8/8/8/8 b - - 0 1',
    expectNull: true,
  },
  {
    id: 'stalemate',
    category: '合法与终局',
    fen: '7k/5Q2/6K1/8/8/8/8/8 b - - 0 1',
    expectNull: true,
  },
  {
    id: 'mate-in-one',
    category: '一步将死',
    fen: '6k1/5ppp/8/8/8/8/8/R6K w - - 0 1',
    allowed: ['a1a8'],
  },
  {
    id: 'no-hang',
    category: '不直接送子',
    fen: '3r3k/8/8/8/8/8/7P/3Q3K w - - 0 1',
    allowed: ['d1d8'],
  },
  {
    id: 'free-material',
    category: '免费子力',
    fen: '3r3k/8/8/8/8/8/7P/3Q3K w - - 0 1',
    allowed: ['d1d8'],
    levels: [2, 3],
  },
  {
    id: 'check-response',
    category: '王安全',
    fen: '4r2k/8/8/8/8/8/8/4K3 w - - 0 1',
    allowed: 'legal',
  },
  {
    id: 'promotion-capture',
    category: '特殊走法',
    fen: '3q3k/4P3/8/8/8/8/8/K7 w - - 0 1',
    allowed: ['e7d8q'],
  },
  {
    id: 'castling-legal',
    category: '特殊走法',
    fen: 'r3k2r/8/8/8/8/8/8/R3K2R w KQkq - 0 1',
    allowed: 'legal',
  },
  {
    id: 'mate-in-two',
    category: '强制将杀',
    fen: '8/8/8/8/8/8/1Q4K1/3k4 w - - 0 1',
    allowed: ['g2f3'],
    levels: [3],
  },
];

export const moveKey = (move) => (move ? `${move.from}${move.to}${move.promotion || ''}` : null);

// Positions used to check the review profile completes a trustworthy depth.
export const REVIEW_POSITIONS = [
  {
    id: 'review-hanging-queen-before',
    fen: 'r1bqkbnr/pppp1ppp/2n5/4p2Q/4P3/8/PPPP1PPP/RNB1KBNR w KQkq - 2 3',
    minDepth: 2,
  },
  {
    id: 'review-hanging-queen-after',
    fen: 'r1bqkbnr/pppp1Qpp/2n5/4p3/4P3/8/PPPP1PPP/RNB1KBNR b KQkq - 0 3',
    minDepth: 2,
  },
  {
    id: 'review-mate-in-one',
    fen: '6k1/5ppp/8/8/8/8/8/R6K w - - 0 1',
    minDepth: 1,
  },
];

// Three-tier engine review fixtures verified against Stockfish 19 lite-single.
export const REVIEW_GRADE_FIXTURES = [
  {
    id: 'grade-good-scotch',
    expectedGrade: 'good',
    playerColor: 'w',
    moves: [
      { from: 'e2', to: 'e4' },
      { from: 'e7', to: 'e5' },
      { from: 'g1', to: 'f3' },
      { from: 'b8', to: 'c6' },
      { from: 'd2', to: 'd4' },
      { from: 'e5', to: 'd4' },
      { from: 'f3', to: 'd4' },
    ],
  },
  {
    id: 'grade-inaccuracy-b4',
    expectedGrade: 'inaccuracy',
    playerColor: 'w',
    fen: 'r1bqkbnr/pppp1ppp/2n5/4p3/4P3/5N2/PPPP1PPP/RNBQKB1R w KQkq - 2 3',
    moves: [{ from: 'b2', to: 'b4' }],
  },
  {
    id: 'grade-blunder-qf7',
    expectedGrade: 'blunder',
    playerColor: 'w',
    moves: [
      { from: 'e2', to: 'e4' },
      { from: 'e7', to: 'e5' },
      { from: 'd1', to: 'h5' },
      { from: 'b8', to: 'c6' },
      { from: 'h5', to: 'f7' },
    ],
  },
];
