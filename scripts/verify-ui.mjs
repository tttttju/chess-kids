// Browser smoke check for layout, map, companion, keyboard play, practice and the online match.
// Usage: npm run verify:ui   (needs Chrome/Chromium)
import { mkdirSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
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
try {
  await relay.ready;
  browser = await puppeteer.launch({
    executablePath: chrome,
    headless: 'new',
    args: ['--no-sandbox', '--disable-dev-shm-usage'],
  });
  const page = await browser.newPage();
  page.on('dialog', (dialog) => dialog.accept());
  await page.evaluateOnNewDocument(() => {
    window.__spoken = [];
    const synth = {
      cancel() {},
      speak(utterance) {
        window.__spoken.push(utterance.text);
      },
    };
    try {
      Object.defineProperty(window, 'speechSynthesis', { value: synth, configurable: true });
      Object.defineProperty(window, 'SpeechSynthesisUtterance', {
        value: class {
          constructor(text) {
            this.text = text;
          }
        },
        configurable: true,
      });
    } catch {
      /* the browser refused the stub; the speech check below will report it */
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

  // Catalog map: six regions, 34 stations, one highlighted next station;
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
  check(!mapInfo.hidden && mapInfo.regions === 6, `课程目录默认地图应显示 6 个地区（${mapInfo.regions}）`);
  check(mapInfo.stations === 34, `闯关地图站点数不是 34（${mapInfo.stations}）`);
  check(mapInfo.next === 1 && mapInfo.current === 'step', '闯关地图没有标出一个下一站');
  check(mapInfo.note.includes('下一站'), `地图顶部没有显示下一站提示：${mapInfo.note}`);
  check(
    mapInfo.backgrounds.length === 6 && mapInfo.backgrounds.every((value) => value.includes('/assets/map/region-')),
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
    listState.mapHidden && !listState.listHidden && listState.links === 34,
    `切换到列表没有显示 34 关课程列表（${listState.links}）`,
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

  // Feedback switches live on the growth page and persist on their own.
  await page.goto(base + '/#growth', { waitUntil: 'networkidle0' });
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
  check(practiceMessage.includes('电脑走了'), `电脑走棋后没有播报这一步：${practiceMessage}`);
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
  await page.click('#practice-speak');
  const spoken = await page.evaluate(() => window.__spoken.join(' '));
  check(spoken.includes('轮到你'), `陪练朗读没有读出回合状态：${spoken}`);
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
  await page.goto(base + '/#growth', { waitUntil: 'networkidle0' });
  const recent = await page.evaluate(() => {
    const list = document.querySelector('#practice-history');
    return { visible: !list.hidden, count: list.querySelectorAll('li').length };
  });
  check(recent.visible && recent.count > 0, '成长页没有最近对局');
  await page.screenshot({ path: join(shots, 'growth-history.png'), fullPage: true });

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
  check(reviewAnalysis.includes('电脑建议'), '结束页没有显示电脑建议');
  check(reviewAnalysis.includes('h5-f7'), '电脑建议没有说明实际走法');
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
  await page.setViewport({ width: 390, height: 844 });
  await page.evaluate(() => window.scrollTo(0, 0));
  await page.screenshot({ path: join(shots, 'online-waiting-phone.png'), fullPage: true });
  const overflowWaiting = await page.evaluate(
    () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
  );
  check(overflowWaiting <= 1, `联机等待页在手机视口横向溢出 ${overflowWaiting}px`);
  await page.setViewport({ width: 1024, height: 768 });

  await pageB.goto(base + '/#online', { waitUntil: 'networkidle0' });
  await pageB.$eval(
    '#online-server',
    (element, value) => {
      element.value = value;
      element.dispatchEvent(new Event('input', { bubbles: true }));
    },
    relayUrl,
  );
  await pageB.$eval(
    '#online-room',
    (element, value) => {
      element.value = value;
      element.dispatchEvent(new Event('input', { bubbles: true }));
    },
    room,
  );
  await pageB.click('#online-join');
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

  await pageB.click('#online-leave');
  await page.waitForFunction(() => document.querySelector('#online-status').textContent.includes('对方已离开'), {
    timeout: 5000,
  });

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

  // Blocked Google Fonts: the CJK fallback stack must still render the page
  // without overflow; keep the screenshot for the offline typography record.
  contextF = await browser.createBrowserContext();
  const pageF = await contextF.newPage();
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

  check(!errors.length, `页面报错：${errors.join('；')}`);
} finally {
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
