# 双人联机易用性与断线容错升级方案

日期：2026-12-29  
状态：实现中。协议细节同步维护于 [`docs/online-match.md`](../online-match.md)。  
目标：保持「零账号、无持久化、无聊天、房间码即凭证」的安全极简边界，同时消除真实双设备（尤其是手机 / iPad）联机中的所有高摩擦卡点，做到**建房 1 步、分享 1 步、加入 1 步、切后台不断局、误触不毁局、赛后有复盘**。

---

## 1. 背景与痛点清单

基于对现有一期联机实现（`2026-11-30`）与 W1 邀请链接的全链路走查，主要存在 6 类真实操作痛点：

1. **连接门槛过高**：默认地址硬编码为 `ws://localhost:8080`，局域网其他设备不会自动按当前主机名推断；HTTPS 站点下若未内置默认 `wss://` 服务，普通用户会直接撞上技术报错；且邀请链接未携带自定义转发地址，B 点开链接后依然连不上。
2. **移动端切后台极易毁房**：A 创建房间后切到微信发码，或对局中锁屏/接电话，iOS/Android 挂起 WebSocket 后服务端立刻删除房间，导致 B 提示 `room-not-found` 或双方被迫重开。
3. **误触零确认**：点击顶栏导航或触发返回手势直接调用 `onHide()` 静默销毁对局，刷新页面也没有 `beforeunload` 提示。
4. **输入、分享与连接态摩擦**：`maxlength="6"` 截断带空格/前缀的粘贴文本；回车不能直接加入；非 HTTPS 局域网无法使用 `navigator.clipboard`；缺手机系统原生分享与面对面扫码；`onlineConnecting` 在 `open()` 后过早复位存在弱网连点竞态，且连接超时前无法取消。
5. **对局协作与注意力提示不足**：对手加入或收到重开请求无提示音；重开请求条沉在移动端首屏之下；连下多盘无法换黑白；缺熟人局常用的「请求悔棋」与「提议和棋」。
6. **赛后闭环单薄**：联机终局缺少「本局亮点 + 规则事实」与一键「换边再来一局」，对方离开后缺少醒目的「返回大厅」出口。

---

## 2. 设计边界（不变的原则）

- **不引入账号、数据库、聊天或大厅**：`server/relay.js` 仍只使用内存 `Map` 保存活跃房间（最长存活 2 小时），房间销毁即彻底清除，不落盘、不验证棋规、不记录个人信息。
- **协议 v1 向后兼容**：全部新增字段与消息类型均沿用 `"v": 1`，未启用新字段的旧客户端与既有测试行为保持 100% 兼容。
- **零外部前端依赖**：二维码生成器以纯 ES 模块（`src/qr.js`，ISO/IEC 18004 Byte 模式 + Reed-Solomon 纠错）实现，不增加任何 npm 依赖或打包步骤。

---

## 3. 核心改造设计

### 3.1 转发服务与协议 v1 扩展（`server/relay.js`）

1. **HTTP 健康检查**：使用 `node:http` 承载 `WebSocketServer`，`GET /` 与 `GET /health` 返回 `200 OK` JSON `{ "ok": true, "service": "chess-kids-relay", "protocol": 1 }`，适配 Fly.io / Render / Railway / Docker 探针。
2. **短时断线宽限期与重连令牌**：
   - `created` / `joined` 下发仅存于房间内存中的随机 32 位十六进制 `token`；客户端仅保存在当前标签页 `sessionStorage`（不写入 `localStorage`、不进入档案备份）。
   - **主动离开**（收到 `{ type: 'leave' }`）：立刻通知对手 `peer-offline` 并删除房间，不进入宽限期。
   - **意外断开**（socket 关闭但未发 `leave`，且 `reconnectGraceMs > 0`，默认 90 秒）：
     - 保留该席位与房间 `reconnectGraceMs`；若对手在线，向对手发送 `{ type: 'peer-reconnecting', graceMs }`。
     - 若处于等待阶段（仅白方建房后切去微信发码），黑方此时仍可正常 `join`（收到 `joined` 与 `peer-reconnecting`），白方重连后自动向双方下发 `start` 开局。
     - 客户端发送 `{ type: 'reconnect', room, token }` 校验通过后平滑接管席位（若旧半开连接尚未触发 `close` 则直接终止旧连接），返回 `{ type: 'reconnected', room, color, started, peerConnected, ply, lastMove }`，并向对手发送 `{ type: 'peer-reconnected' }`。
     - 宽限期满仍未重连，则销毁房间并向在线对手发送 `peer-offline`。
3. **换边重开、同时请求去重、协商和棋与单步悔棋**：
   - `restart-request` 支持可选 `swapColors: boolean`（默认 `false`）；若双方同时发起重开，服务端自动视作同意。`swapColors: true` 同意后交换双方席位与颜色，并在 `restart` 消息中带回各自新 `color` 与 `swapped: true`。
   - `draw-offer` / `draw-answer`：协商和棋；同意后向双方广播 `{ type: 'draw-agreed', by }`，拒绝通知发起方 `{ type: 'draw-declined', by }`。
   - `undo-request`（带 `ply`）/ `undo-answer`：仅允许刚走完一步的一方在对手尚未落子前请求退回 1 步；服务端校验 `ply === room.ply` 与最后落子颜色，同意后 `room.ply--` 并向双方广播 `{ type: 'undo', accepted: true, ply, by }`。

### 3.2 连接地址、邀请链接与零依赖二维码（`src/online.js`、`src/local-match.js`、`src/qr.js`）

- **智能默认地址** `defaultRelayUrl(locationLike)`：
  - HTTP 页面下按 `location.hostname` 自动推断 `ws://<hostname>:8080`（本机为 `ws://localhost:8080`，局域网平板自动连向主机 IP）；
  - HTTPS 页面下优先读取 `<meta name="chess-kids-relay">` 或全局预设的 `wss://` 地址，否则留空并在提示卡中同时提供「一键改用同设备面对面下」入口。
- **邀请链接自包含服务地址**：当当前服务地址非默认地址时，`buildInviteUrl` 附加 `&server=<encodedUrl>`；打开链接时仅在合法且满足 HTTPS 安全校验的前提下自动带入并在提示语中明示主机名，点击「加入房间」后才保存，做到 B 一键直连。
- **纯前端 SVG 二维码** `src/qr.js`：将完整邀请链接渲染为清晰可扫的 SVG 二维码，支持面对面双设备一扫即进，附独立解码单测保证 100% 符合规范。

### 3.3 界面交互与防误触护栏（`src/match.js`、`src/ui/online-view.js`、`src/app.js`、`index.html`）

- **输入与粘贴**：移除 `#online-room` 的 `maxlength="6"`，`extractRoomCode()` 支持直接粘贴整句微信文案、带横杠或完整邀请链接并提取 6 位房间码；输入 `0/O/1/I` 时给出轻提示；支持回车键直接加入；空码/位数不足显示明确提示。
- **分享**：手机端支持 `navigator.share` 一键调起系统分享；剪贴板不可用（如 HTTP 局域网）时退回 `execCommand('copy')` 与可选中只读文本框兜底。
- **连接与重连状态机**：`onlineConnecting` 持续至服务端回执或失败，期间提供「取消连接」按钮；对局/等待中断线自动按退避策略重连，同时支持同标签页刷新后自动恢复未过期房间。
- **防误触**：对局或等待中拦截顶栏链接点击、路由离开与 `beforeunload`，弹出确认后才离开。
- **注意力与赛后闭环**：棋盘上方增加移动端清晰回合/将军状态条；对手加入与收到协作请求（重开/和棋/悔棋）均播放轻音效并将确认卡置顶展示；终局即时展示「本局亮点 + 规则事实」与可选本地引擎复盘（复用 W3 互动重走弹窗），主按钮一键「换边再来一局」；对方离开后提供醒目「返回大厅」主按钮。

---

## 4. 验证计划

1. **Node 单测**：
   - `tests/qr.test.js`：多长度 URL 编码并通过独立解码器校验还原一致、纠错码与掩码合法。
   - `tests/relay.test.js`：HTTP 健康检查、等待期与对局期断线宽限重连、半开连接接管、黑方在白方暂离时加入、令牌错误拒绝、主动 `leave` 立即清房、换边重开与同时重开自动同意、协商和棋、单步悔棋与 `ply` 竞态校验。
   - `tests/online.test.js`、`tests/local-match.test.js`、`tests/match.test.js`：局域网默认地址推断、`extractRoomCode`、带 `server` 邀请链接、`OnlineMatch` 重连/换边重开/和棋/悔棋/赛后亮点与规则事实。
2. **浏览器端到端（`npm run verify:ui`）**：
   - 双上下文完整走通：建房扫码 SVG → 带 `?room=&server=` 邀请链接一键预填加入 → 粘贴含杂讯房间码与回车加入 → 悔棋同意 → 提议和棋 → 终局亮点与「换边再来一局」（黑白互换验证） → 模拟网络断开自动重连恢复对局 → 误触顶栏导航拦截确认保留对局 → 390px/1024px 视口无溢出与 44×44 点击区审计。
3. **基线检查**：`npm run pwa:manifest`、`npm run lint`、`npm run format:check`、`npm test`、`npm run verify:ui` 全部通过。
