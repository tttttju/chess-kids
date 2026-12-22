# 阶段 3 进阶课程设计（微缩王国·进阶卷 MVP 与目标求解器可行性验证）

日期：2026-12-22
状态：阶段 3 已完整实现（2026-12-22）：进阶三卷 26 关 + 记谱 6 关（全站 **66 关 / 28 个知识点 / 9 个地区**）、6 模板确定性题库生成器（`src/puzzle-generator.js`，可批量生成 100+ 不重复已校验题目）、以及关内「看一遍」规则动画嵌入预览（`src/lesson-preview.js` + `rules-animation.html?chapter=N&embed=1`）均已落地并通过验证。

关联文档：[`2026-12-10-ten-x-upgrade-design.md`](2026-12-10-ten-x-upgrade-design.md) 第 4.2 节；[`2026-12-19-maturity-roadmap-design.md`](2026-12-19-maturity-roadmap-design.md) 第 6.2 节；总体计划与进展见 [`docs/progress.md`](../progress.md)。模块边界遵循 `AGENTS.md`。

## 1. 目标与分期

当前 34 关覆盖了基础走法、将军应对、一步将死与特殊规则。进入阶段 3 后，需要填补「会规则 → 会下棋」的断层，同时避免一次堆砌大量未验证题库：

1. **MVP（本次设计范围，前置门禁已完成）**：
   - 完成 `tactic`、`endgame-win`、`principle` 三类新目标的纯规则判定、同步求解器、失误解释、重放与示范逻辑，并在 `tests/lesson.test.js` 中通过 6 组样题（12 个局面）的双阶段可行性验证。
   - 后续按大纲写入**进阶三卷共 26 关**：
     - **卷 VII · 战术工坊（12 关）**：捉双、牵制、串击、闪击、消除保护与底线杀。
     - **卷 VIII · 残局高塔（8 关）**：单后杀王、单车杀王、对王与关键格、兵升变竞速。
     - **卷 IX · 开局营地（6 关）**：占中心、轻子出动、尽早易位、避免过早出后与重复走同一子。
2. **第二期（MVP 稳定并经试玩反馈后推进）**：
   - 记谱课程（新目标类型 `notation`）与综合挑战。
   - 题库生成器 `src/puzzle-generator.js`（固定种子、经求解器校验、可复现）。
   - 关卡内嵌「看一遍」讲解页（把 `rules-animation.html` 对应演示嵌入关卡第一步）。

## 2. 三类新目标的规则定义、参数与错误码

所有目标均运行在 `mode: 'legal'`（`RulesGame` / `chess.js`）下，通过 `src/lesson.js` 新增的 `evaluateGoal(goal, board, move, context)` 返回 `{ met, reason }`，`goalMet()` 保持向后兼容（返回布尔值）。教学提示集中在 `src/text.js` 的 `text.feedback`。

### 2.1 `tactic`（一步战术目标）

所有战术落子先经 `tacticRefutedByCapture()` 校验：若黑方可在目标格吃掉该白子且**净丢子**（未吃子时还拒绝无净赚的等价交换），统一判为失败并返回 `reason: 'tacticHung'`。

| `goal.kind` | 参数 | 判定规则 | 失败错误码 |
| --- | --- | --- | --- |
| `fork`（捉双） | `targets?`、`minTargets?`（默认 2）、`includePawns?` | 走子后的白子同时攻击至少两枚有威胁的黑棋（王、价值更高之子，或无保护之子；默认跳过兵除非显式指定）。 | `tacticHung` / `tacticNotDouble` |
| `pin`（牵制） | `pinned?`、`behind?` | 车/象/后沿同一条直线或斜线扫过两枚黑棋，前子非王且后子为王或价值高于前子。 | `tacticHung` / `tacticNotPin` |
| `skewer`（串击） | `front?`、`behind?`、`includePawns?` | 车/象/后沿同一直线或斜线扫过两枚黑棋，前子为王或重子（价值 ≥ 5），后子价值低于前子且非兵（除非显式指定）。 | `tacticHung` / `tacticNotSkewer` |
| `discovered`（闪击） | `target?`、`includePawns?` | 走子移开后，另一枚原本不攻击该黑棋的白棋（需传入 `context.before`）新暴露出攻击；且满足将军、走子自身同时威胁另一目标，或暴露出的目标本身无保护/更高价值。 | `tacticHung` / `tacticNotDiscovered` |

### 2.2 `endgame-win`（限定步数残局目标）

| 参数 | 含义 |
| --- | --- |
| `target` | `'checkmate'`（默认，限定步数内将死）或 `'promote-safe'`（限定步数内安全升变）。 |
| `maxMoves` | 允许白方走的最大步数（默认 2）。 |
| `piece` | 可选，升变目标限定的棋子类型（如 `'q'`）。 |

- **立即胜利**：`checkmate` 检查 `board.status?.result === 'checkmate'`；`promote-safe` 要求 `move.promotion` 符合限定，且要么同时将死，要么升变后不会被黑方净吃（保守以 `capturedVal = 0` 计算，避免把兵换后误算为安全）。
- **错误码**：若发生将死类逼和返回 `status: 'stalemate'`；若升变后立刻会被吃掉返回 `reason: 'endgameUnsafePromote'`；若超出步数或黑方存在逃脱应着返回 `reason: 'endgameMissedWin'`。

### 2.3 `principle`（开局原则多解目标）

默认启用安全校验（`requireSafe !== false`），若净丢子返回 `principleHung`；对 `center` 与 `develop` 默认拒绝过早出后（`move.piece === 'q' && move.from === 'd1'` → `principleEarlyQueen`）。

| `goal.kind` | 参数 | 判定规则 | 失败错误码 |
| --- | --- | --- | --- |
| `center`（占/控中心） | `requireSafe?` | 白兵占领 `d4/e4/d5/e5`，或底线轻子（马/象）安全出动并控制中心四格之一；拦截边线跳马（`a`/`h` 线）与阻挡未动中心兵（`d2`/`e2`）。 | `principleHung` / `principleEarlyQueen` / `principleRimKnight` / `principleBlocksCenter` / `principleNotCenter` |
| `develop`（轻子出动） | `requireSafe?`、`forbidRepeat?`（默认 `true`） | 移动马或象离开底线（第 1 行）且不回到第 1 行，避免重复走同一子、边线跳马和阻挡未动中心兵。 | `principleHung` / `principleEarlyQueen` / `principleNotMinor` / `principleRepeatPiece` / `principleRimKnight` / `principleBlocksCenter` |
| `king-safety`（国王安全） | `requireSafe?` | 完成王车易位，或在保留对应易位权的前提下安全出动挡在王与车之间的轻子（`f1/g1` 或 `b1/c1/d1`）。 | `principleHung` / `principleRimKnight` / `principleBlocksCenter` / `principleKingSafety` |

### 2.4 新增教学提示与多步示范文案

`src/text.js` 中 `text.feedback` 新增上述 15 个细粒度原因文案；`text.demo` 新增 `sequence` 与 `step`，当 `legal` 模式下示范包含多枚不同棋子或不连续坐标时（如王车配合杀王），输出「示范：白王 f6→f7，再白车 g1→h1。」而非错误拼接连续路径。

## 3. 多步残局求解器、确定性应着与存档兼容

### 3.1 为什么采用同步纯规则搜索而非异步 Stockfish

1. **教学口径一致**：`src/lesson.js`、`tests/lesson.test.js` 和 `replay()` 均要求同步、确定、可复现，且不依赖 Worker 或引擎文件加载状态。
2. **离线与降级无关**：即使 Stockfish 不可用或未进入陪练页，进阶关卡与提示线索仍能稳定运行。
3. **范围克制**：进阶卷 MVP 的残局只需 2–3 步强制将死或安全升变，在轻量纯规则与/或树搜索内即可毫秒级完成。

### 3.2 搜索与确定性应着设计

- **单一 `Chess` 实例 + `move`/`undo`**：递归搜索 `canForceEndgameWin()` 不在内部创建 `RulesGame` 实例，减少分配开销。
- **走法排序**：优先尝试将死、升变、吃子、将军，其余按规范 UCI 字符串（`from + to + promotion`）字典序稳定排序。
- **节点上限与置换表**：`MAX_ENDGAME_NODES = 25000`，缓存键为 `positionKey(chess) + '|' + pliesLeft`（取 FEN 前四段）；一旦触发 `budget.exhausted`，**绝不写入缓存**，避免把预算截断误判为不可赢。
- **确定性黑方应着 `chooseEndgameReply()`**：白方落子后，检查全部合法黑方应着；若任一应着使白方无法在剩余步数内强制获胜（或导致逼和/子力不足），立即判定白方此步失败（`forced: false`）；否则选择拖延最久（`dist` 最大）的规范字典序首个应着。
- **升变默认顺序备注**：在未指定 `goal.piece` 时，字典序 tie-break 会先命中 `b`（如 `e7e8b`、`a7a8b`）。正式编写 `promote-safe` 关卡时应显式配置 `piece: 'q'`（或为示范排序单独优先 `q`），确保孩子看到更符合直觉的升后示范。

### 3.3 存档、重放与备份兼容

- **`src/session.js`**：记录 `result.reply` 时保留可选 `promotion` 字段，确保黑方升变应着也能完整落盘与重放。
- **`replay()` 严格校验**：`endgame-win` 重放按步交替验证白方棋步与 `chooseEndgameReply()` 生成的确定性黑方应着，拒绝篡改应着、未配对的非终局白棋步以及通关后的多余棋步；同时兼容现有 `src/profile-backup.js`（单档导入校验直接复用 `replay()`）。
- **克隆约束**：`RulesGame.clone()` 不保留走法历史，因此 `attempt()`、`solve()`、`clueSquares()` 均在克隆前从活棋盘读取 `board.game.history().length`。

## 4. 进阶三卷 26 关大纲与地图 9 地区规划（MVP 已实现）

已在 `src/courses.js`、`src/map.js` 与 `assets/map/` 落地进阶三卷 26 关与 3 个新地区（总计 **60 关 / 27 个知识点 / 9 个地区**），并同步扩展以下配置：

- **两项求解器微调**：`evaluatePrinciple()` 在 `king-safety` 分支下若当前局面已可直接易位（`canCastleNow`），则要求直接完成易位；`solveEndgame()` 对白方候选走法使用 `PROMO_ORDER`（`q > r > n > b`），确保升变示范优先展示升后。

### 4.1 卷别与关卡规划

| 卷别 / 地区 | 关数 | 知识点 ID（建议新增） | 核心课程 |
| --- | :---: | --- | --- |
| **卷 VII · 战术工坊**（`workshop`） | 12 | `tactic-fork`、`tactic-pin`、`tactic-skewer`、`tactic-discovered` | 马捉双、后捉双、兵叉、绝对牵制、相对牵制、王车串击、闪击/闪将、消除保护与底线杀（复用 `script` / `checkmate`） |
| **卷 VIII · 残局高塔**（`tower`） | 8 | `endgame-mate`、`endgame-promotion` | 单后逼王与 2 步杀、单车逼王与 2 步杀、对王占关键格、兵升变支持与竞速 |
| **卷 IX · 开局营地**（`camp`） | 6 | `opening-center`、`opening-develop`、`opening-safety` | 争占中心、双马/双象出动、避免阻挡中心兵与边线跳马、避免过早出后、尽早易位 |

### 4.2 视觉素材、字体子集与验证调整（已完成）

- 已新增地区插画 `assets/map/region-7.webp`（战术工坊，24.6 KB）、`assets/map/region-8.webp`（残局高塔，9.9 KB）、`assets/map/region-9.webp`（开局营地，19.6 KB），规格 720×240 WebP，延续「微缩王国」风格并在 `assets/README.md` 记录 MIT 归属。
- `src/text.js` 中 `volumeTag` 与 `src/ui/overview-view.js` 中 `ROMAN_VOLUMES` 已扩展至 `VII–IX`（`Ⅶ Ⅷ Ⅸ`），并同步更新 `scripts/build-font-subset.mjs` 与 `src/styles/base.css`、`rules-animation.html` 的 `unicode-range`（`U+2160-2168`）；运行 `npm run fonts` 重建后 `assets/fonts/zcool-xiaowei-title.woff2` 为 **40.5 KB**（202 字，仍在 45 KB 预算内）。
- 首页进度轨 `.journey-rail` 调整为桌面 9 列、860px 及以下 3×3 网格；`tests/map.test.js`、`tests/lesson.test.js`、`scripts/verify-ui.mjs` 均已更新为 9 地区 / 60 关。

## 5. 可行性门禁实测结果（2026-12-22）

在 `tests/lesson.test.js` 中新增 6 组样题（12 个局面）与 `discovered`、`endgameUnsafePromote`、`king-safety`、`principleRepeatPiece` 补充用例，实测单次 `solve()` 耗时与规范示范如下：

| 样题 | 阶段 | 目标 | 求解结果 | 耗时 |
| --- | --- | --- | --- | ---: |
| `fork` | practice | `tactic / fork` | `d5c7` | 3.29 ms |
| `fork` | check | `tactic / fork` | `d2d5` | 6.79 ms |
| `pin` | practice | `tactic / pin` | `a1e1` | 10.91 ms |
| `skewer` | check | `tactic / skewer` | `c2b3` | 0.70 ms |
| `mate2-Q` | practice | `endgame-win / checkmate (2)` | `b2b7 b7a8` | 90.05 ms |
| `mate2-R` | check | `endgame-win / checkmate (2)` | `f6f7 g1h1` | 27.47 ms |
| `promo3-K` | practice | `endgame-win / promote-safe (3)` | `f6f7 e6e7 e7e8b` | 58.43 ms |
| `promo2-race` | check | `endgame-win / promote-safe (2)` | `a6a7 a7a8b` | 4.28 ms |
| `center` | practice | `principle / center` | `d2d4` | 2.11 ms |
| `center` | check | `principle / center` | `d2d4` | 14.78 ms |
| `develop` | practice | `principle / develop` | `b1c3` | 23.41 ms |
| `develop` | check | `principle / develop` | `b1c3` | 31.31 ms |

- 4 道残局样题 `solve()` 总耗时 **180.23 ms**（低于 200 ms 门禁阈值），且全部在 25,000 节点预算内确定性收敛。
- 全部 12 个局面的非行棋方开局无将军、两次调用结果一致、示范可按 `attempt()` 走完并经 `replay()` 严格校验（中途 `solved: false`、完成后 `solved: true`、篡改黑方应着或追加多余着法均抛错）。

## 6. 验收标准与风险控制

### 6.1 本次门禁验收（已完成）

- [x] `tactic`、`endgame-win`、`principle` 三类新目标接入 `src/lesson.js`，保留全部既有导出与 34 关行为兼容。
- [x] `src/text.js` 补齐 15 条针对性错误说明与多步示范文案，`src/session.js` 保留回应升变字段。
- [x] 6 组样题（12 个局面）与补充边界测试通过，4 道残局总求解耗时 < 200 ms。
- [x] 不改动既有 34 关目录、6 地区地图、字体子集与 UI 验证阈值。

### 6.2 正式上线 26 关时的风险与应对

| 风险 | 影响 | 应对 |
| --- | --- | --- |
| 3 步残局在子力较多时逼近 25,000 节点上限 | 误判为 `endgameMissedWin` 或求解变慢 | 残局高塔题目控制双方总子力（≤ 4 枚）；必要时为示范增加 `q` 优先排序与更精准的启发式剪枝，并在 CI 固定耗时断言。 |
| 正式关卡中 `promote-safe` 未指定 `piece` 导致示范升象 | 孩子看到反直觉的 `e7e8b` 示范 | 编写正式关卡时显式指定 `piece: 'q'`，或在 `solveEndgame` 升变排序中优先 `q`。 |
| 新增 26 关后 `zcool-xiaowei-title.woff2` 逼近 45 KB | `tests/font-subset.test.js` 失败 | 新关卡标题优先复用现有常用汉字，并精简 `title-subset-chars.txt`；仅大标题使用 `--f-display`。 |
| `principle` / `tactic` 多解或意外反例 | 误放过送子走法或误拒合理好棋 | 每关同时写正向多解断言与典型反例断言，并在试玩后根据儿童常见误着微调错误提示顺序。 |

## 7. 阶段 3 第二期实现记录（2026-12-22）

### 7.1 `notation` 记谱课程（6 关，归入「开局营地」）

- `src/lesson.js` 新增 `evaluateNotation()` 与 `notationChoiceReason()`，支持 `play-san`（看棋谱走子）与 `choose-san`（看棋盘高亮走法选记谱），在 `src/text.js` 补齐针对性提示（棋子字母、格子、吃子、易位、升变、特殊记谱）。
- `src/session.js` 新增 `notationChoices`、`previewMove`、`chooseNotation()`，选择错误计错并提示，选择正确执行落子与 `replay()` 校验。
- `src/courses.js` 新增知识点 `notation`（「读懂棋谱」）与 6 关：`notation-square`（认读棋盘坐标）、`notation-piece`（认读棋子记谱）、`notation-play-piece`（看棋谱走棋子）、`notation-capture`（看棋谱吃子）、`notation-special`（特殊走法记谱）、`notation-sequence`（读两步棋谱）；`src/map.js` 将 `notation` 归入 `camp`（全站共 **66 关 / 28 个知识点 / 9 个地区**）。
- 字体子集重建后 `assets/fonts/zcool-xiaowei-title.woff2` 为 **42.9 KB**（211 字，低于 45 KB 上限）。

### 7.2 确定性题库生成器（`src/puzzle-generator.js`）

- 采用 `mulberry32` 固定种子 PRNG，内置 6 个受控模板：`mate-in-one-rook`、`mate-in-one-queen`、`knight-fork`、`safe-capture`、`pin-line`、`pawn-promote-race`。
- 每道生成题均经 `RulesGame` 合法性检查（黑王开局未被将军、未终局）、`solve()` 可解性检查、`solutionCount >= 1 && < legalMoveCount`（确保存在非目标干扰走法）、`attempt()` 与 `replay()` 端到端校验，并记录 `difficulty`（1–3）与 `solutionCount`。
- `tests/puzzle-generator.test.js` 实测 `generateBatch({ count: 100, baseSeed: 20261222 })` 耗时 **1280 ms**，产出 **100 道局面不重复且覆盖全部 6 个模板**的已校验题（叠加 66 个手写关共 166+ 题目），可直接供阶段 4 自适应练习抽题。

### 7.3 关内「看一遍」规则动画嵌入预览

- 新增 `src/lesson-preview.js`（纯映射逻辑 `previewChapterFor(course)`），将基础规则课映射至 `rules-animation.html` 第 0–11 课（其中 `en-passant` / `en-passant-timing` 映射至第 8 课），进阶课返回 `null`。
- `rules-animation.html` 支持 `?chapter=N&embed=1` 参数（初始化 `idx` 后预加载对应配音，嵌入模式下隐藏页眉与底部时间轴）。
- `index.html`、`src/ui/lesson-view.js` 与 `src/styles/views.css` 接入 `#preview-button` 与 `#lesson-preview-dialog` 弹窗；关闭弹窗或档案切换 `pauseTransient()` 时立即将 `iframe.src` 重置为 `about:blank`，停止动画与配音。
