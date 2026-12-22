// Home folio, catalog map/list and growth view rendering. Rendering only:
// reads session records and forwards navigation, never checks chess goals.
import { lessons, knowledge } from '../courses.js';
import { text } from '../text.js?v=editorial-v4';
import { createPieceSvg, createIconSvg } from '../pieces-svg.js';
import {
  lessonStatus,
  summarizeLessons,
  recommendLesson,
  isRetestDue,
  knowledgeStatus,
  localDay,
} from '../progress.js';
import { loadEvents, loadMistakes, loadPracticeHistory } from '../storage.js';
import { buildMap } from '../map.js';
import { weeklyReport } from '../report.js';
import { dailyTasks } from '../rewards.js';
import { activeMistakes, materializeMistake } from '../adaptive.js';
import { textHash } from '../voice-player.js';
import { $, element, historyResult, historyDate, setButtonContent } from './dom.js';
import { lessonHref, needsRetest } from './lesson-nav.js';

const ROMAN_VOLUMES = ['I', 'II', 'III', 'IV', 'V', 'VI', 'VII', 'VIII', 'IX'];

export function createOverviewView(ctx) {
  let catalogMode = 'map';
  let tasksAllDoneSeen = null;
  let mapScrolled = false;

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

  function syncFeedbackControls() {
    const feedback = ctx.state.feedback;
    $('#sound-toggle').checked = feedback.soundEnabled;
    $('#motion-toggle').checked = feedback.prefs.motion;
    $('#companion-voice-toggle').checked = feedback.prefs.companionVoice;
    $('#sound-label').textContent = text.pages.soundLabel(feedback.soundEnabled);
    $('#motion-label').textContent = text.pages.motionLabel(feedback.prefs.motion);
    $('#companion-voice-label').textContent = text.pages.companionVoiceLabel(feedback.prefs.companionVoice);
    $('#auto-read-toggle').checked = feedback.prefs.autoRead;
    $('#auto-read-label').textContent = text.pages.autoReadLabel(feedback.prefs.autoRead);
    $('#sfx-volume').value = feedback.prefs.sfxVolume;
    $('#sfx-volume').disabled = !feedback.soundEnabled;
    $('#voice-volume').value = feedback.prefs.voiceVolume;
    $('#voice-volume').disabled = !feedback.prefs.companionVoice && !feedback.prefs.autoRead;
    document.documentElement.classList.toggle('reduce-motion', !feedback.motionEnabled);
  }

  function fillText() {
    renderDemoBoard();
    $('#home-more').textContent = text.pages.homeMore;
    setButtonContent($('#catalog-map-btn'), 'map', text.map.mapView);
    setButtonContent($('#catalog-list-btn'), 'list', text.map.listView);
    $('#catalog-view-toggle').setAttribute('aria-label', text.map.viewLabel);
    $('#feedback-settings-title').textContent = text.pages.feedbackTitle;
    $('#sfx-volume-label').textContent = text.pages.sfxVolumeLabel;
    $('#voice-volume-label').textContent = text.pages.voiceVolumeLabel;
    for (const option of $('#sfx-volume').options) {
      option.textContent = text.pages.volumeLevels[option.value];
    }
    for (const option of $('#voice-volume').options) {
      option.textContent = text.pages.volumeLevels[option.value];
    }
    $('#daily-tasks-title').textContent = text.tasks.heading;
    $('#daily-tasks-intro').textContent = text.tasks.intro;
    $('#daily-drill-title').textContent = text.adaptive.homeHeading;
    $('#mistakes-title').textContent = text.adaptive.mistakesHeading;
    $('#mistakes-intro').textContent = text.adaptive.mistakesIntro;
    $('#parent-report-summary').textContent = text.report.summary;
    $('#parent-report-intro').textContent = text.report.intro;
    $('#report-days-title').textContent = text.report.daysTitle;
    $('#report-again-title').textContent = text.report.practiceAgainTitle;
    syncFeedbackControls();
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
        list.dataset.count = String(region.items.length);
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
        next.scrollIntoView({ block: 'center', behavior: ctx.state.feedback.motionEnabled ? 'smooth' : 'auto' }),
      );
    }
  }

  function renderPracticeHistory(history = loadPracticeHistory(ctx.state.storage)) {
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
  }

  function renderDailyDrillCard(taskModel, mistakes) {
    const dueList = activeMistakes(mistakes);
    const intro = $('#daily-drill-intro');
    const meta = $('#daily-drill-meta');
    const start = $('#daily-drill-start');
    const mistakesLink = $('#daily-drill-mistakes');
    intro.textContent = taskModel.drillDone ? text.adaptive.homeDoneIntro : text.adaptive.homeIntro;
    start.textContent = taskModel.drillDone ? text.adaptive.againButton : text.adaptive.startButton;
    meta.hidden = !dueList.length;
    meta.textContent = dueList.length ? text.adaptive.homeMistakeHint(dueList.length) : '';
    mistakesLink.hidden = !dueList.length;
    mistakesLink.textContent = dueList.length ? text.adaptive.mistakesLink(dueList.length) : '';
  }

  function renderMistakesCard(mistakes) {
    const listEl = $('#mistakes-list');
    const emptyEl = $('#mistakes-empty');
    const countEl = $('#mistakes-count');
    const today = localDay();
    const entries = activeMistakes(mistakes, today);
    countEl.textContent = entries.length ? text.adaptive.mistakeCount(entries.length) : '';
    emptyEl.hidden = Boolean(entries.length);
    emptyEl.textContent = text.adaptive.mistakesEmpty;
    listEl.replaceChildren(
      ...entries.map((entry) => {
        const item = materializeMistake(entry);
        const point = knowledge.find((k) => k.id === entry.knowledge);
        const row = element('li', 'mistake-row', '');
        row.dataset.mistakeId = entry.id;
        const body = element('div', 'mistake-body', '');
        body.append(element('strong', 'mistake-title', item ? item.title : entry.id));
        const waitDays = entry.dueDay - today;
        const dueLabel = waitDays <= 0 ? text.adaptive.mistakeDue : text.adaptive.mistakeLater(waitDays);
        const metaText = point ? `${point.title} · ${dueLabel}` : dueLabel;
        body.append(element('small', 'mistake-meta', metaText));
        const button = document.createElement('button');
        button.type = 'button';
        button.className = 'secondary mistake-review-btn';
        button.textContent = text.adaptive.mistakeReviewBtn;
        button.addEventListener('click', () => ctx.startMistakeReview(entry));
        row.append(body, button);
        return row;
      }),
    );
  }

  function renderDailyTasks(records, events, mistakes) {
    const model = dailyTasks(events, records);
    renderDailyDrillCard(model, mistakes);

    // 本次会话里从「未完成」变为「全部点亮」后的首次首页渲染读一次庆祝；
    // 打开页面时就已全部完成（刷新恢复）不读。
    if (model.allDone && tasksAllDoneSeen === false && !$('#home-view').hidden) {
      ctx.state.voice?.say(textHash(text.tasks.allDone));
    }
    tasksAllDoneSeen = model.allDone;
    const card = $('#daily-tasks');
    const list = $('#daily-tasks-list');
    const celebrate = $('#daily-tasks-celebrate');
    card.classList.toggle('is-complete', model.allDone);
    celebrate.hidden = !model.allDone;
    celebrate.textContent = model.allDone ? text.tasks.allDone : '';
    list.replaceChildren(
      ...model.tasks.map((task) => {
        const copy = text.tasks.items[task.id];
        const item = element('li', 'daily-task', '');
        item.dataset.task = task.id;
        item.dataset.done = String(task.done);
        const mark = element('span', 'daily-task-mark', '');
        if (task.done) {
          mark.setAttribute('role', 'img');
          mark.setAttribute('aria-label', text.tasks.doneLabel);
          const check = createIconSvg('check');
          if (check) mark.append(check);
        } else mark.setAttribute('aria-hidden', 'true');
        const label = element('span', 'daily-task-label', copy.label);
        if (task.done) {
          item.append(mark, label, element('span', 'daily-task-copy', copy.done));
        } else {
          const link = element('a', 'daily-task-link', '');
          link.href = task.href;
          if (task.id === 'practice' && task.review) link.textContent = copy.review;
          else if (task.id === 'game') link.textContent = copy.guide;
          else {
            const course = lessons.find((lesson) => lesson.id === task.lessonId);
            link.textContent = copy.guide(course ? course.title : '');
          }
          item.append(mark, label, link);
        }
        return item;
      }),
    );
  }

  function renderParentReport(records, events, history) {
    const report = weeklyReport(events, records, history.games);
    const empty = $('#parent-report-empty');
    const content = $('#parent-report-content');
    empty.textContent = text.report.empty;
    empty.hidden = !report.empty;
    content.hidden = report.empty;
    if (report.empty) return;

    const today = localDay();
    const days = $('#report-days');
    days.replaceChildren(
      ...report.daysActive.map((active, index) => {
        const dayNumber = today - 6 + index;
        const date = new Date(dayNumber * 86400000);
        const month = date.getUTCMonth() + 1;
        const dateNumber = date.getUTCDate();
        const weekday = text.report.weekdays[date.getUTCDay()];
        const dateLabel = text.report.dateLabel(month, dateNumber);
        const item = element('li', `report-day${active ? ' is-active' : ''}${index === 6 ? ' is-today' : ''}`, '');
        item.dataset.active = String(active);
        item.setAttribute('aria-label', text.report.dayLabel(dateLabel, active));
        const cell = element('span', 'report-day-cell', '');
        cell.setAttribute('aria-hidden', 'true');
        if (active) {
          const check = createIconSvg('check');
          if (check) cell.append(check);
        }
        item.append(
          cell,
          element('span', 'report-day-name', `周${weekday}`),
          element('span', 'report-day-date', `${month}/${dateNumber}`),
        );
        return item;
      }),
    );

    const stats = $('#report-stats');
    const gameStats = report.gamesFinished;
    const makeStat = (label, value, detail = '') => {
      const wrap = element('div', 'report-stat', '');
      wrap.append(element('dt', '', label), element('dd', '', value));
      if (detail) wrap.append(element('p', 'report-stat-detail', detail));
      return wrap;
    };
    stats.replaceChildren(
      makeStat(text.report.stats.lessons, text.report.stats.lessonsValue(report.lessonsTouched)),
      makeStat(text.report.stats.checks, text.report.stats.checksValue(report.checksPassed, report.checksTried)),
      makeStat(text.report.stats.hints, text.report.stats.hintsValue(report.hintsUsed)),
      makeStat(
        text.report.stats.games,
        text.report.stats.gamesValue(gameStats.total),
        gameStats.total
          ? text.report.stats.distribution(gameStats.win, gameStats.draw, gameStats.lose, gameStats.early)
          : '',
      ),
    );

    const again = $('#report-again');
    const againEmpty = $('#report-again-empty');
    againEmpty.textContent = text.report.practiceAgainEmpty;
    again.hidden = !report.practiceAgain.length;
    againEmpty.hidden = Boolean(report.practiceAgain.length);
    again.replaceChildren(
      ...report.practiceAgain.map((item) => {
        const row = element('li', 'report-again-item', '');
        const link = element('a', 'report-again-link', item.title);
        link.href = item.href;
        row.append(link, element('small', 'report-again-note', text.report.practiceAgainNote(item.errors)));
        return row;
      }),
    );
  }

  function renderOverview() {
    const session = ctx.state.session;
    const records = lessons.map((course) => session.read(course));
    const events = loadEvents(ctx.state.storage);
    const mistakes = loadMistakes(ctx.state.storage);
    const history = loadPracticeHistory(ctx.state.storage);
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
            region.done >= region.total
              ? 'mastered'
              : region.done > 0 || region.id === nextRegionId
                ? 'active'
                : 'idle';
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
    renderDailyTasks(records, events, mistakes);
    renderMistakesCard(mistakes);
    renderPracticeHistory(history);
    renderParentReport(records, events, history);
  }

  function bindEvents() {
    $('#catalog-map-btn').addEventListener('click', () => {
      catalogMode = 'map';
      renderOverview();
    });
    $('#catalog-list-btn').addEventListener('click', () => {
      catalogMode = 'list';
      renderOverview();
    });
    $('#sound-toggle').addEventListener('change', (event) => {
      ctx.state.feedback.setSound(event.target.checked);
      syncFeedbackControls();
      if (event.target.checked) ctx.state.feedback.play('move');
    });
    $('#sfx-volume').addEventListener('change', (event) => {
      ctx.state.feedback.setSfxVolume(event.target.value);
      syncFeedbackControls();
      ctx.state.feedback.play('move');
    });
    $('#companion-voice-toggle').addEventListener('change', (event) => {
      ctx.state.feedback.setCompanionVoice(event.target.checked);
      syncFeedbackControls();
      if (event.target.checked) ctx.state.voice?.say(textHash(text.companion.lessonWelcome[0]));
    });
    $('#voice-volume').addEventListener('change', (event) => {
      ctx.state.feedback.setVoiceVolume(event.target.value);
      syncFeedbackControls();
      ctx.state.voice?.say(textHash(text.companion.lessonWelcome[0]));
    });
    $('#auto-read-toggle').addEventListener('change', (event) => {
      ctx.state.feedback.setAutoRead(event.target.checked);
      syncFeedbackControls();
    });
    $('#motion-toggle').addEventListener('change', (event) => {
      ctx.state.feedback.setMotion(event.target.checked);
      syncFeedbackControls();
    });
  }

  return {
    fillText,
    render: renderOverview,
    syncFeedbackControls,
    resetMapScroll: () => {
      mapScrolled = false;
    },
    setCatalogMode: (mode) => {
      catalogMode = mode;
    },
    bindEvents,
  };
}
