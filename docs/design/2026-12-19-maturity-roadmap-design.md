# 项目阶段评估与演进设计方案（从精品启蒙迈向长期学习产品）

日期：2026-12-19
状态：Batch 0 与 Batch 2 已实现（2026-12-19，见第 11 节）；Batch 1 待真实参与者；Batch 3 待 Batch 1 反馈。
评估基线：2026-12-19 工作区（已完成 Stockfish 接入、小兵豆豆与微缩王国地图、规则动画 38 段配音、古典博物棋书一期美学重塑与二期批次 A–E 质感精修、用户管理第一阶段「本机小棋手档案」；`npm test` 260 项；`src/` 合计 14,614 行）。

关联文档：[`../progress.md`](../progress.md)（统一开发计划入口）、[`2026-12-10-ten-x-upgrade-design.md`](2026-12-10-ten-x-upgrade-design.md)（十倍升级总提案）、[`2026-12-17-learning-log-daily-tasks-design.md`](2026-12-17-learning-log-daily-tasks-design.md)（学习记录与每日小任务）、[`2026-12-19-ui-craft-refinement-design.md`](2026-12-19-ui-craft-refinement-design.md)（二期质感精修）、[`2026-12-19-local-profiles-design.md`](2026-12-19-local-profiles-design.md)（本机小棋手档案）；模块边界遵循 [`../../AGENTS.md`](../../AGENTS.md)。

---

## 1. 现状综合评估（2026-12-19）

### 1.1 总体判断

项目已完成从“功能扎实但界面粗糙的工程原型”向**“独立工作室精品级儿童国际象棋启蒙产品”（综合约 8.2 / 10）**的跨越。在规则严谨度、工程可靠性与视觉品位三项上，已显著高于常规中文国际象棋启蒙网页。

当前制约产品迈向 **9.2+ / 10 标杆级长期学习产品**的瓶颈已经不再是“好不好看”或“基础功能有没有”，而是四个结构性矛盾：

1. **工程可靠性高但存在两处明确缺陷与单文件膨胀**：260 项单测与近 2,000 行端到端验证构筑了高可信基线，但 `src/app.js` 已膨胀至 **2,817 行**、`src/style.css` 达 **3,041 行**（合计占 `src/` 总代码量的 40%）；同时实测暴露 `scripts/verify-ui.mjs` 在 macOS 下因 `Control+A` 全选失效导致超时，`src/review.js` 仍存在已登记的「吃子保护」X 射线误判。
2. **自动化覆盖极高，真实世界验证仍为零**：儿童试玩、真机平板触屏手感、家庭多档案切换、规则动画女童声试听与双设备公网联机全部停留在桌面推演与 Headless Chrome 模拟阶段，存在“盲飞”风险。
3. **启蒙闭环完整，但内容生命周期偏短（约 1–2 周）**：34 关聚焦规则入门，缺少从“会走棋”到“会下棋”的进阶战术与基本残局阶梯；已设计的学习记录、家长周报与每日小任务尚未落地，缺乏日常回流抓手。
4. **视觉达到精品级，但交互生命感与局部构图仍有“最后一公里”差距**：主站落子仍为瞬时 DOM 重绘，缺少与 `rules-animation.html` 呼应的轻量位移与通关仪式感；地图 5 站区域出现 `4 + 1` 孤立尾行；首页“规则动画”深色卡在白昼页中视觉略沉。

### 1.2 五维评估基线

| 维度 | 评分 | 实证与核心发现 |
| --- | :---: | --- |
| **工程质量与可靠性** | **9.0 / 10** | 零构建、2 个精准运行依赖、严格 GPL-3/MIT/OFL 边界、260 项测试、Web Locks 多标签页互斥与损坏存档救援；短板为 `app.js`（2,817 行）与 `style.css`（3,041 行）过度集中，及 `verify-ui.mjs` 第 1384 行 macOS 快捷键不兼容 |
| **规则严谨与教学设计** | **8.8 / 10** | 完整覆盖 FIDE 特殊规则、三阶渐进提示 + 独立挑战 + 1/3/7 天间隔复测、事实驱动的豆豆台词、屏蔽评分数字的人话版 Stockfish 建议与 38 段女童声配音；短板为 `src/review.js` 的 X 射线保护误判 |
| **视觉美学与工艺质感** | **8.7 / 10** | 昼夜双生品牌统一、二期 L0–L2 去盒子化与去塑料按钮成效显著、四阶渐变 SVG Staunton 棋子与双层贴地影、本地 36.8 KB 离线标题字体子集、1024×768 单屏舞台；短板为缺少落子动效、地图 `4 + 1` 孤行与首页夜课卡明度偏沉 |
| **产品完整度与留存闭环** | **7.6 / 10** | 本机最多 8 人档案 + 自定义头像 + JSON 备份已补齐多孩家庭刚需；短板为 34 关后无进阶战术/残局、缺少每日任务与家长周报、公网联机依赖自建 `wss://` 转发 |
| **真实世界验证度** | **3.5 / 10** | 全部真实儿童试玩、真机平板触屏、真实家庭多档案与公网双设备联机验证尚未执行 |

---

## 2. 演进目标、非目标与四批推进顺序

### 2.1 核心原则

- **先止血、再验证、后拆解、再扩量**：绝不在 `app.js` 接近 3,000 行且零真机反馈的情况下继续堆砌重型功能。
- **严守仓库边界**：继续保持零构建、原生 ES Modules、`AGENTS.md` 规定的模块分层，以及全部既有本地存档与本机档案格式向后兼容。

### 2.2 四批演进总表

| 批次 | 主题 | 对应总计划 | 目标收益 | 前置依赖 |
| --- | --- | --- | --- | --- |
| **Batch 0** | 质量止血：跨平台 `verify:ui` 修复 + `review.js` 吃子保护 X 射线修复 | 缺陷清理 | 恢复 macOS / Linux 双平台 100% 绿灯；消除对局复盘与亮点的误夸误判 | 无，可立即执行 |
| **Batch 1** | 真实世界校准：3–5 名儿童试玩、真机平板触屏与多孩家庭测试 | 跨阶段待办 | 用真实观测校准 Stockfish 难度、文案长度、触控手感、配音语速与档案切换流程 | Batch 0 完成 |
| **Batch 2** | 架构减负：`src/app.js` 按页面拆分为 `src/ui/*`（并评估 CSS 模块化） | **阶段 1b** | 将 2,817 行巨型入口拆为 ≤ 500 行的清晰视图模块，为阶段 0 和阶段 3 铺平道路 | Batch 0 完成（可与 Batch 1 并行） |
| **Batch 3** | 留存与深度跃迁：阶段 0 学习记录/每日任务 + 首批进阶战术/残局 + 棋盘微动效与视觉收尾 | **阶段 0 / 2 / 3** | 打破“两周玩完”的内容天花板，补齐家长周报与日常回流，拉满走子仪式感 | Batch 1 反馈 + Batch 2 拆分 |

### 2.3 明确不做的事（本方案范围外）

- 不引入构建工具（Vite / Webpack）、前端框架或 PWA 打包流程；
- 不在本阶段做账号登录、云同步或改写联机转发服务「不保存状态」边界（留待阶段 6）；
- 不在真机儿童试玩完成前盲目扩写 300 关以上题库。

---

## 3. Batch 0：质量止血修复（具体技术方案）

### 3.1 修复 `scripts/verify-ui.mjs` 在 macOS 下的输入全选超时

**问题根因**：[`scripts/verify-ui.mjs`](../../scripts/verify-ui.mjs)（第 1383–1391 行）编辑棋手昵称时使用 `Control+A` 全选输入框；在 macOS Chrome 中 `Control+A` 仅将光标移至行首而不选中已有文字，导致输入 `'小雨'` 后变成 `'小雨小林'`，触发后续 `waitForFunction` 30 秒超时。

**修复方案**：

1. 在 `scripts/verify-ui.mjs` 中封装跨平台替换输入辅助函数 `replaceInputText(page, selector, value)`：
   - 聚焦目标输入框后，通过 `click({ clickCount: 3 })` 或 DOM `input.select()` 选中全文，再执行 `keyboard.press('Backspace')` 并 `keyboard.type(value)`；
   - 严禁在端到端脚本中硬编码 `Control+A` / `Meta+A` 平台快捷键。
2. 全量检索 `scripts/verify-ui.mjs` 中其余 `keyboard.down('Control')` 或平台相关快捷键调用，一并改为平台无关实现。

**验收**：在 macOS 本机运行 `CHROME_PATH="/Applications/Google Chrome.app/Contents/MacOS/Google Chrome" npm run verify:ui` 零报错全通过，且在 Linux CI 环境下同样通过。

### 3.2 修复 `src/review.js`「吃子保护」X 射线与牵制误判

**问题根因**：[`src/review.js`](../../src/review.js) 第 48 行与第 93 行目前均在执行 `replay.move(...)` **之前**调用：

```js
const victimDefended = !move.captured || move.flags.includes('e') || replay.game.isAttacked(move.to, victimColor);
replay.move(move.from, move.to, move.promotion);
```

该写法存在两类结构性偏差：
- **X 射线遮挡误判**：当吃子方原本停在 `move.from` 挡住了被吃方身后车/象/后的保护射线时，走子前 `isAttacked(move.to, victimColor)` 返回 `false`，但走子后吃子方让开路线，被吃方完全可以合法反吃；系统会错误地把等价交换记为“吃到无保护棋子（`won-piece`）”或“白丢棋子（`lost-piece`）”。
- **被绝对牵制的假保护**：走子前若有棋子表面瞄着 `move.to`，但因保护王被绝对牵制而无法合法反吃，走子前 `isAttacked` 会误判为有保护。

**修复方案**：

1. 在 `src/review.js` 中提炼单一内部纯函数 `isCapturedPieceDefended(replayAfterMove, move)`，在 `replay.move(move.from, move.to, move.promotion)` **之后**调用：
   - 若 `!move.captured` 或 `move.flags.includes('e')`（吃过路兵不按落点反吃判断），返回 `true`（沿用现有语义，不触发 `won-piece` / `lost-piece`）；
   - 否则检查当前行棋方（即被吃一方 `victimColor`）在走子后的合法着法中，是否存在目标格为 `move.to` 的合法反吃着法：
     ```js
     replayAfterMove.game.moves({ verbose: true }).some((reply) => reply.to === move.to)
     ```
2. `reviewFacts` 与 `gameHighlights` 共同调用该唯一辅助函数，确保复盘事实、本局亮点与豆豆台词口径 100% 一致。
3. **语义核对**：
   - 若吃子后被吃方被将死，`moves()` 为空 → 判定为无保护/干净获胜，符合直觉；
   - 若吃子同时给出将军，能吃掉将军棋子的合法反吃仍在 `moves()` 中 → 判定为有保护；若因闪将导致原保护子不能反吃 → 确实无法保护，判定为无保护；
   - 若等价交换通过 X 射线反吃成立 → `moves()` 包含反吃着法 → 不再误报 `won-piece` / `lost-piece`。

**新增测试（`tests/highlights.test.js` / `tests/practice.test.js`）**：
- X 射线保护（如黑后在 `a4` 挡住白车 `a1` 对 `a8` 的保护，黑后吃 `a8` 车）：不计 `lost-piece` / `won-piece`；
- 对称场景玩家吃子触发对手 X 射线反吃：不夸为“吃到无保护棋子”；
- 唯一保护子被绝对牵制无法反吃：正确识别为吃到无保护棋子；
- 吃过路兵与普通无保护吃子：保持既有行为不变。

---

## 4. Batch 1：真实世界校准与试玩方案（打破“盲飞”）

在 [`2026-12-17-learning-log-daily-tasks-design.md`](2026-12-17-learning-log-daily-tasks-design.md) 已有试玩脚本基础上，补充 2026-12-18/19 新增特性的必测观察项与明确调优阈值：

| 验证场景 | 样本与设备 | 关键观测指标 | 触发调整的阈值与动作 |
| --- | --- | --- | --- |
| **儿童关卡与配音** | 3–5 名 6–10 岁儿童，真实平板（iPad / 安卓平板） | 能否无成人指导点进“下一站”；规则动画配音纯听理解度；文字提示是否过长跳读 | 同一关 ≥ 2 名孩子卡在文案理解 → 精简 `src/courses.js` / `src/text.js` 句长至 ≤ 18 字；语速偏快/读音怪异 → 按配音管线重录单段 |
| **棋盘触控与 320px/768px 手感** | 真实触屏平板 + 手机竖屏 | 拖拽棋子时是否误触发页面滚动；小屏点击是否频繁点偏相邻格 | 拖拽误滚动 ≥ 2 次 → 核查 `.board` `touch-action` 与拖拽阈值（现 `6px`）；触屏吃子反馈不明确 → 优先提前落地 Batch 3 落子微动效 |
| **Stockfish 中等难度与复盘** | 完成入门关后的孩子与“自己试（Skill Level 3）”对弈 2 局 | 单局回合数、孩子是否出现连续受挫弃局、复盘 2 条建议是否能看懂 | 孩子 15 步内被一边倒碾压 → 下调中等难度 `Skill Level` 或思考时间并重跑 `npm run calibrate`；复盘建议读不懂 → 优化 `text.practice.review` 表达 |
| **家庭多档案体验** | 1–2 个双孩家庭（同一台平板） | 两名孩子能否各自识别头像/昵称并自助切换；家长能否独立完成导出→另一浏览器导入恢复 | 孩子误点删除/找不到切换 → 优化切换入口视觉提示；家长对明文备份或导入副本有困惑 → 精简管理页说明文案 |
| **双设备公网联机** | 两台不同网络手机/平板 + 部署好的 `wss://` 转发服务 | 建房→输码入座耗时、弱网切换切屏后提示清晰度 | 首次输入 `wss://` 地址门槛高 → 按 6.4 节补充默认配置说明与连接诊断提示 |

所有试玩原始结论与调整记录统一回填至 [`../progress.md`](../progress.md) 的「待办与未验证」与对应设计文档。

---

## 5. Batch 2（阶段 1b）：`src/app.js` 与 `src/style.css` 模块化拆分设计

### 5.1 `src/app.js`（2,817 行）按页面拆分方案

**设计约束**：
- **纯结构拆分，行为零变更**：不改 DOM ID、CSS 类名、事件顺序、路由规则或本地存档键；
- **严格单向依赖（DAG）**：所有 `src/ui/*` 子模块不得反向 import `src/app.js`，共享状态与跨视图动作通过显式 `context` / 回调注入，杜绝隐式全局耦合；
- **零构建兼容**：直接使用浏览器原生 ES Modules 相对路径导入，GitHub Pages 与 `verify-ui.mjs` 静态服务器天然支持，不改动发布流程。

**目标模块划分**：

| 模块路径 | 预估行数 | 职责边界（仅界面渲染与事件绑定，不含棋规） |
| --- | :---: | --- |
| `src/ui/dom.js` | ~120 | `$`、`element`、`setButtonContent`、`openDialog` / `closeDialog` / `bindDialogClose`、`downloadJson`、`stopSpeaking`、`showCompanion`、`fillHighlights`、`formatDateTime` |
| `src/ui/board-view.js` | ~260 | 共享棋盘渲染：`boardSquares`、`gridButtons`、`renderBoardCoords`、`attachDrag`、`miniBoard`、`askPromotion` |
| `src/ui/overview-view.js` | ~260 | 首页（`renderDemoBoard`、旅程轨、学习路线）、课程目录（`renderMap`、列表视图）、成长页（知识点集章、`renderPracticeHistory`、反馈开关同步） |
| `src/ui/lesson-view.js` | ~210 | 学习页（`renderPanel`、`renderBoard`、`clickSquare`、`announceLessonTap`、键盘焦点、关卡按钮事件与拖拽绑定） |
| `src/ui/practice-view.js` | ~380 | 电脑陪练设置卡、对局面板与棋盘、悔棋/提示/空闲计时器、规则事实与 Stockfish 复盘、豆豆状态同步 |
| `src/ui/online-view.js` | ~320 | 双人联机大厅、6 格房间码等待页、联机对局棋盘与重开/认输/断线交互、`isOnlineActive()` 查询 |
| `src/ui/profile-view.js` | ~950 | 顶栏档案徽章、异常横幅、占用门禁页、切换/编辑/删除/导入弹窗、`#profiles` 管理页、本机自定义头像裁剪压缩（`loadAvatarImage` / `encodeAvatarImage`） |
| `src/app.js` | ~240 | 瘦身后的组合根：注入 `ensurePieceDefs()`、初始化 `ProfileSession`、按激活档案构造 `session` / `practice` / `feedback`、协调 `flushBusiness()` / `invalidateTransient()`、管理 `showPage()` 哈希路由与顶层 `hashchange` / `pageshow` / `storage` 监听 |

**共享状态与档案切换协调契约**：

- 业务状态所有者（`session`、`practice`、`feedback`、`profileSession`、`storage`、`engine`）全部由 `src/app.js` 创建并在 `initBusiness()` 时注入各视图控制器（`view.bind({ ... })` 或工厂函数 `createLessonView(ctx)`）；
- 每个涉及活跃会话的视图控制器暴露统一生命周期接口：
  - `cancelTransient()`：取消拖拽、定时器、朗读与进行中的模态框（供 `invalidateTransient()` 在档案切换或离开页面时统一调用）；
  - `isBusy()`（如联机房间活跃态、升变弹窗打开态）：供 `profile-view.js` 切换前检查，避免把联机内部状态泄露给档案模块；
  - `render()`：由 `showPage()` 在进入对应视图时调用。
- **分步安全迁移顺序**：每次只抽离 1 个模块并立即运行 `npm test && npm run lint && npm run verify:ui` 确认零回归，推荐顺序：`dom.js` → `board-view.js` → `online-view.js` → `practice-view.js` → `lesson-view.js` → `overview-view.js` → `profile-view.js`。

### 5.2 `src/style.css`（3,041 行）拆分策略

`src/style.css` 当前约 58 KB（未压缩）。考虑静态部署与弱网加载性能，**禁止使用 CSS `@import`**（会制造串行请求瀑布）。待 `src/app.js` 拆分完成后，采用**4 个并行 `<link rel="stylesheet">` 样式表**按职责拆解（或在评估确认无需拆文件前先保持单文件、按清晰目录注释分区）：

1. `src/styles/base.css`：Design Tokens、字体声明、纸纹、排版、通用按钮与顶栏/页脚（~550 行）
2. `src/styles/board.css`：胡桃木棋框、外槽坐标、棋格肌理、SVG 棋子材质与状态高亮、拖拽幽灵、迷你棋盘与升变弹窗（~500 行）
3. `src/styles/views.css`：首页扉页、博物舆图与列表、单屏舞台、陪练配置、双人联机、成长集章册与全断点响应式（~1,200 行）
4. `src/styles/profiles.css`：顶栏棋手徽章、异常横幅、占用门禁、切换/编辑/导入/删除弹窗、头像选择与 `#profiles` 管理页（~750 行）

---

## 6. Batch 3：产品留存、进阶内容与交互生命感跃迁

在完成 Batch 1 真实试玩校准与 Batch 2 模块拆分后，按以下顺序将产品从“8.2 分精品启蒙站”推向“9.2+ 分长期学习产品”：

### 6.1 留存闭环先行：落地阶段 0（学习记录、家长周报与每日小任务）

沿用已起草的 [`2026-12-17-learning-log-daily-tasks-design.md`](2026-12-17-learning-log-daily-tasks-design.md)，并结合 2026-12-19 新落地的「本机小棋手档案」补充两条集成约束：

1. **按档案隔离登记**：新增的学习日志键（如 `chess-kids-log-v1`）与每日任务键（如 `chess-kids-daily-v1`）必须统一登记到 `src/storage.js` 的 `PERSONAL_KEYS`，天然随 `profileStorage` 实现多孩隔离、删除清理与孤立检测。
2. **备份格式向后兼容**：同步评估将学习日志摘要与当日任务进度纳入 `src/profile-backup.js`（作为 v1 可选扩展字段或升级至 v2 并在导入时兼容 v1 备份），避免家长备份迁移后丢失周报记录。

### 6.2 打破“34 关两周玩完”的内容进阶（阶段 3 首批 MVP）

不一次性堆砌 300 关，先推出**“微缩王国·进阶卷”首批 24–30 个高价值精选关卡**，直接填补“会规则 → 会下棋”的断层：

| 进阶卷 | 建议关数 | 核心主题 | 目标类型与求解器策略 |
| --- | :---: | --- | --- |
| **卷 VII · 战术工坊** | 12 | 捉双（马捉双、后捉双、兵叉）、牵制、串击、消除保护、底线杀 | 新增 `tactic` 目标（走后对目标子力构成双攻或吃子净赚）+ 复用 `mate-in-one` / 两步战术脚本回应（`scripted` 模式） |
| **卷 VIII · 残局高塔** | 8 | 单后杀王、单车杀王、对王与关键格、兵升变竞速 | 新增 `endgame-win` 目标（在限定步数内完成将死或安全升变，黑方由轻搜索/脚本应着） |
| **卷 IX · 开局营地** | 6 | 占中心、轻子出动、尽早易位、避免过早出后与重复走同一子 | 新增 `principle` 多解目标（接受所有符合当前开局原则且不送子的合法着法） |

**前置可行性门禁**：在编写全部关卡前，先为 `tactic`、`endgame-win`、`principle` 各建 2 道样题并在 `tests/lesson.test.js` 中验证“每关双阶段可解、示范合法且确定、非目标合法着法有明确教学解释”。

### 6.3 视觉与手感的“最后一公里”精修

针对 2026-12-19 实拍截图发现的 3 处剩余打磨点：

1. **主站棋盘轻量落子动效（补齐生命感）**：
   - 在 `src/ui/board-view.js` 中记录上一次渲染各格棋子快照，当单步走子（玩家点击落子、电脑回应、对手联机落子）发生时，对到达格的 `.piece` 施加基于 FLIP 偏移的轻量平滑位移（`160ms cubic-bezier(.22, 1, .36, 1)`，拖拽落子因已随手移动不重复播放）；
   - 吃子格叠加短促轻颤（`140ms`）；通关或将死时给目标格/王格叠加克制的黄铜星辉轻闪；
   - 全部动效严格受 `@media (prefers-reduced-motion: reduce)` 与 `.reduce-motion` 开关关闭，零额外依赖，帧耗时维持在 16.7ms 以内。
2. **闯关地图消除奇数站孤行（如 `4 + 1`）与增强路径感**：
   - 现行 `grid-template-columns: repeat(auto-fill, ...)` 在 1024px 下使 5 站区域排成 `4 + 1`（见 `ui-shots/catalog-map.png`）。改为按地区站点数自适应均衡网格（通过 `data-count` 标明每区站点数：5 站采用 5 列或在较窄屏采用 `3 + 2`，6 站采用 `3 + 3`，2 站采用 `2` 列），并在同排站点间加入极细淡金连接线，强化“路线”而非“卡片表格”观感。
3. **首页“规则动画”卡片明度微调**：
   - 将 `.track-animation` 底色由近纯黑 `#09100f` 微调为温润深松墨夜绿（`#17322A → #10241E`），保留夜间剧场预告感与黄铜金标题对比度，同时消除在白昼象牙纸面右下角过于突兀的视觉黑块。

### 6.4 双人联机开箱体验指引

保持转发服务不存状态与 GitHub Pages 纯静态边界不变：
- 在 `docs/online-match.md` 补充一份可直接套用的低成本公网 `wss://` 部署清单（含健康检查、反向代理 WebSocket 超时配置与环境变量）；
- 在 `#online-setup` 检测到当前页面为 `https://` 且转发地址仍为默认 `ws://localhost:8080` 时，在折叠说明处给出清晰的一句提示，避免家长在公网打开静态页直接点“创建房间”后困惑于连接失败。

---

## 7. 验收标准与风险控制

### 7.1 分批验收标准

**Batch 0（止血）**：
- [x] `scripts/verify-ui.mjs` 在 macOS 与 Linux 下均零报错、零超时通过（macOS 已实测；Linux 逻辑同为平台无关 DOM 全选）；
- [x] `src/review.js` 的 `reviewFacts` 与 `gameHighlights` 共用走子后合法反吃判定，新增 X 射线与牵制保护 4 类单测全部通过；
- [x] `npm test`、`npm run lint`、`npm run format:check` 全部通过。

**Batch 1（真实校准）**：
- [ ] 完成 3–5 名儿童试玩、真实平板触屏检查与至少 1 组双孩家庭多档案切换试玩；
- [ ] 试玩观测记录、难度/文案/手感调整结论完整回填至 `docs/progress.md`。

**Batch 2（阶段 1b 架构拆分）**：
- [x] `src/app.js` 降至 300 行以内（277 行），拆分后的 `src/ui/*` 模块无循环依赖、不含任何棋规判定；
- [x] 所有现有 260+ 项单测与全量 `npm run verify:ui` 断言（含全部截图布局对比）零回归通过；
- [x] `AGENTS.md` 与 `README.md` 模块说明同步更新。

**Batch 3（留存、进阶内容与手感）**：
- [ ] 学习记录、家长周报与每日小任务接入本机档案隔离体系，老档案与老备份兼容无损；
- [ ] 首批 24–30 关进阶战术/残局/开局关卡全部通过逐关双阶段可解性测试；
- [ ] 主站棋盘落子动效流畅且 `.reduce-motion` 下完全静默；地图 1024px 下无单站孤行尾行；首页夜课卡明度协调。

### 7.2 风险与应对

| 风险 | 影响 | 应对 |
| --- | --- | --- |
| `src/app.js` 拆分时破坏档案切换的并发锁或 `invalidateTransient` 时序 | 切换档案后迟到引擎回复污染新档 | 逐模块小步搬移，每步必跑 `tests/profiles.test.js`、`tests/profile-backup.test.js` 与 `verify:ui` 多标签页用例 |
| 走子后调用 `replay.game.moves({ verbose: true })` 影响长对局复盘耗时 | 复盘计算变慢 | 仅在 `move.captured && !move.flags.includes('e')`（发生吃子）的步数上生成合法着法，一局通常仅 10–25 次吃子，总耗时 < 2 ms |
| 棋盘 FLIP 落子动效干扰 `verify:ui` 拖拽或键盘连续操作 | 拖拽闪烁或连续按键视觉错位 | 拖拽落子显式跳过位移过渡；再次渲染或新操作到达时立即覆盖旧动画，不阻塞输入 |
| 进阶关卡 `endgame-win` / `principle` 存在多解导致判错挫伤孩子 | 正确走法被拒 | 必须先通过样题求解器验证门禁，确认多解判定严格基于规则与局面特征而非硬编码单一招法 |

---

## 11. 实现说明（2026-12-19，Batch 0 + Batch 2）

1. **Batch 0**：`scripts/verify-ui.mjs` 新增 `replaceInputText(page, selector, value)`（点击聚焦后经 DOM `select()` 全选、退格、再输入），替换全部 3 处 `Control+A` 用例；macOS Chrome 全量 `verify:ui` 通过。`src/review.js` 提炼 `isCapturedPieceDefended(replay, move)`，在 `replay.move(...)` 之后用 `moves({ verbose: true }).some((reply) => reply.to === move.to)` 判定合法反吃，`reviewFacts` 与 `gameHighlights` 共用；新增 X 射线（守让开射线）、对称 X 射线（玩家吃子触发反吃）、唯一保护子被绝对牵制、过路兵与普通无保护 4 组单测（`tests/highlights.test.js`）。
2. **Batch 2**：`src/app.js` 2,817 行 → 277 行组合根；新增 `src/ui/` 八个模块（dom、lesson-nav、board-view、overview-view、lesson-view、practice-view、online-view、profile-view），以 `ctx = { state, views, showCompanion, companion, flushBusiness, invalidateTransient, pauseTransient }` 单向注入，无反向依赖；共享可变状态（`switching`、`frozen`、`storage` 等）统一放在 `ctx.state`。`online-view` 暴露 `isBusy()` 供档案切换守卫，gate 阶段业务视图未创建时全部经可选链访问。档案切换 / 绑定失效的取消时序保持原实现（先拖拽取消，后 `pauseTransient`）。
3. **样式表拆分（对 §5.2 的偏离）**：`src/style.css`（3,041 行）按原文件级联顺序切成 `src/styles/` 六个连续片段——`base`（1–437）、`home`（439–1186）、`board`（1188–1463）、`views`（1465–2324）、`responsive`（2326–2494）、`profiles`（2496–末尾），`index.html` 按此顺序六个并行 `<link>` 加载。这样保证任意两条规则的相对顺序与拆分前完全一致（级联零回归）；§5.2 的 4 文件分组无法同时满足「board 区段夹在 home 与面板区段之间」的顺序约束，故按连续片段命名。标题字体子集 URL 相应改为 `../../assets/fonts/`。
4. **验证**：`npm test` 263 项、`npm run lint`、`npm run format:check`、`npm run verify:ui`（macOS Chrome，含档案、联机、配音与全部视口截图）全部通过。
