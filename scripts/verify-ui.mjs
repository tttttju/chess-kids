// Browser smoke check for layout, map, companion, keyboard play, practice and the online match.
// Usage: npm run verify:ui   (needs Chrome/Chromium)
import { mkdirSync, mkdtempSync, rmSync } from 'node:fs';
import { readFile, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { createServer } from 'node:http';
import { fileURLToPath } from 'node:url';
import { dirname, extname, join } from 'node:path';
import puppeteer from 'puppeteer-core';
import { createRelayServer } from '../server/relay.js';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const shots = process.env.UI_SHOTS || join(root, 'ui-shots');
const port = Number(process.env.UI_PORT || 8123);
const relayPort = Number(process.env.RELAY_PORT || 8124);
const base = `http://127.0.0.1:${port}`;
const relayUrl = `ws://127.0.0.1:${relayPort}`;
const chrome = process.env.CHROME_PATH || '/usr/bin/google-chrome';

mkdirSync(shots, { recursive: true });

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.webmanifest': 'application/manifest+json; charset=utf-8',
  '.webp': 'image/webp',
  '.m4a': 'audio/mp4',
  '.png': 'image/png',
  '.svg': 'image/svg+xml',
  '.wasm': 'application/wasm',
  '.txt': 'text/plain; charset=utf-8',
};
// An in-process static server avoids the dropped connections and slow serial
// requests of `python3 -m http.server` when a page loads many modules at once.
const server = createServer(async (request, response) => {
  try {
    const pathname = decodeURIComponent(new URL(request.url, base).pathname);
    const file = join(root, pathname === '/' ? 'index.html' : pathname.replace(/^\/+/, ''));
    if (!file.startsWith(root + '/')) throw new Error('outside root');
    const body = await readFile(file);
    response.writeHead(200, { 'content-type': MIME[extname(file)] || 'application/octet-stream' });
    response.end(body);
  } catch {
    response.writeHead(404, { 'content-type': 'text/plain; charset=utf-8' });
    response.end('not found');
  }
});
await new Promise((resolve, reject) => server.listen(port, '127.0.0.1', resolve).once('error', reject));
const relay = createRelayServer({
  port: relayPort,
  host: '127.0.0.1',
  log: { info() {}, error() {} },
  pingIntervalMs: 0,
  roomTtlMs: 0,
});
const failures = [];
const check = (condition, message) => {
  if (!condition) failures.push(message);
};
// Select-all via keyboard shortcuts (Control+A / Meta+A) is platform specific and
// unreliable on macOS Chrome; select the text through the DOM instead.
const replaceInputText = async (pageP, selector, value) => {
  await pageP.click(selector);
  await pageP.evaluate((target) => document.querySelector(target).select(), selector);
  await pageP.keyboard.press('Backspace');
  await pageP.keyboard.type(value);
};
const REVIEW_MOVES = [
  { from: 'e2', to: 'e4' },
  { from: 'e7', to: 'e5' },
  { from: 'd1', to: 'h5' },
  { from: 'b8', to: 'c6' },
  { from: 'h5', to: 'f7' },
];
// 1.d4 e5 2.dxe5: White captures an undefended pawn, so the game has one highlight.
const HIGHLIGHT_MOVES = [
  { from: 'd2', to: 'd4' },
  { from: 'e7', to: 'e5' },
  { from: 'd4', to: 'e5' },
];

let browser;
let contextB;
let contextC;
let contextS;
let contextD;
let contextV;
let contextF;
let contextP;
let contextT;
let downloadDir;
try {
  await relay.ready;
  browser = await puppeteer.launch({
    executablePath: chrome,
    headless: 'new',
    args: ['--no-sandbox', '--disable-dev-shm-usage'],
  });
  const page = await browser.newPage();
  let pageDialogAction = 'accept';
  page.on('dialog', (dialog) => {
    const action = pageDialogAction;
    pageDialogAction = 'accept';
    return action === 'dismiss' ? dialog.dismiss() : dialog.accept();
  });
  await page.evaluateOnNewDocument(() => {
    window.__audioPlays = [];
    window.__speechSynthCalls = 0;
    const OriginalAudio = window.Audio;
    window.Audio = function (src) {
      const audio = new OriginalAudio(src);
      const play = audio.play.bind(audio);
      audio.play = () => {
        window.__audioPlays.push(String(src));
        return play();
      };
      return audio;
    };
    try {
      const synth = window.speechSynthesis;
      if (synth) {
        const speak = synth.speak.bind(synth);
        synth.speak = (utterance) => {
          window.__speechSynthCalls += 1;
          return speak(utterance);
        };
      }
    } catch {
      /* best-effort */
    }
  });
  const errors = [];
  page.on('pageerror', (error) => errors.push(`pageerror: ${error.message}`));
  page.on('console', (message) => {
    if (message.type() === 'error') errors.push(`console: ${message.text()} @ ${message.location()?.url || '?'}`);
  });

  const dragPoints = async (from, to) => {
    const points = await page.evaluate(
      (fromSelector, toSelector) => {
        const start = document.querySelector(fromSelector);
        const end = document.querySelector(toSelector);
        if (!start || !end) throw new Error('拖拽起点或终点不存在');
        start.scrollIntoView({ block: 'center' });
        const centerOf = (element) => {
          const rect = element.getBoundingClientRect();
          return { x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 };
        };
        return { start: centerOf(start), end: centerOf(end) };
      },
      from,
      to,
    );
    await new Promise((resolve) => setTimeout(resolve, 50));
    return points;
  };
  const mouseDrag = async (from, to) => {
    const { start, end } = await dragPoints(from, to);
    await page.mouse.move(start.x, start.y);
    await page.mouse.down();
    await page.mouse.move(start.x + 10, start.y + 10, { steps: 2 });
    await page.mouse.move(end.x, end.y, { steps: 8 });
    await page.mouse.up();
  };
  const touchDrag = async (from, to) => {
    const { start, end } = await dragPoints(from, to);
    const client = await page.createCDPSession();
    await client.send('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 1 });
    await client.send('Input.dispatchTouchEvent', {
      type: 'touchStart',
      touchPoints: [{ x: start.x, y: start.y }],
    });
    for (let step = 1; step <= 8; step++) {
      await client.send('Input.dispatchTouchEvent', {
        type: 'touchMove',
        touchPoints: [{ x: start.x + ((end.x - start.x) * step) / 8, y: start.y + ((end.y - start.y) * step) / 8 }],
      });
    }
    await client.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    await client.detach();
  };

  // The board must tint exactly the two squares of the computer's last move, which is
  // the newest saved move whenever it is the learner's turn.
  const lastMoveHighlight = async () =>
    page.evaluate(() => {
      const saved = JSON.parse(localStorage.getItem('chess-kids-game-v1') || 'null');
      const engineMove = saved?.moves?.at(-1);
      const marked = [...document.querySelectorAll('#practice-board .square.last-move')].map(
        (element) => element.dataset.square,
      );
      return { marked, from: engineMove?.from, to: engineMove?.to };
    });

  // Every interactive target must keep a 44×44 CSS-pixel clickable area.
  const targetAudit = (pageTarget) =>
    pageTarget.evaluate(() =>
      [
        ...document.querySelectorAll(
          'main button:not([hidden]), main a:not([hidden]), main input:not([hidden]), main summary, .main-nav a, footer a, footer summary',
        ),
      ]
        // Chess squares are interactive buttons but the 8×8 grid follows its
        // own narrow-screen rule (design §8.2), so they are audited separately.
        .filter((element) => element.offsetParent !== null && !element.closest('.board'))
        .map((element) => {
          // A visually hidden checkbox inside a label is clickable across the
          // whole label, so measure the label as the effective target.
          const target = element.tagName === 'INPUT' && element.closest('label') ? element.closest('label') : element;
          const rect = target.getBoundingClientRect();
          return {
            label: (element.textContent || element.id || '').trim().slice(0, 14),
            width: Math.round(rect.width),
            height: Math.round(rect.height),
          };
        })
        .filter((item) => item.width < 44 || item.height < 44),
    );

  const viewports = [
    ['desktop', 1280, 800],
    ['tablet-landscape', 1024, 768],
    ['tablet-portrait', 768, 1024],
    ['phone', 390, 844],
    ['small-phone', 320, 720],
  ];

  for (const [name, width, height] of viewports) {
    await page.setViewport({ width, height, deviceScaleFactor: 1 });
    for (const [path, label] of [
      ['/', 'home'],
      ['/#courses', 'catalog'],
      ['/#growth', 'growth'],
      ['/#practice', 'practice'],
    ]) {
      await page.goto(base + path, { waitUntil: 'networkidle0' });
      const overflow = await page.evaluate(
        () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
      );
      check(overflow <= 1, `${label} 在 ${name}（${width}px）横向溢出 ${overflow}px`);
      await page.screenshot({ path: join(shots, `${name}-${label}.png`), fullPage: true });
    }
  }

  // Fresh storage: the parent report shows its honest empty state.
  await page.setViewport({ width: 1024, height: 768 });
  await page.goto(base + '/#growth?tab=settings', { waitUntil: 'networkidle0' });
  await page.click('#parent-report-summary');
  const emptyReport = await page.evaluate(() => ({
    emptyVisible: !document.querySelector('#parent-report-empty').hidden,
    emptyText: document.querySelector('#parent-report-empty').textContent.trim(),
    contentHidden: document.querySelector('#parent-report-content').hidden,
  }));
  check(
    emptyReport.emptyVisible && emptyReport.emptyText === '这周还没有练习记录' && emptyReport.contentHidden,
    `没有学习事件时周报应显示空态：${JSON.stringify(emptyReport)}`,
  );

  // Font loading record: what actually loaded from Google Fonts in this run
  // (never treat the fallback stack as the online sample — design §6/§8.2).
  const fontState = await page.evaluate(async () => {
    await document.fonts.ready;
    // CJK subsets rarely contain the Latin sample string, so probe with an
    // actual hanzi; Cinzel only has Latin, so it keeps the Latin sample.
    const probe = (family, text) => document.fonts.check(`16px "${family}"`, text);
    const loaded = {
      ZCOOLXiaoWei: probe('ZCOOL XiaoWei', '棋'),
      NotoSerifSC: probe('Noto Serif SC', '棋'),
      NotoSansSC: probe('Noto Sans SC', '棋'),
      Cinzel: probe('Cinzel', 'I'),
    };
    return {
      loaded,
      fontRequests: performance.getEntriesByType('resource').filter((entry) => entry.name.includes('fonts.g')).length,
    };
  });
  console.log(`字体加载记录（在线）：${JSON.stringify(fontState)}`);

  // Catalog map: nine regions, 60 stations, one highlighted next station;
  // list toggle, keyboard Enter opens the station, and the lesson companion speaks.
  await page.setViewport({ width: 1024, height: 768 });
  await page.goto(base + '/#courses', { waitUntil: 'networkidle0' });
  const mapInfo = await page.evaluate(() => ({
    hidden: document.querySelector('#map').hidden,
    regions: document.querySelectorAll('#map .map-region').length,
    stations: document.querySelectorAll('#map .map-station').length,
    next: document.querySelectorAll('#map .station-next').length,
    current: document.querySelector('#map .station-next')?.getAttribute('aria-current'),
    note: document.querySelector('#map-next-note').textContent.trim(),
    backgrounds: [...document.querySelectorAll('#map .map-region')].map((item) =>
      getComputedStyle(item).getPropertyValue('--region-image').trim(),
    ),
  }));
  check(!mapInfo.hidden && mapInfo.regions === 9, `课程目录默认地图应显示 9 个地区（${mapInfo.regions}）`);
  check(mapInfo.stations === 66, `闯关地图站点数不是 66（${mapInfo.stations}）`);
  check(mapInfo.next === 1 && mapInfo.current === 'step', '闯关地图没有标出一个下一站');
  check(mapInfo.note.includes('下一站'), `地图顶部没有显示下一站提示：${mapInfo.note}`);
  check(
    mapInfo.backgrounds.length === 9 && mapInfo.backgrounds.every((value) => value.includes('/assets/map/region-')),
    `地区背景图地址没有指向 assets/map：${JSON.stringify(mapInfo.backgrounds)}`,
  );
  await page.screenshot({ path: join(shots, 'catalog-map.png') });

  // Typography: no station title may end with a lone CJK character on its
  // last line (checked per character so wraps are measured, not guessed).
  const orphanCheck = async (pageTarget, width) => {
    const orphans = await pageTarget.evaluate(() => {
      const report = [];
      for (const el of document.querySelectorAll('.station-name')) {
        const node = el.firstChild;
        if (!node) continue;
        const lines = new Map();
        for (let i = 0; i < node.length; i++) {
          const range = document.createRange();
          range.setStart(node, i);
          range.setEnd(node, i + 1);
          const rect = range.getBoundingClientRect();
          if (rect.width) {
            const top = Math.round(rect.top);
            lines.set(top, (lines.get(top) || 0) + 1);
          }
        }
        const counts = [...lines.values()];
        if (counts.length > 1 && counts[counts.length - 1] === 1) report.push(el.textContent.trim());
      }
      return report;
    });
    check(!orphans.length, `${width}px 站点标题末行出现单字孤行：${JSON.stringify(orphans)}`);
  };
  await orphanCheck(page, 1024);
  await page.setViewport({ width: 390, height: 844 });
  await page.goto(base + '/#courses', { waitUntil: 'networkidle0' });
  await orphanCheck(page, 390);
  // The fresh load re-runs the smooth scroll to the next station; let it settle
  // so the following toggle click cannot race the moving page.
  await new Promise((resolve) => setTimeout(resolve, 900));
  await page.setViewport({ width: 1024, height: 768 });
  await new Promise((resolve) => setTimeout(resolve, 200));

  await page.click('#catalog-list-btn');
  const listState = await page.evaluate(() => ({
    mapHidden: document.querySelector('#map').hidden,
    listHidden: document.querySelector('#courses').hidden,
    links: document.querySelectorAll('#courses .lesson-link').length,
    mapPressed: document.querySelector('#catalog-map-btn').getAttribute('aria-pressed'),
    listPressed: document.querySelector('#catalog-list-btn').getAttribute('aria-pressed'),
  }));
  check(
    listState.mapHidden && !listState.listHidden && listState.links === 66,
    `切换到列表没有显示 66 关课程列表（${listState.links}）`,
  );
  check(listState.mapPressed === 'false' && listState.listPressed === 'true', '视图切换按钮的选中状态没有更新');
  await page.click('#catalog-map-btn');
  check(!(await page.$eval('#map', (element) => element.hidden)), '切回地图没有显示闯关地图');
  const smallCatalog = await targetAudit(page);
  check(!smallCatalog.length, `地图站点小于 44×44px：${JSON.stringify(smallCatalog)}`);

  await page.evaluate(() => document.querySelector('#map .station-next').focus());
  await page.keyboard.press('Enter');
  await page.waitForSelector('#board [data-square]', { visible: true });
  const stationEntered = await page.evaluate(() => location.search);
  check(stationEntered.startsWith('?lesson='), `键盘回车没有从地图进入关卡（${stationEntered}）`);
  const lessonCompanion = await page.evaluate(() => ({
    line: document.querySelector('#lesson-companion-line').textContent.trim(),
    src: document.querySelector('#lesson-companion-face').getAttribute('src') || '',
    mood: document.querySelector('#lesson-companion').dataset.mood,
  }));
  check(lessonCompanion.line.length > 0, '关卡里没有显示小兵台词');
  check(/^assets\/companion\/[a-z]+\.webp$/.test(lessonCompanion.src), `关卡角色图路径不正确：${lessonCompanion.src}`);
  check(Boolean(lessonCompanion.mood), '关卡角色没有表情状态');

  // Verify an advanced Stage 3 lesson loads cleanly with board and companion.
  await page.goto(base + '/?lesson=knight-fork-king', { waitUntil: 'networkidle0' });
  await page.waitForSelector('#board [data-square]', { visible: true });
  const advInfo = await page.evaluate(() => ({
    title: document.querySelector('#lesson-title').textContent.trim(),
    squares: document.querySelectorAll('#board [data-square]').length,
    companionLine: document.querySelector('#lesson-companion-line').textContent.trim(),
  }));
  check(
    advInfo.title === '马的王车捉双' && advInfo.squares === 64 && advInfo.companionLine.length > 0,
    `进阶关卡加载异常：${JSON.stringify(advInfo)}`,
  );

  // Verify notation multiple-choice lesson (choose-san).
  await page.goto(base + '/?lesson=notation-piece', { waitUntil: 'networkidle0' });
  await page.waitForSelector('#notation-choices button', { visible: true });
  const choiceCount = await page.$$eval('#notation-choices button', (items) => items.length);
  check(choiceCount === 4, `记谱选择题应有 4 个选项（${choiceCount}）`);
  await page.click('#notation-choices button[data-choice="Bf3"]');
  const wrongFeedback = await page.$eval('#feedback', (el) => el.textContent.trim());
  check(wrongFeedback.includes('K 王'), `记谱选错棋子未给出针对性提示：${wrongFeedback}`);
  await page.click('#notation-choices button[data-choice="Nf3"]');
  const knightMoved = await page.$eval('#board [data-square="f3"]', (el) => Boolean(el.querySelector('.piece')));
  check(knightMoved, '选择正确记谱 Nf3 后白马没有走到 f3');

  // Verify in-lesson "看一遍" embedded rules-animation preview dialog.
  await page.setViewport({ width: 1024, height: 768 });
  await page.goto(base + '/?lesson=rook-vertical', { waitUntil: 'networkidle0' });
  await page.waitForSelector('#preview-button', { visible: true });
  await page.click('#preview-button');
  await page.waitForSelector('#lesson-preview-dialog[open]', { visible: true });
  const frameHandle = await page.$('#lesson-preview-frame');
  const previewFrame = await frameHandle.contentFrame();
  await previewFrame.waitForFunction(() => document.querySelector('#title')?.textContent?.trim() === '车', {
    timeout: 5000,
  });
  const previewSrc = await page.$eval('#lesson-preview-frame', (el) => el.getAttribute('src'));
  check(previewSrc === 'rules-animation.html?chapter=2&embed=1', `关内预览地址不正确：${previewSrc}`);
  await page.click('#lesson-preview-close');
  const closedInfo = await page.evaluate(() => ({
    open: document.querySelector('#lesson-preview-dialog').open,
    src: document.querySelector('#lesson-preview-frame').getAttribute('src'),
  }));
  check(!closedInfo.open && closedInfo.src === 'about:blank', `关闭预览后未清空 iframe：${JSON.stringify(closedInfo)}`);
  // Clear notation-piece test artifacts so subsequent daily-task and empty-error report checks start clean.
  await page.evaluate(() => {
    localStorage.removeItem('chess-kids-events-v1');
    localStorage.removeItem('chess-kids-lesson-v1:notation-piece');
    localStorage.removeItem('chess-kids-active-lesson');
  });

  // Drag a rook with the mouse, then reset for the keyboard check.
  await page.setViewport({ width: 1024, height: 768 });
  await page.goto(base + '/?lesson=rook-vertical', { waitUntil: 'networkidle0' });
  const lessonMarks = async () =>
    page.evaluate(() =>
      [...document.querySelectorAll('#board .square.last-move')]
        .map((element) => element.dataset.square)
        .sort()
        .join(' '),
    );
  await mouseDrag('#board [data-square="a1"]', '#board [data-square="a5"]');
  const dragged = await page.$eval('#board [data-square="a5"]', (element) => Boolean(element.querySelector('.piece')));
  check(dragged, '鼠标拖拽没有把白车从 a1 走到 a5');
  check((await lessonMarks()) === 'a1 a5', `关卡棋盘没有标出最后一步：${await lessonMarks()}`);

  // Finishing a lesson writes a local factual event; the home task and the
  // parents' weekly report read it back without blocking play.
  const lessonEvents = await page.evaluate(() => {
    const stored = JSON.parse(localStorage.getItem('chess-kids-events-v1') || 'null');
    const allowed = new Set([
      'kind',
      't',
      'lessonId',
      'phase',
      'level',
      'errors',
      'hintLevel',
      'side',
      'assistance',
      'winner',
      'reason',
      'plies',
    ]);
    const events = stored?.events || [];
    return {
      version: stored?.version,
      events,
      unknownFields: events.flatMap((event) => Object.keys(event).filter((key) => !allowed.has(key))),
    };
  });
  check(
    lessonEvents.version === 1 &&
      lessonEvents.events.some(
        (event) =>
          event.kind === 'lesson-practice-pass' &&
          event.lessonId === 'rook-vertical' &&
          event.errors === 0 &&
          event.hintLevel === 0,
      ),
    `完成练习后没有写入练习完成事件：${JSON.stringify(lessonEvents)}`,
  );
  check(!lessonEvents.unknownFields.length, `事件流包含事实字段以外的数据：${lessonEvents.unknownFields.join(',')}`);

  await page.goto(base + '/', { waitUntil: 'networkidle0' });
  const homeTasks = await page.evaluate(() => {
    const rows = [...document.querySelectorAll('#daily-tasks-list .daily-task')];
    return {
      title: document.querySelector('#daily-tasks-title')?.textContent.trim(),
      rows: rows.map((row) => ({
        id: row.dataset.task,
        done: row.dataset.done,
        text: row.textContent.trim(),
        href: row.querySelector('a')?.getAttribute('href') || '',
      })),
      celebrate: !document.querySelector('#daily-tasks-celebrate').hidden,
    };
  });
  check(
    homeTasks.title === '今日小任务' && homeTasks.rows.length === 3,
    `首页缺少今日小任务：${JSON.stringify(homeTasks)}`,
  );
  check(
    homeTasks.rows.find((row) => row.id === 'practice')?.done === 'true' &&
      homeTasks.rows.find((row) => row.id === 'check')?.done === 'false' &&
      homeTasks.rows.find((row) => row.id === 'game')?.done === 'false',
    `完成练习后首页只应点亮第一个任务：${JSON.stringify(homeTasks.rows)}`,
  );
  check(
    homeTasks.rows.find((row) => row.id === 'practice')?.text.includes('今天已经完成一关练习'),
    `已完成任务没有显示温和的完成文案：${JSON.stringify(homeTasks.rows)}`,
  );
  check(
    homeTasks.rows.find((row) => row.id === 'check')?.href.startsWith('?lesson=') &&
      homeTasks.rows.find((row) => row.id === 'game')?.href === './#practice',
    `未完成任务缺少引导链接：${JSON.stringify(homeTasks.rows)}`,
  );
  check(!homeTasks.celebrate, '只完成一个任务时不应显示全部完成庆祝');
  await page.screenshot({ path: join(shots, 'home-daily-tasks.png'), fullPage: true });

  await page.goto(base + '/#growth?tab=settings', { waitUntil: 'networkidle0' });
  const reportStart = await page.evaluate(() => ({
    open: document.querySelector('#parent-report').open,
    summary: document.querySelector('#parent-report-summary').textContent.trim(),
  }));
  check(
    reportStart.open === false && reportStart.summary === '给家长',
    `成长页周报应默认收起并标为给家长：${JSON.stringify(reportStart)}`,
  );
  await page.click('#parent-report-summary');
  await page.waitForSelector('#parent-report-content:not([hidden])');
  const reportView = await page.evaluate(() => ({
    emptyHidden: document.querySelector('#parent-report-empty').hidden,
    days: document.querySelectorAll('#report-days .report-day').length,
    activeDays: document.querySelectorAll('#report-days .report-day[data-active="true"]').length,
    stats: document.querySelector('#report-stats').textContent.replace(/\s+/g, ' ').trim(),
    againEmptyVisible: !document.querySelector('#report-again-empty').hidden,
  }));
  check(
    reportView.emptyHidden && reportView.days === 7 && reportView.activeDays >= 1,
    `学习后周报没有显示 7 天回访格子：${JSON.stringify(reportView)}`,
  );
  const reportedLessons = Number(reportView.stats.match(/练习过的关卡(\d+) 关/)?.[1] || 0);
  check(
    reportedLessons >= 1 &&
      reportView.stats.includes('通过 0 次 · 尝试 0 次') &&
      reportView.stats.includes('使用提示') &&
      reportView.stats.includes('0 次') &&
      reportView.stats.includes('和电脑下完的对局') &&
      reportView.stats.includes('0 盘'),
    `周报指标与事件不一致：${reportView.stats}`,
  );
  check(reportView.againEmptyVisible, '没有错误事件时「值得再练的关卡」应显示温和的空态');
  await page.evaluate(() => window.scrollTo(0, 0));
  await page.screenshot({ path: join(shots, 'growth-parent-report.png'), fullPage: true });
  await page.setViewport({ width: 320, height: 720 });
  const reportOverflow = await page.evaluate(
    () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
  );
  check(reportOverflow <= 1, `展开的周报在 320px 横向溢出 ${reportOverflow}px`);
  await page.screenshot({ path: join(shots, 'growth-parent-report-320.png'), fullPage: true });

  // Stage 4: adaptive daily 5-question drill card, #drill view, 320px overflow and mistakes notebook review.
  await page.setViewport({ width: 1024, height: 768 });
  await page.goto(base + '/', { waitUntil: 'networkidle0' });
  const drillCard = await page.evaluate(() => ({
    heading: document.querySelector('#daily-drill-title')?.textContent?.trim(),
    href: document.querySelector('#daily-drill-start')?.getAttribute('href'),
  }));
  check(
    drillCard.heading === '今天练 5 题' && drillCard.href === './#drill',
    `首页每日练习卡异常：${JSON.stringify(drillCard)}`,
  );
  await page.click('#daily-drill-start');
  await page.waitForSelector('#drill-board [data-square]', { visible: true });
  const drillState = await page.evaluate(() => ({
    position: document.querySelector('#drill-position')?.textContent?.trim(),
    squares: document.querySelectorAll('#drill-board [data-square]').length,
    companion: document.querySelector('#drill-companion-line')?.textContent?.trim(),
  }));
  check(
    drillState.position === '第 1 题 / 共 5 题' && drillState.squares === 64 && Boolean(drillState.companion),
    `每日 5 题舞台加载异常：${JSON.stringify(drillState)}`,
  );
  await page.screenshot({ path: join(shots, 'drill-desktop.png') });
  await page.setViewport({ width: 320, height: 720 });
  const drillOverflow = await page.evaluate(
    () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
  );
  check(drillOverflow <= 1, `每日练习在 320px 横向溢出 ${drillOverflow}px`);

  // Seed one unresolved mistake and verify the growth page notebook opens it in review mode.
  await page.setViewport({ width: 1024, height: 768 });
  await page.evaluate(() => {
    const day = Math.floor(Date.UTC(new Date().getFullYear(), new Date().getMonth(), new Date().getDate()) / 86400000);
    localStorage.setItem(
      'chess-kids-mistakes-v1',
      JSON.stringify({
        version: 1,
        entries: [
          {
            id: 'lesson:knight-fork-king',
            source: 'lesson',
            lessonId: 'knight-fork-king',
            knowledge: 'tactic-fork',
            difficulty: 2,
            wrongCount: 1,
            streak: 0,
            lastSeenDay: day - 1,
            dueDay: day,
            resolved: false,
          },
        ],
      }),
    );
  });
  await page.goto(base + '/#growth?tab=progress', { waitUntil: 'networkidle0' });
  await page.waitForSelector('#mistakes-list .mistake-review-btn', { visible: true });
  await page.click('#mistakes-list .mistake-review-btn');
  await page.waitForSelector('#drill-view:not([hidden]) #drill-board [data-square]', { visible: true });
  const reviewTitle = await page.$eval('#drill-title', (el) => el.textContent.trim());
  check(reviewTitle === '错题复习', `从错题本进入复习标题不正确：${reviewTitle}`);
  await page.evaluate(() => localStorage.removeItem('chess-kids-mistakes-v1'));

  await page.setViewport({ width: 1024, height: 768 });
  await page.goto(base + '/?lesson=rook-vertical', { waitUntil: 'networkidle0' });
  await page.click('#reset');
  await page.waitForFunction(() => document.querySelector('#board [data-square="a1"] .piece'));
  check((await lessonMarks()) === '', `重新开始后关卡棋盘仍标着最后一步：${await lessonMarks()}`);

  // Keyboard play on a lesson: focus a1, ArrowUp to a2, Enter to move.
  await page.evaluate(() => document.querySelector('#board [data-square="a1"]').focus());
  await page.keyboard.press('ArrowUp');
  const focused = await page.evaluate(() => document.activeElement?.dataset?.square);
  check(focused === 'a2', `方向键没有把焦点移到 a2（当前 ${focused}）`);
  await page.keyboard.press('Enter');
  const moved = await page.$eval('#board [data-square="a2"]', (element) => Boolean(element.querySelector('.piece')));
  check(moved, '回车没有把白车从 a1 走到 a2');
  await page.evaluate(() => window.scrollTo(0, 0));
  const lessonStageAudit = await page.evaluate(() => {
    const mast = document.querySelector('.masthead')?.getBoundingClientRect();
    const boardRect = document.querySelector('#board')?.getBoundingClientRect();
    const faceRect = document.querySelector('#lesson-companion-face')?.getBoundingClientRect();
    const svgPieces = document.querySelectorAll('#board .piece svg.piece-svg').length;
    const unicodePieces = /[\u2654-\u265F]/.test(document.querySelector('#board')?.textContent || '');
    return {
      mastBottom: mast?.bottom ?? 0,
      boardTop: boardRect?.top ?? 0,
      boardBottom: boardRect?.bottom ?? 9999,
      faceTop: faceRect?.top ?? 0,
      svgPieces,
      unicodePieces,
    };
  });
  check(
    lessonStageAudit.svgPieces > 0 && !lessonStageAudit.unicodePieces,
    `关卡棋盘应渲染 SVG 棋子而非 Unicode：${JSON.stringify(lessonStageAudit)}`,
  );
  check(
    lessonStageAudit.boardTop >= lessonStageAudit.mastBottom - 1 &&
      lessonStageAudit.faceTop >= lessonStageAudit.mastBottom - 1 &&
      lessonStageAudit.boardBottom <= 768,
    `1024×768 关卡棋盘与豆豆应完整落在一屏且不被顶栏遮挡：${JSON.stringify(lessonStageAudit)}`,
  );
  await page.screenshot({ path: join(shots, 'lesson-keyboard.png'), fullPage: true });

  // At 320px the whole board must stay usable: every corner square is tappable
  // and rook moves between corners work by tapping origin then destination.
  await page.setViewport({ width: 320, height: 720 });
  await page.goto(base + '/?lesson=rook-vertical', { waitUntil: 'networkidle0' });
  const overflow320 = await page.evaluate(
    () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
  );
  check(overflow320 <= 1, `320px 视口关卡页横向溢出 ${overflow320}px`);
  console.log(
    `320px 棋格实测宽度：${await page.$eval('#board .square', (el) => Math.round(el.getBoundingClientRect().width))}px（窄屏棋格例外，见设计 8.2）`,
  );
  await page.click('#board [data-square="a1"]');
  check(
    await page.$eval('#board [data-square="a1"]', (el) => el.classList.contains('selected')),
    '320px 下左下角格子无法点选',
  );
  await page.click('#board [data-square="h1"]');
  await page.waitForFunction(() => document.querySelector('#board [data-square="h1"] .piece'), { timeout: 5000 });
  await page.click('#board [data-square="h1"]');
  await page.click('#board [data-square="h8"]');
  await page.waitForFunction(() => document.querySelector('#board [data-square="h8"] .piece'), { timeout: 5000 });
  await page.click('#board [data-square="h8"]');
  await page.click('#board [data-square="a8"]');
  await page.waitForFunction(() => document.querySelector('#board [data-square="a8"] .piece'), { timeout: 5000 });
  check(
    await page.$eval('#board [data-square="a8"]', (el) => Boolean(el.querySelector('.piece'))),
    '320px 下右上角到左上角的走棋没有生效',
  );
  await page.screenshot({ path: join(shots, 'lesson-320-corners.png'), fullPage: true });

  // Seed a due rook lesson and finish its independent check from the recommendation.
  await page.evaluate(() => {
    const key = 'chess-kids-lesson-v1';
    const record = JSON.parse(localStorage.getItem(key));
    Object.assign(record.progress, { practiceDone: true, checks: [true], interval: 1, dueDay: 1 });
    localStorage.setItem(key, JSON.stringify(record));
  });
  await page.goto(base + '/#growth', { waitUntil: 'networkidle0' });
  await page.click('#recommended');
  await page.waitForSelector('#board [data-square="h1"]', { visible: true });
  await page.click('#board [data-square="h1"]');
  await page.waitForFunction(() => JSON.parse(localStorage.getItem('chess-kids-lesson-v1')).progress.interval === 3);
  await page.reload({ waitUntil: 'networkidle0' });
  check(
    await page.evaluate(() => {
      const { dueDay, lastResultDay } = JSON.parse(localStorage.getItem('chess-kids-lesson-v1')).progress;
      return dueDay === lastResultDay + 3;
    }),
    '复测通过后刷新应保留三天间隔',
  );

  // Feedback switches live on the growth settings tab and persist on their own.
  await page.goto(base + '/#growth?tab=settings', { waitUntil: 'networkidle0' });
  const feedbackStart = await page.evaluate(() => ({
    title: document.querySelector('#feedback-settings-title').textContent.trim(),
    sound: document.querySelector('#sound-toggle').checked,
    motion: document.querySelector('#motion-toggle').checked,
    soundLabel: document.querySelector('#sound-label').textContent.trim(),
  }));
  check(feedbackStart.title.length > 0, '成长页没有显示反馈设置标题');
  check(feedbackStart.sound && feedbackStart.motion, '默认应开启声音和动画');
  check(feedbackStart.soundLabel.length > 0, '声音开关没有文案');
  await page.click('#sound-toggle');
  await page.click('#motion-toggle');
  const savedFeedback = await page.evaluate(() => ({
    prefs: JSON.parse(localStorage.getItem('chess-kids-feedback-v1') || 'null'),
    reduce: document.documentElement.classList.contains('reduce-motion'),
  }));
  check(
    savedFeedback.prefs?.sound === false && savedFeedback.prefs?.motion === false,
    `反馈开关没有保存：${JSON.stringify(savedFeedback.prefs)}`,
  );
  check(savedFeedback.reduce, '关闭动画后没有启用减少动画样式');
  await page.reload({ waitUntil: 'networkidle0' });
  const restoredFeedback = await page.evaluate(() => ({
    sound: document.querySelector('#sound-toggle').checked,
    motion: document.querySelector('#motion-toggle').checked,
  }));
  check(!restoredFeedback.sound && !restoredFeedback.motion, '刷新后声音和动画开关没有恢复');
  await page.click('#sound-toggle');
  await page.click('#motion-toggle');

  // Sfx volume tier: persists on its own, restores after reload, disabled when muted.
  await page.select('#sfx-volume', 'low');
  const volumeSaved = await page.evaluate(
    () => JSON.parse(localStorage.getItem('chess-kids-feedback-v1') || 'null')?.sfxVolume,
  );
  check(volumeSaved === 'low', `音效音量没有保存：${volumeSaved}`);
  await page.reload({ waitUntil: 'networkidle0' });
  const volumeRestored = await page.evaluate(() => ({
    value: document.querySelector('#sfx-volume').value,
    label: document.querySelector('#sfx-volume-label').textContent.trim(),
    option: document.querySelector('#sfx-volume option[value="low"]').textContent.trim(),
  }));
  check(volumeRestored.value === 'low', '刷新后音效音量没有恢复');
  check(volumeRestored.label.length > 0 && volumeRestored.option.length > 0, '音效音量控件没有文案');
  await page.click('#sound-toggle');
  check(await page.evaluate(() => document.querySelector('#sfx-volume').disabled), '关闭声音后音量选择应禁用');
  await page.click('#sound-toggle');
  await page.select('#sfx-volume', 'mid');

  // Sample failure fallback: with every sfx request blocked, the growth page
  // still works, prefs still save and the tone fallback stays silent-safe.
  const contextSfx = await browser.createBrowserContext();
  const pageSfx = await contextSfx.newPage();
  const sfxErrors = [];
  pageSfx.on('pageerror', (error) => sfxErrors.push(error.message));
  await pageSfx.setBypassServiceWorker(true);
  await pageSfx.setRequestInterception(true);
  pageSfx.on('request', (request) => {
    if (request.url().includes('/assets/audio/sfx/')) request.abort();
    else request.continue();
  });
  await pageSfx.goto(base + '/#growth?tab=settings', { waitUntil: 'networkidle0' });
  await pageSfx.click('#sound-toggle');
  await pageSfx.click('#sound-toggle');
  const sfxFallback = await pageSfx.evaluate(
    () => JSON.parse(localStorage.getItem('chess-kids-feedback-v1') || 'null')?.sound,
  );
  check(sfxFallback === true, '音效样本不可用时声音开关仍应正常保存');
  check(!sfxErrors.length, `音效样本不可用时页面报错：${sfxErrors.join('; ')}`);
  await contextSfx.close();

  // Companion voice: first gesture unlock speaks a line, switch and voice
  // volume persist, and blocked voice files never break the lesson.
  const lectureManifest = JSON.parse(await readFile(join(root, 'assets/audio/lecture/manifest.json'), 'utf8'));
  const yourTurnFile = lectureManifest.clips.find((c) => c.text === '轮到你走棋。')?.file;
  const rookInstructionFile = lectureManifest.clips.find((c) => c.text.includes('车可以沿横线或竖线移动'))?.file;
  check(Boolean(yourTurnFile && rookInstructionFile), '清单缺少讲义验证所需片段');
  const contextCV = await browser.createBrowserContext();
  const pageCV = await contextCV.newPage();
  const cvErrors = [];
  pageCV.on('pageerror', (error) => cvErrors.push(error.message));
  await pageCV.evaluateOnNewDocument(() => {
    window.__voicePlays = [];
    const OriginalAudio = window.Audio;
    window.Audio = function (src) {
      const audio = new OriginalAudio(src);
      const play = audio.play.bind(audio);
      audio.play = () => {
        window.__voicePlays.push(String(src));
        return play();
      };
      return audio;
    };
  });
  await pageCV.goto(base + '/?lesson=rook-vertical#board', { waitUntil: 'networkidle0' });
  // 唯一可动棋子已自动选中，走一步才触发豆豆台词（lesson-progress）。
  await pageCV.click('#board [data-square="a1"]');
  await pageCV.click('#board [data-square="a3"]');
  await pageCV.waitForFunction(() => window.__voicePlays.some((src) => src.includes('assets/audio/companion/')), {
    timeout: 10000,
  });
  await pageCV.goto(base + '/#growth?tab=settings', { waitUntil: 'networkidle0' });
  await pageCV.click('#companion-voice-toggle');
  await pageCV.select('#voice-volume', 'low');
  const cvSaved = await pageCV.evaluate(() => JSON.parse(localStorage.getItem('chess-kids-feedback-v1') || 'null'));
  check(cvSaved?.companionVoice === false, `豆豆语音开关没有保存：${JSON.stringify(cvSaved)}`);
  check(cvSaved?.voiceVolume === 'low', `配音音量没有保存：${cvSaved?.voiceVolume}`);
  await pageCV.reload({ waitUntil: 'networkidle0' });
  const cvRestored = await pageCV.evaluate(() => ({
    voice: document.querySelector('#companion-voice-toggle').checked,
    volume: document.querySelector('#voice-volume').value,
    label: document.querySelector('#companion-voice-label').textContent.trim(),
  }));
  check(!cvRestored.voice && cvRestored.volume === 'low', '刷新后豆豆语音开关或配音音量没有恢复');
  check(cvRestored.label.length > 0, '豆豆语音开关没有文案');
  await pageCV.click('#companion-voice-toggle');
  await pageCV.select('#voice-volume', 'mid');
  // 关闭豆豆语音后不再创建配音播放。
  await pageCV.click('#companion-voice-toggle');
  await pageCV.goto(base + '/?lesson=rook-vertical#board', { waitUntil: 'networkidle0' });
  const companionPlays = () => window.__voicePlays.filter((src) => src.includes('assets/audio/companion/')).length;
  const playsBefore = await pageCV.evaluate(companionPlays);
  await pageCV.click('#board [data-square="a1"]');
  await pageCV.click('#board [data-square="a3"]');
  await new Promise((resolve) => setTimeout(resolve, 300));
  check((await pageCV.evaluate(companionPlays)) === playsBefore, '关闭豆豆语音后仍播放豆豆配音');
  await pageCV.goto(base + '/#growth?tab=settings', { waitUntil: 'networkidle0' });
  await pageCV.click('#companion-voice-toggle');
  // 配音文件全部不可用：关卡照常可走，页面零报错。
  await pageCV.setBypassServiceWorker(true);
  await pageCV.setRequestInterception(true);
  pageCV.on('request', (request) => {
    if (request.url().includes('/assets/audio/companion/')) request.abort();
    else request.continue();
  });
  await pageCV.goto(base + '/?lesson=rook-vertical#board', { waitUntil: 'networkidle0' });
  await pageCV.click('#board [data-square="a1"]');
  await pageCV.click('#board [data-square="a3"]');
  await pageCV.waitForFunction(() => document.querySelector('#board [data-square="a3"] .piece'), { timeout: 10000 });
  check(!cvErrors.length, `豆豆配音不可用时页面报错：${cvErrors.join('; ')}`);
  await contextCV.close();

  // Lecture voice: auto-read waits for gesture, unlock auto-reads once, speak
  // button toggles stop/start, autoRead preference persists, 404 stays silent.
  const contextLV = await browser.createBrowserContext();
  const pageLV = await contextLV.newPage();
  const lvErrors = [];
  pageLV.on('pageerror', (error) => lvErrors.push(error.message));
  await pageLV.evaluateOnNewDocument(() => {
    window.__audioPlays = [];
    window.__speechSynthCalls = 0;
    const OriginalAudio = window.Audio;
    window.Audio = function (src) {
      const audio = new OriginalAudio(src);
      const play = audio.play.bind(audio);
      audio.play = () => {
        window.__audioPlays.push(String(src));
        return play();
      };
      return audio;
    };
    try {
      const synth = window.speechSynthesis;
      if (synth) {
        const speak = synth.speak.bind(synth);
        synth.speak = (utterance) => {
          window.__speechSynthCalls += 1;
          return speak(utterance);
        };
      }
    } catch {
      /* best-effort */
    }
  });
  await pageLV.goto(base + '/?lesson=rook-vertical#board', { waitUntil: 'networkidle0' });
  await new Promise((resolve) => setTimeout(resolve, 400));
  check(
    (await pageLV.evaluate(() => window.__audioPlays.filter((s) => s.includes('audio/lecture/')).length)) === 0,
    '首次手势解锁前不应自动播放讲义语音',
  );
  // 点「怎么玩」既触发首次解锁（不移动棋子、不触发豆豆打断），自动朗读本关说明。
  await pageLV.click('#how-to');
  await pageLV.waitForFunction(
    (file) => window.__audioPlays.some((src) => src.endsWith(file)),
    { timeout: 10000 },
    rookInstructionFile,
  );
  await pageLV.waitForFunction(() => document.querySelector('#speak-button')?.getAttribute('aria-pressed') === 'true', {
    timeout: 5000,
  });
  // 再点一次即停
  await pageLV.click('#speak-button');
  await pageLV.waitForFunction(
    () => document.querySelector('#speak-button')?.getAttribute('aria-pressed') === 'false',
    {
      timeout: 5000,
    },
  );
  // 再点开始
  await pageLV.evaluate(() => {
    window.__audioPlays.length = 0;
  });
  await pageLV.click('#speak-button');
  await pageLV.waitForFunction(
    (file) => window.__audioPlays.some((src) => src.endsWith(file)),
    { timeout: 10000 },
    rookInstructionFile,
  );
  await pageLV.click('#speak-button');
  // 成长页关闭自动朗读并验证落盘与刷新恢复
  await pageLV.goto(base + '/#growth?tab=settings', { waitUntil: 'networkidle0' });
  await pageLV.click('#auto-read-toggle');
  const arSaved = await pageLV.evaluate(() => JSON.parse(localStorage.getItem('chess-kids-feedback-v1') || 'null'));
  check(arSaved?.autoRead === false, `自动朗读开关没有保存：${JSON.stringify(arSaved)}`);
  await pageLV.reload({ waitUntil: 'networkidle0' });
  check(!(await pageLV.$eval('#auto-read-toggle', (el) => el.checked)), '刷新后自动朗读开关没有恢复关闭');
  // 回到关卡：先点「怎么玩」解锁，再通过 hash 离开并回到本关——关闭时不自动朗读
  await pageLV.goto(base + '/?lesson=rook-vertical#board', { waitUntil: 'networkidle0' });
  await pageLV.click('#how-to');
  await pageLV.evaluate(() => {
    window.__audioPlays.length = 0;
  });
  await pageLV.evaluate(() => {
    location.hash = '#courses';
  });
  await new Promise((resolve) => setTimeout(resolve, 250));
  await pageLV.evaluate(() => {
    location.hash = '#board';
  });
  await new Promise((resolve) => setTimeout(resolve, 500));
  check(
    (await pageLV.evaluate(
      (file) => window.__audioPlays.filter((s) => s.endsWith(file)).length,
      rookInstructionFile,
    )) === 0,
    '关闭自动朗读后回到关卡仍自动朗读了说明',
  );
  // 配音文件全部 404 时手动朗读也不报错、不调用 speechSynthesis
  await pageLV.setBypassServiceWorker(true);
  await pageLV.setRequestInterception(true);
  pageLV.on('request', (request) => {
    if (request.url().includes('/assets/audio/lecture/') && request.url().endsWith('.m4a')) request.abort();
    else request.continue();
  });
  await pageLV.click('#speak-button');
  await new Promise((resolve) => setTimeout(resolve, 500));
  check((await pageLV.evaluate(() => window.__speechSynthCalls)) === 0, '讲义朗读回退调用了 speechSynthesis');
  check(!lvErrors.length, `讲义配音不可用时页面报错：${lvErrors.join('; ')}`);
  await contextLV.close();

  const smallGrowth = await targetAudit(page);
  check(!smallGrowth.length, `成长页控件小于 44×44px：${JSON.stringify(smallGrowth)}`);

  // Practice: start, drag a move, wait for the engine, then read the status aloud.
  await page.goto(base + '/#practice', { waitUntil: 'networkidle0' });
  const smallSetup = await targetAudit(page);
  check(!smallSetup.length, `陪练设置控件小于 44×44px：${JSON.stringify(smallSetup)}`);
  await page.click('#practice-start');
  await page.waitForSelector('#practice-game:not([hidden])');
  await mouseDrag('#practice-board [data-square="e2"]', '#practice-board [data-square="e4"]');
  const turnStarted = Date.now();
  await page.waitForFunction(
    () => {
      const saved = JSON.parse(localStorage.getItem('chess-kids-game-v1') || 'null');
      return saved?.moves?.length >= 2;
    },
    { timeout: 20000 },
  );
  await page.waitForFunction(() => document.querySelector('#practice-status').textContent.includes('轮到你'), {
    timeout: 20000,
  });
  console.log(`陪练引擎首个回合等待：${Date.now() - turnStarted}ms（含 Worker 启动与搜索）`);
  const engineMoved = await page.evaluate(() =>
    [...document.querySelectorAll('#practice-board [data-square]')]
      .filter((element) => element.querySelector('.black-piece'))
      .some((element) => !/[78]$/.test(element.dataset.square)),
  );
  check(engineMoved, '电脑没有给出合法回应');
  check(await page.$eval('#practice-retry', (element) => element.hidden), '引擎失败提示意外出现');
  const whiteHighlight = await lastMoveHighlight();
  check(
    whiteHighlight.marked.length === 2 &&
      whiteHighlight.marked.includes(whiteHighlight.from) &&
      whiteHighlight.marked.includes(whiteHighlight.to),
    `电脑最后一步没有在棋盘上标出：${JSON.stringify(whiteHighlight)}`,
  );
  const practiceMessage = await page.$eval('#practice-message', (element) => element.textContent);
  check(practiceMessage.includes('慢悠悠小驹走了：'), `电脑走棋后没有用对手名字播报这一步：${practiceMessage}`);
  const whiteFirstSquare = await page.$eval('#practice-board [data-square]', (element) => element.dataset.square);
  check(whiteFirstSquare === 'a8', `执白时棋盘视角不正确（首格 ${whiteFirstSquare}）`);
  const practiceCompanion = await page.evaluate(() => ({
    line: document.querySelector('#practice-companion-line').textContent.trim(),
    src: document.querySelector('#practice-companion-face').getAttribute('src') || '',
  }));
  check(practiceCompanion.line.length > 0, '陪练页没有显示小兵台词');
  check(
    /^assets\/companion\/[a-z]+\.webp$/.test(practiceCompanion.src),
    `陪练角色图路径不正确：${practiceCompanion.src}`,
  );
  const speakVisible = await page.$eval('#practice-speak', (element) => !element.hidden);
  check(speakVisible, '陪练页没有显示朗读按钮');
  const smallGamePanel = await targetAudit(page);
  check(!smallGamePanel.length, `对局面板控件小于 44×44px：${JSON.stringify(smallGamePanel)}`);
  check(Boolean(yourTurnFile), '清单里缺少「轮到你走棋。」配音');
  await page.evaluate(() => {
    window.__audioPlays.length = 0;
  });
  await page.click('#practice-speak');
  await page.waitForFunction(
    (file) => window.__audioPlays.some((src) => src.endsWith('/' + file) || src.endsWith(file)),
    { timeout: 10000 },
    yourTurnFile,
  );
  const speechCallsSoFar = await page.evaluate(() => window.__speechSynthCalls);
  check(speechCallsSoFar === 0, `主站仍调用了 speechSynthesis（${speechCallsSoFar} 次）`);
  const practiceSvgAudit = await page.evaluate(() => ({
    svgPieces: document.querySelectorAll('#practice-board .piece svg.piece-svg').length,
    unicodePieces: /[\u2654-\u265F]/.test(document.querySelector('#practice-board')?.textContent || ''),
  }));
  check(
    practiceSvgAudit.svgPieces === 32 && !practiceSvgAudit.unicodePieces,
    `陪练棋盘应渲染 32 枚 SVG 棋子：${JSON.stringify(practiceSvgAudit)}`,
  );
  await page.screenshot({ path: join(shots, 'practice-1024.png'), fullPage: true });

  await page.setViewport({ width: 390, height: 844 });
  await page.evaluate(() => window.scrollTo(0, 0));
  await page.screenshot({ path: join(shots, 'practice-phone.png'), fullPage: true });
  const overflowPractice = await page.evaluate(
    () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
  );
  check(overflowPractice <= 1, `陪练页在手机视口横向溢出 ${overflowPractice}px`);

  await page.click('#practice-end');
  await page.waitForSelector('#practice-review:not([hidden])');
  const reviewText = await page.$eval('#practice-review', (element) => element.textContent);
  check(reviewText.length > 0, '结束练习后没有回顾内容');
  const practiceEvents = await page.evaluate(() => {
    const stored = JSON.parse(localStorage.getItem('chess-kids-events-v1') || 'null');
    const events = stored?.events || [];
    return {
      starts: events.filter((event) => event.kind === 'practice-start'),
      ends: events.filter((event) => event.kind === 'practice-end'),
    };
  });
  check(
    practiceEvents.starts.length >= 1 &&
      practiceEvents.starts.at(-1).side === 'w' &&
      practiceEvents.starts.at(-1).assistance === 'learn' &&
      practiceEvents.starts.at(-1).level === 1,
    `开始陪练没有记录执棋方与辅助档位：${JSON.stringify(practiceEvents.starts)}`,
  );
  check(
    practiceEvents.ends.length === 1 &&
      practiceEvents.ends[0].winner === null &&
      practiceEvents.ends[0].reason === 'early' &&
      Number.isInteger(practiceEvents.ends[0].plies),
    `提前结束练习没有记录事实事件：${JSON.stringify(practiceEvents.ends)}`,
  );
  await page.evaluate(() => window.scrollTo(0, 0));
  await page.screenshot({ path: join(shots, 'practice-review.png'), fullPage: true });

  // After a refresh the setup screen shows the last result; growth lists the game.
  await page.reload({ waitUntil: 'networkidle0' });
  await page.waitForSelector('#practice-setup:not([hidden])');
  const lastReview = await page.$eval('#practice-last', (element) => ({
    visible: !element.hidden,
    text: element.textContent.trim(),
  }));
  check(lastReview.visible && lastReview.text.length > 0, '刷新后设置页没有上一局回顾');
  await page.goto(base + '/#growth?tab=progress', { waitUntil: 'networkidle0' });
  const practiceEndsAfterReload = await page.evaluate(() => {
    const stored = JSON.parse(localStorage.getItem('chess-kids-events-v1') || 'null');
    return (stored?.events || []).filter((event) => event.kind === 'practice-end').length;
  });
  check(practiceEndsAfterReload === 1, `刷新后不应重复记录练习结束事件（${practiceEndsAfterReload} 条）`);
  const recent = await page.evaluate(() => {
    const list = document.querySelector('#practice-history');
    return { visible: !list.hidden, count: list.querySelectorAll('li').length };
  });
  check(recent.visible && recent.count > 0, '成长页没有最近对局');
  await page.screenshot({ path: join(shots, 'growth-history.png'), fullPage: true });

  // After practice and the due independent check, all three daily tasks are lit.
  await page.goto(base + '/', { waitUntil: 'networkidle0' });
  const completedTasks = await page.evaluate(() => {
    const rows = [...document.querySelectorAll('#daily-tasks-list .daily-task')];
    return {
      done: rows.map((row) => row.dataset.done),
      links: rows.filter((row) => row.querySelector('a')).length,
      celebrate: !document.querySelector('#daily-tasks-celebrate').hidden,
      celebrateText: document.querySelector('#daily-tasks-celebrate').textContent.trim(),
    };
  });
  check(
    completedTasks.done.length === 3 &&
      completedTasks.done.every((value) => value === 'true') &&
      completedTasks.links === 0 &&
      completedTasks.celebrate &&
      completedTasks.celebrateText.length > 0,
    `完成三个任务后卡片没有全部点亮并庆祝：${JSON.stringify(completedTasks)}`,
  );
  await page.screenshot({ path: join(shots, 'home-daily-tasks-complete.png'), fullPage: true });
  await page.setViewport({ width: 320, height: 720 });
  const completedHomeOverflow = await page.evaluate(
    () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
  );
  check(completedHomeOverflow <= 1, `全部完成的任务卡片在 320px 横向溢出 ${completedHomeOverflow}px`);
  await page.screenshot({ path: join(shots, 'home-daily-tasks-complete-320.png'), fullPage: true });

  // Touch drag at phone width must move once, then survive a refresh.
  await page.setViewport({ width: 390, height: 844 });
  await page.goto(base + '/#practice', { waitUntil: 'networkidle0' });
  await page.waitForSelector('#practice-setup:not([hidden])');
  await page.click('#practice-start');
  await page.waitForSelector('#practice-game:not([hidden])');
  await touchDrag('#practice-board [data-square="d2"]', '#practice-board [data-square="d4"]');
  await page.waitForFunction(
    () => {
      const saved = JSON.parse(localStorage.getItem('chess-kids-game-v1') || 'null');
      return saved?.moves?.length >= 2;
    },
    { timeout: 20000 },
  );
  const touchMoves = await page.evaluate(() => {
    const saved = JSON.parse(localStorage.getItem('chess-kids-game-v1') || 'null');
    return saved?.moves?.filter((move) => move.from === 'd2' && move.to === 'd4').length || 0;
  });
  check(touchMoves === 1, `触屏拖拽没有恰好走一步 d2-d4（记录 ${touchMoves} 次）`);
  const overflowTouch = await page.evaluate(
    () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
  );
  check(overflowTouch <= 1, `触屏拖拽后手机视口横向溢出 ${overflowTouch}px`);
  await page.reload({ waitUntil: 'networkidle0' });
  await page.waitForSelector('#practice-game:not([hidden])');
  const restored = await page.evaluate(
    () => document.querySelector('#practice-board [data-square="d4"] .piece')?.className || '',
  );
  check(restored.includes('piece'), '刷新后没有恢复当前对局');

  // Playing as Black: return to the setup screen, choose Black, and let the engine open.
  await page.setViewport({ width: 1024, height: 768 });
  await page.goto(base + '/#practice', { waitUntil: 'networkidle0' });
  await page.click('#practice-change-setup');
  await page.waitForSelector('#practice-setup:not([hidden])');
  await page.click('input[name="practice-side"][value="b"]');
  await page.click('#practice-start');
  await page.waitForFunction(
    () => {
      const saved = JSON.parse(localStorage.getItem('chess-kids-game-v1') || 'null');
      return saved?.moves?.length >= 1;
    },
    { timeout: 20000 },
  );
  const blackView = await page.evaluate(() => {
    const topOf = (square) =>
      document.querySelector(`#practice-board [data-square="${square}"]`)?.getBoundingClientRect().top ?? -1;
    return {
      first: document.querySelector('#practice-board [data-square]')?.dataset.square,
      ownRankAtBottom: topOf('a8') > topOf('a1'),
      fileLabelOnOwnSide: Boolean(document.querySelector('#practice-board [data-square="h8"] .coord-file')),
    };
  });
  check(
    blackView.first === 'h1' && blackView.ownRankAtBottom && blackView.fileLabelOnOwnSide,
    `执黑时棋盘没有翻转成黑方视角：${JSON.stringify(blackView)}`,
  );
  const blackHighlight = await lastMoveHighlight();
  check(
    blackHighlight.marked.length === 2 &&
      blackHighlight.marked.includes(blackHighlight.from) &&
      blackHighlight.marked.includes(blackHighlight.to),
    `执黑时电脑开局走法没有标出：${JSON.stringify(blackHighlight)}`,
  );
  await page.click('#practice-board [data-square="d7"]');
  await page.click('#practice-board [data-square="d5"]');
  await page.waitForFunction(
    () => {
      const saved = JSON.parse(localStorage.getItem('chess-kids-game-v1') || 'null');
      return saved?.moves?.some((move) => move.from === 'd7' && move.to === 'd5');
    },
    { timeout: 5000 },
  );
  const blackMoved = await page.evaluate(() => {
    const saved = JSON.parse(localStorage.getItem('chess-kids-game-v1') || 'null');
    return Boolean(saved?.moves?.some((move) => move.from === 'd7' && move.to === 'd5'));
  });
  check(blackMoved, '执黑时玩家没有走出 d7-d5');
  await page.evaluate(() => window.scrollTo(0, 0));
  await page.screenshot({ path: join(shots, 'practice-black-view.png'), fullPage: true });

  // Engine-assisted review: a hanging queen should add one computer suggestion
  // after the rule review, and the suggestion should survive a refresh.
  await page.goto(base + '/#practice', { waitUntil: 'networkidle0' });
  await page.evaluate((moves) => {
    localStorage.setItem(
      'chess-kids-game-v1',
      JSON.stringify({
        version: 1,
        id: 'review-fixture',
        settings: { side: 'w', assistance: 'learn', level: 1 },
        moves,
      }),
    );
  }, REVIEW_MOVES);
  await page.reload({ waitUntil: 'networkidle0' });
  await page.waitForSelector('#practice-game:not([hidden])');
  await page.click('#practice-end');
  await page.waitForFunction(
    () => document.querySelector('#practice-analysis-status').textContent.includes('电脑正在回顾'),
    { timeout: 5000 },
  );
  await page.waitForFunction(() => document.querySelectorAll('#practice-analysis-list li').length > 0, {
    timeout: 15000,
  });
  const reviewAnalysis = await page.$eval('#practice-analysis', (element) => element.textContent);
  check(
    reviewAnalysis.includes('电脑建议') && reviewAnalysis.includes('明显失误'),
    `结束页没有显示电脑建议或明显失误标签：${reviewAnalysis}`,
  );
  check(reviewAnalysis.includes('h5-f7'), '电脑建议没有说明实际走法');
  const blunderBadge = await page.$eval('#practice-analysis-list li', (el) => el.dataset.grade || '');
  check(blunderBadge === 'blunder', `送后局面复盘标签应为 blunder（实际：${blunderBadge}）`);
  const savedAnalysis = await page.evaluate(() => {
    const history = JSON.parse(localStorage.getItem('chess-kids-practice-history-v1') || 'null');
    return history?.games?.[0]?.analysis?.length || 0;
  });
  check(savedAnalysis === 1, `对局历史没有保存分析结果（${savedAnalysis}）`);
  await page.screenshot({ path: join(shots, 'practice-analysis.png'), fullPage: true });

  await page.reload({ waitUntil: 'networkidle0' });
  await page.waitForSelector('#practice-setup:not([hidden])');
  const lastAnalysis = await page.$eval('#practice-last-analysis', (element) => !element.hidden);
  check(lastAnalysis, '刷新后上一局回顾没有恢复电脑建议');

  // A game with a real highlight shows it on the result screen and stores it.
  await page.goto(base + '/#practice', { waitUntil: 'networkidle0' });
  await page.evaluate((moves) => {
    localStorage.setItem(
      'chess-kids-game-v1',
      JSON.stringify({
        version: 1,
        id: 'highlight-fixture',
        settings: { side: 'w', assistance: 'learn', level: 1 },
        moves,
      }),
    );
  }, HIGHLIGHT_MOVES);
  await page.reload({ waitUntil: 'networkidle0' });
  await page.waitForSelector('#practice-game:not([hidden])');
  await page.click('#practice-end');
  await page.waitForFunction(() => !document.querySelector('#practice-highlights').hidden, {
    timeout: 5000,
  });
  const highlightsText = await page.$eval('#practice-highlights', (element) => element.textContent);
  check(highlightsText.includes('没有人保护的棋子'), `结束页没有显示本局亮点：${highlightsText}`);
  const storedHighlights = await page.evaluate(() => {
    const history = JSON.parse(localStorage.getItem('chess-kids-practice-history-v1') || 'null');
    return history?.games?.[0]?.highlights;
  });
  check(
    Array.isArray(storedHighlights) && storedHighlights[0]?.kind === 'won-piece' && storedHighlights[0]?.count === 1,
    `对局历史没有保存亮点：${JSON.stringify(storedHighlights)}`,
  );
  await page.screenshot({ path: join(shots, 'practice-highlights.png'), fullPage: true });

  // Stockfish: other pages do not load it; medium practice moves with it, and
  // review suggestions still come from Stockfish.
  contextS = await browser.createBrowserContext();
  const pageS = await contextS.newPage();
  pageS.on('dialog', (dialog) => dialog.accept());
  pageS.on('pageerror', (error) => errors.push(`S pageerror: ${error.message}`));
  pageS.on('console', (message) => {
    if (message.type() === 'error') errors.push(`S console: ${message.text()} @ ${message.location()?.url || '?'}`);
  });
  const stockfishRequests = [];
  pageS.on('request', (request) => {
    if (request.url().includes('/node_modules/stockfish/')) stockfishRequests.push(request.url());
  });
  await pageS.setViewport({ width: 1024, height: 768 });
  await pageS.goto(base + '/', { waitUntil: 'networkidle0' });
  const aboutLicense = await pageS.evaluate(() => {
    const details = document.querySelector('#about-license');
    details.open = true;
    return {
      title: document.querySelector('#about-title').textContent.trim(),
      text: details.textContent,
      links: [...details.querySelectorAll('a')].map((link) => link.getAttribute('href') || ''),
    };
  });
  check(
    aboutLicense.title.includes('关于与许可') &&
      aboutLicense.text.includes('Stockfish 19.0.0') &&
      aboutLicense.text.includes('GPL-3') &&
      aboutLicense.text.includes('MIT'),
    `关于与许可缺少许可证说明：${aboutLicense.text}`,
  );
  check(
    aboutLicense.links.some((href) => href.includes('official-stockfish/Stockfish')) &&
      aboutLicense.links.some((href) => href.includes('stockfish.js')) &&
      aboutLicense.links.some((href) => href.endsWith('node_modules/stockfish/Copying.txt')),
    `关于与许可缺少源码或许可证链接：${aboutLicense.links.join(', ')}`,
  );
  await pageS.goto(base + '/?lesson=rook-vertical', { waitUntil: 'networkidle0' });
  check(!stockfishRequests.length, `首页和课程页不应加载 Stockfish：${stockfishRequests.join(', ')}`);
  await pageS.goto(base + '/#practice', { waitUntil: 'networkidle0' });
  await pageS.waitForSelector('#practice-start');
  for (let waited = 0; waited < 10000; waited += 100) {
    if (
      stockfishRequests.some((url) => url.includes('stockfish-19-lite-single.js')) &&
      stockfishRequests.some((url) => url.includes('stockfish-19-lite-single.wasm'))
    ) {
      break;
    }
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  check(
    stockfishRequests.some((url) => url.includes('stockfish-19-lite-single.js')),
    `陪练页没有加载 Stockfish 脚本：${stockfishRequests.join(', ')}`,
  );
  check(
    stockfishRequests.some((url) => url.includes('stockfish-19-lite-single.wasm')),
    `陪练页没有加载 Stockfish WASM：${stockfishRequests.join(', ')}`,
  );
  await pageS.click('input[name="practice-combo"][value="try"]');
  await pageS.click('#practice-start');
  await pageS.waitForSelector('#practice-game:not([hidden])');
  await pageS.click('#practice-board [data-square="e2"]');
  await pageS.click('#practice-board [data-square="e4"]');
  await pageS.waitForFunction(
    () => {
      const saved = JSON.parse(localStorage.getItem('chess-kids-game-v1') || 'null');
      return saved?.moves?.length >= 2;
    },
    { timeout: 20000 },
  );
  const stockfishMove = await pageS.evaluate(() => {
    const saved = JSON.parse(localStorage.getItem('chess-kids-game-v1') || 'null');
    return saved?.moves?.[1] || null;
  });
  check(
    stockfishMove && !(stockfishMove.from === 'e2' && stockfishMove.to === 'e4'),
    `Stockfish 陪练没有给出电脑回应：${JSON.stringify(stockfishMove)}`,
  );
  check(await pageS.$eval('#practice-retry', (element) => element.hidden), 'Stockfish 走子失败提示意外出现');
  await pageS.screenshot({ path: join(shots, 'practice-stockfish.png'), fullPage: true });

  await pageS.evaluate((moves) => {
    localStorage.setItem(
      'chess-kids-game-v1',
      JSON.stringify({
        version: 1,
        id: 'stockfish-review-fixture',
        settings: { side: 'w', assistance: 'learn', level: 1 },
        moves,
      }),
    );
  }, REVIEW_MOVES);
  await pageS.reload({ waitUntil: 'networkidle0' });
  await pageS.waitForSelector('#practice-game:not([hidden])');
  await pageS.click('#practice-end');
  await pageS.waitForFunction(() => document.querySelectorAll('#practice-analysis-list li').length > 0, {
    timeout: 15000,
  });
  const stockfishReview = await pageS.$eval('#practice-analysis', (element) => element.textContent);
  check(
    stockfishReview.includes('电脑建议') && stockfishReview.includes('h5-f7'),
    `Stockfish 复盘没有给出电脑建议：${stockfishReview}`,
  );

  // Engine files unavailable: medium practice still continues with the local
  // fallback engine, and review keeps only rule facts without an error prompt.
  contextD = await browser.createBrowserContext();
  const pageD = await contextD.newPage();
  pageD.on('dialog', (dialog) => dialog.accept());
  pageD.on('pageerror', (error) => errors.push(`D pageerror: ${error.message}`));
  pageD.on('console', (message) => {
    if (message.type() !== 'error') return;
    const text = message.text();
    if (text.includes('stockfish-19-lite-single') || text.includes('ERR_FAILED')) return;
    errors.push(`D console: ${text} @ ${message.location()?.url || '?'}`);
  });
  await pageD.setBypassServiceWorker(true);
  await pageD.setRequestInterception(true);
  pageD.on('request', (request) => {
    if (request.url().includes('/node_modules/stockfish/')) request.abort();
    else request.continue();
  });
  await pageD.setViewport({ width: 1024, height: 768 });
  await pageD.goto(base + '/#practice', { waitUntil: 'networkidle0' });
  await pageD.click('input[name="practice-combo"][value="try"]');
  await pageD.click('#practice-start');
  await pageD.waitForSelector('#practice-game:not([hidden])');
  await pageD.click('#practice-board [data-square="e2"]');
  await pageD.click('#practice-board [data-square="e4"]');
  await pageD.waitForFunction(
    () => {
      const saved = JSON.parse(localStorage.getItem('chess-kids-game-v1') || 'null');
      return saved?.moves?.length >= 2;
    },
    { timeout: 20000 },
  );
  const fallbackMove = await pageD.evaluate(() => {
    const saved = JSON.parse(localStorage.getItem('chess-kids-game-v1') || 'null');
    return saved?.moves?.[1] || null;
  });
  check(
    fallbackMove && !(fallbackMove.from === 'e2' && fallbackMove.to === 'e4'),
    `Stockfish 不可用时对局没有继续：${JSON.stringify(fallbackMove)}`,
  );
  check(await pageD.$eval('#practice-retry', (element) => element.hidden), '引擎文件不可用时不应出现失败提示');
  await pageD.screenshot({ path: join(shots, 'practice-engine-unavailable.png'), fullPage: true });

  await pageD.evaluate((moves) => {
    localStorage.setItem(
      'chess-kids-game-v1',
      JSON.stringify({
        version: 1,
        id: 'unavailable-review-fixture',
        settings: { side: 'w', assistance: 'learn', level: 1 },
        moves,
      }),
    );
  }, REVIEW_MOVES);
  await pageD.reload({ waitUntil: 'networkidle0' });
  await pageD.waitForSelector('#practice-game:not([hidden])');
  await pageD.click('#practice-end');
  await pageD.waitForSelector('#practice-review:not([hidden])');
  await new Promise((resolve) => setTimeout(resolve, 300));
  const fallbackD = await pageD.evaluate(() => ({
    review: document.querySelector('#practice-review').textContent,
    panelHidden: document.querySelector('#practice-analysis').hidden,
    items: document.querySelectorAll('#practice-analysis-list li').length,
  }));
  check(fallbackD.review.includes('本局回顾'), 'Stockfish 不可用时没有保留规则回顾');
  check(fallbackD.panelHidden && fallbackD.items === 0, 'Stockfish 不可用时不应显示电脑建议');

  // Worker failure degrades to the rule review without a page error.
  contextC = await browser.createBrowserContext();
  const pageC = await contextC.newPage();
  pageC.on('dialog', (dialog) => dialog.accept());
  pageC.on('pageerror', (error) => errors.push(`C pageerror: ${error.message}`));
  pageC.on('console', (message) => {
    if (message.type() === 'error') errors.push(`C console: ${message.text()} @ ${message.location()?.url || '?'}`);
  });
  await pageC.evaluateOnNewDocument(() => {
    window.Worker = class {
      constructor() {
        throw new Error('worker disabled for review test');
      }
    };
  });
  await pageC.setViewport({ width: 1024, height: 768 });
  await pageC.goto(base + '/#practice', { waitUntil: 'networkidle0' });
  await pageC.evaluate((moves) => {
    localStorage.setItem(
      'chess-kids-game-v1',
      JSON.stringify({
        version: 1,
        id: 'review-failure',
        settings: { side: 'w', assistance: 'learn', level: 1 },
        moves,
      }),
    );
  }, REVIEW_MOVES);
  await pageC.reload({ waitUntil: 'networkidle0' });
  await pageC.waitForSelector('#practice-game:not([hidden])');
  await pageC.click('#practice-end');
  await pageC.waitForSelector('#practice-review:not([hidden])');
  await new Promise((resolve) => setTimeout(resolve, 300));
  const fallbackReview = await pageC.$eval('#practice-review', (element) => element.textContent);
  check(fallbackReview.includes('本局回顾'), '分析失败时没有保留规则回顾');
  check(
    (await pageC.$$eval('#practice-analysis-list li', (items) => items.length)) === 0,
    '分析失败时不应显示电脑建议',
  );

  // Interactive targets must keep a 44×44 clickable area on every audited page.
  await page.goto(base + '/?lesson=castle-intro', { waitUntil: 'networkidle0' });
  const small = await targetAudit(page);
  check(!small.length, `可点击控件小于 44×44px：${JSON.stringify(small)}`);

  // Online: two isolated browser contexts create and join, move, restart, leave.
  contextB = await browser.createBrowserContext();
  const pageB = await contextB.newPage();
  pageB.on('dialog', (dialog) => dialog.accept());
  pageB.on('pageerror', (error) => errors.push(`B pageerror: ${error.message}`));
  pageB.on('console', (message) => {
    if (message.type() === 'error') errors.push(`B console: ${message.text()}`);
  });
  await page.setViewport({ width: 1024, height: 768 });
  await pageB.setViewport({ width: 1024, height: 768 });
  await page.goto(base + '/#online', { waitUntil: 'networkidle0' });
  await page.$eval(
    '#online-server',
    (element, value) => {
      element.value = value;
      element.dispatchEvent(new Event('input', { bubbles: true }));
    },
    relayUrl,
  );
  await page.setViewport({ width: 390, height: 844 });
  await page.evaluate(() => window.scrollTo(0, 0));
  await page.screenshot({ path: join(shots, 'online-setup-phone.png'), fullPage: true });
  const overflowSetup = await page.evaluate(
    () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
  );
  check(overflowSetup <= 1, `联机设置页在手机视口横向溢出 ${overflowSetup}px`);
  const smallOnlinePhone = await targetAudit(page);
  check(!smallOnlinePhone.length, `联机页手机控件小于 44×44px：${JSON.stringify(smallOnlinePhone)}`);
  await page.setViewport({ width: 1024, height: 768 });
  await page.click('#online-create');
  await page.waitForSelector('#online-waiting:not([hidden])', { timeout: 10000 });
  const room = await page.$eval('#online-room-code', (element) => element.textContent.trim());
  check(/^[A-HJ-NP-Z2-9]{6}$/.test(room), `房间码格式不正确：${room}`);
  const qrOk = await page.evaluate(() => Boolean(document.querySelector('#online-qr svg.online-qr-svg path')));
  check(qrOk, '联机等待页应渲染可扫码的 SVG 二维码');
  await page.setViewport({ width: 390, height: 844 });
  await page.evaluate(() => window.scrollTo(0, 0));
  await page.screenshot({ path: join(shots, 'online-waiting-phone.png'), fullPage: true });
  const overflowWaiting = await page.evaluate(
    () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
  );
  check(overflowWaiting <= 1, `联机等待页在手机视口横向溢出 ${overflowWaiting}px`);
  await page.setViewport({ width: 1024, height: 768 });

  // Verify invite link with server param auto-fills both room and server cleanly.
  await pageB.goto(`${base}/#online?room=${room}&mode=family&server=${encodeURIComponent(relayUrl)}`, {
    waitUntil: 'networkidle0',
  });
  const invitePrefill = await pageB.evaluate(() => ({
    room: document.querySelector('#online-room')?.value,
    server: document.querySelector('#online-server')?.value,
    notice: document.querySelector('#online-room-notice')?.textContent?.trim(),
  }));
  check(
    invitePrefill.room === room && invitePrefill.server === relayUrl && invitePrefill.notice.includes(room),
    `邀请链接应同时预填房间码与转发地址：${JSON.stringify(invitePrefill)}`,
  );

  // Also verify pasting noisy text with prefix & hyphen extracts the 6-char room code and Enter submits.
  await pageB.$eval(
    '#online-room',
    (element, value) => {
      element.value = value;
      element.dispatchEvent(new Event('input', { bubbles: true }));
    },
    `房间码：${room.slice(0, 3)}-${room.slice(3)}`,
  );
  const cleanedRoom = await pageB.$eval('#online-room', (element) => element.value);
  check(cleanedRoom === room, `粘贴带前缀和横杠的房间码应自动清洗为 ${room}，实际：${cleanedRoom}`);
  await pageB.focus('#online-room');
  await pageB.keyboard.press('Enter');
  await page.waitForSelector('#online-game:not([hidden])', { timeout: 10000 });
  await pageB.waitForSelector('#online-game:not([hidden])', { timeout: 10000 });
  const firstSquareB = await pageB.$eval('#online-board [data-square]', (element) => element.dataset.square);
  check(firstSquareB === 'h1', `黑方棋盘没有翻转（首格 ${firstSquareB}）`);

  const markedOnlineSquares = async (target) =>
    target.evaluate(() =>
      [...document.querySelectorAll('#online-board .square.last-move')]
        .map((element) => element.dataset.square)
        .sort()
        .join(' '),
    );

  // Test friendly 1-ply undo request & acceptance before continuing.
  await page.click('#online-board [data-square="e2"]');
  await page.click('#online-board [data-square="e4"]');
  await pageB.waitForFunction(() => document.querySelector('#online-board [data-square="e4"] .piece'), {
    timeout: 5000,
  });
  await page.waitForSelector('#online-undo:not([hidden])', { timeout: 5000 });
  await page.click('#online-undo');
  await pageB.waitForSelector('#online-undo-request:not([hidden])', { timeout: 5000 });
  await pageB.click('#online-accept-undo');
  await page.waitForFunction(() => !document.querySelector('#online-board [data-square="e4"] .piece'), {
    timeout: 5000,
  });

  // Test accidental top-nav click protection: cancelling confirm keeps match open.
  pageDialogAction = 'dismiss';
  await page.click('.main-nav a[data-nav="home"]');
  const stayedOnline = await page.evaluate(
    () => !document.querySelector('#online-game')?.hidden && location.hash.startsWith('#online'),
  );
  check(stayedOnline, '对局中误触顶栏并点取消时，应停留在联机棋盘且不中断对局');

  await page.click('#online-board [data-square="e2"]');
  await page.click('#online-board [data-square="e4"]');
  await pageB.waitForFunction(() => document.querySelector('#online-board [data-square="e4"] .piece'), {
    timeout: 5000,
  });
  check((await markedOnlineSquares(pageB)) === 'e2 e4', '对手走棋没有在黑方棋盘上标出最后一步');
  check((await markedOnlineSquares(page)) === '', '白方棋盘把自己刚走的棋也标成了对手最后一步');
  await pageB.click('#online-board [data-square="e7"]');
  await pageB.click('#online-board [data-square="e5"]');
  await page.waitForFunction(() => document.querySelector('#online-board [data-square="e5"] .black-piece'), {
    timeout: 5000,
  });
  check((await markedOnlineSquares(page)) === 'e5 e7', '白方棋盘没有标出对手的最后一步');
  check((await markedOnlineSquares(pageB)) === 'e2 e4', '黑方棋盘在等待回应时丢掉了对手的最后一步');
  await pageB.screenshot({ path: join(shots, 'online-last-move.png'), fullPage: true });

  await page.click('#online-restart');
  await pageB.waitForSelector('#online-restart-request:not([hidden])', { timeout: 5000 });
  await pageB.click('#online-accept-restart');
  await page.waitForFunction(() => !document.querySelector('#online-board [data-square="e4"] .piece'), {
    timeout: 5000,
  });
  await pageB.waitForFunction(() => !document.querySelector('#online-board [data-square="e5"] .piece'), {
    timeout: 5000,
  });

  // Threefold repetition: White claims while Black is not the side to move.
  const repetition = [
    [page, 'g1', 'f3', pageB],
    [pageB, 'g8', 'f6', page],
    [page, 'f3', 'g1', pageB],
    [pageB, 'f6', 'g8', page],
    [page, 'g1', 'f3', pageB],
    [pageB, 'g8', 'f6', page],
    [page, 'f3', 'g1', pageB],
    [pageB, 'f6', 'g8', page],
  ];
  for (const [actor, from, to, observer] of repetition) {
    await actor.click(`#online-board [data-square="${from}"]`);
    await actor.click(`#online-board [data-square="${to}"]`);
    await observer.waitForFunction(() => document.querySelector('#online-status').textContent.includes('轮到你'), {
      timeout: 5000,
    });
  }
  await page.waitForSelector('#online-claim:not([hidden])');
  await page.click('#online-claim');
  for (const player of [page, pageB]) {
    await player.waitForFunction(() => document.querySelector('#online-status').textContent.includes('和棋'), {
      timeout: 5000,
    });
  }
  await page.waitForSelector('#online-review:not([hidden])', { timeout: 5000 });
  await page.waitForSelector('#online-rematch:not([hidden])', { timeout: 5000 });

  const onlineSvgAudit = await page.evaluate(() => ({
    svgPieces: document.querySelectorAll('#online-board .piece svg.piece-svg').length,
    unicodePieces: /[\u2654-\u265F]/.test(document.querySelector('#online-board')?.textContent || ''),
  }));
  check(
    onlineSvgAudit.svgPieces === 32 && !onlineSvgAudit.unicodePieces,
    `联机棋盘应渲染 32 枚 SVG 棋子：${JSON.stringify(onlineSvgAudit)}`,
  );
  await page.screenshot({ path: join(shots, 'online-1024.png'), fullPage: true });

  await page.setViewport({ width: 390, height: 844 });
  await page.evaluate(() => window.scrollTo(0, 0));
  await page.screenshot({ path: join(shots, 'online-phone.png'), fullPage: true });
  const overflowOnline = await page.evaluate(
    () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
  );
  check(overflowOnline <= 1, `联机页在手机视口横向溢出 ${overflowOnline}px`);
  await page.setViewport({ width: 1024, height: 768 });

  // Test swap-color rematch, reload session recovery within grace, and mutual draw offer.
  await page.click('#online-rematch');
  await pageB.waitForSelector('#online-restart-request:not([hidden])', { timeout: 5000 });
  await pageB.click('#online-accept-restart');
  await page.waitForFunction(() => document.querySelector('#online-board [data-square]')?.dataset.square === 'h1', {
    timeout: 5000,
  });
  await pageB.waitForFunction(() => document.querySelector('#online-board [data-square]')?.dataset.square === 'a8', {
    timeout: 5000,
  });
  // Former Black (pageB) is now White and moves first.
  await pageB.click('#online-board [data-square="d2"]');
  await pageB.click('#online-board [data-square="d4"]');
  await page.waitForFunction(() => document.querySelector('#online-board [data-square="d4"] .piece'), {
    timeout: 5000,
  });

  // Simulate tab reload on page (Black): auto-restores session & reconnects within grace window.
  await page.reload({ waitUntil: 'networkidle0' });
  await page.waitForSelector('#online-game:not([hidden])', { timeout: 10000 });
  await page.waitForFunction(
    () =>
      Boolean(document.querySelector('#online-board [data-square="d4"] .piece')) &&
      document.querySelector('#online-meta')?.textContent?.includes('已连接'),
    { timeout: 10000 },
  );
  await pageB.waitForFunction(() => document.querySelector('#online-meta')?.textContent?.includes('已连接'), {
    timeout: 10000,
  });

  // Mutual draw offer ends rematch cleanly.
  await pageB.click('#online-offer-draw');
  await page.waitForSelector('#online-draw-request:not([hidden])', { timeout: 5000 });
  await page.click('#online-accept-draw');
  for (const player of [page, pageB]) {
    await player.waitForFunction(() => document.querySelector('#online-status').textContent.includes('和棋'), {
      timeout: 5000,
    });
  }

  await pageB.click('#online-leave');
  await page.waitForFunction(() => document.querySelector('#online-status').textContent.includes('对方已离开'), {
    timeout: 5000,
  });
  await page.waitForSelector('#online-back-lobby:not([hidden])', { timeout: 5000 });
  await page.click('#online-back-lobby');
  await page.waitForSelector('#online-setup:not([hidden])', { timeout: 5000 });

  // Rules animation narration: unlock, pause/switch sync, toggle persistence, silent fallback.
  contextV = await browser.createBrowserContext();
  const pageV = await contextV.newPage();
  let allowAudioFailures = false;
  pageV.on('pageerror', (error) => errors.push(`V pageerror: ${error.message}`));
  pageV.on('console', (message) => {
    const url = message.location()?.url || '';
    if (message.type() === 'error' && !(allowAudioFailures && url.includes('.m4a')))
      errors.push(`V console: ${message.text()} @ ${url || '?'}`);
  });
  await pageV.evaluateOnNewDocument(() => {
    window.__audios = [];
    const RealAudio = window.Audio;
    window.Audio = class extends RealAudio {
      constructor(src) {
        super(src);
        window.__audios.push(this);
      }
    };
  });
  await pageV.setViewport({ width: 1024, height: 768 });
  await pageV.goto(base + '/rules-animation.html', { waitUntil: 'networkidle0' });
  check(
    (await pageV.$eval('#voice', (element) => element.getAttribute('aria-pressed'))) === 'true',
    '规则动画配音开关默认应开启',
  );
  check(
    await pageV.$eval('#voice-hint', (element) => element.classList.contains('show')),
    '未交互前应显示开启配音提示',
  );
  // 等到第一条讲义已在未解锁状态下被跳过，再首次点击：应立即补读当前段落。
  await new Promise((resolve) => setTimeout(resolve, 3500));
  await pageV.click('#board');
  await pageV.waitForFunction(() => window.__audios.some((audio) => !audio.paused), { timeout: 1000 });
  check(await pageV.$eval('#voice-hint', (element) => !element.classList.contains('show')), '解锁后应隐藏开启配音提示');
  await pageV.click('#play');
  check(await pageV.evaluate(() => window.__audios.every((audio) => audio.paused)), '暂停时配音应同步暂停');
  await pageV.click('#play');
  await pageV.waitForFunction(() => window.__audios.some((audio) => !audio.paused), { timeout: 5000 });
  await pageV.click('#next');
  check(await pageV.evaluate(() => window.__audios.every((audio) => audio.paused)), '切课后旧配音应立即停止');
  await pageV.waitForFunction(() => window.__audios.some((audio) => !audio.paused && audio.src.includes('l02-')), {
    timeout: 15000,
  });
  await pageV.screenshot({ path: join(shots, 'rules-animation-1024.png'), fullPage: true });
  await pageV.click('#voice');
  check(
    (await pageV.$eval('#voice', (element) => element.getAttribute('aria-pressed'))) === 'false',
    '配音开关关闭后 aria-pressed 应为 false',
  );
  check(await pageV.evaluate(() => window.__audios.every((audio) => audio.paused)), '关闭配音后应立即停止发声');
  await pageV.reload({ waitUntil: 'networkidle0' });
  check(
    (await pageV.$eval('#voice', (element) => element.getAttribute('aria-pressed'))) === 'false',
    '配音偏好应在刷新后保持关闭',
  );
  await pageV.waitForFunction(() => document.querySelectorAll('#points li.done').length > 0, { timeout: 15000 });
  await pageV.click('#voice');
  allowAudioFailures = true;
  await pageV.setBypassServiceWorker(true);
  await pageV.setRequestInterception(true);
  pageV.on('request', (request) => {
    if (request.url().endsWith('.m4a')) request.abort();
    else request.continue();
  });
  await pageV.reload({ waitUntil: 'networkidle0' });
  await pageV.click('#board');
  await pageV.waitForFunction(() => document.querySelectorAll('#points li.done').length > 0, { timeout: 15000 });
  await pageV.setViewport({ width: 390, height: 844 });
  await pageV.evaluate(() => window.scrollTo(0, 0));
  await pageV.screenshot({ path: join(shots, 'rules-animation-phone.png'), fullPage: true });
  const overflowRules = await pageV.evaluate(
    () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
  );
  check(overflowRules <= 1, `规则动画页在手机视口横向溢出 ${overflowRules}px`);

  // Profiles: local little-player profiles, switching, management, backup/import
  // and delete, plus occupied-page gate and temporary-practice fallback.
  contextP = await browser.createBrowserContext();
  const pageP = await contextP.newPage();
  pageP.on('pageerror', (error) => errors.push(`profile pageerror: ${error.message}`));
  pageP.on('console', (message) => {
    if (message.type() === 'error')
      errors.push(`profile console: ${message.text()} @ ${message.location()?.url || '?'}`);
  });
  await pageP.setViewport({ width: 1024, height: 768 });
  await pageP.goto(base + '/?lesson=rook-vertical', { waitUntil: 'networkidle0' });
  const profileBoot = await pageP.evaluate(() => ({
    chip: document.querySelector('#profile-chip-name')?.textContent.trim(),
    chipLabel: document.querySelector('#profile-chip')?.getAttribute('aria-label'),
    chipHeight: Math.round(document.querySelector('#profile-chip')?.getBoundingClientRect().height || 0),
    mastHeight: Math.round(document.querySelector('.masthead')?.getBoundingClientRect().height || 0),
    catalog: JSON.parse(localStorage.getItem('chess-kids-profiles-v1') || 'null'),
  }));
  check(profileBoot.chip === '小棋手', `首次进入应自动建立默认棋手小棋手：${profileBoot.chip}`);
  check(profileBoot.chipLabel?.includes('小棋手'), '顶栏棋手按钮缺少完整可访问名称');
  check(profileBoot.chipHeight >= 44, `顶栏棋手按钮热区不足 44px：${profileBoot.chipHeight}`);
  check(profileBoot.mastHeight <= 57, `1024px 顶栏高度被棋手入口撑高：${profileBoot.mastHeight}`);
  check(
    profileBoot.catalog?.profiles?.length === 1 && profileBoot.catalog.profiles[0].id === 'legacy',
    `首次启动应只有一份 legacy 默认档：${JSON.stringify(profileBoot.catalog)}`,
  );
  await pageP.click('#board [data-square="a1"]');
  await pageP.click('#board [data-square="a5"]');
  await pageP.waitForFunction(
    () => JSON.parse(localStorage.getItem('chess-kids-lesson-v1') || 'null')?.moves?.length === 1,
  );
  await pageP.goto(base + '/#growth?tab=settings', { waitUntil: 'networkidle0' });
  await pageP.click('#sound-toggle');
  check(
    await pageP.evaluate(() => JSON.parse(localStorage.getItem('chess-kids-feedback-v1') || 'null')?.sound === false),
    '默认档的声音设置没有按原键保存',
  );

  await pageP.goto(base + '/', { waitUntil: 'networkidle0' });
  await pageP.click('#profile-chip');
  const switchStart = await pageP.evaluate(() => {
    const dialog = document.querySelector('#profile-dialog');
    const item = document.querySelector('#profile-switch-list .profile-switch-item');
    return {
      open: dialog.open,
      role: document.querySelector('#profile-switch-list')?.getAttribute('role'),
      itemRole: item?.getAttribute('role'),
      checked: item?.getAttribute('aria-checked'),
      text: item?.textContent || '',
      focused: document.activeElement === item,
    };
  });
  check(
    switchStart.open && switchStart.role === 'radiogroup' && switchStart.itemRole === 'radio',
    '切换棋手弹窗应为单选组',
  );
  check(switchStart.checked === 'true' && switchStart.text.includes('当前'), '当前棋手应同时用文字与勾选标示');
  check(switchStart.focused, '打开切换弹窗后焦点应落在当前棋手');
  await pageP.keyboard.press('Escape');
  await pageP.waitForFunction(() => document.activeElement?.id === 'profile-chip');
  check(await pageP.$eval('#profile-dialog', (dialog) => !dialog.open), 'Esc 应关闭切换棋手弹窗');
  await pageP.keyboard.press('Enter');
  await pageP.waitForFunction(() => document.querySelector('#profile-dialog')?.open);
  await pageP.click('#profile-dialog-add');
  await pageP.waitForFunction(() => document.querySelector('#profile-editor-dialog')?.open);
  const editorStart = await pageP.$eval('#profile-editor-dialog', () => ({
    title: document.querySelector('#profile-editor-title').textContent,
    note: document.querySelector('#profile-editor-note').textContent,
    focus: document.activeElement?.id,
  }));
  check(editorStart.title === '添加棋手' && editorStart.note.includes('从第一关开始'), '添加棋手弹窗缺少说明');
  check(editorStart.focus === 'profile-name-input', '添加棋手弹窗没有聚焦昵称输入');
  await pageP.click('#profile-editor-save');
  check(
    (await pageP.$eval('#profile-editor-error', (node) => node.textContent.trim())).length > 0,
    '空昵称提交没有错误提示',
  );
  await pageP.type('#profile-name-input', '小林');
  await pageP.click('#profile-avatar-options input[value="knight"]');
  await pageP.click('#profile-editor-save');
  await pageP.waitForFunction(() => document.querySelector('#profile-chip-name')?.textContent === '小林', {
    timeout: 8000,
  });
  const afterAdd = await pageP.evaluate(() => {
    const catalog = JSON.parse(localStorage.getItem('chess-kids-profiles-v1'));
    const created = catalog.profiles.find((profile) => profile.name === '小林');
    return {
      catalog,
      created,
      legacyLesson: localStorage.getItem('chess-kids-lesson-v1'),
      legacyFeedback: localStorage.getItem('chess-kids-feedback-v1'),
      prefixed: Object.keys(localStorage).filter((key) => key.startsWith('chess-kids-profile-v1:')),
      summary: document.querySelector('#home-summary')?.textContent || '',
    };
  });
  check(afterAdd.catalog.profiles.length === 2 && afterAdd.created?.avatar === 'knight', '添加棋手没有写入头像与新档');
  check(
    /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/.test(afterAdd.created?.id || ''),
    `新棋手应使用随机 UUID：${afterAdd.created?.id}`,
  );
  check(afterAdd.legacyLesson?.includes('"moves":[{"from":"a1","to":"a5"}]'), '新档不应改写默认档原键');
  check(afterAdd.legacyFeedback?.includes('"sound":false'), '新档不应改写默认档声音设置');
  check(afterAdd.prefixed.length === 0, `新档首次进入不应创建空记录：${afterAdd.prefixed.join(',')}`);
  check(afterAdd.summary.includes('已完成 0'), `新档首页不应带入默认档进度：${afterAdd.summary}`);
  const newId = afterAdd.created.id;
  const legacyId = 'legacy';

  // Profile B learns a different lesson, starts a practice game and changes prefs.
  await pageP.goto(base + '/?lesson=bishop-diagonal', { waitUntil: 'networkidle0' });
  await pageP.click('#board [data-square="c1"]');
  await pageP.click('#board [data-square="f4"]');
  await pageP.waitForFunction(
    (id) =>
      JSON.parse(localStorage.getItem(`chess-kids-profile-v1:${id}:chess-kids-lesson-v1:bishop-diagonal`) || 'null')
        ?.moves?.length === 1,
    {},
    newId,
  );
  await pageP.goto(base + '/#practice', { waitUntil: 'networkidle0' });
  await pageP.click('#practice-start');
  await pageP.waitForSelector('#practice-game:not([hidden])');
  await pageP.click('#practice-board [data-square="e2"]');
  await pageP.click('#practice-board [data-square="e4"]');
  await pageP.waitForFunction(
    (id) => {
      const saved = JSON.parse(localStorage.getItem(`chess-kids-profile-v1:${id}:chess-kids-game-v1`) || 'null');
      return saved?.moves?.length >= 2;
    },
    { timeout: 20000 },
    newId,
  );

  // Keyboard switch back to the first child while the game is paused.
  await pageP.click('#profile-chip');
  await pageP.waitForFunction(() => document.querySelector('#profile-dialog')?.open);
  await pageP.keyboard.press('ArrowDown');
  const focusedSwitch = await pageP.evaluate(() => document.activeElement?.dataset?.profile);
  check(focusedSwitch === legacyId, `方向键没有在切换列表中移动焦点：${focusedSwitch}`);
  await pageP.keyboard.press('Enter');
  await pageP.waitForFunction(() => document.querySelector('#profile-chip-name')?.textContent === '小棋手', {
    timeout: 8000,
  });
  const backA = await pageP.evaluate(() => ({
    legacyLesson: JSON.parse(localStorage.getItem('chess-kids-lesson-v1') || 'null'),
    legacyFeedback: JSON.parse(localStorage.getItem('chess-kids-feedback-v1') || 'null'),
  }));
  check(
    backA.legacyLesson?.moves?.length === 1 && backA.legacyLesson.progress?.checks?.[0] === true,
    '切回 A 后课程记录丢失',
  );
  check(backA.legacyFeedback?.sound === false, '切回 A 后声音设置丢失');
  // Clicking the current item just closes the dialog.
  await pageP.click('#profile-chip');
  await pageP.waitForFunction(() => document.querySelector('#profile-dialog')?.open);
  const urlBeforeCurrent = pageP.url();
  await pageP.click('#profile-switch-list .profile-switch-item[aria-checked="true"]');
  await pageP.waitForFunction(() => !document.querySelector('#profile-dialog')?.open);
  check(pageP.url() === urlBeforeCurrent, '点击当前棋手项不应重新导航');

  // Switch back to B and check its paused game and lesson survive.
  await pageP.click('#profile-chip');
  await pageP.click(`#profile-switch-list [data-profile="${newId}"]`);
  await pageP.waitForFunction(() => document.querySelector('#profile-chip-name')?.textContent === '小林', {
    timeout: 8000,
  });
  await pageP.goto(base + '/#practice', { waitUntil: 'networkidle0' });
  await pageP.waitForSelector('#practice-game:not([hidden])');
  const bGameRestored = await pageP.evaluate(
    (id) => JSON.parse(localStorage.getItem(`chess-kids-profile-v1:${id}:chess-kids-game-v1`) || 'null'),
    newId,
  );
  check(bGameRestored?.moves?.length >= 2, '切回 B 后未完成对局没有保留');
  const bLesson = await pageP.evaluate(
    (id) =>
      JSON.parse(localStorage.getItem(`chess-kids-profile-v1:${id}:chess-kids-lesson-v1:bishop-diagonal`) || 'null'),
    newId,
  );
  check(bLesson?.moves?.length === 1, '切回 B 后课程进度丢失');

  // Management page (via the growth page entry), edit, export, import copy and delete.
  await pageP.goto(base + '/#growth', { waitUntil: 'networkidle0' });
  await pageP.click('#open-profiles');
  await pageP.waitForFunction(() => location.hash === '#profiles' && !document.querySelector('#profiles-view')?.hidden);
  const profileManager = await pageP.evaluate(() => ({
    heading: document.querySelector('#profiles-view h1')?.textContent,
    lead: document.querySelector('#profiles-lead')?.textContent,
    scope: document.querySelector('#profiles-scope')?.textContent,
    rows: [...document.querySelectorAll('#profiles-list .profile-manage-item')].map((row) => ({
      name: row.querySelector('strong')?.textContent,
      text: row.textContent,
      deleteDisabled: [...row.querySelectorAll('button')].find((button) => button.textContent === '删除')?.disabled,
    })),
    small: [],
  }));
  check(profileManager.heading === '管理棋手', `管理页标题不正确：${profileManager.heading}`);
  check(profileManager.lead?.includes('都能切换、查看、导出和删除档案'), '管理页缺少共用设备说明');
  check(profileManager.scope?.includes('清除站点数据'), '管理页缺少本机存储范围说明');
  check(profileManager.rows.length === 2, '管理页应列出两个棋手');
  const currentRow = profileManager.rows.find((row) => row.name === '小林');
  check(currentRow?.deleteDisabled === true, '当前棋手不应允许删除');
  check(currentRow?.text.includes('当前棋手不能删除'), '当前棋手缺少不可删除原因');
  const smallManager = await targetAudit(pageP);
  check(!smallManager.length, `管理页控件小于 44×44px：${JSON.stringify(smallManager)}`);

  const clickProfileAction = (name, actionText) =>
    pageP.evaluate(
      (name, actionText) => {
        const row = [...document.querySelectorAll('#profiles-list .profile-manage-item')].find(
          (item) => item.querySelector('.profile-manage-text strong')?.textContent === name,
        );
        const button = [...row.querySelectorAll('button')].find((item) => item.textContent === actionText);
        button.click();
      },
      name,
      actionText,
    );

  // Edit only nickname and avatar.
  await clickProfileAction('小林', '编辑');
  await pageP.waitForFunction(() => document.querySelector('#profile-editor-dialog')?.open);
  await replaceInputText(pageP, '#profile-name-input', '小雨');
  await pageP.click('#profile-avatar-options input[value="queen"]');
  await pageP.click('#profile-editor-save');
  await pageP.waitForFunction(() =>
    [...document.querySelectorAll('#profiles-list strong')].some((node) => node.textContent === '小雨'),
  );
  const afterEdit = await pageP.evaluate((id) => {
    const catalog = JSON.parse(localStorage.getItem('chess-kids-profiles-v1'));
    return {
      catalog,
      row: [...document.querySelectorAll('#profiles-list .profile-manage-item')].find(
        (item) => item.querySelector('strong')?.textContent === '小雨',
      )?.textContent,
      chip: document.querySelector('#profile-chip-name')?.textContent,
      lesson: localStorage.getItem(`chess-kids-profile-v1:${id}:chess-kids-lesson-v1:bishop-diagonal`),
    };
  }, newId);
  check(afterEdit.catalog.profiles.find((profile) => profile.id === newId)?.name === '小雨', '编辑后目录昵称未更新');
  check(afterEdit.catalog.profiles.find((profile) => profile.id === newId)?.avatar === 'queen', '编辑后头像未更新');
  check(afterEdit.chip === '小雨', '编辑当前棋手后顶栏未立即更新');
  check(afterEdit.lesson?.includes('c1'), '编辑昵称不应改变记录或 ID');

  // Import a custom image avatar, reject unsafe/invalid files, and keep it on save.
  downloadDir = mkdtempSync(join(tmpdir(), 'chess-kids-profile-'));
  await clickProfileAction('小雨', '编辑');
  await pageP.waitForFunction(() => document.querySelector('#profile-editor-dialog')?.open);
  const avatarStart = await pageP.evaluate(() => ({
    uploadText: document.querySelector('#profile-avatar-upload')?.textContent,
    hint: document.querySelector('#profile-avatar-hint')?.textContent,
    uploadSmall: (() => {
      const rect = document.querySelector('#profile-avatar-upload').getBoundingClientRect();
      return { width: Math.round(rect.width), height: Math.round(rect.height) };
    })(),
  }));
  check(avatarStart.uploadText.includes('导入自定义头像'), `添加头像按钮文案不正确：${avatarStart.uploadText}`);
  check(avatarStart.hint.includes('不会上传到网络'), '自定义头像缺少本机保存说明');
  check(avatarStart.uploadSmall.height >= 44 && avatarStart.uploadSmall.width >= 44, '导入自定义头像按钮小于 44px');
  const badAvatarFile = join(downloadDir, 'avatar.svg');
  await writeFile(badAvatarFile, '<svg xmlns="http://www.w3.org/2000/svg" width="64" height="64"></svg>', 'utf8');
  await (await pageP.$('#profile-avatar-file')).uploadFile(badAvatarFile);
  await pageP.waitForFunction(() => document.querySelector('#profile-editor-error')?.textContent.includes('请选择'));
  check(
    (await pageP.evaluate(() => Boolean(document.querySelector('input[name="profile-avatar"][value="custom"]')))) ===
      false,
    '非法 SVG 不应生成自定义头像选项',
  );
  const customPng = Buffer.from(
    'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=',
    'base64',
  );
  const avatarFile = join(downloadDir, 'avatar.png');
  await writeFile(avatarFile, customPng);
  // Hold a real decoded image until a different player's editor has opened.
  await pageP.evaluate(() => {
    const Original = window.Image;
    window.Image = class extends Original {
      set src(value) {
        window.Image = Original;
        const done = this.onload;
        this.onload = () => {
          window.releaseAvatar = done;
        };
        super.src = value;
      }
    };
  });
  await (await pageP.$('#profile-avatar-file')).uploadFile(avatarFile);
  await pageP.waitForFunction(() => Boolean(window.releaseAvatar));
  await pageP.click('#profile-editor-cancel');
  await clickProfileAction('小棋手', '编辑');
  const untouched = await pageP.evaluate(async () => {
    const chosen = () => document.querySelector('input[name="profile-avatar"]:checked')?.value;
    const before = chosen();
    window.releaseAvatar();
    delete window.releaseAvatar;
    await new Promise((resolve) => requestAnimationFrame(resolve));
    return (
      before &&
      chosen() === before &&
      !document.querySelector('.avatar-choice-custom') &&
      !document.querySelector('#profile-editor-error').textContent
    );
  });
  check(untouched, '上一位棋手的头像回调不应修改当前编辑器');
  await pageP.click('#profile-editor-cancel');
  await clickProfileAction('小雨', '编辑');
  await (await pageP.$('#profile-avatar-file')).uploadFile(avatarFile);
  await pageP.waitForFunction(
    () =>
      document.querySelector('input[name="profile-avatar"][value="custom"]')?.checked &&
      document.querySelector('#profile-avatar-options .avatar-choice-custom img')?.src.startsWith('data:image/'),
    { timeout: 8000 },
  );
  const avatarUploaded = await pageP.evaluate(() => ({
    src: document.querySelector('#profile-avatar-options .avatar-choice-custom img')?.src,
    error: document.querySelector('#profile-editor-error')?.textContent,
    button: document.querySelector('#profile-avatar-upload')?.textContent,
    focused: document.activeElement?.value,
  }));
  check(avatarUploaded.src.startsWith('data:image/'), '自定义头像应为本机图片数据');
  check(avatarUploaded.src.length <= 40000, `自定义头像数据过大：${avatarUploaded.src.length}`);
  check(avatarUploaded.error === '', `上传有效图片后仍有错误：${avatarUploaded.error}`);
  check(avatarUploaded.button.includes('更换自定义头像'), '已有自定义头像时应提示更换');
  check(avatarUploaded.focused === 'custom', '导入自定义头像后焦点应落到自定义选项');
  await pageP.click('#profile-editor-save');
  await pageP.waitForFunction(() => !document.querySelector('#profile-editor-dialog')?.open);
  const afterCustom = await pageP.evaluate((id) => {
    const catalog = JSON.parse(localStorage.getItem('chess-kids-profiles-v1'));
    const profile = catalog.profiles.find((item) => item.id === id);
    const row = [...document.querySelectorAll('#profiles-list .profile-manage-item')].find(
      (item) => item.querySelector('strong')?.textContent === '小雨',
    );
    return {
      avatar: profile?.avatar,
      chipImage: document.querySelector('#profile-chip-avatar img.profile-avatar-image')?.src,
      rowImage: row?.querySelector('img.profile-avatar-image')?.src,
      lesson: localStorage.getItem(`chess-kids-profile-v1:${id}:chess-kids-lesson-v1:bishop-diagonal`),
    };
  }, newId);
  check(afterCustom.avatar?.startsWith('data:image/'), '保存后目录未保留自定义头像');
  check(afterCustom.chipImage === afterCustom.avatar, '顶栏没有显示自定义头像');
  check(afterCustom.rowImage === afterCustom.avatar, '管理列表没有显示自定义头像');
  check(afterCustom.lesson?.includes('c1'), '更换自定义头像不应改变记录');

  // Capture export downloads without a real file dialog.
  await pageP.evaluate(() => {
    window.__downloads = [];
    const originalCreate = URL.createObjectURL.bind(URL);
    URL.createObjectURL = (blob) => {
      window.__lastBlob = blob;
      return originalCreate(blob);
    };
    const originalClick = HTMLAnchorElement.prototype.click;
    HTMLAnchorElement.prototype.click = function () {
      if (this.download) {
        window.__downloads.push({ name: this.download });
        return;
      }
      return originalClick.call(this);
    };
  });
  await clickProfileAction('小雨', '导出');
  await pageP.waitForFunction(() => (window.__downloads?.length || 0) === 1);
  const exported = await pageP.evaluate(async () => {
    const entry = window.__downloads.at(-1);
    return { name: entry.name, text: await window.__lastBlob.text() };
  });
  check(/^chess-kids-\d{4}-\d{2}-\d{2}\.json$/.test(exported.name), `导出文件名不正确：${exported.name}`);
  const snapshot = JSON.parse(exported.text);
  check(
    snapshot.format === 'chess-kids-profile' &&
      snapshot.version === 1 &&
      snapshot.profile.name === '小雨' &&
      snapshot.profile.avatar === afterCustom.avatar,
    `导出内容不正确：${exported.text.slice(0, 160)}`,
  );
  check(snapshot.data.lessons['bishop-diagonal']?.moves?.length === 1, '导出缺少课程记录');
  check(snapshot.data.activeLesson === 'bishop-diagonal', '导出缺少当前课程');
  check(snapshot.data.game?.moves?.length >= 2, '导出缺少未完成对局');
  check(
    !exported.text.includes('chess-kids-profiles-v1') &&
      !exported.text.includes(newId) &&
      !exported.text.includes('online-server'),
    '导出不应包含目录、档案 ID 或设备键',
  );
  check(snapshot.data.preferences?.side === 'w' && snapshot.data.preferences.level === 1, '导出缺少陪练设置');

  // Import preview: same name requires rename; confirm creates a copy without switching.
  const importFile = join(downloadDir, 'backup.json');
  await writeFile(importFile, exported.text, 'utf8');
  const importInput = await pageP.$('#profiles-import-file');
  check(
    await pageP.$eval('#profiles-status', (node) => node.textContent.includes('昵称、头像')),
    '导出提示应说明头像也在备份中',
  );
  const invalidAvatarFile = join(downloadDir, 'invalid-avatar.json');
  const invalidAvatar = 'data:image/png;base64,' + customPng.subarray(0, 24).toString('base64');
  const beforeAvatarImport = await pageP.evaluate(() => localStorage.getItem('chess-kids-profiles-v1'));
  await writeFile(
    invalidAvatarFile,
    JSON.stringify({ ...snapshot, profile: { ...snapshot.profile, avatar: invalidAvatar } }),
    'utf8',
  );
  await importInput.uploadFile(invalidAvatarFile);
  await pageP.waitForFunction(() => document.querySelector('#profiles-status').textContent.includes('头像不是可用'));
  check(
    await pageP.evaluate(
      (before) =>
        !document.querySelector('#profile-import-dialog').open &&
        localStorage.getItem('chess-kids-profiles-v1') === before,
      beforeAvatarImport,
    ),
    '损坏图片不得进入预览或改写目录',
  );
  await importInput.uploadFile(importFile);
  await pageP.waitForFunction(() => document.querySelector('#profile-import-dialog')?.open);
  const importStart = await pageP.evaluate(() => ({
    preview: document.querySelector('#profile-import-preview')?.textContent,
    avatarImage: document.querySelector('#profile-import-preview img.profile-avatar-image')?.src,
    name: document.querySelector('#profile-import-name')?.value,
    error: document.querySelector('#profile-import-error')?.textContent,
    disabled: document.querySelector('#profile-import-confirm')?.disabled,
    small: [...document.querySelectorAll('#profile-import-dialog button')].map((button) => {
      const rect = button.getBoundingClientRect();
      return { text: button.textContent, height: Math.round(rect.height), width: Math.round(rect.width) };
    }),
  }));
  check(
    importStart.preview.includes('小雨') && importStart.preview.includes('已掌握 1 关'),
    '导入预览缺少昵称或掌握数',
  );
  check(importStart.preview.includes('包含一局还没下完的棋'), '导入预览没有标出续局');
  check(importStart.avatarImage === afterCustom.avatar, '导入预览没有显示自定义头像');
  check(importStart.name === '小雨', '导入预览默认昵称不正确');
  check(importStart.error.includes('同名') && importStart.disabled === true, '同名导入应要求改名并禁用确认');
  check(
    importStart.small.every((button) => button.height >= 44 && button.width >= 44),
    '导入弹窗控件小于 44px',
  );
  await replaceInputText(pageP, '#profile-import-name', '小雨副本');
  await pageP.waitForFunction(() => !document.querySelector('#profile-import-confirm')?.disabled);
  await pageP.click('#profile-import-confirm');
  await pageP.waitForFunction(() => !document.querySelector('#profile-import-dialog')?.open, { timeout: 8000 });
  await pageP.waitForFunction(() => document.querySelectorAll('#profiles-list .profile-manage-item').length === 3);
  const afterImport = await pageP.evaluate((sourceId) => {
    const catalog = JSON.parse(localStorage.getItem('chess-kids-profiles-v1'));
    const copy = catalog.profiles.find((profile) => profile.name === '小雨副本');
    const key = (id, suffix) => `chess-kids-profile-v1:${id}:${suffix}`;
    const stable = (text) => {
      if (text == null) return null;
      let value;
      try {
        value = JSON.parse(text);
      } catch {
        return `raw:${text}`;
      }
      const sort = (input) =>
        Array.isArray(input)
          ? input.map(sort)
          : input && typeof input === 'object'
            ? Object.fromEntries(
                Object.keys(input)
                  .sort()
                  .map((name) => [name, sort(input[name])]),
              )
            : input;
      return JSON.stringify(sort(value));
    };
    const same = (suffix) =>
      stable(localStorage.getItem(key(copy.id, suffix))) === stable(localStorage.getItem(key(sourceId, suffix)));
    return {
      catalog,
      copy,
      status: document.querySelector('#profiles-status')?.textContent,
      lessonEqual: same('chess-kids-lesson-v1:bishop-diagonal'),
      gameEqual: same('chess-kids-game-v1'),
      activeEqual: same('chess-kids-active-lesson'),
      preferredEqual: same('chess-kids-preferences-v1'),
    };
  }, newId);
  check(afterImport.copy && afterImport.copy.id !== newId, '导入应生成新的档案 ID');
  check(afterImport.copy?.avatar === afterCustom.avatar, '导入副本应保留自定义头像');
  check(afterImport.catalog.lastActiveId === newId, '导入不应切换当前棋手');
  check(afterImport.status.includes('小雨副本') && afterImport.status.includes('没有自动切换'), '导入成功提示不正确');
  check(
    afterImport.lessonEqual && afterImport.gameEqual && afterImport.activeEqual && afterImport.preferredEqual,
    `导入副本业务记录不等价：${JSON.stringify(afterImport)}`,
  );
  check(
    afterImport.catalog.pendingCleanup.length === 0 && afterImport.catalog.profiles.length === 3,
    '导入后目录状态不正确',
  );
  const copyId = afterImport.copy.id;

  // Malformed version is rejected with a specific reason and no writes.
  const badFile = join(downloadDir, 'bad.json');
  await writeFile(badFile, JSON.stringify({ format: 'chess-kids-profile', version: 99 }), 'utf8');
  await (await pageP.$('#profiles-import-file')).uploadFile(badFile);
  await pageP.waitForFunction(() => document.querySelector('#profiles-status')?.textContent.includes('版本不受支持'));
  check(
    (await pageP.evaluate(() => JSON.parse(localStorage.getItem('chess-kids-profiles-v1')).profiles.length)) === 3,
    '非法备份不应改变棋手列表',
  );

  // Delete confirmation defaults to cancel and removes only the copy's records.
  await clickProfileAction('小雨副本', '删除');
  await pageP.waitForFunction(() => document.querySelector('#profile-delete-dialog')?.open);
  const deleteStart = await pageP.evaluate(() => ({
    title: document.querySelector('#profile-delete-title')?.textContent,
    summary: document.querySelector('#profile-delete-summary')?.textContent,
    warning: document.querySelector('#profile-delete-warning')?.textContent,
    exportLabel: document.querySelector('#profile-delete-export')?.textContent,
    focus: document.activeElement?.id,
  }));
  check(
    deleteStart.title.includes('小雨副本') && deleteStart.summary.includes('已掌握 1 关'),
    '删除确认缺少目标昵称或掌握数',
  );
  check(
    deleteStart.warning.includes('不能撤销') && deleteStart.focus === 'profile-delete-cancel',
    '删除确认默认焦点或警告不正确',
  );
  check(deleteStart.exportLabel?.includes('导出'), '删除确认缺少导出备份入口');
  await pageP.click('#profile-delete-cancel');
  await pageP.waitForFunction(() => !document.querySelector('#profile-delete-dialog')?.open);
  check(
    (await pageP.evaluate(() => JSON.parse(localStorage.getItem('chess-kids-profiles-v1')).profiles.length)) === 3,
    '取消删除不应移除棋手',
  );
  await clickProfileAction('小雨副本', '删除');
  await pageP.waitForFunction(() => document.querySelector('#profile-delete-dialog')?.open);
  await pageP.click('#profile-delete-confirm');
  await pageP.waitForFunction(() => !document.querySelector('#profile-delete-dialog')?.open, { timeout: 8000 });
  await pageP.waitForFunction(() => document.querySelectorAll('#profiles-list .profile-manage-item').length === 2);
  const afterDelete = await pageP.evaluate((id) => {
    const catalog = JSON.parse(localStorage.getItem('chess-kids-profiles-v1'));
    return {
      catalog,
      status: document.querySelector('#profiles-status')?.textContent,
      leftovers: Object.keys(localStorage).filter((key) => key.startsWith(`chess-kids-profile-v1:${id}:`)),
      sourceLesson: localStorage.getItem(`chess-kids-profile-v1:${id}:chess-kids-lesson-v1:bishop-diagonal`),
    };
  }, copyId);
  check(afterDelete.catalog.pendingCleanup.length === 0, '删除后应清空待清理标记');
  check(afterDelete.leftovers.length === 0, `删除后副本键未清理：${afterDelete.leftovers.join(',')}`);
  check(
    afterDelete.catalog.profiles.some((profile) => profile.id === newId),
    '删除副本不应影响原档',
  );

  // Two tabs in one browser context: the second tab sees the occupied selector gate.
  const pageP2 = await contextP.newPage();
  pageP2.on('pageerror', (error) => errors.push(`profile gate pageerror: ${error.message}`));
  await pageP2.setViewport({ width: 1024, height: 768 });
  await pageP2.goto(base + '/', { waitUntil: 'networkidle0' });
  const gate = await pageP2.evaluate(() => ({
    visible: !document.querySelector('#profile-gate')?.hidden,
    note: document.querySelector('#profile-gate-note')?.textContent,
    items: [...document.querySelectorAll('#profile-gate-list .profile-manage-item')].map((item) => item.textContent),
    chipHidden: document.querySelector('#profile-chip')?.hidden,
  }));
  check(
    gate.visible && gate.note.includes('小雨') && gate.note.includes('另一个页面使用'),
    `第二标签页应显示占用选择器：${JSON.stringify(gate)}`,
  );
  check(
    gate.items.length === 2 && gate.items.some((text) => text.includes('另一个页面正在使用')),
    '占用选择器应列出可换用的其他棋手',
  );
  check(gate.chipHidden, '占用选择器只应显示选择器');
  await pageP2.screenshot({ path: join(shots, 'profile-gate.png'), fullPage: true });
  await pageP2.click('#profile-gate-list [data-profile="legacy"]');
  await pageP2.waitForFunction(() => document.querySelector('#profile-chip-name')?.textContent === '小棋手', {
    timeout: 8000,
  });
  const firstStill = await pageP.evaluate(() => document.querySelector('#profile-chip-name')?.textContent);
  check(firstStill === '小雨', '另一标签页切换不应切走正在使用的页面');
  await pageP2.close();
  await pageP.reload({ waitUntil: 'networkidle0' });
  await pageP.waitForFunction(() => document.querySelector('#profile-chip-name')?.textContent === '小雨', {
    timeout: 8000,
  });
  check(
    await pageP.evaluate(() => JSON.parse(localStorage.getItem('chess-kids-profiles-v1')).lastActiveId === 'legacy'),
    '刷新不得改变新标签页的默认棋手',
  );

  // An active online room must be left before switching profiles; cancel leaves it open.
  await pageP.goto(base + '/#online', { waitUntil: 'networkidle0' });
  await pageP.$eval(
    '#online-server',
    (input, value) => {
      input.value = value;
    },
    relayUrl,
  );
  await pageP.click('#online-create');
  await pageP.waitForSelector('#online-waiting:not([hidden])', { timeout: 8000 });
  await pageP.click('#profile-chip');
  await pageP.waitForFunction(() => document.querySelector('#profile-dialog')?.open);
  await pageP.click('#profile-switch-list [data-profile="legacy"]');
  await pageP.waitForFunction(() =>
    document.querySelector('#profile-dialog-notice')?.textContent.includes('请先退出联机'),
  );
  const onlineBlocked = await pageP.evaluate(() => ({
    waiting: !document.querySelector('#online-waiting')?.hidden,
    chip: document.querySelector('#profile-chip-name')?.textContent,
  }));
  check(onlineBlocked.waiting && onlineBlocked.chip === '小雨', '联机未退出时切换应保留房间与当前棋手');
  await pageP.click('#profile-dialog-cancel');
  await pageP.waitForFunction(() => !document.querySelector('#profile-dialog')?.open);
  await pageP.click('#online-cancel');
  await pageP.waitForFunction(() => !document.querySelector('#online-setup')?.hidden);

  // Long nickname remains truncated visually while the accessible name stays complete.
  await pageP.goto(base + '/#profiles', { waitUntil: 'networkidle0' });
  const longName = '一二三四五六七八九十甲乙';
  await clickProfileAction('小雨', '编辑');
  await pageP.waitForFunction(() => document.querySelector('#profile-editor-dialog')?.open);
  await replaceInputText(pageP, '#profile-name-input', longName);
  await pageP.click('#profile-editor-save');
  await pageP.waitForFunction(
    (expected) => [...document.querySelectorAll('#profiles-list strong')].some((node) => node.textContent === expected),
    {},
    longName,
  );
  const longChip = await pageP.evaluate(() => {
    const chip = document.querySelector('#profile-chip');
    const name = document.querySelector('#profile-chip-name');
    const catalog = JSON.parse(localStorage.getItem('chess-kids-profiles-v1'));
    return {
      label: chip?.getAttribute('aria-label') || '',
      text: name?.textContent,
      right: chip?.getBoundingClientRect().right || 0,
      viewport: window.innerWidth,
      customAvatar: catalog.profiles.find((profile) => profile.name === '一二三四五六七八九十甲乙')?.avatar,
    };
  });
  check(
    longChip.label.includes(longName) && longChip.text === longName && longChip.right <= longChip.viewport,
    `长昵称的可访问名称或顶栏布局不正确：${JSON.stringify(longChip)}`,
  );
  check(longChip.customAvatar === afterCustom.avatar, '修改昵称时不应丢失自定义头像');

  // Manager and switch dialog layouts at all widths plus keyboard focus.
  for (const [name, width, height] of [
    ['desktop', 1280, 800],
    ['tablet', 1024, 768],
    ['tablet-portrait', 768, 1024],
    ['phone', 390, 844],
    ['small-phone', 320, 720],
  ]) {
    await pageP.setViewport({ width, height });
    await pageP.evaluate(() => window.scrollTo(0, 0));
    const overflow = await pageP.evaluate(
      () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
    );
    check(overflow <= 1, `管理棋手页 ${name}（${width}px）横向溢出 ${overflow}px`);
    const chipLayout = await pageP.evaluate(() => {
      const chip = document.querySelector('#profile-chip');
      const rect = chip.getBoundingClientRect();
      return {
        right: rect.right,
        height: rect.height,
        label: chip.getAttribute('aria-label') || '',
        viewport: window.innerWidth,
      };
    });
    check(
      chipLayout.right <= chipLayout.viewport + 0.5 && chipLayout.height >= 44 && chipLayout.label.includes(longName),
      `长昵称顶栏 ${name} 布局不正确：${JSON.stringify(chipLayout)}`,
    );
    const small = await targetAudit(pageP);
    check(!small.length, `管理棋手页 ${name} 控件小于 44×44px：${JSON.stringify(small)}`);
    await pageP.screenshot({ path: join(shots, `profiles-${name}.png`), fullPage: true });
    if (name === 'phone' || name === 'small-phone') {
      await pageP.click('#profile-chip');
      await pageP.waitForFunction(() => document.querySelector('#profile-dialog')?.open);
      const dialogOverflow = await pageP.evaluate(
        () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
      );
      check(dialogOverflow <= 1, `切换棋手弹窗 ${name}（${width}px）横向溢出 ${dialogOverflow}px`);
      const smallDialog = await pageP.evaluate(() =>
        [...document.querySelectorAll('#profile-dialog button, #profile-dialog a')]
          .filter((el) => el.offsetParent !== null || el.closest('dialog')?.open)
          .map((el) => {
            const rect = el.getBoundingClientRect();
            return { text: el.textContent.trim(), width: Math.round(rect.width), height: Math.round(rect.height) };
          })
          .filter((item) => item.width > 0 && (item.width < 44 || item.height < 44)),
      );
      check(!smallDialog.length, `切换棋手弹窗 ${name} 控件小于 44px：${JSON.stringify(smallDialog)}`);
      await pageP.screenshot({ path: join(shots, `profile-dialog-${name}.png`), fullPage: true });
      await pageP.keyboard.press('Escape');
      await pageP.waitForFunction(() => !document.querySelector('#profile-dialog')?.open);
    }
  }
  await pageP.setViewport({ width: 1024, height: 768 });

  // Deleting the default profile removes only its registered legacy keys and never resurrects it.
  await clickProfileAction('小棋手', '删除');
  await pageP.waitForFunction(() => document.querySelector('#profile-delete-dialog')?.open);
  await pageP.click('#profile-delete-confirm');
  await pageP.waitForFunction(
    () =>
      !document.querySelector('#profile-delete-dialog')?.open &&
      document.querySelectorAll('#profiles-list .profile-manage-item').length === 1,
    { timeout: 8000 },
  );
  const afterLegacyDelete = await pageP.evaluate(() => ({
    catalog: JSON.parse(localStorage.getItem('chess-kids-profiles-v1')),
    legacyLesson: localStorage.getItem('chess-kids-lesson-v1'),
    legacyFeedback: localStorage.getItem('chess-kids-feedback-v1'),
    deviceServer: localStorage.getItem('chess-kids-online-server-v1'),
  }));
  check(
    afterLegacyDelete.catalog.profiles.length === 1 &&
      afterLegacyDelete.catalog.profiles[0].id !== 'legacy' &&
      afterLegacyDelete.catalog.lastActiveId === afterLegacyDelete.catalog.profiles[0].id,
    `删除默认档后目录不正确：${JSON.stringify(afterLegacyDelete.catalog)}`,
  );
  check(
    afterLegacyDelete.legacyLesson === null && afterLegacyDelete.legacyFeedback === null,
    '删除默认档没有清理原个人键',
  );
  check(Boolean(afterLegacyDelete.deviceServer), '删除默认档不应清理共享的设备联机地址');
  await pageP.reload({ waitUntil: 'networkidle0' });
  const afterLegacyReload = await pageP.evaluate(() => ({
    chip: document.querySelector('#profile-chip-name')?.textContent,
    catalog: JSON.parse(localStorage.getItem('chess-kids-profiles-v1')),
  }));
  check(
    afterLegacyReload.chip === longName &&
      afterLegacyReload.catalog.profiles.length === 1 &&
      afterLegacyReload.catalog.profiles[0].id !== 'legacy',
    `刷新后默认档不应复活：${JSON.stringify(afterLegacyReload)}`,
  );

  // Storage denied: temporary practice notice, no writes to old keys.
  contextT = await browser.createBrowserContext();
  const pageT = await contextT.newPage();
  pageT.on('pageerror', (error) => errors.push(`temporary pageerror: ${error.message}`));
  await pageT.evaluateOnNewDocument(() => {
    Object.defineProperty(window, 'localStorage', {
      configurable: true,
      get() {
        throw new Error('denied');
      },
    });
  });
  await pageT.setViewport({ width: 1024, height: 768 });
  await pageT.goto(base + '/?lesson=rook-vertical', { waitUntil: 'networkidle0' });
  const tempState = await pageT.evaluate(() => ({
    bannerVisible: !document.querySelector('#profile-banner')?.hidden,
    banner: document.querySelector('#profile-banner-text')?.textContent,
    chip: document.querySelector('#profile-chip-name')?.textContent,
  }));
  check(
    tempState.bannerVisible && tempState.banner.includes('临时练习，关闭后不会保存'),
    '存储不可用时没有显示临时练习提示',
  );
  check(tempState.chip === '小棋手', '临时练习仍应显示默认棋手');
  await pageT.click('#board [data-square="a1"]');
  await pageT.click('#board [data-square="a5"]');
  check(
    await pageT.$eval('#board [data-square="a5"]', (el) => Boolean(el.querySelector('.piece'))),
    '临时练习中无法继续走棋',
  );
  await pageT.close();

  // Blocked Google Fonts: the CJK fallback stack must still render the page
  // without overflow; keep the screenshot for the offline typography record.
  contextF = await browser.createBrowserContext();
  const pageF = await contextF.newPage();
  await pageF.setBypassServiceWorker(true);
  await pageF.setRequestInterception(true);
  const blockedFontRequests = [];
  pageF.on('request', (request) => {
    if (request.url().includes('fonts.g')) {
      blockedFontRequests.push(request.url());
      request.abort();
    } else request.continue();
  });
  await pageF.setViewport({ width: 1024, height: 768 });
  await pageF.goto(base + '/', { waitUntil: 'networkidle0' });
  await pageF.evaluate(() => document.fonts.ready);
  // fonts.check() reports the fallback resolution as "true" for unknown
  // families, so the blocked-network record is the aborted request list; the
  // actual fallback rendering is judged from home-fonts-blocked.png.
  check(blockedFontRequests.length > 0, '屏蔽场景没有捕获到 Google Fonts 请求，字体回退记录无效');
  console.log(`字体加载记录（屏蔽后）：拦截 ${blockedFontRequests.length} 个字体请求，以截图为准`);
  const blockedOverflow = await pageF.evaluate(
    () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
  );
  check(blockedOverflow <= 1, `屏蔽 Google Fonts 后首页横向溢出 ${blockedOverflow}px`);
  await pageF.screenshot({ path: join(shots, 'home-fonts-blocked.png'), fullPage: true });

  // Stage 5: family match shortcut, named opponents, My Corner, Piece Codex,
  // 12 Growth Badges, profile isolation of corner prefs, and good-move review.
  const contextS5 = await browser.createBrowserContext();
  try {
    const page5 = await contextS5.newPage();
    page5.on('dialog', (dialog) => dialog.accept());
    page5.on('pageerror', (error) => errors.push(`S5 pageerror: ${error.message}`));
    page5.on('console', (message) => {
      if (message.type() === 'error') errors.push(`S5 console: ${message.text()}`);
    });
    await page5.setViewport({ width: 1024, height: 768 });
    await page5.goto(base + '/', { waitUntil: 'networkidle0' });
    const familyCardVisible = await page5.$eval('#family-match-card', (el) => !el.hidden);
    check(familyCardVisible, '首页未显示「和家长下一盘」入口卡片');
    await page5.click('#family-match-start');
    await page5.waitForFunction(
      () =>
        location.hash === '#online?mode=family' &&
        !document.querySelector('#online-view')?.hidden &&
        document.querySelector('#online-setup-heading')?.textContent?.trim() === '和家长下一盘',
      { timeout: 5000 },
    );
    const familyHeading = await page5.$eval('#online-setup-heading', (el) => el.textContent.trim());
    check(familyHeading === '和家长下一盘', `亲子模式标题不正确：${familyHeading}`);
    await page5.goto(base + '/#online', { waitUntil: 'networkidle0' });
    const regularHeading = await page5.$eval('#online-setup-heading', (el) => el.textContent.trim());
    check(regularHeading === '和朋友下一盘', `普通联机标题未恢复：${regularHeading}`);

    // Named opponents on practice setup
    await page5.goto(base + '/#practice', { waitUntil: 'networkidle0' });
    const opponentsText = await page5.$eval('#practice-combos', (el) => el.textContent);
    for (const name of ['慢悠悠小驹', '思思象骑士', '石铁高塔卫']) {
      check(opponentsText.includes(name), `陪练设置页缺少对手名字：${name}`);
    }
    await page5.screenshot({ path: join(shots, 'practice-opponents.png'), fullPage: true });

    // Good-move review badge via Scotch recapture (1.e4 e5 2.Nf3 Nc6 3.d4 exd4 4.Nxd4)
    await page5.evaluate(() => {
      localStorage.setItem(
        'chess-kids-game-v1',
        JSON.stringify({
          version: 1,
          id: 'scotch-good-fixture',
          settings: { side: 'w', assistance: 'learn', level: 1 },
          moves: [
            { from: 'e2', to: 'e4' },
            { from: 'e7', to: 'e5' },
            { from: 'g1', to: 'f3' },
            { from: 'b8', to: 'c6' },
            { from: 'd2', to: 'd4' },
            { from: 'e5', to: 'd4' },
            { from: 'f3', to: 'd4' },
          ],
        }),
      );
    });
    await page5.reload({ waitUntil: 'networkidle0' });
    await page5.waitForSelector('#practice-game:not([hidden])');
    await page5.click('#practice-end');
    await page5.waitForFunction(() => document.querySelectorAll('#practice-analysis-list li').length > 0, {
      timeout: 15000,
    });
    const goodCheck = await page5.$eval('#practice-analysis-list li', (el) => ({
      grade: el.dataset.grade || '',
      text: el.textContent,
    }));
    check(
      goodCheck.grade === 'good' && goodCheck.text.includes('好棋'),
      `苏格兰开局好棋复盘标签异常：${JSON.stringify(goodCheck)}`,
    );
    await page5.screenshot({ path: join(shots, 'practice-analysis-good.png'), fullPage: true });

    // Growth page initial locked states
    await page5.goto(base + '/#growth', { waitUntil: 'networkidle0' });
    const initialStage5 = await page5.evaluate(() => ({
      codexCards: document.querySelectorAll('#codex-grid .codex-card').length,
      badgeCards: document.querySelectorAll('#badges-grid .badge-card').length,
      walnutDisabled: Boolean(document.querySelector('#corner-themes [data-theme="walnut"]')?.disabled),
      scarfDisabled: Boolean(document.querySelector('#corner-accessories [data-accessory="scarf"]')?.disabled),
    }));
    check(initialStage5.codexCards === 6, `棋子图鉴应有 6 张卡片（实际 ${initialStage5.codexCards}）`);
    check(initialStage5.badgeCards === 12, `成长徽章应有 12 枚（实际 ${initialStage5.badgeCards}）`);
    check(initialStage5.walnutDisabled && initialStage5.scarfDisabled, '未达标时主题与徽饰应处于锁定禁用状态');

    // Seed 5 mastered lessons + 1 resolved mistake so walnut, scarf, rook codex & badges unlock
    await page5.evaluate(() => {
      const mastered = (moves) =>
        JSON.stringify({
          version: 3,
          phase: 'practice',
          moves,
          errors: 0,
          started: true,
          progress: { hintLevel: 0, practiceDone: true, checks: [true], interval: 7, dueDay: 99999 },
        });
      localStorage.setItem('chess-kids-lesson-v1:board-basics', mastered([{ from: 'd4', to: 'e5' }]));
      localStorage.setItem('chess-kids-lesson-v1', mastered([{ from: 'a1', to: 'a5' }]));
      localStorage.setItem('chess-kids-lesson-v1:rook-horizontal', mastered([{ from: 'a1', to: 'e1' }]));
      localStorage.setItem('chess-kids-lesson-v1:bishop-diagonal', mastered([{ from: 'c1', to: 'f4' }]));
      localStorage.setItem('chess-kids-lesson-v1:knight-jump', mastered([{ from: 'b1', to: 'c3' }]));
      localStorage.setItem(
        'chess-kids-mistakes-v1',
        JSON.stringify({
          version: 1,
          entries: [
            {
              id: 'lesson:rook-vertical',
              source: 'lesson',
              lessonId: 'rook-vertical',
              knowledge: 'rook-move',
              difficulty: 1,
              wrongCount: 1,
              streak: 2,
              lastSeenDay: 20000,
              dueDay: 20003,
              resolved: true,
            },
          ],
        }),
      );
    });
    await page5.reload({ waitUntil: 'networkidle0' });
    await page5.click('#corner-themes [data-theme="walnut"]');
    await page5.click('#corner-accessories [data-accessory="scarf"]');
    await page5.click('#codex-grid [data-piece="r"] .codex-toggle');
    await page5.waitForSelector('#codex-back-r', { visible: true });

    const unlockedCheck = await page5.evaluate(() => ({
      theme: document.documentElement.dataset.boardTheme,
      accessoryVisible: !document.querySelector('.companion-accessory')?.hidden,
      accessoryId: document.querySelector('.companion-accessory')?.dataset.accessory,
      codexExpanded: document
        .querySelector('#codex-grid [data-piece="r"] .codex-toggle')
        ?.getAttribute('aria-expanded'),
      rookStatus: document.querySelector('#codex-grid [data-piece="r"]')?.dataset.status,
      earnedBadges: [...document.querySelectorAll('#badges-grid .badge-card[data-earned="true"]')].map(
        (el) => el.dataset.badge,
      ),
    }));
    check(unlockedCheck.theme === 'walnut', `切换胡桃木棋盘风格失败：${unlockedCheck.theme}`);
    check(
      unlockedCheck.accessoryVisible && unlockedCheck.accessoryId === 'scarf',
      `切换红巾徽饰失败：${JSON.stringify(unlockedCheck)}`,
    );
    check(unlockedCheck.codexExpanded === 'true', '棋子图鉴卡片未能展开背面');
    check(
      unlockedCheck.earnedBadges.includes('first-step') &&
        unlockedCheck.earnedBadges.includes('independent-spark') &&
        unlockedCheck.earnedBadges.includes('mistake-graduate'),
      `已解锁徽章缺失：${JSON.stringify(unlockedCheck.earnedBadges)}`,
    );
    await page5.reload({ waitUntil: 'networkidle0' });
    check(
      (await page5.evaluate(() => document.documentElement.dataset.boardTheme)) === 'walnut',
      '刷新后胡桃木棋盘主题未保留',
    );
    const smallGrowthS5 = await targetAudit(page5);
    check(!smallGrowthS5.length, `阶段 5 成长页控件小于 44×44px：${JSON.stringify(smallGrowthS5)}`);
    await page5.screenshot({ path: join(shots, 'growth-stage5-desktop.png'), fullPage: true });

    await page5.setViewport({ width: 320, height: 720 });
    await page5.evaluate(() => window.scrollTo(0, 0));
    const overflowS5 = await page5.evaluate(
      () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
    );
    check(overflowS5 <= 1, `阶段 5 成长页在 320px 横向溢出 ${overflowS5}px`);
    await page5.screenshot({ path: join(shots, 'growth-stage5-320.png'), fullPage: true });

    // Profile isolation: adding a second profile starts with default classic theme & no accessory
    await page5.setViewport({ width: 1024, height: 768 });
    await page5.click('#profile-chip');
    await page5.waitForSelector('#profile-dialog[open]', { visible: true });
    await page5.click('#profile-dialog-add');
    await page5.waitForSelector('#profile-editor-dialog[open]', { visible: true });
    await page5.type('#profile-name-input', '小梅');
    await page5.click('#profile-editor-save');
    await page5.waitForNavigation({ waitUntil: 'networkidle0' });
    const isolatedTheme = await page5.evaluate(() => ({
      name: document.querySelector('#profile-chip-name')?.textContent,
      theme: document.documentElement.dataset.boardTheme,
      cornerRaw: localStorage.getItem('chess-kids-corner-v1'),
    }));
    check(
      isolatedTheme.name === '小梅' && isolatedTheme.theme === 'classic',
      `切换新档案后小天地装扮未隔离：${JSON.stringify(isolatedTheme)}`,
    );
  } finally {
    await contextS5.close();
  }

  // PWA: manifest, Service Worker precache, offline card layout, and full CDP offline flow.
  const contextPwa = await browser.createBrowserContext();
  try {
    const pagePwa = await contextPwa.newPage();
    pagePwa.on('dialog', (dialog) => dialog.accept());
    pagePwa.on('pageerror', (error) => errors.push(`PWA pageerror: ${error.message}`));
    pagePwa.on('console', (message) => {
      if (message.type() !== 'error') return;
      const msg = message.text();
      // Expected network errors when verifying offline Stockfish fallback and external fonts.
      if (
        msg.includes('fonts.g') ||
        msg.includes('ERR_INTERNET_DISCONNECTED') ||
        msg.includes('Failed to load resource')
      ) {
        return;
      }
      errors.push(`PWA console: ${msg}`);
    });
    await pagePwa.setViewport({ width: 1024, height: 768 });
    await pagePwa.goto(base + '/', { waitUntil: 'domcontentloaded' });
    await pagePwa.waitForSelector('#home-view:not([hidden]) #resume', { timeout: 10000 });
    const manifestInfo = await pagePwa.evaluate(async () => {
      const link = document.querySelector('link[rel="manifest"]');
      const href = link?.getAttribute('href') || '';
      const res = href ? await fetch(href) : null;
      const data = res?.ok ? await res.json() : null;
      return { href, status: res?.status || 0, startUrl: data?.start_url, scope: data?.scope };
    });
    check(
      manifestInfo.href === 'manifest.webmanifest' &&
        manifestInfo.status === 200 &&
        manifestInfo.startUrl === './' &&
        manifestInfo.scope === './',
      `manifest.webmanifest 检查失败：${JSON.stringify(manifestInfo)}`,
    );

    const swReady = await pagePwa.evaluate(async () => {
      const reg = await navigator.serviceWorker.ready;
      const keys = await caches.keys();
      return { active: Boolean(reg.active), coreKeys: keys.filter((k) => k.startsWith('chess-kids-core-')) };
    });
    check(swReady.active && swReady.coreKeys.length === 1, `Service Worker 未建立核心缓存：${JSON.stringify(swReady)}`);

    // Check offline card UI on #growth?tab=settings at 1024px and 320px.
    await pagePwa.goto(base + '/#growth?tab=settings', { waitUntil: 'domcontentloaded' });
    await pagePwa.waitForSelector('#offline-card:not([hidden])', { timeout: 10000 });
    await pagePwa.waitForFunction(
      () => document.querySelector('#offline-essentials-detail')?.textContent?.includes('已缓存'),
      { timeout: 5000 },
    );
    const smallOffline = await targetAudit(pagePwa);
    check(!smallOffline.length, `离线缓存卡片控件小于 44×44px：${JSON.stringify(smallOffline)}`);
    await pagePwa.screenshot({ path: join(shots, 'growth-offline-desktop.png'), fullPage: true });
    await pagePwa.setViewport({ width: 320, height: 720 });
    const offlineOverflow = await pagePwa.evaluate(
      () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
    );
    check(offlineOverflow <= 1, `离线缓存卡片在 320px 横向溢出 ${offlineOverflow}px`);
    await pagePwa.screenshot({ path: join(shots, 'growth-offline-320.png'), fullPage: true });

    // Switch browser offline via CDP and verify core app, lesson, practice fallback, online notice and rules-animation.
    await pagePwa.setViewport({ width: 1024, height: 768 });
    const cdp = await pagePwa.createCDPSession();
    await cdp.send('Network.emulateNetworkConditions', {
      offline: true,
      latency: 0,
      downloadThroughput: 0,
      uploadThroughput: 0,
    });
    try {
      await pagePwa.goto(base + '/', { waitUntil: 'domcontentloaded' });
      await pagePwa.waitForSelector('#home-view:not([hidden]) #resume', { timeout: 8000 });

      await pagePwa.goto(base + '/?lesson=rook-vertical', { waitUntil: 'domcontentloaded' });
      await pagePwa.waitForSelector('#board [data-square="a5"]', { timeout: 8000 });
      await pagePwa.click('#board [data-square="a1"]');
      await pagePwa.click('#board [data-square="a5"]');
      const offlineMoved = await pagePwa.$eval('#board [data-square="a5"]', (el) =>
        Boolean(el.querySelector('.piece')),
      );
      check(offlineMoved, '离线状态下无法完成第一关走子');

      await pagePwa.goto(base + '/#practice', { waitUntil: 'domcontentloaded' });
      await pagePwa.waitForSelector('#practice-start', { timeout: 8000 });
      await pagePwa.click('input[name="practice-combo"][value="try"]');
      await pagePwa.click('#practice-start');
      await pagePwa.waitForSelector('#practice-board [data-square="e2"]', { timeout: 8000 });
      await pagePwa.click('#practice-board [data-square="e2"]');
      await pagePwa.click('#practice-board [data-square="e4"]');
      await pagePwa.waitForFunction(
        () => {
          const saved = JSON.parse(localStorage.getItem('chess-kids-game-v1') || 'null');
          return saved?.moves?.length >= 2;
        },
        { timeout: 15000 },
      );

      await pagePwa.goto(base + '/#online', { waitUntil: 'domcontentloaded' });
      await pagePwa.waitForSelector('#online-offline-note:not([hidden])', { timeout: 5000 });
      const offlineNotice = await pagePwa.$eval('#online-offline-note', (el) => el.textContent.trim());
      check(offlineNotice.includes('离线'), `离线联机页未显示离线提示：${offlineNotice}`);

      await pagePwa.goto(base + '/rules-animation.html', { waitUntil: 'domcontentloaded' });
      await pagePwa.waitForSelector('#title', { timeout: 8000 });
      const animTitle = await pagePwa.$eval('#title', (el) => el.textContent.trim());
      check(animTitle.length > 0, '离线状态下规则动画页未能渲染标题');
    } finally {
      await cdp.send('Network.emulateNetworkConditions', {
        offline: false,
        latency: 0,
        downloadThroughput: -1,
        uploadThroughput: -1,
      });
      await cdp.detach();
    }
  } finally {
    await contextPwa.close();
  }

  // Aesthetic Phase 3 Batch 1: Day/Night dual atmosphere, companion portrait
  // medallion in night mode, 5 board themes (meadow/theater), ceremony stamp.
  const contextAesthetic1 = await browser.createBrowserContext();
  try {
    const pageA = await contextAesthetic1.newPage();
    pageA.on('pageerror', (error) => errors.push(`Aesthetic1 pageerror: ${error.message}`));
    await pageA.setViewport({ width: 1024, height: 768 });
    await pageA.goto(base + '/', { waitUntil: 'domcontentloaded' });
    await pageA.waitForSelector('#theme-toggle svg', { timeout: 10000 });
    check(
      (await pageA.evaluate(() => document.documentElement.dataset.appearance)) === 'day',
      '默认阅读氛围应为白昼博物书（day）',
    );
    const toggleBox = await pageA.$eval('#theme-toggle', (el) => {
      const r = el.getBoundingClientRect();
      return { w: r.width, h: r.height };
    });
    check(toggleBox.w >= 44 && toggleBox.h >= 44, `昼夜切换按钮点击区不足 44×44：${toggleBox.w}×${toggleBox.h}`);

    // Toggle to night mode via masthead button and verify persistence across reload.
    await pageA.click('#theme-toggle');
    check(
      (await pageA.evaluate(() => document.documentElement.dataset.appearance)) === 'night',
      '点击顶栏按钮后未切换到夜课剧场（night）',
    );
    check(
      (await pageA.$eval('meta[name="theme-color"]', (el) => el.getAttribute('content'))) === '#0b1512',
      '夜课模式下 theme-color 未切换为 #0b1512',
    );
    await pageA.reload({ waitUntil: 'domcontentloaded' });
    await pageA.waitForSelector('#home-view:not([hidden]) #resume', { timeout: 10000 });
    await pageA.waitForSelector('#theme-toggle svg', { timeout: 10000 });
    check(
      (await pageA.evaluate(() => document.documentElement.dataset.appearance)) === 'night',
      '刷新后夜课模式未保持',
    );
    await pageA.screenshot({ path: join(shots, 'home-night-1024.png'), fullPage: true });

    // 320px narrow phone in night mode: zero horizontal overflow and masthead stays tidy.
    await pageA.setViewport({ width: 320, height: 640 });
    const nightOverflow320 = await pageA.evaluate(
      () => document.documentElement.scrollWidth > document.documentElement.clientWidth,
    );
    check(!nightOverflow320, '夜课模式 320px 首页出现横向溢出');
    await pageA.screenshot({ path: join(shots, 'home-night-320.png'), fullPage: true });

    // Unlock 10 lessons to verify meadow (1) & theater (10) board themes and ceremony stamp.
    await pageA.setViewport({ width: 1024, height: 768 });
    await pageA.evaluate(() => {
      const ids = [
        'board-basics',
        'take-turns',
        'rook-vertical',
        'rook-horizontal',
        'rook-capture',
        'bishop-diagonal',
        'bishop-capture',
        'knight-jump',
        'knight-capture',
        'queen-movement',
      ];
      for (const id of ids) {
        const key = id === 'rook-vertical' ? 'chess-kids-lesson-v1' : `chess-kids-lesson-v1:${id}`;
        localStorage.setItem(
          key,
          JSON.stringify({
            version: 3,
            phase: 'check',
            started: true,
            moves: [],
            errors: 0,
            progress: { hintLevel: 0, practiceDone: true, checks: [true], interval: 1, dueDay: 99999 },
          }),
        );
      }
    });

    // Growth view in night mode: reload so session reads seeded records; check 5 themes + synced appearance.
    await pageA.goto(base + '/#growth', { waitUntil: 'domcontentloaded' });
    await pageA.reload({ waitUntil: 'domcontentloaded' });
    await pageA.waitForSelector('#corner-themes .corner-btn', { timeout: 10000 });
    const themeIds = await pageA.$$eval('#corner-themes .corner-btn', (nodes) => nodes.map((n) => n.dataset.theme));
    check(
      JSON.stringify(themeIds) === JSON.stringify(['classic', 'meadow', 'walnut', 'theater', 'slate']),
      `棋盘风格列表不符预期：${JSON.stringify(themeIds)}`,
    );
    check(
      (await pageA.$eval('#corner-appearances [data-appearance="night"]', (el) => el.getAttribute('aria-pressed'))) ===
        'true',
      '小天地中的夜课选项未与顶栏状态同步',
    );
    await pageA.screenshot({ path: join(shots, 'growth-night-1024.png'), fullPage: true });

    // Select theater board theme and inspect lesson in night mode (medallion + ceremony stamp).
    await pageA.click('#corner-themes [data-theme="theater"]');
    await pageA.goto(base + '/?lesson=rook-vertical', { waitUntil: 'domcontentloaded' });
    await pageA.waitForSelector('#lesson-view:not([hidden]) #board [data-square="a1"]', { timeout: 10000 });
    check(
      (await pageA.evaluate(() => document.documentElement.dataset.boardTheme)) === 'theater',
      '未能切换到夜课剧场（theater）棋盘主题',
    );
    const nightCompanionBlend = await pageA.$eval('#lesson-companion-face', (el) => getComputedStyle(el).mixBlendMode);
    check(
      nightCompanionBlend === 'normal',
      `夜课模式下豆豆头像未切换肖像圆章（mix-blend-mode=${nightCompanionBlend}）`,
    );
    const stampVisible = await pageA.$eval('#lesson-stamp', (el) => !el.hidden && el.textContent.trim().length > 0);
    check(stampVisible, '已掌握关卡未显示通关印章 #lesson-stamp');
    await new Promise((resolve) => setTimeout(resolve, 200));
    await pageA.screenshot({ path: join(shots, 'lesson-night-theater.png'), fullPage: true });

    // Switch back to daylight + meadow sunny wood board theme for comparison shot.
    await pageA.click('#theme-toggle');
    await pageA.goto(base + '/#growth', { waitUntil: 'domcontentloaded' });
    await pageA.waitForSelector('#corner-themes [data-theme="meadow"]', { timeout: 10000 });
    await pageA.click('#corner-themes [data-theme="meadow"]');
    await pageA.goto(base + '/?lesson=rook-vertical', { waitUntil: 'domcontentloaded' });
    await pageA.waitForSelector('#lesson-view:not([hidden]) #board [data-square="a1"]', { timeout: 10000 });
    check(
      (await pageA.evaluate(() => document.documentElement.dataset.boardTheme)) === 'meadow',
      '未能切换到阳光木作（meadow）棋盘主题',
    );
    await new Promise((resolve) => setTimeout(resolve, 200));
    await pageA.screenshot({ path: join(shots, 'lesson-day-meadow.png'), fullPage: true });

    // Night mode practice setup + opponent portraits verification.
    await pageA.click('#theme-toggle');
    await pageA.goto(base + '/#practice', { waitUntil: 'domcontentloaded' });
    await pageA.waitForSelector('#practice-setup:not([hidden]) #practice-start', { timeout: 10000 });
    await pageA.waitForFunction(
      () =>
        document.querySelectorAll('#practice-combos .opponent-portrait').length === 6 &&
        [...document.querySelectorAll('#practice-combos .opponent-portrait')].every(
          (img) => img.complete && img.naturalWidth >= 200,
        ),
      { timeout: 10000 },
    );
    const opponentImages = await pageA.$$eval('#practice-combos .opponent-portrait', (imgs) =>
      imgs.map((img) => ({ src: img.getAttribute('src'), complete: img.complete, w: img.naturalWidth })),
    );
    check(
      opponentImages.length === 6 && opponentImages.every((item) => item.complete && item.w >= 200),
      `六位具名对手微缩立绘未正确加载：${JSON.stringify(opponentImages)}`,
    );
    await new Promise((resolve) => setTimeout(resolve, 200));
    await pageA.screenshot({ path: join(shots, 'practice-night-1024.png'), fullPage: true });

    // Batch 3 daylight checks: practice opponent cards + growth gallery (6 codex art + 3D flip diagram + 12 sculpted SVG badges).
    await pageA.click('#theme-toggle');
    await new Promise((resolve) => setTimeout(resolve, 180));
    await pageA.screenshot({ path: join(shots, 'practice-day-opponents.png'), fullPage: true });

    await pageA.goto(base + '/#growth', { waitUntil: 'domcontentloaded' });
    await pageA.waitForSelector('#codex-grid .codex-art', { timeout: 10000 });
    await pageA.waitForFunction(
      () =>
        document.querySelectorAll('#codex-grid .codex-art').length === 6 &&
        [...document.querySelectorAll('#codex-grid .codex-art')].every(
          (img) => img.complete && img.naturalWidth >= 200,
        ),
      { timeout: 10000 },
    );
    const galleryArt = await pageA.evaluate(() => ({
      codexArts: [...document.querySelectorAll('#codex-grid .codex-art')].filter(
        (i) => i.complete && i.naturalWidth >= 200,
      ).length,
      badgeMedals: document.querySelectorAll('#badges-grid .badge-medal-svg').length,
    }));
    check(galleryArt.codexArts === 6, `棋子图鉴 6 张微缩版画未全部加载（实际 ${galleryArt.codexArts}）`);
    check(galleryArt.badgeMedals === 12, `成长徽章应渲染 12 枚实体矢量勋章（实际 ${galleryArt.badgeMedals}）`);
    await pageA.click('#codex-grid .codex-card[data-piece="r"] .codex-toggle');
    const codexFlipped = await pageA.evaluate(
      () =>
        document.querySelector('#codex-grid .codex-card[data-piece="r"]')?.classList.contains('is-flipped') &&
        Boolean(document.querySelector('#codex-back-r .codex-diagram-svg')),
    );
    check(codexFlipped, '棋子图鉴翻面后未显示 5×5 微缩走法棋盘');
    await new Promise((resolve) => setTimeout(resolve, 280));
    await pageA.screenshot({ path: join(shots, 'growth-gallery-day-1024.png'), fullPage: true });

    // Switch back to night for Batch 2 tab assertions + night gallery screenshot.
    await pageA.click('#theme-toggle');
    await new Promise((resolve) => setTimeout(resolve, 180));
    await pageA.screenshot({ path: join(shots, 'growth-gallery-night-1024.png'), fullPage: true });

    // Batch 2: Growth 3-tab gallery (keyboard navigation + brass segmented volume + 320px audit).
    await pageA.waitForSelector('#growth-tab-gallery', { timeout: 10000 });
    await pageA.focus('#growth-tab-gallery');
    await pageA.keyboard.press('ArrowRight');
    const progressActive = await pageA.evaluate(
      () =>
        document.querySelector('#growth-tab-progress')?.getAttribute('aria-selected') === 'true' &&
        document.querySelector('#growth-panel-gallery')?.hidden === true &&
        document.querySelector('#growth-panel-progress')?.hidden === false,
    );
    check(progressActive, '成长页书签方向键切换至「足迹与错题」失败');
    await pageA.keyboard.press('ArrowRight');
    const settingsActive = await pageA.evaluate(
      () =>
        document.querySelector('#growth-tab-settings')?.getAttribute('aria-selected') === 'true' &&
        document.querySelector('#growth-panel-settings')?.hidden === false,
    );
    check(settingsActive, '成长页书签方向键切换至「设置与家长」失败');
    await pageA.click('#sfx-volume-segments [data-tier="high"]');
    const segSynced = await pageA.evaluate(
      () =>
        document.querySelector('#sfx-volume')?.value === 'high' &&
        document.querySelector('#sfx-volume-segments [data-tier="high"]')?.getAttribute('aria-pressed') === 'true',
    );
    check(segSynced, '黄铜三档音量刻度按钮未与音效音量同步');
    await new Promise((resolve) => setTimeout(resolve, 180));
    await pageA.screenshot({ path: join(shots, 'growth-settings-night-1024.png'), fullPage: true });

    // Daylight Home Desk + Growth Settings tab at 1024px and 320px.
    await pageA.click('#theme-toggle');
    await new Promise((resolve) => setTimeout(resolve, 180));
    await pageA.screenshot({ path: join(shots, 'growth-settings-day-1024.png'), fullPage: true });
    await pageA.setViewport({ width: 320, height: 720 });
    const settingsOverflow320 = await pageA.evaluate(
      () => document.documentElement.scrollWidth > document.documentElement.clientWidth,
    );
    check(!settingsOverflow320, '成长页设置书签在 320px 出现横向溢出');
    const smallSettings320 = await targetAudit(pageA);
    check(!smallSettings320.length, `成长页设置书签在 320px 有控件小于 44×44：${JSON.stringify(smallSettings320)}`);
    await pageA.screenshot({ path: join(shots, 'growth-settings-day-320.png'), fullPage: true });
    await pageA.setViewport({ width: 1024, height: 768 });
    await pageA.goto(base + '/', { waitUntil: 'domcontentloaded' });
    await pageA.waitForSelector('#home-view:not([hidden]) .home-desk', { timeout: 10000 });
    await pageA.screenshot({ path: join(shots, 'home-desk-day-1024.png'), fullPage: true });
  } finally {
    await contextAesthetic1.close();
  }

  // Wave 1 (W1 + W2): Offline Pass & Play family match, invite link prefill,
  // and board SVG causal arrows + 1-second counter-capture preview in day & night.
  const contextWave1 = await browser.createBrowserContext();
  try {
    const pageW = await contextWave1.newPage();
    await pageW.setBypassServiceWorker(true);
    pageW.on('dialog', (dialog) => dialog.accept());
    pageW.on('pageerror', (error) => errors.push(`Wave1 pageerror: ${error.message}`));
    pageW.on('console', (message) => {
      if (message.type() === 'error') {
        errors.push(`Wave1 console: ${message.text()} @ ${message.location()?.url || '?'}`);
      }
    });

    // W1: #online?mode=family opens local face-to-face tab by default.
    await pageW.setViewport({ width: 1024, height: 768 });
    await pageW.goto(base + '/#online?mode=family', { waitUntil: 'networkidle0' });
    await pageW.waitForSelector('#online-panel-local:not([hidden]) #local-start', { timeout: 10000 });
    const familySetupState = await pageW.evaluate(() => ({
      localSelected: document.querySelector('#online-tab-local')?.getAttribute('aria-selected'),
      remoteHidden: document.querySelector('#online-panel-remote')?.hidden,
      hasCopyLinkBtn: Boolean(document.querySelector('#online-copy-link')),
    }));
    check(
      familySetupState.localSelected === 'true' && familySetupState.remoteHidden === true,
      `#online?mode=family 应默认选中同屏亲子页签：${JSON.stringify(familySetupState)}`,
    );
    check(familySetupState.hasCopyLinkBtn, '联机等待页缺少「复制邀请链接」按钮 #online-copy-link');
    const smallLocalSetup = await targetAudit(pageW);
    check(!smallLocalSetup.length, `同屏亲子设置页控件小于 44×44px：${JSON.stringify(smallLocalSetup)}`);

    // 320px narrow phone check on local setup.
    await pageW.setViewport({ width: 320, height: 680 });
    const localSetupOverflow320 = await pageW.evaluate(
      () => document.documentElement.scrollWidth > document.documentElement.clientWidth,
    );
    check(!localSetupOverflow320, '同屏亲子设置页在 320px 出现横向溢出');

    // Start face-to-face game with parent no-queen handicap, play 2 plies, inspect 180deg pieces, undo.
    await pageW.setViewport({ width: 1024, height: 768 });
    await pageW.click('#local-orientations input[value="face-to-face"]');
    await pageW.click('#local-handicaps input[value="no-queen"]');
    await pageW.click('#local-start');
    await pageW.waitForSelector('#local-game:not([hidden]) #local-board [data-square="e2"]', { timeout: 10000 });
    const localGameInit = await pageW.evaluate(() => {
      const boardEl = document.querySelector('#local-board');
      const d8Piece = boardEl?.querySelector('[data-square="d8"] .piece');
      const blackPiece = boardEl?.querySelector('.piece.black-piece');
      return {
        faceToFace: boardEl?.classList.contains('face-to-face'),
        d8HasPiece: Boolean(d8Piece),
        blackTransform: blackPiece ? getComputedStyle(blackPiece).transform : '',
      };
    });
    check(localGameInit.faceToFace, '面对面模式下 #local-board 未添加 face-to-face 类');
    check(!localGameInit.d8HasPiece, '家长让一后开局应移除黑后 d8');
    check(
      localGameInit.blackTransform === 'matrix(-1, 0, 0, -1, 0, 0)',
      `面对面模式黑方棋子应旋转 180°（实际 ${localGameInit.blackTransform}）`,
    );
    await pageW.click('#local-board [data-square="e2"]');
    await pageW.click('#local-board [data-square="e4"]');
    await pageW.click('#local-board [data-square="e7"]');
    await pageW.click('#local-board [data-square="e5"]');
    const savedLocalMoves = await pageW.evaluate(() => {
      const saved = JSON.parse(localStorage.getItem('chess-kids-local-match-v1') || 'null');
      return saved?.moves?.length || 0;
    });
    check(savedLocalMoves === 2, `同屏亲子对弈走两步后应落盘 2 步（实际 ${savedLocalMoves}）`);
    await pageW.screenshot({ path: join(shots, 'w1-local-face-to-face-day.png'), fullPage: true });
    await pageW.click('#theme-toggle');
    await new Promise((resolve) => setTimeout(resolve, 180));
    await pageW.screenshot({ path: join(shots, 'w1-local-face-to-face-night.png'), fullPage: true });
    await pageW.click('#theme-toggle');
    await pageW.click('#local-undo');
    const afterUndoMoves = await pageW.evaluate(() => {
      const saved = JSON.parse(localStorage.getItem('chess-kids-local-match-v1') || 'null');
      return saved?.moves?.length || 0;
    });
    check(afterUndoMoves === 1, `同屏亲子悔棋后应剩 1 步（实际 ${afterUndoMoves}）`);

    // W1: Invite link query param prefill & focus join button.
    await pageW.goto(base + '/#online?room=K7M9P2&mode=family', { waitUntil: 'networkidle0' });
    await pageW.waitForSelector('#online-panel-remote:not([hidden]) #online-room', { timeout: 10000 });
    const inviteState = await pageW.evaluate(() => ({
      remoteSelected: document.querySelector('#online-tab-remote')?.getAttribute('aria-selected'),
      roomValue: document.querySelector('#online-room')?.value,
      focusedId: document.activeElement?.id,
    }));
    check(
      inviteState.remoteSelected === 'true' &&
        inviteState.roomValue === 'K7M9P2' &&
        inviteState.focusedId === 'online-join',
      `联机邀请链接未自动切至联机页、填码并聚焦加入按钮：${JSON.stringify(inviteState)}`,
    );

    // W2: Board SVG causal danger arrow + 1-second counter-capture preview in day & night.
    await pageW.goto(base + '/?lesson=safe-capture', { waitUntil: 'networkidle0' });
    await pageW.waitForSelector('#lesson-view:not([hidden]) #board [data-square="d1"]', { timeout: 10000 });
    await pageW.click('#board [data-square="d1"]');
    await pageW.click('#board [data-square="d3"]');
    await pageW.waitForSelector('#board > .board-causal-svg', { timeout: 5000 });
    const causalDay = await pageW.evaluate(() => {
      const svg = document.querySelector('#board > .board-causal-svg');
      const btn = document.querySelector('#lesson-counter-demo');
      return {
        kind: svg?.dataset?.kind || '',
        arrowCount: svg?.querySelectorAll('line, path').length || 0,
        demoVisible: Boolean(btn && !btn.hidden),
      };
    });
    check(
      causalDay.kind === 'hang' && causalDay.arrowCount >= 1 && causalDay.demoVisible,
      `不安全吃子未显示因果红箭头与「看反例」按钮：${JSON.stringify(causalDay)}`,
    );
    await new Promise((resolve) => setTimeout(resolve, 220));
    await pageW.screenshot({ path: join(shots, 'w2-causal-day.png'), fullPage: true });

    // Play 1-second counter-capture demo and confirm real board restores cleanly without saving moves.
    await pageW.click('#lesson-counter-demo');
    await new Promise((resolve) => setTimeout(resolve, 1400));
    const afterDemo = await pageW.evaluate(() => {
      const d1HasQueen = Boolean(document.querySelector('#board [data-square="d1"] .piece'));
      const d3HasPawn = Boolean(document.querySelector('#board [data-square="d3"] .piece'));
      const saved = JSON.parse(localStorage.getItem('chess-kids-lesson-v1:safe-capture') || 'null');
      return { d1HasQueen, d3HasPawn, moves: saved?.moves?.length || 0 };
    });
    check(
      afterDemo.d1HasQueen && afterDemo.d3HasPawn && afterDemo.moves === 0,
      `反例演练结束后未无损复原棋盘：${JSON.stringify(afterDemo)}`,
    );

    // Night mode causal arrow verification.
    await pageW.click('#theme-toggle');
    await pageW.click('#board [data-square="d1"]');
    await pageW.click('#board [data-square="d3"]');
    await pageW.waitForSelector('#board > .board-causal-svg', { timeout: 5000 });
    await new Promise((resolve) => setTimeout(resolve, 120));
    await pageW.screenshot({ path: join(shots, 'w2-causal-night.png'), fullPage: true });
  } finally {
    await contextWave1.close();
  }

  // Wave 2 (W3 + W5-B): Interactive review retry dialog, game-mistake notebook ->
  // drill playback loop, and 6-story Famous Game Shelf + Opera Game interactive stage.
  const contextWave2 = await browser.createBrowserContext();
  try {
    const pageW2 = await contextWave2.newPage();
    await pageW2.setBypassServiceWorker(true);
    pageW2.on('dialog', (dialog) => dialog.accept());
    pageW2.on('pageerror', (error) => errors.push(`Wave2 pageerror: ${error.message}`));
    pageW2.on('console', (message) => {
      if (message.type() === 'error') {
        errors.push(`Wave2 console: ${message.text()} @ ${message.location()?.url || '?'}`);
      }
    });

    await pageW2.setViewport({ width: 1024, height: 768 });
    await pageW2.goto(base + '/', { waitUntil: 'networkidle0' });

    // Seed a finished practice game with a missed-mate blunder (Scholar's mate h5->f7#).
    await pageW2.evaluate(() => {
      const history = {
        version: 1,
        games: [
          {
            id: 'w3-seed-game',
            endedAt: '2026-12-29T07:00:00.000Z',
            settings: { side: 'w', assistance: 'try', level: 2 },
            result: { winner: 'w', reason: 'checkmate' },
            moves: [
              { from: 'e2', to: 'e4' },
              { from: 'e7', to: 'e5' },
            ],
            review: [],
            highlights: [],
            analysis: [
              {
                grade: 'blunder',
                kind: 'missed-mate',
                fen: 'r1bqkb1r/pppp1ppp/2n2n2/4p2Q/2B1P3/8/PPPP1PPP/RNB1K1NR w KQkq - 4 4',
                played: { from: 'h5', to: 'h6' },
                suggested: { from: 'h5', to: 'f7' },
                loss: 900,
                completedDepth: 10,
              },
            ],
          },
        ],
      };
      localStorage.setItem('chess-kids-practice-history-v1', JSON.stringify(history));
    });

    // W3: Growth -> Progress history buttons, add to mistakes, interactive retry dialog (day & night).
    await pageW2.goto(base + '/#growth?tab=progress', { waitUntil: 'networkidle0' });
    await pageW2.waitForSelector('#practice-history .history-analysis-item .analysis-retry-btn', { timeout: 10000 });
    const smallProgress = await targetAudit(pageW2);
    check(!smallProgress.length, `W3 复盘历史页控件小于 44×44px：${JSON.stringify(smallProgress)}`);

    await pageW2.click('#practice-history .history-analysis-item .analysis-mistake-btn');
    await pageW2.waitForSelector('#mistakes-list li.mistake-row[data-source="game"]', { timeout: 5000 });
    const mistakeRowState = await pageW2.evaluate(() => ({
      btnDisabled: Boolean(
        document.querySelector('#practice-history .history-analysis-item .analysis-mistake-btn')?.disabled,
      ),
      rowCount: document.querySelectorAll('#mistakes-list li.mistake-row[data-source="game"]').length,
    }));
    check(
      mistakeRowState.btnDisabled && mistakeRowState.rowCount === 1,
      `点击收进错题本未生成实战错题行：${JSON.stringify(mistakeRowState)}`,
    );

    await pageW2.click('#practice-history .history-analysis-item .analysis-retry-btn');
    await pageW2.waitForFunction(() => document.querySelector('#review-retry-dialog')?.open, { timeout: 5000 });
    await pageW2.waitForSelector('#retry-board > .board-causal-svg', { timeout: 5000 });
    await new Promise((resolve) => setTimeout(resolve, 220));
    await pageW2.screenshot({ path: join(shots, 'w3-retry-dialog-day.png'), fullPage: true });

    // Playing the original mistake gently rejects; playing Qxf7# solves and stamps "已修正".
    await pageW2.click('#retry-board [data-square="h5"]');
    await pageW2.click('#retry-board [data-square="h6"]');
    const sameMistakeState = await pageW2.evaluate(() => ({
      feedback: document.querySelector('#retry-feedback')?.textContent || '',
      stampHidden: Boolean(document.querySelector('#retry-stamp')?.hidden),
    }));
    check(
      sameMistakeState.feedback.includes('h5-h6') && sameMistakeState.stampHidden,
      `复盘重走原失误未给出温和提醒：${JSON.stringify(sameMistakeState)}`,
    );

    await pageW2.click('#retry-board [data-square="h5"]');
    await pageW2.click('#retry-board [data-square="f7"]');
    const solvedRetry = await pageW2.evaluate(() => ({
      stampHidden: Boolean(document.querySelector('#retry-stamp')?.hidden),
      stampText: document.querySelector('#retry-stamp')?.textContent || '',
      hasOverlay: Boolean(document.querySelector('#retry-board > .board-causal-svg')),
    }));
    check(
      !solvedRetry.stampHidden && solvedRetry.stampText.includes('已修正') && solvedRetry.hasOverlay,
      `复盘重走走对将死后未显示「已修正」印章与金色箭头：${JSON.stringify(solvedRetry)}`,
    );
    await pageW2.click('#retry-close');
    await pageW2.waitForFunction(() => !document.querySelector('#review-retry-dialog')?.open, { timeout: 5000 });
    const fixedBadgeShown = await pageW2.evaluate(() =>
      Boolean(document.querySelector('#practice-history .history-analysis-item .review-fixed-badge')),
    );
    check(fixedBadgeShown, '关闭互动复盘弹窗后历史卡片未显示「已修正」徽标');

    // Night mode Retry Dialog visual capture.
    await pageW2.click('#theme-toggle');
    await pageW2.click('#practice-history .history-analysis-item .analysis-retry-btn');
    await pageW2.waitForFunction(() => document.querySelector('#review-retry-dialog')?.open, { timeout: 5000 });
    await new Promise((resolve) => setTimeout(resolve, 220));
    await pageW2.screenshot({ path: join(shots, 'w3-retry-dialog-night.png'), fullPage: true });
    await pageW2.click('#retry-close');
    await pageW2.click('#theme-toggle');

    // Launch game mistake inside #drill-view and solve cleanly.
    await pageW2.click('#mistakes-list li.mistake-row[data-source="game"] .mistake-review-btn');
    await pageW2.waitForSelector('#drill-view:not([hidden]) #drill-board [data-square="h5"]', { timeout: 10000 });
    const drillGameInit = await pageW2.evaluate(() => ({
      badge: document.querySelector('#drill-badge')?.textContent || '',
      hasCausal: Boolean(document.querySelector('#drill-board > .board-causal-svg')),
    }));
    check(
      drillGameInit.badge.includes('实战错题') && drillGameInit.hasCausal,
      `实战错题进入每日练习舞台未显示徽标或因果箭头：${JSON.stringify(drillGameInit)}`,
    );
    await pageW2.click('#drill-board [data-square="h5"]');
    await pageW2.click('#drill-board [data-square="f7"]');
    const drillGameSolved = await pageW2.evaluate(() => !document.querySelector('#drill-next')?.hidden);
    check(drillGameSolved, '实战错题在每日练习舞台走对后未点亮「下一题/完成」按钮');

    // W5-B: Famous-Game Storybook Shelf in #courses & complete Morphy's 1858 Opera Game!
    await pageW2.goto(base + '/#courses', { waitUntil: 'networkidle0' });
    await pageW2.waitForSelector('#stories-shelf-grid .story-card', { timeout: 10000 });
    const shelfCount = await pageW2.$$eval('#stories-shelf-grid .story-card', (nodes) => nodes.length);
    check(shelfCount === 6, `名局故事馆应展示 6 篇故事卡片（实际 ${shelfCount}）`);

    await pageW2.click('#stories-shelf-grid .story-card[data-story-id="opera-game"] a');
    await pageW2.waitForSelector('#story-view:not([hidden]) #story-board [data-square="e1"]', { timeout: 10000 });
    await pageW2.click('#story-hint');
    await pageW2.waitForSelector('#story-board > .board-causal-svg', { timeout: 5000 });
    await new Promise((resolve) => setTimeout(resolve, 220));
    await pageW2.screenshot({ path: join(shots, 'w5b-story-opera-day.png'), fullPage: true });

    // Chapter 1: O-O-O (e1 -> c1)
    await pageW2.click('#story-board [data-square="e1"]');
    await pageW2.click('#story-board [data-square="c1"]');
    await pageW2.waitForSelector('#story-next:not([hidden])', { timeout: 5000 });
    await pageW2.click('#story-next');

    // Chapter 2: Bxd7+ (b5 -> d7)
    await pageW2.waitForSelector('#story-board [data-square="b5"]', { timeout: 5000 });
    await pageW2.click('#story-board [data-square="b5"]');
    await pageW2.click('#story-board [data-square="d7"]');
    await pageW2.waitForSelector('#story-next:not([hidden])', { timeout: 5000 });
    await pageW2.click('#story-next');

    // Chapter 3: Qb8+! (Nxb8 forced) then Rd8#!
    await pageW2.waitForSelector('#story-board [data-square="b3"]', { timeout: 5000 });
    await pageW2.click('#story-board [data-square="b3"]');
    await pageW2.click('#story-board [data-square="b8"]');
    await pageW2.click('#story-board [data-square="d1"]');
    await pageW2.click('#story-board [data-square="d8"]');
    const operaDone = await pageW2.evaluate(() => ({
      stampHidden: Boolean(document.querySelector('#story-stamp')?.hidden),
      hasCausal: Boolean(document.querySelector('#story-board > .board-causal-svg')),
    }));
    check(
      !operaDone.stampHidden && operaDone.hasCausal,
      `歌剧院名局三幕全部通解后未显示「读完」印章与金色箭头：${JSON.stringify(operaDone)}`,
    );

    // Night mode story completion screenshot & 320px narrow mobile audit.
    await pageW2.click('#theme-toggle');
    await new Promise((resolve) => setTimeout(resolve, 220));
    await pageW2.screenshot({ path: join(shots, 'w5b-story-opera-night.png'), fullPage: true });

    await pageW2.setViewport({ width: 320, height: 680 });
    const storyOverflow320 = await pageW2.evaluate(
      () => document.documentElement.scrollWidth > document.documentElement.clientWidth,
    );
    check(!storyOverflow320, '名局故事页在 320px 出现横向溢出');

    // Wave 3 (W4): 6 mini-practice scenarios + 6 smooth-gradient opponents.
    await pageW2.setViewport({ width: 1024, height: 768 });
    await pageW2.goto(base + '/#practice', { waitUntil: 'networkidle0' });
    await pageW2.click('#theme-toggle');
    await pageW2.waitForSelector('#practice-setup:not([hidden]) #practice-mode-mini', { timeout: 10000 });
    const sixNames = await pageW2.$eval('#practice-combos', (el) => el.textContent || '');
    for (const name of ['迷糊小芽', '慢悠悠小驹', '书卷小鸮', '思思象骑士', '疾风铁马', '石铁高塔卫']) {
      check(sixNames.includes(name), `W4 陪练设置页缺少对手：${name}`);
    }
    await pageW2.click('#practice-mode-mini');
    await pageW2.waitForSelector('#practice-scenario-group:not([hidden]) .scenario-card', { timeout: 5000 });
    const scenarioCount = await pageW2.$$eval('#practice-scenarios .scenario-card', (nodes) => nodes.length);
    check(scenarioCount === 6, `W4 热身小实战应展示 6 个场景（实际 ${scenarioCount}）`);
    const smallW4Setup = await targetAudit(pageW2);
    check(!smallW4Setup.length, `W4 陪练热身设置页控件小于 44×44px：${JSON.stringify(smallW4Setup)}`);
    await new Promise((resolve) => setTimeout(resolve, 180));
    await pageW2.screenshot({ path: join(shots, 'w4-mini-setup-day.png'), fullPage: true });

    // Start two-rooks scenario against Scholar Owl (owl) and play a move.
    await pageW2.click('#practice-scenarios input[value="two-rooks"]');
    await pageW2.click('#practice-combos input[value="owl"]');
    await pageW2.click('#practice-start');
    await pageW2.waitForSelector('#practice-game:not([hidden]) #practice-board [data-square="a1"]', {
      timeout: 10000,
    });
    const twoRooksState = await pageW2.evaluate(() => ({
      caption: document.querySelector('#practice-caption')?.textContent || '',
      hasA1: Boolean(document.querySelector('#practice-board [data-square="a1"] .piece')),
      hasH1: Boolean(document.querySelector('#practice-board [data-square="h1"] .piece')),
      hasD1: Boolean(document.querySelector('#practice-board [data-square="d1"] .piece')),
      undoText: document.querySelector('#practice-undo')?.textContent || '',
    }));
    check(
      twoRooksState.caption.includes('双车推土机') &&
        twoRooksState.caption.includes('书卷小鸮') &&
        twoRooksState.hasA1 &&
        twoRooksState.hasH1 &&
        !twoRooksState.hasD1 &&
        twoRooksState.undoText.includes('5'),
      `双车推土机 + 书卷小鸮开局状态不符：${JSON.stringify(twoRooksState)}`,
    );
    await pageW2.click('#practice-board [data-square="a1"]');
    await pageW2.click('#practice-board [data-square="a4"]');
    await pageW2.waitForFunction(
      () => {
        const saved = JSON.parse(localStorage.getItem('chess-kids-game-v1') || 'null');
        return saved?.moves?.length >= 2;
      },
      { timeout: 15000 },
    );
    await pageW2.screenshot({ path: join(shots, 'w4-mini-two-rooks-day.png'), fullPage: true });

    // Opening-center scenario against Sprout Pawn in night mode: 4 center squares guided.
    await pageW2.click('#practice-change-setup');
    await pageW2.waitForSelector('#practice-setup:not([hidden])', { timeout: 5000 });
    await pageW2.click('#theme-toggle');
    await pageW2.click('#practice-mode-mini');
    await pageW2.click('#practice-scenarios input[value="opening-center"]');
    await pageW2.click('#practice-combos input[value="sprout"]');
    await pageW2.click('#practice-start');
    await pageW2.waitForSelector('#practice-game:not([hidden]) #practice-board .center-guide', { timeout: 10000 });
    const centerGuides = await pageW2.$$eval('#practice-board .center-guide', (nodes) =>
      nodes.map((n) => n.dataset.square).sort(),
    );
    check(
      JSON.stringify(centerGuides) === JSON.stringify(['d4', 'd5', 'e4', 'e5']),
      `开局占中心应高亮中心四格（实际 ${JSON.stringify(centerGuides)}）`,
    );
    await new Promise((resolve) => setTimeout(resolve, 180));
    await pageW2.screenshot({ path: join(shots, 'w4-opening-center-night.png'), fullPage: true });

    await pageW2.setViewport({ width: 320, height: 680 });
    await pageW2.click('#practice-change-setup');
    await pageW2.waitForSelector('#practice-setup:not([hidden])', { timeout: 5000 });
    const w4Overflow320 = await pageW2.evaluate(
      () => document.documentElement.scrollWidth > document.documentElement.clientWidth,
    );
    check(!w4Overflow320, 'W4 陪练设置页在 320px 出现横向溢出');
  } finally {
    await contextWave2.close();
  }

  check(!errors.length, `页面报错：${errors.join('；')}`);
} finally {
  await contextT?.close();
  await contextP?.close();
  if (downloadDir) rmSync(downloadDir, { recursive: true, force: true });
  await contextF?.close();
  await contextV?.close();
  await contextD?.close();
  await contextS?.close();
  await contextC?.close();
  await contextB?.close();
  await browser?.close();
  await relay.close();
  await new Promise((resolve) => server.close(resolve));
}

if (failures.length) {
  console.error('界面检查失败：');
  for (const failure of failures) console.error(`- ${failure}`);
  process.exit(1);
}
console.log(`界面检查通过。截图位于 ${shots}`);
