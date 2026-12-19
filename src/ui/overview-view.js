// Home folio, catalog map/list and growth view rendering. Rendering only:
// reads session records and forwards navigation, never checks chess goals.
import { lessons, knowledge } from '../courses.js';
import { text } from '../text.js?v=editorial-v4';
import { createPieceSvg, createIconSvg } from '../pieces-svg.js';
import { lessonStatus, summarizeLessons, recommendLesson, isRetestDue, knowledgeStatus } from '../progress.js';
import { loadPracticeHistory } from '../storage.js';
import { buildMap } from '../map.js';
import { $, element, historyResult, historyDate, setButtonContent } from './dom.js';
import { lessonHref, needsRetest } from './lesson-nav.js';

const ROMAN_VOLUMES = ['I', 'II', 'III', 'IV', 'V', 'VI'];

export function createOverviewView(ctx) {
  let catalogMode = 'map';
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
    $('#sound-label').textContent = text.pages.soundLabel(feedback.soundEnabled);
    $('#motion-label').textContent = text.pages.motionLabel(feedback.prefs.motion);
    document.documentElement.classList.toggle('reduce-motion', !feedback.motionEnabled);
  }

  function fillText() {
    renderDemoBoard();
    $('#home-more').textContent = text.pages.homeMore;
    setButtonContent($('#catalog-map-btn'), 'map', text.map.mapView);
    setButtonContent($('#catalog-list-btn'), 'list', text.map.listView);
    $('#catalog-view-toggle').setAttribute('aria-label', text.map.viewLabel);
    $('#feedback-settings-title').textContent = text.pages.feedbackTitle;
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

  function renderPracticeHistory() {
    const history = loadPracticeHistory(ctx.state.storage);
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

  function renderOverview() {
    const session = ctx.state.session;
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
    renderPracticeHistory();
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
