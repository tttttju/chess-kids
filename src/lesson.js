// Teaching logic shared by every lesson: goal checks, the solver behind clues and
// demonstrations, move attempts and replay of saved moves. It holds no UI state.
import { DiagramBoard } from './diagram.js';
import { RulesGame, pieceValue } from './rules.js';
import { lessons, pieces } from './courses.js';
import { text } from './text.js';

export function createBoard(course, phase) {
  const setup = course[phase];
  return course.mode === 'legal' ? new RulesGame(setup.fen) : new DiagramBoard(setup.board);
}

// Which phase a goal belongs to; tolerant of ad-hoc course objects in tests.
const setupFor = (course, goal) => (course.practice?.goal === goal ? course.practice : course.check);

// `board` is the position after `move` was played; `context.inCheckBefore` records
// whether the mover was in check before the move (capture-checker goals).
// Whether black can win material on a square (attacked and either undefended or
// only defended by a costlier piece). Used to reject "protect the knight" moves
// whose protector is itself taken at once, such as Rc1 walking into Bxc1 next to
// the defended knight.
function losesPiece(board, square) {
  const attackers = board.game.attackers(square, 'b');
  if (!attackers.length) return false;
  const defenders = board.game.attackers(square, 'w');
  if (!defenders.length) return true;
  const cheapest = Math.min(...attackers.map((from) => pieceValue(board.game.get(from))));
  return cheapest < pieceValue(board.game.get(square));
}

export function goalMet(goal, board, move, context = {}) {
  if (!move) return false;
  const flags = move.flags || '';
  switch (goal.type) {
    case 'reach':
      return move.to === goal.square && (!goal.piece || move.piece === goal.piece);
    case 'capture':
      return Boolean(move.captured) && (!goal.square || move.to === goal.square);
    case 'escape-check':
      return true; // Only legal moves are played, and the lesson starts in check.
    case 'safe-capture':
      return Boolean(move.captured) && Boolean(board.game) && !board.game.isAttacked(move.to, board.turn);
    case 'capture-checker':
      // In check, every legal capture removes the checking piece: contact checks
      // cannot be blocked and the line to a line-piece checker is empty.
      return Boolean(move.captured) && Boolean(context.inCheckBefore);
    case 'defend': {
      if (!board.game) return false;
      const at = move.from === goal.square ? move.to : goal.square;
      const occupant = board.pieceAt(at);
      if (!occupant || occupant.color !== 'w') return false;
      // Being attacked is fine as long as a white piece can take back at once,
      // and that protector must not itself be left hanging.
      if (!board.game.isAttacked(at, board.turn)) return true;
      const defenders = board.game.attackers(at, 'w');
      if (!defenders.length) return false;
      return defenders.every((square) => !losesPiece(board, square));
    }
    case 'checkmate':
      return board.status?.result === 'checkmate';
    case 'draw':
      return board.status?.result === goal.result;
    case 'promote':
      return Boolean(move.promotion) && (!goal.piece || move.promotion === goal.piece);
    case 'castle':
      return /[kq]/.test(flags);
    case 'en-passant':
      return flags.includes('e');
    case 'claim-draw':
      return false; // Completed from the panel once the claim is available.
    default:
      throw new Error(`未知的目标类型：${goal.type}`);
  }
}

// Claim-type goals finish through the panel button: true once the position allows it.
export function claimReady(goal, board) {
  const status = board.status;
  if (!status) return false;
  return goal.kind === 'fifty' ? status.canClaimFiftyMoves : status.canClaimThreefold;
}

const play = (board, move) => board.move(move.from, move.to, move.promotion);

// Shortest move sequence that reaches the goal, or null. Scripted lessons solve
// along their own script (child moves only); other legal lessons are one move.
export function solve(course, board, goal) {
  const setup = setupFor(course, goal);
  if (course.mode === 'legal') {
    const script = setup?.script;
    if (script && !script.some((step) => step.free)) {
      const probe = new RulesGame(setup.fen);
      const path = [];
      for (const step of script) {
        const wasCheck = Boolean(probe.inCheck);
        const child = probe.move(step.move.from, step.move.to);
        if (!child) return null;
        path.push(child);
        if (
          goal.type === 'claim-draw'
            ? claimReady(goal, probe)
            : goalMet(goal, probe, child, { inCheckBefore: wasCheck })
        )
          return path;
        if (!probe.move(step.reply.from, step.reply.to)) return null;
      }
      if (goal.type === 'claim-draw' && claimReady(goal, probe)) return path;
      // 脚本只负责铺垫；脚本结束后在合法着法中寻找达成目标的最后一步。
      for (const candidate of probe.allMoves()) {
        const next = probe.clone();
        const wasCheck = Boolean(next.inCheck);
        const played = play(next, candidate);
        if (goalMet(goal, next, played, { inCheckBefore: wasCheck })) return [...path, played];
      }
      return null;
    }
    for (const candidate of board.allMoves()) {
      const next = board.clone();
      const wasCheck = Boolean(next.inCheck);
      const played = play(next, candidate);
      if (
        goal.type === 'claim-draw' ? claimReady(goal, next) : goalMet(goal, next, played, { inCheckBefore: wasCheck })
      )
        return [played];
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

// Why a failed legal-mode move was rejected, for one-line explanations: castling
// restrictions and the single-move window of an en-passant capture.
function blockedReason(board, setup, from, to) {
  const piece = board.pieceAt(from);
  if (!piece) return null;
  if (piece.type === 'k' && piece.color === 'w' && from === 'e1' && (to === 'g1' || to === 'c1')) {
    const status = board.castleStatus('w', to === 'g1' ? 'k' : 'q');
    if (!status.ok) return status.reason;
  }
  const epTarget = setup?.fen?.split(' ')[3];
  if (
    setup?.goal?.type === 'en-passant' &&
    piece.type === 'p' &&
    epTarget &&
    epTarget !== '-' &&
    to === epTarget &&
    board.epSquare !== epTarget
  )
    return 'epExpired';
  return null;
}

// Deterministic reply for free script steps: the first legal move of the side to move.
function autoReply(board) {
  const [first] = board.allMoves();
  return first ? board.move(first.from, first.to) : null;
}

// Result status: illegal | limit (legal for the piece but the goal becomes impossible)
// | not-goal (legal lesson move that misses the goal) | moved | solved | stalemate.
// Scripted lessons also return `reply`, the scripted answer played after the move.
export function attempt(course, board, goal, from, to, promotion) {
  const setup = setupFor(course, goal);
  const script = course.mode === 'legal' ? setup?.script : undefined;
  const trial = board.clone();
  const inCheckBefore = Boolean(trial.inCheck);
  const played = trial.move(from, to, promotion);
  if (!played) {
    if (course.mode === 'legal' && promotion === undefined) {
      const promotions = board
        .legalMoves(from)
        .filter((move) => move.to === to && move.promotion)
        .map((move) => move.promotion);
      if (promotions.length) return { status: 'choose-promotion', promotions };
    }
    if (course.mode === 'legal') {
      const reason = blockedReason(board, setup, from, to);
      if (reason) return { status: reason === 'epExpired' ? 'limit' : 'illegal', reason };
    }
    return { status: 'illegal' };
  }
  if (goalMet(goal, trial, played, { inCheckBefore })) {
    play(board, played);
    return { status: 'solved', move: played };
  }
  if (course.mode === 'legal' && goal.type === 'checkmate' && trial.status?.result === 'stalemate')
    return { status: 'stalemate' };
  if (script) {
    const step = script[Math.floor(board.game.history().length / 2)];
    if (!step || (!step.free && (step.move.from !== from || step.move.to !== to))) {
      return { status: 'not-goal', reason: 'scriptLimit' };
    }
    play(board, played);
    const reply = step.free ? autoReply(board) : board.move(step.reply.from, step.reply.to);
    if (!reply) throw new Error(`演练回应不合法：${step.reply.from}${step.reply.to}`);
    return { status: 'moved', move: played, reply };
  }
  if (course.mode === 'legal') {
    if (goal.type === 'claim-draw' && claimReady(goal, trial)) {
      play(board, played);
      return { status: 'moved', move: played };
    }
    return { status: 'not-goal' };
  }
  if (!solve(course, trial, goal)) return { status: 'limit' };
  play(board, played);
  return { status: 'moved', move: played };
}

export function errorMessage(course, board, from, result) {
  const status = typeof result === 'string' ? result : result?.status;
  const reason = typeof result === 'string' ? null : result?.reason;
  if (reason) return text.feedback[reason] || text.feedback.lessonLimit;
  if (status === 'limit') return text.feedback.lessonLimit;
  if (status === 'not-goal') return text.feedback.legalNotGoal;
  if (status === 'stalemate') return text.feedback.stalemate;
  if (course.mode === 'legal') return course.illegal || text.feedback.illegal;
  return pieces[board.pieceAt(from)?.type]?.error || text.feedback.illegal;
}

// Rebuild the board from saved moves; throws when the record does not fit the lesson.
export function replay(course, phase, moves) {
  const setup = course[phase];
  const goal = setup.goal;
  if (!Array.isArray(moves)) throw new Error('Invalid lesson record');
  if (course.mode === 'legal') {
    const script = setup.script;
    if (!script) {
      if (moves.length > 1) throw new Error('Invalid lesson record');
      const context = { inCheckBefore: new RulesGame(setup.fen).inCheck };
      const board = RulesGame.restore({ version: 1, initialFen: setup.fen, moves });
      const last = board.game.history({ verbose: true }).at(-1);
      const met = last && (goal.type === 'claim-draw' ? claimReady(goal, board) : goalMet(goal, board, last, context));
      if (last && !met) throw new Error('Invalid lesson record');
      return { board, solved: Boolean(last) };
    }
    // Scripted lessons store both sides' moves in play order: child, reply, child, reply.
    const board = new RulesGame(setup.fen);
    let solved = false;
    for (let index = 0; index < moves.length; index++) {
      if (solved) throw new Error('Moves after completion');
      const step = script[Math.floor(index / 2)];
      const move = moves[index];
      if (!move?.from || !move.to || (index % 2 === 1 && !step)) throw new Error('Invalid lesson record');
      const wasCheck = Boolean(board.inCheck);
      const played = board.move(move.from, move.to, move.promotion);
      if (!played) throw new Error('Invalid lesson move');
      if (index % 2 === 0) {
        if (step && !step.free && (step.move.from !== move.from || step.move.to !== move.to))
          throw new Error('Invalid lesson record');
        const met =
          goal.type === 'claim-draw'
            ? claimReady(goal, board)
            : goalMet(goal, board, played, { inCheckBefore: wasCheck });
        if (met) solved = true;
        else if (!step) throw new Error('Invalid lesson record');
      } else if (!step.free && (step.reply.from !== move.from || step.reply.to !== move.to)) {
        throw new Error('Invalid lesson record');
      }
    }
    if (!solved && goal.type === 'claim-draw' && claimReady(goal, board)) solved = true;
    return { board, solved };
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
  return [...new Set(board.allMoves().map((item) => item.from))];
}

// Destination squares from `from` that still lead to the goal.
export function clueSquares(course, board, goal, from) {
  const setup = setupFor(course, goal);
  const script = course.mode === 'legal' ? setup?.script : undefined;
  if (script) {
    const step = script[Math.floor(board.game.history().length / 2)];
    if (!step || step.free || step.move.from !== from) return [];
    return [step.move.to];
  }
  const squares = [];
  for (const candidate of board.legalMoves(from)) {
    if (squares.includes(candidate.to)) continue;
    const next = board.clone();
    const wasCheck = Boolean(next.inCheck);
    const played = play(next, candidate);
    const met =
      goalMet(goal, next, played, { inCheckBefore: wasCheck }) ||
      (course.mode !== 'legal' && solve(course, next, goal));
    if (met) squares.push(candidate.to);
  }
  return squares;
}

export function demonstration(course, board, goal) {
  const path = solve(course, board, goal);
  if (!path) return text.demo.none;
  if (course.mode === 'legal' && path.length === 1 && goal.type !== 'claim-draw') {
    return text.demo.legal(pieces[path[0].piece].name, path[0].from, path[0].to);
  }
  const route = text.demo.path([path[0].from, ...path.map((step) => step.to)]);
  return goal.type === 'claim-draw' ? route + text.demo.claim : route;
}

export function nextLesson(id) {
  const index = lessons.findIndex((item) => item.id === id);
  return index >= 0 ? (lessons[index + 1] ?? null) : null;
}
