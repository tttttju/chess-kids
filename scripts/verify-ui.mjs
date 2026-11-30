// Browser smoke check for layout, keyboard play and the practice flow.
// Usage: npm run verify:ui   (needs python3 and Chrome/Chromium)
import { spawn } from 'node:child_process';
import { mkdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import puppeteer from 'puppeteer-core';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const shots = process.env.UI_SHOTS || join(root, 'ui-shots');
const port = Number(process.env.UI_PORT || 8123);
const base = `http://127.0.0.1:${port}`;
const chrome = process.env.CHROME_PATH || '/usr/bin/google-chrome';

mkdirSync(shots, { recursive: true });

const server = spawn('python3', ['-m', 'http.server', String(port), '--bind', '127.0.0.1'], {
  cwd: root,
  stdio: 'ignore',
});
const failures = [];
const check = (condition, message) => {
  if (!condition) failures.push(message);
};

async function waitForServer() {
  for (let attempt = 0; attempt < 40; attempt++) {
    try {
      const response = await fetch(base + '/index.html');
      if (response.ok) return;
    } catch {
      /* not up yet */
    }
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  throw new Error('本地静态服务器没有启动');
}

let browser;
try {
  await waitForServer();
  browser = await puppeteer.launch({
    executablePath: chrome,
    headless: 'new',
    args: ['--no-sandbox', '--disable-dev-shm-usage'],
  });
  const page = await browser.newPage();
  page.on('dialog', (dialog) => dialog.accept());
  const errors = [];
  page.on('pageerror', (error) => errors.push(`pageerror: ${error.message}`));
  page.on('console', (message) => {
    if (message.type() === 'error') errors.push(`console: ${message.text()}`);
  });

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

  // Keyboard play on a lesson: focus a1, ArrowUp to a2, Enter to move.
  await page.setViewport({ width: 1024, height: 768 });
  await page.goto(base + '/?lesson=rook-vertical', { waitUntil: 'networkidle0' });
  await page.evaluate(() => document.querySelector('#board [data-square="a1"]').focus());
  await page.keyboard.press('ArrowUp');
  const focused = await page.evaluate(() => document.activeElement?.dataset?.square);
  check(focused === 'a2', `方向键没有把焦点移到 a2（当前 ${focused}）`);
  await page.keyboard.press('Enter');
  const moved = await page.$eval('#board [data-square="a2"]', (element) => Boolean(element.querySelector('.piece')));
  check(moved, '回车没有把白车从 a1 走到 a2');
  await page.screenshot({ path: join(shots, 'lesson-keyboard.png'), fullPage: true });

  // Practice: start, make a move, wait for the engine's legal reply, review the end.
  await page.goto(base + '/#practice', { waitUntil: 'networkidle0' });
  await page.click('#practice-start');
  await page.waitForSelector('#practice-game:not([hidden])');
  await page.click('#practice-board [data-square="e2"]');
  await page.click('#practice-board [data-square="e4"]');
  await page.waitForFunction(() => document.querySelector('#practice-status').textContent.includes('轮到你'), {
    timeout: 20000,
  });
  const engineMoved = await page.evaluate(() =>
    [...document.querySelectorAll('#practice-board [data-square]')]
      .filter((element) => element.querySelector('.black-piece'))
      .some((element) => !/[78]$/.test(element.dataset.square)),
  );
  check(engineMoved, '电脑没有给出合法回应');
  check(await page.$eval('#practice-retry', (element) => element.hidden), '引擎失败提示意外出现');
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

  // Refresh in the middle of a game restores it instead of showing setup.
  await page.setViewport({ width: 1024, height: 768 });
  await page.click('#practice-again');
  await page.waitForSelector('#practice-game:not([hidden])');
  await page.click('#practice-board [data-square="d2"]');
  await page.click('#practice-board [data-square="d4"]');
  await page.waitForFunction(() => document.querySelector('#practice-status').textContent.includes('轮到你'), {
    timeout: 20000,
  });
  await page.reload({ waitUntil: 'networkidle0' });
  await page.waitForSelector('#practice-game:not([hidden])');
  const restored = await page.evaluate(
    () => document.querySelector('#practice-board [data-square="d4"] .piece')?.className || '',
  );
  check(restored.includes('piece'), '刷新后没有恢复当前对局');

  // Playing as Black: return to the setup screen, choose Black, and let the engine open.
  await page.goto(base + '/#practice', { waitUntil: 'networkidle0' });
  await page.click('#practice-change-setup');
  await page.waitForSelector('#practice-setup:not([hidden])');
  await page.click('input[name="practice-side"][value="b"]');
  await page.click('#practice-start');
  await page.waitForFunction(() => document.querySelector('#practice-status').textContent.includes('轮到你'), {
    timeout: 20000,
  });
  await page.click('#practice-board [data-square="d7"]');
  await page.click('#practice-board [data-square="d5"]');
  await page.waitForFunction(() => document.querySelector('#practice-status').textContent.includes('轮到你'), {
    timeout: 20000,
  });
  const blackMoved = await page.evaluate(() => {
    const saved = JSON.parse(localStorage.getItem('chess-kids-game-v1') || 'null');
    return Boolean(saved?.moves?.some((move) => move.from === 'd7' && move.to === 'd5'));
  });
  check(blackMoved, '执黑时玩家没有走出 d7-d5');

  // Interactive targets must stay at least 44 CSS pixels tall.
  await page.goto(base + '/?lesson=castle-intro', { waitUntil: 'networkidle0' });
  const small = await page.evaluate(() =>
    [...document.querySelectorAll('main button:not([hidden]), .main-nav a')]
      .filter((element) => element.offsetParent !== null)
      .map((element) => ({
        text: element.textContent.trim().slice(0, 16),
        height: element.getBoundingClientRect().height,
      }))
      .filter((item) => item.height < 44),
  );
  check(!small.length, `可点击控件小于 44px：${JSON.stringify(small)}`);

  check(!errors.length, `页面报错：${errors.join('；')}`);
} finally {
  await browser?.close();
  server.kill();
}

if (failures.length) {
  console.error('界面检查失败：');
  for (const failure of failures) console.error(`- ${failure}`);
  process.exit(1);
}
console.log(`界面检查通过。截图位于 ${shots}`);
