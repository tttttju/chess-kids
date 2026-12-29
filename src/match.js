// Online match state. It owns the local view of the game, validates moves with the
// rules module, handles disconnect-grace reconnection, friendly draw/undo/rematch
// requests, post-game highlights/review facts, and reconciles against the relay.
// It never touches the DOM.
import { RulesGame } from './rules.js';
import { pieces } from './courses.js';
import { text } from './text.js';
import { reviewFacts, gameHighlights } from './review.js';

const DRAW_RESULTS = {
  stalemate: 'stalemate',
  insufficient_material: 'insufficient',
  seventy_five_moves: 'seventyFive',
  fivefold_repetition: 'fivefold',
  claim: 'claim',
  agreed: 'agreed',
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
  constructor({
    connection,
    color,
    room = '',
    token = '',
    moves = null,
    started = false,
    onChange = () => {},
    onDisconnect = null,
  }) {
    this.connection = null;
    this.color = color;
    this.room = room;
    this.token = token;
    this.onChange = onChange;
    this.onDisconnect = onDisconnect;
    this.game = new RulesGame();
    this.moves = [];
    this.selected = null;
    this.lastMoveFacts = null;
    this.lastEvent = null;
    this.status = 'waiting';
    this.result = null;
    this.feedback = text.online.feedback.waiting;
    this.pendingRestart = false;
    this.pendingRestartSwap = false;
    this.incomingRestart = false;
    this.incomingRestartSwap = false;
    this.pendingDrawOffer = false;
    this.incomingDrawOffer = false;
    this.pendingUndo = false;
    this.incomingUndo = false;
    this.pendingDraw = false;
    this.syncing = false;
    this.localClosed = false;
    this.localReconnecting = false;
    this.peerReconnecting = false;
    this.highlights = [];
    this.review = [];

    if (Array.isArray(moves) && moves.length) {
      for (const move of moves) {
        if (!validMoveShape(move)) break;
        const played = this.game.move(move.from, move.to, move.promotion);
        if (!played) break;
        this.moves.push(normalMove(played));
      }
    }
    if (started) {
      this.status = 'playing';
      this.feedback = '';
      this.#checkEnd();
    }
    if (connection) this.#bindConnection(connection);
  }

  #bindConnection(connection) {
    this.connection = connection;
    if (!connection) return;
    connection.onMessage = (message) => this.receive(message);
    connection.onClose = () => this.#handleConnectionClose();
    connection.onError = () => {
      if (this.status === 'offline' || this.localReconnecting) return;
      this.feedback = text.online.feedback.connectionClosed;
      this.onChange();
    };
  }

  #handleConnectionClose() {
    if (this.status === 'offline') return;
    if (this.localClosed) {
      this.#offline();
      return;
    }
    if (this.onDisconnect && this.token && (this.status === 'waiting' || this.status === 'playing')) {
      if (!this.localReconnecting) {
        this.localReconnecting = true;
        this.selected = null;
        this.feedback = text.online.feedback.reconnecting;
        this.onChange();
        this.onDisconnect(this);
      }
      return;
    }
    this.#offline();
  }

  get board() {
    return this.game;
  }
  get opponentColor() {
    return opponentOf(this.color);
  }
  get moveNumber() {
    return Math.floor(this.moves.length / 2) + 1;
  }
  get inCheck() {
    return this.status === 'playing' && Boolean(this.game.inCheck);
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
    return (
      this.status === 'playing' && !this.localReconnecting && !this.peerReconnecting && this.game.turn === this.color
    );
  }
  get claimable() {
    if (!this.playerTurn) return false;
    return this.#positionClaimable();
  }
  get canRequestUndo() {
    return (
      this.status === 'playing' &&
      !this.localReconnecting &&
      !this.peerReconnecting &&
      !this.pendingUndo &&
      !this.incomingUndo &&
      this.moves.length > 0 &&
      this.game.turn !== this.color
    );
  }
  get canOfferDraw() {
    return (
      this.status === 'playing' &&
      !this.localReconnecting &&
      !this.peerReconnecting &&
      !this.pendingDrawOffer &&
      !this.incomingDrawOffer &&
      this.moves.length > 0
    );
  }
  get hasIncomingRequest() {
    return this.incomingRestart || this.incomingDrawOffer || this.incomingUndo;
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
    if (this.localReconnecting) return text.online.feedback.reconnecting;
    if (this.status === 'waiting') {
      return this.peerReconnecting
        ? text.online.feedback.peerReconnecting
        : this.feedback || text.online.feedback.waiting;
    }
    if (this.status === 'offline') return this.feedback || text.online.disconnected;
    if (this.status === 'ended') return this.resultText;
    if (this.peerReconnecting) return text.online.feedback.peerReconnecting;
    if (this.game.turn === this.color) {
      return this.inCheck ? text.online.turnYouInCheck : text.online.turnYou;
    }
    return text.online.turnOpponent;
  }

  snapshot() {
    return {
      room: this.room,
      color: this.color,
      token: this.token,
      started: this.status === 'playing',
      moves: this.moves.map((move) => ({ ...move })),
    };
  }

  start() {
    this.status = 'playing';
    this.peerReconnecting = false;
    this.feedback = '';
    this.lastEvent = { kind: 'started' };
    this.onChange();
    return this;
  }

  attachReconnected(connection, message) {
    this.#bindConnection(connection);
    this.localReconnecting = false;
    if (message?.color === 'w' || message?.color === 'b') this.color = message.color;
    const started = Boolean(message?.started);
    const peerConnected = Boolean(message?.peerConnected);

    if (started) {
      if (this.status === 'waiting') this.status = 'playing';
      this.peerReconnecting = !peerConnected;
      if (
        this.color === 'w' &&
        message?.lastMove &&
        Number.isInteger(message.lastMove.ply) &&
        message.lastMove.ply === this.moves.length &&
        message.lastMove.by === 'b' &&
        validMoveShape(message.lastMove.move)
      ) {
        const played = this.game.move(
          message.lastMove.move.from,
          message.lastMove.move.to,
          message.lastMove.move.promotion,
        );
        if (played) {
          this.moves.push(normalMove(played));
          this.#checkEnd();
        }
      }
      if (this.status === 'playing' && peerConnected) {
        if (this.color === 'b' && Number.isInteger(message?.ply) && message.ply !== this.moves.length) {
          this.#requestSync();
        } else if (this.color === 'w' && Number.isInteger(message?.ply) && message.ply !== this.moves.length) {
          this.#sendState();
        }
      }
      this.feedback = this.peerReconnecting ? text.online.feedback.peerReconnecting : text.online.feedback.reconnected;
      this.lastEvent = { kind: 'reconnected' };
    } else {
      this.status = 'waiting';
      this.peerReconnecting = this.color === 'b' && !peerConnected;
      this.feedback = this.peerReconnecting ? text.online.feedback.peerReconnecting : text.online.feedback.waiting;
    }
    this.onChange();
  }

  markOffline(feedback = text.online.feedback.connectionClosed) {
    if (this.status === 'offline') return;
    this.localReconnecting = false;
    this.peerReconnecting = false;
    this.status = 'offline';
    this.selected = null;
    this.syncing = false;
    this.feedback = feedback;
    this.onChange();
  }

  receive(message) {
    if (!message || message.v !== 1) return;
    this.lastEvent = null;
    switch (message.type) {
      case 'start':
        if (this.status === 'waiting') {
          this.status = 'playing';
          this.peerReconnecting = false;
          this.feedback = text.online.feedback.ready;
          this.lastEvent = { kind: 'started' };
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
        this.incomingRestartSwap = Boolean(message.swapColors);
        this.feedback = this.incomingRestartSwap
          ? text.online.feedback.rematchIncoming
          : text.online.feedback.restartIncoming;
        this.lastEvent = { kind: 'incoming-request', request: 'restart' };
        break;
      case 'restart':
        if (this.status !== 'playing' && this.status !== 'ended') return;
        this.#receiveRestart(message);
        break;
      case 'draw-offer':
        if (this.status !== 'playing') return;
        this.incomingDrawOffer = true;
        this.feedback = text.online.feedback.drawOfferIncoming;
        this.lastEvent = { kind: 'incoming-request', request: 'draw' };
        break;
      case 'draw-agreed':
        if (this.status !== 'playing') return;
        this.result = { winner: null, reason: 'agreed' };
        this.#enterEnded();
        break;
      case 'draw-declined':
        if (this.status !== 'playing') return;
        this.pendingDrawOffer = false;
        this.feedback = text.online.feedback.drawOfferDeclined;
        break;
      case 'undo-request':
        if (this.status !== 'playing') return;
        this.incomingUndo = true;
        this.feedback = text.online.feedback.undoIncoming;
        this.lastEvent = { kind: 'incoming-request', request: 'undo' };
        break;
      case 'undo':
        if (this.status !== 'playing') return;
        this.#receiveUndo(message);
        break;
      case 'resign':
        this.#receiveResign(message);
        break;
      case 'draw':
        this.#receiveDraw(message);
        break;
      case 'peer-reconnecting':
        if (this.status === 'offline') return;
        this.peerReconnecting = true;
        this.feedback = text.online.feedback.peerReconnecting;
        break;
      case 'peer-reconnected':
        if (this.status === 'offline') return;
        this.peerReconnecting = false;
        this.feedback = text.online.feedback.peerReconnected;
        this.lastEvent = { kind: 'peer-reconnected' };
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
    if (this.localReconnecting) {
      this.feedback = text.online.feedback.reconnecting;
      return { status: 'wait' };
    }
    if (this.peerReconnecting) {
      this.feedback = text.online.feedback.peerReconnecting;
      return { status: 'wait' };
    }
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
    this.#enterEnded();
    this.connection?.send({ type: 'draw' });
    this.onChange();
    return true;
  }

  offerDraw() {
    if (!this.canOfferDraw) return false;
    this.pendingDrawOffer = true;
    this.feedback = text.online.feedback.drawOfferSent;
    this.connection?.send({ type: 'draw-offer' });
    this.onChange();
    return true;
  }

  answerDraw(accepted) {
    if (!this.incomingDrawOffer) return false;
    this.incomingDrawOffer = false;
    this.connection?.send({ type: 'draw-answer', accepted: Boolean(accepted) });
    if (!accepted) this.feedback = '';
    this.onChange();
    return true;
  }

  requestUndo() {
    if (!this.canRequestUndo) return false;
    this.pendingUndo = true;
    this.feedback = text.online.feedback.undoRequested;
    this.connection?.send({ type: 'undo-request', ply: this.moves.length });
    this.onChange();
    return true;
  }

  answerUndo(accepted) {
    if (!this.incomingUndo) return false;
    this.incomingUndo = false;
    this.connection?.send({ type: 'undo-answer', accepted: Boolean(accepted) });
    if (!accepted) this.feedback = '';
    this.onChange();
    return true;
  }

  resign() {
    if (this.status !== 'playing' || this.localReconnecting) return false;
    this.result = { winner: this.opponentColor, reason: 'resign' };
    this.#enterEnded();
    this.connection?.send({ type: 'resign' });
    this.onChange();
    return true;
  }

  requestRestart({ swapColors = false } = {}) {
    if ((this.status !== 'playing' && this.status !== 'ended') || this.pendingRestart || this.localReconnecting) {
      return false;
    }
    this.pendingRestart = true;
    this.pendingRestartSwap = Boolean(swapColors);
    this.feedback = swapColors ? text.online.feedback.rematchRequested : text.online.feedback.restartRequested;
    this.connection?.send({ type: 'restart-request', ...(swapColors ? { swapColors: true } : {}) });
    this.onChange();
    return true;
  }

  rematch() {
    return this.requestRestart({ swapColors: true });
  }

  answerRestart(accepted) {
    if (!this.incomingRestart) return false;
    this.incomingRestart = false;
    this.incomingRestartSwap = false;
    this.connection?.send({ type: 'restart-answer', accepted: Boolean(accepted) });
    if (!accepted) this.feedback = '';
    this.onChange();
    return true;
  }

  close() {
    this.localClosed = true;
    this.localReconnecting = false;
    this.peerReconnecting = false;
    this.connection?.send({ type: 'leave' });
    this.connection?.close();
    this.status = 'offline';
    this.selected = null;
    this.feedback = '';
    this.onChange();
  }

  #clearTurnRequests() {
    this.pendingDrawOffer = false;
    this.incomingDrawOffer = false;
    this.pendingUndo = false;
    this.incomingUndo = false;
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
    this.#clearTurnRequests();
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

  #enterEnded() {
    this.status = 'ended';
    this.selected = null;
    this.#clearTurnRequests();
    this.highlights = this.moves.length ? gameHighlights(this.game, this.color) : [];
    this.review = this.moves.length ? reviewFacts(this.game, this.color) : [];
    this.feedback = this.resultText;
  }

  #checkEnd() {
    const status = this.game.status;
    if (status.result === 'checkmate') {
      this.result = { winner: opponentOf(this.game.turn), reason: 'checkmate' };
      this.#enterEnded();
    } else if (status.result) {
      this.result = { winner: null, reason: status.result };
      this.#enterEnded();
    }
  }

  #reset() {
    this.game = new RulesGame();
    this.moves = [];
    this.selected = null;
    this.lastMoveFacts = null;
    this.result = null;
    this.status = 'playing';
    this.pendingRestart = false;
    this.pendingRestartSwap = false;
    this.incomingRestart = false;
    this.incomingRestartSwap = false;
    this.#clearTurnRequests();
    this.pendingDraw = false;
    this.syncing = false;
    this.highlights = [];
    this.review = [];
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
    this.#clearTurnRequests();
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
    this.#clearTurnRequests();
    this.#checkEnd();
    if (this.pendingDraw) {
      this.pendingDraw = false;
      if (this.#positionClaimable()) {
        this.result = { winner: null, reason: 'claim' };
        this.#enterEnded();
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
      if (message.swapped && (message.color === 'w' || message.color === 'b')) {
        this.color = message.color;
      }
      this.#reset();
      this.feedback = message.swapped
        ? text.online.feedback.restartedSwapped(this.color)
        : text.online.feedback.restarted;
      this.lastEvent = { kind: 'restarted', swapped: Boolean(message.swapped) };
    } else {
      this.pendingRestart = false;
      this.pendingRestartSwap = false;
      this.feedback = text.online.feedback.restartDeclined;
    }
  }

  #receiveUndo(message) {
    if (message.accepted) {
      if (this.moves.length > 0 && (!Number.isInteger(message.ply) || message.ply === this.moves.length - 1)) {
        this.game.undo();
        this.moves.pop();
      } else if (Number.isInteger(message.ply) && message.ply !== this.moves.length) {
        this.#requestSync();
      }
      this.selected = null;
      this.#clearTurnRequests();
      this.lastMoveFacts = null;
      this.feedback = text.online.feedback.undone;
      this.lastEvent = { kind: 'undone' };
    } else {
      this.pendingUndo = false;
      this.feedback = text.online.feedback.undoDeclined;
    }
  }

  #receiveResign(message) {
    if (this.status !== 'playing' || !['w', 'b'].includes(message.by)) return;
    this.result = { winner: message.by === this.color ? this.opponentColor : this.color, reason: 'resign' };
    this.#enterEnded();
  }

  #receiveDraw(message) {
    if (this.status !== 'playing' || message.by !== this.opponentColor) return;
    if (this.#positionClaimable()) {
      this.result = { winner: null, reason: 'claim' };
      this.#enterEnded();
    } else {
      this.pendingDraw = true;
      this.#requestSync();
    }
  }

  #receiveError(message) {
    this.feedback = text.online.errors[message.code] || text.online.errors['invalid-message'];
    if (message.code === 'bad-ply') this.#requestSync();
    if (message.code === 'peer-reconnecting') this.peerReconnecting = true;
    if (message.code === 'room-expired' || message.code === 'not-in-room') {
      this.localReconnecting = false;
      this.peerReconnecting = false;
      this.status = 'offline';
    }
  }

  #offline() {
    if (this.status === 'offline') return;
    this.localReconnecting = false;
    this.peerReconnecting = false;
    this.status = 'offline';
    this.selected = null;
    this.syncing = false;
    this.feedback = this.localClosed ? '' : text.online.feedback.peerOffline;
    this.onChange();
  }
}
