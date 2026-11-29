import { adjacentSquare } from './navigation.js';
import { lessons, pieces, knowledge } from './courses.js';
import { text } from './text.js?v=lesson-links';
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
const nextButton = $('#next-button');
const speakButton = $('#speak-button');
const promotionDialog = $('#promotion-dialog');
let focusedSquare = session.selected || 'a1';

function fillStaticText() {
  document.title = text.pageTitle;
  $('#tagline').textContent = text.tagline;
  $('#eyebrow').textContent = text.eyebrow;
  $('#intro').textContent = text.intro;
  $('#choose-course').textContent = text.chooseCourse;
  $('#change-course').textContent = text.button.changeCourse;
  $('#task-tag').textContent = text.task;
  $('#how-to').textContent = text.howTo;
  $('#how-to-body').textContent = text.howToBody;
  hintButton.textContent = text.button.hint;
  skipButton.textContent = text.button.skip;
  nextButton.textContent = text.button.next;
  speakButton.textContent = text.button.speak;
  speakButton.hidden = !('speechSynthesis' in window);
  $('#promotion-title').textContent = text.promotionTitle;
  $('#promotion-cancel').textContent = text.button.cancel;
}

function selectCourse(course) {
  session.select(course.id);
  if (linkedLesson) {
    const url = new URL(window.location.href);
    url.searchParams.set('lesson', course.id);
    history.replaceState(null, '', url);
  }
  render();
  focusSquare(session.selected || focusedSquare);
}

function renderCourses() {
  const container = $('#courses');
  container.replaceChildren();
  const records = lessons.map(course => session.read(course));
  lessons.forEach((course, index) => {
    const button = document.createElement('button');
    button.className = 'secondary';
    button.textContent = `${course.title} · ${text.status[lessonStatus(records[index])]}`;
    if (course.id === session.course.id) button.setAttribute('aria-current', 'true');
    button.addEventListener('click', () => selectCourse(course));
    container.append(button);
  });
  const recommended = recommendLesson(lessons, records);
  const button = $('#recommended');
  button.hidden = !recommended;
  button.textContent = recommended ? text.button.recommended(recommended.title) : '';
  button.onclick = recommended ? () => selectCourse(recommended) : null;
  $('#course-summary').textContent = text.summary(lessons.length, summarizeLessons(records));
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
  const checking = session.phase === 'check';
  nextButton.hidden = !progress.practiceDone || !nextLesson(course.id);
  checkButton.hidden = !progress.practiceDone || (checking && !session.solved);
  checkButton.textContent = checking || status === 'mastered' ? text.button.checkAgain : text.button.check;
  skipButton.hidden = !checking || session.solved;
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
  renderCourses();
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
});
$('#promotion-cancel').addEventListener('click', () => promotionDialog.close());
hintButton.addEventListener('click', () => { session.hint(); render(); });
checkButton.addEventListener('click', () => { session.check(); afterAction(); });
skipButton.addEventListener('click', () => { session.skipCheck(); afterAction(); });
$('#reset').addEventListener('click', () => { session.restart(); afterAction(); });
speakButton.addEventListener('click', () => {
  speechSynthesis.cancel();
  const utterance = new SpeechSynthesisUtterance(`${session.instruction} ${session.feedback} ${session.hintText}`);
  utterance.lang = 'zh-CN';
  speechSynthesis.speak(utterance);
});

fillStaticText();
render();
