import { adjacentSquare } from './navigation.js';
import { lessons, pieces, knowledge } from './courses.js';
import { text } from './text.js?v=school-v1';
import { nextLesson } from './lesson.js';
import { allSquares } from './diagram.js';
import { lessonStatus, summarizeLessons, recommendLesson, knowledgeStatus } from './progress.js';
import { LearningSession } from './session.js';

let storage;
try { storage = window.localStorage; } catch { storage = null; }
const session = new LearningSession(storage);
const linkedLesson = new URLSearchParams(window.location.search).get('lesson');
if (linkedLesson) session.select(linkedLesson);
const $ = selector => document.querySelector(selector);
const board = $('#board');
const hintButton = $('#hint-button');
const checkButton = $('#check-button');
const skipButton = $('#skip-button');
const claimButton = $('#claim-button');
const nextButton = $('#next-button');
const speakButton = $('#speak-button');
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
  $('#promotion-title').textContent = text.promotionTitle;
  $('#promotion-cancel').textContent = text.button.cancel;
}

const lessonHref = course => `?lesson=${encodeURIComponent(course.id)}`;

function selectCourse(course) {
  window.location.assign(lessonHref(course));
}

function element(tag, className, content) {
  const node = document.createElement(tag);
  node.className = className;
  node.textContent = content;
  return node;
}

function renderOverview() {
  const records = lessons.map(course => session.read(course));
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
  resume.textContent = hasProgress ? text.pages.resume : text.pages.start;

  const catalog = $('#courses');
  const tracks = $('#tracks');
  catalog.replaceChildren();
  tracks.replaceChildren();
  for (const mode of ['diagram', 'legal', 'animation']) {
    const courses = lessons.filter(course => course.mode === mode);
    const name = text.pages[mode];
    const count = mode === 'animation' ? text.pages.films : text.pages.count(courses.length);
    const track = document.createElement('a');
    track.className = `track track-${mode}`;
    track.href = mode === 'animation' ? 'rules-animation.html' : `./#${mode}`;
    const mark = element('span', 'track-mark', { diagram: '♞', legal: '♚', animation: '▷' }[mode]);
    mark.setAttribute('aria-hidden', 'true');
    track.append(mark, element('small', 'track-count', count), element('h3', '', name),
      element('p', '', text.pages[mode + 'Intro']));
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
      link.href = lessonHref(course);
      const piece = element('b', 'lesson-piece', pieces[course.piece].symbol.b);
      piece.setAttribute('aria-hidden', 'true');
      link.append(piece, element('strong', '', course.title),
        element('small', 'lesson-state', text.status[lessonStatus(records[index])]));
      list.append(link);
    }
    section.append(heading, list);
    catalog.append(section);
  }
  const recommended = recommendLesson(lessons, records);
  const button = $('#recommended');
  button.hidden = !recommended;
  button.textContent = recommended ? text.button.recommended(recommended.title) : '';
  button.onclick = recommended ? () => selectCourse(recommended) : null;
  $('#course-summary').textContent = text.summary(lessons.length, counts);
  const list = $('#knowledge');
  list.replaceChildren(...knowledgeStatus(knowledge, lessons, records).map(point => {
    const item = document.createElement('li');
    item.className = `knowledge-${point.status}`;
    item.textContent = `${point.title}：${text.knowledgeStatus[point.status]}`;
    return item;
  }));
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
  $('#progress').textContent = checking && !session.solved ? text.progress.checking : text.progress[status] || text.progress.practicing;
}

function focusSquare(square) {
  focusedSquare = square;
  for (const button of board.children) button.tabIndex = button.dataset.square === square ? 0 : -1;
  board.querySelector(`[data-square="${square}"]`)?.focus();
}

function squareLabel(square, occupant, isTarget, isClue) {
  const piece = occupant ? `${occupant.color === 'w' ? text.white : text.black}${pieces[occupant.type].name}` : text.empty;
  return `${square}，${piece}${isTarget ? text.target : ''}${isClue ? text.clue : ''}`;
}

function clickSquare(square, promotion) {
  const result = session.click(square, promotion);
  if (result?.status === 'choose-promotion') {
    $('#promotion-options').replaceChildren(...result.promotions.map(type => {
      const option = document.createElement('button');
      option.className = 'secondary';
      option.textContent = pieces[type].name;
      option.addEventListener('click', () => {
        promotionDialog.close();
        clickSquare(square, type);
      });
      return option;
    }));
    focusSquare(square);
    promotionDialog.showModal();
    return;
  }
  render();
  focusSquare(square);
}

function renderBoard() {
  const clues = new Set(session.clueSquares);
  const targets = new Set(session.targetSquares);
  const squares = [...allSquares].sort((a, b) => b[1] - a[1] || a.charCodeAt(0) - b.charCodeAt(0));
  board.replaceChildren(...squares.map(square => {
    const occupant = session.board.pieceAt(square);
    const file = square.charCodeAt(0) - 97;
    const rank = Number(square[1]);
    const button = document.createElement('button');
    button.dataset.square = square;
    button.tabIndex = square === focusedSquare ? 0 : -1;
    button.className = `square ${(file + rank) % 2 ? 'dark' : 'light'}${square === session.selected && !session.solved ? ' selected' : ''}`;
    button.setAttribute('aria-label', squareLabel(square, occupant, targets.has(square), clues.has(square)));
    if (occupant) {
      const span = document.createElement('span');
      span.className = occupant.color === 'b' ? 'piece black-piece' : 'piece';
      span.textContent = pieces[occupant.type].symbol[occupant.color];
      button.append(span);
    }
    for (const [show, className, content] of [[clues.has(square), 'clue', ''], [targets.has(square), 'star', '★']]) {
      if (!show) continue;
      const mark = document.createElement('span');
      mark.className = className;
      mark.textContent = content;
      mark.setAttribute('aria-hidden', 'true');
      button.append(mark);
    }
    button.addEventListener('click', () => clickSquare(square));
    button.addEventListener('keydown', event => {
      const next = adjacentSquare(square, event.key);
      if (!next) return;
      event.preventDefault();
      focusSquare(next);
    });
    return button;
  }));
}

function render() {
  renderPanel();
  renderBoard();
}

function afterAction() {
  render();
  focusSquare(session.selected || focusedSquare);
}

nextButton.addEventListener('click', () => {
  const next = nextLesson(session.course.id);
  if (next) selectCourse(next);
  else window.location.assign('./#courses');
});
$('#promotion-cancel').addEventListener('click', () => promotionDialog.close());
hintButton.addEventListener('click', () => { session.hint(); render(); });
checkButton.addEventListener('click', () => { session.check(); afterAction(); });
skipButton.addEventListener('click', () => { session.skipCheck(); afterAction(); });
claimButton.addEventListener('click', () => { session.claim(); afterAction(); });
$('#reset').addEventListener('click', () => { session.restart(); afterAction(); });
speakButton.addEventListener('click', () => {
  speechSynthesis.cancel();
  const utterance = new SpeechSynthesisUtterance(`${session.instruction} ${session.feedback} ${session.hintText}`);
  utterance.lang = 'zh-CN';
  speechSynthesis.speak(utterance);
});

function showPage() {
  const hash = window.location.hash.slice(1);
  const catalog = ['courses', 'diagram', 'legal'].includes(hash);
  const lesson = lessons.some(course => course.id === linkedLesson) || hash === 'board';
  const view = catalog ? 'catalog' : hash === 'growth' ? 'growth' : lesson ? 'lesson' : 'home';
  for (const name of ['home', 'catalog', 'growth', 'lesson']) {
    $('#' + name + '-view').hidden = name !== view;
  }
  for (const link of document.querySelectorAll('[data-nav]')) {
    if (link.dataset.nav === (view === 'lesson' ? 'catalog' : view)) {
      link.setAttribute('aria-current', view === 'lesson' ? 'location' : 'page');
    } else link.removeAttribute('aria-current');
  }
  if (view === 'lesson') render();
  else renderOverview();
  const title = view === 'lesson' ? session.course.title : text.pages[view];
  document.title = `${title} · ${text.pages.brand}`;
  if (hash === 'diagram' || hash === 'legal') document.getElementById(hash).scrollIntoView();
}

fillStaticText();
showPage();
window.addEventListener('hashchange', showPage);
window.addEventListener('pageshow', event => {
  if (event.persisted) window.location.reload();
});
