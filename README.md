# 小小棋手

儿童国际象棋学习网页，包含 34 个互动关卡：棋盘坐标与轮流行动演练（黑方回应由脚本提供）、六种棋子的走法与吃子、识别将军与三种应将方式、安全吃子与保护、一步将死与逼和、升变/吃过路兵/王车易位及其限制与时机、和棋规则（三次重复与五十步通过“申请和棋”按钮完成，子力不足直接判和），以及两关综合挑战。另有三档难度的电脑陪练，可执白或执黑下完整对局：最低难度由自研浅层搜索运行在 Web Worker 中，中等和最高难度及对局复盘使用 Stockfish 轻量单线程版（失败时走法退回自研引擎，复盘只保留规则事实）。课程目录默认是一张「微缩王国」闯关地图（六个地区 34 个站点，可切换列表），首页主按钮直接指向下一站；陪练角色「小兵豆豆」在学习页和陪练页按事实说话；落子、完成和出错有可关闭的轻音效与动效；对局结束先显示「本局亮点」。棋盘支持点击、拖拽和键盘走子；已结束的陪练对局保存在本机，可在陪练设置页和成长页回顾，规则事实之后最多补充两条 Stockfish 电脑建议；学习页和陪练页均可选本机朗读；双人联机通过 6 位房间码让两台设备下完整对局。同一台设备可建立最多 8 位本机小棋手档案，各自保存课程、对局、偏好和声音设置；头像可选内置六种棋子，也可从本机导入图片（压缩为小尺寸 PNG/JPEG/WebP 数据保存在本机，随备份导出，拒绝 SVG 与外链）；顶栏可切换棋手，成长页可管理、编辑、导出或导入单个档案的 JSON 备份，旧存档首次升级会自动接管为默认档。

## 文档地图

- [`docs/progress.md`](docs/progress.md)：**项目统一的开发计划与进展入口**——总体开发计划（各阶段状态与实施方案链接）、功能状态、待办事项和验证基线。
- [`docs/design/2026-11-02-chess-kids-design.md`](docs/design/2026-11-02-chess-kids-design.md)：产品范围、交互、AI 边界和验收标准；第 11 节为修订记录，第 12 节为已定稿决策，第 13 节为评审记录。
- [`docs/design/2026-12-19-local-profiles-design.md`](docs/design/2026-12-19-local-profiles-design.md)：本机小棋手档案、用户切换、旧存档接管与备份恢复（已实现）。
- [`AGENTS.md`](AGENTS.md)：模块边界、代码风格、测试要求和提交约定。
- [`docs/reference/fide-laws-summary.md`](docs/reference/fide-laws-summary.md)：FIDE 规则要点摘要（含官方原文链接），用于核对规则准确性与覆盖范围。
- [`docs/design/2026-11-30-v1-completion-design.md`](docs/design/2026-11-30-v1-completion-design.md)：首版功能补齐方案（拖拽走子、对局历史、陪练朗读、难度标定），已实现。
- [`docs/design/2026-11-30-online-match-design.md`](docs/design/2026-11-30-online-match-design.md)：双人联机实现方案（房间码、转发服务、同步与异常处理）。
- [`docs/design/2026-11-30-engine-review-design.md`](docs/design/2026-11-30-engine-review-design.md)：基于引擎评分的复盘方案（候选筛选、评分阈值、历史更新与降级）。
- [`docs/online-match.md`](docs/online-match.md)：联机协议、运行方式和部署约束。
- [`docs/engine-calibration.md`](docs/engine-calibration.md)：三档难度、Stockfish 走法与复盘分析的固定局面标定结果，由 `npm run calibrate` 生成。
- [`docs/design/2026-12-10-ten-x-upgrade-design.md`](docs/design/2026-12-10-ten-x-upgrade-design.md)：十倍升级方案（提案），按测量、引擎、兴趣、内容、自适应练习和账号的顺序推进。
- [`docs/design/2026-12-10-stockfish-engine-design.md`](docs/design/2026-12-10-stockfish-engine-design.md)：引入 Stockfish 的方案（已实现）。
- [`docs/design/2026-12-17-companion-map-design.md`](docs/design/2026-12-17-companion-map-design.md)：陪练角色「小兵豆豆」与闯关地图「微缩王国」的实现方案（已实现）。
- [`docs/design/2026-12-17-learning-log-daily-tasks-design.md`](docs/design/2026-12-17-learning-log-daily-tasks-design.md)：本机学习记录、家长周报与每日小任务的实施方案，含儿童试玩脚本（设计稿，待确认）。
- [`docs/design/2026-12-18-rules-animation-voice-design.md`](docs/design/2026-12-18-rules-animation-voice-design.md)：规则动画配音方案（女童声朗读、读完再走的同步、开关与静默降级，已实现）。
- [`docs/design/2026-12-18-editorial-aesthetic-design.md`](docs/design/2026-12-18-editorial-aesthetic-design.md)：主站美学重塑方案（古典博物棋书一期、昼夜双生系统与共享 SVG 棋子，已实现）。
- [`docs/design/2026-12-19-ui-craft-refinement-design.md`](docs/design/2026-12-19-ui-craft-refinement-design.md)：主站质感精修方案（古典博物棋书二期：去塑料感、去盒子化、棋盘棋子材质与微排版精修，已实现）。

## 运行和测试

需要 Node.js 及 Python 3。在项目目录执行：

```sh
npm ci
npm start
```

也可以执行 `./start.sh` 一键启动：首次运行会自动安装依赖，`./start.sh relay` 则直接启动双人联机转发服务。

升级到含本机棋手档案的版本后，请让仍开着的旧页面刷新一次，避免旧页面继续写入默认档旧键。

打开 `http://localhost:8000`。规则介绍动画是独立页面，打开 `http://localhost:8000/rules-animation.html` 即可观看（不依赖 chess.js，但使用 ES 模块和配音音频，需经静态服务器访问，不能双击直接打开文件）。配音在首次点击或按键后生效，可用控制条的扬声器按钮开关。Windows 若没有 `python3` 命令，可执行 `python -m http.server 8000`。运行 `npm test` 执行测试。

双人联机还需要在另一个终端启动转发服务：

```sh
npm run relay   # 默认监听 8080；PORT 和 HOST 可调整
```

打开两个窗口进入 `http://localhost:8000/#online`，A 创建房间，B 输入房间码加入；转发地址默认 `ws://localhost:8080`。协议和部署说明见 [`docs/online-match.md`](docs/online-match.md)。

代码检查与浏览器验证：

```sh
npm run lint          # ESLint
npm run format:check  # Prettier 检查；npm run format 自动格式化
npm run verify:ui     # 桌面/平板/手机、闯关地图、角色台词、反馈开关、拖拽、键盘、朗读、陪练、Stockfish 走子与不可用退回、本局亮点、电脑建议、双人联机、本机棋手档案切换/管理/备份/导入/删除/占用选择器和规则动画配音流程（需要 Chrome）
npm run calibrate     # 三档难度、Stockfish 走法与复盘分析的固定局面标定，写入 docs/engine-calibration.md
npm run voice:manifest # 规则动画配音清单：从讲义原文与 m4a 时长重建 assets/audio/rules/manifest.json（需 macOS afinfo）
npm run fonts          # 标题字体子集：从 text.js/courses.js 的展示标题字符集重建 assets/fonts/zcool-xiaowei-title.woff2（需 Python fontTools；FONT_SOURCE 指向 ZCOOL XiaoWei 的 OFL 原始字体）

```

`verify:ui` 默认使用 `/usr/bin/google-chrome`，其他环境可设置 `CHROME_PATH`；脚本自带进程内静态服务器，只依赖 Node.js 和 Chrome；截图写入 `ui-shots/`（不纳入版本库）。

浏览器使用 `node_modules/chess.js/dist/esm/chess.js`，部署静态站点时必须包含该文件，或在后续引入构建工具时将其打包。棋规依赖为 `chess.js` 1.4.0，采用 BSD-2-Clause 许可证；发布时保留其许可证（见 `node_modules/chess.js/LICENSE`）。联机转发服务使用 `ws` 8.23.1（MIT），只在 Node.js 服务端运行，不进入静态页面。

中等和最高难度陪练及复盘使用 npm 包 `stockfish` 19.0.0 的轻量单线程版（`node_modules/stockfish/bin/stockfish-19-lite-single.js` 与 `.wasm`，约 1.8 MB）。它在独立 Web Worker 中通过 UCI 文本命令运行，本项目的模块不引用、不修改、不打包它的代码；部署时必须同时包含这两个引擎文件和 `node_modules/stockfish/Copying.txt`。页面底部的“关于与许可”列出 Stockfish 版本、许可证和上游源码地址。最低难度和引擎不可用时的走法退回仍使用自研引擎。

## 发布到 GitHub Pages

在仓库的 Settings → Pages → Build and deployment 中选择 GitHub Actions。推送到默认分支后，发布工作流安装依赖并运行测试，随后发布练习页面、规则动画和所需的 chess.js 文件及许可证，同时复制 Stockfish 轻量单线程版的 `.js`、`.wasm` 与 `Copying.txt`，以及 `assets/fonts/` 下的标题字体子集与 OFL.txt。也可以在 Actions 中选择 Publish chess lessons，从默认分支手动运行。部署成功后的页面地址显示在该次运行的 github-pages 环境中。

GitHub Pages 只发布静态页面；双人联机转发服务需要单独部署到支持 Node.js 长连接的主机，并以 `wss://` 提供给 HTTPS 页面，详见 [`docs/online-match.md`](docs/online-match.md)。

## 模块

- `src/courses.js`：课程内容、棋子文案和知识点。
- `assets/`：AI 生成的原创角色表情与地图背景 WebP、规则动画配音 m4a（见 `assets/README.md`），随 MIT 分发。
- `src/text.js`：其余所有面向孩子的界面文字。
- `src/diagram.js`：示意棋盘走法（考虑阻挡和吃子，不判断王的安全），不用于实战棋规。
- `src/rules.js`：基于 chess.js 的合法局面、走法和对局历史适配。
- `src/lesson.js`：目标判定、求解器、提示线索与示范、走子记录重放（含演练关脚本与可申请和棋）。
- `src/progress.js`：掌握判定、关卡与知识点状态、复习推荐。
- `src/practice.js`：电脑陪练的对局状态、引擎轮次、悔棋次数、结束判定、即时事件（`lastEvent`）、本局亮点、规则事实回顾和后台电脑建议；结束时先保存历史（含亮点），再更新分析结果。
- `src/review.js`：规则事实、送子判断与本局亮点（`reviewFacts`、`losesMaterial`、`gameHighlights`），供陪练和引擎复盘共用。
- `src/review-analysis.js`：候选局面筛选、评分换算、阈值、去重和降级；接收注入的 `analyze(fen)`。
- `src/engine-search.js`：自研浅层搜索、三档难度参数和 `analyzePosition` 复盘分析，只在合法局面上运行。
- `src/engine-worker.js`、`src/engine.js`：自研引擎工作线程入口与主线程客户端；`engine.js` 按档位把最低难度走法交给自研引擎，把中等/最高难度走法和全部复盘分析交给 Stockfish，不可用时走法退回自研引擎、分析返回空结果；主线程会再次验证引擎走法，并丢弃旧版本结果。
- `src/stockfish.js`：Stockfish 主线程适配（创建线程、UCI 握手、走法/分析请求、解析回复、取消时发送 `stop`、超时或错误时丢弃线程）；只通过 UCI 文本与引擎通信，不含棋规，不操作页面。
- `src/session.js`、`src/storage.js`：学习状态及按关卡分别保存的本地存档；`storage.js` 统一登记个人逻辑键，另存当前对局、辅助偏好、声音/动画反馈偏好（独立键 `chess-kids-feedback-v1`）、最近十局对局历史（含可选亮点）和联机转发地址，并提供供档案导出/导入复用的只读校验解析。
- `src/profiles.js`：本机小棋手档案目录（`chess-kids-profiles-v1`）、昵称与头像校验（预设棋子 ID 或小尺寸 PNG/JPEG/WebP base64 data URL，拒绝 SVG、外链、伪造魔数和超长数据）、默认档原键接管、按档案映射的 `profileStorage(rawStorage, profileId)`、孤立数据检测与只删已登记个人键的清理；不含 DOM。
- `src/profile-session.js`：档案会话生命周期、Web Locks 目录锁与单档写锁、启动绑定、切换预占、编辑/新建/删除、导入提交与中断清理、绑定失效冻结与救援入口；锁、时钟、ID 生成器和存储均可注入，不含 DOM。
- `src/profile-backup.js`：单档 JSON 导出（排除目录、设备键和其他档案，保留自定义头像）、2 MiB 预检、白名单重建与回放校验、导入预览、隔离写入与只读救援文件生成；不含 DOM。
- `src/companion.js`：陪练角色「小兵豆豆」的事件到表情/台词映射与固定轮换，纯逻辑不操作页面。
- `src/map.js`：闯关地图的地区定义、关卡归属（`regionFor`）和站点模型（`buildMap`），不含 DOM。
- `src/feedback.js`：WebAudio 合成音效与动画开关判断，音频不可用时静默返回。
- `src/online.js`、`src/match.js`：联机 WebSocket 封装，以及单端对局状态、同步、重开、认输和和棋；不包含 DOM。
- `server/relay.js`：双人联机转发服务，只管理房间、角色、步数并转发消息。
- `src/app.js`、`src/navigation.js`：页面与棋盘交互（点击、拖拽、键盘、黑方翻转视角）、朗读、历史展示和页面导航。
- `scripts/verify-ui.mjs`：浏览器布局、闯关地图、角色台词、反馈开关、拖拽、键盘、朗读、陪练、Stockfish 走子与不可用退回、本局亮点、电脑建议、双人联机、本机棋手档案（默认档、切换、新建、编辑、自定义头像导入与校验、导出、导入副本、删除确认、占用选择器、多视口与临时练习）和规则动画配音流程检查。
- `scripts/calibrate-engine.mjs`、`tests/engine-positions.js`：固定局面标定与报告生成。
- `scripts/build-voice-manifest.mjs`：规则动画配音清单生成（讲义文本哈希 + afinfo 时长）。
- `tests/relay.test.js`、`tests/match.test.js`、`tests/online.test.js`：联机协议、状态和连接测试。
- `tests/review-analysis.test.js`：候选筛选、评分换算、阈值与取消测试。
- `tests/companion.test.js`、`tests/map.test.js`、`tests/feedback.test.js`、`tests/highlights.test.js`：角色台词、地图站点、音效开关和本局亮点测试。
- `tests/animation-voice.test.js`：规则动画配音的同步、暂停/倍速、取消、静默降级与清单覆盖测试。
- `tests/stockfish.test.js`：Stockfish UCI 解析、会话取消/超时/错误、EngineClient 退回，以及在 Node 中运行轻量版 Stockfish 的走法、分析、停止和非法局面集成测试。
- `tests/profiles.test.js`、`tests/profile-backup.test.js`：档案目录校验、昵称规则、键隔离、旧存档接管、故障降级与救援、锁与占用、切换/编辑/删除、待清理续做、导出/预检/导入副本、逐写入步骤失败注入和迟到异步回复测试。
- `docs/online-match.md`：联机协议、运行方式和部署约束。
- `rules-animation.html`：十三课自动播放的规则介绍动画，舞台与控制自包含；课程文案与演示脚本在 `src/rules-animation-courses.js`。
- `src/rules-animation-courses.js`：规则动画 13 课的文案与演示脚本（`CH`、`START`），只调用页面注入的舞台接口。
- `src/animation-voice.js`：规则动画配音播放器（读完再走、暂停/倍速/取消、看门狗与静默降级）与文本哈希，纯逻辑不操作页面。

## 许可证

本项目代码与 `assets/` 下 AI 生成的原创素材采用 [MIT 许可证](LICENSE)。浏览器运行时依赖 `chess.js` 1.4.0 采用 BSD-2-Clause，发布时需保留其许可证（见 `node_modules/chess.js/LICENSE`）；联机转发服务依赖 `ws` 8.23.1，采用 MIT 许可证；中等/最高难度陪练与复盘使用 `stockfish` 19.0.0 轻量单线程版（Stockfish 19 的网页移植），采用 GPL-3.0。Stockfish 作为独立程序在自己的工作线程中运行，只通过 UCI 文本命令通信，本项目的代码保持 MIT；发布时随附 `Copying.txt` 和上游源码地址，页面底部“关于与许可”也有说明。见 [`docs/design/2026-12-10-stockfish-engine-design.md`](docs/design/2026-12-10-stockfish-engine-design.md)。FIDE 规则原文版权归 FIDE 所有，本仓库只保留要点摘要并链接官方来源。
