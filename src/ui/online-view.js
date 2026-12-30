// Online match lobby, waiting room, game board, reconnect recovery, and offline
// Pass & Play family match UI. Match state stays in match.js and local-match.js;
// this view only renders and forwards player actions.
import { pieces } from '../courses.js';
import { text } from '../text.js?v=editorial-v4';
import { loadOnlineServer, saveOnlineServer, normalizeAnalysisGrade } from '../storage.js';
import { OnlineConnection, defaultRelayUrl, normalizeRelayUrl, needsSecureRelay, relayHostLabel } from '../online.js';
import { OnlineMatch } from '../match.js';
import { analyzeReview } from '../review-analysis.js';
import {
  LocalMatch,
  LOCAL_ORIENTATIONS,
  LOCAL_HANDICAPS,
  LOCAL_CHILD_SIDES,
  sanitizeRoomCode,
  extractRoomCode,
  hasConfusingRoomChars,
  isValidRoomCode,
  buildInviteUrl,
} from '../local-match.js';
import { createQrSvg } from '../qr.js';
import { sfxForMove } from '../feedback.js';
import { $, element, setButtonContent, fillHighlights } from './dom.js';
import {
  boardSquares,
  gridButtons,
  mountBoardSquares,
  renderBoardCoords,
  attachDrag,
  miniBoard,
  askPromotion,
  createBoardAnimator,
} from './board-view.js';

const ONLINE_SESSION_KEY = 'chess-kids-online-session-v1';
const ONLINE_SESSION_MAX_AGE_MS = 2 * 60 * 60 * 1000;
const RECONNECT_BACKOFF_MS = [800, 1500, 2500, 4000, 6000, 8000, 10000];
const RECONNECT_WINDOW_MS = 95 * 1000;

const onlineBoard = $('#online-board');
const onlineServerInput = $('#online-server');
const onlineRoomInput = $('#online-room');
const localBoard = $('#local-board');
const promotionDialog = $('#promotion-dialog');

function onlineSquareLabel(square, occupant, isTarget, isClue, isLastMove) {
  const piece = occupant
    ? `${occupant.color === 'w' ? text.white : text.black}${pieces[occupant.type].name}`
    : text.empty;
  return `${square}，${piece}${isLastMove ? text.online.lastMoveSquare : ''}`;
}

function localSquareLabel(square, occupant, isTarget, isClue, isLastMove) {
  const piece = occupant
    ? `${occupant.color === 'w' ? text.white : text.black}${pieces[occupant.type].name}`
    : text.empty;
  return `${square}，${piece}${isClue ? text.localMatch.destination : ''}${isLastMove ? text.localMatch.lastMoveSquare : ''}`;
}

function factText(fact) {
  switch (fact.kind) {
    case 'missed-mate':
      return text.practice.review.missedMate(fact.from, fact.to, fact.victim === 'w' ? text.white : text.black);
    case 'lost-piece':
      return text.practice.review.lostPiece(fact.name, fact.square, fact.from, fact.to);
    case 'won-piece':
      return text.practice.review.wonPiece(fact.name, fact.square, fact.from, fact.to);
    case 'responded-check':
      return text.practice.review.respondedCheck(fact.from, fact.to);
    default:
      return '';
  }
}

function analysisText(item) {
  const from = item.played.from;
  const to = item.played.to;
  const grade = normalizeAnalysisGrade(item);
  if (grade === 'good') return text.practice.review.analysisGood(from, to);
  const suggested = text.practice.review.analysisMove(item.suggested.from, item.suggested.to);
  if (grade === 'inaccuracy') return text.practice.review.analysisInaccuracy(from, to, suggested);
  switch (item.kind) {
    case 'missed-mate':
      return text.practice.review.analysisMissedMate(from, to, suggested);
    case 'material-loss':
      return text.practice.review.analysisMaterial(from, to, suggested);
    default:
      return text.practice.review.analysisPosition(from, to, suggested);
  }
}

function choiceRadio(name, value, title, detail, checked) {
  const label = document.createElement('label');
  label.className = 'choice local-choice';
  const input = document.createElement('input');
  input.type = 'radio';
  input.name = name;
  input.value = value;
  input.checked = checked;
  const body = document.createElement('span');
  body.className = 'local-choice-body';
  body.append(element('strong', '', title));
  if (detail) body.append(element('small', '', detail));
  label.append(input, body);
  return label;
}

async function copyToClipboard(value) {
  if (!value) return false;
  if (navigator.clipboard?.writeText) {
    try {
      await navigator.clipboard.writeText(value);
      return true;
    } catch {
      /* fall through to textarea fallback */
    }
  }
  try {
    const area = document.createElement('textarea');
    area.value = value;
    area.setAttribute('readonly', '');
    area.style.position = 'fixed';
    area.style.opacity = '0';
    area.style.pointerEvents = 'none';
    document.body.append(area);
    area.select();
    area.setSelectionRange(0, value.length);
    const ok = document.execCommand?.('copy') === true;
    area.remove();
    return ok;
  } catch {
    return false;
  }
}

function readTabSession() {
  try {
    const raw = window.sessionStorage?.getItem(ONLINE_SESSION_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object') return null;
    if (!isValidRoomCode(parsed.room) || typeof parsed.token !== 'string' || !parsed.token) return null;
    if (parsed.color !== 'w' && parsed.color !== 'b') return null;
    const url = normalizeRelayUrl(parsed.serverUrl);
    if (!url || needsSecureRelay(window.location.protocol, url)) return null;
    if (typeof parsed.savedAt === 'number' && Date.now() - parsed.savedAt > ONLINE_SESSION_MAX_AGE_MS) {
      window.sessionStorage?.removeItem(ONLINE_SESSION_KEY);
      return null;
    }
    return {
      room: parsed.room,
      color: parsed.color,
      token: parsed.token,
      serverUrl: url,
      started: Boolean(parsed.started),
      moves: Array.isArray(parsed.moves) ? parsed.moves : [],
    };
  } catch {
    return null;
  }
}

function writeTabSession(match, serverUrl) {
  try {
    if (!match || !match.token || !serverUrl || (match.status !== 'waiting' && match.status !== 'playing')) {
      window.sessionStorage?.removeItem(ONLINE_SESSION_KEY);
      return;
    }
    const snap = match.snapshot();
    window.sessionStorage?.setItem(ONLINE_SESSION_KEY, JSON.stringify({ ...snap, serverUrl, savedAt: Date.now() }));
  } catch {
    /* sessionStorage unavailable */
  }
}

function clearTabSession() {
  try {
    window.sessionStorage?.removeItem(ONLINE_SESSION_KEY);
  } catch {
    /* ignore */
  }
}

export function createOnlineView(ctx) {
  let onlineConnection = null;
  let onlineMatch = null;
  let onlineServerUrl = '';
  // Sound bookkeeping: last ply heard and whether the end cue already played.
  let onlineSoundPly = 0;
  let onlineEndPlayed = false;
  let onlineConnecting = false;
  let connectAttemptId = 0;
  let onlineError = '';
  let onlineCopyStatus = '';
  let onlineLinkFallback = '';
  let onlineRoomNotice = '';
  let onlineCharHint = false;
  let onlineFocus = 'a1';
  let onlineDrag = null;
  let familyMode = false;
  let activeMode = 'remote';
  let lastQrUrl = '';
  let restoreChecked = false;

  // Auto-reconnect bookkeeping for unexpected mobile/network drops.
  let reconnectTimer = null;
  let reconnectSocket = null;
  let reconnectStartedAt = 0;
  let reconnectAttempt = 0;

  // Optional post-game local Stockfish analysis for finished remote games.
  let onlineAnalysis = [];
  let onlineAnalysisStatus = 'idle';
  let onlineAnalysisVersion = 0;

  let localFocus = 'a1';
  let localDrag = null;
  let renderedDuringTap = false;
  const fixedRetryKeys = new Set();
  const boardAnimator = createBoardAnimator();
  const localAnimator = createBoardAnimator();

  const retryKeyOf = (item) => `${item?.fen || ''}|${item?.played?.from || ''}${item?.played?.to || ''}`;

  const localMatch = new LocalMatch(ctx.state.storage, ctx.state.engine, {
    onChange: () => {
      if (!$('#online-view')?.hidden) {
        renderedDuringTap = true;
        renderOnline();
      }
    },
  });
  let draftConfig = { ...localMatch.config };

  const onlineSquares = () => (onlineMatch?.color === 'b' ? [...boardSquares].reverse() : boardSquares);

  function cancelOnlineAnalysis() {
    onlineAnalysisVersion++;
    if (onlineAnalysisStatus === 'running') {
      try {
        ctx.state.engine?.cancel?.();
      } catch {
        /* worker may already be terminated */
      }
    }
    onlineAnalysis = [];
    onlineAnalysisStatus = 'idle';
  }

  function clearReconnectLoop() {
    if (reconnectTimer) {
      clearTimeout(reconnectTimer);
      reconnectTimer = null;
    }
    if (reconnectSocket) {
      const sock = reconnectSocket;
      reconnectSocket = null;
      sock.onMessage = () => {};
      sock.onClose = () => {};
      sock.onError = () => {};
      sock.close();
    }
    reconnectStartedAt = 0;
    reconnectAttempt = 0;
  }

  function currentInviteUrl() {
    if (!onlineMatch) return '';
    const fallback = defaultRelayUrl(window.location);
    const includeServer = Boolean(onlineServerUrl) && onlineServerUrl !== fallback;
    return buildInviteUrl({
      origin: window.location.origin,
      pathname: window.location.pathname,
      room: onlineMatch.room,
      mode: 'family',
      server: includeServer ? onlineServerUrl : '',
    });
  }

  function fillText() {
    const tabsEl = $('#online-tabs');
    if (tabsEl) tabsEl.setAttribute('aria-label', text.online.tabsLabel);
    $('#online-tab-local').textContent = text.online.tabLocal;
    $('#online-tab-remote').textContent = text.online.tabRemote;

    $('#local-setup-tag').textContent = text.localMatch.tag;
    $('#local-setup-heading').textContent = text.localMatch.heading;
    $('#local-setup-intro').textContent = text.localMatch.intro;
    $('#local-orientation-label').textContent = text.localMatch.orientationLabel;
    $('#local-handicap-label').textContent = text.localMatch.handicapLabel;
    $('#local-child-side-label').textContent = text.localMatch.childSideLabel;
    $('#local-allow-undo-label').textContent = text.localMatch.allowUndoLabel;
    $('#local-resume').textContent = text.localMatch.resumeButton;
    $('#local-start').textContent = text.localMatch.startButton;
    $('#local-again').textContent = text.localMatch.again;
    $('#local-claim').textContent = text.localMatch.claim;
    setButtonContent($('#local-undo'), 'undo', text.localMatch.undo);
    setButtonContent($('#local-restart'), 'restart', text.localMatch.restart);
    $('#local-resign').textContent = text.localMatch.resign;
    $('#local-back-setup').textContent = text.localMatch.backSetup;
    $('#local-review-title').textContent = text.localMatch.reviewTitle;
    $('#local-highlights-title').textContent = text.practice.highlights.title;
    $('#local-analysis-title').textContent = text.localMatch.analysisTitle;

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
    $('#online-switch-local').textContent = text.online.switchToLocal;
    $('#online-create').textContent = text.online.create;
    $('#online-room-label').textContent = text.online.roomCode;
    $('#online-room').placeholder = text.online.roomPlaceholder;
    $('#online-room-char-hint').textContent = text.online.roomCharHint;
    $('#online-join').textContent = text.online.join;
    $('#online-cancel-connect').textContent = text.online.cancelConnect;
    $('#online-waiting-tag').textContent = text.online.setupTag;
    $('#online-waiting-status').textContent = text.online.waiting;
    $('#online-waiting-hint').textContent = text.online.waitingHint;
    $('#online-qr-caption').textContent = text.online.qrCaption;
    $('#online-share').textContent = text.online.share;
    setButtonContent($('#online-copy'), 'copy', text.online.copy);
    setButtonContent($('#online-copy-link'), 'copy', text.online.copyLink);
    $('#online-cancel').textContent = text.online.cancel;
    $('#online-reconnect-now').textContent = text.online.reconnectNow;
    $('#online-rematch').textContent = text.online.rematch;
    $('#online-back-lobby').textContent = text.online.backLobby;
    $('#online-claim').textContent = text.online.claim;
    setButtonContent($('#online-undo'), 'undo', text.online.undo);
    $('#online-offer-draw').textContent = text.online.offerDraw;
    $('#online-resign').textContent = text.online.resign;
    $('#online-restart').textContent = text.online.restart;
    $('#online-leave').textContent = text.online.leave;
    $('#online-restart-text').textContent = text.online.restartIncoming;
    $('#online-accept-restart').textContent = text.online.acceptRestart;
    $('#online-decline-restart').textContent = text.online.declineRestart;
    $('#online-draw-text').textContent = text.online.drawOfferIncoming;
    $('#online-accept-draw').textContent = text.online.acceptDraw;
    $('#online-decline-draw').textContent = text.online.declineDraw;
    $('#online-undo-text').textContent = text.online.undoIncoming;
    $('#online-accept-undo').textContent = text.online.acceptUndo;
    $('#online-decline-undo').textContent = text.online.declineUndo;
    $('#online-review-title').textContent = text.online.reviewTitle;
    $('#online-highlights-title').textContent = text.practice.highlights.title;
    $('#online-run-analysis').textContent = text.online.runAnalysis;
    $('#online-analysis-title').textContent = text.online.analysisTitle;

    const savedServer = loadOnlineServer(ctx.state.rawStorage);
    onlineServerInput.value = savedServer || defaultRelayUrl(window.location);
  }

  function focusOnlineSquare(square) {
    onlineFocus = square;
    for (const button of onlineBoard.children) button.tabIndex = button.dataset.square === square ? 0 : -1;
    onlineBoard.querySelector(`[data-square="${square}"]`)?.focus({ preventScroll: true });
  }

  function focusLocalSquare(square) {
    localFocus = square;
    for (const button of localBoard.children) button.tabIndex = button.dataset.square === square ? 0 : -1;
    localBoard.querySelector(`[data-square="${square}"]`)?.focus({ preventScroll: true });
  }

  function onlineTap(square, promotion) {
    if (ctx.state.switching || ctx.state.frozen || !onlineMatch) return;
    renderedDuringTap = false;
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
    writeTabSession(onlineMatch, onlineServerUrl);
    if (!renderedDuringTap) renderOnline();
    focusOnlineSquare(onlineMatch.selected || square);
  }

  function localTap(square, promotion) {
    if (ctx.state.switching || ctx.state.frozen) return;
    if (localMatch.suspended) localMatch.resume();
    renderedDuringTap = false;
    const result = localMatch.tap(square, promotion);
    if (result?.status === 'choose-promotion') {
      askPromotion(result.promotions, (type) => localTap(square, type), promotionDialog, result.color);
      return;
    }
    if (result?.status === 'moved') {
      ctx.state.feedback.play(sfxForMove(localMatch.lastMoveFacts));
    } else if (result?.status === 'ended') {
      ctx.state.feedback.play(localMatch.result?.winner ? 'win' : 'draw');
    } else if (result?.status === 'illegal') {
      ctx.state.feedback.play('blocked');
    }
    if (!renderedDuringTap) renderOnline();
    focusLocalSquare(localMatch.selected || square);
  }

  function playOnlineEnd() {
    if (onlineEndPlayed || !onlineMatch) return;
    onlineEndPlayed = true;
    const winner = onlineMatch.result?.winner;
    ctx.state.feedback.play(winner == null ? 'draw' : winner === onlineMatch.color ? 'win' : 'lose');
  }

  // Opponent moves, requests, starts and endings arrive through onChange;
  // own moves are announced in onlineTap. A restart or undo re-arms cues.
  function announceOnlineChange() {
    if (!onlineMatch) return;
    writeTabSession(onlineMatch, onlineServerUrl);
    const event = onlineMatch.lastEvent;
    onlineMatch.lastEvent = null;
    if (event?.kind === 'started') {
      ctx.state.feedback.play('correct');
    } else if (event?.kind === 'incoming-request') {
      ctx.state.feedback.play('hint');
    } else if (event?.kind === 'peer-reconnected' || event?.kind === 'reconnected') {
      ctx.state.feedback.play('tap');
    } else if (event?.kind === 'restarted') {
      cancelOnlineAnalysis();
      boardAnimator.reset();
      onlineFocus = onlineMatch.color === 'b' ? 'h8' : 'a1';
      onlineSoundPly = 0;
      onlineEndPlayed = false;
      ctx.state.feedback.play('correct');
      return;
    } else if (event?.kind === 'undone') {
      boardAnimator.skipSlide({ silent: true });
      onlineSoundPly = onlineMatch.moves.length;
      ctx.state.feedback.play('tap');
      return;
    }

    const ply = onlineMatch.moves.length;
    if (ply < onlineSoundPly) {
      onlineSoundPly = ply;
      onlineEndPlayed = false;
      cancelOnlineAnalysis();
    }
    if (ply > onlineSoundPly) {
      onlineSoundPly = ply;
      if (onlineMatch.status === 'playing' && onlineMatch.playerTurn) {
        ctx.state.feedback.play(sfxForMove(onlineMatch.lastMoveFacts));
      }
    }
    if (onlineMatch.status === 'ended') playOnlineEnd();
    if (onlineMatch.status === 'offline') clearReconnectLoop();
  }

  function attemptReconnectNow() {
    if (!onlineMatch || !onlineMatch.localReconnecting || !onlineServerUrl || !onlineMatch.token) return;
    if (reconnectSocket) return;
    if (reconnectTimer) {
      clearTimeout(reconnectTimer);
      reconnectTimer = null;
    }
    if (reconnectStartedAt && Date.now() - reconnectStartedAt > RECONNECT_WINDOW_MS) {
      clearReconnectLoop();
      clearTabSession();
      onlineMatch.markOffline(text.online.feedback.connectionClosed);
      renderOnline();
      return;
    }
    const targetMatch = onlineMatch;
    const conn = new OnlineConnection(onlineServerUrl, { timeoutMs: 8000 });
    reconnectSocket = conn;
    conn
      .open()
      .then(() => {
        if (onlineMatch !== targetMatch || !targetMatch.localReconnecting) {
          conn.close();
          return;
        }
        conn.onMessage = (message) => {
          if (onlineMatch !== targetMatch) return;
          if (message.type === 'reconnected') {
            reconnectSocket = null;
            clearReconnectLoop();
            onlineConnection = conn;
            targetMatch.attachReconnected(conn, message);
            writeTabSession(targetMatch, onlineServerUrl);
            renderOnline();
            return;
          }
          if (message.type === 'error') {
            reconnectSocket = null;
            conn.close();
            if (
              message.code === 'room-not-found' ||
              message.code === 'invalid-token' ||
              message.code === 'room-expired'
            ) {
              clearReconnectLoop();
              clearTabSession();
              targetMatch.markOffline(text.online.errors[message.code] || text.online.feedback.connectionClosed);
              renderOnline();
              return;
            }
            scheduleNextReconnect();
          }
        };
        conn.onClose = () => {
          if (reconnectSocket === conn) {
            reconnectSocket = null;
            if (onlineMatch === targetMatch && targetMatch.localReconnecting) scheduleNextReconnect();
          }
        };
        conn.send({ type: 'reconnect', room: targetMatch.room, token: targetMatch.token });
      })
      .catch(() => {
        if (reconnectSocket === conn) reconnectSocket = null;
        if (onlineMatch === targetMatch && targetMatch.localReconnecting) scheduleNextReconnect();
      });
  }

  function scheduleNextReconnect() {
    if (!onlineMatch || !onlineMatch.localReconnecting) return;
    if (!reconnectStartedAt) reconnectStartedAt = Date.now();
    if (Date.now() - reconnectStartedAt > RECONNECT_WINDOW_MS) {
      clearReconnectLoop();
      clearTabSession();
      onlineMatch.markOffline(text.online.feedback.connectionClosed);
      renderOnline();
      return;
    }
    const delay = RECONNECT_BACKOFF_MS[Math.min(reconnectAttempt, RECONNECT_BACKOFF_MS.length - 1)];
    reconnectAttempt++;
    reconnectTimer = setTimeout(() => {
      reconnectTimer = null;
      attemptReconnectNow();
    }, delay);
  }

  function startAutoReconnect(match) {
    if (onlineMatch !== match) return;
    clearReconnectLoop();
    reconnectStartedAt = Date.now();
    reconnectAttempt = 0;
    scheduleNextReconnect();
  }

  function restoreTabSession(saved) {
    if (onlineMatch || onlineConnecting) return;
    const attempt = ++connectAttemptId;
    onlineServerUrl = saved.serverUrl;
    onlineServerInput.value = saved.serverUrl;
    onlineConnecting = true;
    onlineError = text.online.restoringSession;
    renderOnline();
    const conn = new OnlineConnection(saved.serverUrl, { timeoutMs: 6000 });
    onlineConnection = conn;
    conn
      .open()
      .then(() => {
        if (attempt !== connectAttemptId) {
          conn.close();
          return;
        }
        conn.onMessage = (message) => {
          if (attempt !== connectAttemptId) return;
          if (message.type === 'reconnected') {
            onlineConnecting = false;
            onlineError = '';
            onlineMatch = new OnlineMatch({
              connection: conn,
              color: message.color || saved.color,
              room: message.room || saved.room,
              token: saved.token,
              moves: saved.moves,
              started: Boolean(message.started || saved.started),
              onChange: () => {
                announceOnlineChange();
                if (!$('#online-view').hidden) {
                  renderedDuringTap = true;
                  renderOnline();
                }
              },
              onDisconnect: (m) => startAutoReconnect(m),
            });
            onlineFocus = onlineMatch.color === 'b' ? 'h8' : 'a1';
            onlineSoundPly = onlineMatch.moves.length;
            onlineEndPlayed = onlineMatch.status === 'ended';
            onlineMatch.attachReconnected(conn, message);
            writeTabSession(onlineMatch, onlineServerUrl);
            renderOnline();
            return;
          }
          if (message.type === 'error') {
            clearTabSession();
            onlineConnection = null;
            onlineConnecting = false;
            onlineError = '';
            conn.close();
            renderOnline();
          }
        };
        conn.onClose = () => {
          if (attempt !== connectAttemptId || onlineMatch) return;
          clearTabSession();
          onlineConnection = null;
          onlineConnecting = false;
          onlineError = '';
          renderOnline();
        };
        conn.send({ type: 'reconnect', room: saved.room, token: saved.token });
      })
      .catch(() => {
        if (attempt !== connectAttemptId) return;
        clearTabSession();
        onlineConnection = null;
        onlineConnecting = false;
        onlineError = '';
        renderOnline();
      });
  }

  function renderOnlineBoard() {
    if (!onlineMatch) return;
    const hadFocus = onlineBoard.contains(document.activeElement);
    renderBoardCoords($('#online-ranks'), $('#online-files'), onlineMatch.color === 'b');
    mountBoardSquares(
      onlineBoard,
      gridButtons(onlineMatch.board, {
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
    const wonByMate =
      onlineMatch.status === 'ended' &&
      onlineMatch.result?.reason === 'checkmate' &&
      onlineMatch.result?.winner === onlineMatch.color;
    const lastPlayed = onlineMatch.moves.at(-1)?.to;
    boardAnimator.apply(onlineBoard, onlineMatch.board, {
      context: `${onlineMatch.room || ''}:${onlineMatch.color}`,
      celebrateSquares: wonByMate && lastPlayed ? [lastPlayed] : [],
    });
  }

  function renderOnlineReview() {
    const reviewEl = $('#online-review');
    const show = Boolean(onlineMatch && onlineMatch.status === 'ended');
    reviewEl.hidden = !show;
    if (!show) return;
    fillHighlights($('#online-highlights'), $('#online-highlights-list'), onlineMatch.highlights);
    const list = $('#online-review-list');
    if (!onlineMatch.review.length) {
      list.replaceChildren(element('li', 'no-facts', text.practice.review.none));
    } else {
      list.replaceChildren(
        ...onlineMatch.review.map((fact) => {
          const item = document.createElement('li');
          item.append(element('p', '', factText(fact)), miniBoard(fact.fen));
          return item;
        }),
      );
    }
    const canAnalyze = Boolean(
      onlineMatch.moves.length >= 2 && ctx.state.engine && typeof ctx.state.engine.analyze === 'function',
    );
    const triggerWrap = $('#online-analysis-trigger');
    triggerWrap.hidden = !canAnalyze || onlineAnalysisStatus !== 'idle';

    const analysisPanel = $('#online-analysis');
    const showAnalysis =
      onlineAnalysisStatus === 'running' || onlineAnalysisStatus === 'unavailable' || onlineAnalysis.length > 0;
    analysisPanel.hidden = !showAnalysis;
    if (!showAnalysis) {
      $('#online-analysis-status').textContent = '';
      $('#online-analysis-list').replaceChildren();
      return;
    }
    $('#online-analysis-status').textContent =
      onlineAnalysisStatus === 'running'
        ? text.online.analysisRunning
        : onlineAnalysisStatus === 'unavailable'
          ? text.online.analysisUnavailable
          : '';
    const reviewSide = onlineMatch.color;
    $('#online-analysis-list').replaceChildren(
      ...onlineAnalysis.map((item) => {
        const grade = normalizeAnalysisGrade(item);
        const key = retryKeyOf(item);
        const entry = document.createElement('li');
        entry.dataset.grade = grade;
        const copy = element('div', 'analysis-copy', '');
        const badgeRow = element('div', 'analysis-badges', '');
        badgeRow.append(element('span', `review-grade review-grade-${grade}`, text.practice.review.grades[grade]));
        if (fixedRetryKeys.has(key)) {
          badgeRow.append(element('span', 'review-fixed-badge', text.reviewRetry.fixedBadge));
        }
        copy.append(badgeRow, element('p', '', analysisText(item)));
        if (grade !== 'good') {
          const actions = element('div', 'analysis-actions', '');
          const retryBtn = document.createElement('button');
          retryBtn.type = 'button';
          retryBtn.className = 'secondary analysis-retry-btn';
          retryBtn.textContent = text.reviewRetry.button;
          retryBtn.addEventListener('click', () => {
            ctx.openReviewRetry?.(item, reviewSide, {
              opener: retryBtn,
              onSolved: () => {
                fixedRetryKeys.add(key);
                renderOnlineReview();
              },
              onSavedMistake: () => renderOnlineReview(),
            });
          });
          const inMistakes = Boolean(ctx.isAnalysisInMistakes?.(item, reviewSide));
          const mistakeBtn = document.createElement('button');
          mistakeBtn.type = 'button';
          mistakeBtn.className = 'secondary analysis-mistake-btn';
          mistakeBtn.textContent = inMistakes ? text.reviewRetry.inMistakes : text.reviewRetry.addMistake;
          mistakeBtn.disabled = inMistakes;
          mistakeBtn.setAttribute('aria-pressed', String(inMistakes));
          mistakeBtn.addEventListener('click', () => {
            if (ctx.addAnalysisToMistakes?.(item, reviewSide)) renderOnlineReview();
          });
          actions.append(retryBtn, mistakeBtn);
          copy.append(actions);
        }
        entry.append(copy, miniBoard(item.fen));
        return entry;
      }),
    );
  }

  async function runOnlineAnalysis() {
    if (!onlineMatch || onlineMatch.status !== 'ended' || onlineAnalysisStatus === 'running') return;
    if (!ctx.state.engine || typeof ctx.state.engine.analyze !== 'function') return;
    const token = ++onlineAnalysisVersion;
    const targetMatch = onlineMatch;
    const game = targetMatch.game;
    const playerColor = targetMatch.color;
    const facts = targetMatch.review;
    onlineAnalysisStatus = 'running';
    onlineAnalysis = [];
    renderOnlineReview();

    const isCurrent = () =>
      onlineMatch === targetMatch &&
      targetMatch.status === 'ended' &&
      onlineAnalysisStatus === 'running' &&
      onlineAnalysisVersion === token;

    let sawResult = false;
    let sawNull = false;
    const analyze = async (fen) => {
      const result = await ctx.state.engine.analyze(fen);
      if (result && !result.failed) sawResult = true;
      else sawNull = true;
      return result;
    };
    try {
      if (typeof ctx.state.engine.warmup === 'function') {
        const ready = await ctx.state.engine.warmup();
        if (!isCurrent()) return;
        if (ready === false) {
          onlineAnalysisStatus = 'unavailable';
          renderOnlineReview();
          return;
        }
      }
      const { analysis, cancelled, failed } = await analyzeReview({
        game,
        playerColor,
        facts,
        isCurrent,
        analyze,
      });
      if (cancelled || !isCurrent()) return;
      onlineAnalysis = analysis;
      if (analysis.length) onlineAnalysisStatus = 'ready';
      else if (failed > 0 || (sawNull && !sawResult)) onlineAnalysisStatus = 'unavailable';
      else onlineAnalysisStatus = 'ready';
      renderOnlineReview();
    } catch {
      if (!isCurrent()) return;
      onlineAnalysisStatus = 'unavailable';
      renderOnlineReview();
    }
  }

  function renderLocalSetup() {
    const hasSaved = localMatch.hasSavedGame;
    $('#local-resume-box').hidden = !hasSaved;
    if (hasSaved) {
      $('#local-resume-note').textContent = text.localMatch.resumeNotice(localMatch.savedPlies);
    }
    $('#local-start').textContent = hasSaved ? text.localMatch.startNewButton : text.localMatch.startButton;

    $('#local-orientations').replaceChildren(
      ...LOCAL_ORIENTATIONS.map((value) => {
        const spec = text.localMatch.orientations[value];
        return choiceRadio('local-orientation', value, spec.name, spec.detail, draftConfig.orientation === value);
      }),
    );
    $('#local-handicaps').replaceChildren(
      ...LOCAL_HANDICAPS.map((value) =>
        choiceRadio('local-handicap', value, text.localMatch.handicaps[value], '', draftConfig.handicap === value),
      ),
    );
    $('#local-child-sides').replaceChildren(
      ...LOCAL_CHILD_SIDES.map((value) =>
        choiceRadio('local-child-side', value, text.localMatch.childSides[value], '', draftConfig.childSide === value),
      ),
    );
    $('#local-allow-undo').checked = Boolean(draftConfig.allowUndo);
  }

  function renderLocalBoard() {
    const hadFocus = localBoard.contains(document.activeElement);
    const flipped = localMatch.flipped;
    localBoard.classList.toggle('face-to-face', localMatch.rotateBlackPieces);
    renderBoardCoords($('#local-ranks'), $('#local-files'), flipped);
    mountBoardSquares(
      localBoard,
      gridButtons(localMatch.board, {
        selected: localMatch.selected,
        clues: new Set(localMatch.guideSquares),
        squares: flipped ? [...boardSquares].reverse() : boardSquares,
        flipped,
        lastMove: localMatch.lastMove,
        focus: localFocus,
        onSquare: (square) => localTap(square),
        onNavigate: focusLocalSquare,
        label: localSquareLabel,
      }),
    );
    if (hadFocus) localBoard.querySelector(`[data-square="${localFocus}"]`)?.focus({ preventScroll: true });
    const endedByMate = localMatch.ended && localMatch.result?.reason === 'checkmate';
    const lastPlayed = localMatch.lastMove?.to;
    localAnimator.apply(localBoard, localMatch.board, {
      context: `local:${localMatch.config.orientation}:${localMatch.config.handicap}:${flipped}`,
      celebrateSquares: endedByMate && lastPlayed ? [lastPlayed] : [],
    });
  }

  function renderLocalReview() {
    const reviewEl = $('#local-review');
    reviewEl.hidden = !localMatch.ended;
    if (!localMatch.ended) return;
    $('#local-review-side-note').textContent = text.localMatch.reviewSideNote(localMatch.reviewSide);
    fillHighlights($('#local-highlights'), $('#local-highlights-list'), localMatch.highlights);
    const list = $('#local-review-list');
    if (!localMatch.review.length) {
      list.replaceChildren(element('li', 'no-facts', text.practice.review.none));
    } else {
      list.replaceChildren(
        ...localMatch.review.map((fact) => {
          const item = document.createElement('li');
          item.append(element('p', '', factText(fact)), miniBoard(fact.fen));
          return item;
        }),
      );
    }
    const analysisPanel = $('#local-analysis');
    const status = localMatch.analysisStatus;
    const showAnalysis = status === 'running' || status === 'unavailable' || localMatch.analysis.length > 0;
    analysisPanel.hidden = !showAnalysis;
    if (!showAnalysis) {
      $('#local-analysis-status').textContent = '';
      $('#local-analysis-list').replaceChildren();
      return;
    }
    $('#local-analysis-status').textContent =
      status === 'running'
        ? text.localMatch.analysisRunning
        : status === 'unavailable'
          ? text.localMatch.analysisUnavailable
          : '';
    const reviewSide = localMatch.reviewSide;
    $('#local-analysis-list').replaceChildren(
      ...localMatch.analysis.map((item) => {
        const grade = normalizeAnalysisGrade(item);
        const key = retryKeyOf(item);
        const entry = document.createElement('li');
        entry.dataset.grade = grade;
        const copy = element('div', 'analysis-copy', '');
        const badgeRow = element('div', 'analysis-badges', '');
        badgeRow.append(element('span', `review-grade review-grade-${grade}`, text.practice.review.grades[grade]));
        if (fixedRetryKeys.has(key)) {
          badgeRow.append(element('span', 'review-fixed-badge', text.reviewRetry.fixedBadge));
        }
        copy.append(badgeRow, element('p', '', analysisText(item)));
        if (grade !== 'good') {
          const actions = element('div', 'analysis-actions', '');
          const retryBtn = document.createElement('button');
          retryBtn.type = 'button';
          retryBtn.className = 'secondary analysis-retry-btn';
          retryBtn.textContent = text.reviewRetry.button;
          retryBtn.addEventListener('click', () => {
            ctx.openReviewRetry?.(item, reviewSide, {
              opener: retryBtn,
              onSolved: () => {
                fixedRetryKeys.add(key);
                renderLocalReview();
              },
              onSavedMistake: () => renderLocalReview(),
            });
          });
          const inMistakes = Boolean(ctx.isAnalysisInMistakes?.(item, reviewSide));
          const mistakeBtn = document.createElement('button');
          mistakeBtn.type = 'button';
          mistakeBtn.className = 'secondary analysis-mistake-btn';
          mistakeBtn.textContent = inMistakes ? text.reviewRetry.inMistakes : text.reviewRetry.addMistake;
          mistakeBtn.disabled = inMistakes;
          mistakeBtn.setAttribute('aria-pressed', String(inMistakes));
          mistakeBtn.addEventListener('click', () => {
            if (ctx.addAnalysisToMistakes?.(item, reviewSide)) renderLocalReview();
          });
          actions.append(retryBtn, mistakeBtn);
          copy.append(actions);
        }
        entry.append(copy, miniBoard(item.fen));
        return entry;
      }),
    );
  }

  function renderLocal() {
    $('#local-setup').hidden = localMatch.started;
    $('#local-game').hidden = !localMatch.started;
    if (!localMatch.started) {
      renderLocalSetup();
      return;
    }
    renderLocalBoard();
    const orientationName = text.localMatch.orientations[localMatch.config.orientation]?.name || '';
    const handicapName = text.localMatch.handicaps[localMatch.config.handicap] || '';
    $('#local-caption').textContent = text.localMatch.caption(orientationName, handicapName);
    $('#local-status').textContent = localMatch.statusText;
    $('#local-message').textContent = localMatch.feedback === localMatch.resultText ? '' : localMatch.feedback;
    $('#local-again').hidden = !localMatch.ended;
    $('#local-claim').hidden = !localMatch.claimable;
    $('#local-undo').hidden = localMatch.ended || !localMatch.config.allowUndo;
    $('#local-undo').disabled = !localMatch.canUndo;
    $('#local-restart').hidden = localMatch.ended;
    $('#local-resign').hidden = localMatch.ended;
    renderLocalReview();
  }

  function syncModeTabs() {
    const inGame = Boolean(onlineMatch) || Boolean(localMatch.started);
    $('#online-tabs').hidden = inGame;
    const isLocal = activeMode === 'local';
    $('#online-panel-local').hidden = !isLocal;
    $('#online-panel-remote').hidden = isLocal;
    for (const [mode, id] of [
      ['local', '#online-tab-local'],
      ['remote', '#online-tab-remote'],
    ]) {
      const btn = $(id);
      if (!btn) continue;
      const selected = activeMode === mode;
      btn.setAttribute('aria-selected', selected ? 'true' : 'false');
      btn.tabIndex = selected ? 0 : -1;
    }
  }

  function syncLocalShortcut() {
    const shortcut = $('#online-local-shortcut');
    if (!shortcut) return;
    const needsFallback = !$('#online-https-note').hidden || !$('#online-offline-note').hidden;
    shortcut.hidden = Boolean(onlineMatch || onlineConnecting) || !needsFallback;
  }

  function syncHttpsNotice() {
    const note = $('#online-https-note');
    if (!note) return;
    note.hidden = !needsSecureRelay(window.location.protocol, onlineServerInput.value);
    syncLocalShortcut();
  }

  function syncOfflineNotice() {
    const note = $('#online-offline-note');
    if (!note) return;
    const isOffline = ctx.state.pwa ? !ctx.state.pwa.online : navigator.onLine === false;
    note.hidden = !isOffline;
    syncLocalShortcut();
  }

  function applyLobbyCopy() {
    $('#online-setup-tag').textContent = familyMode ? text.online.familyTag : text.online.setupTag;
    $('#online-setup-heading').textContent = familyMode ? text.online.familyHeading : text.online.setupHeading;
    $('#online-setup-intro').textContent = familyMode ? text.online.familyIntro : text.online.setupIntro;
  }

  function renderWaitingRoom(match) {
    $('#online-waiting-status').textContent = match.localReconnecting
      ? text.online.feedback.reconnecting
      : match.peerReconnecting
        ? text.online.feedback.peerReconnecting
        : text.online.waiting;
    $('#online-room-code').replaceChildren(
      ...String(match.room)
        .split('')
        .map((ch) => element('span', 'code-tile', ch)),
    );
    const inviteUrl = currentInviteUrl();
    const qrWrap = $('#online-qr-wrap');
    if (inviteUrl && qrWrap) {
      if (inviteUrl !== lastQrUrl) {
        lastQrUrl = inviteUrl;
        const svg = createQrSvg(inviteUrl, { label: text.online.qrLabel });
        if (svg) $('#online-qr').replaceChildren(svg);
        else $('#online-qr').replaceChildren();
      }
      qrWrap.hidden = !$('#online-qr').childElementCount;
    } else if (qrWrap) {
      qrWrap.hidden = true;
    }
    const canShare = Boolean(inviteUrl && typeof navigator.share === 'function');
    const shareBtn = $('#online-share');
    const copyBtn = $('#online-copy');
    shareBtn.hidden = !canShare;
    copyBtn.className = canShare ? 'secondary' : 'primary';
    const fallbackWrap = $('#online-link-fallback');
    fallbackWrap.hidden = !onlineLinkFallback;
    if (onlineLinkFallback) $('#online-link-text').value = onlineLinkFallback;
    $('#online-copy-status').textContent = onlineCopyStatus;
  }

  function renderOnline(options = null) {
    let focusJoin = false;
    let hasInviteRoom = false;
    if (options && typeof options === 'object') {
      if ('family' in options) familyMode = Boolean(options.family);
      const cleanRoom = typeof options.room === 'string' ? sanitizeRoomCode(options.room) : '';
      if (isValidRoomCode(cleanRoom)) {
        hasInviteRoom = true;
        activeMode = 'remote';
        if (!onlineMatch) {
          onlineRoomInput.value = cleanRoom;
          onlineCharHint = false;
          const rawServer = typeof options.server === 'string' ? options.server : '';
          const invitedServer = normalizeRelayUrl(rawServer);
          if (invitedServer && !needsSecureRelay(window.location.protocol, invitedServer)) {
            onlineServerInput.value = invitedServer;
            onlineRoomNotice = text.online.prefilledRoomWithServer(cleanRoom, relayHostLabel(invitedServer));
          } else {
            onlineRoomNotice = text.online.prefilledRoom(cleanRoom);
          }
          onlineError = '';
          focusJoin = true;
        }
      } else if ('family' in options) {
        if (familyMode && !onlineMatch && !onlineConnecting) {
          activeMode = 'local';
        } else if (!familyMode && !localMatch.started) {
          activeMode = 'remote';
        }
        onlineRoomNotice = '';
      }
    }

    if (!restoreChecked && !onlineMatch && !onlineConnecting && !hasInviteRoom && activeMode === 'remote') {
      restoreChecked = true;
      const saved = readTabSession();
      if (saved) {
        restoreTabSession(saved);
        return;
      }
    }

    if (!ctx.state.switching && !ctx.state.frozen && localMatch.suspended) {
      localMatch.resume();
    }
    applyLobbyCopy();
    syncModeTabs();
    renderLocal();

    const match = onlineMatch;
    $('#online-setup').hidden = Boolean(match);
    $('#online-waiting').hidden = !match || match.status !== 'waiting';
    $('#online-game').hidden = !match || match.status === 'waiting';
    for (const button of [$('#online-create'), $('#online-join')]) button.disabled = onlineConnecting;
    $('#online-connecting-row').hidden = !onlineConnecting;
    $('#online-room-char-hint').hidden = !onlineCharHint;
    $('#online-room-notice').hidden = !onlineRoomNotice;
    $('#online-room-notice').textContent = onlineRoomNotice;
    $('#online-error').textContent = onlineConnecting ? onlineError || text.online.connecting : onlineError;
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
    if (focusJoin) {
      queueMicrotask(() => $('#online-join')?.focus({ preventScroll: true }));
    }
    if (!match) return;
    if (match.status === 'waiting') {
      renderWaitingRoom(match);
      return;
    }

    renderOnlineBoard();
    const turnPill = $('#online-turn-pill');
    if (turnPill) {
      turnPill.textContent = match.statusText;
      turnPill.dataset.state =
        match.status === 'ended'
          ? 'ended'
          : match.status === 'offline' || match.localReconnecting || match.peerReconnecting
            ? 'warn'
            : match.playerTurn
              ? match.inCheck
                ? 'check'
                : 'you'
              : 'wait';
    }
    $('#online-status').textContent = match.statusText;
    $('#online-message').textContent =
      match.feedback === match.resultText || match.feedback === match.statusText ? '' : match.feedback;
    const moveText = match.moves.length ? ` · ${text.online.moveCount(match.moveNumber)}` : '';
    $('#online-caption').textContent =
      `${text.online.youAre(match.color)} · ${text.online.room(match.room)}${moveText}`;
    const connLabel = match.localReconnecting
      ? text.online.reconnectingShort
      : match.peerReconnecting
        ? text.online.peerReconnectingShort
        : onlineConnection?.connected
          ? text.online.connected
          : text.online.disconnected;
    $('#online-meta').textContent = `${connLabel} · ${text.online.room(match.room)}`;

    $('#online-reconnect-bar').hidden = !match.localReconnecting;

    // Incoming collaborative requests (positioned prominently at top of panel).
    $('#online-restart-request').hidden = !match.incomingRestart;
    $('#online-restart-text').textContent = match.incomingRestartSwap
      ? text.online.rematchIncoming
      : text.online.restartIncoming;
    $('#online-accept-restart').textContent = match.incomingRestartSwap
      ? text.online.acceptRematch
      : text.online.acceptRestart;
    $('#online-draw-request').hidden = !match.incomingDrawOffer;
    $('#online-undo-request').hidden = !match.incomingUndo;

    // Primary actions
    const isEnded = match.status === 'ended';
    const isPlaying = match.status === 'playing';
    const isOffline = match.status === 'offline';

    const rematchBtn = $('#online-rematch');
    rematchBtn.hidden = !isEnded;
    rematchBtn.disabled = match.pendingRestart || match.localReconnecting;
    rematchBtn.textContent =
      match.pendingRestart && match.pendingRestartSwap ? text.online.rematchPending : text.online.rematch;

    $('#online-back-lobby').hidden = !isOffline;
    $('#online-claim').hidden = !match.claimable;

    // Everyday friendly tools (undo + draw offer)
    const undoBtn = $('#online-undo');
    undoBtn.hidden = !isPlaying || (!match.canRequestUndo && !match.pendingUndo);
    undoBtn.disabled = !match.canRequestUndo;
    setButtonContent(undoBtn, 'undo', match.pendingUndo ? text.online.undoPending : text.online.undo);

    const drawOfferBtn = $('#online-offer-draw');
    drawOfferBtn.hidden = !isPlaying || match.moves.length === 0;
    drawOfferBtn.disabled = !match.canOfferDraw;
    drawOfferBtn.textContent = match.pendingDrawOffer ? text.online.offerDrawPending : text.online.offerDraw;
    $('#online-friendly-tools').hidden = undoBtn.hidden && drawOfferBtn.hidden;

    // Lower tools (restart, resign, leave)
    const restartBtn = $('#online-restart');
    restartBtn.hidden = !isPlaying && !isEnded;
    restartBtn.disabled = match.pendingRestart || match.localReconnecting;
    restartBtn.textContent =
      match.pendingRestart && !match.pendingRestartSwap ? text.online.restartPending : text.online.restart;
    $('#online-resign').hidden = !isPlaying;
    $('#online-leave').hidden = isOffline;

    renderOnlineReview();
  }

  function resetOnline() {
    connectAttemptId++;
    clearReconnectLoop();
    clearTabSession();
    cancelOnlineAnalysis();
    const match = onlineMatch;
    const connection = onlineConnection;
    onlineMatch = null;
    onlineConnection = null;
    onlineServerUrl = '';
    onlineConnecting = false;
    onlineError = '';
    onlineCopyStatus = '';
    onlineLinkFallback = '';
    onlineCharHint = false;
    onlineFocus = 'a1';
    lastQrUrl = '';
    boardAnimator.reset();
    match?.close();
    if (!match) connection?.close();
    renderOnline();
  }

  function cancelConnecting() {
    if (!onlineConnecting) return;
    connectAttemptId++;
    const connection = onlineConnection;
    onlineConnection = null;
    onlineConnecting = false;
    onlineError = '';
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

  function handleLobbyMessage(message, attempt) {
    if (attempt !== connectAttemptId) return;
    if (message.type === 'created' || message.type === 'joined') {
      onlineConnecting = false;
      onlineMatch = new OnlineMatch({
        connection: onlineConnection,
        color: message.color,
        room: message.room,
        token: typeof message.token === 'string' ? message.token : '',
        onChange: () => {
          announceOnlineChange();
          if (!$('#online-view').hidden) {
            renderedDuringTap = true;
            renderOnline();
          }
        },
        onDisconnect: (m) => startAutoReconnect(m),
      });
      onlineFocus = message.color === 'b' ? 'h8' : 'a1';
      onlineSoundPly = 0;
      onlineEndPlayed = false;
      onlineError = '';
      onlineCopyStatus = '';
      onlineLinkFallback = '';
      onlineRoomNotice = '';
      onlineCharHint = false;
      lastQrUrl = '';
      writeTabSession(onlineMatch, onlineServerUrl);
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
    const code = extractRoomCode(onlineRoomInput.value);
    if (code && code !== onlineRoomInput.value) onlineRoomInput.value = code;
    if (kind === 'join' && !isValidRoomCode(code)) {
      onlineError = text.online.roomIncomplete;
      renderOnline();
      return;
    }
    saveOnlineServer(ctx.state.rawStorage, url);
    onlineServerUrl = url;
    onlineError = '';
    onlineCopyStatus = '';
    onlineLinkFallback = '';
    onlineRoomNotice = '';
    onlineCharHint = false;
    onlineConnecting = true;
    const attempt = ++connectAttemptId;
    renderOnline();
    const connection = new OnlineConnection(url);
    onlineConnection = connection;
    try {
      await connection.open();
    } catch (error) {
      if (attempt !== connectAttemptId) return;
      onlineConnection = null;
      onlineConnecting = false;
      onlineError = /超时/.test(error.message) ? text.online.connectionTimeout : text.online.connectionFailed;
      renderOnline();
      return;
    }
    if (attempt !== connectAttemptId) {
      connection.close();
      return;
    }
    // Keep onlineConnecting = true until the server answers created/joined/error.
    connection.onMessage = (message) => handleLobbyMessage(message, attempt);
    connection.onClose = () => {
      if (attempt !== connectAttemptId || onlineMatch) return;
      onlineConnection = null;
      onlineConnecting = false;
      if (!onlineError) onlineError = text.online.feedback.connectionClosed;
      renderOnline();
    };
    connection.onError = () => {
      if (attempt !== connectAttemptId || onlineMatch) return;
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

  function readDraftConfig() {
    draftConfig = {
      orientation: document.querySelector('input[name="local-orientation"]:checked')?.value || draftConfig.orientation,
      handicap: document.querySelector('input[name="local-handicap"]:checked')?.value || draftConfig.handicap,
      childSide: document.querySelector('input[name="local-child-side"]:checked')?.value || draftConfig.childSide,
      allowUndo: Boolean($('#local-allow-undo')?.checked),
    };
    return { ...draftConfig };
  }

  function setActiveMode(mode) {
    if (mode !== 'local' && mode !== 'remote') return;
    if (onlineMatch || onlineConnecting || localMatch.started) return;
    activeMode = mode;
    renderOnline();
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
    localDrag = attachDrag(localBoard, {
      canStart: (square) =>
        !ctx.state.frozen &&
        !ctx.state.switching &&
        localMatch.started &&
        !localMatch.ended &&
        localMatch.board.pieceAt(square)?.color === localMatch.turn,
      piece: (square) => localMatch.board.pieceAt(square),
      version: () => localMatch.version,
      select: (square) => localTap(square),
      drop: (from, to) => {
        localAnimator.skipSlide();
        localTap(to);
      },
    });
  }

  function bindEvents() {
    const tabButtons = [$('#online-tab-local'), $('#online-tab-remote')];
    for (const btn of tabButtons) {
      btn.addEventListener('click', () => setActiveMode(btn.dataset.onlineMode));
      btn.addEventListener('keydown', (event) => {
        const index = tabButtons.indexOf(btn);
        let nextIndex = null;
        if (event.key === 'ArrowRight' || event.key === 'ArrowLeft') {
          nextIndex = (index + (event.key === 'ArrowRight' ? 1 : -1) + tabButtons.length) % tabButtons.length;
        } else if (event.key === 'Home') {
          nextIndex = 0;
        } else if (event.key === 'End') {
          nextIndex = tabButtons.length - 1;
        }
        if (nextIndex === null) return;
        event.preventDefault();
        const target = tabButtons[nextIndex];
        setActiveMode(target.dataset.onlineMode);
        target.focus({ preventScroll: true });
      });
    }

    $('#local-setup').addEventListener('change', () => {
      readDraftConfig();
    });
    $('#local-resume').addEventListener('click', () => {
      if (ctx.state.switching || ctx.state.frozen) return;
      if (localMatch.suspended) localMatch.resume();
      localAnimator.reset();
      if (localMatch.resumeSaved()) {
        draftConfig = { ...localMatch.config };
        localFocus = localMatch.flipped ? 'h8' : 'a1';
        renderOnline();
      }
    });
    $('#local-start').addEventListener('click', () => {
      if (ctx.state.switching || ctx.state.frozen) return;
      if (localMatch.suspended) localMatch.resume();
      const config = readDraftConfig();
      localAnimator.reset();
      localMatch.start(config);
      localFocus = localMatch.flipped ? 'h8' : 'a1';
      renderOnline();
    });
    $('#local-undo').addEventListener('click', () => {
      if (ctx.state.switching || ctx.state.frozen) return;
      localAnimator.skipSlide({ silent: true });
      localMatch.undo();
      renderOnline();
    });
    $('#local-claim').addEventListener('click', () => {
      if (ctx.state.switching || ctx.state.frozen) return;
      if (localMatch.claimDraw()) {
        ctx.state.feedback.play('draw');
        renderOnline();
      }
    });
    $('#local-resign').addEventListener('click', () => {
      if (ctx.state.switching || ctx.state.frozen) return;
      if (!localMatch.started || localMatch.ended) return;
      if (!window.confirm(text.localMatch.confirmResign(localMatch.turn))) return;
      localMatch.resign();
      ctx.state.feedback.play('lose');
      renderOnline();
    });
    $('#local-restart').addEventListener('click', () => {
      if (ctx.state.switching || ctx.state.frozen) return;
      if (localMatch.moves.length && !window.confirm(text.localMatch.confirmRestart)) return;
      localAnimator.reset();
      localMatch.restart();
      localFocus = localMatch.flipped ? 'h8' : 'a1';
      renderOnline();
    });
    $('#local-again').addEventListener('click', () => {
      if (ctx.state.switching || ctx.state.frozen) return;
      localAnimator.reset();
      localMatch.restart();
      localFocus = localMatch.flipped ? 'h8' : 'a1';
      renderOnline();
    });
    $('#local-back-setup').addEventListener('click', () => {
      localDrag?.cancel();
      localAnimator.reset();
      localMatch.close();
      draftConfig = { ...localMatch.config };
      renderOnline();
    });

    $('#online-create').addEventListener('click', () => startOnline('create'));
    $('#online-join-form').addEventListener('submit', (event) => {
      event.preventDefault();
      startOnline('join');
    });
    $('#online-cancel-connect').addEventListener('click', () => cancelConnecting());
    $('#online-switch-local').addEventListener('click', () => setActiveMode('local'));
    onlineServerInput.addEventListener('input', () => syncHttpsNotice());
    onlineRoomInput.addEventListener('input', () => {
      const raw = onlineRoomInput.value;
      onlineCharHint = hasConfusingRoomChars(raw);
      const clean = extractRoomCode(raw);
      if (clean !== raw) onlineRoomInput.value = clean;
      $('#online-room-char-hint').hidden = !onlineCharHint;
      if (onlineRoomNotice) {
        onlineRoomNotice = '';
        $('#online-room-notice').hidden = true;
      }
    });
    $('#online-cancel').addEventListener('click', () => resetOnline());
    $('#online-share').addEventListener('click', async () => {
      if (!onlineMatch || typeof navigator.share !== 'function') return;
      const inviteUrl = currentInviteUrl();
      try {
        await navigator.share({
          title: text.online.shareTitle,
          text: text.online.shareText(onlineMatch.room),
          url: inviteUrl,
        });
        onlineCopyStatus = text.online.shared;
        onlineLinkFallback = '';
      } catch (error) {
        if (error?.name === 'AbortError') return;
        const ok = await copyToClipboard(inviteUrl);
        onlineCopyStatus = ok ? text.online.linkCopied : text.online.linkCopyFailed;
        onlineLinkFallback = ok ? '' : inviteUrl;
      }
      renderOnline();
    });
    $('#online-copy').addEventListener('click', async () => {
      if (!onlineMatch) return;
      const ok = await copyToClipboard(onlineMatch.room);
      onlineCopyStatus = ok ? text.online.copied : text.online.copyFailed;
      onlineLinkFallback = '';
      renderOnline();
    });
    $('#online-copy-link').addEventListener('click', async () => {
      if (!onlineMatch) return;
      const inviteUrl = currentInviteUrl();
      const ok = await copyToClipboard(inviteUrl);
      onlineCopyStatus = ok ? text.online.linkCopied : text.online.linkCopyFailed;
      onlineLinkFallback = ok ? '' : inviteUrl;
      renderOnline();
      if (!ok) $('#online-link-text')?.select?.();
    });
    $('#online-link-text').addEventListener('click', (event) => event.target.select?.());
    $('#online-reconnect-now').addEventListener('click', () => attemptReconnectNow());
    $('#online-claim').addEventListener('click', () => {
      onlineMatch?.claimDraw();
      renderOnline();
    });
    $('#online-undo').addEventListener('click', () => {
      onlineMatch?.requestUndo();
      renderOnline();
    });
    $('#online-offer-draw').addEventListener('click', () => {
      onlineMatch?.offerDraw();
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
    $('#online-rematch').addEventListener('click', () => {
      onlineMatch?.rematch();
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
    $('#online-accept-draw').addEventListener('click', () => {
      onlineMatch?.answerDraw(true);
      renderOnline();
    });
    $('#online-decline-draw').addEventListener('click', () => {
      onlineMatch?.answerDraw(false);
      renderOnline();
    });
    $('#online-accept-undo').addEventListener('click', () => {
      onlineMatch?.answerUndo(true);
      renderOnline();
    });
    $('#online-decline-undo').addEventListener('click', () => {
      onlineMatch?.answerUndo(false);
      renderOnline();
    });
    $('#online-back-lobby').addEventListener('click', () => resetOnline());
    $('#online-leave').addEventListener('click', () => leaveOnline());
    $('#online-run-analysis').addEventListener('click', () => runOnlineAnalysis());

    // Immediately retry reconnect when returning from another app (e.g. WeChat) or regaining network.
    const triggerImmediateReconnect = () => {
      if (document.visibilityState === 'hidden') return;
      if (onlineMatch?.localReconnecting) attemptReconnectNow();
    };
    window.addEventListener('online', triggerImmediateReconnect);
    document.addEventListener('visibilitychange', triggerImmediateReconnect);
  }

  return {
    fillText,
    render: renderOnline,
    syncOfflineNotice,
    isBusy: () => Boolean(onlineMatch || onlineConnection || onlineConnecting),
    isMatchActive: () => Boolean(onlineMatch && (onlineMatch.status === 'playing' || onlineMatch.status === 'waiting')),
    flushLocal: () => localMatch.flush(),
    suspendLocal: () => localMatch.suspend(),
    cancelDrag: () => {
      onlineDrag?.cancel();
      localDrag?.cancel();
    },
    // Leaving the online view cancels a live remote room and any background analysis.
    onHide: () => {
      onlineDrag?.cancel();
      localDrag?.cancel();
      localMatch.cancelAnalysis();
      cancelOnlineAnalysis();
      if (onlineMatch || onlineConnection || onlineConnecting) resetOnline();
    },
    bindDrag,
    bindEvents,
  };
}
