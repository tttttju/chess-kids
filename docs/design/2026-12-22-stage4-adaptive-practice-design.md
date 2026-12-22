# 阶段 4：自适应每日练习与错题本

日期：2026-12-22
状态：已实现（2026-12-22）。

关联文档：[`2026-12-10-ten-x-upgrade-design.md`](2026-12-10-ten-x-upgrade-design.md) 第 4.3 节；[`2026-12-17-learning-log-daily-tasks-design.md`](2026-12-17-learning-log-daily-tasks-design.md)；[`2026-12-22-stage3-advanced-courses-design.md`](2026-12-22-stage3-advanced-courses-design.md)；总体计划与进展见 [`docs/progress.md`](../progress.md)。模块边界遵循 `AGENTS.md`。

## 1. 目标与范围

阶段 3 已把题库扩充至 66 个手写关卡与 100+ 可复现的种子生成题。阶段 4 在此基础上建立每天可回访的练习闭环：

1. **按知识点估计掌握度**（`src/progress.js`）：结合课程掌握状态、近期独立挑战成败、题目难度与未毕业错题数，输出 0–100 掌握度分数与目标难度（1–3），保留 1 / 3 / 7 天为最长间隔。
2. **错题本**（`src/storage.js` + `src/adaptive.js`）：在学习页或每日练习中做错、或查看 3 级示范的题目自动收录；按间隔重新出现，连续 2 次无错无示范独立完成即毕业。
3. **首页「今天练 5 题」**（`src/adaptive.js` + `src/drill.js` + `src/ui/drill-view.js`）：优先复习到期错题、穿插薄弱知识点的生成题，再用高优先级关卡补齐至 5 题；完成后记录 `daily-drill-complete` 事件并与「今日小任务」联动。

**不做的事**：不设倒计时、不扣分、不做排行榜或连续签到清零；不引入云同步或后端存储；不改动单档 JSON 备份格式（v1）。

## 2. 知识点掌握度模型（`src/progress.js`）

保持全部既有导出与行为向后兼容，新增两个纯函数：

- **`lessonDifficulty(course)`**：
  - `mode === 'diagram'` → `1`
  - `mode === 'legal'` 且 `goal.type === 'endgame-win'` 或演练脚本步数 ≥ 2 → `3`
  - `mode === 'legal'` 且 `goal.type` 属于 `['tactic', 'principle', 'notation']` 或脚本步数 === 1 → `2`
  - 其余 `mode === 'legal'` → `1`
- **`knowledgeMastery(points, lessons, records, mistakes = [], day = localDay())`**：
  - 沿用 `knowledgeStatus` 的三态 `status`；
  - 对每个知识点汇总关联关卡分值（`mastered` = 90，`completed` = 55，`practicing` = 25，`new` = 0）取均值，加上干净通过奖励（近期全胜 +10），减去最近一次独立挑战失利（每关 -20）与未毕业错题惩罚（每题 -10），裁剪到 `0..100`；
  - `targetDifficulty`：`score < 45` → `1`，`score < 80` → `2`，否则 `3`；
  - 同时返回 `weakCount`（未毕业错题数）与 `dueCount`（到期错题数 + 到期复测关卡数）。

## 3. 错题本存储与重现规则

- **存储键**：`chess-kids-mistakes-v1`（`STORAGE_KEYS.mistakes`），登记入 `PERSONAL_KEYS`，天然随 `profileStorage` 实现多档案隔离、孤立检测与删除清理；与学习事件流一致，属于可再生辅助数据，不进入单档 JSON 备份（v1）。
- **上限与容错**：值结构 `{ version: 1, entries: [...] }`，上限 **100 条**（优先保留未毕业条目，再按最近出现日期 `lastSeenDay` 保留）；逐条严格校验，整体损坏时读取静默修复为空数组，写入失败静默返回 `false`。
- **条目结构**：
  - 关卡错题：`{ id: 'lesson:<lessonId>', source: 'lesson', lessonId, knowledge, difficulty, wrongCount, streak, lastSeenDay, dueDay, resolved }`
  - 生成题错题：`{ id: 'gen:<template>:<seed>', source: 'generated', template, seed, knowledge, difficulty, wrongCount, streak, lastSeenDay, dueDay, resolved }`（只存模板与种子，使用时实时重现并经求解器校验）
- **状态流转**：
  - 答错或查看 3 级示范：`wrongCount + 1`、`streak = 0`、`resolved = false`、`dueDay = day + 1`。
  - 无错无示范独立做对（`recordCleanPass`）：`streak + 1`；若 `streak === 1`，`dueDay = day + 3`；若 `streak >= 2`，标记 `resolved = true` 从待复习列表毕业。

## 4. 自适应每日 5 题抽题算法（`src/adaptive.js`）

`buildDailyDrill({ records, mistakes, day, count = 5, seedOffset = 0 })` 为纯函数，同一 `(day, seedOffset, records, mistakes)` 下完全确定性：

1. **槽位 1（最多 2 题）**：从 `activeMistakes(mistakes, day)` 中优先选取到期错题，按错误次数、最近出现日期、ID 升序稳定排序，去重后加入。
2. **槽位 2（最多 2 题）**：按知识点掌握度从低到高排序 `TEMPLATES`（并偏好与 `targetDifficulty` 接近、未毕业错题更多的模板），结合 `(day, seedOffset)` 轮换确定性种子调用 `generatePuzzle()` 并封装为标准课程对象。
3. **槽位 3（补齐至 `count`）**：为剩余手写关卡打分：
   - 最近独立挑战失败：+100
   - 到期复测：+80
   - 知识点薄弱度（`100 - mastery.score`）：最高 +60
   - 难度匹配（`lessonDifficulty(course) === targetDifficulty`）：+15
   - 状态权重：`completed` +25、`practicing` +20、`new` +10、`mastered` +0
   - 按 `(day + seedOffset)` 轮换下标打破平局；`new` / `practicing` 走 `practice` 阶段，其余走 `check` 阶段。
4. **事件与每日任务联动**：
   - `src/storage.js` 事件流新增 `daily-drill-complete`（字段 `solved`、`clean`，`solved >= 1 && clean <= solved`）。
   - `src/rewards.js` 的 `dailyTasks()` 中，`daily-drill-complete` 同样点亮首页第一项任务「完成一关练习」，并返回 `drillDone` 供首页任务卡切换文案。

## 5. 模块与界面设计

- **核心模块**：
  - `src/progress.js`：新增 `lessonDifficulty`、`knowledgeMastery`。
  - `src/storage.js`：新增 `chess-kids-mistakes-v1`、`loadMistakes`、`saveMistakes` 与 `daily-drill-complete` 事件校验。
  - `src/rewards.js`：联动 `daily-drill-complete`。
  - `src/adaptive.js`：纯逻辑（错题增删查改、模板封装、`buildDailyDrill`）。
  - `src/drill.js`：`DrillSession` 会话控制器（复用 `src/lesson.js` 全部规则与提示逻辑，不碰 DOM）。
- **界面模块**：
  - `src/ui/drill-view.js`：独立的 `#drill-view` 舞台（复用共享棋盘、拖拽、键盘、记谱四选一与小兵豆豆）。
  - 首页 `#daily-drill-card`（位于 `#daily-tasks` 下方）：展示「今天练 5 题」入口与待复习错题数。
  - 成长页 `#mistakes-card`（位于 `#parent-report` 上方）：展示待复习错题与「去复习」按钮，空态温和鼓励。
  - `src/ui/lesson-view.js`：在关卡出错、独立挑战未通过或查看示范时调用 `ctx.noteLessonMistake()`，独立挑战无错通过时调用 `ctx.noteLessonCleanPass()`。
- **字体预算控制**：仅把页面 `h1` 标题 `text.pages.drill`（「每日练习」，仅新增 `每、日` 2 字）纳入 `--f-display` 子集；卡片与总结标题使用 `--f-serif`，确保 `zcool-xiaowei-title.woff2` 保持 ≤ 45 KB。

## 6. 验收标准与测试清单

- `tests/adaptive.test.js`：覆盖 `knowledgeMastery` 分值与难度档位、错题收录/延期/毕业流转、`loadMistakes`/`saveMistakes` 的隔离/上限/容错、`buildDailyDrill` 确定性/优先级/自适应变化与全题可解性、`DrillSession` 完整 5 题通关与错题回写。
- `tests/events.test.js`：覆盖 `daily-drill-complete` 合法与非法字段校验。
- `tests/rewards.test.js`：覆盖 `daily-drill-complete` 点亮 `practice` 任务与 `drillDone`。
- `scripts/verify-ui.mjs`：覆盖首页 `#daily-drill-card`、`#drill` 5 题舞台加载与 320px 无溢出、错题写入成长页 `#mistakes-card` 与点击「去复习」进入错题模式，并生成 `ui-shots/drill-desktop.png`。
