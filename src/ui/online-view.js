// Online match lobby, waiting room and game board. Match state itself stays in
// the match module; this view only renders and forwards player actions.
import { pieces } from '../courses.js';
import { text } from '../text.js?v=editorial-v4';
import { loadOnlineServer, saveOnlineServer } from '../storage.js';
import { OnlineConnection, DEFAULT_RELAY_URL, normalizeRelayUrl, needsSecureRelay } from '../online.js';
import { OnlineMatch } from '../match.js';
import { sfxForMove } from '../feedback.js';
import { $, element, setButtonContent } from './dom.js';
import {
  boardSquares,
  gridButtons,
  renderBoardCoords,
  attachDrag,
  askPromotion,
  createBoardAnimator,
} from './board-view.js';

const onlineBoard = $('#online-board');
const onlineServerInput = $('#online-server');
const onlineRoomInput = $('#online-room');
const promotionDialog = $('#promotion-dialog');

function onlineSquareLabel(square, occupant, isTarget, isClue, isLastMove) {
  const piece = occupant
    ? `${occupant.color === 'w' ? text.white : text.black}${pieces[occupant.type].name}`
    : text.empty;
  return `${square}，${piece}${isLastMove ? text.online.lastMoveSquare : ''}`;
}

export function createOnlineView(ctx) {
  let onlineConnection = null;
  let onlineMatch = null;
  // Sound bookkeeping: last ply heard and whether the end cue already played.
  let onlineSoundPly = 0;
  let onlineEndPlayed = false;
  let onlineConnecting = false;
  let onlineError = '';
  let onlineCopyStatus = '';
  let onlineFocus = 'a1';
  let onlineDrag = null;
  let familyMode = false;
  const boardAnimator = createBoardAnimator();

  const onlineSquares = () => (onlineMatch?.color === 'b' ? [...boardSquares].reverse() : boardSquares);

  function fillText() {
    $('#online-setup-tag').textContent = text.online.setupTag;
    $('#online-setup-heading').textContent = text.online.setupHeading;
    $('#online-setup-intro').textContent = text.online.setupIntro;
    $('#online-create-heading').textContent = text.online.createHeading;
    $('#online-join-heading').textContent = text.online.joinHeading;
    setButtonContent($('#online-server-toggle'), 'settings', text.online.serverToggle);
    $('#online-server-label').textContent = text.online.server;
    $('#online-server-hint').textContent = text.online.serverHint;
    $('#online-https-note').textContent = text.online.httpsNeedsWss;
    $('#online-offline-note').textContent = text.online.offlineNotice;
    $('#online-create').textContent = text.online.create;
    $('#online-room-label').textContent = text.online.roomCode;
    $('#online-room').placeholder = text.online.roomPlaceholder;
    $('#online-join').textContent = text.online.join;
    $('#online-waiting-tag').textContent = text.online.setupTag;
    $('#online-waiting-status').textContent = text.online.waiting;
    $('#online-waiting-hint').textContent = text.online.waitingHint;
    setButtonContent($('#online-copy'), 'copy', text.online.copy);
    $('#online-cancel').textContent = text.online.cancel;
    $('#online-claim').textContent = text.online.claim;
    $('#online-resign').textContent = text.online.resign;
    $('#online-restart').textContent = text.online.restart;
    $('#online-leave').textContent = text.online.leave;
    $('#online-restart-text').textContent = text.online.restartIncoming;
    $('#online-accept-restart').textContent = text.online.acceptRestart;
    $('#online-decline-restart').textContent = text.online.declineRestart;
    onlineServerInput.value = loadOnlineServer(ctx.state.rawStorage) || DEFAULT_RELAY_URL;
  }

  function focusOnlineSquare(square) {
    onlineFocus = square;
    for (const button of onlineBoard.children) button.tabIndex = button.dataset.square === square ? 0 : -1;
    onlineBoard.querySelector(`[data-square="${square}"]`)?.focus({ preventScroll: true });
  }

  function onlineTap(square, promotion) {
    if (ctx.state.switching || ctx.state.frozen || !onlineMatch) return;
    const result = onlineMatch.tap(square, promotion);
    if (result?.status === 'choose-promotion') {
      askPromotion(result.promotions, (type) => onlineTap(square, type), promotionDialog, onlineMatch.color);
      return;
    }
    if (result?.status === 'moved') {
      ctx.state.feedback.play(sfxForMove(onlineMatch.lastMoveFacts));
    } else if (result?.status === 'ended') {
      playOnlineEnd();
    } else if (result?.status === 'illegal') {
      ctx.state.feedback.play('blocked');
    }
    renderOnline();
    focusOnlineSquare(onlineMatch.selected || square);
  }

  function playOnlineEnd() {
    if (onlineEndPlayed || !onlineMatch) return;
    onlineEndPlayed = true;
    const winner = onlineMatch.result?.winner;
    ctx.state.feedback.play(winner == null ? 'draw' : winner === onlineMatch.color ? 'win' : 'lose');
  }

  // Opponent moves and endings arrive through onChange; own moves are announced
  // in onlineTap. A restart (move list shrinks) re-arms both cues.
  function announceOnlineChange() {
    if (!onlineMatch) return;
    const ply = onlineMatch.moves.length;
    if (ply < onlineSoundPly) {
      onlineSoundPly = ply;
      onlineEndPlayed = false;
    }
    if (ply > onlineSoundPly) {
      onlineSoundPly = ply;
      if (onlineMatch.status === 'playing' && onlineMatch.playerTurn) {
        ctx.state.feedback.play(sfxForMove(onlineMatch.lastMoveFacts));
      }
    }
    if (onlineMatch.status === 'ended') playOnlineEnd();
  }

  function renderOnlineBoard() {
    if (!onlineMatch) return;
    const hadFocus = onlineBoard.contains(document.activeElement);
    renderBoardCoords($('#online-ranks'), $('#online-files'), onlineMatch.color === 'b');
    onlineBoard.replaceChildren(
      ...gridButtons(onlineMatch.board, {
        selected: onlineMatch.selected,
        clues: new Set(onlineMatch.guideSquares),
        squares: onlineSquares(),
        flipped: onlineMatch.color === 'b',
        lastMove: onlineMatch.lastOpponentMove,
        focus: onlineFocus,
        onSquare: (square) => onlineTap(square),
        onNavigate: focusOnlineSquare,
        label: onlineSquareLabel,
      }),
    );
    if (hadFocus) onlineBoard.querySelector(`[data-square="${onlineFocus}"]`)?.focus({ preventScroll: true });
    boardAnimator.apply(onlineBoard, onlineMatch.board, {
      context: `${onlineMatch.room || ''}:${onlineMatch.color}`,
    });
  }

  function syncHttpsNotice() {
    const note = $('#online-https-note');
    if (!note) return;
    note.hidden = !needsSecureRelay(window.location.protocol, onlineServerInput.value);
  }

  function syncOfflineNotice() {
    const note = $('#online-offline-note');
    if (!note) return;
    const isOffline = ctx.state.pwa ? !ctx.state.pwa.online : navigator.onLine === false;
    note.hidden = !isOffline;
  }

  function applyLobbyCopy() {
    $('#online-setup-tag').textContent = familyMode ? text.online.familyTag : text.online.setupTag;
    $('#online-setup-heading').textContent = familyMode ? text.online.familyHeading : text.online.setupHeading;
    $('#online-setup-intro').textContent = familyMode ? text.online.familyIntro : text.online.setupIntro;
  }

  function renderOnline(options = null) {
    if (options && typeof options === 'object' && 'family' in options) {
      familyMode = Boolean(options.family);
    }
    applyLobbyCopy();
    const match = onlineMatch;
    $('#online-setup').hidden = Boolean(match);
    $('#online-waiting').hidden = !match || match.status !== 'waiting';
    $('#online-game').hidden = !match || match.status === 'waiting';
    for (const button of [$('#online-create'), $('#online-join')]) button.disabled = onlineConnecting;
    $('#online-error').textContent = onlineConnecting ? text.online.connecting : onlineError;
    syncHttpsNotice();
    syncOfflineNotice();
    if (
      onlineError === text.online.invalidServer ||
      onlineError === text.online.httpsNeedsWss ||
      onlineError === text.online.connectionFailed ||
      onlineError === text.online.connectionTimeout
    ) {
      $('#online-server-drawer').open = true;
    }
    if (!match) return;
    if (match.status === 'waiting') {
      $('#online-room-code').replaceChildren(
        ...String(match.room)
          .split('')
          .map((ch) => element('span', 'code-tile', ch)),
      );
      $('#online-copy-status').textContent = onlineCopyStatus;
      return;
    }
    renderOnlineBoard();
    $('#online-status').textContent = match.statusText;
    $('#online-message').textContent = match.feedback === match.resultText ? '' : match.feedback;
    $('#online-caption').textContent = `${text.online.youAre(match.color)} · ${text.online.room(match.room)}`;
    $('#online-meta').textContent =
      `${onlineConnection?.connected ? text.online.connected : text.online.disconnected} · ${text.online.room(match.room)}`;
    $('#online-claim').hidden = !match.claimable;
    $('#online-resign').hidden = match.status !== 'playing';
    $('#online-restart').hidden = match.status !== 'playing' && match.status !== 'ended';
    $('#online-restart-request').hidden = !match.incomingRestart;
  }

  function resetOnline() {
    const match = onlineMatch;
    const connection = onlineConnection;
    onlineMatch = null;
    onlineConnection = null;
    onlineConnecting = false;
    onlineError = '';
    onlineCopyStatus = '';
    onlineFocus = 'a1';
    boardAnimator.reset();
    match?.close();
    connection?.close();
    renderOnline();
  }

  function handleLobbyError(code) {
    onlineError = text.online.errors[code] || text.online.errors['invalid-message'];
    const connection = onlineConnection;
    onlineConnection = null;
    onlineMatch = null;
    onlineConnecting = false;
    connection?.close();
    renderOnline();
  }

  function handleLobbyMessage(message) {
    if (message.type === 'created' || message.type === 'joined') {
      onlineMatch = new OnlineMatch({
        connection: onlineConnection,
        color: message.color,
        room: message.room,
        onChange: () => {
          announceOnlineChange();
          if (!$('#online-view').hidden) renderOnline();
        },
      });
      onlineFocus = message.color === 'b' ? 'h8' : 'a1';
      onlineSoundPly = 0;
      onlineEndPlayed = false;
      onlineError = '';
      onlineCopyStatus = '';
      renderOnline();
      return;
    }
    if (message.type === 'start' && onlineMatch) {
      onlineMatch.receive(message);
      return;
    }
    if (message.type === 'error') handleLobbyError(message.code);
  }

  async function startOnline(kind) {
    if (onlineConnecting || onlineMatch) return;
    const url = normalizeRelayUrl(onlineServerInput.value);
    if (!url) {
      onlineError = text.online.invalidServer;
      renderOnline();
      return;
    }
    if (needsSecureRelay(window.location.protocol, url)) {
      onlineError = text.online.httpsNeedsWss;
      renderOnline();
      return;
    }
    const code = onlineRoomInput.value.trim().toUpperCase();
    if (kind === 'join' && !/^[A-HJ-NP-Z2-9]{6}$/.test(code)) {
      onlineError = text.online.errors['room-not-found'];
      renderOnline();
      return;
    }
    saveOnlineServer(ctx.state.rawStorage, url);
    onlineError = '';
    onlineCopyStatus = '';
    onlineConnecting = true;
    renderOnline();
    const connection = new OnlineConnection(url);
    onlineConnection = connection;
    try {
      await connection.open();
    } catch (error) {
      onlineConnection = null;
      onlineConnecting = false;
      onlineError = /超时/.test(error.message) ? text.online.connectionTimeout : text.online.connectionFailed;
      renderOnline();
      return;
    }
    onlineConnecting = false;
    connection.onMessage = (message) => handleLobbyMessage(message);
    connection.onClose = () => {
      if (onlineMatch) return;
      onlineConnection = null;
      onlineConnecting = false;
      if (!onlineError) onlineError = text.online.feedback.connectionClosed;
      renderOnline();
    };
    connection.onError = () => {
      if (onlineMatch) return;
      onlineError = text.online.protocolError;
      renderOnline();
    };
    connection.send(kind === 'create' ? { type: 'create' } : { type: 'join', room: code });
    renderOnline();
  }

  function leaveOnline(confirmFirst = true) {
    if (confirmFirst && onlineMatch?.status === 'playing' && !window.confirm(text.online.confirmLeave)) return;
    resetOnline();
  }

  function bindDrag() {
    onlineDrag = attachDrag(onlineBoard, {
      canStart: (square) =>
        Boolean(onlineMatch?.playerTurn && onlineMatch.board.pieceAt(square)?.color === onlineMatch.color),
      piece: (square) => (onlineMatch ? onlineMatch.board.pieceAt(square) : null),
      version: () => onlineMatch?.moves.length ?? 0,
      select: (square) => onlineTap(square),
      drop: (from, to) => {
        boardAnimator.skipSlide();
        onlineTap(to);
      },
    });
  }

  function bindEvents() {
    $('#online-create').addEventListener('click', () => startOnline('create'));
    $('#online-join').addEventListener('click', () => startOnline('join'));
    onlineServerInput.addEventListener('input', () => syncHttpsNotice());
    onlineRoomInput.addEventListener('input', () => {
      const clean = onlineRoomInput.value
        .toUpperCase()
        .replace(/[^A-HJ-NP-Z2-9]/g, '')
        .slice(0, 6);
      if (clean !== onlineRoomInput.value) onlineRoomInput.value = clean;
    });
    $('#online-cancel').addEventListener('click', () => resetOnline());
    $('#online-copy').addEventListener('click', async () => {
      if (!onlineMatch) return;
      try {
        if (!navigator.clipboard) throw new Error('clipboard unavailable');
        await navigator.clipboard.writeText(onlineMatch.room);
        onlineCopyStatus = text.online.copied;
      } catch {
        onlineCopyStatus = text.online.copyFailed;
      }
      renderOnline();
    });
    $('#online-claim').addEventListener('click', () => {
      onlineMatch?.claimDraw();
      renderOnline();
    });
    $('#online-resign').addEventListener('click', () => {
      if (!onlineMatch || !window.confirm(text.online.confirmResign)) return;
      onlineMatch.resign();
      renderOnline();
    });
    $('#online-restart').addEventListener('click', () => {
      onlineMatch?.requestRestart();
      renderOnline();
    });
    $('#online-accept-restart').addEventListener('click', () => {
      onlineMatch?.answerRestart(true);
      renderOnline();
    });
    $('#online-decline-restart').addEventListener('click', () => {
      onlineMatch?.answerRestart(false);
      renderOnline();
    });
    $('#online-leave').addEventListener('click', () => leaveOnline());
  }

  return {
    fillText,
    render: renderOnline,
    syncOfflineNotice,
    isBusy: () => Boolean(onlineMatch || onlineConnection || onlineConnecting),
    cancelDrag: () => onlineDrag?.cancel(),
    // Leaving the online view cancels a live room, as the router did before.
    onHide: () => {
      onlineDrag?.cancel();
      if (onlineMatch || onlineConnection) resetOnline();
    },
    bindDrag,
    bindEvents,
  };
}
