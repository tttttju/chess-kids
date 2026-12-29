# 开发计划与进展

更新时间：2026-12-29
当前阶段：教学深度与家庭共玩跃迁方案**全部前端支柱（W1–W5）均已实现并通过验证**：第一波（W1 离线同屏亲子对弈与联机一键直连、W2 棋盘 SVG 因果箭头与 1 秒反例演练、W5-A 求解器题库 6 → 18 模板）与第二波（W3 互动重走复盘与实战错题闭环、W5-B 6 篇绘本名局互动小故事）已合入 `main`，第三波收官（W4 6 个阶梯迷你实战场景与 6 位平滑梯度微缩木雕对手、新引擎标定报告）已在分支 `feat/w4-mini-practice-opponents` 实现。接下来重点进入 **W0 真实设备与儿童试玩校准**。
最近合并：PR #5 引擎评分复盘。此前 PR #4 修正联机和棋与断线同步。

本文件是整个项目的**统一计划与进展入口**：总体开发计划、各阶段状态、功能状态、验证基线都在这里维护，具体实施方案通过链接进入各设计文档。

## 总体开发计划（十倍升级）

总提案：[`2026-12-10-ten-x-upgrade-design.md`](design/2026-12-10-ten-x-upgrade-design.md)（顺序、指标定义、不做的事）。顺序为：先测量和试玩，同时接入 Stockfish；再做兴趣第一批；然后扩内容和自适应练习；最后是账号。预计合计约 19 周，未经实际排期验证。

| 阶段 | 内容 | 状态 | 实施方案 |
| --- | --- | --- | --- |
| 0 | 本机学习记录、家长周报、儿童试玩 | **事件流与家长周报已实现**（2026-12-20）；儿童试玩与基线回填待真实参与者 | [`2026-12-17-learning-log-daily-tasks-design.md`](design/2026-12-17-learning-log-daily-tasks-design.md)（含试玩脚本） |
| 1a | 接入 Stockfish（中等/最高难度与复盘） | **已实现**（2026-12-17）；参数起点待儿童试玩和平板实测确认 | [`2026-12-10-stockfish-engine-design.md`](design/2026-12-10-stockfish-engine-design.md) |
| 1b | `src/app.js` 按页面拆分（`src/ui/*`）与样式模块化 | **已实现**（2026-12-19：`app.js` 277 行组合根 + 8 个 `src/ui/*` 视图模块；样式表按级联顺序拆为 6 个 `src/styles/*.css`） | [`2026-12-19-maturity-roadmap-design.md`](design/2026-12-19-maturity-roadmap-design.md) 第 5 节 |
| 2 | 兴趣第一批：角色、即时反馈、闯关地图、本局亮点 | **4 项已实现**（2026-12-17）；儿童试玩验收未做 | [`2026-12-17-companion-map-design.md`](design/2026-12-17-companion-map-design.md) |
| 2 | 兴趣第一批：每日小任务 | **已实现**（2026-12-20）；儿童试玩待做 | [`2026-12-17-learning-log-daily-tasks-design.md`](design/2026-12-17-learning-log-daily-tasks-design.md) 第 5 节 |
| 3 | 战术/开局/残局/记谱课程 + 题库生成器 | **已实现**（2026-12-22：66 关 / 9 个地区 + 100+ 种子题库生成器 + 关内「看一遍」嵌入预览） | [`2026-12-22-stage3-advanced-courses-design.md`](design/2026-12-22-stage3-advanced-courses-design.md) |
| 4 | 自适应每日练习、错题本 | **已实现**（2026-12-22：掌握度估计、错题本间隔毕业、首页「今天练 5 题」与每日任务联动） | [`2026-12-22-stage4-adaptive-practice-design.md`](design/2026-12-22-stage4-adaptive-practice-design.md) |
| 5 | 兴趣第二批：图鉴、徽章、小天地、有名字的对手、和家长下一盘；复盘分级 | **已实现**（2026-12-24：6 张棋子图鉴、12 枚成长徽章、我的小天地 3 套棋盘风格与 5 档豆豆徽饰、三位具名对手、亲子入口、复盘三档分级与 Stockfish 标定） | [`2026-12-24-stage5-interest-and-review-design.md`](design/2026-12-24-stage5-interest-and-review-design.md) |
| 用户管理 1 | 本机小棋手档案、切换、旧存档接管、单档备份与恢复 | **已实现**（2026-12-19）；真实家庭试玩待验证 | [`2026-12-19-local-profiles-design.md`](design/2026-12-19-local-profiles-design.md) |
| 6 | 账号同步、联机重连、家长报告 | 待设计。需先修订转发服务「不保存状态」边界，并补充未成年人个人信息合规方案 | 总提案 4.6 节 |
| 后续 | 可安装、可离线（PWA） | **已实现**（2026-12-24：零打包器经典 SW、`manifest.webmanifest`、4 张应用图标、分层缓存、Range 206 切片、安全更新横幅、成长页离线缓存卡片与联机离线提示；真机 iPadOS/Android 与 Pages 子路径实测待做） | [`2026-12-24-pwa-offline-design.md`](design/2026-12-24-pwa-offline-design.md) |
| 后续 | 教学深度与家庭共玩跃迁（W0 真机试玩校准、W1 离线同屏亲子对弈与邀请直连、W2 棋盘 SVG 因果箭头与反例演练、W3 互动重走复盘与实战错题闭环、W4 迷你实战与 6 位微缩对手、W5 18 模板题库与名局故事） | **W1–W5 全部前端支柱已实现**（2026-12-29：W1/W2/W3/W4/W5-A/W5-B 均已合入 `main`）；**W0 真机与儿童试玩校准**待实际参与者执行 | [`2026-12-29-world-class-pedagogy-and-family-play-design.md`](design/2026-12-29-world-class-pedagogy-and-family-play-design.md) |
| 后续 | 双人联机易用性与断线容错升级（90 秒短时宽限重连与同标签刷新恢复、HTTP 健康检查、局域网默认地址推断、自包含服务地址邀请链接与零依赖 SVG 二维码、粘贴提取与回车加入、防误触确认、换边再战/协商和棋/单步悔棋与赛后复盘） | **已实现**（2026-12-29）；真实双设备跨网实测与 `wss://` 线上部署待做 | [`2026-12-29-online-usability-reconnect-design.md`](design/2026-12-29-online-usability-reconnect-design.md) |
| 附加 | 规则动画页配音与视觉对齐（独立页面，13 课 / 38 段讲义朗读 + 与主站夜课剧场联动精修） | **已实现**（2026-12-18 第一期配音；2026-12-25 与主站夜课剧场视觉与移动端/嵌入态精修：深林暖烛色阶与四角古铜棋框、磨砂语音提示胶囊、13 课对应主站「去练」直达入口、全控件 44×44 热区、320px 单行页眉与可横向滑动星轨、关内 `?embed=1` 双栏一屏适配）；儿童试听未做 | [`2026-12-18-rules-animation-voice-design.md`](design/2026-12-18-rules-animation-voice-design.md) |
| 附加 | 主站美学重塑（方向 B：古典博物棋书 / 与规则动画昼夜双生） | **已实现**（2026-12-18）；离线字体回退待断网实测 | [`2026-12-18-editorial-aesthetic-design.md`](design/2026-12-18-editorial-aesthetic-design.md) |
| 附加 | 主站质感精修（古典博物棋书二期：去塑料感、去盒子化、棋盘材质与排版精修） | **批次 A–E 已实现**（2026-12-19）；真机性能对比与儿童试玩未做 | [`2026-12-19-ui-craft-refinement-design.md`](design/2026-12-19-ui-craft-refinement-design.md) |
| 附加 | 主站美学三期（典藏博物 × 昼夜剧场 × 微缩王国：全站昼夜双生、物理棋盘仪式、首页/成长页展馆重构、微缩角色与藏书卡、真·手绘路径地图） | **全部 5 批次已实现**（2026-12-24：昼夜双生底座与夜课自适应护眼棋盘、5 套棋盘材质与物理落子弧线/金色轨迹/印章仪式、居中目标星光灯塔、去盒子化开放边栏手札、首页扉页柔光融边与去盒子化今日棋桌、闯关地图 9 卷快跳书签与 S 形蛇形寻宝圆徽路径、3 位对手立体展台与难度菱形刻度、成长页雕塑数据栏/3 书签展馆/零裁切 4:5 3D 翻牌棋子藏书卡/内凹丝绒 12 枚实体勋章托盘/双栏平衡设置与家长页） | [`2026-12-24-aesthetic-phase3-design.md`](design/2026-12-24-aesthetic-phase3-design.md) |
| 附加 | 阶段评估与演进方案（Batch 0 止血、真机校准、1b 拆分、留存与进阶内容/手感收尾） | **Batch 0 与 Batch 2 已实现**（2026-12-19）；Batch 1 真机校准与 Batch 3 留存/进阶内容待真机反馈后实施 | [`2026-12-19-maturity-roadmap-design.md`](design/2026-12-19-maturity-roadmap-design.md) |
| 附加 | 声效与语音升级：12 种音频样本音效、豆豆语音、讲义全量配音朗读、音量档与避让 | **第一、二、三期均已实现**（2026-12-22：12 种样本音效、音量档、合成兜底；豆豆 35 段配音；courses.js 全部 308 条文案及共享反馈共 411 段配音、「读给我听」改造与自动朗读说明、主站移除 speechSynthesis）；儿童试听与坐标读音抽查待做 | [`2026-12-22-sound-voice-upgrade-design.md`](design/2026-12-22-sound-voice-upgrade-design.md) |


跨阶段待办（不随阶段推进自动消失）：儿童试玩、真实平板触屏验证、两台真实设备联机验证、转发服务 HTTPS 部署。

## 功能状态

| 范围 | 状态 | 证据 |
| --- | --- | --- |
| 本机多用户档案：目录与旧档接管、档间隔离、切换/编辑/删除、自定义头像导入、单档导出导入副本、占用与故障降级 | 已完成（2026-12-19）；真实家庭试玩待验证 | `tests/profiles.test.js`、`tests/profile-backup.test.js`、`tests/practice.test.js`、`npm run verify:ui`（棋手弹窗、管理页、自定义头像导入、导出导入、删除确认、占用选择器与临时练习） |
| 66 个互动关卡：三种关卡模式、16 种目标类型、分步提示与示范、关内「看一遍」预览（含进阶三卷 26 关与记谱 6 关） | 已完成（2026-12-22） | `tests/lesson.test.js`、`tests/workflow.test.js`、`tests/puzzle-generator.test.js`（逐关验证练习与独立挑战、预览映射） |
| 确定性题库生成器：18 个模板（含杀王家族、经典战术、吃过路兵与避开逼和）、固定种子与五重求解器校验（可批量生成 180+ 不重复题目） | 已完成（2026-12-29 W5-A 从 6 模板扩充至 18 模板） | `tests/puzzle-generator.test.js`、`tests/adaptive.test.js` |
| 离线同屏亲子对弈（Pass & Play）与联机一键邀请链接：桌面 180° 面对面 / 传手机轮转、家长让一车/让一后开局、按档案隔离续局、赛后本地复盘与 `#online?room=...` 自动填码 | 已完成（2026-12-29 W1）；真机平板面对面试玩待做 | `tests/local-match.test.js`、`npm run verify:ui`（`w1-local-face-to-face-day.png`、`w1-local-face-to-face-night.png`） |
| 棋盘 SVG 因果箭头与 1 秒反例演练：6 类纯逻辑因果推导（送子反吃、易位受阻/穿攻、绝对牵制、将军未应、直线阻挡、战术高光）、昼夜语义矢量层、关内「看反例」无损演示与陪练送子红箭头 | 已完成（2026-12-29 W2）；儿童理解度试玩待做 | `tests/causal.test.js`、`npm run verify:ui`（`w2-causal-day.png`、`w2-causal-night.png`） |
| 互动重走复盘（Retry）与实战错题自动闭环：陪练/亲子对弈/历史复盘「再试这一步」互动弹窗（含红虚线原走法、宽容且严谨的多解判定、两阶提示与「已修正」印章）+ `blunder` 自动/一键收录至 `chess-kids-mistakes-v1`（`source: 'game'` 兼容 v1）并在「今天练 5 题」翻转执棋重练毕业 | 已完成（2026-12-29 W3）；儿童复盘理解度试玩待做 | `tests/review-retry.test.js`、`tests/adaptive.test.js`、`tests/storage.test.js`、`npm run verify:ui`（`w3-retry-dialog-day.png`、`w3-retry-dialog-night.png`） |
| 绘本名局互动小故事（名局故事馆）：6 篇经典名局共 18 幕互动故事（学者反制、1858 巴黎歌剧院、小兵长征、双车高墙、角落闷杀、逼和魔术），复用 `lesson.js` 求解器与 W2 因果箭头提示 | 已完成（2026-12-29 W5-B）；儿童故事试玩待做 | `tests/stories.test.js`、`npm run verify:ui`（`w5b-story-opera-day.png`、`w5b-story-opera-night.png`） |
| 阶梯迷你实战与 6 位平滑梯度微缩对手：6 个合法残局/开局热身场景（小兵大冒险、双车推土机、王后逼边杀王、单车压箱杀王、城堡守卫战、开局占中心前 8 步中心指引）+ 6 位同源手工木雕对手（迷糊小芽/慢悠悠小驹/书卷小鸮/思思象骑士/疾风铁马/石铁高塔卫），含平滑降级、单档备份支持与引擎标定 | 已完成（2026-12-29 W4）；儿童棋力坡度试玩待做 | `tests/practice-w4.test.js`、`npm run calibrate`、`npm run verify:ui`（`practice-day-opponents.png`、`practice-night-1024.png`、`w4-mini-setup-day.png`、`w4-mini-two-rooks-day.png`、`w4-opening-center-night.png`） |
| 自适应每日练习「今天练 5 题」与错题本：知识点掌握度、间隔重现与毕业、`daily-drill-complete` 任务联动 | 已完成（2026-12-22） | `tests/adaptive.test.js`、`tests/events.test.js`、`tests/rewards.test.js`、`npm run verify:ui`（`drill-desktop.png`） |
| 掌握判定、知识点状态和复习推荐 | 已完成 | `tests/progress.test.js`、`tests/workflow.test.js` |
| 间隔复测（1、3、7 天）与到期推荐 | 已完成 | `tests/progress.test.js`、`tests/storage.test.js`、`npm run verify:ui` |
| 三档电脑陪练、三种推荐辅助组合、悔棋和规则事实回顾 | 已完成 | `tests/practice.test.js`、`tests/engine.test.js`、`tests/stockfish.test.js` |
| 棋盘标记：关卡、陪练、联机都标出最后一步（关卡含脚本回应，陪练与联机标对手走法；含文字播报与语音标签），执黑时陪练与联机翻转为黑方视角 | 已完成 | `tests/practice.test.js`、`tests/match.test.js`、`tests/workflow.test.js`、`npm run verify:ui`（`practice-black-view.png`、`online-last-move.png`、`lesson-keyboard.png`） |
| 本机存档：课程记录、当前对局、偏好、最近十局历史和旧版本迁移 | 已完成 | `tests/storage.test.js`、`tests/practice.test.js` |
| 棋盘操作：点击、鼠标/触屏拖拽、键盘 | 已完成；真实平板手感待验证 | `npm run verify:ui` |
| 本机朗读（讲义配音版）：关卡/陪练「读给我听」播预生成女童声片段（说明→反馈→提示，再点即停），进入关卡自动朗读说明（默认开、可独立关闭），主站不再使用 `speechSynthesis` | 已完成（2026-12-22）；坐标读音与儿童试听待验证 | `tests/lecture-voice.test.js`、`tests/lecture-manifest.test.js`、`npm run verify:ui`（音频播放记录、`speechSynthesis` 零调用断言） |
| 双人联机：房间码、转发服务（含 HTTP 健康检查与 90 秒断线宽限重连）、自包含邀请链接与零依赖 SVG 二维码、粘贴提取与回车加入、防误触确认、双方走子/同步、换边再战/协商和棋/单步悔棋、赛后亮点与可选本地复盘、断线提示 | 已完成（2026-12-29 易用性与断线容错升级）；真实双设备跨网实测待验证 | `tests/relay.test.js`、`tests/match.test.js`、`tests/online.test.js`、`tests/qr.test.js`、`tests/local-match.test.js`、`npm run verify:ui` |
| 引擎评分复盘：规则事实后最多三条（1 条好棋 + 2 条改进项）电脑建议，分为「好棋 / 可以更好 / 明显失误」三档，后台分析、历史更新、旧记录兼容与降级 | 已完成（2026-12-24 三档分级） | `tests/review-analysis.test.js`、`tests/storage.test.js`、`tests/profile-backup.test.js`、`npm run calibrate`、`npm run verify:ui`（`practice-analysis.png`、`practice-analysis-good.png`） |
| 兴趣第二批：6 张棋子图鉴（解锁/翻面温习/精研金印）、12 枚事实驱动成长徽章、我的小天地（3 套棋盘风格、5 档豆豆徽饰、惯用执棋方，个人键 `chess-kids-corner-v1` 隔离）、三位具名电脑对手、「和家长下一盘」首页快捷入口 | 已完成（2026-12-24）；儿童试玩观察待做 | `tests/rewards.test.js`、`tests/storage.test.js`、`tests/profiles.test.js`、`npm run verify:ui`（`growth-stage5-desktop.png`、`growth-stage5-320.png`、`practice-opponents.png`） |
| 可安装与分层离线（PWA）：零打包器经典 SW、`manifest.webmanifest`、4 张应用图标、核心外壳预缓存（98 文件 / 1.74 MB）、按需/可选媒体包与 Range 206 切片、安全更新横幅、成长页离线缓存卡片、联机离线提示 | 已完成（2026-12-24）；真机 iPadOS/Android 与 GitHub Pages 子路径实测待做 | `tests/pwa-manifest.test.js`、`tests/pwa.test.js`、`npm run verify:ui`（`growth-offline-desktop.png`、`growth-offline-320.png`、CDP 离线检查） |
| Stockfish 接入：中等/最高难度走法、对局复盘、失败退回自研引擎/规则事实与关于许可入口 | 已完成 | `tests/stockfish.test.js`、`tests/engine.test.js`、`npm run calibrate`、`npm run verify:ui` |
| 三档难度、Stockfish 走法与复盘 profile 固定局面标定 | 已完成 | `npm run calibrate`、[`docs/engine-calibration.md`](engine-calibration.md) |
| 陪练角色「小兵豆豆」：学习页和陪练页按事实显示表情与台词，固定轮换；35 段女童声台词配音（通用播放器、开关与配音音量、播放时音效压低） | 已完成；配音 2026-12-22，儿童试听未做 | `tests/companion.test.js`、`tests/voice-player.test.js`、`tests/companion-voice.test.js`、`npm run verify:ui` |
| 闯关地图「微缩王国」：九个地区 66 个站点、下一站高亮与首页入口、地图/列表切换 | 已完成（2026-12-22 扩展至 9 地区 / 66 站点） | `tests/map.test.js`、`npm run verify:ui` |
| 本机学习事件流、家长周报与每日小任务：10 类事实事件、1000 条滚动、7 天回访与值得再练的关卡、首页三任务与全部点亮庆祝 | 已完成（2026-12-20）；儿童试玩与基线回填待做 | `tests/events.test.js`、`tests/report.test.js`、`tests/rewards.test.js`、`npm run verify:ui`（完成练习点亮任务、周报展开与 320px 无溢出、练习开始/结束事件、刷新不重复记录、全部完成庆祝） |
| 即时反馈：12 种事件音效（AI 生成样本 + 合成兜底）、音量三档与动效开关、讲义配音与自动朗读说明，独立保存偏好 | **样本音效、豆豆与讲义配音均已实现**（2026-12-22）；儿童试听未做 | `tests/feedback.test.js`、`tests/lecture-voice.test.js`、`tests/lecture-manifest.test.js`、`npm run verify:ui` |
| 本局亮点：结束页优先展示规则可复现的正面事实并写入历史 | 已完成 | `tests/highlights.test.js`、`npm run verify:ui` |
| 规则动画配音：38 段女童声讲义朗读、读完再走、暂停/倍速/切课同步、开关与静默降级 | 已完成；儿童试听待做 | `tests/animation-voice.test.js`、`npm run verify:ui` |
| 主站美学重塑（古典博物棋书）：全站共享 SVG Staunton 棋子、实木外槽坐标棋盘、1024×768 单屏舞台、首页扉页、无白雾博物舆图、桌游化选边/房间码与成长集章册 | 已完成 | `tests/pieces-svg.test.js`、`npm run verify:ui`（SVG/零 Unicode/一屏无遮挡断言与全视口截图） |
| 主站质感精修（二期批次 A–D）：L0–L2 三级容器去盒子化、按钮去硬底边、棋格色阶与整盘柔光肌理、棋子四阶渐变与双层贴地投影、地图六区构图与站点排版、工具栏按频率分组、成长页纸面复选框与集章三态、豆豆融底去框、字体回退栈 | 已完成；批次 E 可选增强与真机试玩待做 | `npm run verify:ui`（44×44 点击区审计、320px 四角走棋、站点末行单字检查、字体加载记录、屏蔽字体回退截图与全部视口截图） |
| 本地标题字体子集（二期批次 E）：站酷小薇体 211 字符 woff2（42.9 KB）、OFL 声明与页脚披露、离线标题渲染 | 已完成（2026-12-22 含 Ⅶ–Ⅸ、进阶卷与记谱课标题） | `tests/font-subset.test.js`、`npm run verify:ui`（`home-fonts-blocked.png`） |
| GitHub Pages 发布工作流 | 已配置 | `.github/workflows/pages.yml` |

## 待办与未验证

- [x] 提交工作区改动（2026-12-06 间隔复测、2026-12-17 角色与地图及 Stockfish 接入、2026-12-19 二期质感精修批次 A–E）
- [x] 修复「吃子保护」X 射线误判：`src/review.js` 的 `isCapturedPieceDefended` 改在走子重放之后用合法反吃着法判定，`reviewFacts` 与 `gameHighlights` 同口径；新增 X 射线 / 牵制 / 过路兵 / 普通无保护 4 类单测（2026-12-19）
- [x] 修复 `scripts/verify-ui.mjs` 的 `Control+A` 全选失效：改为 `replaceInputText` 辅助（DOM `select()` + 退格 + 输入），macOS 与 Linux 均平台无关（2026-12-19）
- [x] 本机小棋手档案（用户管理第一阶段）：本机默认档/切换/编辑/删除/占用门禁/单档 JSON 备份与恢复、旧存档接管与失败降级（2026-12-19）
- [ ] 家庭试玩：两名孩子自助切换并续局、家长独立备份恢复（本机档案方案 §7；依赖真实家庭参与者）
- [x] 阶段 0 + 每日小任务：学习事件流、家长周报与首页任务卡（2026-12-20）
- [ ] 儿童试玩：按学习记录方案第 9 节执行并回填阶段 0 基线（首次独立通过率、主动开始练习次数、7 日回访；依赖实际参与者）
- [x] 确认规则动画配音声线（女童声）并实现第一期（38 段生成、同步播放器、开关与降级，2026-12-18）
- [ ] 规则动画配音儿童试听：语速、读音与术语理解（依赖实际参与者）
- [ ] 邀请目标年龄儿童试玩，观察能否自主开始、理解反馈并迁移到新题（设计 §9；依赖实际参与者）
- [ ] 观察孩子是否主动点下一站、是否喜欢豆豆、音效是否嫌吵（角色+地图方案 §8；依赖实际参与者）
- [ ] 在真实平板上检查触屏拖拽手感和页面滚动（方案 §8）
- [ ] 用两台真实设备在不同网络下验证创建、加入、走子、断线和 WSS 部署（联机方案 §9 第 5 步）
- [ ] 根据试玩反馈调整课程文字、提示和难度
- [ ] 观察孩子是否喜欢有名字的对手、能否看懂棋子图鉴背面说明、是否觉得「好棋 / 可以更好 / 明显失误」语气友好易懂（阶段 5 方案 §6；依赖实际参与者）
- [ ] PWA 真机与子路径验收：iPadOS Safari「添加到主屏幕」独立窗口启动、飞行模式完整学习与 `.m4a` Range 播放实测；Android Chrome 安装弹窗与 maskable 图标裁切实测；GitHub Pages `/chess-kids/` 子路径新版本更新横幅与无串档验证（PWA 方案 §7）
- [ ] 根据儿童反馈调整复盘阈值和文案
- [ ] 在真实平板上记录 Stockfish 首次加载和每步等待时间，并由儿童试玩确认中等难度棋力档位与复盘参数（标定起点见 [`docs/engine-calibration.md`](engine-calibration.md)）
- [x] 第二版：间隔复测（1、3、7 天）
- [x] 十倍升级第一批：角色「小兵豆豆」、地图「微缩王国」、即时反馈、本局亮点（2026-12-17）
- [ ] 第二版：更多辅助与难度组合
- [ ] 后续：大语言模型讲解、自由问答和语音教练

2026-12-29 教学深度与家庭共玩跃迁第三波收官（W4）更新：新增 `src/practice-scenarios.js` 与 3 幅同源手工木雕对手 WebP 肖像（`sprout.webp` 6.3 KB、`owl.webp` 6.6 KB、`knight.webp` 6.9 KB），将陪练扩展为 6 位平滑梯度对手（迷糊小芽/慢悠悠小驹/书卷小鸮/思思象骑士/疾风铁马/石铁高塔卫，对应深度 1 宽容自研、既有自研、Stockfish Skill 0/depth 5、Skill 3、Skill 6/depth 10、Skill 20 及平滑自研降级）与 6 个热身小实战场景（含双色自动镜像开局、开局占中心前 8 步中心四格轻柔指引及单档 JSON 备份重放支持）。重跑 `npm run calibrate` 刷新 [`docs/engine-calibration.md`](engine-calibration.md)，395 项 Node 测试、`npm run lint`、`npm run format:check`、`npm run pwa:manifest` 与含 W4 全链路用例的 `npm run verify:ui` 全部通过。

2026-12-29 教学深度与家庭共玩跃迁第二波（W3 + W5-B）集成更新：390 项 Node 测试全部通过（新增 `tests/review-retry.test.js` 8 组、`tests/stories.test.js` 5 组及 `tests/adaptive.test.js` / `tests/storage.test.js` 实战错题闭环校验），`npm run lint`、`npm run format:check`、`npm run verify:ui` 全部通过。W3 新增纯逻辑 `src/review-retry.js` 与共享弹窗 `src/ui/review-retry-dialog.js`，在陪练结束页、离线亲子复盘与成长页最近对局提供「再试这一步」与「收进错题本」按钮，自动将每局最多 1 条高优 `blunder` 写入 `chess-kids-mistakes-v1`（`source: 'game'` 保持 `MISTAKES_VERSION = 1` 兼容并在存储层校验 FEN 与最佳着法合法性），并在 `DrillSession` / `drill-view.js` 完整支持黑方视角翻转、红虚线因果提示与两次干净答对毕业；W5-B 新增 `src/stories.js`（6 篇名局共 18 幕，每幕通过求解器与重放校验）与 `src/ui/story-view.js`（课程目录底部「名局故事馆」书架与 `#story?id=...` 互动剧场，复用 W2 因果箭头提示与「读完」印章）。刷新 `sw-manifest.js`（核心 114 文件 / 2.14 MB，保持在 2.2 MB 预算内），411 段讲义语音与 45 KB 标题字体子集零回归。

2026-12-29 教学深度与家庭共玩跃迁第一波（W1 + W2 + W5-A）集成更新：375 项 Node 测试全部通过（新增 `tests/local-match.test.js` 8 组、`tests/causal.test.js` 9 组及 `tests/puzzle-generator.test.js` 18 模板 360+ 种子校验），`npm run lint`、`npm run format:check`、`npm run verify:ui` 全部通过。W1 新增 `src/local-match.js` 与个人隔离键 `chess-kids-local-match-v1`，在 `#online-view` 提供「同一台设备面对面下」（180° 面对面/传手机轮转、家长让车/让后、赛后惰性本地引擎复盘）与「两台设备房间码联机」（新增一键邀请链接复制与 `?room=` 自动预填聚焦），零改动 `server/relay.js` 无状态边界；W2 新增纯逻辑 `src/causal.js` 与 `board-view.js` 的 `.board-causal-svg` 矢量叠加层，覆盖 6 类因果场景并在关卡中提供 1 秒无损「看反例」演练与陪练送子红箭头；W5-A 将 `src/puzzle-generator.js` 扩充至 18 个求解器验证模板（180 题唯一 FEN 批生成约 3.3 s）。刷新 `sw-manifest.js`（核心 110 文件 / 2.04 MB，控制在 2.2 MB 预算内），411 段讲义语音与 45 KB 标题字体子集零回归。

2026-12-25 规则动画页（`rules-animation.html`）联动精修更新：356 项 Node 测试通过（新增 `CHAPTER_PRACTICE` 13 课去练入口有效性校验），`npm run lint`、`npm run format:check`、`npm run verify:ui` 全部通过。统一主站夜课剧场深林暖烛色阶与胡桃乌木四角古铜棋框，重排关内「看一遍」`?embed=1` 弹窗为紧凑双栏一屏无滚动（840×520 实测 `scrollH === clientH === 520`），修复 320px 页眉返回链接折行并升级全部播放控件为 ≥ 44×44 px 热区，移动端星轨改为可横向滑动并自动居中当前课，右侧讲义新增 13 课直达主站对应关卡/陪练的「去练」入口。刷新 `sw-manifest.js`。

2026-12-24 主站美学三期全 5 批次收口更新（典藏博物 × 昼夜剧场 × 微缩王国）：355 项 Node 测试通过，`npm run lint`、`npm run format:check`、`npm run verify:ui` 全部通过。补齐并精修了批次 4–5 与全站视觉统一：夜课默认经典棋盘自适应低眩光暖烛石板/森苔色阶与暖羊皮豆豆圆章；落子 SVG 金色弧形轨迹线、空目标格居中呼吸星光灯塔、陪练胜局与每日 5 题通关印章、右侧开放边栏手札化；闯关地图新增 9 卷横向快跳书签与 S 形蛇形蜿蜒圆徽路径（外侧弯道弧线零遮字、已通关段镀金点亮、画板底部柔光溶入）；陪练设置页三位对手升级为完整微缩展台与难度菱形刻度；成长页新增顶部 Cinzel 雕塑核心指标栏、棋子图鉴改用精确 4:5 比例彻底消除王/后/象冠冕裁切并去除三层套娃虚线框、12 枚成长徽章置入内凹陈列托盘、设置与家长页改为双栏平衡排版；首页扉页白昼柔光羽化融合、亲子入口去框轻量排印、旅程条开放化与手机端首屏收紧。刷新 `sw-manifest.js`（核心 108 文件 / 1.90 MB）。真机自然光/夜间护眼舒适度与儿童试玩观察仍待真实参与者验证。

2026-12-24 PWA 可安装与分层离线更新：353 项 Node 测试通过（新增 `tests/pwa-manifest.test.js` 3 项与 `tests/pwa.test.js` 5 项，覆盖 Manifest/图标/核心清单哈希、可选媒体包边界、查询串忽略、导航回退、Range 206/416 切片、旧核心缓存清理、SW 更新确认与离线包下载/取消/清理）；`npm run lint`、`npm run format:check`、`npm run verify:ui` 全部通过（`contextPwa` 验证 Manifest/SW 激活、CDP 离线重载、闯关走子、陪练退回自研引擎、联机离线提示、规则动画离线与成长页缓存卡片 1024px/320px 审计；6 个模拟断网的拦截测试页增加 `setBypassServiceWorker(true)` 避免 SW 绕过拦截）。保持零打包器方案，生成 `sw-manifest.js`（核心 `57e6447d53`：98 文件 / 1.74 MB；进阶包 76 文件 / 5.39 MB；全部讲义包 411 段 / 18.20 MB）。真机 iPadOS/Android 与 GitHub Pages 子路径更新横幅待实测。

2026-12-18 主站美学重塑更新：213 项 Node 测试通过（新增 `tests/pieces-svg.test.js` 4 项）；`npm run lint`、`npm run format:check`、`npm run verify:ui` 全部通过（全站棋盘改为定制 SVG 雕塑棋子且无 Unicode 棋符、1024×768 关卡舞台一屏完整且不被顶栏遮挡、320–1280 全视口零溢出）。

2026-12-19 主站质感精修（二期批次 A–E）更新：216 项 Node 测试通过（新增字体子集覆盖/体积/许可 3 项）；`npm run lint`、`npm run format:check`、`npm run verify:ui` 全部通过。`npm run verify:ui` 新增：常规控件 44×44 点击区审计（棋格按窄屏例外单列）、320px 视口四角点选与走棋（棋格实测 32px 并记录）、站点标题末行单字检查（1024/390）、字体加载记录与屏蔽 Google Fonts 的回退截图。批次 E 新增 `npm run fonts` 子集重建命令（README 已更新）。§8.3 性能对比：headless Chrome 同一拖拽三轮，一期与二期帧耗时 p95 均 ≈16.7 ms、长任务 0，未出现稳定变慢；真机低性能设备对比待做。一期基线截图存于 `ui-shots/phase1-baseline/`，各批次对比图存于 `ui-shots/phase2-batch*/`。

2026-12-19 演进方案 Batch 0 + Batch 2 更新：263 项 Node 测试通过（含吃子保护判定新单测 4 项）；`npm run verify:ui` 在 macOS（`/Applications/Google Chrome.app`）全量通过——`Control+A` 超时修复后档案编辑/导入/长昵称用例零超时。`src/app.js` 拆为 277 行组合根 + `src/ui/`（dom / lesson-nav / board-view / overview-view / lesson-view / practice-view / online-view / profile-view），行为零变更；`src/style.css` 按原级联顺序拆为 `src/styles/` 六个样式表（base / home / board / views / responsive / profiles，responsive 保持在 profiles 之前以确保覆盖关系），字体子集 URL 相应调整。Batch 1（真机校准）与 Batch 3（留存闭环、进阶关卡、落子动效等）待真机反馈后实施。

2026-12-20 学习记录、家长周报与每日小任务更新：282 项 Node 测试通过（新增 `tests/events.test.js` 6 项、`tests/report.test.js` 5 项、`tests/rewards.test.js` 8 项）；`npm run lint`、`npm run format:check`、`npm run verify:ui`（macOS `/Applications/Google Chrome.app`）全部通过。事件流 `chess-kids-events-v1` 纳入个人档案键隔离与删除清理，但不进入单档 JSON 备份（非权威数据）；`weeklyReport` 与 `dailyTasks` 为纯逻辑，`overview-view.js` 渲染首页任务卡与成长页默认收起的「给家长」周报。`npm run verify:ui` 新增：完成练习后写入 `lesson-practice-pass` 且只含事实字段、首页任务 1 点亮而其余未点亮、成长页空态周报、周报默认收起 / 展开为 7 天格子与对应指标、展开周报在 320px 无横向溢出、陪练开始与提前结束事件、刷新不重复记录 `practice-end`、三项任务全部点亮后首页显示庆祝且 320px 无溢出。真实儿童试玩、儿童试玩基线与家长回访仍待完成。

2026-12-19 本机小棋手档案（用户管理第一阶段）更新：260 项 Node 测试通过（新增 `tests/profiles.test.js`、`tests/profile-backup.test.js` 与 `tests/practice.test.js` 切换挂起/保存重试等共 44 项）；`npm run lint`、`npm run format:check`、`npm run verify:ui` 全部通过。`npm run verify:ui` 新增：默认档接管与 1024 顶栏高度、切换弹窗单选组/方向键/Enter/Esc 焦点返回、添加棋手与档间隔离、自定义头像导入（拒绝 SVG 与损坏备份图片、验证旧回调不会覆盖其他棋手、导出提示包含头像、压缩为本机 data URL、顶栏/管理页/导入预览/备份保留）、陪练中切换续局、管理页编辑/导出/导入预览同名改名/删除确认默认焦点/删除默认档刷新不复活、双标签页占用选择器、联机未退出拒绝切换、长昵称 320–1280 布局与 44px 控件、存储拒绝时临时练习提示。`npm run fonts` 子集重建为 178 字符、36.8 KB。真实家庭试玩与家长独立备份恢复待验证。

2026-12-18 规则动画配音更新：202 项 Node 测试通过（新增配音同步与清单覆盖 14 项）；`npm run verify:ui` 新增配音手势解锁、暂停/切课同步、开关落盘恢复、关闭配音与音频不可用时动画照常推进检查。

2026-12-17 Stockfish 接入更新：187 项 Node 测试通过；`npm run calibrate` 52 项、0 项未通过；`npm run verify:ui` 新增 Stockfish 加载时机、中等难度走子、复盘建议和引擎文件不可用退回检查。

2026-12-17 角色+地图更新：167 项 Node 测试通过；`npm run verify:ui` 新增地图、角色台词、反馈开关和本局亮点检查。

2026-12-06 间隔复测更新：147 项 Node 测试通过。

## 当前验证基线

以下结果来自 2026-12-24 阶段 5、路线 A（PWA 可安装与分层离线）与主站美学三期全 5 批次完成后的工作区，修改后应重新运行：

- `npm test`：355 项全部通过（含阶段 5、`tests/board-motion.test.js`、`tests/pwa-manifest.test.js`、`tests/pwa.test.js`；`tests/font-subset.test.js` 与 `tests/lecture-manifest.test.js` 零回归通过）
- `npm run lint`、`npm run format:check`：通过
- `npm run calibrate`：55 项，0 项未通过（含 2026-12-24 新增的 Stockfish 三档复盘固定局面标定：`grade-good-scotch` 0 cp、`grade-inaccuracy-b4` 156 cp、`grade-blunder-qf7` 695 cp）
- `npm run verify:ui`：通过桌面/平板/手机布局、全站 SVG 棋子零 Unicode 棋符检查、1024×768 关卡舞台一屏无顶栏遮挡检查、闯关地图（9 地区 66 站点、列表切换、键盘进入）、记谱选择题（4 选项交互）、关内「看一遍」嵌入规则动画预览弹窗、角色台词、反馈开关与音效音量档落盘恢复、关闭声音后音量禁用、sfx 请求全部拦截时页面零报错且开关正常保存、鼠标与触屏拖拽、键盘、朗读、每日小任务、家长周报、历史回顾、刷新恢复、首页和课程页不加载 Stockfish、中等难度由 Stockfish 走子、Stockfish 复盘建议、引擎文件不可用降级、本局亮点、双浏览器联机对局、三次重复申请和棋、规则动画配音、豆豆语音、讲义配音与自动朗读、阶段 5（首页「和家长下一盘」跳转 `#online?mode=family` 文案与恢复、陪练设置页三位具名对手与对局播报「慢悠悠小驹走了：」、送后 `blunder` 与苏格兰开局 `good` 三档标签、成长页「我的小天地」主题/豆豆徽饰解锁与持久化及档案隔离、6 张棋子图鉴翻面、12 枚成长徽章、320px/1024px 无溢出与 44×44 点击区审计）、PWA 可安装与分层离线（Manifest/SW 激活、核心缓存、`#offline-card` 1024px/320px 与 44×44 点击区审计、CDP 离线重载/闯关/退回自研陪练/`#online` 离线提示/`rules-animation.html` 离线打开）、44×44 点击区审计、320px 四角走棋、站点末行单字检查与字体加载记录，以及本机棋手档案全部用例；本次首个引擎回合等待约 331 ms
- `ui-shots/`：本地生成的布局截图，不纳入版本库

## 已知限制

- 规则事实仍是复盘的权威来源；电脑建议最多三条（最多 1 条好棋 + 2 条改进项），只报告可复现的明显变化，失败时只显示规则事实。
- 复盘不展示评分、搜索深度或节点数，也不宣称“最佳走法”。
- 难度以试玩体验为准，不对外承诺等级分；只开放“跟我学 + 最低难度”“自己试 + 中等难度”“小棋手 + 最高难度”三种组合。
- 静态部署必须包含 `node_modules/chess.js/dist/esm/chess.js` 及其许可证，Stockfish 轻量单线程版的 `.js`、`.wasm` 和 `Copying.txt`，以及 PWA 文件（`manifest.webmanifest`、`sw.js`、`sw-manifest.js`、`sw-helpers.js` 和 `assets/icons/`）。
- PWA 离线能力需在首次联网访问并完成 Service Worker 安装（核心外壳 98 文件 / 1.74 MB）后生效；Stockfish 与配音音频按需缓存或由家长在「我的成长 → 离线使用与缓存」主动下载（进阶包 5.39 MB、全部讲义语音包 18.20 MB）；离线时双人联机不可用，仅提示联网。
- 中等难度棋力档位（Skill Level 3）和复盘参数（depth 14、单次 1500 ms）仍是标定起点值，需真实平板和儿童试玩后确认；不对外承诺等级分。
- 双人联机支持 90 秒短时断线宽限与同标签页刷新恢复（重连令牌仅存内存与 `sessionStorage`），不支持长时跨设备恢复、聊天、账号、计时、积分或观战；关闭标签页或超过宽限期需新建房间。
- 联机转发服务不在 GitHub Pages 上，需要单独的 Node.js 主机和 HTTPS 下的 `wss://` 地址；房间码即访问凭证。
- 儿童可用性尚未由实际参与者验证；学习事件流、每日小任务与家长周报的儿童试玩和阶段 0 基线回填同样待做。
- 学习事件流（`chess-kids-events-v1`）只保存在当前浏览器配置与档案中，最多保留最近 1000 条并滚动丢弃最旧记录；它不参与单档 JSON 备份，丢失或损坏只影响周报与任务点亮，不影响课程、对局和偏好等权威数据。
- 角色、地图、12 种事件音效（`assets/audio/sfx/`，15 个 m4a 约 170 KB）、豆豆台词配音（`assets/audio/companion/`，35 个 m4a 约 1.1 MB）与讲义/反馈配音（`assets/audio/lecture/`，411 个 m4a 约 18.2 MB）均为 AI 生成的原创素材，随仓库以 MIT 分发；反馈偏好（含音效/配音音量档、豆豆语音与自动朗读开关）独立保存在 `chess-kids-feedback-v1`，旧数据自动补中档/开。音效样本在首次用户手势后加载，缺失或解码失败退回合成音；配音缺失静默跳过。讲义按关预加载（单关最大约 271 KB），改讲义文案须重录对应段并运行 `npm run lecture:manifest`（需 macOS）。
- 本机棋手档案只保存在当前浏览器配置和站点来源的 localStorage（目录 `chess-kids-profiles-v1`，非默认档记录键前缀 `chess-kids-profile-v1:<uuid>:`）；更换浏览器/域名/端口或清除站点数据会丢失本机档案，可用单档 JSON 明文备份转移；最多 8 位棋手，无登录、权限或云同步，能使用该浏览器的人都能切换、查看、导出和删除档案；不支持 Web Locks 时禁用删除并提示只打开一个学习页。
- 规则动画配音为 AI 生成的原创女童声（38 段 m4a，约 2.6 MB），随仓库以 MIT 分发；偏好独立保存在 `chess-kids-rules-voice-v1`。改讲义文字后须重录对应段并运行 `npm run voice:manifest`（需 macOS）。规则动画页改用 ES 模块后需经静态服务器访问；配音在首次用户交互后生效。

## 文档入口

- 产品规格与验收标准：[`2026-11-02-chess-kids-design.md`](design/2026-11-02-chess-kids-design.md)
- 首版补齐方案：[`2026-11-30-v1-completion-design.md`](design/2026-11-30-v1-completion-design.md)
- 间隔复测方案：[`2026-12-06-spaced-retest-design.md`](design/2026-12-06-spaced-retest-design.md)
- 双人联机方案：[`2026-11-30-online-match-design.md`](design/2026-11-30-online-match-design.md)
- 双人联机易用性与断线容错升级方案：[`2026-12-29-online-usability-reconnect-design.md`](design/2026-12-29-online-usability-reconnect-design.md)
- 引擎评分复盘方案：[`2026-11-30-engine-review-design.md`](design/2026-11-30-engine-review-design.md)
- 十倍升级总提案：[`2026-12-10-ten-x-upgrade-design.md`](design/2026-12-10-ten-x-upgrade-design.md)
- Stockfish 方案：[`2026-12-10-stockfish-engine-design.md`](design/2026-12-10-stockfish-engine-design.md)
- 角色+地图方案：[`2026-12-17-companion-map-design.md`](design/2026-12-17-companion-map-design.md)
- 学习记录、家长周报与每日小任务方案：[`2026-12-17-learning-log-daily-tasks-design.md`](design/2026-12-17-learning-log-daily-tasks-design.md)
- 规则动画配音方案：[`2026-12-18-rules-animation-voice-design.md`](design/2026-12-18-rules-animation-voice-design.md)
- 主站美学重塑方案：[`2026-12-18-editorial-aesthetic-design.md`](design/2026-12-18-editorial-aesthetic-design.md)
- 主站质感精修方案（二期）：[`2026-12-19-ui-craft-refinement-design.md`](design/2026-12-19-ui-craft-refinement-design.md)
- 主站美学三期方案（典藏博物 × 昼夜剧场 × 微缩王国）：[`2026-12-24-aesthetic-phase3-design.md`](design/2026-12-24-aesthetic-phase3-design.md)
- 本机小棋手档案方案（用户管理第一阶段）：[`2026-12-19-local-profiles-design.md`](design/2026-12-19-local-profiles-design.md)
- 阶段评估与演进方案：[`2026-12-19-maturity-roadmap-design.md`](design/2026-12-19-maturity-roadmap-design.md)
- 阶段 3 进阶课程方案：[`2026-12-22-stage3-advanced-courses-design.md`](design/2026-12-22-stage3-advanced-courses-design.md)
- 阶段 4 自适应每日练习与错题本方案：[`2026-12-22-stage4-adaptive-practice-design.md`](design/2026-12-22-stage4-adaptive-practice-design.md)
- 阶段 5 兴趣第二批与复盘三档分级方案：[`2026-12-24-stage5-interest-and-review-design.md`](design/2026-12-24-stage5-interest-and-review-design.md)
- PWA 可安装与离线化方案：[`2026-12-24-pwa-offline-design.md`](design/2026-12-24-pwa-offline-design.md)
- 教学深度与家庭共玩跃迁方案（W0–W5）：[`2026-12-29-world-class-pedagogy-and-family-play-design.md`](design/2026-12-29-world-class-pedagogy-and-family-play-design.md)
- 声效与语音升级方案：[`2026-12-22-sound-voice-upgrade-design.md`](design/2026-12-22-sound-voice-upgrade-design.md)
- 联机协议与部署：[`docs/online-match.md`](online-match.md)
- 难度标定报告：[`docs/engine-calibration.md`](engine-calibration.md)
- FIDE 规则要点摘要：[`docs/reference/fide-laws-summary.md`](reference/fide-laws-summary.md)
- 运行、测试和模块说明：[`README.md`](../README.md)

## 维护约定

- 本文件是计划与进展的唯一统一入口：阶段状态、功能状态变化或 PR 合并后更新「总体开发计划」表和「功能状态」表，并刷新「当前验证基线」。
- 各阶段进入实现前，先有对应的 `docs/design/YYYY-MM-DD-topic-design.md` 实施方案，并在计划表中补上链接；方案与实现有偏差时在该设计文档中记录。
- 证据列优先指向可执行的测试、命令或报告，不复制详细规格。
- 产品范围和验收标准以设计文档为准；本文件只跟踪计划、状态和剩余工作。