# 小小棋手

儿童国际象棋学习网页。目前包含 66 个互动关卡：棋盘坐标与轮流行动演练（黑方回应由脚本提供）、六种棋子的走法与吃子、识别将军与三种应将方式、安全吃子与保护、一步将死与逼和、升变 / 吃过路兵 / 王车易位及其限制与时机、和棋规则（三次重复与五十步通过“申请和棋”按钮完成，子力不足直接判和）、进阶三卷（战术工坊、残局高塔、开局营地）以及 6 关记谱课程；另附确定性题库生成器（6 模板、可批量产出 100+ 已校验题）和基础课关内「看一遍」规则动画预览。关卡支持分步提示、示范、独立挑战和 1 / 3 / 7 天间隔复测。

首页显示每天三个「今日小任务」（完成一关练习、通过一次独立挑战、和电脑下一盘棋），完成即点亮；成长页底部有默认收起的「给家长」周报，汇总最近 7 天的练习与值得再练的关卡。

另有三档难度的电脑陪练，可执白或执黑下完整对局：最低难度由自研浅层搜索运行在 Web Worker 中，中等和最高难度及对局复盘使用 Stockfish 轻量单线程版（失败时走法退回自研引擎，复盘只保留规则事实）。课程目录默认是一张「微缩王国」闯关地图（六个地区 34 个站点，可切换列表），首页主按钮直接指向下一站；陪练角色「小兵豆豆」在学习页和陪练页按事实说话并开口配音（可关闭、可调音量）；落子、吃子、将军、通关、胜负等 12 种事件有可关闭、可调音量的轻音效与动效；对局结束先显示「本局亮点」，规则事实之后最多补充两条 Stockfish 电脑建议。

棋盘支持点击、拖拽和键盘走子，执黑时陪练与联机翻转为黑方视角。已结束的陪练对局保存在本机，可在陪练设置页和成长页回顾；学习页和陪练页均可选本机朗读；双人联机通过 6 位房间码让两台设备下完整对局。独立的规则动画页包含 13 节演示和 38 段本机配音（读完再走、暂停 / 倍速、静默降级）。

同一台设备可建立最多 8 位本机小棋手档案，各自保存课程、对局、偏好和声音设置。头像可选内置六种棋子，也可从本机导入图片（压缩为小尺寸 PNG / JPEG / WebP 数据保存在本机，随备份导出，拒绝 SVG 与外链）。顶栏可切换棋手，成长页可管理、编辑、导出或导入单个档案的 JSON 备份；旧存档首次升级会自动接管为默认档。

## 项目现状

- **已实现**：66 个互动关卡（含记谱课与题库练习）与间隔复测、自适应每日练习「今天练 5 题」与错题本、三档电脑陪练、Stockfish 走子与复盘建议、双人联机、对局历史和本局亮点、陪练角色「小兵豆豆」、闯关地图「微缩王国」、本机学习事件流 / 每日小任务 / 家长周报、12 种事件音效与音量档、豆豆语音（女童声台词配音）、关卡讲义配音与自动朗读（同一女童声、不再用系统朗读）、动效开关、规则动画与配音、古典博物棋书一期 / 二期界面、本机小棋手档案（切换、编辑、删除、自定义头像、单档 JSON 备份与恢复、多标签页占用保护与故障降级）、可安装与分层离线 PWA（首次访问后核心离线可用，成长页可选下载进阶引擎与语音离线包）。
- **待真实设备 / 参与者验证**：儿童试玩与阅读反馈（含每日小任务与家长周报的儿童试玩基线）、真实平板触屏手感、两台真实设备的联机与 `wss://` 转发服务、规则动画配音儿童试听、家庭多档案试玩与家长独立备份恢复。
- **仍为设计或提案**：后续课程扩展与自适应练习、账号同步等。详见 [`docs/progress.md`](docs/progress.md)。

## 文档地图

- [`docs/progress.md`](docs/progress.md)：**项目统一的开发计划与进展入口**——总体开发计划、各阶段状态、功能状态、待办事项和验证基线。
- [`docs/design/2026-11-02-chess-kids-design.md`](docs/design/2026-11-02-chess-kids-design.md)：产品范围、交互、AI 边界和验收标准；第 11 节为修订记录，第 12 节为已定稿决策，第 13 节为评审记录。
- [`docs/design/2026-12-19-local-profiles-design.md`](docs/design/2026-12-19-local-profiles-design.md)：本机小棋手档案、用户切换、旧存档接管、自定义头像与备份恢复（已实现）。
- [`docs/design/2026-12-06-spaced-retest-design.md`](docs/design/2026-12-06-spaced-retest-design.md)：间隔复测与到期推荐方案（已实现）。
- [`docs/design/2026-11-30-v1-completion-design.md`](docs/design/2026-11-30-v1-completion-design.md)：首版功能补齐方案（拖拽走子、对局历史、陪练朗读、难度标定，已实现）。
- [`docs/design/2026-11-30-online-match-design.md`](docs/design/2026-11-30-online-match-design.md)：双人联机实现方案（房间码、转发服务、同步与异常处理，已实现）。
- [`docs/design/2026-11-30-engine-review-design.md`](docs/design/2026-11-30-engine-review-design.md)：基于引擎评分的复盘方案（候选筛选、评分阈值、历史更新与降级，已实现）。
- [`docs/design/2026-12-10-ten-x-upgrade-design.md`](docs/design/2026-12-10-ten-x-upgrade-design.md)：十倍升级方案（提案），按测量、引擎、兴趣、内容、自适应练习和账号的顺序推进。
- [`docs/design/2026-12-10-stockfish-engine-design.md`](docs/design/2026-12-10-stockfish-engine-design.md)：引入 Stockfish 的方案（已实现）。
- [`docs/design/2026-12-17-companion-map-design.md`](docs/design/2026-12-17-companion-map-design.md)：陪练角色「小兵豆豆」与闯关地图「微缩王国」的实现方案（已实现）。
- [`docs/design/2026-12-17-learning-log-daily-tasks-design.md`](docs/design/2026-12-17-learning-log-daily-tasks-design.md)：本机学习事件流、家长周报与每日小任务的实施方案，含儿童试玩脚本（已实现，儿童试玩待做）。
- [`docs/design/2026-12-18-rules-animation-voice-design.md`](docs/design/2026-12-18-rules-animation-voice-design.md)：规则动画配音方案（女童声朗读、读完再走的同步、开关与静默降级，已实现）。
- [`docs/design/2026-12-18-editorial-aesthetic-design.md`](docs/design/2026-12-18-editorial-aesthetic-design.md)：主站美学重塑方案（古典博物棋书一期、昼夜双生系统与共享 SVG 棋子，已实现）。
- [`docs/design/2026-12-19-ui-craft-refinement-design.md`](docs/design/2026-12-19-ui-craft-refinement-design.md)：主站质感精修方案（古典博物棋书二期：去塑料感、去盒子化、棋盘棋子材质与微排版精修，已实现）。
- [`docs/design/2026-12-19-maturity-roadmap-design.md`](docs/design/2026-12-19-maturity-roadmap-design.md)：项目阶段评估与演进设计方案（Batch 0 缺陷止血与阶段 1b 界面层拆分已实现；真机试玩校准、留存闭环与首批进阶战术/手感打磨待真机反馈后实施）。
- [`docs/design/2026-12-24-pwa-offline-design.md`](docs/design/2026-12-24-pwa-offline-design.md)：可安装与分层离线（PWA）实施方案（零打包器经典 Service Worker、清单与图标、Range 206 音频切片、安全更新横幅与可选离线包，已实现）。
- [`docs/online-match.md`](docs/online-match.md)：联机协议、运行方式和部署约束。
- [`docs/engine-calibration.md`](docs/engine-calibration.md)：三档难度、Stockfish 走法与复盘分析的固定局面标定结果，由 `npm run calibrate` 生成。
- [`docs/reference/fide-laws-summary.md`](docs/reference/fide-laws-summary.md)：FIDE 规则要点摘要（含官方原文链接），用于核对规则准确性与覆盖范围。
- [`AGENTS.md`](AGENTS.md)：模块边界、代码风格、测试要求和提交约定。

## 运行和测试

需要 Node.js（CI 使用 Node.js 22）及 Python 3。在项目目录执行：

```sh
npm ci
npm start
```

也可以执行 `./start.sh` 一键启动：首次运行会自动安装依赖，`./start.sh relay` 则直接启动双人联机转发服务。

升级到含本机棋手档案的版本后，请让仍开着的旧页面刷新一次，避免旧页面继续写入默认档旧键。

打开 `http://localhost:8000`。规则介绍动画是独立页面，打开 `http://localhost:8000/rules-animation.html` 即可观看（不依赖 chess.js，但使用 ES 模块和配音音频，需经静态服务器访问，不能双击直接打开文件）。配音在首次点击或按键后生效，可用控制条的扬声器按钮开关。Windows 若没有 `python3` 命令，可执行 `python -m http.server 8000`。

双人联机还需要在另一个终端启动转发服务：

```sh
npm run relay   # 默认监听 8080；PORT 和 HOST 可调整
```

打开两个窗口进入 `http://localhost:8000/#online`，A 创建房间，B 输入房间码加入；转发地址默认 `ws://localhost:8080`。协议和部署说明见 [`docs/online-match.md`](docs/online-match.md)。

代码检查与浏览器验证：

```sh
npm test              # Node 内置测试运行器：规则、关卡、存档、陪练、引擎、联机、档案、界面辅助模块等
npm run lint          # ESLint
npm run format:check  # Prettier 检查；npm run format 自动格式化
npm run verify:ui     # 桌面/平板/手机、闯关地图、角色台词、反馈开关与音效音量、样本不可用退回、拖拽、键盘、朗读、每日小任务、家长周报、陪练、Stockfish 走子与不可用退回、本局亮点、电脑建议、双人联机、本机棋手档案（切换/管理/自定义头像/备份/导入/删除/占用选择器）和规则动画配音流程（需要 Chrome）
npm run calibrate     # 手动检查：三档难度、Stockfish 走法与复盘分析的固定局面标定，写入 docs/engine-calibration.md
npm run voice:manifest # 规则动画配音清单：从讲义原文与 m4a 时长重建 assets/audio/rules/manifest.json（需 macOS afinfo）
npm run sfx:process   # 事件音效后期：把本机原始 WAV 剪静音、归一化并转码到 assets/audio/sfx/（需 macOS afconvert）
npm run sfx:manifest  # 事件音效清单：按事件归组并读取时长，重建 assets/audio/sfx/manifest.json（需 macOS afinfo）
npm run companion:manifest # 豆豆配音清单：从台词原文与 m4a 时长重建 assets/audio/companion/manifest.json（需 macOS afinfo）
npm run lecture:manifest  # 讲义配音清单：核对 assets/audio/lecture/ 文件并用 afinfo 时长重建 manifest.json（需 macOS afinfo）
npm run fonts          # 标题字体子集：从 text.js/courses.js 的展示标题字符集重建 assets/fonts/zcool-xiaowei-title.woff2（需 Python fontTools；FONT_SOURCE 指向 ZCOOL XiaoWei 的 OFL 原始字体）
npm run pwa:manifest   # PWA 预缓存清单：扫描核心外壳与可选媒体包并重建 sw-manifest.js
```

`verify:ui` 默认使用 `/usr/bin/google-chrome`，其他环境可设置 `CHROME_PATH`；脚本自带进程内静态服务器，只依赖 Node.js 和 Chrome；截图写入 `ui-shots/`（不纳入版本库）。`npm run calibrate` 不是 CI 必跑项；调整难度、Stockfish 参数或复盘分析参数后应重跑并提交更新后的标定报告。改规则动画讲义文字后需重录对应配音并重跑 `npm run voice:manifest`；新增展示标题后需重跑 `npm run fonts`；修改核心静态资源（`src/`、`index.html`、`rules-animation.html`、`sw-helpers.js`、`manifest.webmanifest`、`assets/icons/` 等）后需重跑 `npm run pwa:manifest`。

浏览器使用 `node_modules/chess.js/dist/esm/chess.js`，部署静态站点时必须包含该文件，或在后续引入构建工具时将其打包。棋规依赖为 `chess.js` 1.4.0，采用 BSD-2-Clause 许可证；发布时保留其许可证（见 `node_modules/chess.js/LICENSE`）。联机转发服务使用 `ws` 8.23.1（MIT），只在 Node.js 服务端运行，不进入静态页面。

中等和最高难度陪练及复盘使用 npm 包 `stockfish` 19.0.0 的轻量单线程版（`node_modules/stockfish/bin/stockfish-19-lite-single.js` 与 `.wasm`，约 1.8 MB）。它在独立 Web Worker 中通过 UCI 文本命令运行，本项目的模块不引用、不修改、不打包它的代码；部署时必须同时包含这两个引擎文件和 `node_modules/stockfish/Copying.txt`。页面底部的“关于与许可”列出 Stockfish 版本、许可证和上游源码地址。最低难度和引擎不可用时的走法退回仍使用自研引擎。

## 本机棋手档案与数据

- **首次使用与切换**：首次打开自动建立默认档「小棋手」（`id: "legacy"`）并直接接管升级前的原有本地记录，不弹注册向导。顶栏常驻头像和昵称，点击打开「切换棋手」；成长页（我的成长）提供「管理棋手」入口。最多 8 位棋手。
- **头像**：可选 6 种内置棋子 SVG（兵、马、象、车、后、王），也可在添加/编辑时从本机导入图片。支持 PNG、JPEG、WebP、GIF、BMP 输入（原文件不超过 8 MB），自动居中裁剪并压缩为 96 / 72 / 48px 的 WebP（不支持时退回 PNG）data URL，最终不超过 40,000 字符；拒绝 SVG、外部图片地址、伪造图片头和超长数据。自定义头像仅保存在本机档案目录中，随备份文件导出，不会上传网络或发送给联机对手。
- **昵称**：去首尾空白并做 NFC 规范化，限制 1–12 个可见字素，拒绝控制字符与双向覆盖符；同名比较忽略拉丁字母大小写。
- **备份与恢复**：管理页可按档案导出 UTF-8 JSON（建议文件名 `chess-kids-YYYY-MM-DD.json`），文件为明文，包含昵称、头像、课程、当前课程、未完成对局、最近十局历史（含分析与亮点）、陪练偏好和声音/动画设置，不包含档案目录、设备键、其他档案和非权威的学习事件流。导入先检查 2 MiB 上限并解析预览，显示昵称、导出时间、掌握数、对局数和是否有续局；同名要求改名；确认后始终创建新副本，不覆盖、不合并、不切换当前档案。损坏数据不会被静默当成空记录，导出会列出受影响项目并提供原始救援下载；救援文件不能作为普通备份导入。
- **删除**：仅在管理页操作；当前所在档不可删除（需先切换到其他档案后再删除目标档），最后一位棋手也不可删除；确认弹窗显示目标昵称、掌握数、历史局数与导出入口，默认焦点在取消，不承诺可撤销。
- **多标签页**：支持 Web Locks 时目录变更使用同源独占锁，每个档案持有独立写锁；其他标签页打开同一档时只显示选择器和占用提示，可改用其他档案。目录损坏、版本过新、发现孤立数据或存储不可用时保留原始数据并进入临时练习（关闭后不保存），同时提供原始数据救援下载。不支持 Web Locks 时仍可单页学习、保存与备份，但禁用删除并提示只打开一个学习页。
- **存储位置与限制**：全部使用当前浏览器配置、当前站点来源下的 `localStorage`。更换浏览器、域名或端口需用导出 / 导入手动转移；清除站点数据会删除全部本机档案。
  - 档案目录：`chess-kids-profiles-v1`
  - 默认档个人键：沿用原键，如 `chess-kids-lesson-v1`、`chess-kids-lesson-v1:<课程ID>`、`chess-kids-active-lesson`、`chess-kids-game-v1`、`chess-kids-preferences-v1`、`chess-kids-practice-history-v1`、`chess-kids-feedback-v1`、`chess-kids-events-v1`（学习事件流）
  - 其他档个人键：`chess-kids-profile-v1:<uuid>:<逻辑键>`
  - 设备共享键：`chess-kids-online-server-v1`（联机转发地址）、`chess-kids-rules-voice-v1`（规则动画配音开关）
- **权限边界**：档案只负责分开记录。能使用这台浏览器的人都能切换、查看、导出和删除档案；无需真实姓名、生日、邮箱、密码或照片，暂无登录、家长验证、云同步或跨设备冲突合并。

## 发布到 GitHub Pages

在仓库的 Settings → Pages → Build and deployment 中选择 GitHub Actions。推送到默认分支后，发布工作流安装依赖并执行 `npm run lint`、`npm run format:check`、`npm test`，随后发布练习页面、规则动画、`src/`、`assets/`（含 `assets/icons/`）和所需的 chess.js 文件及许可证，同时复制 `manifest.webmanifest`、`sw.js`、`sw-manifest.js`、`sw-helpers.js`、Stockfish 轻量单线程版的 `.js`、`.wasm` 与 `Copying.txt`，以及 `assets/fonts/` 下的标题字体子集与 OFL.txt。也可以在 Actions 中选择 Publish chess lessons，从默认分支手动运行。部署成功后的页面地址显示在该次运行的 github-pages 环境中。

GitHub Pages 只发布静态页面；本机棋手档案与联机状态都不保存在服务器上，双人联机转发服务需要单独部署到支持 Node.js 长连接的主机，并以 `wss://` 提供给 HTTPS 页面，详见 [`docs/online-match.md`](docs/online-match.md)。

## 模块

- `index.html`、`src/app.js`、`src/navigation.js`、`src/ui/*`、`src/styles/*.css`：`app.js` 是组合根，持有学习 / 陪练 / 反馈 / 引擎 / 档案会话等业务状态并负责哈希路由；`src/ui/` 按页面拆分的视图模块负责渲染与事件绑定（共享 DOM 辅助 `dom.js`、共享棋盘与拖拽 `board-view.js`、首页与目录 `overview-view.js`、学习 `lesson-view.js`、陪练 `practice-view.js`、联机 `online-view.js`、档案 `profile-view.js`，含本机棋手弹窗 / 管理页和自定义头像的本地裁剪压缩）；`src/styles/` 按级联顺序拆分样式表（base / home / board / views / responsive / profiles）；均不含棋规或目标判定。
- `src/pieces-svg.js`：共享 Staunton SVG 棋子符号与界面图标（棋盘、地图、头像共用）；纯 DOM 构建，不含棋规与游戏状态。
- `src/text.js`：除课程与规则动画讲义外的所有界面文案与提示。
- `src/courses.js`：66 个关卡内容、棋子文案、知识点和练习 / 挑战设置。
- `src/diagram.js`：示意棋盘走法（考虑阻挡和吃子，不判断王的安全），不用于实战棋规。
- `src/rules.js`：基于 chess.js 的合法局面、走法和对局历史适配。
- `src/lesson.js`：目标判定、求解器、提示线索与示范、走子记录重放（含演练关脚本、多步残局与可申请和棋）。
- `src/puzzle-generator.js`、`src/lesson-preview.js`：确定性种子题库生成器（6 个模板，均经求解器与重放校验，供后续自适应练习扩题）和基础课程到规则动画章节的纯映射。
- `src/progress.js`：掌握判定、关卡难度与知识点掌握度估计（`lessonDifficulty`、`knowledgeMastery`）、关卡与知识点状态、1 / 3 / 7 天复习间隔和推荐。
- `src/adaptive.js`、`src/drill.js`：自适应每日 5 题抽题与错题本纯逻辑（`buildDailyDrill`、收录 / 延期 / 两次干净通过毕业），以及复用 `lesson.js` 的练习会话控制器。
- `src/ui/drill-view.js`：每日 5 题与错题复习舞台（复用共享棋盘、拖拽、键盘、记谱四选一与小兵豆豆）。
- `src/report.js`、`src/rewards.js`：由学习事件流计算的家长周报（7 天回访、挑战、提示、陪练分布与值得再练的关卡）和每日三任务（完成即点亮，全部掌握时引导复习任意一关）；纯逻辑，不操作页面。
- `src/session.js`、`src/storage.js`：学习状态及按关卡分别保存的本地存档；`session.js` 暴露未保存标记与 `flush()` 供档案切换重试；`storage.js` 统一登记个人逻辑键，另存当前对局、辅助偏好、声音 / 动画反馈偏好（独立键 `chess-kids-feedback-v1`）、最近十局对局历史（含可选分析与亮点）、学习事件流（`chess-kids-events-v1`，1000 条滚动与逐条校验）、错题本（`chess-kids-mistakes-v1`，上限 100 条、静默容错）和联机转发地址，并提供供档案导出 / 导入复用的只读校验解析。
- `src/practice.js`：电脑陪练的对局状态、引擎轮次、悔棋次数、结束判定、即时事件（`lastEvent`）、本局亮点、规则事实回顾和后台电脑建议；结束时先保存历史（含亮点），再更新分析结果；支持保存失败重试与切换挂起（`flush()`、`suspend()` / `resume()`，丢弃迟到的引擎或复盘回复）。
- `src/review.js`：规则事实、送子判断与本局亮点（`reviewFacts`、`losesMaterial`、`gameHighlights`），供陪练和引擎复盘共用。
- `src/review-analysis.js`：候选局面筛选、评分换算、阈值、去重和降级；接收注入的 `analyze(fen)`，不操作页面。
- `src/engine-search.js`：自研浅层搜索、三档难度参数和 `analyzePosition` 复盘分析，只在合法局面上运行。
- `src/engine-worker.js`、`src/engine.js`：自研引擎工作线程入口与主线程客户端；`engine.js` 按档位把最低难度走法交给自研引擎，把中等 / 最高难度走法和全部复盘分析交给 Stockfish，不可用时走法退回自研引擎、分析返回空结果；主线程会再次验证引擎走法，并丢弃旧版本结果。
- `src/stockfish.js`：Stockfish 主线程适配（创建线程、UCI 握手、走法 / 分析请求、解析回复、取消时发送 `stop`、超时或错误时丢弃线程）；只通过 UCI 文本与引擎通信，不含棋规，不操作页面。
- `src/profiles.js`：本机小棋手档案目录（`chess-kids-profiles-v1`）、昵称与头像校验（预设棋子 ID 或小尺寸 PNG / JPEG / WebP base64 data URL，拒绝 SVG、外链、伪造魔数和超长数据）、默认档原键接管、按档案映射的 `profileStorage(rawStorage, profileId)`、孤立数据检测与只删已登记个人键的清理；纯数据，无 DOM。
- `src/profile-session.js`：档案会话生命周期、Web Locks 目录锁与单档写锁、启动绑定、切换预占、编辑 / 新建 / 删除、导入提交与中断清理、绑定失效冻结与救援入口；锁、时钟、ID 生成器和存储均可注入，无 DOM。
- `src/profile-backup.js`：单档 JSON 导出（排除目录、设备键和其他档案，保留自定义头像）、2 MiB 预检、白名单重建与课程 / 棋局 / 历史回放校验、导入预览、隔离写入与只读救援文件生成；无 DOM，不启动引擎。
- `src/companion.js`：陪练角色「小兵豆豆」的事件到表情 / 台词映射与固定轮换，纯逻辑不操作页面。
- `src/map.js`：闯关地图的地区定义、关卡归属（`regionFor`）和站点模型（`buildMap`），不含 DOM。
- `src/voice-player.js`：通用配音播放器（读完再走、按序朗读、打断、暂停、看门狗、静默降级），注入音频工厂与时钟；`src/animation-voice.js` 是规则动画页的课号/段落号适配器。
- `src/lecture-voice.js`：讲义朗读协调器（「读给我听」再点即停、自动朗读说明去重与首次手势补读、按关懒加载预加载）；主站不再调用 `speechSynthesis`。
- `src/feedback.js`：12 种事件音效（预生成样本，首次手势后解码；变体/力度/速率随机），音量三档与配音避让；样本不可用时退回 WebAudio 合成音，再不可用静默返回。含动画开关判断。
- `src/online.js`、`src/match.js`：联机 WebSocket 封装，以及单端对局状态、同步、重开、认输和和棋；不包含 DOM。
- `server/relay.js`：双人联机转发服务，只管理房间、角色、步数并转发消息，不验证棋局、不保存状态。
- `rules-animation.html`、`src/rules-animation-courses.js`、`src/animation-voice.js`：13 节自动播放的规则介绍动画、课程文案与演示脚本（`CH`、`START`）、配音播放器（读完再走、暂停 / 倍速 / 取消、看门狗与静默降级）及文本哈希。
- `assets/`：AI 生成的原创角色表情与地图背景 WebP、规则动画配音 m4a 与清单、标题字体子集与 OFL 许可（见 `assets/README.md`），随 MIT / OFL 分发。
- `scripts/verify-ui.mjs`：浏览器布局、闯关地图、角色台词、反馈开关、拖拽、键盘、朗读、每日小任务与家长周报、陪练、Stockfish 走子与不可用退回、本局亮点、电脑建议、双人联机、本机棋手档案（默认档、切换、新建、编辑、自定义头像导入与校验、导出、导入副本、删除确认、占用选择器、多视口与临时练习）和规则动画配音流程检查。
- `scripts/calibrate-engine.mjs`、`tests/engine-positions.js`：固定局面标定与报告生成。
- `scripts/build-voice-manifest.mjs`：规则动画配音清单生成（讲义文本哈希 + afinfo 时长）。
- `scripts/build-font-subset.mjs`：标题字体子集生成（展示标题字符集 + fontTools）。
- `manifest.webmanifest`、`sw.js`、`sw-manifest.js`、`sw-helpers.js`、`src/pwa.js`、`scripts/build-sw-manifest.mjs`：零打包器 PWA 清单、经典 Service Worker（核心预缓存、按需/可选媒体包与 Range 206 切片）、生成的版本与资源清单、纯缓存/回退辅助函数、主线程 PWA 控制器（更新横幅、安全刷新护栏、可选包下载/取消/清理）及清单生成脚本。
- `tests/`：Node 内置测试（`*.test.js`）。`lesson.test.js`、`progress.test.js`、`workflow.test.js` 覆盖关卡、掌握与逐关通关；`storage.test.js`、`practice.test.js` 覆盖存档迁移、陪练流程、撤销、分析与切换挂起 / 保存重试；`rules.test.js`、`engine.test.js`、`stockfish.test.js` 覆盖棋规、自研引擎与 Stockfish 集成；`relay.test.js`、`match.test.js`、`online.test.js` 覆盖联机协议与状态；`profiles.test.js`、`profile-backup.test.js` 覆盖档案目录、昵称与头像规则、键隔离、旧档接管、故障降级、锁与占用、切换 / 编辑 / 删除、导出 / 预检 / 导入副本与逐写入步骤失败注入；`events.test.js`、`report.test.js`、`rewards.test.js` 覆盖事件流校验 / 上限 / 损坏与静默失败、固定事件周报与滚动窗口、每日三任务和全部掌握引导；`companion.test.js`、`map.test.js`、`feedback.test.js`、`highlights.test.js`、`pieces-svg.test.js`、`font-subset.test.js`、`animation-voice.test.js`、`review-analysis.test.js` 覆盖角色、地图、反馈、亮点、SVG 素材、字体子集、规则动画配音与复盘筛选；`pwa-manifest.test.js`、`pwa.test.js` 覆盖 PWA 清单哈希、图标校验、Range 206/416 切片、更新确认与离线包控制。

## 许可证

本项目代码与 `assets/` 下 AI 生成的原创素材采用 [MIT 许可证](LICENSE)。标题字体子集「站酷小薇体」以 SIL OFL 1.1 许可分发（见 `assets/fonts/OFL.txt`）。浏览器运行时依赖 `chess.js` 1.4.0 采用 BSD-2-Clause，发布时需保留其许可证（见 `node_modules/chess.js/LICENSE`）；联机转发服务依赖 `ws` 8.23.1，采用 MIT 许可证；中等 / 最高难度陪练与复盘使用 `stockfish` 19.0.0 轻量单线程版（Stockfish 19 的网页移植），采用 GPL-3.0。Stockfish 作为独立程序在自己的工作线程中运行，只通过 UCI 文本命令通信，本项目的代码保持 MIT；发布时随附 `Copying.txt` 和上游源码地址，页面底部“关于与许可”也有说明。见 [`docs/design/2026-12-10-stockfish-engine-design.md`](docs/design/2026-12-10-stockfish-engine-design.md)。FIDE 规则原文版权归 FIDE 所有，本仓库只保留要点摘要并链接官方来源。用户在本机导入的自定义头像仅保存在本机浏览器数据或用户主动导出的备份文件中，不随本项目分发。
