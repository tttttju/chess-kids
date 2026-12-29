// Repeatable difficulty and review-profile calibration. It runs the fixed positions
// from tests/engine-positions.js, records choices/depth/node counts/timings, and
// writes docs/engine-calibration.md. Wall-clock times are informational only.
import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { createRequire } from 'node:module';
import { Chess } from 'chess.js';
import { RulesGame } from '../src/rules.js';
import { analyzePosition, chooseMove, LEVELS, REVIEW_ANALYSIS } from '../src/engine-search.js';
import { analyzeReview } from '../src/review-analysis.js';
import { StockfishSession } from '../src/stockfish.js';
import { CALIBRATION_POSITIONS, REVIEW_POSITIONS, REVIEW_GRADE_FIXTURES, moveKey } from '../tests/engine-positions.js';

const require = createRequire(import.meta.url);
const initStockfish = require('stockfish');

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

const SELF_LEVELS = ['sprout', 1, 2, 3];
const results = [];
for (const [levelIdx, level] of SELF_LEVELS.entries()) {
  for (const [index, position] of CALIBRATION_POSITIONS.entries()) {
    const checkLevel = level === 'sprout' ? 1 : level;
    if (position.levels && !position.levels.includes(checkLevel)) continue;
    const stats = { nodes: 0 };
    const started = performance.now();
    let move = null;
    let error = null;
    try {
      move = chooseMove(position.fen, {
        ...LEVELS[level],
        random: seeded(0x9e3779b9 + (levelIdx + 1) * 1000 + index * 17),
        stats,
      });
    } catch (failure) {
      error = failure.message;
    }
    const elapsed = performance.now() - started;
    const key = moveKey(move);
    const legal = key === null ? false : legalKeys(position.fen).has(key);
    const allowed =
      level === 'sprout' ||
      position.allowed === 'legal' ||
      (Array.isArray(position.allowed) && position.allowed.includes(key));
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

// Stockfish calibration: runs the same lite single-threaded build used in the
// browser through the same session module, wrapped in a Worker-like transport.
// The npm package can only be initialized once per process, so transports share
// one engine and rebind its listener when the session recreates a thread.
let sharedEngine = null;
const getSharedEngine = () => {
  if (!sharedEngine) sharedEngine = initStockfish('lite-single');
  return sharedEngine;
};

function createNodeStockfishWorker() {
  const worker = { onmessage: null, onerror: null, terminated: false, engine: null };
  const queue = [];
  worker.postMessage = (command) => {
    if (worker.terminated) return;
    if (worker.engine) worker.engine.sendCommand(command);
    else queue.push(command);
  };
  worker.terminate = () => {
    worker.terminated = true;
  };
  getSharedEngine()
    .then((engine) => {
      if (worker.terminated) return;
      worker.engine = engine;
      engine.listener = (line) => {
        if (!worker.terminated) worker.onmessage?.({ data: line });
      };
      for (const command of queue.splice(0)) engine.sendCommand(command);
    })
    .catch((error) => worker.onerror?.({ message: error.message }));
  return worker;
}

const stockfishSession = new StockfishSession(createNodeStockfishWorker);
let stockfishError = null;
try {
  await stockfishSession.warmup();
} catch (error) {
  stockfishError = error.message;
}
const stockfishParams = stockfishSession.options;
const stockfishMoveResults = [];
const stockfishReviewResults = [];
const stockfishGradeResults = [];
if (!stockfishError) {
  for (const position of CALIBRATION_POSITIONS) {
    let analysis;
    try {
      analysis = await stockfishSession.analyze(position.fen);
    } catch {
      analysis = null;
    }
    for (const level of ['owl', 2, 'knight', 3]) {
      const checkLevel = level === 'owl' ? 2 : level === 'knight' ? 3 : level;
      if (position.levels && !position.levels.includes(checkLevel)) continue;
      const started = performance.now();
      let move = null;
      let error = null;
      try {
        move = await stockfishSession.move(position.fen, level);
      } catch (failure) {
        error = failure.message;
      }
      const elapsed = performance.now() - started;
      const key = moveKey(move);
      const legal = key === null ? false : legalKeys(position.fen).has(key);
      const hit = error ? false : position.expectNull ? move === null : Boolean(move && legal);
      stockfishMoveResults.push({
        level,
        position,
        key,
        hit,
        elapsed,
        error,
        depth: analysis && !analysis.failed ? analysis.completedDepth : 0,
      });
    }
  }
  for (const position of REVIEW_POSITIONS) {
    const started = performance.now();
    let analysis = null;
    let error = null;
    try {
      analysis = await stockfishSession.analyze(position.fen);
    } catch (failure) {
      error = failure.message;
    }
    const elapsed = performance.now() - started;
    const hit = error ? false : !analysis.failed && analysis.completedDepth >= position.minDepth;
    stockfishReviewResults.push({ position, analysis, elapsed, hit, error });
  }
  for (const fixture of REVIEW_GRADE_FIXTURES) {
    const game = new RulesGame(fixture.fen);
    for (const move of fixture.moves) game.move(move.from, move.to, move.promotion);
    const started = performance.now();
    let item = null;
    let error = null;
    try {
      const reviewed = await analyzeReview({
        game,
        playerColor: fixture.playerColor,
        facts: [],
        analyze: (fen) => stockfishSession.analyze(fen),
      });
      item = reviewed.analysis.find((entry) => entry.grade === fixture.expectedGrade) || reviewed.analysis[0] || null;
    } catch (failure) {
      error = failure.message;
    }
    const elapsed = performance.now() - started;
    const hit = !error && Boolean(item && item.grade === fixture.expectedGrade);
    stockfishGradeResults.push({ fixture, item, elapsed, hit, error });
  }
}
stockfishSession.terminate();
const stockfishFailures = [
  ...stockfishMoveResults.filter((result) => !result.hit),
  ...stockfishReviewResults.filter((result) => !result.hit),
  ...stockfishGradeResults.filter((result) => !result.hit),
];
const stockfishTotal = stockfishError
  ? 1
  : stockfishMoveResults.length + stockfishReviewResults.length + stockfishGradeResults.length;
const totalFailures = failures.length + reviewFailures.length + stockfishFailures.length + (stockfishError ? 1 : 0);
const totalItems = results.length + reviewResults.length + stockfishTotal;

const params = SELF_LEVELS.map((level) => {
  const preset = LEVELS[level];
  return `| ${level} | ${preset.depth} | ${preset.quiescence} | ${preset.nodeLimit} | ${preset.timeLimitMs} | ${preset.margin} | ${preset.weighted ? '是' : '否'} |`;
}).join('\n');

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

const performanceRows = SELF_LEVELS.map((level) => {
  const entries = results.filter((result) => result.level === level);
  const times = entries.map((result) => result.elapsed).sort((a, b) => a - b);
  const median = times.length ? times[Math.floor((times.length - 1) / 2)] : 0;
  const max = times.length ? times.at(-1) : 0;
  const nodes = entries.reduce((sum, result) => sum + result.nodes, 0);
  return `| ${level} | ${median.toFixed(1)} | ${max.toFixed(1)} | ${nodes} |`;
}).join('\n');

const reviewRows = reviewResults
  .map(
    ({ position, analysis, elapsed, hit }) =>
      `| ${position.id} | ${analysis.completedDepth} | ${position.minDepth} | ${analysis.aborted ? '是' : '否'} | ${analysis.score ?? '—'} | ${analysis.nodes} | ${elapsed.toFixed(1)} | ${hit ? '通过' : '未通过'} |`,
  )
  .join('\n');
const reviewProfile = `深度 ${REVIEW_ANALYSIS.depth}，静态搜索 ${REVIEW_ANALYSIS.quiescence}，节点上限 ${REVIEW_ANALYSIS.nodeLimit}，单次时间上限 ${REVIEW_ANALYSIS.timeLimitMs} ms，三档阈值：好棋 ≤ 35 分、可以更好 120–249 分、明显失误 ≥ 250 分。`;

const stockfishRows = stockfishMoveResults
  .map(
    ({ level, position, key, hit, depth, elapsed, error }) =>
      `| ${level} | ${position.id} | ${position.category} | ${key || '—'} | ${hit ? '通过' : '未通过'} | ${depth} | ${elapsed.toFixed(1)} | ${error || '—'} |`,
  )
  .join('\n');
const stockfishReviewRows = stockfishReviewResults
  .map(
    ({ position, analysis, elapsed, hit, error }) =>
      `| ${position.id} | ${analysis ? analysis.completedDepth : '—'} | ${position.minDepth} | ${analysis ? (analysis.aborted ? '是' : '否') : '—'} | ${analysis && analysis.score !== null && analysis.score !== undefined ? analysis.score : '—'} | ${analysis ? analysis.nodes : '—'} | ${elapsed.toFixed(1)} | ${hit ? '通过' : '未通过'}${error ? `（${error}）` : ''} |`,
  )
  .join('\n');
const stockfishGradeRows = stockfishGradeResults
  .map(
    ({ fixture, item, elapsed, hit, error }) =>
      `| ${fixture.id} | ${fixture.expectedGrade} | ${item ? item.grade : '—'} | ${item ? item.kind : '—'} | ${item ? item.loss : '—'} | ${item ? item.completedDepth : '—'} | ${elapsed.toFixed(1)} | ${hit ? '通过' : '未通过'}${error ? `（${error}）` : ''} |`,
  )
  .join('\n');
const stockfishSection = stockfishError
  ? `## Stockfish（轻量单线程版 ${pkg.dependencies.stockfish}）\n\n未能启动：${stockfishError}\n`
  : `## Stockfish（轻量单线程版 ${pkg.dependencies.stockfish}）

参数：owl（书卷小鸮）Skill Level ${stockfishParams.owlSkill} / depth ${stockfishParams.owlDepth} / ${stockfishParams.owlTimeMs} ms，中等难度（思思象骑士）Skill Level ${stockfishParams.mediumSkill} / ${stockfishParams.moveTimeMs} ms，knight（疾风铁马）Skill Level ${stockfishParams.knightSkill} / depth ${stockfishParams.knightDepth} / ${stockfishParams.knightTimeMs} ms，最高难度（石铁高塔卫）Skill Level ${stockfishParams.fullSkill} / ${stockfishParams.moveTimeMs} ms；复盘 go depth ${stockfishParams.reviewDepth} movetime ${stockfishParams.reviewTimeMs} ms。完成深度一列取同一局面的复盘分析结果。

### 固定局面

| 档位 | 局面 | 类别 | 选择 | 结果 | 完成深度 | 耗时(ms) | 异常 |
| --- | --- | --- | --- | --- | --- | --- | --- |
${stockfishRows}

### 复盘分析

| 局面 | 完成深度 | 要求 | 中断 | 评分 | 节点 | 耗时(ms) | 结果 |
| --- | --- | --- | --- | --- | --- | --- | --- |
${stockfishReviewRows}

### 复盘三档分级（Stockfish）

| 局面 | 预期档位 | 实际档位 | 类型 | 厘兵差 | 完成深度 | 耗时(ms) | 结果 |
| --- | --- | --- | --- | --- | --- | --- | --- |
${stockfishGradeRows}
`;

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
stockfish：${pkg.dependencies.stockfish}
固定随机种子（自研引擎），性能数字仅作参考，不作为 CI 阈值。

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

${stockfishSection}

## 结论

共 ${totalItems} 项，${totalFailures} 项未通过。

${failures.length ? failures.map((failure) => `- 档位 ${failure.level} / ${failure.position.id}：${failure.error || `选择了 ${failure.key || '无'}`}`).join('\n') : ''}
${reviewFailures.length ? reviewFailures.map((failure) => `- 复盘 / ${failure.position.id}：完成深度 ${failure.analysis.completedDepth}，中止 ${failure.analysis.aborted}`).join('\n') : ''}
${stockfishError ? `- Stockfish 启动失败：${stockfishError}` : ''}
${stockfishMoveResults
  .filter((failure) => !failure.hit)
  .map(
    (failure) =>
      `- Stockfish 档位 ${failure.level} / ${failure.position.id}：${failure.error || `选择了 ${failure.key || '无'}`}`,
  )
  .join('\n')}
${stockfishReviewResults
  .filter((failure) => !failure.hit)
  .map(
    (failure) =>
      `- Stockfish 复盘 / ${failure.position.id}：${failure.error || `完成深度 ${failure.analysis?.completedDepth ?? 0}，中止 ${failure.analysis?.aborted}`}`,
  )
  .join('\n')}
${stockfishGradeResults
  .filter((failure) => !failure.hit)
  .map(
    (failure) =>
      `- Stockfish 三档复盘 / ${failure.fixture.id}：${failure.error || `预期 ${failure.fixture.expectedGrade}，实际 ${failure.item?.grade ?? '无'}`}`,
  )
  .join('\n')}
${totalFailures === 0 ? '全部通过。' : ''}

${selfPlayLines.join('\n')}
`;

writeFileSync(join(root, 'docs/engine-calibration.md'), markdown);
console.log(`标定结果已写入 docs/engine-calibration.md（${totalItems} 项，${totalFailures} 项未通过）`);
if (totalFailures) process.exitCode = 1;
