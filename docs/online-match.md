# 双人联机：协议与部署

实现方案见 [`2026-11-30-online-match-design.md`](design/2026-11-30-online-match-design.md)。本文件记录当前协议、运行方式和部署约束，供后续维护。

## 组成

| 文件 | 职责 |
| --- | --- |
| `server/relay.js` | WebSocket 转发服务：房间、角色、步数检查、消息转发、断线清理 |
| `src/online.js` | 浏览器 WebSocket 封装：JSON、协议版本、发送、关闭和错误回调 |
| `src/match.js` | 单端联机对局状态：走子记录、同步、重开、认输、和棋和终局 |
| `src/ui/online-view.js`、`src/app.js`、`index.html`、`src/styles/views.css` | 联机页面、房间码、棋盘复用和断线提示 |
| `src/text.js` | 全部联机文案 |
| `tests/relay.test.js`、`tests/match.test.js`、`tests/online.test.js` | 协议、状态和连接测试 |
| `scripts/verify-ui.mjs` | 两个隔离浏览器上下文的端到端验收 |

服务只转发消息，不判断棋步合法性，不保存账号、棋谱或聊天。双方浏览器各自用 `chess.js` / `RulesGame` 校验走法。

## 本地运行

```sh
npm ci
npm run relay   # 默认 ws://0.0.0.0:8080
npm start       # 另一个终端，静态页面 8000
```

打开两个浏览器窗口（建议使用无痕窗口或不同浏览器，避免共用本机存档），进入 `http://localhost:8000/#online`：

1. A 填写转发地址 `ws://localhost:8080`，创建房间。
2. B 填写同一地址和 A 显示的 6 位房间码，加入。
3. 双方到齐后自动开始，创建者执白。

`PORT` 和 `HOST` 可调整服务监听地址。转发地址只保存在当前浏览器的 `chess-kids-online-server-v1` 键中。

## 协议 v1

所有消息为 JSON，带 `"v": 1`。服务器按连接记录房间和颜色，不接受客户端自报颜色。

### 创建与加入

```json
{ "v": 1, "type": "create" }
{ "v": 1, "type": "created", "room": "K7M2QX", "color": "w" }

{ "v": 1, "type": "join", "room": "K7M2QX" }
{ "v": 1, "type": "joined", "room": "K7M2QX", "color": "b" }
{ "v": 1, "type": "start" }
```

房间码为 6 位，字符集排除容易误读的 `0/O/1/I`。房间码由服务器生成。

### 走子

```json
{ "v": 1, "type": "move", "ply": 0, "move": { "from": "e2", "to": "e4" } }
{ "v": 1, "type": "move", "ply": 0, "by": "w", "move": { "from": "e2", "to": "e4" } }
```

服务器检查双方在线、`ply` 连续、发送方颜色等于应走颜色、格子与升变格式；通过后步数加一并只转发给对手。

### 同步

```json
{ "v": 1, "type": "sync-request" }
{ "v": 1, "type": "state", "moves": [{ "from": "e2", "to": "e4" }] }
```

- `sync-request` 只转发给白方。
- 只有白方连接可以发送 `state`。
- 服务器把房间步数重置为 `moves.length`，再发给黑方。
- 黑方从初始局面逐步重放；任一步非法则拒绝整个状态并显示连接异常。

### 重开、认输与和棋

```json
{ "v": 1, "type": "restart-request" }
{ "v": 1, "type": "restart-answer", "accepted": true }
{ "v": 1, "type": "restart", "accepted": true, "by": "b" }
{ "v": 1, "type": "resign" }
{ "v": 1, "type": "resign", "by": "b" }
{ "v": 1, "type": "draw" }
{ "v": 1, "type": "draw", "by": "w" }
```

重开必须有对方明确同意；认输与和棋通知双方。和棋只在本地局面满足三次重复或五十步条件时发起，接收方无法复核时请求同步。

### 错误

```json
{ "v": 1, "type": "error", "code": "room-not-found" }
```

常见错误码：`room-not-found`、`room-full`、`not-your-turn`、`bad-ply`、`invalid-move`、`invalid-state`、`not-authority`、`no-restart-request`、`room-expired`。

## 生命周期与限制

- 房间只存在服务内存中；任意一方断开时通知对手 `peer-offline` 并删除房间。
- 首版不支持断线重连、刷新恢复、观战、聊天、账号、计时、积分和匹配大厅。
- 每条消息最大 16 KB；棋谱最多 300 步；房间最长存活 2 小时；默认 30 秒 ping/pong。
- 刷新或断线后需要新建房间。房间码即访问凭证，只适合熟人之间的 casual 对局。

## 部署

静态页面仍发布到 GitHub Pages。转发服务需要支持 WebSocket 长连接的 Node.js 主机（如 Fly.io、Render、Railway 或自有 VPS）：

1. 启动服务：在主机运行 `node server/relay.js`（或 `npm run relay`），通过环境变量 `HOST=0.0.0.0`、`PORT=<端口>` 配置监听地址。
2. 终止 TLS：在反向代理（Nginx / Caddy）或托管平台开启 HTTPS，对外暴露 `wss://` 地址，并确保转发 `Upgrade` / `Connection: upgrade` 请求头。
3. 超时设置：服务默认每 30 秒发送 ping/pong，反向代理空闲读写超时建议不低于 70 秒（如 Nginx `proxy_read_timeout 120s;`）。
4. HTTPS 页面检查：在线 HTTPS 页面打开「双人联机」且仍为默认 `ws://localhost:8080` 时，大厅会主动提示填入已部署的 `wss://` 地址并拒绝发起明文 `ws://` 连接。
5. 日志与隐私：服务日志只记录房间创建/关闭和错误，不记录走子内容，不在服务端持久化对局。

## 验证

```sh
npm test          # 协议、状态、连接和原有测试
npm run verify:ui # 静态服务 + 转发服务 + 两个隔离浏览器上下文
```

端到端检查覆盖：创建/加入、双方走子、黑方翻转棋盘、对手最后一步高亮、重开同意、断线提示和手机视口。真实两台设备与异地网络的步骤仍需人工完成。
