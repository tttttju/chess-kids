# 阶段 5：兴趣第二批与对局复盘三档分级方案

日期：2026-12-24  
状态：已实现（2026-12-24）。  
关联文档：[`2026-12-10-ten-x-upgrade-design.md`](2026-12-10-ten-x-upgrade-design.md) 第 4.4、4.5 节；[`2026-11-30-engine-review-design.md`](2026-11-30-engine-review-design.md)；[`2026-12-17-companion-map-design.md`](2026-12-17-companion-map-design.md)；[`2026-12-19-local-profiles-design.md`](2026-12-19-local-profiles-design.md)；[`2026-12-22-stage4-adaptive-practice-design.md`](2026-12-22-stage4-adaptive-practice-design.md)；总体计划与进展见 [`docs/progress.md`](../progress.md)。模块边界遵循 `AGENTS.md`。

---

## 1. 目标与范围

阶段 3 与阶段 4 已将学习内容扩展至 66 关 / 9 个地区 / 100+ 生成题，并打通每日 5 题与错题本闭环。阶段 5 完成十倍升级中**面向本机体验的最后两块拼图**：

1. **兴趣第二批（「让进步看得见」）**：
   - **棋子图鉴**：6 张古典博物图鉴卡，随棋子课程进度解锁与翻阅，把收集过程变成温习走法的过程。
   - **成长徽章**：12 枚由真实学习与对局事实派生的徽章，在「我的成长」页清晰呈现已获里程碑与下一步方向。
   - **我的小天地**：复用本机棋手档案的昵称与头像，新增靠真实通关进度解锁的**棋盘风格**与**小兵豆豆徽饰**，并可选择惯用执棋颜色。
   - **有名字的三位电脑对手**：把三档推荐辅助/难度组合包装为三位性格鲜明的棋书角色，让孩子选择「和谁下棋」。
   - **「和家长下一盘」首页快捷入口**：在首页直达双人联机，并以家庭共玩视角引导创建与加入房间。
2. **对局复盘三档分级**：
   - 在规则事实优先、不展示评分数字的前提下，将 `src/review-analysis.js` 从只报单一门槛（`>= 250` 分）扩展为**「好棋 / 可以更好 / 明显失误」**三档，在固定局面上可复现，并刷新 `docs/engine-calibration.md`。

**始终不做的事**：
- 不做排行榜、倒计时、连续签到清零、扣分、锁关或「失败」施压文案；
- 不做需要反复点击、刷次数或虚拟货币抽卡才能获得的奖励，所有图鉴、徽章、装扮均只由**真实学习与对局进步**触发；
- 不引入账号、云同步、联机断线重连或构建步骤（留待阶段 6 与后续 PWA 单独评估）；
- 不展示原始厘兵分、搜索深度或节点数，不评价整盘每一步，不宣称「最佳走法」；
- 不破坏现有 411 段讲义配音清单与 45 KB 标题字体子集预算。

---

## 2. 兴趣第二批设计

### 2.1 棋子图鉴（Piece Codex）

6 张图鉴卡对应 6 种棋子，采用纯逻辑从课程记录实时派生（不另存解锁状态），保证多档案切换与单档备份恢复后天然一致。

#### 解锁与状态规则

| 图鉴 ID | 棋子 | 展示名 | 关联核心知识点 | 关联引导关（未收录时直达） |
| --- | --- | --- | --- | --- |
| `r` | `r` | 城堡之车 | `rook-move`、`rook-capture` | `rook-vertical` |
| `b` | `b` | 斜行之象 | `bishop-move` | `bishop-diagonal` |
| `n` | `n` | 跃步之马 | `knight-move` | `knight-jump` |
| `q` | `q` | 全能之后 | `queen-move` | `queen-movement` |
| `k` | `k` | 守护之王 | `king-move`、`castling` | `king-step` |
| `p` | `p` | 前行之兵 | `pawn-move`、`pawn-capture`、`promotion` | `pawn-forward` |

每张卡片根据其关联核心知识点对应的全部关卡进度计算三态（不看错题数或事件流）：

- **`locked`（待收录）**：关联核心知识点下没有任何关卡达到 `completed` 或 `mastered`。
  - 展示：柔雾剪影（共享 Staunton SVG 线框态）+ 提示「完成《引导关》即可收录」+ 直达该关的按钮。
- **`collected`（已收录）**：至少 1 关达到 `completed` 或 `mastered`。
  - 正面：彩色共享 Staunton SVG 雕塑、棋子代号（如 `R · 车`）、一句话形象定位。
  - 背面（点击卡片按钮翻面/展开，键盘 `Enter`/`Space` 可切换，遵循 `reduce-motion` 无 3D 翻转晕眩）：走法规则要点、特殊本领提示（如王车易位、兵升变、过路兵、马可越子）、以及「温习这一类」直达推荐关链接。
- **`mastered`（精研金印）**：关联核心知识点下的**全部**关卡达到 `mastered`。
  - 展示：在 `collected` 基础上，卡面右上角盖一枚金印章（复用 `crown` 图标），标注「已全部掌握」。

### 2.2 成长徽章（Badges）

全部徽章均由 `src/rewards.js` 的纯函数 `evaluateBadges({ records, history, mistakes })` 计算，不单独写盘。条件全部基于**权威课程记录、对局历史或错题毕业事实**，杜绝「刷点击/打卡」刷徽章。

#### 徽章触发条件表（12 枚）

| 序号 | ID | 名称 | 图标（`pieces-svg.js`） | 触发条件（全部为可验证事实） | 事实来源 |
| --- | --- | --- | --- | --- | --- |
| 1 | `first-step` | 初登棋盘 | `flag` | 任意 ≥ 1 关达到 `completed` 或 `mastered` | `records` |
| 2 | `piece-collector` | 六子齐聚 | `book` | 6 张棋子图鉴全部 ≥ `collected` | `records` |
| 3 | `independent-spark` | 独立思考 | `star` | 至少 5 关达到 `mastered`（无提示无错独立通过） | `records` |
| 4 | `rules-graduate` | 规则通晓 | `crown` | 基础地区 1–6 的全部关卡达到 `completed` 或 `mastered` | `records` + `map` |
| 5 | `tactics-eye` | 战术慧眼 | `piece:n` | 地区 7（战术工坊）至少 3 关达到 `mastered` | `records` + `map` |
| 6 | `endgame-finisher` | 残局舵手 | `piece:r` | 地区 8（残局高塔）至少 2 关达到 `mastered` | `records` + `map` |
| 7 | `opening-planner` | 开局有法 | `piece:b` | 3 个开局知识点（`opening-center`、`opening-develop`、`opening-safety`，共 6 关，不含 `notation`）至少 2 关达到 `mastered` | `records` |
| 8 | `notation-reader` | 棋谱译者 | `list` | 知识点 `notation` 下全部关卡达到 `mastered` | `records` |
| 9 | `mistake-graduate` | 知错就改 | `check` | 错题本中至少 1 条满足 `resolved === true` | `mistakes` |
| 10 | `first-game` | 完整一局 | `play` | 最近对局历史中至少 1 局自然结束（`result.reason !== 'early'`） | `history.games` |
| 11 | `checkmate-artist` | 妙手将杀 | `piece:q` | 最近对局历史中至少 1 局以将死获胜（`result.reason === 'checkmate' && result.winner === settings.side`） | `history.games` |
| 12 | `calm-defender` | 沉着应将 | `piece:k` | 最近对局历史的 `highlights` 中累计 `responded-check` 次数 ≥ 3 | `history.games` |

说明：
- 徽章展示在「我的成长」页中：已获得显示温暖金边印章与一句具体达成说明；未获得显示素纸虚线印章与温和的下一步提示（如「独立掌握 5 关即可点亮」，不出现「未达成/失败」字样）。
- 当历史对局超过 10 局滚动淘汰后，`first-game`/`checkmate-artist`/`calm-defender` 的判定仅基于当前保留的最近 10 局，或者可由本机事件流 `practice-end`（`reason !== 'early'`、`reason === 'checkmate' && winner`）作为补充来源；为避免与单档备份脱节，**第 1–8 枚严格只看权威课程记录，第 10–11 枚优先看 `history.games` 并兼容事件流中的 `practice-end` 事实（仅 `reason !== 'early'`）**，即使对局超过 10 局也不会回退「完整一局」。

### 2.3 我的小天地（My Corner）

用户管理第一阶段（`src/profiles.js`）已提供本机棋手昵称与头像（6 种棋子 + 自定义图片）。阶段 5 **不再另造第二套昵称**，而是把「我的小天地」建在当前档案之上，聚焦三项本机装扮与偏好：

1. **棋手名片与快捷入口**：展示当前档案的头像、昵称、已掌握关数与已获徽章数，提供「修改昵称与头像」按钮（直接打开既有编辑弹窗或跳转 `#profiles`）。
2. **棋盘风格（`boardTheme`）**：3 套古典博物配色，全部确保明暗格对比清晰、黑白 Staunton 棋子与落点/最后一步标记高可辨识度，且同步作用于学习、每日练习、陪练与联机棋盘（通过 `document.documentElement.dataset.boardTheme` 切换 CSS 变量，不含任何 JS 棋规逻辑）：

| 主题 ID | 名称 | 配色基调 | 解锁条件 |
| --- | --- | --- | --- |
| `classic` | 绿松羊皮纸（默认） | 现行深松绿 + 暖羊皮纸 | 默认解锁 |
| `walnut` | 胡桃木棋匣 | 温润胡桃褐 + 暖象牙白 | 累计完成（`completed` 或 `mastered`）≥ 5 关 |
| `slate` | 青石博物盘 | 沉静黛青石 + 暖沙灰白 | 累计完成 ≥ 15 关 |

3. **小兵豆豆徽饰（`companionAccessory`）**：在豆豆头像容器（首页 cameo、学习页、每日练习页、陪练页）右上角叠放一枚精致的 SVG 小徽饰（纯矢量叠层，**不重绘既有 7 张 `assets/companion/*.webp`**，零新图片体积负担，`reduce-motion` 下静止无闪烁）：

| 徽饰 ID | 名称 | 视觉符号 | 解锁条件 |
| --- | --- | --- | --- |
| `none` | 本色豆豆（默认） | 无附加饰物 | 默认解锁 |
| `scarf` | 红巾学徒 | 绯红小领结/绶带 SVG | 累计掌握（`mastered`）≥ 3 关 |
| `loupe` | 博物放大镜 | 黄铜小放大镜 SVG | 累计掌握 ≥ 10 关 |
| `crown` | 金冠骑士 | 迷你金冠 SVG | 累计掌握 ≥ 25 关 |
| `compass` | 旅人罗盘 | 八芒星罗盘 SVG | 累计掌握 ≥ 45 关 |

4. **惯用执棋颜色**：提供「执白（先走）/ 执黑（后走）」单选，直接读写现有 `chess-kids-preferences-v1` 的 `side` 字段（无既有偏好时补全 `{ side, assistance: 'learn', level: 1 }`），进入电脑陪练设置页自动默认选中，避免出现两套互相冲突的颜色设置。

#### 装扮存储键与安全规则

- **存储键**：`chess-kids-corner-v1`（加入 `STORAGE_KEYS.corner` 与 `PERSONAL_KEYS`），天然随 `profileStorage` 实现多档案隔离、孤立键检测与删档清理。
- **数据结构**：`{ version: 1, boardTheme: 'classic' | 'walnut' | 'slate', companionAccessory: 'none' | 'scarf' | 'loupe' | 'crown' | 'compass' }`。
- **权限与降级**：
  - `resolveCornerPrefs(rawPrefs, records)` 为纯函数：读取到的主题或徽饰若未满足当前档案的解锁条件，自动静默回退为默认（`classic` / `none`），防止跨档或手动修改越级生效；
  - 读取损坏时静默恢复默认，写入失败时保持内存态生效而不阻断操作；
  - **备份边界**：与 `chess-kids-events-v1`、`chess-kids-mistakes-v1` 一致，定位为可再生外观偏好（非权威学习进度），**不改动 `BACKUP_VERSION = 1` 备份格式**；导入单档备份后，所有已解锁的主题/徽饰都会随课程记录立即解锁，小棋手可自由重新挑选。

### 2.4 有名字的三位电脑对手

保留底层三档推荐组合（`learn`/1、`try`/2、`solo`/3）与存储格式 100% 不变，仅在产品层与文案层赋予三位契合「微缩王国 / 古典博物棋书」气质的对手身份：

| 组合 key | 难度档位 | 对手名 | 头衔与棋子徽标（共享 SVG） | 性格与陪练说明 | 底层引擎 |
| --- | --- | --- | --- | --- | --- |
| `learn` | 1（最低难度） | **慢悠悠小驹** | 白/绿马（`n`） | 「走棋悠闲，边下边提醒你哪些格能走、哪里容易送子，随时可以悔棋。」 | 自研引擎（档 1） |
| `try` | 2（中等难度） | **思思象骑士** | 绿/金象（`b`） | 「稳重细心，会抓住漏子；想不出时可以要提示，每局可悔棋 3 次。」 | Stockfish（Skill 3） |
| `solo` | 3（最高难度） | **石铁高塔卫** | 金车（`r`） | 「严谨专注，像正式比赛一样下棋，没有提示也不能悔棋。」 | Stockfish（Skill 20） |

设计细节：
- **选对手界面**（`#practice-setup`）：标题由「和电脑下一盘完整的棋」调整为「选一位对手下棋」；三个单选卡片突出展示**对手徽标 + 对手名字 + 性格介绍**，下方用小字标注对应的辅助方式与难度档位（如「跟我学 · 最低难度」），兼顾孩子的代入感与家长的清晰认知。
- **对局中与历史**：
  - 棋盘下方说明、思考状态、电脑落子播报与最近对局列表显示对手名字（如「思思象骑士正在思考…」「思思象骑士走了：马 g8→f6。」）；
  - **与既有 411 段讲义配音的严格兼容**：`scripts/lecture-strings.mjs` 校验了 `text.practice.thinking`、`text.practice.engineTurn`、`text.practice.result.*` 等既有字符串。阶段 5 **绝不修改这些既有键的原文**，而是新增 `text.practice.opponents` 及 `opponentThinking(name)`、`opponentMoved(...)` 等模板函数；UI 文本优先展示对手名，点击「读给我听」时若当前动态句无对应配音则按既有规则静默跳过或回退播报无对手名的通用状态句，保证 `tests/lecture-manifest.test.js` 全绿且不需重录音频。

### 2.5 「和家长下一盘」首页快捷入口

- **首页呈现**：在 `#home-view` 的主动作区下方（`#daily-drill-card` 旁或首页次级卡片位）增加轻量快捷入口**「和家长下一盘」**，文案明确场景：「和爸爸妈妈在两台设备上一起下棋，创建房间把 6 位房间码告诉对方就能开始」。
- **交互与路由**：
  - 入口链接指向 `./#online?mode=family`（复用 `#online-view`，不新增独立视图或顶栏导航项）；
  - `src/app.js` 的 `showPage()` 解析 hash 中的路径部分（`hash.split('?')[0]`），`online-view.js` 识别 `mode=family` 时仅切换顶部引导语为家庭共玩文案（「和家长下一盘：一方点创建房间，另一方输入 6 位房间码即可开局」），其余建房、入房、走子、重开与断线提示逻辑完全复用现有实现，**不触碰 `server/relay.js` 边界**。
  - 原有首页「或者直接前往 · 课程目录 · 和朋友下一盘」仍保留，保持旧测试与用户习惯稳定。

---

## 3. 对局复盘三档分级设计

### 3.1 分级定义与阈值

沿用 `docs/design/2026-11-30-engine-review-design.md` 的全部安全护栏（规则事实优先、不展示原始分数/深度、不宣称绝对最佳、后台异步不阻塞、失败优雅降级），将引擎分析结果升级为三档，以**孩子视角的厘兵差** `loss = before.score + after.score`（`before.score` 为走前孩子视角评分，`after.score` 为走后对手视角评分，二者相加即孩子本步净损失）判定：

| 档位 (`grade`) | 中文标签 | `kind` | 触发条件（均需 `completedDepth >= minDepth` 且走法经 `RulesGame` 二次验证） |
| --- | --- | --- | --- |
| `good` | **好棋** | `good-move` | 1. 仅从**关键战术候选**中筛选（实际走法属于：净得子/不亏吃子、将军、升变、被将时的成功应将，或静态评估跃升 `>= 150`）；<br>2. 走子后未送子（`!losesMaterial`）且走后局面不处于大劣（`-after.score >= -150`）；<br>3. 满足 `sameMove(before.bestMove, played)` **或** `loss <= GOOD_MAX_LOSS`（`35` 分）；<br>4. 局面非平凡（不能仅剩单合法着法，即 `legalCount >= 2`，避免把唯一应将吹成好棋）。 |
| `inaccuracy` | **可以更好** | `position-loss` / `material-loss` | 1. `suggested !== played`；<br>2. `INACCURACY_THRESHOLD <= loss < BLUNDER_THRESHOLD`（即 **`120 <= loss < 250`**）；<br>3. 走前尚未彻底输定（`before.score >= -600`），避免孩子已经少一后时再对细小波动吹毛求疵。 |
| `blunder` | **明显失误** | `missed-mate` / `material-loss` / `position-loss` | 1. 走子前存在可复核的一步将死而实际未走出（`missed-mate`），**或**<br>2. `suggested !== played` 且 **`loss >= BLUNDER_THRESHOLD`（`250`）**。 |

阈值常量导出自 `src/review-analysis.js`，便于测试与标定覆盖：
- `REVIEW_GOOD_MAX_LOSS = 35`
- `REVIEW_INACCURACY_THRESHOLD = 120`
- `REVIEW_BLUNDER_THRESHOLD = 250`（保留 `REVIEW_THRESHOLD = REVIEW_BLUNDER_THRESHOLD` 别名确保向后兼容）
- `REVIEW_MAX_ITEMS = 3`（最多 1 条 `good` + 最多 2 条改进项）
- `REVIEW_MAX_GOOD = 1`、`REVIEW_MAX_IMPROVE = 2`

### 3.2 候选筛选、配额与性能预算

为了避免整盘分析导致低端平板等待过久，继续坚持**先规则低成本预筛，再串行调用引擎**：

1. **问题候选池（最多送入引擎 2 个）**：
   - 沿用现有 `missed-mate` → `material-loss`（`losesMaterial`）→ `position-loss`（静态评估下降门槛由 `180` 适度下调至 **`100`**，以便捕捉 `120–249` 分的「可以更好」局面）。
   - 过滤掉已与 `reviewFacts` 重合的 `(fen, from, to)`，按优先级与静态损失排序取前 2 个。
2. **好棋候选池（最多送入引擎 1 个）**：
   - 从孩子所有合法走法中筛选满足 `legalCount >= 2`、`!losesMaterial` 且具备以下战术标签之一的着法：
     - 升变（权重 4）
     - 吃掉对手子且静态评估不降（权重 3）
     - 被将状态下非唯一走法的成功应将（权重 2）
     - 给出将军且静态评估提升（权重 1）
   - 排除与问题候选同一回合的着法，取权重最高（同权重取静态增益最大）的 **1 个** 候选。
3. **串行引擎调用与取消**：
   - 合计最多 **3 个候选 × 2 次分析 = 6 次引擎请求**（对于 `good` 候选，若 `before.bestMove` 已与 `played` 完全一致，且 `before.score >= -150`，可直接判定 `loss = 0` **省去 `after` 分析**，实际通常仅 4–5 次请求）。
   - 在 Stockfish depth 14 实测单次 15–60 ms 下，总耗时通常 `< 0.35s`；在自研引擎回退下仍受单次超时保护，新对局/离开页面立即 `isCurrent() === false` 取消并丢弃迟到结果。
4. **去重与排序**：
   - 展示顺序固定为：**先夸再改**——若有「好棋」，排在第 1 位；随后按 `blunder`（`missed-mate` 优先于 `material-loss` 优先于 `position-loss`）→ `inaccuracy` → `loss` 降序排列，最多保留 2 条改进项（同一棋子连续问题去重保留差异最大的一处）。
   - 整盘没有明显好棋也没有超过阈值的失误时，不硬凑条目。

### 3.3 存储结构与向后兼容

单条 `analysis` 结构扩展为：

```js
{
  grade: 'good' | 'inaccuracy' | 'blunder',
  kind: 'good-move' | 'missed-mate' | 'material-loss' | 'position-loss',
  fen: '走子前 FEN',
  played: { from: 'd4', to: 'e5' },
  suggested: { from: 'd4', to: 'e5' }, // good 时与 played 相同或为等价强着
  loss: 0,
  completedDepth: 14,
}
```

兼容策略：
- `src/storage.js`：
  - `HISTORY_ANALYSIS_KINDS` 扩展为 `['good-move', 'missed-mate', 'material-loss', 'position-loss']`；
  - `HISTORY_ANALYSIS_GRADES = ['good', 'inaccuracy', 'blunder']`；
  - `validAnalysisItem` 接受可选的 `grade`（缺省时由 `normalizeAnalysisGrade(item)` 自动推导：`kind === 'good-move'` → `'good'`，`kind === 'missed-mate' || loss >= 250` → `'blunder'`，否则 `'inaccuracy'`）；
  - `validAnalysis` 上限由 `2` 放宽为 `3`。
- `src/profile-backup.js`：
  - `LIMITS.analysis` 同步由 `2` 放宽为 `3`，允许可选 `grade` 与 `kind === 'good-move'`；
  - 旧版本导出的单档备份文件（不含 `grade`、最多 2 条）可 100% 无损导入。

### 3.4 界面呈现、文案约束与标定更新

- **分级徽标展示**：每条电脑复盘卡片头部新增一枚温和的分级印章标签：
  - `good` → 绿松金印章 **「好棋」**：如「这一步走得真好！你走 d4-e5，稳稳抓住了局面机会。」
  - `inaccuracy` → 暖琥珀印章 **「可以更好」**：如「走 g1-h3 也可以，不过电脑觉得先看看 g1-f3 会更主动。」
  - `blunder` → 柔赭红印章 **「明显失误」**：延续温和事实句式（如「走 d1-d8 后，你的棋子会丢失。电脑建议先看看 g1-f3。」），绝不使用「惨败」「致命错误」等贬损词。
- **小棋盘复用**：保留原走子前 `miniBoard(item.fen)`，同时在「本局结束页」和「上一局回顾」一致渲染三档标签。
- **固定局面标定**：
  - 在 `tests/engine-positions.js` 新增至少 3 组复盘标定局面（覆盖 `good`、`inaccuracy`、`blunder` 三档），由 `scripts/calibrate-engine.mjs` 验证 Stockfish 与自研引擎的稳定性；
  - 实施阶段 5 后运行 `npm run calibrate` 更新并提交 `docs/engine-calibration.md`。

---

## 4. 模块划分、边界与工程约束

### 4.1 模块改动清单（严格遵守 `AGENTS.md`）

| 模块 | 职责与改动 | 边界检查 |
| --- | --- | --- |
| `src/rewards.js` | 在既有 `dailyTasks` 之外，新增纯逻辑：`PIECE_GUIDE`、`BADGE_DEFS`、`CORNER_THEMES`、`CORNER_ACCESSORIES`、`pieceGuideStatus(records)`、`evaluateBadges({ records, history, mistakes, events })`、`cornerCatalog(records)`、`resolveCornerPrefs(prefs, records)` | 纯数据与派生逻辑，无 DOM，无棋规，不直接写 storage |
| `src/storage.js` | 新增 `STORAGE_KEYS.corner`（`chess-kids-corner-v1`）并纳入 `PERSONAL_KEYS`；新增 `loadCornerPreferences`/`saveCornerPreferences`；扩展历史 `analysis` 校验以支持 `grade`、`good-move` 与上限 3 条 | 保持旧记录/旧备份向前向后兼容 |
| `src/profile-backup.js` | 同步放宽 `analysis` 条数上限至 3 并允许 `grade` / `good-move`；`chess-kids-corner-v1` 不进入 v1 备份白名单 | 不改变 `BACKUP_VERSION = 1` |
| `src/review-analysis.js` | 新增好棋候选收集、三档阈值与配额排序（最多 1 好棋 + 2 改进项），输出 `grade` | 仅接收注入的 `analyze(fen)`，无 DOM，无 Worker |
| `src/practice.js` | 无规则变更，透传新 `analysis` 列表；提供 `opponentKey` 辅助读取当前对手标识（来自 `settings.assistance`） | 保持既有保存格式与挂起/恢复机制不变 |
| `src/text.js` | 新增 `text.codex`、`text.badges`、`text.corner`、`text.practice.opponents`、`text.practice.review.grades`、`text.home.familyCard`、`text.online.familyIntro` | **不改动** `scripts/lecture-strings.mjs` 引用的既有固定文案，全部中文文案集中于此 |
| `src/pieces-svg.js` | 视需要补充 2–3 个简洁线框 SVG 图标（如 `scarf`/`loupe`/`compass` 或徽章图标），沿用统一 20×20 线条规范 | 纯 DOM 构建器，无状态 |
| `src/ui/overview-view.js` | 首页渲染「和家长下一盘」快捷入口与豆豆徽饰；成长页渲染「我的小天地」「棋子图鉴」「成长徽章」并绑定翻卡与装扮切换 | 仅负责展示与事件分发，不写解锁判断公式 |
| `src/ui/practice-view.js` | 陪练选人界面渲染三位有名字的对手；对局中显示对手名字；复盘卡片渲染三档印章与对应文案 | 不含棋规和阈值判断 |
| `src/ui/online-view.js` | 识别 `#online?mode=family` 展示家庭共玩引导语 | 不改联机协议与房间逻辑 |
| `src/app.js` | 路由支持 `#online?mode=family`；启动与切换档案时应用当前档案的 `boardTheme`（`html[data-board-theme]`）与豆豆徽饰（`ctx.applyCorner()`） | 保持组合根简洁 |
| `index.html` + `src/styles/*.css` | 新增小天地/图鉴/徽章/复盘分级/首页家庭入口的语义 DOM 与古典博物样式（三套棋盘 CSS 变量放 `board.css`，卡片样式放 `views.css`/`home.css`，窄屏适配放 `responsive.css`） | 保持 6 个 CSS 级联顺序不变 |

### 4.2 关键硬约束核对

1. **标题字体子集预算（≤ 45 KB）**：
   - `assets/fonts/zcool-xiaowei-title.woff2` 当前为 **43.0 KB / 45 KB**（213 字符）。
   - 阶段 5 不新增顶层 `h1` 页面，所有新增分区标题（「我的小天地」「棋子图鉴」「成长徽章」「和家长下一盘」「选一位对手下棋」等）均采用 `--f-serif`（`Noto Serif SC`），不进入 `collectDisplayStrings()`，确保字体子集体积 **0 KB 增长**，`tests/font-subset.test.js` 持续通过。
2. **讲义配音清单兼容（411 段）**：
   - 不改 `src/courses.js` 中已有文案，不改 `scripts/lecture-strings.mjs` 收集的 `text.practice.*` 既有键文本，确保 `tests/lecture-manifest.test.js` 与 `tests/companion-voice.test.js` 零失效。
3. **多档案隔离与无障碍**：
   - 切换小棋手档案时立即重算图鉴、徽章并切换对应的棋盘风格与豆豆徽饰；删除档案时连同 `chess-kids-corner-v1` 一并清除；
   - 图鉴卡片翻面、棋盘风格与徽饰选择全部支持键盘 `Tab`/`Enter`/`Space` 与 `aria-pressed` / `aria-expanded`，点击目标 ≥ 44×44 px，320 px 手机视口零横向溢出；
   - 关闭动画或系统 `prefers-reduced-motion` 时，图鉴翻面与徽饰展示无平移动效。

---

## 5. 分批实施顺序

建议按 3 个独立可验证的批次推进，每批完成后均运行 `npm test`、`npm run lint`、`npm run format:check`：

1. **批次 1：纯逻辑与存储底座**
   - 在 `src/rewards.js` 实现图鉴状态、12 枚徽章判定、小天地解锁目录与安全回退；
   - 在 `src/storage.js`、`src/profile-backup.js` 增加 `chess-kids-corner-v1` 与复盘三档存储兼容；
   - 在 `src/review-analysis.js` 实现「好棋 / 可以更好 / 明显失误」三档候选、判定与配额排序；
   - 补充 `tests/rewards.test.js`、`tests/review-analysis.test.js`、`tests/storage.test.js`、`tests/profile-backup.test.js` 单测。
2. **批次 2：界面集成与视觉精修**
   - 集中补充 `src/text.js` 文案与 `src/pieces-svg.js` 徽饰图标；
   - 完成成长页（我的小天地、棋子图鉴、成长徽章）、陪练页（三位有名字的对手、三档复盘徽标）、首页（「和家长下一盘」快捷入口）及三套棋盘风格 CSS；
   - 在 `src/app.js` 接入档案切换时的装扮同步与 `#online?mode=family` 路由。
3. **批次 3：引擎标定、浏览器验收与文档收口**
   - 在 `tests/engine-positions.js` 与 `scripts/calibrate-engine.mjs` 补充三档复盘标定局面，重跑 `npm run calibrate` 更新 `docs/engine-calibration.md`；
   - 扩展 `scripts/verify-ui.mjs` 覆盖阶段 5 全部交互与 320–1280 视口截图检查；
   - 更新 `docs/progress.md` 与 `AGENTS.md`（若新增模块或存储键说明需要同步）。

---

## 6. 验收标准与测试清单

### 自动化测试（Node）

- `tests/rewards.test.js`：
  - 6 种棋子图鉴的 `locked` / `collected` / `mastered` 边界判定与引导关映射；
  - 12 枚徽章的逐项触发与不误触发（含「提前结束对局不触发完整一局」「错题未毕业不触发知错就改」）；
  - 棋盘主题与豆豆徽饰的解锁门槛，以及未解锁装扮读取时的静默回退；
- `tests/storage.test.js` 与 `tests/profiles.test.js`：
  - `chess-kids-corner-v1` 损坏自动修复、写入失败静默、多档案完全隔离与删档清理；
  - 历史记录含 `grade` / `good-move` 与 3 条分析的读写，以及旧版无 `grade` 历史记录的兼容读取；
- `tests/profile-backup.test.js`：
  - 含 3 条三档分析的新历史记录导出/导入往返；旧版 2 条无 `grade` 备份文件无损导入；
- `tests/review-analysis.test.js`：
  - 固定假分析器下准确产出 `good`（≤ 35 分且非唯一合法着法的关键战术步）、`inaccuracy`（120–249 分且非大劣局面）、`blunder`（≥ 250 分或错过一步将死）；
  - 普通非战术开局步不误判为 `good`；大劣局面（`< -600`）不报 `inaccuracy`；
  - 配额严格满足最多 1 条 `good` + 最多 2 条改进项、总计 ≤ 3 条，且「好棋」排首位、`blunder` 优先于 `inaccuracy`；
  - 取消、部分失败与非法走法丢弃仍保持原保障；
- `tests/font-subset.test.js` & `tests/lecture-manifest.test.js`：零回归通过。

### 引擎标定与浏览器验收

- `npm run calibrate`：新增的三档复盘固定局面全部通过并写入 `docs/engine-calibration.md`。
- `npm run verify:ui`：
  - 首页显示「和家长下一盘」入口，点击进入 `#online?mode=family` 展示家庭引导文案且可正常建房/返回；
  - 成长页渲染「我的小天地」「棋子图鉴」「成长徽章」：解锁状态与当前学习进度一致，点击已收录图鉴可展开背面走法要点，切换已解锁棋盘主题后立即反映到棋盘样式并跨刷新持久化，切换棋手档案后彼此隔离；
  - 电脑陪练设置页显示三位有名字的对手，开局后状态栏与对局说明带对手名字；
  - 构造可复现对局，验证结束页复盘展示分级徽标（含「好棋」「可以更好」「明显失误」样式），320px–1280px 全视口无横向溢出且常规控件满足 44×44 点击区审计；
  - 审阅 `ui-shots/` 截图确认古典博物棋书视觉统一。

### 依赖真实参与者的后续验收（记入 `docs/progress.md` 待办）

- 儿童试玩观察：孩子是否能看懂图鉴背面说明、是否喜欢有名字的对手、是否觉得「好棋 / 可以更好 / 明显失误」的语气友好易懂。

---

## 7. 实现与标定记录（2026-12-24）

- **引导关 ID 校正**：与 `src/courses.js` 实际 ID 对齐，后图鉴为 `queen-movement`，兵图鉴为 `pawn-forward`；徽章 `opening-planner` 按 3 个开局知识点（`opening-center`、`opening-develop`、`opening-safety`，共 6 关，不含 `notation`）判定。
- **将死好棋修正**：`src/review-analysis.js` 在 `findMate` 命中且玩家实际走出将死（`after.game.isCheckmate()`）时，归类为 `good-move`（权重最高），避免误判为 `missed-mate`。
- **三档复盘 Stockfish 标定结果**（`npm run calibrate`，共 55 项，0 项未通过）：
  - `grade-good-scotch`（`1.e4 e5 2.Nf3 Nc6 3.d4 exd4 4.Nxd4`）：`good` / `good-move`，厘兵差 `0`（depth 14）
  - `grade-inaccuracy-b4`（`1.e4 e5 2.Nf3 Nc6 3.b4`）：`inaccuracy` / `material-loss`，厘兵差 `156`（depth 14）
  - `grade-blunder-qf7`（`1.e4 e5 2.Qh5 Nc6 3.Qxf7`）：`blunder` / `material-loss`，厘兵差 `695`（depth 14）
- **视觉修复**：截图审查发现「我的小天地 → 惯用执棋颜色」按钮内王棋 SVG 缺少尺寸约束，已统一为 `24×24 px` 并通过 `growth-stage5-desktop.png` 与 `growth-stage5-320.png` 复查。
- **字库与配音约束**：`tests/font-subset.test.js`（标题字体子集仍 ≤ 45 KB）与 `tests/lecture-manifest.test.js`（411 段讲义与固定反馈配音）零改动通过；全部新增标题均使用 `--f-serif`。
