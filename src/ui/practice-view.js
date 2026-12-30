// Computer practice page: setup card, game panel, board, idle hint timer and
// end-of-game review rendering. Game state itself stays in the practice module.
import { pieces } from '../courses.js';
import { text } from '../text.js?v=editorial-v4';
import { loadPracticeHistory, normalizeAnalysisGrade } from '../storage.js';
import { sfxForMove } from '../feedback.js';
import { createPieceSvg } from '../pieces-svg.js';
import { causalForPracticeHang } from '../causal.js';
import { OPPONENTS, PRACTICE_SCENARIOS, opponentByRadioValue, resolveOpponent } from '../practice-scenarios.js';
import { $, element, setButtonContent, stopSpeaking, fillHighlights, historyResult } from './dom.js';
import {
  boardSquares,
  gridButtons,
  mountBoardSquares,
  renderBoardCoords,
  attachDrag,
  miniBoard,
  askPromotion,
  createBoardAnimator,
  renderCausalOverlay,
  clearCausalOverlay,
} from './board-view.js';

const practiceBoard = $('#practice-board');
const promotionDialog = $('#promotion-dialog');
const practiceSpeakButton = $('#practice-speak');

function practiceSquareLabel(square, occupant, isTarget, isClue, isLastMove) {
  const piece = occupant
    ? `${occupant.color === 'w' ? text.white : text.black}${pieces[occupant.type].name}`
    : text.empty;
  return `${square}，${piece}${isClue ? text.practice.destination : ''}${isLastMove ? text.practice.lastMoveSquare : ''}`;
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

export function createPracticeView(ctx) {
  let practiceFocus = 'a1';
  let practiceIdleTimer = null;
  let practiceCompanionState = 'setup';
  let practiceDrag = null;
  let renderedDuringTap = false;
  let lastStampedGameId = null;
  let practiceMode = ctx.state.practice?.settings?.scenarioId ? 'mini' : 'full';
  let selectedScenarioId = ctx.state.practice?.settings?.scenarioId || PRACTICE_SCENARIOS[1].id;
  let selectedSide = ctx.state.practice?.settings?.side || 'w';
  let selectedOpponentId = resolveOpponent(ctx.state.practice?.settings).id;
  const fixedRetryKeys = new Set();
  const boardAnimator = createBoardAnimator();

  const retryKeyOf = (item) => `${item?.fen || ''}|${item?.played?.from || ''}${item?.played?.to || ''}`;

  function fillText() {
    $('#practice-setup-tag').textContent = text.practice.setupTag;
    $('#practice-setup-heading').textContent = text.practice.setupHeading;
    $('#practice-setup-intro').textContent = text.practice.setupIntro;
    $('#practice-mode-tabs')?.setAttribute('aria-label', text.practice.modeLabel);
    const fullTab = $('#practice-mode-full');
    const miniTab = $('#practice-mode-mini');
    if (fullTab) fullTab.textContent = text.practice.modes.full;
    if (miniTab) miniTab.textContent = text.practice.modes.mini;
    const scenarioLabel = $('#practice-scenario-label');
    if (scenarioLabel) scenarioLabel.textContent = text.practice.scenarioLabel;
    $('#practice-side-label').textContent = text.practice.side;
    $('#practice-combo-label').textContent = text.practice.combo;
    $('#practice-start').textContent = text.practice.start;
    setButtonContent($('#practice-hint'), 'hint', text.practice.hint);
    $('#practice-claim').textContent = text.practice.claim;
    $('#practice-end').textContent = text.practice.end;
    setButtonContent($('#practice-restart'), 'restart', text.practice.restart);
    $('#practice-retry').textContent = text.practice.retry;
    $('#practice-again').textContent = text.practice.review.again;
    $('#practice-change-setup').textContent = text.practice.changeSetup;
    $('#practice-review-title').textContent = text.practice.review.title;
    $('#practice-analysis-title').textContent = text.practice.review.analysisTitle;
    $('#practice-last-analysis-title').textContent = text.practice.review.analysisTitle;
    $('#practice-highlights-title').textContent = text.practice.highlights.title;
    $('#practice-last-highlights-title').textContent = text.practice.highlights.title;
    $('#practice-last-title').textContent = text.practice.history.lastTitle;
    setButtonContent(practiceSpeakButton, 'speak', text.button.speak);
    practiceSpeakButton.hidden = false;
    syncSpeakButton();
  }

  function practiceResultEvent() {
    const practice = ctx.state.practice;
    if (practice.result?.winner === practice.settings.side) return 'practice-win';
    if (practice.result?.winner === null) {
      return practice.result.reason === 'early' || practice.result.reason === 'claim'
        ? 'practice-early'
        : 'practice-draw';
    }
    return 'practice-lose';
  }

  // Announces phase changes (thinking, turn, end) only when the phase really changed.
  function syncPracticeCompanion() {
    const practice = ctx.state.practice;
    let state;
    if (!practice.started) state = 'setup';
    else if (practice.ended) state = `ended:${practice.gameId || ''}`;
    else if (practice.thinking) state = 'thinking';
    else if (practice.playerTurn) state = 'turn';
    else state = 'waiting';
    if (state === practiceCompanionState) return;
    const previous = practiceCompanionState;
    practiceCompanionState = state;
    if (state === 'setup') return;
    if (state === 'thinking') {
      ctx.showCompanion('practice', 'practice-thinking');
    } else if (state === 'turn') {
      ctx.showCompanion('practice', 'practice-turn');
    } else if (state.startsWith('ended:')) {
      const kind = practiceResultEvent();
      ctx.recordEvent('practice-end', {
        winner: practice.result?.winner ?? null,
        reason: practice.result?.reason,
        plies: practice.moves.length,
      });
      ctx.showCompanion('practice', kind, { highlights: practice.highlights });
      if (kind === 'practice-win') ctx.state.feedback.play('win');
      else if (kind === 'practice-draw') ctx.state.feedback.play('draw');
      else if (kind === 'practice-lose') ctx.state.feedback.play('lose');
    } else if (previous !== 'thinking') {
      ctx.showCompanion('practice', 'practice-moved');
      ctx.state.feedback.play(sfxForMove(practice.lastMoveFacts));
    }
  }

  function announcePracticeTap(result) {
    const practice = ctx.state.practice;
    switch (result?.status) {
      case 'select':
        ctx.showCompanion('practice', 'practice-select');
        break;
      case 'warn':
        ctx.showCompanion('practice', 'practice-warn');
        ctx.state.feedback.play('check');
        break;
      case 'illegal':
        ctx.showCompanion('practice', 'practice-illegal');
        ctx.state.feedback.play('blocked');
        break;
      case 'moved':
        ctx.showCompanion('practice', practice.lastEvent || 'practice-moved');
        ctx.state.feedback.play(sfxForMove(practice.lastMoveFacts));
        break;
      default:
        break;
    }
  }

  function focusPracticeSquare(square) {
    practiceFocus = square;
    for (const button of practiceBoard.children) button.tabIndex = button.dataset.square === square ? 0 : -1;
    practiceBoard.querySelector(`[data-square="${square}"]`)?.focus({ preventScroll: true });
  }

  function practiceTap(square, promotion) {
    const practice = ctx.state.practice;
    if (ctx.state.switching || ctx.state.frozen) return;
    renderedDuringTap = false;
    const result = practice.tap(square, promotion);
    if (result?.status === 'choose-promotion') {
      askPromotion(result.promotions, (type) => practiceTap(square, type), promotionDialog, practice.settings.side);
      return;
    }
    if (!renderedDuringTap) renderPractice();
    focusPracticeSquare(practice.selected || square);
    announcePracticeTap(result);
  }

  function renderPracticeBoard() {
    const practice = ctx.state.practice;
    const hadFocus = practiceBoard.contains(document.activeElement);
    const clues = new Set([...practice.guideSquares, ...practice.hintSquares]);
    // Playing Black means looking at the board from Black's side, as in an online game.
    const flipped = practice.settings.side === 'b';
    renderBoardCoords($('#practice-ranks'), $('#practice-files'), flipped);
    mountBoardSquares(
      practiceBoard,
      gridButtons(practice.board, {
        selected: practice.selected,
        clues,
        squares: flipped ? [...boardSquares].reverse() : boardSquares,
        flipped,
        lastMove: practice.lastEngineMove,
        focus: practiceFocus,
        onSquare: (square) => practiceTap(square),
        onNavigate: focusPracticeSquare,
        label: practiceSquareLabel,
      }),
    );
    const centerGuides = new Set(practice.centerGuideSquares || []);
    if (centerGuides.size) {
      for (const square of centerGuides) {
        practiceBoard.querySelector(`[data-square="${square}"]`)?.classList.add('center-guide');
      }
    }
    if (hadFocus) practiceBoard.querySelector(`[data-square="${practiceFocus}"]`)?.focus({ preventScroll: true });
    const wonByMate =
      practice.ended && practice.result?.reason === 'checkmate' && practice.result?.winner === practice.settings.side;
    const lastPlayed = practice.moves.at(-1)?.to;
    boardAnimator.apply(practiceBoard, practice.board, {
      context: `${practice.gameId || ''}:${practice.settings.side}`,
      celebrateSquares: wonByMate && lastPlayed ? [lastPlayed] : [],
    });
    if (practice.warning) {
      const causal = causalForPracticeHang(
        practice.board,
        practice.warning.from,
        practice.warning.to,
        practice.warning.promotion,
      );
      renderCausalOverlay(practiceBoard, causal, { flipped });
    } else {
      clearCausalOverlay(practiceBoard);
    }
  }

  function choiceRadio(name, value, labelText, checked) {
    const label = document.createElement('label');
    label.className = 'choice';
    const input = document.createElement('input');
    input.type = 'radio';
    input.name = name;
    input.value = value;
    input.checked = checked;
    const body = document.createElement('span');
    body.textContent = labelText;
    label.append(input, body);
    return label;
  }

  function applyPracticeModeUi() {
    const fullTab = $('#practice-mode-full');
    const miniTab = $('#practice-mode-mini');
    const isMini = practiceMode === 'mini';
    if (fullTab) {
      fullTab.setAttribute('aria-selected', String(!isMini));
      fullTab.tabIndex = isMini ? -1 : 0;
    }
    if (miniTab) {
      miniTab.setAttribute('aria-selected', String(isMini));
      miniTab.tabIndex = isMini ? 0 : -1;
    }
    const group = $('#practice-scenario-group');
    if (group) group.hidden = !isMini;
  }

  function renderPracticeSetup() {
    const practice = ctx.state.practice;
    if (!practice.started) {
      if (practice.settings?.side && !document.querySelector('input[name="practice-side"]:checked')) {
        selectedSide = practice.settings.side;
      }
      if (!document.querySelector('input[name="practice-combo"]:checked')) {
        selectedOpponentId = resolveOpponent(practice.settings).id;
      }
    }
    applyPracticeModeUi();
    const scenariosBox = $('#practice-scenarios');
    if (scenariosBox) {
      scenariosBox.replaceChildren(
        ...PRACTICE_SCENARIOS.map((scenario) => {
          const copy = text.practice.scenarios[scenario.id];
          const label = choiceRadio('practice-scenario', scenario.id, '', selectedScenarioId === scenario.id);
          label.classList.add('scenario-card');
          label.dataset.scenario = scenario.id;
          const emblem = document.createElement('span');
          emblem.className = 'scenario-emblem';
          emblem.setAttribute('aria-hidden', 'true');
          const pieceSvg = createPieceSvg(scenario.piece, 'emerald');
          if (pieceSvg) emblem.append(pieceSvg);
          label.querySelector('input').after(emblem);
          const head = element('span', 'scenario-head', '');
          head.append(element('strong', '', copy.name), element('span', 'scenario-stage', copy.stage));
          label
            .querySelector('span:last-child')
            .replaceChildren(
              head,
              element('small', 'scenario-pieces', copy.pieces),
              element('span', 'scenario-goal', copy.goal),
            );
          return label;
        }),
      );
    }
    $('#practice-sides').replaceChildren(
      ...['w', 'b'].map((side) => {
        const label = choiceRadio('practice-side', side, text.practice.sides[side], selectedSide === side);
        label.classList.add('choice-side');
        const emblem = document.createElement('span');
        emblem.className = 'choice-emblem';
        emblem.setAttribute('aria-hidden', 'true');
        const pieceSvg = createPieceSvg('k', side);
        if (pieceSvg) emblem.append(pieceSvg);
        label.querySelector('input').after(emblem);
        return label;
      }),
    );
    $('#practice-combos').replaceChildren(
      ...OPPONENTS.map((opp) => {
        const combo = text.practice.combos[opp.assistance];
        const opponent = text.practice.opponents[opp.id];
        const label = choiceRadio('practice-combo', opp.radioValue, '', selectedOpponentId === opp.id);
        label.classList.add('choice-combo');
        label.dataset.opponent = opp.id;
        const portraitWrap = document.createElement('span');
        portraitWrap.className = 'opponent-portrait-wrap';
        portraitWrap.setAttribute('aria-hidden', 'true');
        const img = document.createElement('img');
        img.className = 'opponent-portrait';
        img.src = `assets/opponents/${opp.portrait}.webp`;
        img.alt = '';
        img.width = 200;
        img.height = 200;
        img.decoding = 'async';
        portraitWrap.append(img);
        label.querySelector('input').after(portraitWrap);
        const pips = element('span', 'opponent-pips', '');
        pips.setAttribute('aria-hidden', 'true');
        for (let i = 1; i <= OPPONENTS.length; i++) {
          pips.append(element('span', `opponent-pip${i <= opp.tier ? ' is-lit' : ''}`, ''));
        }
        const headRow = element('span', 'opponent-head-row', '');
        headRow.append(element('strong', '', opponent.name), pips);
        label
          .querySelector('span:last-child')
          .replaceChildren(
            headRow,
            element('span', 'opponent-bio', opponent.bio),
            element(
              'small',
              'opponent-tier',
              `${text.practice.tierLabel(opp.tier, OPPONENTS.length)} · ${combo.name} · ${text.practice.undoMeta(opp.undoLimit)}`,
            ),
          );
        return label;
      }),
    );
  }

  function fillReview(list, review) {
    if (!review.length) {
      list.replaceChildren(element('li', 'no-facts', text.practice.review.none));
      return;
    }
    list.replaceChildren(
      ...review.map((fact) => {
        const item = document.createElement('li');
        item.append(element('p', '', factText(fact)), miniBoard(fact.fen));
        return item;
      }),
    );
  }

  function renderPracticeReview() {
    const practice = ctx.state.practice;
    fillHighlights($('#practice-highlights'), $('#practice-highlights-list'), practice.highlights);
    fillReview($('#practice-review-list'), practice.review);
    $('#practice-review').hidden = !practice.ended;
    renderPracticeAnalysis();
  }

  function fillAnalysis(list, analysis, side, onRefresh) {
    list.replaceChildren(
      ...analysis.map((item) => {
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
            ctx.openReviewRetry?.(item, side, {
              opener: retryBtn,
              onSolved: () => {
                fixedRetryKeys.add(key);
                onRefresh?.();
              },
              onSavedMistake: () => onRefresh?.(),
            });
          });
          const inMistakes = Boolean(ctx.isAnalysisInMistakes?.(item, side));
          const mistakeBtn = document.createElement('button');
          mistakeBtn.type = 'button';
          mistakeBtn.className = 'secondary analysis-mistake-btn';
          mistakeBtn.textContent = inMistakes ? text.reviewRetry.inMistakes : text.reviewRetry.addMistake;
          mistakeBtn.disabled = inMistakes;
          mistakeBtn.setAttribute('aria-pressed', String(inMistakes));
          mistakeBtn.addEventListener('click', () => {
            if (ctx.addAnalysisToMistakes?.(item, side)) onRefresh?.();
          });
          actions.append(retryBtn, mistakeBtn);
          copy.append(actions);
        }
        entry.append(copy, miniBoard(item.fen));
        return entry;
      }),
    );
  }

  function renderPracticeAnalysis() {
    const practice = ctx.state.practice;
    const panel = $('#practice-analysis');
    const status = practice.analysisStatus;
    const visible = practice.ended && (status === 'running' || status === 'unavailable' || practice.analysis.length);
    panel.hidden = !visible;
    if (!visible) {
      $('#practice-analysis-status').textContent = '';
      $('#practice-analysis-list').replaceChildren();
      return;
    }
    $('#practice-analysis-status').textContent =
      status === 'running'
        ? text.practice.review.analysisRunning
        : status === 'unavailable'
          ? text.practice.review.analysisUnavailable
          : '';
    fillAnalysis($('#practice-analysis-list'), practice.analysis, practice.settings.side, () =>
      renderPracticeAnalysis(),
    );
  }

  function renderLastPractice(record) {
    const panel = $('#practice-last');
    panel.hidden = !record;
    if (!record) return;
    $('#practice-last-result').textContent = historyResult(record);
    fillHighlights($('#practice-last-highlights'), $('#practice-last-highlights-list'), record.highlights || []);
    fillReview($('#practice-last-list'), record.review);
    const analysis = record.analysis || [];
    const analysisPanel = $('#practice-last-analysis');
    analysisPanel.hidden = !analysis.length;
    if (analysis.length) {
      fillAnalysis($('#practice-last-analysis-list'), analysis, record.settings.side, () => renderLastPractice(record));
    }
  }

  function renderHistoryNotice(element, history) {
    const message = history.damaged
      ? text.practice.history.damaged
      : history.available
        ? ''
        : text.practice.history.unavailable;
    element.hidden = !message;
    element.textContent = message;
  }

  function renderPractice() {
    const practice = ctx.state.practice;
    $('#practice-setup').hidden = practice.started;
    $('#practice-game').hidden = !practice.started;
    $('#practice-storage').textContent = practice.storageNotice;
    if (!practice.started) {
      renderPracticeSetup();
      $('#practice-saved').textContent = practice.storageNotice;
      const history = loadPracticeHistory(ctx.state.storage);
      renderLastPractice(history.games[0]);
      renderHistoryNotice($('#practice-history-notice'), history);
      return;
    }
    renderPracticeBoard();
    const opp = resolveOpponent(practice.settings);
    const opponent = text.practice.opponents[opp.id] || text.practice.opponents[practice.settings.assistance];
    const opponentName = opponent ? opponent.name : '';
    const scenarioCopy = practice.scenarioId ? text.practice.scenarios[practice.scenarioId] : null;
    $('#practice-caption').textContent = scenarioCopy
      ? text.practice.captionWithScenario(
          scenarioCopy.name,
          text.practice.sides[practice.settings.side],
          opponentName,
          text.practice.tierLabel(opp.tier, OPPONENTS.length),
        )
      : text.practice.captionWithOpponent(
          text.practice.sides[practice.settings.side],
          opponentName,
          text.practice.combos[practice.settings.assistance].name,
          text.practice.levels[practice.settings.level],
        );
    $('#practice-status').textContent = practice.thinking
      ? text.practice.opponentThinking(opponentName)
      : practice.statusText;
    $('#practice-message').textContent =
      practice.feedback === practice.resultText
        ? ''
        : text.practice.formatOpponentFeedback(opponentName, practice.feedback);
    $('#practice-hint-text').textContent =
      practice.hintText || (practice.centerGuideSquares.length ? text.practice.centerGuideNote : '');
    $('#practice-hint').hidden = practice.ended || practice.settings.assistance === 'solo' || !practice.playerTurn;
    $('#practice-claim').hidden = !practice.claimable;
    $('#practice-undo').hidden = practice.ended || practice.undoLimit <= 0;
    $('#practice-undo').disabled = !practice.canUndo;
    setButtonContent($('#practice-undo'), 'undo', practice.undoLabel);
    $('#practice-retry').hidden = practice.ended || !practice.engineFailed;
    $('#practice-end').hidden = practice.ended;
    $('#practice-restart').hidden = practice.ended;
    $('#practice-again').hidden = !practice.ended;
    renderPracticeReview();
    const stampEl = $('#practice-stamp');
    if (stampEl) {
      const won = practice.ended && practice.result?.winner === practice.settings.side;
      stampEl.hidden = !won;
      if (won) {
        const fresh = lastStampedGameId !== practice.gameId;
        lastStampedGameId = practice.gameId;
        stampEl.textContent = text.appearance.stampVictory;
        stampEl.dataset.tone = 'mastered';
        stampEl.classList.remove('is-fresh');
        if (fresh) {
          void stampEl.offsetWidth;
          stampEl.classList.add('is-fresh');
        }
      }
    }
    schedulePracticeHint();
    syncPracticeCompanion();
  }

  function schedulePracticeHint() {
    const practice = ctx.state.practice;
    clearTimeout(practiceIdleTimer);
    practiceIdleTimer = null;
    if (!practice.started || practice.ended || practice.settings.assistance !== 'learn') return;
    if (!practice.playerTurn || practice.hintText) return;
    practiceIdleTimer = setTimeout(() => {
      practiceIdleTimer = null;
      if (!practice.playerTurn || practice.hintText) return;
      practice.hint();
      renderPractice();
    }, 15000);
  }

  function resetPracticeFocus() {
    practiceFocus = ctx.state.practice.settings.side === 'b' ? 'a8' : 'a1';
  }

  // Called by the practice module whenever its state changes.
  function onChange() {
    const view = $('#practice-view');
    if (view && !view.hidden) {
      renderedDuringTap = true;
      renderPractice();
    }
    syncPracticeCompanion();
  }

  function resetCompanion() {
    practiceCompanionState = 'setup';
    ctx.companion.practice.reset();
  }

  function bindDrag() {
    const practice = ctx.state.practice;
    practiceDrag = attachDrag(practiceBoard, {
      canStart: (square) =>
        !ctx.state.frozen &&
        !ctx.state.switching &&
        practice.playerTurn &&
        practice.board.pieceAt(square)?.color === practice.settings.side,
      piece: (square) => practice.board.pieceAt(square),
      version: () => practice.version,
      select: (square) => practiceTap(square),
      drop: (from, to) => {
        boardAnimator.skipSlide();
        practiceTap(to);
      },
    });
  }

  function bindEvents() {
    for (const [id, mode] of [
      ['#practice-mode-full', 'full'],
      ['#practice-mode-mini', 'mini'],
    ]) {
      const btn = $(id);
      btn?.addEventListener('click', () => {
        if (practiceMode === mode) return;
        practiceMode = mode;
        applyPracticeModeUi();
      });
      btn?.addEventListener('keydown', (event) => {
        if (!['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key)) return;
        event.preventDefault();
        practiceMode = event.key === 'Home' ? 'full' : event.key === 'End' ? 'mini' : mode === 'full' ? 'mini' : 'full';
        applyPracticeModeUi();
        $(practiceMode === 'mini' ? '#practice-mode-mini' : '#practice-mode-full')?.focus();
      });
    }
    $('#practice-sides').addEventListener('change', (event) => {
      if (event.target?.name === 'practice-side') selectedSide = event.target.value;
    });
    $('#practice-combos').addEventListener('change', (event) => {
      if (event.target?.name !== 'practice-combo') return;
      const opp = opponentByRadioValue(event.target.value);
      if (opp) selectedOpponentId = opp.id;
    });
    $('#practice-scenarios')?.addEventListener('change', (event) => {
      if (event.target?.name === 'practice-scenario') selectedScenarioId = event.target.value;
    });
    $('#practice-start').addEventListener('click', () => {
      const practice = ctx.state.practice;
      const side = document.querySelector('input[name="practice-side"]:checked')?.value || selectedSide || 'w';
      const radioVal = document.querySelector('input[name="practice-combo"]:checked')?.value || selectedOpponentId;
      const opp = opponentByRadioValue(radioVal) || resolveOpponent(practice.settings);
      selectedSide = side;
      selectedOpponentId = opp.id;
      const scenarioId =
        practiceMode === 'mini'
          ? document.querySelector('input[name="practice-scenario"]:checked')?.value || selectedScenarioId
          : null;
      if (scenarioId) selectedScenarioId = scenarioId;
      resetCompanion();
      practice.start({
        side,
        assistance: opp.assistance,
        level: opp.level,
        opponent: opp.id,
        ...(scenarioId ? { scenarioId } : {}),
      });
      ctx.recordEvent('practice-start', {
        side: practice.settings.side,
        assistance: practice.settings.assistance,
        level: practice.settings.level,
      });
      resetPracticeFocus();
      renderPractice();
    });
    $('#practice-hint').addEventListener('click', () => {
      ctx.state.practice.hint();
      renderPractice();
    });
    practiceSpeakButton.addEventListener('click', () => {
      const practice = ctx.state.practice;
      const message = practice.feedback === practice.resultText ? '' : practice.feedback;
      ctx.state.lecture?.toggle([practice.statusText, message, practice.hintText]);
    });
    $('#practice-claim').addEventListener('click', () => {
      ctx.state.practice.claimDraw();
      renderPractice();
    });
    $('#practice-undo').addEventListener('click', () => {
      boardAnimator.skipSlide({ silent: true });
      ctx.state.practice.undo();
      renderPractice();
      ctx.showCompanion('practice', 'practice-undo');
    });
    $('#practice-retry').addEventListener('click', () => {
      ctx.state.practice.retryEngine();
      renderPractice();
    });
    $('#practice-end').addEventListener('click', () => {
      ctx.state.practice.endPractice();
      renderPractice();
    });
    $('#practice-restart').addEventListener('click', () => {
      if (!window.confirm(text.practice.confirmRestart)) return;
      stopSpeaking();
      resetCompanion();
      boardAnimator.reset();
      ctx.state.practice.restart();
      resetPracticeFocus();
      renderPractice();
    });
    $('#practice-again').addEventListener('click', () => {
      stopSpeaking();
      resetCompanion();
      ctx.state.practice.start(ctx.state.practice.settings);
      const settings = ctx.state.practice.settings;
      ctx.recordEvent('practice-start', {
        side: settings.side,
        assistance: settings.assistance,
        level: settings.level,
      });
      resetPracticeFocus();
      renderPractice();
    });
    $('#practice-change-setup').addEventListener('click', () => {
      const practice = ctx.state.practice;
      if (!practice.ended && practice.moves.length && !window.confirm(text.practice.confirmRestart)) return;
      stopSpeaking();
      resetCompanion();
      practice.openSetup();
      renderPractice();
    });
  }

  function syncSpeakButton() {
    const speaking = Boolean(ctx.state.lecture?.speaking);
    setButtonContent(practiceSpeakButton, 'speak', speaking ? text.button.stopSpeak : text.button.speak);
    practiceSpeakButton.setAttribute('aria-pressed', speaking ? 'true' : 'false');
  }

  return {
    fillText,
    render: renderPractice,
    syncSpeakButton,
    onChange,
    resetFocus: resetPracticeFocus,
    bindDrag,
    bindEvents,
    cancelDrag: () => {
      practiceDrag?.cancel();
      clearCausalOverlay(practiceBoard);
    },
    cancelIdle: () => {
      clearTimeout(practiceIdleTimer);
      practiceIdleTimer = null;
    },
  };
}
