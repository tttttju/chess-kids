import { test } from 'node:test';
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { WebSocket } from 'ws';
import { createRelayServer } from '../server/relay.js';

const silent = { info() {}, error() {} };

async function startRelay() {
  const relay = createRelayServer({
    port: 0,
    host: '127.0.0.1',
    log: silent,
    pingIntervalMs: 0,
    roomTtlMs: 0,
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
