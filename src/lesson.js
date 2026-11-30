// Teaching logic shared by every lesson: goal checks, the solver behind clues and
// demonstrations, move attempts and replay of saved moves. It holds no UI state.
import { DiagramBoard } from './diagram.js';
import { RulesGame } from './rules.js';
import { lessons, pieces } from './courses.js';
import { text } from './text.js';

export function createBoard(course, phase) {
  const setup = course[phase];
  return course.mode === 'legal' ? new RulesGame(setup.fen) : new DiagramBoard(setup.board);
}

// `board` is the position after `move` was played.
export function goalMet(goal, board, move) {
  if (!move) return false;
  const flags = move.flags || '';
  switch (goal.type) {
    case 'reach': return move.to === goal.square && (!goal.piece || move.piece === goal.piece);
    case 'capture': return Boolean(move.captured) && (!goal.square || move.to === goal.square);
    case 'escape-check': return true; // Only legal moves are played, and the lesson starts in check.
    case 'safe-capture':
      return Boolean(move.captured) && Boolean(board.game) && !board.game.isAttacked(move.to, board.turn);
    case 'checkmate': return board.status?.result === 'checkmate';
    case 'promote': return Boolean(move.promotion) && (!goal.piece || move.promotion === goal.piece);
    case 'castle': return /[kq]/.test(flags);
    case 'en-passant': return flags.includes('e');
    default: throw new Error(`未知的目标类型：${goal.type}`);
  }
}

const play = (board, move) => board.move(move.from, move.to, move.promotion);

// Shortest move sequence that reaches the goal, or null. Legal lessons are one move.
export function solve(course, board, goal) {
  if (course.mode === 'legal') {
    for (const candidate of board.allMoves()) {
      const next = board.clone();
      const played = play(next, candidate);
      if (goalMet(goal, next, played)) return [played];
    }
    return null;
  }
  let frontier = [{ board, path: [] }];
  const seen = new Set([board.key]);
  while (frontier.length) {
    const following = [];
    for (const { board: current, path } of frontier) {
      for (const candidate of current.allMoves()) {
        const next = current.clone();
        const played = play(next, candidate);
        if (goalMet(goal, next, played)) return [...path, played];
        const key = next.key;
        if (seen.has(key)) continue;
        seen.add(key);
        following.push({ board: next, path: [...path, played] });
      }
    }
    frontier = following;
  }
  return null;
}

// Result status: illegal | limit (legal for the piece but the goal becomes impossible)
// | not-goal (legal lesson move that misses the goal) | moved | solved.
export function attempt(course, board, goal, from, to, promotion) {
  const trial = board.clone();
  const played = trial.move(from, to, promotion);
  if (!played) {
    if (course.mode === 'legal' && promotion === undefined) {
      const promotions = board.legalMoves(from).filter(move => move.to === to && move.promotion).map(move => move.promotion);
      if (promotions.length) return { status: 'choose-promotion', promotions };
    }
    return { status: 'illegal' };
  }
  if (goalMet(goal, trial, played)) { play(board, played); return { status: 'solved', move: played }; }
  if (course.mode === 'legal') {
    if (goal.type === 'checkmate' && trial.status?.result === 'stalemate') return { status: 'stalemate' };
    return { status: 'not-goal' };
  }
  if (!solve(course, trial, goal)) return { status: 'limit' };
  play(board, played);
  return { status: 'moved', move: played };
}

export function errorMessage(course, board, from, status) {
  if (status === 'limit') return text.feedback.lessonLimit;
  if (status === 'not-goal') return text.feedback.legalNotGoal;
  if (status === 'stalemate') return text.feedback.stalemate;
  if (course.mode === 'legal') return course.illegal || text.feedback.illegal;
  return pieces[board.pieceAt(from)?.type]?.error || text.feedback.illegal;
}

// Rebuild the board from saved moves; throws when the record does not fit the lesson.
export function replay(course, phase, moves) {
  const goal = course[phase].goal;
  if (!Array.isArray(moves) || (course.mode === 'legal' && moves.length > 1)) throw new Error('Invalid lesson record');
  if (course.mode === 'legal') {
    const board = RulesGame.restore({ version: 1, initialFen: course[phase].fen, moves });
    const last = board.game.history({ verbose: true }).at(-1);
    if (last && !goalMet(goal, board, last)) throw new Error('Invalid lesson record');
    return { board, solved: Boolean(last) };
  }
  const board = createBoard(course, phase);
  let solved = false;
  for (const step of moves) {
    if (solved) throw new Error('Moves after completion');
    const played = step && board.move(step.from, step.to);
    if (!played) throw new Error('Invalid lesson move');
    solved = goalMet(goal, board, played);
  }
  return { board, solved };
}

export function movableSquares(board) {
  return [...new Set(board.allMoves().map(item => item.from))];
}

// Destination squares from `from` that still lead to the goal.
export function clueSquares(course, board, goal, from) {
  const squares = [];
  for (const candidate of board.legalMoves(from)) {
    if (squares.includes(candidate.to)) continue;
    const next = board.clone();
    const played = play(next, candidate);
    if (goalMet(goal, next, played) || (course.mode !== 'legal' && solve(course, next, goal))) squares.push(candidate.to);
  }
  return squares;
}

export function demonstration(course, board, goal) {
  const path = solve(course, board, goal);
  if (!path) return text.demo.none;
  if (course.mode === 'legal') return text.demo.legal(pieces[path[0].piece].name, path[0].from, path[0].to);
  return text.demo.path([path[0].from, ...path.map(step => step.to)]);
}

export function nextLesson(id) {
  const index = lessons.findIndex(item => item.id === id);
  return index >= 0 ? lessons[index + 1] ?? null : null;
}
