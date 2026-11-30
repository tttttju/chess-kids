# 小小棋手

儿童国际象棋学习网页，包含 34 个互动关卡：棋盘坐标与轮流行动演练（黑方回应由脚本提供）、六种棋子的走法与吃子、识别将军与三种应将方式、安全吃子与保护、一步将死与逼和、升变/吃过路兵/王车易位及其限制与时机、和棋规则（三次重复与五十步通过“申请和棋”按钮完成，子力不足直接判和），以及两关综合挑战。完整对局和电脑陪练尚未接入页面。

## 运行和测试

需要 Node.js 及 Python 3。在项目目录执行：

```sh
npm ci
npm start
```

打开 `http://localhost:8000`。规则介绍动画是独立页面，打开 `http://localhost:8000/rules-animation.html` 即可观看（不依赖 chess.js，也可直接双击打开文件）。Windows 若没有 `python3` 命令，可执行 `python -m http.server 8000`。运行 `npm test` 执行测试。

浏览器使用 `node_modules/chess.js/dist/esm/chess.js`，部署静态站点时必须包含该文件，或在后续引入构建工具时将其打包。棋规依赖为 `chess.js` 1.4.0，采用 BSD-2-Clause 许可证；发布时保留其许可证（见 `node_modules/chess.js/LICENSE`）。

## 发布到 GitHub Pages

在仓库的 Settings → Pages → Build and deployment 中选择 GitHub Actions。推送到默认分支后，发布工作流安装依赖并运行测试，随后发布练习页面、规则动画和所需的 chess.js 文件及许可证。也可以在 Actions 中选择 Publish chess lessons，从默认分支手动运行。部署成功后的页面地址显示在该次运行的 github-pages 环境中。

## 模块

- `src/courses.js`：课程内容、棋子文案和知识点。
- `src/text.js`：其余所有面向孩子的界面文字。
- `src/diagram.js`：示意棋盘走法（考虑阻挡和吃子，不判断王的安全），不用于实战棋规。
- `src/rules.js`：基于 chess.js 的合法局面、走法和对局历史适配。
- `src/lesson.js`：目标判定、求解器、提示线索与示范、走子记录重放（含演练关脚本与可申请和棋）。
- `src/progress.js`：掌握判定、关卡与知识点状态、复习推荐。
- `src/session.js`、`src/storage.js`：学习状态及按关卡分别保存的本地存档（含旧版本迁移）。
- `src/app.js`：页面与棋盘交互。
- `rules-animation.html`：十三课自动播放的规则介绍动画，单文件自包含；课程文案集中在文件内的 `CH` 数组中。
