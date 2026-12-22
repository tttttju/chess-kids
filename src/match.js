// Online match state. It owns the local view of the game, validates moves with the
// rules module, and reconciles against the relay. It never touches the DOM.
import { RulesGame } from './rules.js';
import { pieces } from './courses.js';
import { text } from './text.js';

const DRAW_RESULTS = {
  stalemate: 'stalemate',
  insufficient_material: 'insufficient',
  seventy_five_moves: 'seventyFive',
  fivefold_repetition: 'fivefold',
  claim: 'claim',
  draw: 'draw',
};
const opponentOf = (color) => (color === 'w' ? 'b' : 'w');
const nameOf = ({ color, type }) => (color === 'w' ? text.white : text.black) + pieces[type].name;
const normalMove = (move) => ({
  from: move.from,
  to: move.to,
  ...(move.promotion ? { promotion: move.promotion } : {}),
});
const validMoveShape = (move) => Boolean(move) && /^[a-h][1-8]$/.test(move.from) && /^[a-h][1-8]$/.test(move.to);

export class OnlineMatch {
  constructor({ connection, color, room = '', onChange = () => {} }) {
    this.connection = connection;
    this.color = color;
    this.room = room;
    this.onChange = onChange;
    this.game = new RulesGame();
    this.moves = [];
    this.selected = null;
    this.lastMoveFacts = null;
    this.status = 'waiting';
    this.result = null;
    this.feedback = text.online.feedback.waiting;
    this.pendingRestart = false;
    this.incomingRestart = false;
    this.pendingDraw = false;
    this.syncing = false;
    this.localClosed = false;
    if (connection) {
      connection.onMessage = (message) => this.receive(message);
      connection.onClose = () => this.#offline();
      connection.onError = () => {
        if (this.status === 'offline') return;
        this.feedback = text.online.feedback.connectionClosed;
        this.onChange();
      };
    }
  }

  get board() {
    return this.game;
  }
  get opponentColor() {
    return opponentOf(this.color);
  }
  // The opponent's most recent move, for the board mark that stays up while the
  // learner decides. Derived from the move list, so a resynchronised game rebuilds
  // it correctly and a restart (empty list) clears it.
  get lastOpponentMove() {
    const opponentMovesOdd = this.color === 'w';
    for (let index = this.moves.length - 1; index >= 0; index--) {
      if ((index % 2 === 1) === opponentMovesOdd) {
        return { from: this.moves[index].from, to: this.moves[index].to };
      }
    }
    return null;
  }
  get playerTurn() {
    return this.status === 'playing' && this.game.turn === this.color;
  }
  get claimable() {
    if (this.status !== 'playing' || this.game.turn !== this.color) return false;
    return this.#positionClaimable();
  }
  // Verifying the opponent's claim must not depend on whose turn it is locally.
  #positionClaimable() {
    return this.game.status.canClaimThreefold || this.game.status.canClaimFiftyMoves;
  }
  get guideSquares() {
    if (!this.playerTurn || !this.selected) return [];
    return [...new Set(this.game.legalMoves(this.selected).map((move) => move.to))];
  }
  get resultText() {
    if (!this.result) return '';
    const { winner, reason } = this.result;
    if (reason === 'resign') {
      return winner === this.color ? text.online.result.opponentResigned : text.online.result.resigned;
    }
    if (winner === null) return text.online.result[DRAW_RESULTS[reason]] || text.online.result.draw;
    return winner === this.color ? text.online.result.win : text.online.result.lose;
  }
  get statusText() {
    if (this.status === 'waiting') return this.feedback || text.online.feedback.waiting;
    if (this.status === 'offline') return this.feedback || text.online.disconnected;
    if (this.status === 'ended') return this.resultText;
    return this.playerTurn ? text.online.turnYou : text.online.turnOpponent;
  }

  start() {
    this.status = 'playing';
    this.feedback = '';
    this.onChange();
    return this;
  }

  receive(message) {
    if (!message || message.v !== 1) return;
    switch (message.type) {
      case 'start':
        if (this.status === 'waiting') {
          this.status = 'playing';
          this.feedback = text.online.feedback.ready;
        }
        break;
      case 'move':
        this.#receiveMove(message);
        break;
      case 'state':
        this.#receiveState(message);
        break;
      case 'sync-request':
        if (this.color === 'w' && this.status === 'playing') this.#sendState();
        break;
      case 'restart-request':
        if (this.status !== 'playing' && this.status !== 'ended') return;
        this.incomingRestart = true;
        this.feedback = text.online.feedback.restartIncoming;
        break;
      case 'restart':
        if (this.status !== 'playing' && this.status !== 'ended') return;
        this.#receiveRestart(message);
        break;
      case 'resign':
        this.#receiveResign(message);
        break;
      case 'draw':
        this.#receiveDraw(message);
        break;
      case 'peer-offline':
        this.#offline();
        return;
      case 'error':
        this.#receiveError(message);
        break;
      default:
        return;
    }
    this.onChange();
  }

  tap(square, promotion) {
    if (this.status !== 'playing') {
      this.feedback =
        this.status === 'waiting'
          ? text.online.feedback.waiting
          : this.status === 'ended'
            ? this.resultText
            : text.online.feedback.connectionClosed;
      return { status: this.status };
    }
    if (this.game.turn !== this.color) {
      this.feedback = text.online.feedback.notYourTurn;
      return { status: 'wait' };
    }
    const piece = this.game.pieceAt(square);
    if (piece?.color === this.color) {
      if (!this.game.legalMoves(square).length) {
        this.selected = null;
        this.feedback = text.online.feedback.cannotMove(pieces[piece.type].name);
        return { status: 'idle' };
      }
      this.selected = square;
      this.feedback = text.online.feedback.selectPiece(nameOf(piece));
      return { status: 'select', square };
    }
    if (!this.selected) {
      this.feedback = text.online.feedback.pickPiece;
      return { status: 'idle' };
    }
    return this.#move(this.selected, square, promotion);
  }

  claimDraw() {
    if (!this.claimable) {
      this.feedback = text.online.feedback.drawNotClaimable;
      this.onChange();
      return false;
    }
    this.result = { winner: null, reason: 'claim' };
    this.status = 'ended';
    this.feedback = this.resultText;
    this.connection?.send({ type: 'draw' });
    this.onChange();
    return true;
  }

  resign() {
    if (this.status !== 'playing') return false;
    this.result = { winner: this.opponentColor, reason: 'resign' };
    this.status = 'ended';
    this.feedback = this.resultText;
    this.connection?.send({ type: 'resign' });
    this.onChange();
    return true;
  }

  requestRestart() {
    if (this.status !== 'playing' && this.status !== 'ended') return false;
    this.pendingRestart = true;
    this.feedback = text.online.feedback.restartRequested;
    this.connection?.send({ type: 'restart-request' });
    this.onChange();
    return true;
  }

  answerRestart(accepted) {
    if (!this.incomingRestart) return false;
    this.incomingRestart = false;
    this.connection?.send({ type: 'restart-answer', accepted });
    if (!accepted) this.feedback = '';
    this.onChange();
    return true;
  }

  close() {
    this.localClosed = true;
    this.connection?.close();
    this.status = 'offline';
    this.selected = null;
    this.feedback = '';
    this.onChange();
  }

  #move(from, to, promotion) {
    const trial = this.game.clone();
    const played = trial.move(from, to, promotion);
    if (!played) {
      if (promotion === undefined) {
        const promotions = this.game
          .legalMoves(from)
          .filter((move) => move.to === to && move.promotion)
          .map((move) => move.promotion);
        if (promotions.length) return { status: 'choose-promotion', promotions };
      }
      this.feedback = text.online.feedback.illegal;
      return { status: 'illegal' };
    }
    this.game.move(from, to, promotion);
    const move = normalMove({ from: played.from, to: played.to, promotion: played.promotion });
    this.moves.push(move);
    const sent = this.connection?.send({ type: 'move', ply: this.moves.length - 1, move });
    if (!sent) {
      // Never keep a local move that the opponent could not receive.
      this.game.undo();
      this.moves.pop();
      this.selected = null;
      this.status = 'offline';
      this.feedback = text.online.feedback.connectionClosed;
      return { status: 'offline' };
    }
    this.selected = null;
    this.feedback = '';
    // Transient facts for the sound cue of the latest played move (either side).
    this.lastMoveFacts = {
      captured: Boolean(played.captured),
      castle: /[kq]/.test(played.flags || ''),
      promotion: Boolean(played.promotion),
      check: /[+#]/.test(played.san || ''),
    };
    this.#checkEnd();
    return { status: this.status === 'ended' ? 'ended' : 'moved' };
  }

  #checkEnd() {
    const status = this.game.status;
    if (status.result === 'checkmate') {
      this.result = { winner: opponentOf(this.game.turn), reason: 'checkmate' };
      this.status = 'ended';
    } else if (status.result) {
      this.result = { winner: null, reason: status.result };
      this.status = 'ended';
    }
    if (this.status === 'ended') this.feedback = this.resultText;
  }

  #reset() {
    this.game = new RulesGame();
    this.moves = [];
    this.selected = null;
    this.lastMoveFacts = null;
    this.result = null;
    this.status = 'playing';
    this.pendingRestart = false;
    this.incomingRestart = false;
    this.pendingDraw = false;
    this.syncing = false;
  }

  #receiveMove(message) {
    if (this.status !== 'playing') return;
    if (message.by !== this.opponentColor || message.by === this.color) {
      this.#requestSync();
      return;
    }
    if (!Number.isInteger(message.ply) || message.ply !== this.moves.length || !validMoveShape(message.move)) {
      this.#requestSync();
      return;
    }
    const played = this.game.move(message.move.from, message.move.to, message.move.promotion);
    if (!played) {
      this.#requestSync();
      return;
    }
    this.moves.push(normalMove(played));
    this.selected = null;
    this.feedback = '';
    this.lastMoveFacts = {
      captured: Boolean(played.captured),
      castle: /[kq]/.test(played.flags || ''),
      promotion: Boolean(played.promotion),
      check: /[+#]/.test(played.san || ''),
    };
    this.syncing = false;
    this.#checkEnd();
  }

  #requestSync() {
    if (this.syncing || !this.connection || this.status !== 'playing') return;
    this.syncing = true;
    this.feedback = text.online.feedback.syncing;
    if (this.color === 'w') this.#sendState();
    else this.connection.send({ type: 'sync-request' });
  }

  #sendState() {
    this.connection?.send({ type: 'state', moves: this.moves.map((move) => ({ ...move })) });
    this.syncing = false;
    this.feedback = '';
  }

  #receiveState(message) {
    if (this.color !== 'b' || this.status !== 'playing' || !Array.isArray(message.moves)) return;
    const replay = new RulesGame();
    const moves = [];
    for (const move of message.moves) {
      if (!validMoveShape(move)) {
        this.#syncFailed();
        return;
      }
      const played = replay.move(move.from, move.to, move.promotion);
      if (!played) {
        this.#syncFailed();
        return;
      }
      moves.push(normalMove(played));
    }
    this.game = replay;
    this.moves = moves;
    this.selected = null;
    this.syncing = false;
    this.status = 'playing';
    this.feedback = '';
    this.#checkEnd();
    if (this.pendingDraw) {
      this.pendingDraw = false;
      if (this.#positionClaimable()) {
        this.result = { winner: null, reason: 'claim' };
        this.status = 'ended';
        this.feedback = this.resultText;
      } else {
        this.#syncFailed();
      }
    }
  }

  #syncFailed() {
    this.syncing = false;
    this.status = 'offline';
    this.feedback = text.online.feedback.syncFailed;
  }

  #receiveRestart(message) {
    if (message.accepted) {
      this.#reset();
      this.feedback = text.online.feedback.restarted;
    } else {
      this.pendingRestart = false;
      this.feedback = text.online.feedback.restartDeclined;
    }
  }

  #receiveResign(message) {
    if (this.status !== 'playing' || !['w', 'b'].includes(message.by)) return;
    this.result = { winner: message.by === this.color ? this.opponentColor : this.color, reason: 'resign' };
    this.status = 'ended';
    this.feedback = this.resultText;
  }

  #receiveDraw(message) {
    if (this.status !== 'playing' || message.by !== this.opponentColor) return;
    if (this.#positionClaimable()) {
      this.result = { winner: null, reason: 'claim' };
      this.status = 'ended';
      this.feedback = this.resultText;
    } else {
      this.pendingDraw = true;
      this.#requestSync();
    }
  }

  #receiveError(message) {
    this.feedback = text.online.errors[message.code] || text.online.errors['invalid-message'];
    if (message.code === 'bad-ply') this.#requestSync();
    if (message.code === 'room-expired' || message.code === 'not-in-room') this.status = 'offline';
  }

  #offline() {
    if (this.status === 'offline') return;
    this.status = 'offline';
    this.selected = null;
    this.syncing = false;
    this.feedback = this.localClosed ? '' : text.online.feedback.peerOffline;
    this.onChange();
  }
}
