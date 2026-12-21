import { test } from 'node:test';
import assert from 'node:assert/strict';
import { OnlineConnection, normalizeRelayUrl, needsSecureRelay, DEFAULT_RELAY_URL } from '../src/online.js';

class FakeSocket {
  constructor(url) {
    this.url = url;
    this.readyState = 0;
    this.sent = [];
  }
  open() {
    this.readyState = 1;
    this.onopen?.();
  }
  close() {
    this.readyState = 3;
    this.onclose?.({});
  }
  send(data) {
    this.sent.push(JSON.parse(data));
  }
  message(value) {
    this.onmessage?.({ data: JSON.stringify(value) });
  }
}

test('转发地址只接受 ws/wss，并去掉末尾斜杠', () => {
  assert.equal(normalizeRelayUrl('ws://localhost:8080/'), 'ws://localhost:8080');
  assert.equal(normalizeRelayUrl('wss://example.test/relay'), 'wss://example.test/relay');
  assert.equal(normalizeRelayUrl('http://localhost:8080'), null);
  assert.equal(normalizeRelayUrl(''), null);
  assert.equal(normalizeRelayUrl('ws://'), null);
  assert.equal(DEFAULT_RELAY_URL, 'ws://localhost:8080');
});

test('连接封装添加协议版本、解析消息并关闭', async () => {
  const connection = new OnlineConnection('ws://relay.test', { WebSocketImpl: FakeSocket });
  const opened = connection.open();
  const socket = connection.socket;
  socket.open();
  await opened;
  assert.equal(connection.connected, true);

  assert.equal(connection.send({ type: 'create' }), true);
  assert.deepEqual(socket.sent, [{ v: 1, type: 'create' }]);

  const received = [];
  const errors = [];
  connection.onMessage = (message) => received.push(message);
  connection.onError = (error) => errors.push(error.message);
  socket.message({ v: 1, type: 'created', room: 'ABC234', color: 'w' });
  socket.message({ v: 2, type: 'created' });
  assert.equal(received.length, 1);
  assert.equal(errors.length, 1);

  let closed = false;
  connection.onClose = () => {
    closed = true;
  };
  connection.close();
  assert.equal(closed, true);
  assert.equal(connection.connected, false);
});

test('HTTPS 页面拒绝 ws:// 转发地址并提示需要 wss://', () => {
  assert.equal(needsSecureRelay('https:', 'ws://localhost:8080'), true);
  assert.equal(needsSecureRelay('https:', 'ws://relay.example.com'), true);
  assert.equal(needsSecureRelay('https:', ''), true);
  assert.equal(needsSecureRelay('https:', 'wss://relay.example.com'), false);
  assert.equal(needsSecureRelay('http:', 'ws://localhost:8080'), false);
  assert.equal(needsSecureRelay('http:', 'wss://relay.example.com'), false);
});

test('打开失败会拒绝，发送时未连接返回 false', async () => {
  const connection = new OnlineConnection('ws://relay.test', { WebSocketImpl: FakeSocket });
  assert.equal(connection.send({ type: 'create' }), false);
  const opened = connection.open();
  connection.socket.onerror({ error: new Error('boom') });
  await assert.rejects(opened, /boom/);
});
