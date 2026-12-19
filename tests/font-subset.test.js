// The bundled title-font subset must cover every character that the site can
// render in the display headline font, and stay inside the size budget from
// docs/design/2026-12-19-ui-craft-refinement-design.md §6.2.
import assert from 'node:assert/strict';
import { readFileSync, statSync } from 'node:fs';
import { test } from 'node:test';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { charsetOf, collectDisplayStrings } from '../scripts/build-font-subset.mjs';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');

test('标题字体子集覆盖全部展示标题字符且未过期', () => {
  const expected = charsetOf(collectDisplayStrings());
  const recorded = readFileSync(join(root, 'assets/fonts/title-subset-chars.txt'), 'utf8').trim();
  assert.equal(
    recorded,
    expected,
    'title-subset-chars.txt 与当前标题文案不一致：新增标题后请运行 npm run fonts 重建子集',
  );
});

test('标题字体子集为合法 woff2 且不超过 45 KB', () => {
  const file = join(root, 'assets/fonts/zcool-xiaowei-title.woff2');
  const buffer = readFileSync(file);
  assert.equal(buffer.subarray(0, 4).toString('latin1'), 'wOF2', 'woff2 魔数不正确');
  const kb = statSync(file).size / 1024;
  assert.ok(kb <= 45, `标题字体子集 ${kb.toFixed(1)} KB 超出 45 KB 目标（设计 §6.2）`);
});

test('标题字体子集附带 OFL 许可文本', () => {
  const license = readFileSync(join(root, 'assets/fonts/OFL.txt'), 'utf8');
  assert.ok(license.includes('SIL Open Font License'), 'OFL.txt 缺少 SIL OFL 许可声明');
  assert.ok(license.includes('ZCOOL XiaoWei'), 'OFL.txt 缺少字体版权信息');
});
