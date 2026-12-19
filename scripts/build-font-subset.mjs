// Build the display-title font subset (design: 2026-12-19-ui-craft-refinement §6.2).
// Collects every character that can appear in a --f-display headline from
// src/text.js and src/courses.js, records it as the coverage source of truth,
// and regenerates the woff2 subset with pyftsubset (fontTools). Run manually
// after adding lessons or changing headline copy:  npm run fonts
import { execFile } from 'node:child_process';
import { mkdirSync, statSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { text } from '../src/text.js';
import { lessons } from '../src/courses.js';

// Every string rendered with --f-display (see style.css selectors):
// .brand-title, h1 (view titles + lesson titles), .section-heading,
// .track h3, .map-region-head h2, .journey-head a, .practice-setup h2,
// .online-card h3 and #promotion-dialog h2. Serif/latin headlines are not
// covered by this subset and keep the webfont/system fallback stack.
export function collectDisplayStrings() {
  return [
    text.pages.brand,
    text.pages.homeTitle,
    text.pages.catalog,
    text.pages.growth,
    text.pages.profiles,
    text.pages.practice,
    text.pages.online,
    text.pages.animation,
    text.pages.diagram,
    text.pages.legal,
    text.pages.explore,
    text.pages.knowledge,
    text.pages.rulesTheaterTag,
    text.promotionTitle,
    text.profiles.dialogTitle,
    text.profiles.addTitle,
    text.profiles.editTitle,
    text.profiles.importTitle,
    text.profiles.gateTitle,
    text.practice.setupHeading,
    text.practice.history.title,
    text.online.setupHeading,
    text.online.createHeading,
    text.online.joinHeading,
    ...Object.values(text.map.regions),
    ...lessons.map((course) => course.title),
    // Roman numerals and basic separators used inside display-size lines
    'ⅠⅡⅢⅣⅤⅥ0123456789/·',
  ];
}

export function charsetOf(strings) {
  return [...new Set(strings.join('').replaceAll(/\s/g, ''))].sort().join('');
}

const invokedDirectly = process.argv[1] && import.meta.url.endsWith(process.argv[1].split('/').pop());
if (invokedDirectly) {
  const root = join(dirname(fileURLToPath(import.meta.url)), '..');
  const fontOut = join(root, 'assets/fonts/zcool-xiaowei-title.woff2');
  const charsOut = join(root, 'assets/fonts/title-subset-chars.txt');
  const fontSource = process.env.FONT_SOURCE || '/tmp/chess-fonts/ZCOOLXiaoWei-Regular.ttf';
  const chars = charsetOf(collectDisplayStrings());
  mkdirSync(join(root, 'assets/fonts'), { recursive: true });
  writeFileSync(charsOut, `${chars}\n`, 'utf8');

  await new Promise((resolve, reject) => {
    execFile(
      'python3',
      [
        '-m',
        'fontTools.subset',
        fontSource,
        `--text=${chars}`,
        '--flavor=woff2',
        '--layout-features=*',
        '--no-hinting',
        '--desubroutinize',
        `--output-file=${fontOut}`,
      ],
      { timeout: 120000 },
      (error, stdout, stderr) => {
        if (error) {
          console.error(String(stderr || stdout));
          reject(error);
        } else resolve();
      },
    );
  });
  const kb = (statSync(fontOut).size / 1024).toFixed(1);
  console.log(`字符集 ${[...chars].length} 个，woff2 子集 ${kb} KB → assets/fonts/zcool-xiaowei-title.woff2`);
  if (parseFloat(kb) > 45) console.warn('超出 45 KB 目标，考虑缩小字符集（设计 §6.2）');
}
