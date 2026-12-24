# 可安装、可离线（PWA）实施方案

日期：2026-12-24  
状态：已实现（2026-12-24）；真机 iPadOS/Android 与 GitHub Pages 子路径实测待做。  
关联文档：[`2026-12-10-ten-x-upgrade-design.md`](2026-12-10-ten-x-upgrade-design.md) 第 4.5 节末段；[`2026-12-10-stockfish-engine-design.md`](2026-12-10-stockfish-engine-design.md)；[`2026-12-19-local-profiles-design.md`](2026-12-19-local-profiles-design.md)；[`2026-12-22-sound-voice-upgrade-design.md`](2026-12-22-sound-voice-upgrade-design.md)；总体计划与进展见 [`docs/progress.md`](../progress.md)。模块边界遵循 `AGENTS.md`。

---

## 1. 目标、范围与架构决策（零打包器结论）

### 1.1 目标

1. **可安装**：支持在 iPadOS Safari、Android Chrome 和桌面现代浏览器中「添加到主屏幕 / 安装应用」，以独立窗口（`standalone`）启动。
2. **首次访问后核心全离线**：无网络时（如外出、车上、飞行模式），仍可完整打开并正常使用：
   - 全部 66 个互动关卡、9 地区闯关地图与列表；
   - 自适应每日 5 题、错题本、棋子图鉴、12 枚成长徽章、我的小天地与家长周报；
   - 本机多小棋手档案与单档 JSON 导出/导入；
   - `rules-animation.html` 及关内「看一遍」嵌入演示；
   - 电脑陪练（若 Stockfish WASM 已缓存则照常使用中等/最高难度与三档复盘；若尚未缓存，自动退回已预缓存的自研引擎 `src/engine-search.js`）。
3. **流量友好、升级安全**：不强制首屏下载 20 MB 讲义语音；新版本在后台准备好后由用户确认刷新，不在对局或档案切换中途强行重载。

### 1.2 架构决策：保持零打包器

[`2026-12-10-ten-x-upgrade-design.md`](2026-12-10-ten-x-upgrade-design.md) 第 4.5 节末段曾初步假设 PWA「需要引入构建步骤」。基于当前工程现状，本方案修正该假设，**继续不引入 Vite / Webpack 或编译产物**：

- 项目已全部采用原生 ES Modules，`.github/workflows/pages.yml` 直接组装静态文件发布；
- 沿用仓库已验证的 `npm run fonts`、`npm run voice:manifest` 模式：新增轻量清单脚本 `scripts/build-sw-manifest.mjs`，生成版本化的 `sw-manifest.js`，并配套 `tests/pwa-manifest.test.js` 自动拦截漏文件或哈希过期；
- 后续只需在 `README.md` 与 `AGENTS.md` 补充 `npm run pwa:manifest` 命令说明，保持「无构建步骤、源码即部署」的架构优势。

### 1.3 不做的事

- 不做消息推送（Web Push）、后台云同步或账号体系（留待阶段 6）；
- 不支持离线双人联机（`ws://` / `wss://` 需实时网络，离线时仅给出明确提示）；
- 不在首次打开站点时强制预缓存 20 MB 讲义配音；
- 不改变任何现有 `localStorage` 存档键结构、`chess-kids-profiles-v1` 目录协议或 `BACKUP_VERSION = 1`。

---

## 2. 资源盘点与分层缓存策略（基于实测体积）

当前工作区实测静态资源合计约 **26.8 MB**（`src/` 820 KB、`assets/` 24 MB、`chess.js` 108 KB、Stockfish 1.82 MB），因此必须采用**分层缓存**而非全量预缓存：

| 层级 | 缓存名 | 包含资源（实测体积） | 缓存时机 | 离线未命中行为 |
| --- | --- | --- | --- | --- |
| **第 1 层：核心运行外壳** | `chess-kids-core-<hash8>` | `index.html`、`rules-animation.html`、`manifest.webmanifest`、`src/` 全部 51 个模块与样式（~820 KB）、`node_modules/chess.js/dist/esm/chess.js`（108 KB）及 `LICENSE`、`assets/fonts/zcool-xiaowei-title.woff2`（43 KB）及 `OFL.txt`、`assets/companion/*.webp`（120 KB）、`assets/map/region-1..9.webp`（216 KB）、`assets/icons/*.png`、`assets/audio/sfx/*.m4a` + `manifest.json`（176 KB）、`assets/audio/{companion,rules,lecture}/manifest.json`（仅索引 JSON）<br>**小计：约 1.5–1.6 MB** | Service Worker `install` 阶段预缓存 | 离线首开即可完整使用 66 关、每日 5 题、自研陪练与规则动画画面 |
| **第 2 层：按需运行时缓存** | `chess-kids-media-v1` | Stockfish 轻量单线程版：`node_modules/stockfish/bin/stockfish-19-lite-single.js`（24 KB）+ `.wasm`（1.8 MB）+ `Copying.txt`；配音音频：`assets/audio/companion/*.m4a`（35 段 / 1.2 MB）、`assets/audio/rules/*.m4a`（38 段 / 2.7 MB）、`assets/audio/lecture/*.m4a`（411 段 / 20 MB） | 首次访问 `#practice` 或播放某段配音时自动写入（Cache First） | Stockfish 未缓存时 `EngineClient` 自动退回自研引擎（规则事实复盘照常可用）；配音未缓存时 `VoicePlayer` 静默跳过，绝不阻塞操作 |
| **第 3 层：家长可选离线包** | `chess-kids-media-v1` | **进阶陪练与基础语音包**（Stockfish 1.8 MB + 豆豆 1.2 MB + 规则动画 2.7 MB ≈ **5.7 MB**）<br>**全部 66 关讲义语音包**（411 段 ≈ **20 MB**） | 用户在「我的成长 → 离线使用与缓存」主动点击下载 | 展示已缓存进度与预计体积，支持取消下载与配额不足提示；「清理离线媒体缓存」仅清空 `MEDIA_CACHE`，绝不触碰 `CORE_PRECACHE` 或 `localStorage` |

### 2.1 跨源与动态请求策略

- **Google Fonts 外链**（`fonts.googleapis.com` / `fonts.gstatic.com`）：不进入 SW 缓存，直接透传网络；离线时标题依赖本地 `zcool-xiaowei-title.woff2`，正文与中小标题自然回退到系统字体栈。
- **联机 WebSocket**（`ws://` / `wss://`）：SW 不拦截非 HTTP(S) 或跨源请求，直通网络。

---

## 3. 关键技术细节与兼容性护栏

### 3.1 经典 Service Worker 与子路径相对寻址

- 根目录放置 `sw.js`（classic script，使用 `importScripts('./sw-manifest.js')` 加载预缓存清单），兼容 iPadOS Safari 与全部现代浏览器（不依赖 ES Module SW）。
- `manifest.webmanifest` 使用 `start_url: "./"`、`scope: "./"`；`sw.js` 中全部缓存 URL 以注册作用域（`self.registration.scope`）解析为相对路径，同时适配本地 `http://localhost:8000/` 与 GitHub Pages 子路径 `/chess-kids/`。

### 3.2 查询串匹配与导航回退

当前代码存在 15 处 `?v=editorial-v4` 资源引用（`index.html`、`src/app.js` 及 `src/ui/*`），且关卡与关内预览使用 `?lesson=...&retest=1`、`rules-animation.html?chapter=N&embed=1`。处理规则如下：

1. **同源导航请求**（`request.mode === 'navigate'`）：按 `pathname` 归一，指向 `rules-animation.html` 时回退缓存中的 `./rules-animation.html`，其余页面导航统一回退 `./index.html`（保留浏览器地址栏的 `?lesson=...` 与 `#hash`）。
2. **核心静态资源**（命中 `CORE_PRECACHE` 列表的同源 `pathname`）：查询 `CORE_CACHE` 时使用 `{ ignoreSearch: true }`，避免 `?v=editorial-v4` 导致离线 miss 或重复存储。
3. **媒体资源**（Stockfish 与 `assets/audio/{companion,rules,lecture}/*.m4a`）：命中 `MEDIA_CACHE`（优先 `Cache First`，缺失则拉取网络并缓存）。

### 3.3 音频 `Range` 请求（`206 Partial Content`）兼容

iOS/iPadOS Safari 与 Chrome `<audio>` 播放 `.m4a` 时常发送 `Range: bytes=start-end` 请求：Cache API 的 `cache.put()` **会拒绝 `206` 响应**，且 Safari 要求对带 `Range` 头的请求返回合法 `206` 与 `Content-Range` 头。处理规则如下：

1. **入库完整响应**：当请求未命中 `MEDIA_CACHE` 时，剥离 `Range` 请求头重新拉取完整 `200 OK` 响应写入 `MEDIA_CACHE`。
2. **切片返回 `206`**：命中 `MEDIA_CACHE` 且原始请求含 `Range` 头时，调用纯辅助函数解析字节区间并切片 `ArrayBuffer`，返回标准 `206 Partial Content`（附 `Content-Range`、`Content-Length`、`Accept-Ranges: bytes`、`Content-Type`）；区间越界返回 `416 Range Not Satisfiable`。
3. **可测性**：将路径归一、清单匹配、`Range` 解析切片及旧缓存筛选抽入纯逻辑模块 `src/sw-helpers.js`，以便在 Node 中进行单元测试。

### 3.4 版本化更新与多档案/对局安全边界

- **双缓存生命周期**：
  - `CORE_CACHE` 命名为 `chess-kids-core-<hash8>`（`<hash8>` 由 `CORE_PRECACHE` 全部文件内容计算 SHA-256 得出），新版本激活时删除所有旧的 `chess-kids-core-*`；
  - `MEDIA_CACHE` 命名为 `chess-kids-media-v1`，跨核心小版本复用，避免每次微调页面文案就要求用户重新下载 20 MB 语音。
- **禁止安装即 `skipWaiting()`**：
  - 新 SW 在后台进入 `waiting` 状态后，`src/pwa.js` 通知界面显示温和可关闭的提示条：「发现新版本，点此更新」；
  - 用户点击「立即更新」时，执行三步护栏：
    1. 若当前正在进行档案切换（`state.switching`），提示稍候并阻止刷新；
    2. 若正处于双人联机房间（`views.online?.isBusy()`），先弹确认提示（刷新会中断联机房间）；
    3. 调用 `ctx.flushBusiness()` 落盘未保存进度后再向 waiting SW 发送 `{ type: 'SKIP_WAITING' }`，监听 `controllerchange` 后**单次**刷新页面，避免新旧 ES 模块混载或冲断 Web Locks。

### 3.5 离线态联机提示

`online-view.js` 监听 `window` 的 `online` / `offline` 事件及 `navigator.onLine`：处于离线态时，在联机大厅展示明确温和提示（「当前处于离线状态，双人联机需要联网；你可以继续闯关或和电脑对手下棋」），不阻塞其他本地功能。

---

## 4. 可安装性（Web App Manifest 与图标）

### 4.1 `manifest.webmanifest`

```json
{
  "name": "小小棋手 · 国际象棋启蒙",
  "short_name": "小小棋手",
  "description": "面向儿童的中文国际象棋互动学习、电脑陪练与规则动画应用。",
  "lang": "zh-CN",
  "start_url": "./",
  "scope": "./",
  "display": "standalone",
  "background_color": "#f5efe3",
  "theme_color": "#173b32",
  "icons": [
    { "src": "assets/icons/icon-192.png", "sizes": "192x192", "type": "image/png" },
    { "src": "assets/icons/icon-512.png", "sizes": "512x512", "type": "image/png" },
    {
      "src": "assets/icons/icon-maskable-512.png",
      "sizes": "512x512",
      "type": "image/png",
      "purpose": "maskable"
    }
  ]
}
```

### 4.2 图标与 HTML Meta 标签

- **图标集**（沿用现有顶栏深松绿 `#173b32` 底色 + 黄铜马徽造型，生成静态 PNG 放入 `assets/icons/`）：
  - `icon-192.png`（192×192）
  - `icon-512.png`（512×512）
  - `icon-maskable-512.png`（512×512，主图形居中在 80% 安全区内，适配 Android 圆角/圆形裁切）
  - `apple-touch-icon.png`（180×180，无透明圆角底，供 iPadOS/iOS 主屏幕使用）
- **HTML 头部补充**：
  - `index.html`：`<link rel="manifest" href="manifest.webmanifest" />`、`<meta name="theme-color" content="#173b32" />`、`<link rel="apple-touch-icon" href="assets/icons/apple-touch-icon.png" />`、`<meta name="apple-mobile-web-app-capable" content="yes" />`、`<meta name="apple-mobile-web-app-title" content="小小棋手" />`；
  - `rules-animation.html`：补充同源 manifest 与 apple-touch-icon，`<meta name="theme-color" content="#07090a" />` 保持夜课剧场沉浸底色。

---

## 5. 模块划分、发布流程与工程约束

### 5.1 新增与修改文件清单

| 文件 | 职责与改动 | 边界检查 |
| --- | --- | --- |
| `manifest.webmanifest` | Web App Manifest（相对路径 `./`） | 纯元数据 |
| `assets/icons/*.png` | 4 张应用图标（192/512/maskable/apple-touch-icon） | 随仓库以 MIT 分发 |
| `scripts/build-sw-manifest.mjs` | 扫描核心外壳与可选媒体清单，计算核心 SHA-256 哈希，输出 `sw-manifest.js`（新增 `npm run pwa:manifest`） | 仅开发/CI 校验脚本，无打包产物 |
| `sw-manifest.js` | 生成的预缓存版本哈希、核心文件列表与可选离线包列表（供 `sw.js` `importScripts` 读取） | 纯数据清单 |
| `src/sw-helpers.js` | 纯函数：查询串/导航归一、`Range` 206 响应切片、旧缓存筛选 | 无 DOM、无全局 `self` 强依赖，可直接 Node 单测 |
| `sw.js` | 经典 Service Worker：install/activate/fetch/message（`SKIP_WAITING`）与分层缓存 | 仅负责缓存策略，不含棋规或业务状态 |
| `src/pwa.js` | 主线程 PWA 控制器：SW 注册、检测更新、安全刷新触发、离线包并发限流下载/取消/清理、存储估算、在线状态订阅 | 注入 `navigator`/`caches`/`fetch`，无 DOM，不支持时静默降级 |
| `index.html`、`rules-animation.html` | 添加 manifest/theme-color/apple-touch-icon 标签；主站增加更新横幅 DOM 与成长页「离线使用与缓存」卡片 | 保持 6 个 CSS 级联顺序不变 |
| `src/text.js` | 集中新增 `text.pwa`（更新横幅、离线包名称/进度/配额提示/清理确认）与 `text.online.offlineNotice` | 不改动既有讲义配音文案 |
| `src/app.js` | 初始化 `src/pwa.js` 并绑定更新横幅安全刷新护栏（检查 `state.switching`、`views.online.isBusy()`、`flushBusiness()`） | 保持组合根简洁 |
| `src/ui/overview-view.js` | 成长页渲染「离线使用与缓存」卡片（SW 不可用时隐藏） | 仅展示状态与转发按钮事件 |
| `src/ui/online-view.js` | 离线态显示温和联机不可用提示 | 不改动联机协议与转发服务 |
| `src/styles/views.css`、`responsive.css` | 更新横幅与离线缓存卡片古典博物样式，320px 适配与 44×44 点击区 | 所有新增标题用 `--f-serif` |
| `.github/workflows/pages.yml` | 在 `Prepare static files` 步骤额外复制 `manifest.webmanifest`、`sw.js`、`sw-manifest.js`（以及已包含的 `assets/icons/`）到 `_site/` | 保持 `chess.js` 与 Stockfish 部署不变 |
| `README.md`、`AGENTS.md` | 补充 `npm run pwa:manifest` 命令与 PWA 模块说明 | 保留「无打包器」约定 |

### 5.2 关键硬约束核对

1. **标题字体子集（43.0 / 45 KB）**：不新增任何 `--f-display` 顶级标题，全部新增文案采用 `--f-serif` 或 `--f-body`，字体子集 **0 KB 增长**，`tests/font-subset.test.js` 持续通过。
2. **讲义配音清单（411 段）**：不改既有课程与固定反馈文案，`tests/lecture-manifest.test.js` 零改动通过。
3. **Stockfish GPL-3 边界**：`stockfish-19-lite-single.js`、`.wasm` 与 `Copying.txt` 一起部署和缓存，继续在独立经典 Worker 运行，绝不与项目模块合并。
4. **不支持/禁用环境的优雅降级**：在非安全上下文（非 HTTPS 且非 `localhost`）、无痕禁 SW 模式或配额不足时，应用照常完整运行，成长页自动隐藏或温和提示不可用，零未捕获异常。
5. **可访问性与窄屏**：更新横幅、下载与清理按钮均满足 ≥ 44×44 px 点击区、键盘可操作、320px 零横向溢出。

---

## 6. 分批实施顺序

1. **批次 1：清单、图标与 Service Worker 内核**
   - 生成 `assets/icons/*.png`、编写 `manifest.webmanifest`、`scripts/build-sw-manifest.mjs`（生成 `sw-manifest.js`）、`src/sw-helpers.js` 与 `sw.js`；
   - 更新 `.github/workflows/pages.yml` 与 `package.json`（新增 `pwa:manifest`）；
   - 新增 `tests/pwa-manifest.test.js` 与 `tests/pwa.test.js`。
2. **批次 2：主线程控制器与界面集成**
   - 实现 `src/pwa.js`，补充 `src/text.js`、`index.html`、`rules-animation.html`、`src/styles/*.css`；
   - 接入 `src/app.js` 更新横幅与安全刷新护栏、`src/ui/overview-view.js` 离线缓存卡片、`src/ui/online-view.js` 离线提示。
3. **批次 3：端到端离线验收与文档收口**
   - 在 `scripts/verify-ui.mjs` 中新增 SW 激活、CDP 离线刷新/切关/陪练退回自研引擎、联机离线提示、成长页缓存卡片 320px/1024px 审计与截图；
   - 同步更新 `README.md`、`AGENTS.md` 与 `docs/progress.md`。

---

## 7. 验收标准与测试清单

### 自动化测试（Node）

- `tests/pwa-manifest.test.js`：
  - `manifest.webmanifest` 合法且使用相对 `start_url`/`scope`，引用的全部图标文件真实存在且尺寸/魔数正确；
  - `sw-manifest.js` 的核心列表覆盖全部 `src/`、`index.html`、`rules-animation.html`、`chess.js`、本地字体、地图、角色、音效与三个索引清单；哈希与磁盘文件内容一致，防止漏跑 `npm run pwa:manifest`；
  - `sw-manifest.js` 的可选媒体包准确指向 Stockfish（含 `Copying.txt`）与三套语音 `.m4a`，不混入无关大文件。
- `tests/pwa.test.js`：
  - `src/sw-helpers.js`：查询串忽略（`?v=editorial-v4`）、导航回退（`index.html` vs `rules-animation.html`）、`Range: bytes=` 206 切片与越界 416、仅清理旧 `chess-kids-core-*` 而不误删 `chess-kids-media-v1`；
  - `src/pwa.js`：注册成功/不支持降级、waiting 更新提示与确认后才发送 `SKIP_WAITING`、离线包并发限流下载/中途取消/单项失败容错、清理缓存仅删媒体缓存。

### 浏览器端到端验收（`npm run verify:ui`）

- 首次加载完成 SW 注册与激活，核心缓存建立；
- 开启 CDP 断网（`offline: true`）：刷新首页、切换闯关地图、打开关卡与每日 5 题、打开规则动画均零报错且可操作；
- 未缓存 Stockfish 时离线进入 `#practice` 并走子，确认自动退回自研引擎且对局继续；
- 离线打开 `#online` 显示明确离线提示；
- 成长页「离线使用与缓存」卡片在 320px–1280px 零溢出且控件 ≥ 44×44 px。

### 依赖真机与线上环境的后续验收（记入 `docs/progress.md` 待办）

- iPadOS Safari「添加到主屏幕」独立窗口启动、飞行模式完整学习与音频 `Range` 播放实测；
- Android Chrome 安装弹窗、maskable 图标裁切与离线打开实测；
- GitHub Pages 子路径（`/chess-kids/`）部署后新版本更新横幅与无串档验证。

---

## 8. 实现与验证记录（2026-12-24）

### 8.1 与草案的偏差

- 为便于经典 Service Worker 使用 `importScripts('./sw-helpers.js')` 同级加载，纯辅助模块落地为仓库根目录 `sw-helpers.js`（而非草案初拟的 `src/sw-helpers.js`）。`.github/workflows/pages.yml` 与 `eslint.config.js`（经典脚本 + `globals.serviceworker`）已同步覆盖 `sw.js`、`sw-manifest.js` 与 `sw-helpers.js`。
- `sw-manifest.js` 加入 `.prettierignore`，避免与 `scripts/build-sw-manifest.mjs` 的 JSON 风格输出产生格式冲突。

### 8.2 实测分层体积

由 `npm run pwa:manifest` 生成的 `sw-manifest.js`（核心哈希 `57e6447d53`）：

- **核心预缓存** `chess-kids-core-57e6447d53`：**98 个文件，1.74 MB**；
- **进阶陪练与基础语音包**（`essentials`）：**76 个文件，5.39 MB**（5,652,085 字节）；
- **全部 66 关讲义语音包**（`lecture`）：**411 段，18.20 MB**（19,080,356 字节）。

### 8.3 自动化与端到端验证

- `npm test`：353 项全部通过（含 `tests/pwa-manifest.test.js`、`tests/pwa.test.js`、`tests/font-subset.test.js`、`tests/lecture-manifest.test.js`）；
- `npm run lint`、`npm run format:check`：通过；
- `npm run verify:ui`：通过（含独立 `contextPwa` 的 Manifest 与 SW 注册检查、核心缓存落盘、成长页「离线使用与缓存」卡片 1024px/320px 布局与 44×44 px 点击区审计、CDP 离线重载/闯关走子/陪练退回自研引擎/`#online` 离线提示/`rules-animation.html` 离线打开检查；对 6 个使用 `setRequestInterception(true)` 模拟断网的测试页开启 `setBypassServiceWorker(true)`，确保拦截测试不被 SW 绕过）。
