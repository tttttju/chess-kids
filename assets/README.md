# 素材说明

本目录下的图片与音频全部为 AI 生成的原创素材，以 MIT 许可证随本项目分发，不含第三方版权素材。

## 角色「小兵豆豆」`companion/`

- 参考概念：`docs/design/2026-12-17-concepts/角色A-小兵豆豆.png` 与 `角色A-表情设定.png`。
- `greet.webp`（挥手）、`idle.webp`（安静）、`think.webp`（思考）、`hint.webp`（指向）、`celebrate.webp`（庆祝）、`cheer.webp`（加油）：从六格表情设定图逐格裁出。
- `comfort.webp`（安慰）：以角色 A 概念图为参考单独生成。
- 规格：512×512 WebP，约 13–19 KB/张。

## 地图「微缩王国」`map/`

- 参考概念：`docs/design/2026-12-17-concepts/地图B-微缩王国.png`。
- 以概念图 B 为参考去掉站点按钮，得到竖版底图，再按六个地区自下而上裁切：
  - `region-1.webp` 棋盘草地、`region-2.webp` 车塔村庄、`region-3.webp` 小马围场
  - `region-4.webp` 象塔书山、`region-5.webp` 花园小径、`region-6.webp` 山顶城堡
- 阶段 3 进阶三卷参考 `region-4.webp` 与 `region-6.webp` 同风格单独生成（720×240 WebP）：
  - `region-7.webp` 战术工坊、`region-8.webp` 残局高塔、`region-9.webp` 开局营地
- 规格：720 像素宽 WebP，约 10–34 KB/张。

## 电脑对手立绘 `opponents/`、棋子藏书卡 `codex/` 与首页扉页 `home/`

- 与「小兵豆豆」及「微缩王国」同源的手工木雕/软陶微缩原创插画（MIT 许可分发）：
  - `opponents/pony.webp`（慢悠悠小驹）、`opponents/bishop.webp`（思思象骑士）、`opponents/tower.webp`（石铁高塔卫）：320×320 WebP，约 6–7 KB/张。
  - `codex/piece-{p,r,n,b,q,k}.webp`：6 张棋子博物藏书卡微缩木雕版画，320×400 WebP，约 4.5–5.6 KB/张。
  - `home/hero-tabletop.webp`：首页微缩棋桌与小兵豆豆迎宾主视觉，720×540 WebP，约 40 KB。
- `icons/`：PWA 应用图标（`icon-192.png`、`icon-512.png`、`icon-maskable-512.png`、`apple-touch-icon.png`）。

概念图原图只保留在 `docs/design/2026-12-17-concepts/` 作为评审记录，不进入发布目录。

## 规则动画配音 `audio/rules/`

- 38 段女童声讲义朗读（约八岁小女孩、讲故事语气），覆盖 `rules-animation.html` 全部 13 课的 `points`，文字与讲义原文逐字一致。
- 生产管线见 `docs/design/2026-12-18-rules-animation-voice-design.md`：基准音作音色参考逐段生成，WAV 经 `afconvert` 转码。基准音只在本机留存于 `docs/design/2026-12-18-voice-sources/baseline-girl.wav`（该目录已被 `.gitignore` 忽略，不入库）。
- 规格：`l课号-p段落号.m4a`，AAC 单声道 64 kbps，约 38–135 KB/段，合计约 2.6 MB。
- `manifest.json` 记录每段的课号、段落号、时长与讲义文本哈希，由 `npm run voice:manifest` 重建；改讲义或重录后必须重建，测试会核对覆盖与哈希。

## 事件音效 `audio/sfx/`

- 12 种事件音效（落子、吃子、王车易位、升变、将军、违规、通关、独立挑战通过、胜、负、和、界面轻点），全部为 AI 生成的原创音效；落子 3 个变体、吃子 2 个变体，播放时随机选变体并微调速率与力度。
- 生产管线见 `docs/design/2026-12-22-sound-voice-upgrade-design.md`：文生音频产出 44.1 kHz 立体声 WAV，经 `npm run sfx:process` 剪静音、归一化并转码；原始 WAV 只在本机留存于 `docs/design/2026-12-22-sfx-sources/`（该目录已被 `.gitignore` 忽略，不入库）。
- 规格：`<事件>-<变体>.m4a`，AAC 单声道 96 kbps，约 5–17 KB/个，15 个文件合计约 170 KB。
- `manifest.json` 按事件记录文件与时长，由 `npm run sfx:manifest` 重建；测试核对 12 种事件覆盖、文件存在与单文件体积上限。样本缺失或解码失败时退回 `src/feedback.js` 的合成音。
## 豆豆台词配音 `audio/companion/`

- 35 段女童声台词配音：`text.companion` 全部 31 条固定台词、输棋模板的 3 个固定片段（整句兜底 / 前缀 / 夸奖）与每日任务全部完成的庆祝。声线与规则动画配音同一基准音（语气更活泼），文字与台词原文逐字一致。
- 生产管线见 `docs/design/2026-12-22-sound-voice-upgrade-design.md` 第二期：以 `docs/design/2026-12-18-voice-sources/baseline-girl.wav` 为音色参考逐条生成，`afconvert` 转码；原始 WAV 只在本机留存于 `docs/design/2026-12-22-companion-sources/`（已被 `.gitignore` 忽略，不入库）。
- 规格：`c01.m4a`…`c35.m4a`，AAC 单声道 64 kbps，合计约 1.1 MB；主站按需创建播放，不阻塞操作。
- `manifest.json` 记录每段的 id、时长与台词文本哈希，由 `npm run companion:manifest` 重建；改台词后须重录对应段并重建，测试核对覆盖与哈希。带数字亮点的输棋台词只朗读「前缀 + 夸奖」两个固定片段，数字亮点显示在屏幕上。

## 关卡讲义配音 `audio/lecture/`

- 411 段女童声配音（与豆豆、规则动画同一基准音）：覆盖 `src/courses.js` 全部 308 个中文字符串（66 关标题/说明/检查说明/提示、28 个知识点名与棋子文案等）及主站「读给我听」所需的固定反馈与陪练朗读片段，由 `scripts/lecture-strings.mjs` 统一推导（去重后 411 条）。
- 原始 WAV 只在本机 `docs/design/2026-12-22-lecture-sources/`（已 gitignore）；下载与转码用 `node scripts/process-lecture.mjs <批次.json>`，清单用 `npm run lecture:manifest` 重建。
- 规格：`<textHash>.m4a`（按文本哈希内容寻址命名），AAC 单声道 64 kbps，共约 18.2 MB。清单 `manifest.json` 记录每段 `id`（文本哈希，与文件名前缀一致）、`file`、`seconds`、`text`、`lessons`（所属关卡 id 或 `shared`）。
- 加载策略：进关只预加载 `lessons` 含当前关 id 的片段（单关约 100–200 KB），共享反馈片段按需流式播放。带坐标/数字的动态模板（如电脑走子说明、示范路径）不预生成配音，朗读时跳过该段、界面照常显示文字，不再回退 `speechSynthesis`。
