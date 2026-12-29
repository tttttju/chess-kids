import { test } from 'node:test';
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { WebSocket } from 'ws';
import { createRelayServer } from '../server/relay.js';

const silent = { info() {}, error() {} };

async function startRelay(overrides = {}) {
  const relay = createRelayServer({
    port: 0,
    host: '127.0.0.1',
    log: silent,
    pingIntervalMs: 0,
    roomTtlMs: 0,
    reconnectGraceMs: 0,
    ...overrides,
  });
  await relay.ready;
  return relay;
}

async function connect(relay) {
  const socket = new WebSocket(`ws://127.0.0.1:${relay.port}`);
  const queue = [];
  const waiters = [];
  socket.on('message', (data) => {
    const message = JSON.parse(data.toString());
    const index = waiters.findIndex((waiter) => waiter.predicate(message));
    if (index >= 0) {
      const [waiter] = waiters.splice(index, 1);
      clearTimeout(waiter.timer);
      waiter.resolve(message);
    } else {
      queue.push(message);
    }
  });
  await once(socket, 'open');
  return {
    ws: socket,
    send(message) {
      socket.send(JSON.stringify({ v: 1, ...message }));
    },
    raw(data) {
      socket.send(data);
    },
    next(predicate = () => true, timeout = 2000) {
      const index = queue.findIndex(predicate);
      if (index >= 0) return Promise.resolve(queue.splice(index, 1)[0]);
      return new Promise((resolve, reject) => {
        const waiter = { predicate, resolve };
        waiter.timer = setTimeout(() => {
          const position = waiters.indexOf(waiter);
          if (position >= 0) waiters.splice(position, 1);
          reject(new Error('等待转发消息超时'));
        }, timeout);
        waiters.push(waiter);
      });
    },
    close() {
      socket.close();
      return once(socket, 'close');
    },
  };
}

async function openRoom() {
  const relay = await startRelay();
  const white = await connect(relay);
  const black = await connect(relay);
  white.send({ type: 'create' });
  const created = await white.next((message) => message.type === 'created');
  black.send({ type: 'join', room: created.room });
  const joined = await black.next((message) => message.type === 'joined');
  await white.next((message) => message.type === 'start');
  await black.next((message) => message.type === 'start');
  return { relay, white, black, room: created.room, whiteColor: created.color, blackColor: joined.color };
}

test('创建房间后另一方加入，双方收到开始消息', async () => {
  const relay = await startRelay();
  const white = await connect(relay);
  const black = await connect(relay);
  try {
    white.send({ type: 'create' });
    const created = await white.next((message) => message.type === 'created');
    assert.match(created.room, /^[A-HJ-NP-Z2-9]{6}$/);
    assert.equal(created.color, 'w');

    black.send({ type: 'join', room: created.room.toLowerCase() });
    const joined = await black.next((message) => message.type === 'joined');
    assert.equal(joined.room, created.room);
    assert.equal(joined.color, 'b');
    assert.equal((await white.next((message) => message.type === 'start')).type, 'start');
    assert.equal((await black.next((message) => message.type === 'start')).type, 'start');
  } finally {
    await white.close();
    await black.close();
    await relay.close();
  }
});

test('错误房间码、满员、非法消息和未知类型返回明确错误', async () => {
  const { relay, white, black, room } = await openRoom();
  const third = await connect(relay);
  const late = await connect(relay);
  try {
    late.send({ type: 'join', room: 'ZZZZZZ' });
    assert.equal((await late.next((message) => message.type === 'error')).code, 'room-not-found');

    third.send({ type: 'join', room });
    assert.equal((await third.next((message) => message.type === 'error')).code, 'room-full');

    white.raw('{broken');
    assert.equal((await white.next((message) => message.type === 'error')).code, 'invalid-json');
    white.send({ type: 'wat' });
    assert.equal((await white.next((message) => message.type === 'error')).code, 'unknown-type');
    white.send({ type: 'move', ply: 0, move: { from: 'e2', to: 'e4' } });
    assert.equal((await black.next((message) => message.type === 'move')).by, 'w');
  } finally {
    await third.close();
    await late.close();
    await white.close();
    await black.close();
    await relay.close();
  }
});

test('走子按步数和颜色校验，只转发给对手', async () => {
  const { relay, white, black } = await openRoom();
  try {
    black.send({ type: 'move', ply: 0, move: { from: 'e7', to: 'e5' } });
    assert.equal((await black.next((message) => message.type === 'error')).code, 'not-your-turn');

    white.send({ type: 'move', ply: 0, move: { from: 'e2', to: 'e4' } });
    const forward = await black.next((message) => message.type === 'move');
    assert.deepEqual(forward, { v: 1, type: 'move', ply: 0, by: 'w', move: { from: 'e2', to: 'e4' } });

    black.send({ type: 'move', ply: 0, move: { from: 'e7', to: 'e5' } });
    assert.equal((await black.next((message) => message.type === 'error')).code, 'bad-ply');

    black.send({ type: 'move', ply: 1, move: { from: 'e7', to: 'e5' } });
    const reply = await white.next((message) => message.type === 'move');
    assert.deepEqual(reply.move, { from: 'e7', to: 'e5' });
    assert.equal(reply.by, 'b');
    assert.equal(reply.ply, 1);

    white.send({ type: 'move', ply: 2, move: { from: 'e4', to: 'e5', promotion: 'x' } });
    assert.equal((await white.next((message) => message.type === 'error')).code, 'invalid-move');
  } finally {
    await white.close();
    await black.close();
    await relay.close();
  }
});

test('只有白方能发送完整状态，同步请求只到达白方', async () => {
  const { relay, white, black } = await openRoom();
  try {
    black.send({ type: 'sync-request' });
    assert.equal((await white.next((message) => message.type === 'sync-request')).type, 'sync-request');

    black.send({ type: 'state', moves: [] });
    assert.equal((await black.next((message) => message.type === 'error')).code, 'not-authority');

    white.send({
      type: 'state',
      moves: [
        { from: 'e2', to: 'e4' },
        { from: 'e7', to: 'e5' },
      ],
    });
    const state = await black.next((message) => message.type === 'state');
    assert.deepEqual(state.moves, [
      { from: 'e2', to: 'e4' },
      { from: 'e7', to: 'e5' },
    ]);

    white.send({ type: 'move', ply: 2, move: { from: 'g1', to: 'f3' } });
    const forward = await black.next((message) => message.type === 'move');
    assert.equal(forward.ply, 2);

    white.send({ type: 'state', moves: [{ from: 'e2', to: 'e9' }] });
    assert.equal((await white.next((message) => message.type === 'error')).code, 'invalid-state');
  } finally {
    await white.close();
    await black.close();
    await relay.close();
  }
});

test('重新开始必须由对方明确同意，拒绝时保留原局', async () => {
  const { relay, white, black } = await openRoom();
  try {
    white.send({ type: 'restart-answer', accepted: true });
    assert.equal((await white.next((message) => message.type === 'error')).code, 'no-restart-request');

    white.send({ type: 'restart-request' });
    assert.equal((await black.next((message) => message.type === 'restart-request')).type, 'restart-request');
    black.send({ type: 'restart-answer', accepted: false });
    const declined = await white.next((message) => message.type === 'restart');
    assert.equal(declined.accepted, false);

    white.send({ type: 'restart-request' });
    await black.next((message) => message.type === 'restart-request');
    black.send({ type: 'restart-answer', accepted: true });
    assert.equal((await white.next((message) => message.type === 'restart')).accepted, true);
    assert.equal((await black.next((message) => message.type === 'restart')).accepted, true);

    white.send({ type: 'move', ply: 0, move: { from: 'd2', to: 'd4' } });
    assert.equal((await black.next((message) => message.type === 'move')).ply, 0);
  } finally {
    await white.close();
    await black.close();
    await relay.close();
  }
});

test('认输和申请和棋通知双方，断线通知对手并清理房间', async () => {
  const first = await openRoom();
  try {
    first.white.send({ type: 'resign' });
    assert.deepEqual(await first.black.next((message) => message.type === 'resign'), {
      v: 1,
      type: 'resign',
      by: 'w',
    });
    first.black.send({ type: 'draw' });
    assert.equal((await first.white.next((message) => message.type === 'draw')).by, 'b');
    assert.equal(first.relay.rooms.size, 1);

    await first.black.close();
    assert.equal((await first.white.next((message) => message.type === 'peer-offline')).type, 'peer-offline');
    assert.equal(first.relay.rooms.size, 0);
  } finally {
    await first.white.close();
    await first.relay.close();
  }
});

test('超大消息会关闭连接，但服务继续处理其他房间', async () => {
  const relay = await startRelay();
  const noisy = await connect(relay);
  const closed = once(noisy.ws, 'close');
  try {
    noisy.raw('x'.repeat(20 * 1024));
    await closed;
    const white = await connect(relay);
    white.send({ type: 'create' });
    assert.equal((await white.next((message) => message.type === 'created')).color, 'w');
    await white.close();
  } finally {
    await relay.close();
  }
});

test('HTTP 健康检查接口返回 200 JSON，未知路径返回 404', async () => {
  const relay = await startRelay();
  try {
    const okRes = await fetch(`http://127.0.0.1:${relay.port}/health`);
    assert.equal(okRes.status, 200);
    assert.deepEqual(await okRes.json(), { ok: true, service: 'chess-kids-relay', protocol: 1 });

    const rootRes = await fetch(`http://127.0.0.1:${relay.port}/`);
    assert.equal(rootRes.status, 200);

    const missRes = await fetch(`http://127.0.0.1:${relay.port}/missing`);
    assert.equal(missRes.status, 404);
  } finally {
    await relay.close();
  }
});

test('断线宽限期内：等待房主切后台重连后照常开局，对局中断线可凭令牌恢复，超时则清房', async () => {
  const relay = await startRelay({ reconnectGraceMs: 500 });
  let white1;
  let white2;
  let black1;
  let black2;
  let intruder;
  try {
    white1 = await connect(relay);
    white1.send({ type: 'create' });
    const created = await white1.next((m) => m.type === 'created');
    assert.equal(typeof created.token, 'string');
    assert.ok(created.token.length >= 16);

    // Host temporarily disconnects while sharing room code on mobile.
    await white1.close();
    assert.equal(relay.rooms.size, 1);

    // Opponent joins during host's grace window and waits for host to return.
    black1 = await connect(relay);
    black1.send({ type: 'join', room: created.room });
    const joined = await black1.next((m) => m.type === 'joined');
    assert.equal(typeof joined.token, 'string');
    assert.equal((await black1.next((m) => m.type === 'peer-reconnecting')).type, 'peer-reconnecting');

    // Wrong token is rejected and cannot steal seat.
    intruder = await connect(relay);
    intruder.send({ type: 'reconnect', room: created.room, token: 'wrong-token' });
    assert.equal((await intruder.next((m) => m.type === 'error')).code, 'invalid-token');

    // Host reconnects with valid token -> both receive start!
    white2 = await connect(relay);
    white2.send({ type: 'reconnect', room: created.room, token: created.token });
    const reconnectedW = await white2.next((m) => m.type === 'reconnected');
    assert.equal(reconnectedW.color, 'w');
    assert.equal(reconnectedW.started, false);
    assert.equal(reconnectedW.peerConnected, true);
    assert.equal((await white2.next((m) => m.type === 'start')).type, 'start');
    assert.equal((await black1.next((m) => m.type === 'start')).type, 'start');

    // Play 1 move, then Black drops mid-game and reconnects within grace.
    white2.send({ type: 'move', ply: 0, move: { from: 'e2', to: 'e4' } });
    assert.equal((await black1.next((m) => m.type === 'move')).ply, 0);

    await black1.close();
    assert.equal((await white2.next((m) => m.type === 'peer-reconnecting')).type, 'peer-reconnecting');

    black2 = await connect(relay);
    black2.send({ type: 'reconnect', room: created.room, token: joined.token });
    const reconnectedB = await black2.next((m) => m.type === 'reconnected');
    assert.equal(reconnectedB.started, true);
    assert.equal(reconnectedB.ply, 1);
    assert.deepEqual(reconnectedB.lastMove, { ply: 0, by: 'w', move: { from: 'e2', to: 'e4' } });
    assert.equal((await white2.next((m) => m.type === 'peer-reconnected')).type, 'peer-reconnected');

    // Explicit leave bypasses grace period and immediately notifies opponent & deletes room.
    black2.send({ type: 'leave' });
    assert.equal((await white2.next((m) => m.type === 'peer-offline')).type, 'peer-offline');
    assert.equal(relay.rooms.size, 0);
  } finally {
    await Promise.all([white2, black2, intruder].filter(Boolean).map((c) => c.close().catch(() => {})));
    await relay.close();
  }
});

test('断线宽限期满后通知对手 peer-offline 并清理房间', async () => {
  const relay = await startRelay({ reconnectGraceMs: 80 });
  const white = await connect(relay);
  const black = await connect(relay);
  try {
    white.send({ type: 'create' });
    const created = await white.next((m) => m.type === 'created');
    black.send({ type: 'join', room: created.room });
    await black.next((m) => m.type === 'start');
    await white.next((m) => m.type === 'start');

    await black.close();
    assert.equal((await white.next((m) => m.type === 'peer-reconnecting')).type, 'peer-reconnecting');
    assert.equal((await white.next((m) => m.type === 'peer-offline')).type, 'peer-offline');
    assert.equal(relay.rooms.size, 0);
  } finally {
    await white.close().catch(() => {});
    await relay.close();
  }
});

test('换边重开、同时请求自动同意、协商和棋与单步悔棋协议', async () => {
  const { relay, white, black } = await openRoom();
  try {
    // Undo requires having just moved
    black.send({ type: 'undo-request', ply: 0 });
    assert.equal((await black.next((m) => m.type === 'error')).code, 'cannot-undo');

    white.send({ type: 'move', ply: 0, move: { from: 'e2', to: 'e4' } });
    await black.next((m) => m.type === 'move');

    // Black cannot undo White's move
    black.send({ type: 'undo-request', ply: 1 });
    assert.equal((await black.next((m) => m.type === 'error')).code, 'cannot-undo');

    // White requests undo, Black accepts -> ply returns to 0
    white.send({ type: 'undo-request', ply: 1 });
    assert.equal((await black.next((m) => m.type === 'undo-request')).ply, 1);
    black.send({ type: 'undo-answer', accepted: true });
    assert.equal((await white.next((m) => m.type === 'undo')).accepted, true);
    assert.equal((await black.next((m) => m.type === 'undo')).ply, 0);

    // White can play ply 0 again
    white.send({ type: 'move', ply: 0, move: { from: 'd2', to: 'd4' } });
    assert.equal((await black.next((m) => m.type === 'move')).move.from, 'd2');

    // Mutual draw offer: declined then accepted
    white.send({ type: 'draw-offer' });
    assert.equal((await black.next((m) => m.type === 'draw-offer')).by, 'w');
    black.send({ type: 'draw-answer', accepted: false });
    assert.equal((await white.next((m) => m.type === 'draw-declined')).by, 'b');

    black.send({ type: 'draw-offer' });
    assert.equal((await white.next((m) => m.type === 'draw-offer')).by, 'b');
    white.send({ type: 'draw-answer', accepted: true });
    assert.equal((await white.next((m) => m.type === 'draw-agreed')).type, 'draw-agreed');
    assert.equal((await black.next((m) => m.type === 'draw-agreed')).type, 'draw-agreed');

    // Swap-color rematch: White asks swap, Black also asks restart concurrently -> auto-accept & swap!
    white.send({ type: 'restart-request', swapColors: true });
    const req = await black.next((m) => m.type === 'restart-request');
    assert.equal(req.swapColors, true);
    black.send({ type: 'restart-request' });
    const rOldWhite = await white.next((m) => m.type === 'restart');
    const rOldBlack = await black.next((m) => m.type === 'restart');
    assert.equal(rOldWhite.accepted, true);
    assert.equal(rOldWhite.swapped, true);
    assert.equal(rOldWhite.color, 'b');
    assert.equal(rOldBlack.color, 'w');

    // Former Black (now White) moves first at ply 0
    black.send({ type: 'move', ply: 0, move: { from: 'c2', to: 'c4' } });
    const forwarded = await white.next((m) => m.type === 'move');
    assert.equal(forwarded.by, 'w');
    assert.equal(forwarded.ply, 0);
  } finally {
    await white.close();
    await black.close();
    await relay.close();
  }
});
