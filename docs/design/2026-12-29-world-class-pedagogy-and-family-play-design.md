# 教学深度与家庭共玩跃迁方案（追平并超越世界一流儿童国际象棋产品）

日期：2026-12-29  
状态：草案，待确认后按 W0–W5 分阶段实施。  
基线：`510d9e3`（已完成阶段 0–5、本机多档案、411 段讲义与豆豆配音、零打包器 PWA 分层离线、古典博物棋书一至三期及规则动画联动精修；Node 单测 356 项全绿）。  
关联文档：[`docs/progress.md`](../progress.md)；[`2026-12-10-ten-x-upgrade-design.md`](2026-12-10-ten-x-upgrade-design.md)；[`2026-12-17-learning-log-daily-tasks-design.md`](2026-12-17-learning-log-daily-tasks-design.md)；[`2026-12-22-stage3-advanced-courses-design.md`](2026-12-22-stage3-advanced-courses-design.md)；[`2026-12-22-stage4-adaptive-practice-design.md`](2026-12-22-stage4-adaptive-practice-design.md)；[`2026-12-24-stage5-interest-and-review-design.md`](2026-12-24-stage5-interest-and-review-design.md)；[`2026-12-24-pwa-offline-design.md`](2026-12-24-pwa-offline-design.md)。模块边界严格遵循 [`AGENTS.md`](../../AGENTS.md)。

---

## 1. 世界标杆对标与不对称超越策略

### 1.1 全球儿童国际象棋的 4 座天花板

全球范围内并不存在单一全能冠军，而是 4 类产品分别定义了不同维度的世界最高水准：

| 标杆产品 | 核心天花板 | 主要软肋 |
| --- | --- | --- |
| **Magnus’ Kingdom of Chess**（Play Magnus × DragonBox） | **无字隐式启蒙**：5 岁不识字也能靠棋盘视觉约束与因果试错自行领悟走法，从迷你残局平滑过渡到完整对局 | 偏早期启蒙，后续棋力天花板有限，应用商店可用性波动 |
| **Duolingo Chess**（2025–2026） | **习惯养成与超微颗粒度**：2 分钟一局、角色陪伴、三档人话复盘（好棋/错失机会/失误）与高频回流 | 机器喂招套路化（“多邻国 Elo 幻觉”）、部分题库存在多解或引擎冲突、800–1000 Elo 后乏力 |
| **ChessKid / ChessKid Adventure** | **4–13 岁长周期生态**：数百视频课、海量细分战术题库、儿童安全护栏（零开放聊天）与家长面板 | 视觉停留在旧式卡通游乐场、强依赖联网与高价订阅、中文体验薄弱 |
| **Lichess / Chessable** | **规则严谨与纯净训练**：零延迟交互、精准引擎分析、MoveTrainer 间隔重复 | 面向成人与进阶棋手，对零基础幼童门槛过高 |

### 1.2 现状盘点（`510d9e3`）：已领先项 vs 6 处真实差距

**已达世界一线甚至领先的优势**：
1. **艺术品位与昼夜双生沉浸**：典藏博物棋书 × 夜课烛光剧场 × 手工木雕微缩王国，无广告/无氪金/无倒计时焦虑；
2. **中文儿童原声配音体系**：411 段统一女童声讲义 + 35 段豆豆语音 + 38 段规则动画读完再走；
3. **离线自由与工程严谨**：零打包器 PWA（核心 108 文件 / 1.90 MB）、Stockfish 19 本地 WASM + 自研降级、本机 8 人档案与救援机制、全部关卡经求解器验证无多解误判。

**必须攻克的 6 处真实差距**：
1. **真实儿童与真机验证为零（最大盲区）**：难度坡度、文案句长、Skill Level 3 体验、iPadOS 触屏与离线音频均待实测校准；
2. **缺少棋盘上的“可视化因果教学”**：纠错与提示仍偏文字/语音叙述，缺少棋盘内直接绘制的攻击射线、禁走原因高亮与“走错后对手如何反吃”的 1 秒动态反例；
3. **复盘尚不可交互重走（Retry）且未打通错题本**：三档复盘目前为静态缩略盘 + 文字，无法当场亲手修正失误并自动沉淀入隔日错题复习；
4. **“会走到会下”存在实战断层**：3 位对手棋力跨度偏大，且只能直接下 32 子完整对局，缺少 4–10 子迷你残局与过渡对手；
5. **内容生命周期偏短（2–4 周 vs 6–12 个月）**：现有 66 关 + 6 模板生成器容易被高频小棋手在数周内刷完；
6. **家庭桌面共玩场景尚未打穿**：双人联机需要两台设备 + 转发服务 + 手输 6 位码，缺少**离线单台平板面对面亲子对弈（Pass & Play）**与一键邀请链接。

### 1.3 不对称超越战略

不与 ChessKid / Duolingo 拼“重资产视频库 + 全球社交审核服务器”，而是依托已有审美、离线 PWA 与本地引擎底座，打穿五大纯前端（或极轻协作）支柱，形成世界独一份的 **「精装交互棋书 × 视觉因果直觉 × 实战错题闭环 × 离线家庭桌面共玩」**：

- **支柱 0（W0）**：15 分钟真机与儿童试玩校准包（先破盲飞）；
- **支柱 1（W1）**：离线同屏亲子面对面下棋（Pass & Play）+ 联机一键分享直连（差异化王炸护城河）；
- **支柱 2（W2）**：棋盘 SVG 因果箭头、攻击射线与 1 秒反例演示（追平 DragonBox 直觉教学）；
- **支柱 3（W3）**：互动重走复盘（Retry）+ 实战失误自动入错题本（超越 Duolingo Game Review）；
- **支柱 4（W4）**：6 个阶梯迷你实战场景 + 6 位平滑梯度微缩木雕对手（填平启蒙到实战断层）；
- **支柱 5（W5）**：18 模板求解器题库生成器 + 6 篇绘本名局互动小故事（把产品陪伴周期拉长至 6–12 个月）。

---

## 2. 支柱 0（W0）：真机与儿童试玩校准协议

> 本支柱以“可执行、低门槛、有明确调优阈值”为原则，不阻塞后续纯前端功能设计与开发，但在每次参数定稿前作为最高优先级依据。

### 2.1 15–20 分钟儿童独立试玩脚本（3–5 名 5–10 岁儿童）

在真实 iPad / 安卓平板或手机打开已部署的 GitHub Pages 站点（建议先安装至主屏幕并测试一次飞行模式），成人**只在孩子卡住超过 45 秒或主动求助时介入**，记录 5 个环节：

1. **自主开局（0–3 分钟）**：不指点按钮，看孩子能否自己从首页点进下一关并理解棋盘操作；
2. **基础与规则关（3–10 分钟）**：连续体验 2–3 个互动关（含 1 关独立挑战与 1 次关内「看一遍」动画），记录停顿、误触与听语音的专注度；
3. **每日 5 题 / 图鉴收集（10–14 分钟）**：观察 3D 翻牌藏书卡、实体徽章和豆豆语音是否引发主动探索；
4. **电脑陪练（14–20 分钟）**：先与「慢悠悠小驹」对弈 1 盘（有余力再试「思思象骑士」），观察思考耐心、失误情绪和结束页亮点/复盘是否看得懂；
5. **收尾 2 问**：只问孩子两个开放问题——“刚才哪一步最好玩？”与“有没有哪句话没看懂？”。

### 2.2 实测观察表与调优触发阈值

| 观测维度 | 实测记录项 | 触发修改的明确阈值 | 对应调整动作 |
| --- | --- | --- | --- |
| **文案与语音** | 卡在说明理解、跳读或皱眉的关卡 ID | 同一关 ≥ 2 名孩子停顿理解 | 精简 `src/courses.js` / `src/text.js` 句长（≤ 18 字），重录对应配音并跑 `npm run lecture:manifest` |
| **触屏手感** | 拖拽误触发滚动、320/390px 误点邻格 | 单次试玩 ≥ 2 次误触或误滚 | 校准 `attachDrag` 阈值（现 6 px）与移动端棋盘留白 |
| **棋力坡度** | 对阵 `learn` / `try` 回合数与受挫弃局率 | 孩子对阵中等难度 15 步内一边倒连败 | 调低中档 Skill Level 或优先上线 W4 过渡对手「书卷小鸮」，重跑 `npm run calibrate` |
| **复盘可读性** | 孩子能否指着缩略盘说出“刚才哪一步可以更好” | ≥ 半数孩子看不懂静态缩略盘 | 加速推进 W3「互动重走复盘」与 W2「棋盘红绿因果箭头」 |
| **真机 PWA & 性能** | iPadOS Safari 主屏幕启动、飞行模式、`.m4a` Range 播放、Stockfish 首步耗时 | 首步等待 > 2.5 s 或音频卡顿 | 调整 Stockfish `movetime` 上限、核查 `sw.js` 206 切片与核心缓存清单 |
| **昼夜与美学** | 自然光下白昼清晰度、睡前夜课护眼度、多档案自助切换 | 任何文字发暗或找不到切换入口 | 微调 `base.css` 语义色阶与顶栏提示，并回填 `docs/progress.md` 阶段 0 基线 |

---

## 3. 支柱 1（W1）：离线同屏亲子对弈（Pass & Play）与联机一键直连

### 3.1 设计目标：抢占全球竞品空白的「家庭桌面共玩」场景

高铁上、露营桌、晚饭后茶几上——家长和孩子只需要**一台已装好 PWA 的平板或手机，完全不需要网络、房间码或服务器**，点开即下，下完直接用本地 Stockfish 一起看「本局亮点 + 互动复盘」。

### 3.2 模块架构与存储隔离

- **新增纯逻辑控制器 `src/local-match.js`**（无 DOM，不触碰 `src/match.js` 在线协议，也不污染 `chess-kids-game-v1` 电脑陪练存档）：
  - 内部驱动 `RulesGame` 校验每一步合法走法、王车易位、吃过路兵、升变、三次重复/五十步申请和棋、逼和/将死/子力不足判和；
  - 支持亲子友好配置：
    - `orientation`: `'face-to-face'`（**桌面面对面**：平板平放桌面，黑方棋子旋转 180° 面向坐在对面的家长，棋盘不跳动）或 `'flip-turn'`（**传手机轮转**：每走完一步温和翻转视角）；
    - `childSide`: `'w' | 'b' | 'both'`（决定哪一方可开启提示/安全格标记，以及复盘默认以哪一方视角生成亮点与建议）；
    - `allowUndo`: `true`（亲子默认不限悔棋，可一键关闭为正式赛制）；
    - `handicap`: `'none' | 'no-queen' | 'no-rook'`（**家长让子开局**，预设标准合法让子 FEN，让零基础孩子和会下棋的家长也能势均力敌！）。
  - 独立个人存档键 `chess-kids-local-match-v1`（纳入 `PERSONAL_KEYS` 按档案隔离、刷新可续局；非权威键，不破坏现有单档 JSON 备份 `BACKUP_VERSION = 1`）。
  - 对局自然结束后，复用 `reviewFacts`、`gameHighlights` 与 `engine.analyze`（本地 Stockfish 后台分析，离线已缓存即用，未缓存则优雅保留规则事实），家长可以和孩子一起在同屏复盘！

### 3.3 界面入口与联机一键直连

- **首页「和家长下一盘」与 `#online?mode=family` 升级为清晰的亲子双选项卡**：
  1. **「同一台设备面对面下」（默认高亮，零网络离线可用）**：选择视角模式（桌面面对面 / 传手机轮转）、可选家长让子（不让子 / 家长让一车 / 家长让一后）、开始对弈；
  2. **「两台设备房间码联机」**：保留既有全部功能，同时新增**一键直连链接**：
     - 创建房间后，在「复制房间码」旁增加「复制邀请链接」（生成 `${origin}${pathname}#online?room=${code}&mode=family`）；
     - 打开含 `?room=XXXXXX` 的链接时，`online-view.js` 自动预填 6 位房间码并聚焦「加入房间」按钮；
     - **零改动 `server/relay.js` 的「不保存状态」边界**。

---

## 4. 支柱 2（W2）：棋盘 SVG 因果箭头、攻击射线与 1 秒反例演练

### 4.1 设计目标：让 5–6 岁不识字的孩子“一眼看懂为什么”

当孩子走错、被拒绝或做出精彩战术时，不靠大段文字解释，而是在棋盘上用**克制、直观的博物矢量图示**把因果关系画出来，追平 DragonBox 的直觉教学力。

### 4.2 纯逻辑因果推导模块 `src/causal.js`（无 DOM）

接收当前 `board`（`RulesGame` 或 `DiagramBoard`）与走法/拒走上下文，输出声明式视觉指令：

```js
// 返回结构（纯数据，可 100% Node 单测）
{
  arrows: [{ from: 'f6', to: 'd4', tone: 'danger' | 'guide' | 'tactic' | 'block' }],
  squares: [{ square: 'd4', tone: 'danger' | 'block' | 'pin' | 'tactic' }],
  counterDemo: null | { tryMove: { from, to, promotion? }, replyMove: { from, to, promotion? } }
}
```

覆盖 **6 类核心因果场景**：

| 场景 | 触发时机 | 棋盘视觉呈现 |
| --- | --- | --- |
| **1. 送子 / 不安全吃子** | `lesson.js` 的 `safe-capture` / `principleHung` 拒走，或陪练「跟我学」送子提醒 | 朱砂红箭头从敌方反吃子指向落点格 + 目标格朱砂光圈；并提供 1 键「看反例」按钮，自动演示 1 秒“走上去 → 敌子反吃 → 温和复原”（动效关闭时直接静态画红箭头） |
| **2. 易位被阻挡或穿攻** | `castleStatus()` 返回 `castlePath` / `castleCheck` | 用淡朱砂箭头标出攻击易位路径（如 `f1`/`g1`）的敌方棋子，并高亮受攻击路径格 |
| **3. 绝对牵制不能动子** | 合法棋盘选中被绝对牵制的己方棋子并试图移开射线 | 用古铜虚线串联“敌方远程进攻子 → 被牵制子 → 己方王”，直观展示“它一走，王就露出来了” |
| **4. 正在被将军未应将** | `inCheck` 状态下走子未能解除将军 | 朱砂粗箭头从将军棋子直指己方王格，高亮双端 |
| **5. 直线棋子被阻挡** | `diagram.js` 或 `lesson.js` 中车/象/后试图跨越挡路棋子 | 淡黄铜虚线画到挡路格，挡路格闪烁柔和圆框标出“挡住了路” |
| **6. 战术成功高光** | 捉双、牵制、串击、闪击关卡通过瞬间 | 古铜金色双箭头从落点（或闪击子）同时指向被捉的两枚敌方目标，强化孩子对战术几何图形的肌肉记忆 |

### 4.3 渲染与无障碍约束

- 在 `src/ui/board-view.js` 中为 `.board` 增加统一复用的 `<svg class="board-causal-svg" viewBox="0 0 800 800" aria-hidden="true">` 叠加层（`z-index: 3; pointer-events: none`），自动适配 `flipped` 黑方翻转坐标；
- 所有箭头走昼/夜语义色令牌（白昼深朱砂/古铜金、夜课亮珊瑚/暖烛金），在 5 套棋盘材质上均保持清晰辨识；
- 下一次点击/走子或 2.6 秒后自动淡出，不遮挡操作；文字与语音提示完整保留，不依赖颜色或动画传达唯一信息。

---

## 5. 支柱 3（W3）：互动重走复盘（Retry）与实战错题自动闭环

### 5.1 互动重走复盘（超越 Duolingo Game Review）

**现状**：`src/review-analysis.js` 已为每条改进项产出 `{ fen, played, best, kind, grade, loss }`，但页面仅渲染静态 `miniBoard(item.fen)` 与文字。

**升级方案**：
1. **新增纯逻辑控制器 `src/review-retry.js`**（无 DOM，不新起引擎，直接基于 `RulesGame(item.fen)`）：
   - 进入某条 `inaccuracy` / `blunder` 的「再试这一步」时，在复盘互动舞台还原到该步前的 `item.fen`（自动按玩家执棋方定向）；
   - 用 W2 因果箭头以淡朱砂虚线标出“刚才走的是这一步（`played`）”，邀请孩子亲手找到更好的走法；
   - **宽容且严谨的通过判定**（绝不出现“走出更强将杀却被判错”的死板行为）：
     - 走出 `item.best` → 立即通过；
     - 若原失误是 `missed-mate`，走出**任意一步将死** → 立即通过；
     - 若原失误是 `material-loss`（白送子），走出**不送子且解除了原被攻威胁或同等得子**的合法着法（若 Stockfish 可用则在后台轻量复核不亏子；离线或无引擎时用静态规则安全校验）→ 温和肯定通过并同时展示电脑推荐走法供对比；
   - 走错仍允许重试，点「看提示」依次高亮起子格 → 目标格（复用三阶提示风格），走对触发豆豆祝贺与「已修正」黄铜印章！
2. **界面集成**（[practice-view.js](file:///home/moos/koltz/chess/src/ui/practice-view.js)、[overview-view.js](file:///home/moos/koltz/chess/src/ui/overview-view.js)）：
   - 陪练结束页与成长页「最近对局」的每条 `blunder` / `inaccuracy` 建议旁新增两枚紧凑按钮（≥ 44×44 px）：**「再试这一步」**与**「收进错题本」**（若已自动收录则显示「已入错题本」）。

### 5.2 实战失误自动汇入错题本（打通「学 → 战 → 错 → 改 → 固」）

1. **向后兼容扩展 `chess-kids-mistakes-v1`**（[src/storage.js](file:///home/moos/koltz/chess/src/storage.js) `canonicalMistake` + [src/adaptive.js](file:///home/moos/koltz/chess/src/adaptive.js)）：
   - 保持 `MISTAKES_VERSION = 1` 与既有 `source: 'lesson' | 'generated'` 100% 兼容，新增 `source: 'game'`：
     ```js
     {
       id: 'game:<fenHash8>:<bestUci>',
       source: 'game',
       fen: '<validated FEN>',
       side: 'w' | 'b',
       played: { from, to, promotion? },
       best: { from, to, promotion? },
       kind: 'missed-mate' | 'material-loss' | 'position-loss',
       knowledge: 'checkmate' | 'capture-safety' | 'tactics-fork' | ...,
       difficulty: 2,
       wrongCount: 1,
       streak: 0,
       lastSeenDay: day,
       dueDay: day + 1,
       resolved: false
     }
     ```
   - `canonicalMistake` 对 `source: 'game'` 严格用 `validateFen(entry.fen)` + 合法着法校验（`best` 在 `fen` 下必须合法），损坏条目静默丢弃不影响其他错题。
2. **自动收录与「今天练 5 题」闭环**：
   - 陪练（含亲子同屏对弈）后台分析完成后，自动将最多 **1 条**最高优先级的 `blunder` 收录进 `chess-kids-mistakes-v1`（同一局面去重，不刷屏）；
   - `materializeMistake(entry)` 支持将 `source: 'game'` 物化为标准 `DrillSession` 题目（目标类型复用 `checkmate` 或新增轻量 `match-best` 校验，黑方执子时自动翻转棋盘为黑方视角！）；
   - 孩子次日在首页点「今天练 5 题」，就能亲手重做昨天实战中的真实失误，连续两次独立走对即毕业并可点亮「知错就改」徽章！

---

## 6. 支柱 4（W4）：阶梯迷你实战 + 6 位平滑梯度微缩对手

### 6.1 6 个阶梯迷你实战场景（填平 34 关到 32 子完整对局的鸿沟）

在 [src/practice.js](file:///home/moos/koltz/chess/src/practice.js) 扩展可选参数 `scenarioId`（全部使用合法 `RulesGame(initialFen)`，**绝不将无王示意棋盘传入引擎**），在陪练设置页顶部增加轻切换：「完整对局（32 子）」 / 「热身小实战（残局与开局）」。

| 场景 ID | 名称 | 推荐阶段 | 初始棋子构成 | 教学目标 |
| --- | --- | --- | --- | --- |
| `pawn-race` | 小兵大冒险 | 学完兵与升变 | 双方王 + 各 4 兵（合法残局） | 体会通路兵、兵升变和王的支援，无重子干扰 |
| `two-rooks` | 双车推土机 | 学完车与将死 | 白王+双车 vs 黑单王 | 最易建立成就感的轮流切线杀王实战 |
| `queen-mate` | 王后逼边杀王 | 学完后与逼和 | 白王+后 vs 黑单王 | 学会把黑王逼到边线并**避免逼和** |
| `rook-mate` | 单车压箱杀王 | 进阶残局 | 白王+车 vs 黑单王 | 掌握王车协作压缩小格子杀王 |
| `rook-vs-pawns` | 城堡守卫战 | 学完吃子保护 | 白王+车 vs 黑王+3 兵 | 学会用车安全吃孤兵、防止对手升变 |
| `opening-center` | 开局占中心 | 学完开局营地 | 标准 32 子初始局面（前 8 步高亮中心四格轻柔指引，8 步后可继续下完） | 实战养成“占中心、出轻子、早易位”习惯 |

- 热身小实战复用现有棋盘、拖拽、键盘、悔棋、豆豆语音、本局亮点与复盘逻辑；存档 `chess-kids-game-v1` 增加可选 `scenarioId`（缺省为 `null` 即标准对局，旧存档 100% 兼容）。

### 6.2 从 3 位扩展到 6 位平滑梯度微缩木雕对手

保留既有 3 个 `COMBOS` 组合向后兼容，新增平滑过渡的 3 位手工木雕微缩角色（画风严格同源 `assets/opponents/{pony,bishop,tower}.webp`，每张 320×320 WebP ≤ 8 KB，总增量约 24 KB）：

| 档位 | ID | 名字 | 视觉形象 | 引擎与参数起点 | 辅助与悔棋 | 定位 |
| :---: | --- | --- | --- | --- | --- | --- |
| 1 | `sprout` | **迷糊小芽**（新） | 戴小草帽的萌新木雕小兵 | 自研浅层（深度 1 + 受控教学宽容率，偶尔漏出安全吃子机会） | 跟我学（全提示 + 无限悔棋） | 帮刚学完走法的孩子稳稳赢得第一盘棋 |
| 2 | `pony` | **慢悠悠小驹**（既有） | 圆眼镜绿围巾木雕小马 | 自研引擎（既有 level 1） | 跟我学（全提示 + 无限悔棋） | 启蒙稳步陪练 |
| 3 | `owl` | **书卷小鸮**（新） | 捧小棋书的木雕猫头鹰 | Stockfish `Skill Level 0` / `depth 5` / `movetime 180 ms` | 自己试（可提示 + 5 次悔棋） | 填平自研到中档之间的最大陡坡 |
| 4 | `bishop` | **思思象骑士**（既有） | 绿披风持放大镜木雕象 | Stockfish `Skill Level 3`（既有 level 2） | 自己试（可提示 + 3 次悔棋） | 进阶中档核心对手 |
| 5 | `knight` | **疾风铁马**（新） | 戴古铜额甲的深胡桃木骑士 | Stockfish `Skill Level 6` / `depth 10` | 小棋手（1 次悔棋，无提示） | 战术工坊毕业后的战术实战对手 |
| 6 | `tower` | **石铁高塔卫**（既有） | 砂岩城冠铜盾木雕车 | Stockfish 最高标定档（既有 level 3） | 小棋手（无提示、不可悔棋） | 正式赛制终极守关 |

- **标定与降级护栏**：3 个新档位接入 `scripts/calibrate-engine.mjs` 固定局面标定并更新 `docs/engine-calibration.md`；Stockfish 不可用时，档位 3–6 全部平滑退回自研引擎，绝不报错中断；`storage.js` 旧偏好 `{ assistance, level }` 自动映射到对应 `pony` / `bishop` / `tower`，旧档与旧备份零破坏。

---

## 7. 支柱 5（W5）：18 模板求解器题库与绘本名局互动小故事

### 7.1 题库生成器扩充：从 6 模板 → 18 模板（支撑 6–12 个月每日练习）

在 [src/puzzle-generator.js](file:///home/moos/koltz/chess/src/puzzle-generator.js) 保持「固定种子确定性 + `RulesGame` 合法性 + `solve()` 可解性 + `replay()` 重放 + 解数上限防平庸题」五重校验，分两类新增 **12 个经典儿童棋艺模板**：

- **杀王模型家族（+5）**：
  1. `mate-ladder`（双车推土机一步杀）
  2. `mate-kiss`（后有子保护的贴身吻杀）
  3. `mate-smothered-basic`（角落憋闷马杀雏形）
  4. `mate-in-two-rook`（两步底线车杀：先将军逼入死角再杀）
  5. `mate-in-two-queen`（两步后配合杀王）
- **经典战术家族（+5）**：
  6. `pin-win`（直线绝对牵制赢子）
  7. `skewer-heavy`（象/车串击王与重子）
  8. `discovered-check`（闪将顺手吃无保护重子）
  9. `remove-defender`（先吃掉保护子，下步净吃目标）
  10. `deflection-mate`（引离唯一防守子达成底线杀）
- **特殊规则与残局技巧（+2）**：
  11. `en-passant-win`（吃过路兵破防或制造通路兵）
  12. `avoid-stalemate-win`（多后/多车优势局面下避开逼和并一步将死）

每个新模板均在 `tests/puzzle-generator.test.js` 验收固定种子可复现、批量生成去重且 100% 可解；`src/adaptive.js` 的「今天练 5 题」自动按知识点掌握度从全部 18 模板中自适应抽题，显著拉长长期耐玩度。

### 7.2 绘本名局小故事（6 篇互动故事微课）

- **纯数据模块 `src/stories.js`**（复用现有 `lesson.js` 棋盘求解与步进引擎，不引入新规则引擎）：
  - 每篇故事包含 3–5 步连续互动节点，每步配有简短故事化标题、豆豆口吻旁白、W2 因果箭头提示与 1 步互动解题，让抽象战术变成孩子记得住的“绘本故事”；
  - 入口位于「课程目录」底部「名局故事馆」或「我的成长 → 展馆」轻入口，不干扰原有 66 关主线地图编号与统计。
- **首批 6 篇故事**：
  1. 《四步陷阱与巧解》（识破并轻松反制“学者将死”）
  2. 《歌剧院的华丽一击》（保罗·莫菲 1858 歌剧院名局精简 3 步体验）
  3. 《小兵的万里长征》（突破阻拦冲上底线变身王后）
  4. 《双车接力筑高墙》（合作把孤王赶到边线）
  5. 《跳进角落的奇迹小马》（经典闷杀小剧场）
  6. 《绝境里的逼和魔术》（劣势时巧妙制造逼和守住半盘）

---

## 8. 工程约束、体积预算与 6 阶段实施路线

### 8.1 硬约束核对

1. **零打包器与模块边界**：继续坚持原生 ES Modules、无构建产物、`src/ui/*` 不含棋规与目标判定、不反向导入 `src/app.js`、`src/styles/` 保持 6 文件级联顺序。
2. **Stockfish GPL-3 边界**：仅通过 `src/stockfish.js` 的 UCI 文本通道在独立 Worker 调用，不入 `CORE_PRECACHE`。
3. **字体子集预算（45 KB）**：`assets/fonts/zcool-xiaowei-title.woff2` 保持 ≤ 45 KB，所有新增小标题统一使用 `--f-serif` / `--f-body`，零新增 `--f-display` 大标题字符。
4. **讲义配音（411 段）与扩展策略**：绝不改动既有 411 条已配音文案（`tests/lecture-manifest.test.js` 持续零回归）；新增模板与故事文案文字优先完整呈现，待 W0 真机试玩确认文案定稿后再统一按现有女童声管线增补配音片段，避免反复重录。
5. **PWA 核心缓存红线**：W4 新增 3 张对手 WebP（约 24 KB）+ 新增纯 JS 模块（约 40 KB），核心预缓存预计从 `1.90 MB` 温和增至 **`~1.98 MB`**（严格控制在 2.2 MB 以内），每阶段收尾运行 `npm run pwa:manifest`。
6. **存档与档案兼容**：不改 `BACKUP_VERSION = 1` 与既有权威键格式；新增 `chess-kids-local-match-v1` 与 `chess-kids-mistakes-v1` 的 `source: 'game'` 均属非权威个人键（按档案隔离、损坏静默修复、旧数据无损升级）。
7. **可访问性与昼/夜全兼容**：全部新增界面同时适配白昼博物书与夜课剧场、320–1280px 零横向溢出、44×44 px 触控区、键盘可达与动效开关/`prefers-reduced-motion`。

### 8.2 分阶段实施路线（每阶段独立可验收并自动本地提交）

| 阶段 | 核心交付 | 新增/核心改动文件 | 自动化与浏览器验收 |
| --- | --- | --- | --- |
| **W0：真机校准** | 执行 15 分钟儿童与真机 PWA 实测，回填 `docs/progress.md` 阶段 0 基线并整理微调清单 | `docs/progress.md`（按需微调文案/参数） | 真机记录表 + `npm run calibrate`（若调参） |
| **W1：同屏亲子 + 一键联机** | 离线面对面亲子对弈（Pass & Play：桌面 180° 面对面 / 轮转翻盘 / 家长让子 / 结束本地复盘）+ `#online?room=...` 邀请链接 | `src/local-match.js`、`src/ui/online-view.js`、`src/storage.js`、`src/text.js`、`index.html`、`src/styles/views.css`、`tests/local-match.test.js` | `tests/local-match.test.js` + `verify:ui` 离线同屏走子/面对面 180° 翻转/让子开局/邀请链接预填 |
| **W2：棋盘视觉因果** | `src/causal.js` 6 类因果箭头与射线推导、棋盘 SVG 箭头叠加层、送子 1 秒反例演练按钮 | `src/causal.js`、`src/ui/board-view.js`、`src/ui/lesson-view.js`、`src/ui/practice-view.js`、`src/styles/board.css`、`tests/causal.test.js` | `tests/causal.test.js` + `verify:ui` 昼/夜双模式送子红箭头、易位阻挡射线与动效关闭降级截图 |
| **W3：互动复盘 + 实战错题闭环** | 复盘「再试这一步」互动修正舞台 + `blunder` 自动/一键进入 `chess-kids-mistakes-v1` 并在「今天练 5 题」重测毕业 | `src/review-retry.js`、`src/adaptive.js`、`src/storage.js`、`src/drill.js`、`src/ui/practice-view.js`、`src/ui/overview-view.js`、`tests/review-retry.test.js` | `tests/review-retry.test.js`、`tests/adaptive.test.js`、`tests/storage.test.js` + `verify:ui` 复盘重走修正与错题本毕业全链路 |
| **W4：迷你实战 + 6 位微缩对手** | 6 个热身小实战场景（兵赛跑/双车/单后/单车/守兵/占中心）+ 6 位平滑梯度手雕微缩对手（含 3 张新 WebP）与 Stockfish 标定 | `src/practice.js`、`src/engine.js`、`src/stockfish.js`、`src/ui/practice-view.js`、`assets/opponents/{sprout,owl,knight}.webp`、`scripts/calibrate-engine.mjs` | `tests/practice.test.js`、`npm run calibrate` + `verify:ui` 6 位对手与迷你实战昼/夜全视口截图 |
| **W5：18 模板题库 + 绘本名局故事** | 12 个新增确定性求解器模板（总计 18 模板）+ 6 篇绘本名局互动小故事 | `src/puzzle-generator.js`、`src/stories.js`、`src/adaptive.js`、`src/ui/overview-view.js`、`tests/puzzle-generator.test.js`、`tests/stories.test.js` | 全量 18 模板 300+ 种子求解与重放测试 + 6 篇故事逐篇通解测试 + `verify:ui` |

---

## 9. 总结验收标准

当 **W0–W5** 全部落地后，产品将达成以下可验证指标：

1. **真实世界闭环**：完成至少 1 轮真机（iPadOS/Android）与 3–5 名目标年龄儿童的独立试玩，并在 `docs/progress.md` 记录真实基线与调整结果；
2. **零门槛因果理解**：送子、易位受阻、牵制、将军与战术成功均能在棋盘上直接以矢量箭头/高亮直观呈现，5–6 岁儿童仅凭画面 + 女童声即可理解；
3. **以战养学闭环**：任意一局陪练或亲子对弈的明显失误均可当场亲手「再试这一步」修正，并自动汇入错题本进入「今天练 5 题」间隔毕业；
4. **平滑实战成长与半年耐玩度**：6 个迷你实战场景 + 6 位平滑梯度微缩对手 + 18 个求解器验证题库模板 + 6 篇互动名局故事，消除从规则启蒙到实战对弈的断层；
5. **独一无二的家庭离线桌面体验**：无网络环境下打开 PWA，家长与孩子可在同一台平板面对面下完一整局（支持让子与 180° 对向棋子），并当场使用本地引擎完成亲子复盘；
6. **全量工程门禁绿灯**：`npm run pwa:manifest`（核心 ≤ 2.2 MB）、`npm test`、`npm run lint`、`npm run format:check`、`npm run calibrate` 与 `npm run verify:ui` 零失败。
