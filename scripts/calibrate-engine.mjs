// Repeatable difficulty and review-profile calibration. It runs the fixed positions
// from tests/engine-positions.js, records choices/depth/node counts/timings, and
// writes docs/engine-calibration.md. Wall-clock times are informational only.
import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { Chess } from 'chess.js';
import { analyzePosition, chooseMove, LEVELS, REVIEW_ANALYSIS } from '../src/engine-search.js';
import { CALIBRATION_POSITIONS, REVIEW_POSITIONS, moveKey } from '../tests/engine-positions.js';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const pkg = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8'));
const gamesArg = process.argv.find((argument) => argument.startsWith('--games='));
const selfPlayGames = gamesArg ? Math.max(0, Number(gamesArg.split('=')[1]) || 0) : 0;

// Fixed seed so weighted low-level choices are reproducible across runs.
function seeded(seed) {
  let state = seed >>> 0;
  return () => {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    return state / 4294967296;
  };
}

const legalKeys = (fen) => new Set(new Chess(fen).moves({ verbose: true }).map(moveKey));

const results = [];
for (const level of [1, 2, 3]) {
  for (const [index, position] of CALIBRATION_POSITIONS.entries()) {
    if (position.levels && !position.levels.includes(level)) continue;
    const stats = { nodes: 0 };
    const started = performance.now();
    let move = null;
    let error = null;
    try {
      move = chooseMove(position.fen, {
        ...LEVELS[level],
        random: seeded(0x9e3779b9 + level * 1000 + index * 17),
        stats,
      });
    } catch (failure) {
      error = failure.message;
    }
    const elapsed = performance.now() - started;
    const key = moveKey(move);
    const legal = key === null ? false : legalKeys(position.fen).has(key);
    const allowed = position.allowed === 'legal' || (Array.isArray(position.allowed) && position.allowed.includes(key));
    const hit = error ? false : position.expectNull ? move === null : Boolean(move && legal && allowed);
    results.push({ level, position, key, hit, nodes: stats.nodes, elapsed, error });
  }
}

const failures = results.filter((result) => !result.hit);

const reviewResults = REVIEW_POSITIONS.map((position) => {
  const started = performance.now();
  const analysis = analyzePosition(position.fen, REVIEW_ANALYSIS);
  const elapsed = performance.now() - started;
  return {
    position,
    analysis,
    elapsed,
    hit: !analysis.failed && analysis.completedDepth >= position.minDepth,
  };
});
const reviewFailures = reviewResults.filter((result) => !result.hit);
const params = [1, 2, 3]
  .map((level) => {
    const preset = LEVELS[level];
    return `| ${level} | ${preset.depth} | ${preset.quiescence} | ${preset.nodeLimit} | ${preset.timeLimitMs} | ${preset.margin} | ${preset.weighted ? '是' : '否'} |`;
  })
  .join('\n');

function playSelfGame(whiteLevel, blackLevel, seed) {
  const chess = new Chess();
  const random = seeded(seed);
  let plies = 0;
  while (plies < 160 && !chess.isGameOver()) {
    const level = chess.turn() === 'w' ? whiteLevel : blackLevel;
    const move = chooseMove(chess.fen(), { ...LEVELS[level], random });
    if (!move) return { result: 'no-move', plies, error: '没有返回走法' };
    try {
      chess.move(move);
    } catch (error) {
      return { result: 'illegal', plies, error: error.message };
    }
    plies++;
  }
  if (chess.isCheckmate()) return { result: chess.turn() === 'w' ? 'black-win' : 'white-win', plies };
  if (chess.isGameOver()) return { result: 'draw', plies };
  return { result: 'unfinished', plies };
}

let selfPlay = null;
if (selfPlayGames > 0) {
  const games = [];
  for (let index = 0; index < selfPlayGames; index++) {
    const whiteLevel = index % 2 === 0 ? 1 : 3;
    const blackLevel = index % 2 === 0 ? 3 : 1;
    games.push({ whiteLevel, blackLevel, ...playSelfGame(whiteLevel, blackLevel, index + 1) });
  }
  const tally = {};
  for (const game of games) tally[game.result] = (tally[game.result] || 0) + 1;
  selfPlay = { games, tally };
}

const rows = results
  .map(
    ({ level, position, key, hit, nodes, elapsed, error }) =>
      `| ${level} | ${position.id} | ${position.category} | ${key || '—'} | ${hit ? '通过' : '未通过'} | ${nodes} | ${elapsed.toFixed(1)} | ${error || '—'} |`,
  )
  .join('\n');

const performanceRows = [1, 2, 3]
  .map((level) => {
    const entries = results.filter((result) => result.level === level);
    const times = entries.map((result) => result.elapsed).sort((a, b) => a - b);
    const median = times.length ? times[Math.floor((times.length - 1) / 2)] : 0;
    const max = times.length ? times.at(-1) : 0;
    const nodes = entries.reduce((sum, result) => sum + result.nodes, 0);
    return `| ${level} | ${median.toFixed(1)} | ${max.toFixed(1)} | ${nodes} |`;
  })
  .join('\n');

const reviewRows = reviewResults
  .map(
    ({ position, analysis, elapsed, hit }) =>
      `| ${position.id} | ${analysis.completedDepth} | ${position.minDepth} | ${analysis.aborted ? '是' : '否'} | ${analysis.score ?? '—'} | ${analysis.nodes} | ${elapsed.toFixed(1)} | ${hit ? '通过' : '未通过'} |`,
  )
  .join('\n');
const reviewProfile = `深度 ${REVIEW_ANALYSIS.depth}，静态搜索 ${REVIEW_ANALYSIS.quiescence}，节点上限 ${REVIEW_ANALYSIS.nodeLimit}，单次时间上限 ${REVIEW_ANALYSIS.timeLimitMs} ms，展示阈值 250 分。`;

const selfPlayLines = selfPlay
  ? [
      '## 自对弈',
      '',
      '最多 160 步，奇数局交换执棋方。',
      '',
      `| 局 | 白方档位 | 黑方档位 | 结果 | 步数 | 异常 |`,
      '| --- | --- | --- | --- | --- | --- |',
      ...selfPlay.games.map(
        (game, index) =>
          `| ${index + 1} | ${game.whiteLevel} | ${game.blackLevel} | ${game.result} | ${game.plies} | ${game.error || '—'} |`,
      ),
      '',
      `汇总：${Object.entries(selfPlay.tally)
        .map(([name, count]) => `${name} ${count}`)
        .join('，')}`,
      '',
    ]
  : [];

const markdown = `# 引擎难度与复盘分析标定

运行日期：${new Date().toISOString().slice(0, 10)}
chess.js：${pkg.dependencies['chess.js']}
固定随机种子，性能数字仅作参考，不作为 CI 阈值。

## 参数

| 档位 | 深度 | 静态搜索 | 节点上限 | 时间上限(ms) | 随机带宽(分) | 权重随机 |
| --- | --- | --- | --- | --- | --- | --- |
${params}

## 固定局面结果

| 档位 | 局面 | 类别 | 选择 | 结果 | 节点 | 耗时(ms) | 异常 |
| --- | --- | --- | --- | --- | --- | --- | --- |
${rows}

## 性能汇总

| 档位 | 中位数(ms) | 最大值(ms) | 节点合计 |
| --- | --- | --- | --- |
${performanceRows}

## 复盘分析

${reviewProfile}

| 局面 | 完成深度 | 要求 | 中断 | 评分 | 节点 | 耗时(ms) | 结果 |
| --- | --- | --- | --- | --- | --- | --- | --- |
${reviewRows}

## 结论

共 ${results.length + reviewResults.length} 项，${failures.length + reviewFailures.length} 项未通过。

${failures.length ? failures.map((failure) => `- 档位 ${failure.level} / ${failure.position.id}：${failure.error || `选择了 ${failure.key || '无'}`}`).join('\n') : ''}
${reviewFailures.length ? reviewFailures.map((failure) => `- 复盘 / ${failure.position.id}：完成深度 ${failure.analysis.completedDepth}，中止 ${failure.analysis.aborted}`).join('\n') : ''}
${!failures.length && !reviewFailures.length ? '全部通过。' : ''}

${selfPlayLines.join('\n')}
`;

writeFileSync(join(root, 'docs/engine-calibration.md'), markdown);
console.log(
  `标定结果已写入 docs/engine-calibration.md（${results.length + reviewResults.length} 项，${failures.length + reviewFailures.length} 项未通过）`,
);
if (failures.length || reviewFailures.length) process.exitCode = 1;
