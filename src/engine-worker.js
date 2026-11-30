// Practice engine worker. It computes candidate moves or review analyses from a FEN;
// the main thread validates every returned move with the rules module.
import { analyzePosition, chooseMove, LEVELS, REVIEW_ANALYSIS } from './engine-search.js';

self.addEventListener('message', (event) => {
  const { id, type, fen, level } = event.data || {};
  try {
    if (type === 'analyze') {
      self.postMessage({ id, analysis: analyzePosition(fen, REVIEW_ANALYSIS) });
      return;
    }
    const move = chooseMove(fen, LEVELS[level] || LEVELS[1]);
    self.postMessage({ id, move });
  } catch (error) {
    self.postMessage({ id, error: error?.message || String(error) });
  }
});
