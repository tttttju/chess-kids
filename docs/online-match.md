# 双人联机：协议与部署

实现方案见 [`2026-11-30-online-match-design.md`](design/2026-11-30-online-match-design.md) 与易用性/重连升级方案 [`2026-12-29-online-usability-reconnect-design.md`](design/2026-12-29-online-usability-reconnect-design.md)。本文件记录当前协议、运行方式和部署约束，供后续维护。

## 组成

| 文件 | 职责 |
| --- | --- |
| `server/relay.js` | HTTP 健康检查 + WebSocket 转发服务：房间、角色、步数检查、90 秒短时断线宽限重连、友好协作请求与消息转发 |
| `src/online.js` | 浏览器 WebSocket 封装：JSON、协议版本、局域网/HTTPS 默认地址推断、连接取消与错误回调 |
| `src/match.js` | 单端联机对局状态：走子记录、重连恢复、同步、换边重开、协商和棋、单步悔棋、认输、和棋、赛后亮点与规则事实 |
| `src/qr.js` | 零依赖纯前端 ISO/IEC 18004 二维码编码与 SVG 渲染（用于等待页面对面扫码加入） |
| `src/ui/online-view.js`、`src/app.js`、`index.html`、`src/styles/views.css` | 联机大厅、一键邀请链接与二维码、自动重连与同标签页刷新恢复、防误触离开确认、棋盘复用与赛后复盘 |
| `src/text.js` | 全部联机文案 |
| `tests/relay.test.js`、`tests/match.test.js`、`tests/online.test.js`、`tests/qr.test.js`、`tests/local-match.test.js` | 协议、状态、连接、二维码与邀请链接测试 |
| `scripts/verify-ui.mjs` | 两个隔离浏览器上下文的端到端验收 |

服务只转发消息并在内存中维持活跃房间与短时重连席位，不判断棋步合法性，不落盘，不保存账号、棋谱历史或聊天。双方浏览器各自用 `chess.js` / `RulesGame` 校验走法。

## 本地运行与同 Wi-Fi 家庭联机

```sh
npm ci
npm run relay   # 默认 ws://0.0.0.0:8080（同时提供 GET /health）
npm start       # 另一个终端，静态页面 8000
```

也可以运行 `./start.sh` 与 `./start.sh relay`（会自动打印本机与同 Wi-Fi 局域网地址）。

打开两个设备或两个浏览器窗口（同机建议使用无痕窗口），进入 `http://<主机IP或localhost>:8000/#online`：

1. 页面会自动按当前主机名推断转发地址（本机 `ws://localhost:8080`，局域网平板自动连向 `ws://<主机IP>:8080`）。
2. A 点击「创建房间」，可**直接让 B 扫等待页二维码**、点「分享给好友」或「复制邀请链接」，也可口报 6 位房间码。
3. B 点开邀请链接会自动填好房间码（以及非默认服务地址），点击「加入房间」或按回车即可开局；粘贴含前后文字/横杠的房间码也会自动提取。
4. 双方到齐后自动开始，创建者执白；结束后可一键「换边再来一局」。

`PORT` 和 `HOST` 可调整服务监听地址。转发地址只保存在当前浏览器的 `chess-kids-online-server-v1` 键中；当前标签页的短时重连凭证仅存于 `sessionStorage`（`chess-kids-online-session-v1`），关闭标签页或主动离开即清除。

## 协议 v1

所有消息为 JSON，带 `"v": 1`。服务器按连接记录房间和颜色，不接受客户端自报颜色。

### 创建、加入与短时重连

```json
{ "v": 1, "type": "create" }
{ "v": 1, "type": "created", "room": "K7M2QX", "color": "w", "token": "<32-hex>" }

{ "v": 1, "type": "join", "room": "K7M2QX" }
{ "v": 1, "type": "joined", "room": "K7M2QX", "color": "b", "token": "<32-hex>" }
{ "v": 1, "type": "start" }

{ "v": 1, "type": "reconnect", "room": "K7M2QX", "token": "<32-hex>" }
{ "v": 1, "type": "reconnected", "room": "K7M2QX", "color": "w", "started": true, "peerConnected": true, "ply": 2, "lastMove": { "ply": 1, "by": "b", "move": { "from": "e7", "to": "e5" } } }
{ "v": 1, "type": "peer-reconnecting", "graceMs": 90000 }
{ "v": 1, "type": "peer-reconnected" }
```

- 房间码为 6 位，字符集排除容易误读的 `0/O/1/I`。房间码和一次性席位 `token` 均由服务器生成并仅存于内存。
- 主动发送 `{ "v": 1, "type": "leave" }` 会**立即**向对手发送 `peer-offline` 并删除房间。
- 非主动断开（如手机切去微信发码、网络切换、锁屏或刷新）会进入默认 90 秒宽限期：通知在线对手 `peer-reconnecting`，等待阶段房主暂离时黑方仍可先加入并在房主重连后自动开局；凭原 `token` 发送 `reconnect` 可接管席位并通知对手 `peer-reconnected`；超时未连回则向对手发送 `peer-offline` 并清理房间。

### 走子

```json
{ "v": 1, "type": "move", "ply": 0, "move": { "from": "e2", "to": "e4" } }
{ "v": 1, "type": "move", "ply": 0, "by": "w", "move": { "from": "e2", "to": "e4" } }
```

服务器检查双方在线、`ply` 连续、发送方颜色等于应走颜色、格子与升变格式；通过后步数加一、记录 `lastMove` 并只转发给对手。

### 同步

```json
{ "v": 1, "type": "sync-request" }
{ "v": 1, "type": "state", "moves": [{ "from": "e2", "to": "e4" }] }
```

- `sync-request` 只转发给白方。
- 只有白方连接可以发送 `state`。
- 服务器把房间步数重置为 `moves.length`，再发给黑方。
- 黑方从初始局面逐步重放；任一步非法则拒绝整个状态并显示连接异常。

### 重开（支持换边）、协商和棋、单步悔棋、认输与规则和棋

```json
{ "v": 1, "type": "restart-request", "swapColors": true }
{ "v": 1, "type": "restart-answer", "accepted": true }
{ "v": 1, "type": "restart", "accepted": true, "by": "b", "color": "w", "swapped": true }

{ "v": 1, "type": "draw-offer" }
{ "v": 1, "type": "draw-answer", "accepted": true }
{ "v": 1, "type": "draw-agreed", "by": "b" }
{ "v": 1, "type": "draw-declined", "by": "b" }

{ "v": 1, "type": "undo-request", "ply": 1 }
{ "v": 1, "type": "undo-answer", "accepted": true }
{ "v": 1, "type": "undo", "accepted": true, "ply": 0, "by": "b" }

{ "v": 1, "type": "resign" }
{ "v": 1, "type": "resign", "by": "b" }
{ "v": 1, "type": "draw" }
{ "v": 1, "type": "draw", "by": "w" }
{ "v": 1, "type": "leave" }
```

- 重开必须由对方同意（双方并发请求自动视作互相同意）；`swapColors: true` 时服务端交换黑白席位和 `token`，并在 `restart` 中下发各自的新 `color`。
- 协商和棋由任意一方在落子后提议，对方同意即以 `draw-agreed` 结束。
- 单步悔棋仅允许刚走完一步的一方在对手落子前发起（带 `ply` 防竞态），对方同意后步数减 1 并由原落子方重走。
- 规则和棋（`type: "draw"`）只在本地局面满足三次重复或五十步条件时发起，接收方无法复核时请求同步。

### 错误

```json
{ "v": 1, "type": "error", "code": "room-not-found" }
```

常见错误码：`room-not-found`、`room-full`、`invalid-token`、`peer-reconnecting`、`not-your-turn`、`bad-ply`、`invalid-move`、`invalid-state`、`not-authority`、`no-restart-request`、`no-draw-offer`、`no-undo-request`、`cannot-undo`、`room-expired`。

## 生命周期与限制

- 房间与席位令牌只存在服务内存中；主动离开立即删房，意外断线保留 90 秒宽限期供重连，超时后通知对手 `peer-offline` 并删房。
- 不支持观战、聊天、账号、计时、积分和匹配大厅；关闭标签页或超过宽限期需新建房间。
- 每条消息最大 16 KB；棋谱最多 300 步；房间最长存活 2 小时；默认 30 秒 ping/pong。
- 房间码即访问凭证，只适合熟人之间的 casual 对局。

## 部署

静态页面仍发布到 GitHub Pages。转发服务需要支持 WebSocket 长连接的 Node.js 主机（如 Fly.io、Render、Railway 或自有 VPS）：

1. 启动服务：在主机运行 `node server/relay.js`（或 `npm run relay`），通过环境变量 `HOST=0.0.0.0`、`PORT=<端口>` 配置监听地址。服务内置 `GET /` 与 `GET /health` 返回 `200 OK` JSON，可直接用于托管平台健康检查。
2. 终止 TLS：在反向代理（Nginx / Caddy）或托管平台开启 HTTPS，对外暴露 `wss://` 地址，并确保转发 `Upgrade` / `Connection: upgrade` 请求头。
3. 超时设置：服务默认每 30 秒发送 ping/pong，反向代理空闲读写超时建议不低于 70 秒（如 Nginx `proxy_read_timeout 120s;`）。
4. 预设与邀请链接：若站长部署了固定转发服务，可在 `index.html` 添加 `<meta name="chess-kids-relay" content="wss://你的地址" />` 让 HTTPS 页面零配置直连；未预设时，房主填入 `wss://` 地址后生成的邀请链接与二维码会自动附带 `&server=...`，受邀方点开即可一键加入。未填写 `wss://` 时大厅也提供一键切换到「同一台设备面对面下」的离线入口。
5. 日志与隐私：服务日志只记录房间创建/关闭和错误，不记录走子内容，不在服务端持久化对局。

## 验证

```sh
npm test          # 协议、状态、连接、二维码和原有测试
npm run verify:ui # 静态服务 + 转发服务 + 两个隔离浏览器上下文（含二维码、带服务地址邀请链接、粘贴提取、回车加入、悔棋、换边再战、刷新重连、协商和棋与防误触确认）
```

端到端检查覆盖：创建/扫码/邀请直连、粘贴提取与回车加入、双方走子、单步悔棋、黑方翻转棋盘、对手最后一步高亮、防误触顶栏确认、重开与换边再战、页面刷新后宽限期自动重连、协商和棋与三次重复申请和棋、赛后亮点回顾、主动离开与断线提示及手机视口。真实两台设备跨网实测仍需人工完成。
