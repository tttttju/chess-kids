// Home folio, catalog map/list and growth view rendering. Rendering only:
// reads session records and forwards navigation, never checks chess goals.
import { lessons, knowledge } from '../courses.js';
import { text } from '../text.js?v=editorial-v4';
import { createPieceSvg, createIconSvg, createBadgeSvg, createCodexDiagramSvg } from '../pieces-svg.js';
import {
  lessonStatus,
  summarizeLessons,
  recommendLesson,
  isRetestDue,
  knowledgeStatus,
  localDay,
} from '../progress.js';
import {
  loadCornerPreferences,
  loadEvents,
  loadMistakes,
  loadPracticeHistory,
  loadPreferences,
  normalizeAnalysisGrade,
  saveCornerPreferences,
  savePreferences,
} from '../storage.js';
import { buildMap } from '../map.js';
import { resolveOpponent } from '../practice-scenarios.js';
import { weeklyReport } from '../report.js';
import {
  CORNER_APPEARANCES,
  dailyTasks,
  pieceGuideStatus,
  evaluateBadges,
  cornerCatalog,
  resolveCornerPrefs,
} from '../rewards.js';
import { activeMistakes, materializeMistake } from '../adaptive.js';
import { textHash } from '../voice-player.js';
import { $, element, historyResult, historyDate, setButtonContent } from './dom.js';
import { lessonHref, needsRetest } from './lesson-nav.js';

const ROMAN_VOLUMES = ['I', 'II', 'III', 'IV', 'V', 'VI', 'VII', 'VIII', 'IX'];
const GROWTH_TABS = ['gallery', 'progress', 'settings'];
const VOLUME_TIERS = ['low', 'mid', 'high'];

export function createOverviewView(ctx) {
  let catalogMode = 'map';
  let growthTab = 'gallery';
  let tasksAllDoneSeen = null;
  let mapScrolled = false;
  let offlineInspected = false;
  const expandedCodex = new Set();
  const fixedRetryKeys = new Set();

  const retryKeyOf = (item) => `${item?.fen || ''}|${item?.played?.from || ''}${item?.played?.to || ''}`;

  function historyAnalysisText(item) {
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

  function applyGrowthTab() {
    for (const id of GROWTH_TABS) {
      const active = id === growthTab;
      const tabBtn = $(`#growth-tab-${id}`);
      const panel = $(`#growth-panel-${id}`);
      if (tabBtn) {
        tabBtn.setAttribute('aria-selected', String(active));
        tabBtn.tabIndex = active ? 0 : -1;
      }
      if (panel) panel.hidden = !active;
    }
    if (growthTab === 'settings' && !offlineInspected && !$('#growth-view')?.hidden && ctx.state.pwa?.supported) {
      offlineInspected = true;
      ctx.state.pwa.inspectCache();
    }
  }

  function setGrowthTab(tab, { focus = false } = {}) {
    if (!GROWTH_TABS.includes(tab)) return;
    growthTab = tab;
    applyGrowthTab();
    if (focus) $(`#growth-tab-${tab}`)?.focus();
  }

  function renderVolumeSegments(containerId, selectId, activeValue, disabled, onSelect) {
    const box = $(`#${containerId}`);
    if (!box) return;
    box.replaceChildren(
      ...VOLUME_TIERS.map((tier) => {
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'volume-seg';
        btn.dataset.tier = tier;
        btn.disabled = disabled;
        btn.setAttribute('aria-pressed', String(activeValue === tier));
        btn.textContent = text.pages.volumeLevels[tier];
        btn.addEventListener('click', () => {
          if (disabled) return;
          const selectEl = $(`#${selectId}`);
          if (selectEl) selectEl.value = tier;
          onSelect(tier);
        });
        return btn;
      }),
    );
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
    renderVolumeSegments(
      'sfx-volume-segments',
      'sfx-volume',
      feedback.prefs.sfxVolume,
      !feedback.soundEnabled,
      (tier) => {
        ctx.state.feedback.setSfxVolume(tier);
        syncFeedbackControls();
        ctx.state.feedback.play('move');
      },
    );
    renderVolumeSegments(
      'voice-volume-segments',
      'voice-volume',
      feedback.prefs.voiceVolume,
      !feedback.prefs.companionVoice && !feedback.prefs.autoRead,
      (tier) => {
        ctx.state.feedback.setVoiceVolume(tier);
        syncFeedbackControls();
        ctx.state.voice?.say(textHash(text.companion.lessonWelcome[0]));
      },
    );
    document.documentElement.classList.toggle('reduce-motion', !feedback.motionEnabled);
  }

  function fillText() {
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
    $('#family-match-title').textContent = text.homeFamily.title;
    $('#family-match-intro').textContent = text.homeFamily.intro;
    $('#family-match-start').textContent = text.homeFamily.button;
    $('#growth-tabs')?.setAttribute('aria-label', text.growthTabs.label);
    $('#growth-tab-gallery').textContent = text.growthTabs.gallery;
    $('#growth-tab-progress').textContent = text.growthTabs.progress;
    $('#growth-tab-settings').textContent = text.growthTabs.settings;
    applyGrowthTab();
    $('#corner-title').textContent = text.corner.heading;
    $('#corner-intro').textContent = text.corner.intro;
    $('#corner-edit-profile').textContent = text.corner.editProfile;
    $('#corner-appearance-label').textContent = text.corner.appearanceLabel;
    $('#corner-theme-label').textContent = text.corner.themeLabel;
    $('#corner-accessory-label').textContent = text.corner.accessoryLabel;
    $('#corner-side-label').textContent = text.corner.sideLabel;
    $('#codex-title').textContent = text.codex.heading;
    $('#codex-intro').textContent = text.codex.intro;
    $('#badges-title').textContent = text.badges.heading;
    $('#badges-intro').textContent = text.badges.intro;
    $('#mistakes-title').textContent = text.adaptive.mistakesHeading;
    $('#mistakes-intro').textContent = text.adaptive.mistakesIntro;
    $('#offline-title').textContent = text.pwa.offlineHeading;
    $('#offline-intro').textContent = text.pwa.offlineIntro;
    $('#offline-core-status').textContent = text.pwa.coreReady;
    $('#offline-essentials-label').textContent = text.pwa.essentialsLabel;
    $('#offline-lecture-label').textContent = text.pwa.lectureLabel;
    $('#offline-cancel-btn').textContent = text.pwa.cancelDownload;
    $('#offline-clear-btn').textContent = text.pwa.clearCache;
    $('#parent-report-summary').textContent = text.report.summary;
    $('#parent-report-intro').textContent = text.report.intro;
    $('#report-days-title').textContent = text.report.daysTitle;
    $('#report-again-title').textContent = text.report.practiceAgainTitle;
    syncFeedbackControls();
  }

  function renderMap(model) {
    const regionNav = $('#map-region-nav');
    if (regionNav) {
      const nextRegionId = model.next ? model.regions.find((r) => r.items.some((item) => item.isNext))?.id : null;
      regionNav.replaceChildren(
        ...model.regions.map((region, index) => {
          const btn = document.createElement('button');
          btn.type = 'button';
          btn.className = 'map-jump-chip';
          if (region.id === nextRegionId) btn.classList.add('is-current');
          if (region.done >= region.total) btn.classList.add('is-done');
          btn.dataset.region = region.id;
          btn.append(
            element('span', 'map-jump-num', ROMAN_VOLUMES[index] || String(index + 1)),
            element('span', 'map-jump-name', region.title),
            element('span', 'map-jump-count', text.map.regionProgress(region.done, region.total)),
          );
          btn.addEventListener('click', () => {
            const target = document.getElementById(`map-region-${region.id}`);
            target?.scrollIntoView({
              block: 'start',
              behavior: ctx.state.feedback.motionEnabled ? 'smooth' : 'auto',
            });
          });
          return btn;
        }),
      );
    }

    const container = $('#map');
    container.replaceChildren(
      ...model.regions.map((region, regionIndex) => {
        const section = document.createElement('section');
        section.className = 'map-region';
        section.id = `map-region-${region.id}`;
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
        const countItems = region.items.length;
        const cols = countItems === 2 ? 2 : 3;
        list.dataset.count = String(countItems);
        region.items.forEach((station, stationIndex) => {
          const row = Math.floor(stationIndex / cols);
          const posInRow = stationIndex % cols;
          const isRtlRow = row % 2 === 1;
          const col = isRtlRow ? cols - 1 - posInRow : posInRow;
          const isLast = stationIndex === countItems - 1;
          const isEndOfRow = posInRow === cols - 1;
          const linkDir = isLast
            ? 'none'
            : isEndOfRow
              ? isRtlRow
                ? 'down-left'
                : 'down-right'
              : isRtlRow
                ? 'left'
                : 'right';

          const item = document.createElement('li');
          item.style.setProperty('--trail-row', String(row + 1));
          item.style.setProperty('--trail-col', String(col + 1));
          item.dataset.link = linkDir;
          if (station.status === 'completed' || station.status === 'mastered') {
            item.dataset.passed = 'true';
          }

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
        });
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
    const refreshHistory = () => {
      renderMistakesCard(loadMistakes(ctx.state.storage));
      renderPracticeHistory(loadPracticeHistory(ctx.state.storage));
    };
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
        const resultEl = element('strong', '', historyResult(record));
        const opp = resolveOpponent(record.settings);
        const oppName = text.practice.opponents[opp.id]?.name || text.practice.combos[record.settings.assistance].name;
        const scenarioCopy = record.settings.scenarioId ? text.practice.scenarios[record.settings.scenarioId] : null;
        const metaPrefix = scenarioCopy ? `${scenarioCopy.name} · ` : '';
        const metaEl = element(
          'small',
          '',
          metaPrefix +
            text.practice.history.metaWithOpponent(
              text.practice.sides[record.settings.side],
              oppName,
              text.practice.combos[record.settings.assistance].name,
              text.practice.levels[record.settings.level],
              historyDate(record.endedAt),
            ),
        );
        const analysis = Array.isArray(record.analysis) ? record.analysis : [];
        if (!analysis.length) {
          item.append(resultEl, metaEl);
          return item;
        }
        item.classList.add('has-analysis');
        const head = element('div', 'history-row-head', '');
        head.append(resultEl, metaEl);
        const analysisList = element('ul', 'history-analysis-list', '');
        const side = record.settings.side;
        for (const entryItem of analysis) {
          const grade = normalizeAnalysisGrade(entryItem);
          const key = retryKeyOf(entryItem);
          const row = element('li', 'history-analysis-item', '');
          row.dataset.grade = grade;
          const copy = element('div', 'analysis-copy', '');
          const badgeRow = element('div', 'analysis-badges', '');
          badgeRow.append(element('span', `review-grade review-grade-${grade}`, text.practice.review.grades[grade]));
          if (fixedRetryKeys.has(key)) {
            badgeRow.append(element('span', 'review-fixed-badge', text.reviewRetry.fixedBadge));
          }
          copy.append(badgeRow, element('p', '', historyAnalysisText(entryItem)));
          if (grade !== 'good') {
            const actions = element('div', 'analysis-actions', '');
            const retryBtn = document.createElement('button');
            retryBtn.type = 'button';
            retryBtn.className = 'secondary analysis-retry-btn';
            retryBtn.textContent = text.reviewRetry.button;
            retryBtn.addEventListener('click', () => {
              ctx.openReviewRetry?.(entryItem, side, {
                opener: retryBtn,
                onSolved: () => {
                  fixedRetryKeys.add(key);
                  refreshHistory();
                },
                onSavedMistake: () => refreshHistory(),
              });
            });
            const inMistakes = Boolean(ctx.isAnalysisInMistakes?.(entryItem, side));
            const mistakeBtn = document.createElement('button');
            mistakeBtn.type = 'button';
            mistakeBtn.className = 'secondary analysis-mistake-btn';
            mistakeBtn.textContent = inMistakes ? text.reviewRetry.inMistakes : text.reviewRetry.addMistake;
            mistakeBtn.disabled = inMistakes;
            mistakeBtn.setAttribute('aria-pressed', String(inMistakes));
            mistakeBtn.addEventListener('click', () => {
              if (ctx.addAnalysisToMistakes?.(entryItem, side)) refreshHistory();
            });
            actions.append(retryBtn, mistakeBtn);
            copy.append(actions);
          }
          row.append(copy);
          analysisList.append(row);
        }
        item.append(head, analysisList);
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
        row.dataset.source = entry.source;
        const body = element('div', 'mistake-body', '');
        const titleRow = element('div', 'mistake-title-row', '');
        titleRow.append(element('strong', 'mistake-title', item ? item.title : entry.id));
        if (entry.source === 'game') {
          titleRow.append(element('span', 'mistake-source-tag', text.adaptive.badges.game));
        }
        body.append(titleRow);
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

  function renderMyCorner(records, badgeModel) {
    const profile = ctx.profileView?.getActiveProfile();
    const avatarEl = $('#corner-avatar');
    if (profile && ctx.profileView?.fillAvatar) ctx.profileView.fillAvatar(avatarEl, profile.avatar);
    $('#corner-name').textContent = profile ? profile.name : '';
    const catalog = cornerCatalog(records);
    $('#corner-summary').textContent = text.corner.summary(
      catalog.masteredCount,
      badgeModel.earnedCount,
      badgeModel.total,
    );
    const editBtn = $('#corner-edit-profile');
    editBtn.hidden = !ctx.profileView?.canEditProfiles();

    const saved = loadCornerPreferences(ctx.state.storage);
    const resolved = resolveCornerPrefs(saved, records);

    const appearancesEl = $('#corner-appearances');
    if (appearancesEl) {
      appearancesEl.replaceChildren(
        ...CORNER_APPEARANCES.map((mode) => {
          const btn = document.createElement('button');
          btn.type = 'button';
          btn.className = 'corner-btn';
          btn.dataset.appearance = mode;
          btn.setAttribute('aria-pressed', String(resolved.appearance === mode));
          const ico = createIconSvg(mode === 'night' ? 'moon' : 'sun');
          if (ico) btn.append(ico);
          const body = element('span', 'corner-btn-text', '');
          body.append(
            element('span', '', text.corner.appearances[mode]),
            element(
              'small',
              '',
              resolved.appearance === mode ? text.corner.activeTag : text.corner.appearanceHints[mode],
            ),
          );
          btn.append(body);
          btn.addEventListener('click', () => {
            saveCornerPreferences(ctx.state.storage, { ...resolved, appearance: mode });
            ctx.applyCorner?.();
            renderOverview();
          });
          return btn;
        }),
      );
    }

    const themesEl = $('#corner-themes');
    themesEl.replaceChildren(
      ...catalog.themes.map((theme) => {
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'corner-btn';
        btn.dataset.theme = theme.id;
        btn.disabled = !theme.unlocked;
        btn.setAttribute('aria-pressed', String(resolved.boardTheme === theme.id));
        const swatch = document.createElement('span');
        swatch.className = `theme-swatch theme-swatch-${theme.id}`;
        swatch.setAttribute('aria-hidden', 'true');
        for (let i = 0; i < 4; i++) swatch.append(document.createElement('span'));
        const body = element('span', 'corner-btn-text', '');
        body.append(element('span', '', text.corner.themes[theme.id]));
        if (!theme.unlocked) body.append(element('small', '', text.corner.unlockCompleted(theme.needCompleted)));
        else if (resolved.boardTheme === theme.id) body.append(element('small', '', text.corner.activeTag));
        btn.append(swatch, body);
        btn.addEventListener('click', () => {
          if (!theme.unlocked) return;
          saveCornerPreferences(ctx.state.storage, { ...resolved, boardTheme: theme.id });
          ctx.applyCorner?.();
          renderOverview();
        });
        return btn;
      }),
    );

    const accessoriesEl = $('#corner-accessories');
    accessoriesEl.replaceChildren(
      ...catalog.accessories.map((item) => {
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'corner-btn';
        btn.dataset.accessory = item.id;
        btn.disabled = !item.unlocked;
        btn.setAttribute('aria-pressed', String(resolved.companionAccessory === item.id));
        if (item.icon) {
          const ico = createIconSvg(item.icon);
          if (ico) btn.append(ico);
        }
        const body = element('span', 'corner-btn-text', '');
        body.append(element('span', '', text.corner.accessories[item.id]));
        if (!item.unlocked) body.append(element('small', '', text.corner.unlockMastered(item.needMastered)));
        else if (resolved.companionAccessory === item.id) body.append(element('small', '', text.corner.activeTag));
        btn.append(body);
        btn.addEventListener('click', () => {
          if (!item.unlocked) return;
          saveCornerPreferences(ctx.state.storage, { ...resolved, companionAccessory: item.id });
          ctx.applyCorner?.();
          renderOverview();
        });
        return btn;
      }),
    );

    const prefs = loadPreferences(ctx.state.storage) || {
      side: ctx.state.practice?.settings?.side || 'w',
      assistance: ctx.state.practice?.settings?.assistance || 'learn',
      level: ctx.state.practice?.settings?.level || 1,
    };
    const sidesEl = $('#corner-sides');
    sidesEl.replaceChildren(
      ...['w', 'b'].map((side) => {
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'corner-btn';
        btn.dataset.side = side;
        btn.setAttribute('aria-pressed', String(prefs.side === side));
        const svg = createPieceSvg('k', side);
        if (svg) btn.append(svg);
        btn.append(element('span', '', text.practice.sides[side]));
        btn.addEventListener('click', () => {
          const next = { ...prefs, side };
          savePreferences(ctx.state.storage, next);
          if (ctx.state.practice && !ctx.state.practice.started) {
            ctx.state.practice.settings = { ...ctx.state.practice.settings, side };
          }
          renderOverview();
        });
        return btn;
      }),
    );
  }

  function renderCodex(records) {
    const entries = pieceGuideStatus(records);
    const collected = entries.filter((entry) => entry.status !== 'locked').length;
    $('#codex-count').textContent = text.codex.progress(collected, entries.length);
    $('#codex-grid').replaceChildren(
      ...entries.map((entry) => {
        const copy = text.codex.pieces[entry.id];
        const expanded = entry.status !== 'locked' && expandedCodex.has(entry.id);
        const card = element('li', `codex-card${expanded ? ' is-flipped' : ''}`, '');
        card.dataset.piece = entry.id;
        card.dataset.status = entry.status;

        const statusText =
          entry.status === 'mastered'
            ? text.codex.masteredTag
            : entry.status === 'collected'
              ? text.codex.collectedTag
              : text.codex.lockedTag;

        const stage = element('div', 'codex-stage', '');
        const frontFace = element('div', 'codex-face codex-face-front', '');
        const plate = element('div', 'codex-plate', '');
        plate.setAttribute('aria-hidden', 'true');
        const art = document.createElement('img');
        art.className = 'codex-art';
        art.src = `assets/codex/piece-${entry.piece}.webp`;
        art.alt = '';
        art.width = 320;
        art.height = 400;
        art.decoding = 'async';
        plate.append(art);
        if (entry.status === 'mastered') {
          const seal = element('span', 'codex-seal', '');
          const crown = createIconSvg('crown');
          if (crown) seal.append(crown);
          plate.append(seal);
        }

        const meta = element('div', 'codex-meta', '');
        const codeRow = element('div', 'codex-code-row', '');
        codeRow.append(
          element('span', 'codex-code', `${copy.code} · ${copy.name}`),
          element('span', 'codex-status', statusText),
        );
        meta.append(codeRow, element('strong', '', copy.title));
        frontFace.append(plate, meta);

        const guideCourse = lessons.find((course) => course.id === entry.guideLesson);
        const reviewCourse = lessons.find((course) => course.id === entry.reviewLessonId) || guideCourse;

        if (entry.status === 'locked') {
          frontFace.append(
            element('p', 'codex-motto', text.codex.lockedHint(guideCourse ? guideCourse.title : copy.name)),
          );
          stage.append(frontFace);
          card.append(stage);
          const actions = element('div', 'codex-actions', '');
          const link = document.createElement('a');
          link.className = 'secondary codex-link';
          link.href = guideCourse ? lessonHref(guideCourse) : './#courses';
          link.textContent = text.codex.goLesson;
          actions.append(link);
          card.append(actions);
        } else {
          frontFace.append(element('p', 'codex-motto', copy.motto));
          const backFace = element('div', 'codex-face codex-face-back codex-back', '');
          backFace.id = `codex-back-${entry.id}`;
          backFace.hidden = !expanded;
          const backHead = element('div', 'codex-back-head', '');
          backHead.append(
            element('span', 'codex-code', `${copy.code} · ${copy.name}`),
            element('strong', '', copy.title),
          );
          const diagramWrap = element('div', 'codex-diagram-wrap', '');
          diagramWrap.setAttribute('aria-hidden', 'true');
          const diagramSvg = createCodexDiagramSvg(entry.piece);
          if (diagramSvg) diagramWrap.append(diagramSvg);
          backFace.append(backHead, diagramWrap, element('p', '', copy.rules), element('p', '', copy.special));
          stage.append(frontFace, backFace);
          card.append(stage);

          const actions = element('div', 'codex-actions', '');
          const toggle = document.createElement('button');
          toggle.type = 'button';
          toggle.className = 'secondary codex-toggle';
          toggle.setAttribute('aria-expanded', String(expanded));
          if (expanded) toggle.setAttribute('aria-controls', `codex-back-${entry.id}`);
          toggle.textContent = expanded ? text.codex.flipHide : text.codex.flipShow;
          toggle.addEventListener('click', () => {
            if (expandedCodex.has(entry.id)) expandedCodex.delete(entry.id);
            else expandedCodex.add(entry.id);
            renderCodex(records);
          });
          const link = document.createElement('a');
          link.className = 'secondary codex-link';
          link.href = reviewCourse ? lessonHref(reviewCourse) : './#courses';
          link.textContent = text.codex.reviewLesson;
          actions.append(toggle, link);
          card.append(actions);
        }
        return card;
      }),
    );
  }

  function renderBadges(badgeModel) {
    $('#badges-count').textContent = text.badges.count(badgeModel.earnedCount, badgeModel.total);
    $('#badges-grid').replaceChildren(
      ...badgeModel.badges.map((badge) => {
        const copy = text.badges.items[badge.id];
        const card = element('li', `badge-card${badge.earned ? ' is-earned' : ''}`, '');
        card.dataset.badge = badge.id;
        card.dataset.earned = String(badge.earned);
        const medallion = element('span', 'badge-medallion', '');
        medallion.setAttribute('aria-hidden', 'true');
        const medalSvg = createBadgeSvg(badge.id, badge.icon, { earned: badge.earned });
        if (medalSvg) medallion.append(medalSvg);
        const body = element('div', 'badge-body', '');
        const titleRow = element('div', 'badge-title-row', '');
        titleRow.append(element('strong', '', copy.title));
        if (badge.earned) titleRow.append(element('span', 'badge-tag', text.badges.earnedTag));
        body.append(titleRow, element('small', '', badge.earned ? copy.earned : copy.next));
        card.append(medallion, body);
        return card;
      }),
    );
  }

  function renderOfflineCard() {
    const pwa = ctx.state.pwa;
    const card = $('#offline-card');
    if (!card) return;
    if (!pwa?.supported) {
      card.hidden = true;
      return;
    }
    card.hidden = false;
    const { status, downloading, lastMessage, online } = pwa;
    $('#offline-essentials-detail').textContent = text.pwa.essentialsDetail(
      status.essentialsCached,
      status.essentialsTotal,
    );
    $('#offline-lecture-detail').textContent = text.pwa.lectureDetail(status.lectureCached, status.lectureTotal);

    const essentialsDone = status.essentialsTotal > 0 && status.essentialsCached >= status.essentialsTotal;
    const lectureDone = status.lectureTotal > 0 && status.lectureCached >= status.lectureTotal;
    const essBtn = $('#offline-essentials-btn');
    const lecBtn = $('#offline-lecture-btn');
    essBtn.textContent = essentialsDone ? text.pwa.downloaded : text.pwa.downloadEssentials;
    essBtn.disabled = essentialsDone || Boolean(downloading);
    lecBtn.textContent = lectureDone ? text.pwa.downloaded : text.pwa.downloadLecture;
    lecBtn.disabled = lectureDone || Boolean(downloading);

    $('#offline-cancel-btn').hidden = !downloading;
    $('#offline-clear-btn').disabled = Boolean(downloading);

    const statusEl = $('#offline-status');
    if (downloading) {
      statusEl.textContent = text.pwa.downloading(downloading.done, downloading.total);
    } else if (lastMessage?.kind === 'done') {
      statusEl.textContent = text.pwa.downloadDone;
    } else if (lastMessage?.kind === 'cancelled') {
      statusEl.textContent = text.pwa.downloadCancelled;
    } else if (lastMessage?.kind === 'partial') {
      statusEl.textContent = text.pwa.downloadPartial(lastMessage.failed);
    } else if (lastMessage?.kind === 'quota') {
      statusEl.textContent = text.pwa.downloadQuota;
    } else if (lastMessage?.kind === 'offline' || !online) {
      statusEl.textContent = text.pwa.offlineCannotDownload;
    } else if (lastMessage?.kind === 'cleared') {
      statusEl.textContent = text.pwa.clearDone;
    } else {
      statusEl.textContent = '';
    }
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
    const regionNav = $('#map-region-nav');
    if (regionNav) regionNav.hidden = catalogMode !== 'map';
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
    const badgeModel = evaluateBadges({ records, history, mistakes, events });
    const codexEntries = pieceGuideStatus(records);
    const codexCollected = codexEntries.filter((entry) => entry.status !== 'locked').length;
    const metricsEl = $('#growth-metrics');
    if (metricsEl) {
      const pillars = [
        [text.growthTabs.metrics.mastered, counts.mastered, lessons.length],
        [text.growthTabs.metrics.codex, codexCollected, codexEntries.length],
        [text.growthTabs.metrics.badges, badgeModel.earnedCount, badgeModel.total],
      ];
      metricsEl.replaceChildren(
        ...pillars.map(([label, value, total]) => {
          const item = element('li', 'growth-metric', '');
          const num = element('span', 'growth-metric-num', '');
          num.append(element('b', '', String(value)), element('small', '', `/ ${total}`));
          item.append(num, element('span', 'growth-metric-label', label));
          return item;
        }),
      );
    }
    renderMyCorner(records, badgeModel);
    renderCodex(records);
    renderBadges(badgeModel);
    renderDailyTasks(records, events, mistakes);
    renderMistakesCard(mistakes);
    renderPracticeHistory(history);
    renderParentReport(records, events, history);
    renderOfflineCard();
    applyGrowthTab();
    ctx.applyCorner?.();
  }

  function bindEvents() {
    for (const id of GROWTH_TABS) {
      const tabBtn = $(`#growth-tab-${id}`);
      tabBtn?.addEventListener('click', () => setGrowthTab(id));
      tabBtn?.addEventListener('keydown', (event) => {
        const index = GROWTH_TABS.indexOf(id);
        let next = -1;
        if (event.key === 'ArrowRight') next = (index + 1) % GROWTH_TABS.length;
        else if (event.key === 'ArrowLeft') next = (index - 1 + GROWTH_TABS.length) % GROWTH_TABS.length;
        else if (event.key === 'Home') next = 0;
        else if (event.key === 'End') next = GROWTH_TABS.length - 1;
        if (next < 0) return;
        event.preventDefault();
        setGrowthTab(GROWTH_TABS[next], { focus: true });
      });
    }
    $('#offline-essentials-btn').addEventListener('click', () => {
      ctx.state.pwa?.downloadPack('essentials');
    });
    $('#offline-lecture-btn').addEventListener('click', () => {
      ctx.state.pwa?.downloadPack('lecture');
    });
    $('#offline-cancel-btn').addEventListener('click', () => {
      ctx.state.pwa?.cancelDownload();
    });
    $('#offline-clear-btn').addEventListener('click', () => {
      if (!window.confirm(text.pwa.confirmClear)) return;
      ctx.state.pwa?.clearMediaCache();
    });
    $('#corner-edit-profile').addEventListener('click', () => {
      ctx.profileView?.openCurrentEditor($('#corner-edit-profile'));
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
    renderOfflineCard,
    syncFeedbackControls,
    resetMapScroll: () => {
      mapScrolled = false;
    },
    setCatalogMode: (mode) => {
      catalogMode = mode;
    },
    setGrowthTab,
    bindEvents,
  };
}
