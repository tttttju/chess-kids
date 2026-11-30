// Movement-exercise boards: kings are optional, only white moves, black pieces stay
// put. Moves respect blocking and captures but never king safety, castling or en passant.
// These boards must never be handed to the engine as real game positions.
const FILES = 'abcdefgh';
const SQUARE = /^[a-h][1-8]$/;
const LINES = {
  r: [
    [1, 0],
    [-1, 0],
    [0, 1],
    [0, -1],
  ],
  b: [
    [1, 1],
    [1, -1],
    [-1, 1],
    [-1, -1],
  ],
};
LINES.q = [...LINES.r, ...LINES.b];
const STEPS = {
  k: LINES.q,
  n: [
    [1, 2],
    [2, 1],
    [2, -1],
    [1, -2],
    [-1, -2],
    [-2, -1],
    [-2, 1],
    [-1, 2],
  ],
};

const offset = (square, [dx, dy]) => {
  const file = FILES.indexOf(square[0]) + dx;
  const rank = Number(square[1]) + dy;
  return file >= 0 && file < 8 && rank >= 1 && rank <= 8 ? FILES[file] + rank : null;
};

export const allSquares = [...FILES].flatMap((file) => [...'12345678'].map((rank) => file + rank));

export class DiagramBoard {
  constructor(placement = {}) {
    this.squares = new Map();
    for (const [square, letter] of Object.entries(placement)) {
      if (!SQUARE.test(square) || !/^[kqrbnpKQRBNP]$/.test(letter))
        throw new Error(`无效的示意棋盘：${square}=${letter}`);
      this.squares.set(square, { color: letter === letter.toUpperCase() ? 'w' : 'b', type: letter.toLowerCase() });
    }
  }
  pieceAt(square) {
    return this.squares.get(square) || null;
  }
  get key() {
    return [...this.squares]
      .map(([s, p]) => s + p.color + p.type)
      .sort()
      .join(',');
  }
  clone() {
    const copy = new DiagramBoard();
    copy.squares = new Map(this.squares);
    return copy;
  }
  whiteSquares() {
    return [...this.squares].filter(([, p]) => p.color === 'w').map(([s]) => s);
  }

  legalMoves(square) {
    const piece = this.pieceAt(square);
    if (!piece || piece.color !== 'w') return [];
    const moves = [];
    const add = (to, captured) =>
      moves.push({ from: square, to, piece: piece.type, ...(captured ? { captured } : {}) });
    if (piece.type === 'p') {
      const one = offset(square, [0, 1]);
      if (one && !this.pieceAt(one)) {
        add(one);
        const two = offset(square, [0, 2]);
        if (square[1] === '2' && !this.pieceAt(two)) add(two);
      }
      for (const dx of [-1, 1]) {
        const to = offset(square, [dx, 1]);
        if (to && this.pieceAt(to)?.color === 'b') add(to, this.pieceAt(to).type);
      }
    } else if (LINES[piece.type]) {
      for (const direction of LINES[piece.type]) {
        for (let to = offset(square, direction); to; to = offset(to, direction)) {
          const occupant = this.pieceAt(to);
          if (occupant?.color === 'w') break;
          add(to, occupant?.type);
          if (occupant) break;
        }
      }
    } else {
      for (const step of STEPS[piece.type]) {
        const to = offset(square, step);
        if (to && this.pieceAt(to)?.color !== 'w') add(to, this.pieceAt(to)?.type);
      }
    }
    return moves;
  }
  allMoves() {
    return this.whiteSquares().flatMap((square) => this.legalMoves(square));
  }

  move(from, to) {
    const found = this.legalMoves(from).find((item) => item.to === to);
    if (!found) return null;
    this.squares.set(to, this.squares.get(from));
    this.squares.delete(from);
    return found;
  }
}
