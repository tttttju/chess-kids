import { adjacentSquare } from './navigation.js';
import { lessons, pieces, knowledge } from './courses.js';
import { text } from './text.js?v=school-v1';
import { nextLesson } from './lesson.js';
import { allSquares } from './diagram.js';
import { lessonStatus, summarizeLessons, recommendLesson, isRetestDue, knowledgeStatus } from './progress.js';
import { LearningSession } from './session.js';
import { piecesFromFen } from './rules.js';
import { EngineClient } from './engine.js';
import { PracticeGame } from './practice.js';
import { loadPracticeHistory, loadOnlineServer, saveOnlineServer } from './storage.js';
import { OnlineConnection, DEFAULT_RELAY_URL, normalizeRelayUrl } from './online.js';
import { OnlineMatch } from './match.js';

let storage;
try {
  storage = window.localStorage;
} catch {
  storage = null;
}
const session = new LearningSession(storage);
const linkedLesson = new URLSearchParams(window.location.search).get('lesson');
if (linkedLesson) session.select(linkedLesson);
if (linkedLesson === session.course.id && new URLSearchParams(window.location.search).has('retest')) {
  if (
    (isRetestDue(session.progress) || session.progress.checks.at(-1) === false) &&
    (session.phase !== 'check' || session.solved)
  )
    session.check();
}
const $ = (selector) => document.querySelector(selector);
const board = $('#board');
const practiceBoard = $('#practice-board');
const engine = new EngineClient(() => new Worker(new URL('./engine-worker.js', import.meta.url), { type: 'module' }));
const practice = new PracticeGame(storage, engine);
practice.onChange = () => {
  const view = $('#practice-view');
  if (view && !view.hidden) renderPractice();
};
const hintButton = $('#hint-button');
const checkButton = $('#check-button');
const skipButton = $('#skip-button');
const claimButton = $('#claim-button');
const nextButton = $('#next-button');
const speakButton = $('#speak-button');
const practiceSpeakButton = $('#practice-speak');
const onlineBoard = $('#online-board');
const onlineServerInput = $('#online-server');
const onlineRoomInput = $('#online-room');
const promotionDialog = $('#promotion-dialog');
let focusedSquare = session.selected || 'a1';

function fillStaticText() {
  for (const element of document.querySelectorAll('[data-copy]')) {
    element.textContent = text.pages[element.dataset.copy];
  }
  $('#overview').textContent = text.pages.overview(lessons.length);
  $('#change-course').textContent = text.pages.catalog;
  $('#home-progress').setAttribute('aria-label', text.pages.growth);
  $('#task-tag').textContent = text.task;
  $('#how-to').textContent = text.howTo;
  $('#how-to-body').textContent = text.howToBody;
  hintButton.textContent = text.button.hint;
  skipButton.textContent = text.button.skip;
  claimButton.textContent = text.button.claimDraw;
  speakButton.textContent = text.button.speak;
  speakButton.hidden = !('speechSynthesis' in window);
  practiceSpeakButton.textContent = text.button.speak;
  practiceSpeakButton.hidden = !('speechSynthesis' in window);
  $('#practice-last-title').textContent = text.practice.history.lastTitle;
  $('#promotion-title').textContent = text.promotionTitle;
  $('#promotion-cancel').textContent = text.button.cancel;
  $('#practice-setup-tag').textContent = text.practice.setupTag;
  $('#practice-setup-heading').textContent = text.practice.setupHeading;
  $('#practice-setup-intro').textContent = text.practice.setupIntro;
  $('#practice-side-label').textContent = text.practice.side;
  $('#practice-combo-label').textContent = text.practice.combo;
  $('#practice-start').textContent = text.practice.start;
  $('#practice-hint').textContent = text.practice.hint;
  $('#practice-claim').textContent = text.practice.claim;
  $('#practice-end').textContent = text.practice.end;
  $('#practice-restart').textContent = text.practice.restart;
  $('#practice-retry').textContent = text.practice.retry;
  $('#practice-again').textContent = text.practice.review.again;
  $('#practice-change-setup').textContent = text.practice.changeSetup;
  $('#practice-review-title').textContent = text.practice.review.title;
  $('#practice-analysis-title').textContent = text.practice.review.analysisTitle;
  $('#practice-last-analysis-title').textContent = text.practice.review.analysisTitle;
  $('#online-setup-tag').textContent = text.online.setupTag;
  $('#online-setup-heading').textContent = text.online.setupHeading;
  $('#online-setup-intro').textContent = text.online.setupIntro;
  $('#online-server-label').textContent = text.online.server;
  $('#online-server-hint').textContent = text.online.serverHint;
  $('#online-create').textContent = text.online.create;
  $('#online-room-label').textContent = text.online.roomCode;
  $('#online-room').placeholder = text.online.roomPlaceholder;
  $('#online-join').textContent = text.online.join;
  $('#online-waiting-tag').textContent = text.online.setupTag;
  $('#online-waiting-status').textContent = text.online.waiting;
  $('#online-waiting-hint').textContent = text.online.waitingHint;
  $('#online-copy').textContent = text.online.copy;
  $('#online-cancel').textContent = text.online.cancel;
  $('#online-claim').textContent = text.online.claim;
  $('#online-resign').textContent = text.online.resign;
  $('#online-restart').textContent = text.online.restart;
  $('#online-leave').textContent = text.online.leave;
  $('#online-restart-text').textContent = text.online.restartIncoming;
  $('#online-accept-restart').textContent = text.online.acceptRestart;
  $('#online-decline-restart').textContent = text.online.declineRestart;
  onlineServerInput.value = loadOnlineServer(storage) || DEFAULT_RELAY_URL;
}

const lessonHref = (course) => `?lesson=${encodeURIComponent(course.id)}`;

function selectCourse(course) {
  window.location.assign(lessonHref(course));
}

function element(tag, className, content) {
  const node = document.createElement(tag);
  node.className = className;
  node.textContent = content;
  return node;
}

function needsRetest(record) {
  return isRetestDue(record.progress) || record.progress.checks.at(-1) === false;
}

function renderOverview() {
  const records = lessons.map((course) => session.read(course));
  const counts = summarizeLessons(records);
  const completed = counts.mastered + counts.completed;
  $('#home-summary').textContent = text.pages.completed(completed, lessons.length);
  $('#home-progress').max = lessons.length;
  $('#home-progress').value = completed;
  const resume = $('#resume');
  const hasProgress = counts.new < lessons.length;
  const current = session.course;
  const suggested = session.solved ? recommendLesson(lessons, records) : current;
  resume.href = lessonHref(hasProgress ? suggested || current : lessons[0]);
  if (session.solved && suggested && needsRetest(session.read(suggested))) resume.href += '&retest=1';
  resume.textContent = hasProgress ? text.pages.resume : text.pages.start;

  const catalog = $('#courses');
  const tracks = $('#tracks');
  catalog.replaceChildren();
  tracks.replaceChildren();
  for (const mode of ['diagram', 'legal', 'animation']) {
    const courses = lessons.filter((course) => course.mode === mode);
    const name = text.pages[mode];
    const count = mode === 'animation' ? text.pages.films : text.pages.count(courses.length);
    const track = document.createElement('a');
    track.className = `track track-${mode}`;
    track.href = mode === 'animation' ? 'rules-animation.html' : `./#${mode}`;
    const mark = element('span', 'track-mark', { diagram: '♞', legal: '♚', animation: '▷' }[mode]);
    mark.setAttribute('aria-hidden', 'true');
    track.append(
      mark,
      element('small', 'track-count', count),
      element('h3', '', name),
      element('p', '', text.pages[mode + 'Intro']),
    );
    tracks.append(track);
    if (!courses.length) continue;
    const section = document.createElement('section');
    section.id = mode;
    const heading = element('h2', 'section-heading', name);
    heading.append(element('small', 'group-count', count));
    const list = element('div', 'lesson-list', '');
    for (const course of courses) {
      const index = lessons.indexOf(course);
      const link = element('a', 'lesson-link', '');
      const due = isRetestDue(records[index].progress);
      link.href = lessonHref(course) + (due ? '&retest=1' : '');
      const piece = element('b', 'lesson-piece', pieces[course.piece].symbol.b);
      piece.setAttribute('aria-hidden', 'true');
      link.append(
        piece,
        element('strong', '', course.title),
        element('small', 'lesson-state', due ? text.button.retestDue : text.status[lessonStatus(records[index])]),
      );
      list.append(link);
    }
    section.append(heading, list);
    catalog.append(section);
  }
  const recommended = recommendLesson(lessons, records);
  const button = $('#recommended');
  button.hidden = !recommended;
  const retest = recommended && needsRetest(session.read(recommended));
  button.textContent = recommended ? (retest ? text.button.retest : text.button.recommended)(recommended.title) : '';
  button.onclick = recommended
    ? () => window.location.assign(lessonHref(recommended) + (retest ? '&retest=1' : ''))
    : null;
  $('#course-summary').textContent = text.summary(lessons.length, counts);
  const list = $('#knowledge');
  list.replaceChildren(
    ...knowledgeStatus(knowledge, lessons, records).map((point) => {
      const item = document.createElement('li');
      item.className = `knowledge-${point.status}`;
      item.textContent = `${point.title}：${text.knowledgeStatus[point.status]}`;
      return item;
    }),
  );
  renderPracticeHistory();
}

function renderPanel() {
  const { progress, course, status } = session;
  $('#lesson-title').textContent = course.title;
  $('#instruction').textContent = session.instruction;
  $('#caption').textContent = text.mode[course.mode].caption;
  $('#task-heading').textContent = text.mode[course.mode].heading;
  $('#hint-text').textContent = session.hintText;
  $('#feedback').textContent = session.feedback;
  $('#storage').textContent = session.storageNotice;
  $('#reset').textContent = session.record.recoveryRequired ? text.button.restartDamaged : text.button.restart;
  $('#lesson-number').textContent = text.pages.position(lessons.indexOf(course) + 1, lessons.length);
  const next = nextLesson(course.id);
  nextButton.textContent = next ? text.pages.nextLesson(next.title) : text.pages.catalog;
  const checking = session.phase === 'check';
  nextButton.hidden = !progress.practiceDone;
  checkButton.hidden = !progress.practiceDone || (checking && !session.solved);
  checkButton.textContent = checking || status === 'mastered' ? text.button.checkAgain : text.button.check;
  skipButton.hidden = !checking || session.solved;
  claimButton.hidden = !session.claimable;
  hintButton.disabled = !session.hintsAvailable || progress.hintLevel >= 3;
  $('#progress').textContent =
    checking && !session.solved ? text.progress.checking : text.progress[status] || text.progress.practicing;
}

function focusSquare(square) {
  focusedSquare = square;
  for (const button of board.children) button.tabIndex = button.dataset.square === square ? 0 : -1;
  board.querySelector(`[data-square="${square}"]`)?.focus({ preventScroll: true });
}

function squareLabel(square, occupant, isTarget, isClue) {
  const piece = occupant
    ? `${occupant.color === 'w' ? text.white : text.black}${pieces[occupant.type].name}`
    : text.empty;
  return `${square}，${piece}${isTarget ? text.target : ''}${isClue ? text.clue : ''}`;
}

function askPromotion(promotions, onPick) {
  $('#promotion-options').replaceChildren(
    ...promotions.map((type) => {
      const option = document.createElement('button');
      option.className = 'secondary';
      option.textContent = pieces[type].name;
      option.addEventListener('click', () => {
        promotionDialog.close();
        onPick(type);
      });
      return option;
    }),
  );
  promotionDialog.showModal();
}

function clickSquare(square, promotion) {
  const result = session.click(square, promotion);
  if (result?.status === 'choose-promotion') {
    askPromotion(result.promotions, (type) => clickSquare(square, type));
    focusSquare(square);
    return;
  }
  render();
  focusSquare(square);
}

const boardSquares = [...allSquares].sort((a, b) => b[1] - a[1] || a.charCodeAt(0) - b.charCodeAt(0));

function gridButtons(
  boardState,
  {
    selected,
    targets = new Set(),
    clues = new Set(),
    focus,
    onSquare,
    onNavigate,
    label,
    squares = boardSquares,
    flipped = false,
  },
) {
  return squares.map((square) => {
    const occupant = boardState.pieceAt(square);
    const file = square.charCodeAt(0) - 97;
    const rank = Number(square[1]);
    const button = document.createElement('button');
    button.dataset.square = square;
    button.tabIndex = square === focus ? 0 : -1;
    button.className = `square ${(file + rank) % 2 ? 'dark' : 'light'}${square === selected ? ' selected' : ''}`;
    button.setAttribute('aria-label', label(square, occupant, targets.has(square), clues.has(square)));
    if (occupant) {
      const span = document.createElement('span');
      span.className = occupant.color === 'b' ? 'piece black-piece' : 'piece';
      span.textContent = pieces[occupant.type].symbol[occupant.color];
      button.append(span);
    }
    for (const [show, className, content] of [
      [clues.has(square), 'clue', ''],
      [targets.has(square), 'star', '★'],
    ]) {
      if (!show) continue;
      const mark = document.createElement('span');
      mark.className = className;
      mark.textContent = content;
      mark.setAttribute('aria-hidden', 'true');
      button.append(mark);
    }
    button.addEventListener('click', () => onSquare(square));
    button.addEventListener('keydown', (event) => {
      const next = adjacentSquare(square, event.key, flipped);
      if (!next) return;
      event.preventDefault();
      onNavigate(next);
    });
    return button;
  });
}

// Pointer-based dragging is a supplement to clicking and the keyboard. It starts
// only on a piece the learner may move and reuses the existing select/drop paths,
// so rules, promotion and warnings stay in the session and practice modules.
function attachDrag(container, { canStart, symbol, version, select, drop }) {
  const THRESHOLD = 6;
  let drag = null;
  let suppressClick = false;

  const squareAt = (x, y) => {
    const target = document.elementFromPoint(x, y)?.closest?.('[data-square]');
    return target && container.contains(target) ? target : null;
  };
  const clearHighlight = () => {
    for (const node of container.querySelectorAll('.drag-over')) node.classList.remove('drag-over');
  };
  const cleanup = () => {
    if (!drag) return;
    drag.ghost?.remove();
    try {
      container.releasePointerCapture(drag.pointerId);
    } catch {
      /* the pointer may already be released */
    }
    clearHighlight();
    container.classList.remove('dragging');
    drag = null;
  };
  const allowNextClick = () => {
    setTimeout(() => {
      suppressClick = false;
    }, 0);
  };

  container.addEventListener('pointerdown', (event) => {
    if (drag || event.button !== 0) return;
    const button = event.target.closest?.('[data-square]');
    if (!button || !container.contains(button)) return;
    const square = button.dataset.square;
    if (!canStart(square)) return;
    drag = {
      pointerId: event.pointerId,
      from: square,
      x: event.clientX,
      y: event.clientY,
      lastX: event.clientX,
      lastY: event.clientY,
      active: false,
      version: version?.(),
      ghost: null,
    };
  });

  container.addEventListener('pointermove', (event) => {
    if (!drag || event.pointerId !== drag.pointerId) return;
    drag.lastX = event.clientX;
    drag.lastY = event.clientY;
    if (!drag.active) {
      if (Math.hypot(event.clientX - drag.x, event.clientY - drag.y) < THRESHOLD) return;
      if (version && version() !== drag.version) {
        cleanup();
        return;
      }
      drag.active = true;
      suppressClick = true;
      try {
        container.setPointerCapture(event.pointerId);
      } catch {
        /* synthetic pointers may not support capture */
      }
      select(drag.from);
      const button = container.querySelector(`[data-square="${drag.from}"]`);
      const size = button?.getBoundingClientRect().width || 40;
      const ghost = document.createElement('span');
      ghost.className = 'drag-ghost';
      ghost.textContent = symbol(drag.from);
      ghost.style.width = `${size}px`;
      ghost.style.height = `${size}px`;
      ghost.style.fontSize = `${size * 0.72}px`;
      ghost.setAttribute('aria-hidden', 'true');
      document.body.append(ghost);
      drag.ghost = ghost;
      container.classList.add('dragging');
    }
    event.preventDefault();
    if (drag.ghost) {
      drag.ghost.style.left = `${event.clientX}px`;
      drag.ghost.style.top = `${event.clientY}px`;
    }
    clearHighlight();
    squareAt(event.clientX, event.clientY)?.classList.add('drag-over');
  });

  container.addEventListener('pointerup', (event) => {
    if (!drag || event.pointerId !== drag.pointerId) return;
    const { active, from, lastX, lastY } = drag;
    cleanup();
    if (!active) return;
    // Touch pointerup may omit coordinates; the last pointermove is the drop point.
    const target = squareAt(lastX, lastY);
    if (target && target.dataset.square !== from) drop(from, target.dataset.square);
    allowNextClick();
  });

  container.addEventListener('pointercancel', () => {
    if (!drag) return;
    const active = drag.active;
    cleanup();
    if (active) allowNextClick();
  });

  container.addEventListener(
    'click',
    (event) => {
      if (!suppressClick) return;
      event.preventDefault();
      event.stopPropagation();
    },
    true,
  );

  window.addEventListener('keydown', (event) => {
    if (event.key !== 'Escape' || !drag) return;
    const active = drag.active;
    cleanup();
    if (active) allowNextClick();
  });

  return { cancel: cleanup };
}

function renderBoard() {
  board.replaceChildren(
    ...gridButtons(session.board, {
      selected: session.selected && !session.solved ? session.selected : null,
      targets: new Set(session.targetSquares),
      clues: new Set(session.clueSquares),
      focus: focusedSquare,
      onSquare: (square) => clickSquare(square),
      onNavigate: focusSquare,
      label: squareLabel,
    }),
  );
}

function render() {
  renderPanel();
  renderBoard();
}

function afterAction() {
  render();
  focusSquare(session.selected || focusedSquare);
}

// Practice page -------------------------------------------------------------

let practiceFocus = practice.settings.side === 'b' ? 'a8' : 'a1';
let practiceIdleTimer = null;

function practiceSquareLabel(square, occupant, isTarget, isClue) {
  const piece = occupant
    ? `${occupant.color === 'w' ? text.white : text.black}${pieces[occupant.type].name}`
    : text.empty;
  return `${square}，${piece}${isClue ? text.practice.destination : ''}`;
}

function focusPracticeSquare(square) {
  practiceFocus = square;
  for (const button of practiceBoard.children) button.tabIndex = button.dataset.square === square ? 0 : -1;
  practiceBoard.querySelector(`[data-square="${square}"]`)?.focus({ preventScroll: true });
}

function practiceTap(square, promotion) {
  const result = practice.tap(square, promotion);
  if (result?.status === 'choose-promotion') {
    askPromotion(result.promotions, (type) => practiceTap(square, type));
    return;
  }
  renderPractice();
  focusPracticeSquare(practice.selected || square);
}

function renderPracticeBoard() {
  const hadFocus = practiceBoard.contains(document.activeElement);
  const clues = new Set([...practice.guideSquares, ...practice.hintSquares]);
  practiceBoard.replaceChildren(
    ...gridButtons(practice.board, {
      selected: practice.selected,
      clues,
      focus: practiceFocus,
      onSquare: (square) => practiceTap(square),
      onNavigate: focusPracticeSquare,
      label: practiceSquareLabel,
    }),
  );
  if (hadFocus) practiceBoard.querySelector(`[data-square="${practiceFocus}"]`)?.focus({ preventScroll: true });
}

const COMBO_ORDER = ['learn', 'try', 'solo'];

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

function renderPracticeSetup() {
  $('#practice-sides').replaceChildren(
    ...['w', 'b'].map((side) =>
      choiceRadio('practice-side', side, text.practice.sides[side], practice.settings.side === side),
    ),
  );
  $('#practice-combos').replaceChildren(
    ...COMBO_ORDER.map((assistance) => {
      const combo = text.practice.combos[assistance];
      const label = choiceRadio('practice-combo', assistance, '', practice.settings.assistance === assistance);
      label
        .querySelector('span')
        .replaceChildren(
          element('strong', '', combo.name),
          element('small', '', `${text.practice.levels[combo.level]} · ${combo.detail}`),
        );
      return label;
    }),
  );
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

function miniBoard(fen) {
  const lookup = new Map(piecesFromFen(fen).map((piece) => [piece.square, piece]));
  const wrap = document.createElement('div');
  wrap.className = 'mini-board';
  wrap.setAttribute('aria-hidden', 'true');
  for (const square of boardSquares) {
    const file = square.charCodeAt(0) - 97;
    const rank = Number(square[1]);
    const cell = document.createElement('span');
    cell.className = (file + rank) % 2 ? 'mini-dark' : 'mini-light';
    const occupant = lookup.get(square);
    if (occupant) {
      cell.className += occupant.color === 'b' ? ' mini-piece black-piece' : ' mini-piece';
      cell.textContent = pieces[occupant.type].symbol[occupant.color];
    }
    wrap.append(cell);
  }
  return wrap;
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
  fillReview($('#practice-review-list'), practice.review);
  $('#practice-review').hidden = !practice.ended;
  renderPracticeAnalysis();
}

function analysisText(item) {
  const from = item.played.from;
  const to = item.played.to;
  const suggested = text.practice.review.analysisMove(item.suggested.from, item.suggested.to);
  switch (item.kind) {
    case 'missed-mate':
      return text.practice.review.analysisMissedMate(from, to, suggested);
    case 'material-loss':
      return text.practice.review.analysisMaterial(from, to, suggested);
    default:
      return text.practice.review.analysisPosition(from, to, suggested);
  }
}

function fillAnalysis(list, analysis) {
  list.replaceChildren(
    ...analysis.map((item) => {
      const entry = document.createElement('li');
      entry.append(element('p', '', analysisText(item)), miniBoard(item.fen));
      return entry;
    }),
  );
}

function renderPracticeAnalysis() {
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
  fillAnalysis($('#practice-analysis-list'), practice.analysis);
}

function historyResult(record) {
  const { result } = record;
  if (result.reason === 'early') return text.practice.history.results.early;
  if (result.winner === null) return text.practice.history.results.draw;
  return result.winner === record.settings.side
    ? text.practice.history.results.win
    : text.practice.history.results.lose;
}

function historyDate(value) {
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? '' : date.toLocaleDateString('zh-CN');
}

function renderLastPractice(record) {
  const panel = $('#practice-last');
  panel.hidden = !record;
  if (!record) return;
  $('#practice-last-result').textContent = historyResult(record);
  fillReview($('#practice-last-list'), record.review);
  const analysis = record.analysis || [];
  const analysisPanel = $('#practice-last-analysis');
  analysisPanel.hidden = !analysis.length;
  if (analysis.length) fillAnalysis($('#practice-last-analysis-list'), analysis);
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

function renderPracticeHistory() {
  const history = loadPracticeHistory(storage);
  const recent = history.games.slice(0, 5);
  const title = $('#practice-history-title');
  const list = $('#practice-history');
  title.hidden = !recent.length;
  list.hidden = !recent.length;
  title.textContent = text.practice.history.title;
  list.replaceChildren(
    ...recent.map((record) => {
      const item = document.createElement('li');
      item.append(
        element('strong', '', historyResult(record)),
        element(
          'small',
          '',
          text.practice.history.meta(
            text.practice.sides[record.settings.side],
            text.practice.combos[record.settings.assistance].name,
            text.practice.levels[record.settings.level],
            historyDate(record.endedAt),
          ),
        ),
      );
      return item;
    }),
  );
  renderHistoryNotice($('#history-notice'), history);
}

function renderPractice() {
  $('#practice-setup').hidden = practice.started;
  $('#practice-game').hidden = !practice.started;
  $('#practice-storage').textContent = practice.storageNotice;
  if (!practice.started) {
    renderPracticeSetup();
    $('#practice-saved').textContent = practice.storageNotice;
    const history = loadPracticeHistory(storage);
    renderLastPractice(history.games[0]);
    renderHistoryNotice($('#practice-history-notice'), history);
    return;
  }
  renderPracticeBoard();
  $('#practice-caption').textContent = text.practice.caption(
    text.practice.sides[practice.settings.side],
    text.practice.combos[practice.settings.assistance].name,
    text.practice.levels[practice.settings.level],
  );
  $('#practice-status').textContent = practice.statusText;
  $('#practice-message').textContent = practice.feedback === practice.resultText ? '' : practice.feedback;
  $('#practice-hint-text').textContent = practice.hintText;
  $('#practice-hint').hidden = practice.ended || practice.settings.assistance === 'solo' || !practice.playerTurn;
  $('#practice-claim').hidden = !practice.claimable;
  $('#practice-undo').hidden = practice.ended || practice.settings.assistance === 'solo';
  $('#practice-undo').disabled = !practice.canUndo;
  $('#practice-undo').textContent = practice.undoLabel;
  $('#practice-retry').hidden = practice.ended || !practice.engineFailed;
  $('#practice-end').hidden = practice.ended;
  $('#practice-restart').hidden = practice.ended;
  $('#practice-again').hidden = !practice.ended;
  renderPracticeReview();
  schedulePracticeHint();
}

function schedulePracticeHint() {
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
  practiceFocus = practice.settings.side === 'b' ? 'a8' : 'a1';
}

function stopSpeaking() {
  if ('speechSynthesis' in window) window.speechSynthesis.cancel();
}

const pieceSymbol = (square, boardState) => {
  const piece = boardState.pieceAt(square);
  return piece ? pieces[piece.type].symbol[piece.color] : '';
};

const lessonDrag = attachDrag(board, {
  canStart: (square) => !session.solved && session.board.pieceAt(square)?.color === 'w',
  symbol: (square) => pieceSymbol(square, session.board),
  version: () => session.record.moves.length,
  select: (square) => clickSquare(square),
  drop: (from, to) => clickSquare(to),
});

const practiceDrag = attachDrag(practiceBoard, {
  canStart: (square) => practice.playerTurn && practice.board.pieceAt(square)?.color === practice.settings.side,
  symbol: (square) => pieceSymbol(square, practice.board),
  version: () => practice.version,
  select: (square) => practiceTap(square),
  drop: (from, to) => practiceTap(to),
});

// Online match ---------------------------------------------------------------

let onlineConnection = null;
let onlineMatch = null;
let onlineConnecting = false;
let onlineError = '';
let onlineCopyStatus = '';
let onlineFocus = 'a1';

const onlineSquares = () => (onlineMatch?.color === 'b' ? [...boardSquares].reverse() : boardSquares);

function onlineSquareLabel(square, occupant) {
  const piece = occupant
    ? `${occupant.color === 'w' ? text.white : text.black}${pieces[occupant.type].name}`
    : text.empty;
  return `${square}，${piece}`;
}

function focusOnlineSquare(square) {
  onlineFocus = square;
  for (const button of onlineBoard.children) button.tabIndex = button.dataset.square === square ? 0 : -1;
  onlineBoard.querySelector(`[data-square="${square}"]`)?.focus({ preventScroll: true });
}

function onlineTap(square, promotion) {
  if (!onlineMatch) return;
  const result = onlineMatch.tap(square, promotion);
  if (result?.status === 'choose-promotion') {
    askPromotion(result.promotions, (type) => onlineTap(square, type));
    return;
  }
  renderOnline();
  focusOnlineSquare(onlineMatch.selected || square);
}

function renderOnlineBoard() {
  if (!onlineMatch) return;
  const hadFocus = onlineBoard.contains(document.activeElement);
  onlineBoard.replaceChildren(
    ...gridButtons(onlineMatch.board, {
      selected: onlineMatch.selected,
      clues: new Set(onlineMatch.guideSquares),
      squares: onlineSquares(),
      flipped: onlineMatch.color === 'b',
      focus: onlineFocus,
      onSquare: (square) => onlineTap(square),
      onNavigate: focusOnlineSquare,
      label: onlineSquareLabel,
    }),
  );
  if (hadFocus) onlineBoard.querySelector(`[data-square="${onlineFocus}"]`)?.focus({ preventScroll: true });
}

function renderOnline() {
  const match = onlineMatch;
  $('#online-setup').hidden = Boolean(match);
  $('#online-waiting').hidden = !match || match.status !== 'waiting';
  $('#online-game').hidden = !match || match.status === 'waiting';
  for (const button of [$('#online-create'), $('#online-join')]) button.disabled = onlineConnecting;
  $('#online-error').textContent = onlineConnecting ? text.online.connecting : onlineError;
  if (!match) return;
  if (match.status === 'waiting') {
    $('#online-room-code').textContent = match.room;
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
  match?.close();
  connection?.close();
  renderOnline();
}

function isOnlineView() {
  return !$('#online-view').hidden;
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
        if (isOnlineView()) renderOnline();
      },
    });
    onlineFocus = message.color === 'b' ? 'h8' : 'a1';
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
  const code = onlineRoomInput.value.trim().toUpperCase();
  if (kind === 'join' && !/^[A-HJ-NP-Z2-9]{6}$/.test(code)) {
    onlineError = text.online.errors['room-not-found'];
    renderOnline();
    return;
  }
  saveOnlineServer(storage, url);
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

const onlineDrag = attachDrag(onlineBoard, {
  canStart: (square) =>
    Boolean(onlineMatch?.playerTurn && onlineMatch.board.pieceAt(square)?.color === onlineMatch.color),
  symbol: (square) => (onlineMatch ? pieceSymbol(square, onlineMatch.board) : ''),
  version: () => onlineMatch?.moves.length ?? 0,
  select: (square) => onlineTap(square),
  drop: (from, to) => onlineTap(to),
});

$('#practice-start').addEventListener('click', () => {
  const side = document.querySelector('input[name="practice-side"]:checked')?.value || 'w';
  const assistance = document.querySelector('input[name="practice-combo"]:checked')?.value || 'learn';
  practice.start({ side, assistance, level: text.practice.combos[assistance].level });
  resetPracticeFocus();
  renderPractice();
});
$('#practice-hint').addEventListener('click', () => {
  practice.hint();
  renderPractice();
});
practiceSpeakButton.addEventListener('click', () => {
  stopSpeaking();
  const message = practice.feedback === practice.resultText ? '' : practice.feedback;
  const utterance = new SpeechSynthesisUtterance(
    [practice.statusText, message, practice.hintText].filter(Boolean).join(' '),
  );
  utterance.lang = 'zh-CN';
  speechSynthesis.speak(utterance);
});
$('#practice-claim').addEventListener('click', () => {
  practice.claimDraw();
  renderPractice();
});
$('#practice-undo').addEventListener('click', () => {
  practice.undo();
  renderPractice();
});
$('#practice-retry').addEventListener('click', () => {
  practice.retryEngine();
  renderPractice();
});
$('#practice-end').addEventListener('click', () => {
  practice.endPractice();
  renderPractice();
});
$('#practice-restart').addEventListener('click', () => {
  if (!window.confirm(text.practice.confirmRestart)) return;
  stopSpeaking();
  practice.restart();
  resetPracticeFocus();
  renderPractice();
});
$('#practice-again').addEventListener('click', () => {
  stopSpeaking();
  practice.start(practice.settings);
  resetPracticeFocus();
  renderPractice();
});
$('#practice-change-setup').addEventListener('click', () => {
  if (!practice.ended && practice.moves.length && !window.confirm(text.practice.confirmRestart)) return;
  stopSpeaking();
  practice.openSetup();
  renderPractice();
});
$('#online-create').addEventListener('click', () => startOnline('create'));
$('#online-join').addEventListener('click', () => startOnline('join'));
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

nextButton.addEventListener('click', () => {
  const next = nextLesson(session.course.id);
  if (next) selectCourse(next);
  else window.location.assign('./#courses');
});
$('#promotion-cancel').addEventListener('click', () => promotionDialog.close());
hintButton.addEventListener('click', () => {
  session.hint();
  render();
});
checkButton.addEventListener('click', () => {
  session.check();
  afterAction();
});
skipButton.addEventListener('click', () => {
  session.skipCheck();
  afterAction();
});
claimButton.addEventListener('click', () => {
  session.claim();
  afterAction();
});
$('#reset').addEventListener('click', () => {
  session.restart();
  afterAction();
});
speakButton.addEventListener('click', () => {
  stopSpeaking();
  const utterance = new SpeechSynthesisUtterance(`${session.instruction} ${session.feedback} ${session.hintText}`);
  utterance.lang = 'zh-CN';
  speechSynthesis.speak(utterance);
});

function showPage() {
  const hash = window.location.hash.slice(1);
  const catalog = ['courses', 'diagram', 'legal'].includes(hash);
  const lesson = lessons.some((course) => course.id === linkedLesson) || hash === 'board';
  const view = catalog
    ? 'catalog'
    : hash === 'growth'
      ? 'growth'
      : hash === 'practice'
        ? 'practice'
        : hash === 'online'
          ? 'online'
          : lesson
            ? 'lesson'
            : 'home';
  for (const name of ['home', 'catalog', 'growth', 'practice', 'online', 'lesson']) {
    $('#' + name + '-view').hidden = name !== view;
  }
  for (const link of document.querySelectorAll('[data-nav]')) {
    if (link.dataset.nav === (view === 'lesson' ? 'catalog' : view)) {
      link.setAttribute('aria-current', view === 'lesson' ? 'location' : 'page');
    } else link.removeAttribute('aria-current');
  }
  if (view !== 'lesson') lessonDrag.cancel();
  if (view !== 'practice') practiceDrag.cancel();
  if (view !== 'online') {
    onlineDrag.cancel();
    if (onlineMatch || onlineConnection) resetOnline();
  }
  if (view !== 'practice') practice.cancelAnalysis();
  if (view === 'practice') {
    renderPractice();
  } else if (view === 'online') {
    renderOnline();
  } else {
    stopSpeaking();
    clearTimeout(practiceIdleTimer);
    practiceIdleTimer = null;
    if (view === 'lesson') render();
    else renderOverview();
  }
  const title = view === 'lesson' ? session.course.title : text.pages[view];
  document.title = `${title} · ${text.pages.brand}`;
  if (hash === 'diagram' || hash === 'legal') document.getElementById(hash).scrollIntoView();
  else window.scrollTo({ top: 0 });
}

fillStaticText();
showPage();
window.addEventListener('hashchange', showPage);
window.addEventListener('pageshow', (event) => {
  if (event.persisted) window.location.reload();
});
