// Online match lobby, waiting room, game board, and offline Pass & Play family
// match UI. Match state stays in match.js and local-match.js; this view only
// renders and forwards player actions.
import { pieces } from '../courses.js';
import { text } from '../text.js?v=editorial-v4';
import { loadOnlineServer, saveOnlineServer, normalizeAnalysisGrade } from '../storage.js';
import { OnlineConnection, DEFAULT_RELAY_URL, normalizeRelayUrl, needsSecureRelay } from '../online.js';
import { OnlineMatch } from '../match.js';
import {
  LocalMatch,
  LOCAL_ORIENTATIONS,
  LOCAL_HANDICAPS,
  LOCAL_CHILD_SIDES,
  sanitizeRoomCode,
  isValidRoomCode,
  buildInviteUrl,
} from '../local-match.js';
import { sfxForMove } from '../feedback.js';
import { $, element, setButtonContent, fillHighlights } from './dom.js';
import {
  boardSquares,
  gridButtons,
  renderBoardCoords,
  attachDrag,
  miniBoard,
  askPromotion,
  createBoardAnimator,
} from './board-view.js';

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

export function createOnlineView(ctx) {
  let onlineConnection = null;
  let onlineMatch = null;
  // Sound bookkeeping: last ply heard and whether the end cue already played.
  let onlineSoundPly = 0;
  let onlineEndPlayed = false;
  let onlineConnecting = false;
  let onlineError = '';
  let onlineCopyStatus = '';
  let onlineRoomNotice = '';
  let onlineFocus = 'a1';
  let onlineDrag = null;
  let familyMode = false;
  let activeMode = 'remote';

  let localFocus = 'a1';
  let localDrag = null;
  const fixedRetryKeys = new Set();
  const boardAnimator = createBoardAnimator();
  const localAnimator = createBoardAnimator();

  const retryKeyOf = (item) => `${item?.fen || ''}|${item?.played?.from || ''}${item?.played?.to || ''}`;

  const localMatch = new LocalMatch(ctx.state.storage, ctx.state.engine, {
    onChange: () => {
      if (!$('#online-view')?.hidden) renderOnline();
    },
  });
  let draftConfig = { ...localMatch.config };

  const onlineSquares = () => (onlineMatch?.color === 'b' ? [...boardSquares].reverse() : boardSquares);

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
    $('#online-create').textContent = text.online.create;
    $('#online-room-label').textContent = text.online.roomCode;
    $('#online-room').placeholder = text.online.roomPlaceholder;
    $('#online-join').textContent = text.online.join;
    $('#online-waiting-tag').textContent = text.online.setupTag;
    $('#online-waiting-status').textContent = text.online.waiting;
    $('#online-waiting-hint').textContent = text.online.waitingHint;
    setButtonContent($('#online-copy'), 'copy', text.online.copy);
    setButtonContent($('#online-copy-link'), 'copy', text.online.copyLink);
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

  function focusLocalSquare(square) {
    localFocus = square;
    for (const button of localBoard.children) button.tabIndex = button.dataset.square === square ? 0 : -1;
    localBoard.querySelector(`[data-square="${square}"]`)?.focus({ preventScroll: true });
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

  function localTap(square, promotion) {
    if (ctx.state.switching || ctx.state.frozen) return;
    if (localMatch.suspended) localMatch.resume();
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
    renderOnline();
    focusLocalSquare(localMatch.selected || square);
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
    localBoard.replaceChildren(
      ...gridButtons(localMatch.board, {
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
    localAnimator.apply(localBoard, localMatch.board, {
      context: `local:${localMatch.config.orientation}:${localMatch.config.handicap}:${flipped}`,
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
    let focusJoin = false;
    if (options && typeof options === 'object') {
      if ('family' in options) familyMode = Boolean(options.family);
      const cleanRoom = typeof options.room === 'string' ? sanitizeRoomCode(options.room) : '';
      if (isValidRoomCode(cleanRoom)) {
        activeMode = 'remote';
        if (!onlineMatch) {
          onlineRoomInput.value = cleanRoom;
          onlineRoomNotice = text.online.prefilledRoom(cleanRoom);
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
    $('#online-room-notice').hidden = !onlineRoomNotice;
    $('#online-room-notice').textContent = onlineRoomNotice;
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
    if (focusJoin) {
      queueMicrotask(() => $('#online-join')?.focus({ preventScroll: true }));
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
      onlineRoomNotice = '';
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
    const code = sanitizeRoomCode(onlineRoomInput.value);
    if (kind === 'join' && !isValidRoomCode(code)) {
      onlineError = text.online.errors['room-not-found'];
      renderOnline();
      return;
    }
    saveOnlineServer(ctx.state.rawStorage, url);
    onlineError = '';
    onlineCopyStatus = '';
    onlineRoomNotice = '';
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
      localAnimator.skipSlide();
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
    $('#online-join').addEventListener('click', () => startOnline('join'));
    onlineServerInput.addEventListener('input', () => syncHttpsNotice());
    onlineRoomInput.addEventListener('input', () => {
      const clean = sanitizeRoomCode(onlineRoomInput.value);
      if (clean !== onlineRoomInput.value) onlineRoomInput.value = clean;
      if (onlineRoomNotice) {
        onlineRoomNotice = '';
        $('#online-room-notice').hidden = true;
      }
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
    $('#online-copy-link').addEventListener('click', async () => {
      if (!onlineMatch) return;
      const inviteUrl = buildInviteUrl({
        origin: window.location.origin,
        pathname: window.location.pathname,
        room: onlineMatch.room,
        mode: 'family',
      });
      try {
        if (!inviteUrl || !navigator.clipboard) throw new Error('clipboard unavailable');
        await navigator.clipboard.writeText(inviteUrl);
        onlineCopyStatus = text.online.linkCopied;
      } catch {
        onlineCopyStatus = text.online.linkCopyFailed;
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
    flushLocal: () => localMatch.flush(),
    suspendLocal: () => localMatch.suspend(),
    cancelDrag: () => {
      onlineDrag?.cancel();
      localDrag?.cancel();
    },
    // Leaving the online view cancels a live remote room and any background local analysis.
    onHide: () => {
      onlineDrag?.cancel();
      localDrag?.cancel();
      localMatch.cancelAnalysis();
      if (onlineMatch || onlineConnection) resetOnline();
    },
    bindDrag,
    bindEvents,
  };
}
