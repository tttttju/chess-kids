# 开发进度

更新时间：2026-11-30
当前阶段：双人联机首版已实现，等待真实双设备网络验证和儿童试玩。
最近合并：[PR #2](https://github.com/tttttju/chess-kids/pull/2) 对局历史、拖拽、陪练朗读和难度标定。双人联机改动待提交/合并。

## 功能状态

| 范围 | 状态 | 证据 |
| --- | --- | --- |
| 34 个互动关卡：三种关卡模式、12 种目标类型、分步提示与示范 | 已完成 | `tests/lesson.test.js`、`tests/workflow.test.js`（逐关验证练习与独立挑战） |
| 掌握判定、知识点状态和复习推荐 | 已完成 | `tests/progress.test.js`、`tests/workflow.test.js` |
| 三档电脑陪练、三种推荐辅助组合、悔棋和规则事实回顾 | 已完成 | `tests/practice.test.js`、`tests/engine.test.js` |
| 本机存档：课程记录、当前对局、偏好、最近十局历史和旧版本迁移 | 已完成 | `tests/storage.test.js`、`tests/practice.test.js` |
| 棋盘操作：点击、鼠标/触屏拖拽、键盘 | 已完成；真实平板手感待验证 | `npm run verify:ui` |
| 本机朗读：学习页和陪练页 | 已完成；真实设备发音待验证 | `npm run verify:ui`（注入语音合成替身） |
| 双人联机：房间码、转发服务、双方走子、同步、重开/认输/和棋、断线提示 | 已完成；真实双设备网络待验证 | `tests/relay.test.js`、`tests/match.test.js`、`tests/online.test.js`、`npm run verify:ui` |
| 三档难度固定局面标定 | 已完成 | `npm run calibrate`、[`docs/engine-calibration.md`](engine-calibration.md) |
| GitHub Pages 发布工作流 | 已配置 | `.github/workflows/pages.yml` |

## 待办与未验证

- [ ] 邀请目标年龄儿童试玩，观察能否自主开始、理解反馈并迁移到新题（设计 §9；依赖实际参与者）
- [ ] 在真实平板上检查触屏拖拽手感和页面滚动（方案 §8）
- [ ] 用两台真实设备在不同网络下验证创建、加入、走子、断线和 WSS 部署（联机方案 §9 第 5 步）
- [ ] 根据试玩反馈调整课程文字、提示和难度
- [ ] 第二版：基于引擎评分的复盘
- [ ] 第二版：间隔复测、更多辅助与难度组合
- [ ] 后续：大语言模型讲解、自由问答和语音教练

## 当前验证基线

以下结果来自 2026-11-30 双人联机实现后的工作区，修改后应重新运行：

- `npm test`：132 项全部通过
- `npm run lint`、`npm run format:check`：通过
- `npm run calibrate`：27 项，0 项未通过
- `npm run verify:ui`：通过桌面/平板/手机布局、鼠标与触屏拖拽、键盘、朗读、历史回顾、刷新恢复、双浏览器联机对局和三次重复申请和棋；首个引擎回合等待约 330 ms
- `ui-shots/`：本地生成的布局截图，不纳入版本库

## 已知限制

- 首版对局回顾只展示规则模块可验证的事实，不使用引擎评分。
- 难度以试玩体验为准，不对外承诺等级分；只开放“跟我学 + 最低难度”“自己试 + 中等难度”“小棋手 + 最高难度”三种组合。
- 静态部署必须包含 `node_modules/chess.js/dist/esm/chess.js` 及其许可证。
- 双人联机不支持断线重连、刷新恢复、聊天、账号、计时、积分或观战；刷新或断线后需要新建房间。
- 联机转发服务不在 GitHub Pages 上，需要单独的 Node.js 主机和 HTTPS 下的 `wss://` 地址；房间码即访问凭证。
- 儿童可用性尚未由实际参与者验证。

## 文档入口

- 产品规格与验收标准：[`2026-11-02-chess-kids-design.md`](design/2026-11-02-chess-kids-design.md)
- 首版补齐方案：[`2026-11-30-v1-completion-design.md`](design/2026-11-30-v1-completion-design.md)
- 双人联机方案：[`2026-11-30-online-match-design.md`](design/2026-11-30-online-match-design.md)
- 联机协议与部署：[`docs/online-match.md`](online-match.md)
- 难度标定报告：[`docs/engine-calibration.md`](engine-calibration.md)
- FIDE 规则要点摘要：[`docs/reference/fide-laws-summary.md`](reference/fide-laws-summary.md)
- 运行、测试和模块说明：[`README.md`](../README.md)

## 维护约定

- 功能状态变化或 PR 合并后更新本文件，并刷新“当前验证基线”。
- 证据列优先指向可执行的测试、命令或报告，不复制详细规格。
- 产品范围和验收标准以设计文档为准；本文件只跟踪状态和剩余工作。
