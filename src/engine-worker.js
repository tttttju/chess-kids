// Practice engine worker. It only computes candidate moves from a FEN; the main
// thread validates every returned move with the rules module before playing it.
import { chooseMove, LEVELS } from './engine-search.js';

self.addEventListener('message', (event) => {
  const { id, fen, level } = event.data || {};
  try {
    const move = chooseMove(fen, LEVELS[level] || LEVELS[1]);
    self.postMessage({ id, move });
  } catch (error) {
    self.postMessage({ id, error: error?.message || String(error) });
  }
});
