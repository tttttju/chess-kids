// Minimal WebSocket relay for casual two-player matches. It creates rooms, checks
// whose turn it is and whether plies are continuous, then forwards messages. It never
// validates chess positions and never stores games, accounts or personal data.
import { WebSocketServer, WebSocket } from 'ws';
import { pathToFileURL } from 'node:url';

const PROTOCOL = 1;
const CODE_LENGTH = 6;
const CODE_CHARS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const MAX_MESSAGE_BYTES = 16 * 1024;
const MAX_MOVES = 300;
const DEFAULT_TTL_MS = 2 * 60 * 60 * 1000;
const DEFAULT_PING_MS = 30 * 1000;
const SQUARE = /^[a-h][1-8]$/;
const PROMOTION = /^[qrbn]$/;

const validMove = (move) =>
  Boolean(move) &&
  SQUARE.test(move.from) &&
  SQUARE.test(move.to) &&
  (move.promotion === undefined || PROMOTION.test(move.promotion));

const normalMove = (move) => ({
  from: move.from,
  to: move.to,
  ...(move.promotion ? { promotion: move.promotion } : {}),
});

function randomCode(random) {
  let code = '';
  for (let index = 0; index < CODE_LENGTH; index++) {
    code += CODE_CHARS[Math.floor(random() * CODE_CHARS.length)];
  }
  return code;
}

export function createRelayServer(options = {}) {
  const {
    port = 8080,
    host = '0.0.0.0',
    log = console,
    random = Math.random,
    roomTtlMs = DEFAULT_TTL_MS,
    pingIntervalMs = DEFAULT_PING_MS,
  } = options;
  const wss = new WebSocketServer({ port, host, maxPayload: MAX_MESSAGE_BYTES });
  const rooms = new Map();
  let closed = false;

  const ready = new Promise((resolve, reject) => {
    wss.once('listening', resolve);
    wss.once('error', reject);
  });

  const send = (socket, message) => {
    if (!socket || socket.readyState !== WebSocket.OPEN) return false;
    try {
      socket.send(JSON.stringify({ v: PROTOCOL, ...message }));
      return true;
    } catch {
      return false;
    }
  };
  const sendError = (socket, code) => send(socket, { type: 'error', code });
  const peerOf = (room, socket) => (room.white === socket ? room.black : room.white);
  const roomFor = (socket) => (socket.roomCode ? rooms.get(socket.roomCode) : null);

  function clearSocket(socket) {
    socket.roomCode = null;
    socket.color = null;
  }

  function detach(socket) {
    const room = roomFor(socket);
    if (!room) return;
    const other = peerOf(room, socket);
    rooms.delete(room.code);
    if (other) {
      send(other, { type: 'peer-offline' });
      clearSocket(other);
    }
    clearSocket(socket);
    log.info?.(`room ${room.code} closed`);
  }

  function createRoom(socket) {
    if (socket.roomCode) return sendError(socket, 'already-in-room');
    let code = randomCode(random);
    while (rooms.has(code)) code = randomCode(random);
    const room = { code, createdAt: Date.now(), ply: 0, white: socket, black: null, restartFrom: null };
    rooms.set(code, room);
    socket.roomCode = code;
    socket.color = 'w';
    send(socket, { type: 'created', room: code, color: 'w' });
    log.info?.(`room ${code} created`);
  }

  function joinRoom(socket, rawCode) {
    if (socket.roomCode) return sendError(socket, 'already-in-room');
    const code = typeof rawCode === 'string' ? rawCode.toUpperCase() : '';
    const room = rooms.get(code);
    if (!room) return sendError(socket, 'room-not-found');
    if (room.black) return sendError(socket, 'room-full');
    room.black = socket;
    socket.roomCode = code;
    socket.color = 'b';
    send(socket, { type: 'joined', room: code, color: 'b' });
    send(room.white, { type: 'start' });
    send(socket, { type: 'start' });
    log.info?.(`room ${code} started`);
  }

  function forwardMove(socket, message) {
    const room = roomFor(socket);
    if (!room || !room.black) return sendError(socket, 'not-in-room');
    if (!Number.isInteger(message.ply) || !validMove(message.move)) return sendError(socket, 'invalid-move');
    const turn = room.ply % 2 === 0 ? 'w' : 'b';
    if (socket.color !== turn) return sendError(socket, 'not-your-turn');
    if (message.ply !== room.ply) return sendError(socket, 'bad-ply');
    room.ply++;
    send(peerOf(room, socket), { type: 'move', ply: message.ply, by: socket.color, move: normalMove(message.move) });
  }

  function forwardSync(socket) {
    const room = roomFor(socket);
    if (!room || !room.black) return sendError(socket, 'not-in-room');
    if (room.white && room.white !== socket) send(room.white, { type: 'sync-request' });
  }

  function acceptState(socket, message) {
    const room = roomFor(socket);
    if (!room || !room.black) return sendError(socket, 'not-in-room');
    if (socket.color !== 'w') return sendError(socket, 'not-authority');
    if (!Array.isArray(message.moves) || message.moves.length > MAX_MOVES || !message.moves.every(validMove)) {
      return sendError(socket, 'invalid-state');
    }
    const moves = message.moves.map(normalMove);
    room.ply = moves.length;
    send(room.black, { type: 'state', moves });
  }

  function requestRestart(socket) {
    const room = roomFor(socket);
    if (!room || !room.black) return sendError(socket, 'not-in-room');
    room.restartFrom = socket.color;
    send(peerOf(room, socket), { type: 'restart-request' });
  }

  function answerRestart(socket, message) {
    const room = roomFor(socket);
    if (!room || !room.black) return sendError(socket, 'not-in-room');
    if (!room.restartFrom || room.restartFrom === socket.color) return sendError(socket, 'no-restart-request');
    if (typeof message.accepted !== 'boolean') return sendError(socket, 'invalid-message');
    const requester = room.restartFrom === 'w' ? room.white : room.black;
    room.restartFrom = null;
    if (message.accepted) {
      room.ply = 0;
      send(room.white, { type: 'restart', accepted: true, by: socket.color });
      send(room.black, { type: 'restart', accepted: true, by: socket.color });
    } else {
      send(requester, { type: 'restart', accepted: false, by: socket.color });
    }
  }

  function notifyBoth(socket, type) {
    const room = roomFor(socket);
    if (!room || !room.black) return sendError(socket, 'not-in-room');
    send(room.white, { type, by: socket.color });
    send(room.black, { type, by: socket.color });
  }

  function handle(socket, raw) {
    let message;
    try {
      message = JSON.parse(raw.toString());
    } catch {
      return sendError(socket, 'invalid-json');
    }
    if (!message || message.v !== PROTOCOL || typeof message.type !== 'string') {
      return sendError(socket, 'invalid-message');
    }
    switch (message.type) {
      case 'create':
        return createRoom(socket);
      case 'join':
        return joinRoom(socket, message.room);
      case 'move':
        return forwardMove(socket, message);
      case 'sync-request':
        return forwardSync(socket);
      case 'state':
        return acceptState(socket, message);
      case 'restart-request':
        return requestRestart(socket);
      case 'restart-answer':
        return answerRestart(socket, message);
      case 'resign':
      case 'draw':
        return notifyBoth(socket, message.type);
      case 'leave':
        return socket.close();
      default:
        return sendError(socket, 'unknown-type');
    }
  }

  wss.on('connection', (socket) => {
    socket.isAlive = true;
    socket.roomCode = null;
    socket.color = null;
    socket.on('pong', () => {
      socket.isAlive = true;
    });
    socket.on('message', (raw) => handle(socket, raw));
    socket.on('close', () => detach(socket));
    socket.on('error', (error) => log.error?.(`socket error: ${error.message}`));
  });

  const pingTimer =
    pingIntervalMs > 0
      ? setInterval(() => {
          for (const socket of wss.clients) {
            if (socket.isAlive === false) {
              socket.terminate();
              continue;
            }
            socket.isAlive = false;
            socket.ping();
          }
        }, pingIntervalMs)
      : null;
  pingTimer?.unref?.();

  const ttlTimer =
    roomTtlMs > 0
      ? setInterval(
          () => {
            const now = Date.now();
            for (const room of rooms.values()) {
              if (now - room.createdAt < roomTtlMs) continue;
              for (const socket of [room.white, room.black].filter(Boolean)) {
                sendError(socket, 'room-expired');
                socket.close();
              }
              rooms.delete(room.code);
            }
          },
          Math.min(roomTtlMs, 60 * 1000),
        )
      : null;
  ttlTimer?.unref?.();

  return {
    server: wss,
    rooms,
    ready,
    get port() {
      return wss.address()?.port ?? port;
    },
    async close() {
      if (closed) return;
      closed = true;
      if (pingTimer) clearInterval(pingTimer);
      if (ttlTimer) clearInterval(ttlTimer);
      for (const socket of wss.clients) socket.terminate();
      await new Promise((resolve) => wss.close(resolve));
    },
  };
}

const isMain = process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href;
if (isMain) {
  const relay = createRelayServer({
    port: Number(process.env.PORT || 8080),
    host: process.env.HOST || '0.0.0.0',
  });
  relay.ready
    .then(() => console.log(`在线比赛转发服务：ws://${process.env.HOST || '0.0.0.0'}:${relay.port}`))
    .catch((error) => {
      console.error(error.message);
      process.exit(1);
    });
  const stop = () => relay.close().then(() => process.exit(0));
  process.on('SIGINT', stop);
  process.on('SIGTERM', stop);
}
