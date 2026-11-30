// Keep navigation inside the board, with ranks increasing upwards. A flipped board
// (Black's view) reverses both axes so arrow keys still match what the learner sees.
export function adjacentSquare(square, key, flipped = false) {
  if (!/^[a-h][1-8]$/.test(square)) return null;
  const directions = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, 1], ArrowDown: [0, -1] };
  const direction = directions[key];
  if (!direction) return null;
  const step = flipped ? [-direction[0], -direction[1]] : direction;
  const file = square.charCodeAt(0) + step[0];
  const rank = Number(square[1]) + step[1];
  if (file < 97 || file > 104 || rank < 1 || rank > 8) return null;
  return String.fromCharCode(file) + rank;
}
