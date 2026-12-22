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
import { CH } from '../src/rules-animation-courses.js';

// Every string rendered with --f-display (see CSS selectors):
// .brand-title, h1 (view titles + lesson titles), .section-heading,
// .map-region-head h2, and rules-animation.html (.mast .cn, h1, #stamp b).
// Mid/small card and dialog headings use --f-serif (Noto Serif SC) for stronger
// visual weight, so they are intentionally excluded from this subset.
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
    text.pages.drill,
    text.pages.diagram,
    text.pages.legal,
    text.pages.explore,
    text.pages.knowledge,
    text.profiles.gateTitle,
    text.practice.history.title,
    ...Object.values(text.map.regions),
    ...lessons.map((course) => course.title),
    // rules-animation.html masthead, 13 chapter titles and end-of-demo stamps
    '规则动画课',
    ...CH.map((chapter) => chapter.title),
    '将死',
    '逼和',
    '和棋',
    // Roman numerals and basic separators used inside display-size lines
    'ⅠⅡⅢⅣⅤⅥⅦⅧⅨ0123456789/·',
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
