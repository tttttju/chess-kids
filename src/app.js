import { adjacentSquare } from './navigation.js';
import { lessons, pieces, knowledge } from './courses.js';
import { text } from './text.js?v=editorial-v1';
import { ensurePieceDefs, createPieceSvg, createIconSvg } from './pieces-svg.js';
import { nextLesson } from './lesson.js';
import { allSquares } from './diagram.js';
import { lessonStatus, summarizeLessons, recommendLesson, isRetestDue, knowledgeStatus } from './progress.js';
import { LearningSession } from './session.js';
import { piecesFromFen } from './rules.js';
import { EngineClient } from './engine.js';
import { createStockfishWorker } from './stockfish.js';
import { PracticeGame } from './practice.js';
import {
  loadFeedbackPreferences,
  saveFeedbackPreferences,
  loadPracticeHistory,
  loadOnlineServer,
  saveOnlineServer,
} from './storage.js';
import { CompanionSpeaker } from './companion.js';
import { Feedback } from './feedback.js';
import { buildMap } from './map.js';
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
const prefersReducedMotion = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false;
const feedback = new Feedback({
  prefs: loadFeedbackPreferences(storage),
  reducedMotion: prefersReducedMotion,
  audioFactory: () => {
    const AudioContextClass = window.AudioContext || window.webkitAudioContext;
    return AudioContextClass ? new AudioContextClass() : null;
  },
  onChange: (prefs) => saveFeedbackPreferences(storage, prefs),
});
const lessonCompanion = new CompanionSpeaker();
const practiceCompanion = new CompanionSpeaker();
let catalogMode = 'map';
let mapScrolled = false;
const engine = new EngineClient(() => new Worker(new URL('./engine-worker.js', import.meta.url), { type: 'module' }), {
  stockfish: createStockfishWorker,
});
// The practice page is the only page that loads Stockfish; start the handshake
// before the practice session restores a saved game so its first move can use it.
if (window.location.hash === '#practice') engine.warmup();
const practice = new PracticeGame(storage, engine);
practice.onChange = () => {
  const view = $('#practice-view');
  if (view && !view.hidden) renderPractice();
  syncPracticeCompanion();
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

ensurePieceDefs();
const brandSeal = $('#brand-seal');
if (brandSeal) {
  const sealPiece = createPieceSvg('n', 'brass');
  if (sealPiece) brandSeal.replaceChildren(sealPiece);
}

const ROMAN_VOLUMES = ['I', 'II', 'III', 'IV', 'V', 'VI'];
const RANKS = ['8', '7', '6', '5', '4', '3', '2', '1'];
const FILES = ['A', 'B', 'C', 'D', 'E', 'F', 'G', 'H'];

function setButtonContent(button, iconName, label) {
  if (!button) return;
  const icon = createIconSvg(iconName);
  button.replaceChildren(...(icon ? [icon, document.createTextNode(label)] : [document.createTextNode(label)]));
}

function renderBoardCoords(ranksEl, filesEl, flipped = false) {
  if (ranksEl) {
    const ranks = flipped ? [...RANKS].reverse() : RANKS;
    ranksEl.replaceChildren(...ranks.map((label) => element('span', '', label)));
  }
  if (filesEl) {
    const files = flipped ? [...FILES].reverse() : FILES;
    filesEl.replaceChildren(...files.map((label) => element('span', '', label)));
  }
}

function renderDemoBoard() {
  const demo = $('#home-demo-board');
  if (!demo) return;
  const cells = [];
  for (let rank = 5; rank >= 1; rank--) {
    for (let file = 0; file < 5; file++) {
      const square = `${String.fromCharCode(97 + file)}${rank}`;
      const cell = document.createElement('span');
      cell.className = `demo-sq ${(file + rank) % 2 ? 'dark' : 'light'}`;
      if (square === 'a1') {
        const pieceWrap = document.createElement('span');
        pieceWrap.className = 'demo-piece';
        const svg = createPieceSvg('r', 'w');
        if (svg) pieceWrap.append(svg);
        cell.append(pieceWrap);
      } else if (square === 'a5') {
        const starWrap = document.createElement('span');
        starWrap.className = 'demo-star';
        const star = createIconSvg('star');
        if (star) starWrap.append(star);
        cell.append(starWrap);
      }
      cells.push(cell);
    }
  }
  const path = document.createElement('span');
  path.className = 'demo-path';
  path.setAttribute('aria-hidden', 'true');
  demo.replaceChildren(...cells, path);
}

function fillStaticText() {
  for (const element of document.querySelectorAll('[data-copy]')) {
    element.textContent = text.pages[element.dataset.copy];
  }
  $('#overview').textContent = text.pages.overview(lessons.length);
  $('#home-more').textContent = text.pages.homeMore;
  renderDemoBoard();
  $('#change-course').textContent = text.pages.catalog;
  $('#home-progress').setAttribute('aria-label', text.pages.growth);
  $('#task-tag').textContent = text.task;
  setButtonContent($('#how-to'), 'help', text.pages.howToToggle);
  $('#how-to-body').textContent = text.howToBody;
  setButtonContent(hintButton, 'hint', text.button.hint);
  skipButton.textContent = text.button.skip;
  claimButton.textContent = text.button.claimDraw;
  setButtonContent(speakButton, 'speak', text.button.speak);
  speakButton.hidden = !('speechSynthesis' in window);
  setButtonContent(practiceSpeakButton, 'speak', text.button.speak);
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
  setButtonContent($('#catalog-map-btn'), 'map', text.map.mapView);
  setButtonContent($('#catalog-list-btn'), 'list', text.map.listView);
  $('#catalog-view-toggle').setAttribute('aria-label', text.map.viewLabel);
  $('#feedback-settings-title').textContent = text.pages.feedbackTitle;
  syncFeedbackControls();
  $('#online-setup-tag').textContent = text.online.setupTag;
  $('#online-setup-heading').textContent = text.online.setupHeading;
  $('#online-setup-intro').textContent = text.online.setupIntro;
  $('#online-create-heading').textContent = text.online.createHeading;
  $('#online-join-heading').textContent = text.online.joinHeading;
  setButtonContent($('#online-server-toggle'), 'settings', text.online.serverToggle);
  $('#online-server-label').textContent = text.online.server;
  $('#online-server-hint').textContent = text.online.serverHint;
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
  $('#about-title').textContent = text.about.title;
  $('#about-stockfish').textContent = text.about.stockfish;
  $('#about-project').textContent = text.about.project;
  $('#about-stockfish-link').textContent = text.about.stockfishSource;
  $('#about-stockfishjs-link').textContent = text.about.stockfishJsSource;
  $('#about-copying').textContent = text.about.copying;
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

function syncFeedbackControls() {
  $('#sound-toggle').checked = feedback.soundEnabled;
  $('#motion-toggle').checked = feedback.prefs.motion;
  $('#sound-label').textContent = text.pages.soundLabel(feedback.soundEnabled);
  $('#motion-label').textContent = text.pages.motionLabel(feedback.prefs.motion);
  document.documentElement.classList.toggle('reduce-motion', !feedback.motionEnabled);
}

// Shows the companion's current face and line. Called only from factual events.
function showCompanion(which, kind, facts) {
  const speaker = which === 'lesson' ? lessonCompanion : practiceCompanion;
  const reaction = speaker.react(kind, facts);
  if (!reaction) return;
  const prefix = which === 'lesson' ? '#lesson-companion' : '#practice-companion';
  $(prefix).dataset.mood = reaction.mood;
  $(prefix + '-face').src = `assets/companion/${reaction.mood}.webp`;
  $(prefix + '-line').textContent = reaction.line;
}

function fillHighlights(container, list, highlights) {
  container.hidden = !highlights.length;
  list.replaceChildren(
    ...highlights.map((item) => {
      const label = text.practice.highlights.kinds[item.kind];
      return element('li', '', label ? label(item.count) : '');
    }),
  );
}

function renderMap(model) {
  const container = $('#map');
  container.replaceChildren(
    ...model.regions.map((region, regionIndex) => {
      const section = document.createElement('section');
      section.className = 'map-region';
      section.dataset.region = region.id;
      const regionImage = new URL(`assets/map/region-${regionIndex + 1}.webp`, document.baseURI).href;
      section.style.setProperty('--region-image', `url("${regionImage}")`);
      const plate = document.createElement('div');
      plate.className = 'map-plate';
      const head = document.createElement('header');
      head.className = 'map-region-head';
      const titleWrap = document.createElement('div');
      titleWrap.className = 'map-title-wrap';
      titleWrap.append(
        element('span', 'map-volume', text.pages.volumeTag(regionIndex + 1)),
        element('h2', '', region.title),
      );
      const count = element('span', 'map-region-count', text.map.regionProgress(region.done, region.total));
      head.append(titleWrap, count);
      plate.append(head);

      const trail = document.createElement('div');
      trail.className = 'map-trail';
      const list = document.createElement('ol');
      list.className = 'map-stations';
      for (const station of region.items) {
        const item = document.createElement('li');
        const link = document.createElement('a');
        link.className = `map-station station-${station.isNext ? 'next' : station.status}`;
        link.href = station.href;
        link.dataset.lesson = station.id;
        const state = station.due ? text.button.retestDue : text.status[station.status];
        link.setAttribute('aria-label', text.map.stationLabel(station.title, station.isNext ? text.map.next : state));
        if (station.isNext) link.setAttribute('aria-current', 'step');
        const mark = document.createElement('span');
        mark.className = 'station-mark';
        mark.setAttribute('aria-hidden', 'true');
        const pieceTone = station.status === 'mastered' ? 'brass' : station.isNext ? 'w' : 'emerald';
        const pieceSvg = createPieceSvg(station.piece, pieceTone);
        if (pieceSvg) mark.append(pieceSvg);
        const badgeIcon =
          station.status === 'mastered'
            ? 'crown'
            : station.status === 'completed'
              ? 'check'
              : station.isNext
                ? 'flag'
                : null;
        if (badgeIcon) {
          const badge = document.createElement('span');
          badge.className = 'station-badge';
          const ico = createIconSvg(badgeIcon);
          if (ico) badge.append(ico);
          mark.append(badge);
        }
        const body = element('span', 'station-text', '');
        body.append(element('span', 'station-name', station.title), element('span', 'station-state', state));
        link.append(mark, body);
        item.append(link);
        list.append(item);
      }
      trail.append(list);
      section.append(plate, trail);
      return section;
    }),
  );
  const next = container.querySelector('.station-next');
  if (next && !mapScrolled && !$('#catalog-view').hidden) {
    mapScrolled = true;
    requestAnimationFrame(() =>
      next.scrollIntoView({ block: 'center', behavior: feedback.motionEnabled ? 'smooth' : 'auto' }),
    );
  }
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
  resume.textContent = hasProgress
    ? suggested
      ? text.pages.nextStation(suggested.title)
      : text.pages.resume
    : text.pages.start;

  const catalog = $('#courses');
  const tracks = $('#tracks');
  const map = buildMap(lessons, records);
  const journey = $('#home-journey');
  if (journey) {
    const nextRegionId = map.next ? map.regions.find((r) => r.items.some((item) => item.isNext))?.id : null;
    journey.replaceChildren(
      ...map.regions.map((region, index) => {
        const node = document.createElement('li');
        const state =
          region.done >= region.total ? 'mastered' : region.done > 0 || region.id === nextRegionId ? 'active' : 'idle';
        node.className = `journey-node journey-${state}`;
        node.append(
          element('span', 'journey-numeral', ROMAN_VOLUMES[index] || String(index + 1)),
          element('span', 'journey-dot', ''),
          element('span', 'journey-name', region.title),
        );
        return node;
      }),
    );
  }
  $('#catalog-map-btn').setAttribute('aria-pressed', String(catalogMode === 'map'));
  $('#catalog-list-btn').setAttribute('aria-pressed', String(catalogMode === 'list'));
  $('#map-next-note').textContent = map.next ? text.map.nextNote(map.next.title) : text.map.allDone;
  $('#map').hidden = catalogMode !== 'map';
  catalog.hidden = catalogMode !== 'list';
  if (catalogMode === 'map') renderMap(map);
  else $('#map').replaceChildren();
  catalog.replaceChildren();
  tracks.replaceChildren();
  const trackVolume = {
    diagram: text.pages.volumeTag(1),
    legal: text.pages.volumeTag(2),
    animation: text.pages.rulesTheaterTag,
  };
  for (const mode of ['diagram', 'legal', 'animation']) {
    const courses = lessons.filter((course) => course.mode === mode);
    const name = text.pages[mode];
    const count = mode === 'animation' ? text.pages.films : text.pages.count(courses.length);
    const track = document.createElement('a');
    track.className = `track track-${mode}`;
    track.href = mode === 'animation' ? 'rules-animation.html' : `./#${mode}`;
    const mark = document.createElement('span');
    mark.className = 'track-mark';
    mark.setAttribute('aria-hidden', 'true');
    const markNode =
      mode === 'animation'
        ? createIconSvg('play')
        : createPieceSvg(mode === 'diagram' ? 'n' : 'k', mode === 'diagram' ? 'emerald' : 'brass');
    if (markNode) mark.append(markNode);
    const head = document.createElement('div');
    head.className = 'track-head';
    head.append(mark, element('span', 'track-volume', trackVolume[mode]), element('small', 'track-count', count));
    track.append(head, element('h3', '', name), element('p', '', text.pages[mode + 'Intro']));
    tracks.append(track);
    if (!courses.length) continue;
    const section = document.createElement('section');
    section.id = mode;
    const heading = element('h2', 'section-heading editorial-divider', name);
    heading.append(element('small', 'group-count', count));
    const list = element('div', 'lesson-list', '');
    for (const course of courses) {
      const index = lessons.indexOf(course);
      const link = element('a', 'lesson-link', '');
      const due = isRetestDue(records[index].progress);
      link.href = lessonHref(course) + (due ? '&retest=1' : '');
      const piece = document.createElement('b');
      piece.className = 'lesson-piece';
      piece.setAttribute('aria-hidden', 'true');
      const pieceSvg = createPieceSvg(course.piece, 'emerald');
      if (pieceSvg) piece.append(pieceSvg);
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
      const seal = document.createElement('span');
      seal.className = 'knowledge-seal';
      seal.setAttribute('aria-hidden', 'true');
      if (point.status === 'mastered') {
        const ico = createIconSvg('crown');
        if (ico) seal.append(ico);
      } else if (point.status === 'practicing') {
        seal.append(element('span', 'seal-arc', ''));
      }
      item.append(seal, element('span', 'knowledge-text', `${point.title}：${text.knowledgeStatus[point.status]}`));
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
  setButtonContent(
    $('#reset'),
    'restart',
    session.record.recoveryRequired ? text.button.restartDamaged : text.button.restart,
  );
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

function squareLabel(square, occupant, isTarget, isClue, isLastMove) {
  const piece = occupant
    ? `${occupant.color === 'w' ? text.white : text.black}${pieces[occupant.type].name}`
    : text.empty;
  return `${square}，${piece}${isTarget ? text.target : ''}${isClue ? text.clue : ''}${isLastMove ? text.lastMove : ''}`;
}

function askPromotion(promotions, onPick, color = 'w') {
  $('#promotion-options').replaceChildren(
    ...promotions.map((type) => {
      const option = document.createElement('button');
      option.className = 'secondary promo-card';
      const iconWrap = document.createElement('span');
      iconWrap.className = 'promo-piece';
      iconWrap.setAttribute('aria-hidden', 'true');
      const svg = createPieceSvg(type, color);
      if (svg) iconWrap.append(svg);
      option.append(iconWrap, element('span', 'promo-name', pieces[type].name));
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
  const before = {
    solved: session.solved,
    errors: session.record.errors,
    key: session.board.key,
    selected: session.selected,
  };
  const result = session.click(square, promotion);
  if (result?.status === 'choose-promotion') {
    askPromotion(result.promotions, (type) => clickSquare(square, type));
    focusSquare(square);
    return;
  }
  render();
  focusSquare(square);
  announceLessonTap(before);
}

// The companion only reacts after the session has already decided the outcome.
function announceLessonTap(before) {
  if (session.solved && !before.solved) {
    if (session.phase === 'check') {
      showCompanion('lesson', session.record.errors === 0 ? 'lesson-check-passed' : 'lesson-check-soft');
    } else {
      showCompanion('lesson', 'lesson-solved');
    }
    feedback.play('solved');
    return;
  }
  if (session.record.errors > before.errors) {
    showCompanion('lesson', 'lesson-blocked');
    feedback.play('gentle');
  } else if (session.board.key !== before.key) {
    showCompanion('lesson', 'lesson-progress');
    feedback.play('move');
  } else if (session.selected && session.selected !== before.selected) {
    showCompanion('lesson', 'lesson-select');
  }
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
    lastMove = null,
  },
) {
  return squares.map((square) => {
    const occupant = boardState.pieceAt(square);
    const file = square.charCodeAt(0) - 97;
    const rank = Number(square[1]);
    const isLastMove = Boolean(lastMove) && (square === lastMove.from || square === lastMove.to);
    const button = document.createElement('button');
    button.dataset.square = square;
    button.tabIndex = square === focus ? 0 : -1;
    button.className = `square ${(file + rank) % 2 ? 'dark' : 'light'}${square === selected ? ' selected' : ''}${isLastMove ? ' last-move' : ''}`;
    button.setAttribute('aria-label', label(square, occupant, targets.has(square), clues.has(square), isLastMove));
    const showFile = flipped ? rank === 8 : rank === 1;
    const showRank = flipped ? square[0] === 'h' : square[0] === 'a';
    for (const [show, className, content] of [
      [showRank, 'coord coord-rank', String(rank)],
      [showFile, 'coord coord-file', square[0]],
    ]) {
      if (!show) continue;
      const coord = document.createElement('span');
      coord.className = className;
      coord.textContent = content;
      coord.setAttribute('aria-hidden', 'true');
      button.append(coord);
    }
    if (occupant) {
      const span = document.createElement('span');
      span.className = occupant.color === 'b' ? 'piece black-piece' : 'piece';
      const pieceSvg = createPieceSvg(occupant.type, occupant.color);
      if (pieceSvg) span.append(pieceSvg);
      button.append(span);
    }
    if (clues.has(square)) {
      const mark = document.createElement('span');
      mark.className = occupant ? 'clue clue-capture' : 'clue';
      mark.setAttribute('aria-hidden', 'true');
      button.append(mark);
    }
    if (targets.has(square)) {
      const mark = document.createElement('span');
      mark.className = 'star';
      mark.setAttribute('aria-hidden', 'true');
      const star = createIconSvg('star', { className: 'star-svg' });
      if (star) mark.append(star);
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
function attachDrag(container, { canStart, piece, version, select, drop }) {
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
      const dragged = piece(drag.from);
      const ghost = document.createElement('span');
      ghost.className = dragged?.color === 'b' ? 'drag-ghost black-piece' : 'drag-ghost';
      if (dragged) {
        const svg = createPieceSvg(dragged.type, dragged.color);
        if (svg) ghost.append(svg);
      }
      ghost.style.width = `${size}px`;
      ghost.style.height = `${size}px`;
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
  renderBoardCoords($('#lesson-ranks'), $('#lesson-files'), false);
  board.replaceChildren(
    ...gridButtons(session.board, {
      selected: session.selected && !session.solved ? session.selected : null,
      targets: new Set(session.targetSquares),
      clues: new Set(session.clueSquares),
      lastMove: session.lastMove,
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
let practiceCompanionState = 'setup';

function practiceResultEvent() {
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
    showCompanion('practice', 'practice-thinking');
  } else if (state === 'turn') {
    showCompanion('practice', 'practice-turn');
  } else if (state.startsWith('ended:')) {
    const kind = practiceResultEvent();
    showCompanion('practice', kind, { highlights: practice.highlights });
    feedback.play(kind === 'practice-win' || kind === 'practice-draw' ? 'solved' : 'gentle');
  } else if (previous !== 'thinking') {
    showCompanion('practice', 'practice-moved');
  }
}

function announcePracticeTap(result) {
  switch (result?.status) {
    case 'select':
      showCompanion('practice', 'practice-select');
      break;
    case 'warn':
      showCompanion('practice', 'practice-warn');
      feedback.play('gentle');
      break;
    case 'illegal':
      showCompanion('practice', 'practice-illegal');
      feedback.play('gentle');
      break;
    case 'moved':
      showCompanion('practice', practice.lastEvent || 'practice-moved');
      feedback.play('move');
      break;
    default:
      break;
  }
}

function practiceSquareLabel(square, occupant, isTarget, isClue, isLastMove) {
  const piece = occupant
    ? `${occupant.color === 'w' ? text.white : text.black}${pieces[occupant.type].name}`
    : text.empty;
  return `${square}，${piece}${isClue ? text.practice.destination : ''}${isLastMove ? text.practice.lastMoveSquare : ''}`;
}

function focusPracticeSquare(square) {
  practiceFocus = square;
  for (const button of practiceBoard.children) button.tabIndex = button.dataset.square === square ? 0 : -1;
  practiceBoard.querySelector(`[data-square="${square}"]`)?.focus({ preventScroll: true });
}

function practiceTap(square, promotion) {
  const result = practice.tap(square, promotion);
  if (result?.status === 'choose-promotion') {
    askPromotion(result.promotions, (type) => practiceTap(square, type), practice.settings.side);
    return;
  }
  renderPractice();
  focusPracticeSquare(practice.selected || square);
  announcePracticeTap(result);
}

function renderPracticeBoard() {
  const hadFocus = practiceBoard.contains(document.activeElement);
  const clues = new Set([...practice.guideSquares, ...practice.hintSquares]);
  // Playing Black means looking at the board from Black's side, as in an online game.
  const flipped = practice.settings.side === 'b';
  renderBoardCoords($('#practice-ranks'), $('#practice-files'), flipped);
  practiceBoard.replaceChildren(
    ...gridButtons(practice.board, {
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
    ...['w', 'b'].map((side) => {
      const label = choiceRadio('practice-side', side, text.practice.sides[side], practice.settings.side === side);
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
  const comboPiece = { learn: 'p', try: 'n', solo: 'k' };
  $('#practice-combos').replaceChildren(
    ...COMBO_ORDER.map((assistance) => {
      const combo = text.practice.combos[assistance];
      const label = choiceRadio('practice-combo', assistance, '', practice.settings.assistance === assistance);
      label.classList.add('choice-combo');
      const emblem = document.createElement('span');
      emblem.className = 'choice-emblem';
      emblem.setAttribute('aria-hidden', 'true');
      const pieceSvg = createPieceSvg(comboPiece[assistance], 'emerald');
      if (pieceSvg) emblem.append(pieceSvg);
      label.querySelector('input').after(emblem);
      label
        .querySelector('span:last-child')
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
      const pieceSvg = createPieceSvg(occupant.type, occupant.color);
      if (pieceSvg) cell.append(pieceSvg);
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
  fillHighlights($('#practice-highlights'), $('#practice-highlights-list'), practice.highlights);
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
  fillHighlights($('#practice-last-highlights'), $('#practice-last-highlights-list'), record.highlights || []);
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
      const outcome =
        record.result.reason === 'early'
          ? 'early'
          : record.result.winner === null
            ? 'draw'
            : record.result.winner === record.settings.side
              ? 'win'
              : 'lose';
      item.dataset.outcome = outcome;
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
  setButtonContent($('#practice-undo'), 'undo', practice.undoLabel);
  $('#practice-retry').hidden = practice.ended || !practice.engineFailed;
  $('#practice-end').hidden = practice.ended;
  $('#practice-restart').hidden = practice.ended;
  $('#practice-again').hidden = !practice.ended;
  renderPracticeReview();
  schedulePracticeHint();
  syncPracticeCompanion();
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

const pieceAt = (square, boardState) => boardState.pieceAt(square);

const lessonDrag = attachDrag(board, {
  canStart: (square) => !session.solved && session.board.pieceAt(square)?.color === 'w',
  piece: (square) => pieceAt(square, session.board),
  version: () => session.record.moves.length,
  select: (square) => clickSquare(square),
  drop: (from, to) => clickSquare(to),
});

const practiceDrag = attachDrag(practiceBoard, {
  canStart: (square) => practice.playerTurn && practice.board.pieceAt(square)?.color === practice.settings.side,
  piece: (square) => pieceAt(square, practice.board),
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

function onlineSquareLabel(square, occupant, isTarget, isClue, isLastMove) {
  const piece = occupant
    ? `${occupant.color === 'w' ? text.white : text.black}${pieces[occupant.type].name}`
    : text.empty;
  return `${square}，${piece}${isLastMove ? text.online.lastMoveSquare : ''}`;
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
    askPromotion(result.promotions, (type) => onlineTap(square, type), onlineMatch.color);
    return;
  }
  renderOnline();
  focusOnlineSquare(onlineMatch.selected || square);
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
}

function renderOnline() {
  const match = onlineMatch;
  $('#online-setup').hidden = Boolean(match);
  $('#online-waiting').hidden = !match || match.status !== 'waiting';
  $('#online-game').hidden = !match || match.status === 'waiting';
  for (const button of [$('#online-create'), $('#online-join')]) button.disabled = onlineConnecting;
  $('#online-error').textContent = onlineConnecting ? text.online.connecting : onlineError;
  if (
    onlineError === text.online.invalidServer ||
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
  piece: (square) => (onlineMatch ? pieceAt(square, onlineMatch.board) : null),
  version: () => onlineMatch?.moves.length ?? 0,
  select: (square) => onlineTap(square),
  drop: (from, to) => onlineTap(to),
});

$('#catalog-map-btn').addEventListener('click', () => {
  catalogMode = 'map';
  renderOverview();
});
$('#catalog-list-btn').addEventListener('click', () => {
  catalogMode = 'list';
  renderOverview();
});
$('#sound-toggle').addEventListener('change', (event) => {
  feedback.setSound(event.target.checked);
  syncFeedbackControls();
  if (event.target.checked) feedback.play('move');
});
$('#motion-toggle').addEventListener('change', (event) => {
  feedback.setMotion(event.target.checked);
  syncFeedbackControls();
});
$('#practice-start').addEventListener('click', () => {
  const side = document.querySelector('input[name="practice-side"]:checked')?.value || 'w';
  const assistance = document.querySelector('input[name="practice-combo"]:checked')?.value || 'learn';
  practiceCompanionState = 'setup';
  practiceCompanion.reset();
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
  showCompanion('practice', 'practice-undo');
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
  practiceCompanionState = 'setup';
  practiceCompanion.reset();
  practice.restart();
  resetPracticeFocus();
  renderPractice();
});
$('#practice-again').addEventListener('click', () => {
  stopSpeaking();
  practiceCompanionState = 'setup';
  practiceCompanion.reset();
  practice.start(practice.settings);
  resetPracticeFocus();
  renderPractice();
});
$('#practice-change-setup').addEventListener('click', () => {
  if (!practice.ended && practice.moves.length && !window.confirm(text.practice.confirmRestart)) return;
  stopSpeaking();
  practiceCompanionState = 'setup';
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
  showCompanion('lesson', 'lesson-hint');
});
checkButton.addEventListener('click', () => {
  session.check();
  afterAction();
  if (session.phase === 'check') showCompanion('lesson', 'lesson-check-start');
});
skipButton.addEventListener('click', () => {
  session.skipCheck();
  afterAction();
  showCompanion('lesson', 'lesson-skipped');
});
claimButton.addEventListener('click', () => {
  const errors = session.record.errors;
  session.claim();
  afterAction();
  showCompanion(
    'lesson',
    session.phase === 'check' ? (errors === 0 ? 'lesson-check-passed' : 'lesson-check-soft') : 'lesson-solved',
  );
  feedback.play('solved');
});
$('#reset').addEventListener('click', () => {
  session.restart();
  afterAction();
  showCompanion('lesson', 'lesson-restarted');
});
speakButton.addEventListener('click', () => {
  stopSpeaking();
  const utterance = new SpeechSynthesisUtterance(`${session.instruction} ${session.feedback} ${session.hintText}`);
  utterance.lang = 'zh-CN';
  speechSynthesis.speak(utterance);
});

let activeView = null;

function showPage() {
  const hash = window.location.hash.slice(1);
  const catalog = ['courses', 'diagram', 'legal'].includes(hash);
  if (hash === 'diagram' || hash === 'legal') catalogMode = 'list';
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
  if (view === 'practice') engine.warmup();
  else if (activeView === 'practice') engine.terminate();
  activeView = view;
  if (view === 'practice') {
    renderPractice();
  } else if (view === 'online') {
    renderOnline();
  } else {
    stopSpeaking();
    clearTimeout(practiceIdleTimer);
    practiceIdleTimer = null;
    if (view === 'lesson') {
      lessonCompanion.reset();
      render();
      showCompanion('lesson', session.solved ? 'lesson-already-solved' : 'lesson-welcome');
    } else {
      if (view === 'catalog') mapScrolled = false;
      renderOverview();
    }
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
