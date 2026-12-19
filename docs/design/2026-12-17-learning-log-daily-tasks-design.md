# 学习记录、家长周报与每日小任务

日期：2026-12-17
状态：已实现（2026-12-20）。对应十倍升级方案的阶段 0（4.1 节）与阶段 2 第一批中的「每日小任务」。儿童试玩脚本见第 9 节，真实儿童试玩与基线回填仍待完成。

关联文档：[`2026-12-10-ten-x-upgrade-design.md`](2026-12-10-ten-x-upgrade-design.md) 4.1、4.5 节；[`2026-12-17-companion-map-design.md`](2026-12-17-companion-map-design.md)（事件出口复用其台词转发点）；模块边界遵循 `AGENTS.md`。总体计划与进展见 [`docs/progress.md`](../progress.md)。

## 1. 目标与范围

先有测量，再谈效果。本方案交付四件事：

1. **本机学习事件流**：按事件追加的练习记录，只存本机，封顶滚动。
2. **家长周报**：成长页新增「给家长」区块，展示最近 7 天的练习情况。
3. **每日小任务**：首页每天三个小任务，完成即点亮，不做没有任何损失。
4. **儿童试玩脚本**：可直接执行的观察流程与记录表，产出十倍升级的第一份基线。

前置动作：先分两批提交工作区改动（2026-12-06 间隔复测、2026-12-17 角色与地图），保持基线干净。

不在本次范围：徽章、图鉴、装扮（阶段 5）；自适应抽题与错题本（阶段 4）；任何上传或账号（阶段 6）。

## 2. 设计原则

- **只记录事实**：事件全部来自现有状态出口，不做评分、排名或推断；周报措辞温和，用「值得再练的关卡」，不用「最差」「错误率」。
- **全部本机**：不上传，不收集姓名、联系方式等任何个人信息；事件流封顶滚动删除。
- **事件流不是权威数据**：课程记录、对局历史、偏好仍是权威来源；事件流丢失或损坏只影响统计和任务点亮，不影响任何学习状态。
- **界面只转发**：`src/app.js` 在已有的状态变化出口写入事件，与角色台词共用同一批出口，不新增判断逻辑。
- **无压力**：没有倒计时、连续签到、清零或补签；每日小任务不做没有任何损失，也不出现「未完成」的负面文案。

## 3. 学习事件流

### 3.1 事件清单

每条事件带毫秒时间戳 `t`。触发出口全部已存在（见 `src/app.js` 的角色台词转发点），写入只是在这些出口多调用一次 `appendEvent`。

| kind | 触发现有点 | 附加字段 |
| --- | --- | --- |
| `lesson-start` | 进入关卡页（`lesson-welcome` 同一出口） | `lessonId`、`phase` |
| `lesson-error` | `announceLessonTap` 中 errors 增加 | `lessonId`、`phase` |
| `lesson-hint` | 提示按钮出口 | `lessonId`、`level`（请求后的提示级别） |
| `lesson-practice-pass` | 练习完成（`lesson-solved` 出口） | `lessonId`、`errors`、`hintLevel` |
| `lesson-check-pass` | 独立挑战通过（errors 为 0） | `lessonId` |
| `lesson-check-fail` | 独立挑战未通过（soft 出口） | `lessonId`、`errors` |
| `lesson-skip` | 跳过挑战出口 | `lessonId` |
| `lesson-restart` | 重新开始出口 | `lessonId` |
| `practice-start` | 开始陪练按钮出口 | `side`、`assistance`、`level` |
| `practice-end` | 对局结束（`syncPracticeCompanion` 的 `ended:{id}` 状态变化点） | `winner`（`w`/`b`/`null`）、`reason`、`plies` |

- 不存 FEN、走法序列或局面图；需要棋谱时读现有对局历史。
- `practice-end` 借助现有状态机（`ended:{gameId}` 只在状态真正变化时触发一次）天然去重，刷新不会重复记录。
- 事件 kind 与角色事件名分开命名：角色事件描述「说什么」，学习事件描述「发生了什么」，两者共享出口但互不依赖。

### 3.2 存储

- 键 `chess-kids-events-v1`，值 `{ version: 1, events: [...] }`，上限 **1000 条**（每条约 60–100 字节，总量约 100 KB 以内），超出丢最旧。
- `src/storage.js` 新增 `appendEvent(storage, event)` 与 `loadEvents(storage)`：
  - 追加时逐条校验（kind 在白名单内、`t` 为正整数、`lessonId` 存在于课程表），非法条目丢弃，其余保留；
  - 整体损坏时重建为空流，不提示、不中断；
  - 写入失败（空间满等）静默放弃本条，沿用「事件流非权威」的约定，不影响课程存档。
- 不迁移旧数据：此前没有事件流，从上线时刻开始积累。

## 4. 家长周报

### 4.1 聚合模块

新增 `src/report.js`，纯函数、无 DOM、无棋规：

`weeklyReport(events, records, games, day = localDay())` 返回：

| 字段 | 口径 |
| --- | --- |
| `daysActive` | 最近 7 天中每天是否有活动（7 个布尔值，用于回访格子） |
| `lessonsTouched` | 窗口内 `lesson-start` 去重后的关卡数 |
| `checksPassed` / `checksTried` | 窗口内独立挑战通过数 / 尝试数（pass + fail） |
| `hintsUsed` | 窗口内提示请求次数 |
| `gamesFinished` | 窗口内结束的陪练局数与胜/和/负/提前结束分布 |
| `practiceAgain` | 「值得再练的关卡」：窗口内 `lesson-error` 按关卡聚合的前 3 名，附关卡链接；不足 3 个按实际数量 |

- **窗口是滚动的最近 7 天**（`localDay` 差值 0–6），不是自然周，避免「周一清零」的压力。
- 全部数字可由事件流复现；对局分布可与现有对局历史交叉核对。
- 无事件时返回空态标记，界面显示「这周还没有练习记录」，不编造数字。

### 4.2 界面

- 成长页底部新增 `<details>` 区块「给家长」，默认收起；内容对孩子也温和可读，不需要隐藏。
- 展示：7 天回访格子、上表各指标、「值得再练的关卡」链接列表。
- 文案全部进入 `src/text.js` 新增 `report` 段；不出现分数、等级或与其他孩子的比较。

## 5. 每日小任务

### 5.1 判定模块

新增 `src/rewards.js`，纯函数：`dailyTasks(events, records, day = localDay())` 返回三个任务及完成状态：

| 任务 | 完成条件（当日事件） | 引导链接 |
| --- | --- | --- |
| 完成一关练习 | 任意一条 `lesson-practice-pass` | 推荐关卡（`recommendLesson`），完成任何一关都算 |
| 通过一次独立挑战 | 任意一条 `lesson-check-pass`（含到期复测通过） | 同上 |
| 和电脑下一盘棋 | 任意一条 `practice-end`，**任何结果都算**，含提前结束 | 陪练页 |

- **固定三类任务，不做随机轮换**：目标提示来自现有推荐；全部掌握时第一个任务的提示改为「复习任意一关」。
- **不新增存储键**：完成状态完全由当日事件推导，事件即状态。天然幂等、跨天自动重置、无「领取」动作、无连续签到可清零。这一点与总提案中「`src/storage.js` 保存」的初步设想不同，是有意简化：任务没有需要独立保存的状态。
- 事件流被清空时任务回到未完成，但界面没有任何「损失」表达，符合无压力原则。

### 5.2 界面与反馈

- 首页新增「今日小任务」卡片：三行，未完成显示引导文案和链接，完成显示对勾与温和的完成文案；全部完成时卡片显示一句庆祝。
- 完成瞬间的庆祝复用现有出口（`lesson-solved`、`practice-end`）的角色台词与音效，不新增事件、不弹窗。
- 没有倒计时和进度条压迫感；卡片不出现红叉、「失败」「未完成」字样。

## 6. 模块与文件改动清单

- 新增：`src/report.js`、`src/rewards.js`、`tests/events.test.js`、`tests/report.test.js`、`tests/rewards.test.js`。
- 修改：`src/storage.js`（appendEvent/loadEvents）、`src/app.js`（出口写入、首页任务卡、成长页周报区块）、`index.html`、`src/style.css`、`src/text.js`（report 与 tasks 文案段）。
- 不改：`src/rules.js`、`src/lesson.js`、`src/session.js`、`src/practice.js`、`src/companion.js`、`src/map.js`、`src/feedback.js`、`src/progress.js`。
- 文档：实现时更新 `README.md` 模块说明、`AGENTS.md` 模块边界、`docs/progress.md` 阶段状态与验证基线。

## 7. 测试与验证

- `tests/events.test.js`：追加与读取；1000 条封顶滚动；非法条目逐条丢弃、其余保留；整体损坏重建为空；写入失败静默；课程存档不受事件流损坏影响。
- `tests/report.test.js`：固定事件序列 + 固定 `day` 下周报数字可复现；滚动窗口边界（第 7 天前的事件不计入）；空事件返回空态；「值得再练」排序正确且不超过 3 个。
- `tests/rewards.test.js`：三个任务各自由对应当日事件点亮；昨日事件不计入今日；提前结束的对局也算完成；无事件时全部未完成且无错误状态；全部掌握时引导文案切换。
- `npm run verify:ui` 新增：完成一关练习后事件写入 localStorage、首页任务一点亮；成长页「给家长」展开后显示非空周报；首页与成长页窄屏无横向溢出。
- 儿童试玩按第 9 节执行，结论回填 `docs/progress.md`。

## 8. 验收标准

1. 事件流只包含第 3.1 节列出的事实字段，无个人信息，无任何网络上传。
2. 事件流损坏或清空后，课程记录、对局、偏好、地图状态全部照常。
3. 周报每个数字都能由事件流复现；空态如实显示。
4. 任务完成即点亮，无需领取；跨天重置且无任何「损失」文案；关闭声音和动画后流程完整。
5. 旧存档全部照常读取；`npm test`、`npm run lint`、`npm run format:check`、`npm run verify:ui` 通过。
6. 至少完成一次儿童试玩并把基线数字与结论回填 `docs/progress.md`。

## 9. 儿童试玩脚本

对象：3–5 名 6–10 岁儿童，每人一次约 20 分钟；先从家庭成员开始。设备：一台平板或手机 + 一台电脑各试一次更好。家长在场但不指导。

| 时间 | 环节 | 观察与记录 |
| --- | --- | --- |
| 0–3 分 | 自由探索：递上设备，不做任何讲解 | 能否自己找到「下一站」并开始；第一眼看哪里 |
| 3–10 分 | 完成 1–2 个关卡 | 在哪一步求助；用了几次提示；对豆豆台词的反应（读出来了吗、笑了吗、嫌烦吗） |
| 10–15 分 | 和电脑下一盘（跟我学档） | 音效是否嫌吵；输棋后是否注意到「本局亮点」；是否愿意再来一盘 |
| 15–18 分 | 简短访谈 | 最喜欢什么；哪里讨厌；「下次还想玩吗」 |
| 18–20 分 | 自由选择 | 是否主动点「下一站」「再来一局」或每日小任务 |

记录表（每个孩子一行）：能否自主开始 / 卡点位置 / 提示次数 / 主动要求再来的次数 / 对音效和台词的评价 / 最喜欢的元素 / 困惑点。

试玩后回填 `docs/progress.md` 的基线：本周独立完成的新局面数、主动开始练习次数、7 日回访（一周后回访一次）。依据反馈调整台词频率、音效音量和任务文案，再进入内容扩展。

## 10. 风险

| 风险 | 影响 | 应对 |
| --- | --- | --- |
| 事件流膨胀占用存储 | 挤占课程存档空间 | 1000 条封顶滚动；写失败静默放弃，权威数据优先 |
| 孩子只为点亮任务乱点 | 练习量虚高 | 任务只由真实完成触发；试玩用「首次独立通过率」核对 |
| 周报被当成成绩单 | 家长施压，孩子反感 | 只与自己的上周比较；无分数、无排名、措辞温和 |
| 事件与角色台词出口耦合 | 改台词时误伤记录 | 事件写入独立成行、有自己的测试；两者只共享触发点不共享数据 |
| 找不到足够儿童试玩 | 基线建立不起来 | 先家庭成员；如实记录样本量，不据此做大调整 |

## 11. 实施顺序（约 1 周）

1. 分两批提交工作区既有改动，保持基线干净。
2. `storage.js` 事件流 + `tests/events.test.js`。
3. `report.js`、`rewards.js` + 各自测试。
4. 首页任务卡、成长页周报、文案与样式 + `verify:ui` 新检查。
5. 儿童试玩，基线与结论回填 `docs/progress.md`。

每步单独提交；第 2、3 步完成后即可开始积累数据，界面可以后接。

## 12. 实施记录（2026-12-20）

- 事件流实现于 `src/storage.js`（`chess-kids-events-v1`、`loadEvents`、`appendEvent`、1000 条滚动、逐条校验与损坏重建），并登记为个人档案键：默认档沿用 `chess-kids-events-v1`，其他档写入 `chess-kids-profile-v1:<uuid>:<逻辑键>`，随档案隔离与删除清理。由于它是非权威数据，单档 JSON 备份仍只包含权威学习数据，不导出事件流。
- 事件写入统一走 `app.js` 提供的 `ctx.recordEvent`，由现有 `src/ui/lesson-view.js`、`src/ui/practice-view.js` 的同伴台词出口在写入前记录，未修改 `session.js` / `practice.js` 的业务状态机。
- `src/report.js` 的 `weeklyReport` 返回 `empty`、`daysActive`（索引 0 为 6 天前，索引 6 为今天）、`lessonsTouched`、`checksPassed`、`checksTried`、`hintsUsed`、`gamesFinished: { total, win, draw, lose, early }` 与 `practiceAgain`（最多 3 项，按次数降序、同次数按课程顺序）。对局执棋方优先由事件流中最近的 `practice-start` 配对，必要时用注入的对局历史按时间、结果与步数核对；`records` 参数保留在签名中但错误排行只来自 `lesson-error`。
- `src/rewards.js` 的 `dailyTasks` 返回 `{ day, allMastered, allDone, tasks: [{ id, done, href, lessonId?, review? }] }`；全部掌握时第一个任务的 `review` 为 `true`，界面把引导链接改为「复习任意一关」；独立挑战链接在推荐关卡到期或上次未通过时带 `&retest=1`。
- 界面沿用现有 `overview-view.js`：首页在扉页与学习路线之间渲染「今日小任务」卡片（`home.css`），成长页底部渲染默认收起的「给家长」`<details>` 周报（`views.css`、`responsive.css`）；样式继续按页面拆分在 `src/styles/*.css`，未恢复单体 `src/style.css`。
- 新增 `tests/events.test.js`、`tests/report.test.js`、`tests/rewards.test.js`；`npm run verify:ui` 新增完成练习写事件、首页任务点亮、周报展开与 320px 横向溢出、练习开始/结束事件与刷新不重复、三任务全部点亮庆祝等检查。儿童试玩（第 9 节）与真实家庭回访基线尚未进行。
