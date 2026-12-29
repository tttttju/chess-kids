import { test } from 'node:test';
import assert from 'node:assert/strict';
import { OnlineMatch } from '../src/match.js';

class FakeConnection {
  constructor() {
    this.sent = [];
    this.closed = false;
  }
  send(message) {
    this.sent.push({ v: 1, ...message });
    return true;
  }
  close() {
    this.closed = true;
  }
}

const makeMatch = (color = 'w') => {
  const connection = new FakeConnection();
  const match = new OnlineMatch({ connection, color, room: 'ABC234' });
  match.start();
  return { match, connection };
};

const message = (fields) => ({ v: 1, ...fields });

const REPETITION = [
  { from: 'g1', to: 'f3' },
  { from: 'g8', to: 'f6' },
  { from: 'f3', to: 'g1' },
  { from: 'f6', to: 'g8' },
  { from: 'g1', to: 'f3' },
  { from: 'g8', to: 'f6' },
  { from: 'f3', to: 'g1' },
  { from: 'f6', to: 'g8' },
];

test('白方走一步后发送步数与走法，非本方回合不能落子', () => {
  const { match, connection } = makeMatch('w');
  assert.equal(match.tap('e2').status, 'select');
  assert.equal(match.tap('e5').status, 'illegal');
  assert.equal(connection.sent.length, 0);
  assert.equal(match.tap('e4').status, 'moved');
  assert.equal(match.board.pieceAt('e4').type, 'p');
  assert.deepEqual(connection.sent, [{ v: 1, type: 'move', ply: 0, move: { from: 'e2', to: 'e4' } }]);

  const black = makeMatch('b').match;
  assert.equal(black.tap('e7').status, 'wait');
  assert.match(black.feedback, /还没轮到/);
});

test('收到对方走法后两端局面一致，过期步数请求同步', () => {
  const { match, connection } = makeMatch('b');
  match.receive(message({ type: 'move', ply: 0, by: 'w', move: { from: 'e2', to: 'e4' } }));
  assert.equal(match.board.pieceAt('e4').type, 'p');
  assert.equal(match.moves.length, 1);
  assert.equal(match.playerTurn, true);

  match.receive(message({ type: 'move', ply: 0, by: 'w', move: { from: 'd2', to: 'd4' } }));
  assert.equal(match.board.pieceAt('d4'), null);
  assert.deepEqual(connection.sent.at(-1), { v: 1, type: 'sync-request' });
});

test('黑方从完整状态逐步重放；非法状态整体拒绝并保留原局面', () => {
  const { match } = makeMatch('b');
  match.receive(
    message({
      type: 'state',
      moves: [
        { from: 'e2', to: 'e4' },
        { from: 'e7', to: 'e5' },
      ],
    }),
  );
  assert.equal(match.moves.length, 2);
  assert.equal(match.board.pieceAt('e5').type, 'p');

  match.receive(
    message({
      type: 'state',
      moves: [
        { from: 'e2', to: 'e4' },
        { from: 'e2', to: 'e4' },
      ],
    }),
  );
  assert.equal(match.status, 'offline');
  assert.match(match.feedback, /同步失败/);
  assert.equal(match.moves.length, 2);
  assert.equal(match.board.pieceAt('e5').type, 'p');
});

test('白方作为权威来源响应同步请求，黑方收到状态', () => {
  const { match, connection } = makeMatch('w');
  match.tap('e2');
  match.tap('e4');
  connection.sent.length = 0;
  match.receive(message({ type: 'sync-request' }));
  assert.deepEqual(connection.sent, [{ v: 1, type: 'state', moves: [{ from: 'e2', to: 'e4' }] }]);
});

test('重新开始必须双方同意；拒绝时保留原局', () => {
  const white = makeMatch('w');
  const black = makeMatch('b');
  white.match.tap('d2');
  white.match.tap('d4');
  black.match.receive(message({ type: 'move', ply: 0, by: 'w', move: { from: 'd2', to: 'd4' } }));
  white.match.requestRestart();
  assert.equal(white.connection.sent.at(-1).type, 'restart-request');
  black.match.receive(message({ type: 'restart-request' }));
  assert.equal(black.match.incomingRestart, true);
  black.match.answerRestart(false);
  assert.deepEqual(black.connection.sent.at(-1), { v: 1, type: 'restart-answer', accepted: false });
  white.match.receive(message({ type: 'restart', accepted: false, by: 'b' }));
  assert.match(white.match.feedback, /不同意/);
  assert.equal(white.match.moves.length, 1);

  white.match.requestRestart();
  black.match.receive(message({ type: 'restart-request' }));
  black.match.answerRestart(true);
  white.match.receive(message({ type: 'restart', accepted: true, by: 'b' }));
  black.match.receive(message({ type: 'restart', accepted: true, by: 'b' }));
  assert.equal(white.match.moves.length, 0);
  assert.equal(black.match.moves.length, 0);
  assert.equal(black.match.status, 'playing');
});

test('认输与申请和棋在双方视角下结果一致', () => {
  const white = makeMatch('w');
  const black = makeMatch('b');
  assert.equal(white.match.resign(), true);
  assert.equal(white.match.result.reason, 'resign');
  assert.equal(white.match.result.winner, 'b');
  assert.match(white.match.resultText, /你认输/);
  black.match.receive(message({ type: 'resign', by: 'w' }));
  assert.equal(black.match.result.winner, 'b');
  assert.match(black.match.resultText, /对方认输/);

  const claiming = makeMatch('b');
  claiming.match.receive(message({ type: 'state', moves: [...REPETITION, { from: 'g1', to: 'f3' }] }));
  assert.equal(claiming.match.claimable, true);
  assert.equal(claiming.match.claimDraw(), true);
  assert.equal(claiming.match.result.reason, 'claim');
  assert.deepEqual(claiming.connection.sent.at(-1), { v: 1, type: 'draw' });

  const answering = makeMatch('b');
  answering.match.receive(message({ type: 'state', moves: [...REPETITION, { from: 'g1', to: 'f3' }] }));
  answering.match.receive(message({ type: 'draw', by: 'w' }));
  assert.equal(answering.match.result.reason, 'claim');
  assert.equal(answering.match.status, 'ended');
});

test('双方对将死结果一致', () => {
  const black = makeMatch('b');
  black.match.receive(
    message({
      type: 'state',
      moves: [
        { from: 'f2', to: 'f3' },
        { from: 'e7', to: 'e5' },
        { from: 'g2', to: 'g4' },
        { from: 'd8', to: 'h4' },
      ],
    }),
  );
  assert.equal(black.match.status, 'ended');
  assert.deepEqual(black.match.result, { winner: 'b', reason: 'checkmate' });
  assert.match(black.match.resultText, /你将死了对方/);
});

test('断线、错误码和关闭连接都会停止落子', () => {
  const { match } = makeMatch('b');
  match.receive(message({ type: 'peer-offline' }));
  assert.equal(match.status, 'offline');
  assert.match(match.feedback, /对方已离开/);
  assert.equal(match.tap('e7').status, 'offline');

  const errored = makeMatch('b');
  errored.match.receive(message({ type: 'error', code: 'room-not-found' }));
  assert.match(errored.match.feedback, /没有找到/);
  errored.match.receive(message({ type: 'error', code: 'bad-ply' }));
  assert.deepEqual(errored.connection.sent.at(-1), { v: 1, type: 'sync-request' });

  const closed = makeMatch('w');
  closed.match.close();
  assert.equal(closed.connection.closed, true);
  assert.equal(closed.match.status, 'offline');
});

test('对方申请和棋时按局面验证，不受本地回合限制', () => {
  // 白方申请时轮到白方，黑方接收端自己的 claimable 必须为 false，但仍应结束。
  const black = makeMatch('b');
  black.match.receive(message({ type: 'state', moves: REPETITION }));
  assert.equal(black.match.game.turn, 'w');
  assert.equal(black.match.claimable, false);
  black.match.receive(message({ type: 'draw', by: 'w' }));
  assert.equal(black.match.status, 'ended');
  assert.equal(black.match.result.reason, 'claim');

  // 黑方申请时轮到黑方，白方接收端同样直接结束。
  const white = makeMatch('w');
  for (const [index, move] of REPETITION.entries()) {
    if (index % 2 === 0) {
      white.match.tap(move.from);
      white.match.tap(move.to);
    } else {
      white.match.receive(message({ type: 'move', ply: index, by: 'b', move }));
    }
  }
  white.match.tap('g1');
  white.match.tap('f3');
  assert.equal(white.match.game.turn, 'b');
  assert.equal(white.match.claimable, false);
  white.match.receive(message({ type: 'draw', by: 'b' }));
  assert.equal(white.match.status, 'ended');
  assert.equal(white.match.result.reason, 'claim');
});

test('和棋状态不一致时先同步，收到正确局面后完成和棋', () => {
  const black = makeMatch('b');
  black.match.receive(message({ type: 'draw', by: 'w' }));
  assert.equal(black.match.pendingDraw, true);
  assert.equal(black.connection.sent.at(-1).type, 'sync-request');
  black.match.receive(message({ type: 'state', moves: REPETITION }));
  assert.equal(black.match.game.turn, 'w');
  assert.equal(black.match.status, 'ended');
  assert.equal(black.match.result.reason, 'claim');
});

test('发送失败会撤销本地走子并停止对局，不与对手产生分歧', () => {
  const connection = new FakeConnection();
  connection.send = () => false;
  const match = new OnlineMatch({ connection, color: 'w' });
  match.start();
  match.tap('e2');
  assert.equal(match.tap('e4').status, 'offline');
  assert.equal(match.board.pieceAt('e4'), null);
  assert.equal(match.moves.length, 0);
  assert.equal(match.game.turn, 'w');
  assert.equal(match.status, 'offline');
});

test('结束后的迟到状态和认输不覆盖结果，也不恢复对局', () => {
  const white = makeMatch('w');
  white.match.resign();
  const result = white.match.result;
  white.match.receive(message({ type: 'state', moves: [{ from: 'e2', to: 'e4' }] }));
  white.match.receive(message({ type: 'start' }));
  assert.equal(white.match.status, 'ended');
  assert.equal(white.match.result, result);
  assert.equal(white.match.moves.length, 0);

  const black = makeMatch('b');
  black.match.receive(
    message({
      type: 'state',
      moves: [
        { from: 'f2', to: 'f3' },
        { from: 'e7', to: 'e5' },
        { from: 'g2', to: 'g4' },
        { from: 'd8', to: 'h4' },
      ],
    }),
  );
  assert.equal(black.match.result.reason, 'checkmate');
  black.match.receive(message({ type: 'resign', by: 'w' }));
  assert.equal(black.match.result.reason, 'checkmate');
  assert.equal(black.match.result.winner, 'b');
});

test('执黑时对手最后一步在等待回应期间保持标出，重开后清空', () => {
  const { match } = makeMatch('b');
  assert.equal(match.lastOpponentMove, null);
  match.receive(message({ type: 'move', ply: 0, by: 'w', move: { from: 'e2', to: 'e4' } }));
  assert.deepEqual(match.lastOpponentMove, { from: 'e2', to: 'e4' });
  match.tap('d7');
  match.tap('d5');
  assert.deepEqual(match.lastOpponentMove, { from: 'e2', to: 'e4' });
  match.receive(message({ type: 'move', ply: 2, by: 'w', move: { from: 'e4', to: 'e5' } }));
  assert.deepEqual(match.lastOpponentMove, { from: 'e4', to: 'e5' });
  match.receive(message({ type: 'restart', accepted: true }));
  assert.equal(match.lastOpponentMove, null);
});

test('执白时按黑方走步取对手最后一步', () => {
  const { match } = makeMatch('w');
  match.tap('e2');
  match.tap('e4');
  assert.equal(match.lastOpponentMove, null);
  match.receive(message({ type: 'move', ply: 1, by: 'b', move: { from: 'e7', to: 'e5' } }));
  assert.deepEqual(match.lastOpponentMove, { from: 'e7', to: 'e5' });
  match.tap('g1');
  match.tap('f3');
  assert.deepEqual(match.lastOpponentMove, { from: 'e7', to: 'e5' });
});

test('同步重建走法列表后仍能取到对手最后一步', () => {
  const { match } = makeMatch('b');
  match.receive(
    message({
      type: 'state',
      moves: [
        { from: 'd2', to: 'd4' },
        { from: 'd7', to: 'd5' },
        { from: 'g1', to: 'f3' },
      ],
    }),
  );
  assert.equal(match.moves.length, 3);
  assert.deepEqual(match.lastOpponentMove, { from: 'g1', to: 'f3' });
});

test('走子后记录音效事实：普通、吃子与将军，双方走子都记录', () => {
  const { match } = makeMatch('w');
  assert.equal(match.lastMoveFacts, null);
  match.tap('e2');
  match.tap('e4');
  assert.deepEqual(match.lastMoveFacts, { captured: false, castle: false, promotion: false, check: false });
  // 对方普通走子也记录事实，供联机页播对方落子声。
  match.receive(message({ type: 'move', ply: 1, by: 'b', move: { from: 'd7', to: 'd5' } }));
  assert.deepEqual(match.lastMoveFacts, { captured: false, castle: false, promotion: false, check: false });
  match.tap('e4');
  match.tap('d5');
  assert.deepEqual(match.lastMoveFacts, { captured: true, castle: false, promotion: false, check: false });
  // 1.e4 d5 2.exd5 Qxd5 3.Bb5+：d7 已空，b5-e8 斜线将军。
  match.receive(message({ type: 'move', ply: 3, by: 'b', move: { from: 'd8', to: 'd5' } }));
  match.tap('f1');
  match.tap('b5');
  assert.deepEqual(match.lastMoveFacts, { captured: false, castle: false, promotion: false, check: true });
});

test('断线重连回调、单步补齐、换边再战、协商和棋、单步悔棋与赛后亮点回顾', () => {
  let disconnectedMatch = null;
  const conn1 = new FakeConnection();
  const white = new OnlineMatch({
    connection: conn1,
    color: 'w',
    room: 'K7M9P2',
    token: 'tok-w',
    onDisconnect: (m) => {
      disconnectedMatch = m;
    },
  });
  white.start();
  white.tap('e2');
  white.tap('e4');
  assert.equal(white.canRequestUndo, true);
  assert.equal(white.requestUndo(), true);
  assert.deepEqual(conn1.sent.at(-1), { v: 1, type: 'undo-request', ply: 1 });
  white.receive(message({ type: 'undo', accepted: true, ply: 0, by: 'b' }));
  assert.equal(white.moves.length, 0);
  assert.equal(white.board.pieceAt('e4'), null);
  assert.equal(white.playerTurn, true);

  // Play e2-e4 then simulate unexpected drop -> onDisconnect fires instead of instant offline
  white.tap('e2');
  white.tap('e4');
  conn1.onClose();
  assert.equal(disconnectedMatch, white);
  assert.equal(white.localReconnecting, true);
  assert.equal(white.status, 'playing');
  assert.equal(white.tap('d2').status, 'wait');

  // Reconnect with a new connection and catch up opponent's single move
  const conn2 = new FakeConnection();
  white.attachReconnected(conn2, {
    color: 'w',
    started: true,
    peerConnected: true,
    ply: 2,
    lastMove: { ply: 1, by: 'b', move: { from: 'e7', to: 'e5' } },
  });
  assert.equal(white.localReconnecting, false);
  assert.equal(white.moves.length, 2);
  assert.equal(white.board.pieceAt('e5')?.type, 'p');

  // Peer reconnecting pauses play until peer-reconnected
  white.receive(message({ type: 'peer-reconnecting', graceMs: 90000 }));
  assert.equal(white.peerReconnecting, true);
  assert.equal(white.playerTurn, false);
  white.receive(message({ type: 'peer-reconnected' }));
  assert.equal(white.peerReconnecting, false);
  assert.equal(white.playerTurn, true);

  // Mutual draw offer & agreement populates end state
  assert.equal(white.offerDraw(), true);
  assert.deepEqual(conn2.sent.at(-1), { v: 1, type: 'draw-offer' });
  white.receive(message({ type: 'draw-agreed', by: 'b' }));
  assert.equal(white.status, 'ended');
  assert.deepEqual(white.result, { winner: null, reason: 'agreed' });

  // Rematch swaps color and resets moves
  assert.equal(white.rematch(), true);
  assert.deepEqual(conn2.sent.at(-1), { v: 1, type: 'restart-request', swapColors: true });
  white.receive(message({ type: 'restart', accepted: true, by: 'b', color: 'b', swapped: true }));
  assert.equal(white.color, 'b');
  assert.equal(white.status, 'playing');
  assert.equal(white.moves.length, 0);

  // Close sends explicit leave before closing socket
  white.close();
  assert.deepEqual(conn2.sent.at(-1), { v: 1, type: 'leave' });
  assert.equal(conn2.closed, true);
});
