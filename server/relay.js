// Minimal WebSocket relay for casual two-player matches. It creates rooms, checks
// whose turn it is and whether plies are continuous, supports short-lived memory-only
// disconnect grace/reconnection and friendly match requests, then forwards messages.
// It never validates chess positions and never persists games, accounts or personal data.
import http from 'node:http';
import { randomBytes } from 'node:crypto';
import { WebSocketServer, WebSocket } from 'ws';
import { pathToFileURL } from 'node:url';

const PROTOCOL = 1;
const CODE_LENGTH = 6;
const CODE_CHARS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const MAX_MESSAGE_BYTES = 16 * 1024;
const MAX_MOVES = 300;
const DEFAULT_TTL_MS = 2 * 60 * 60 * 1000;
const DEFAULT_PING_MS = 30 * 1000;
const DEFAULT_RECONNECT_GRACE_MS = 90 * 1000;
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

const defaultToken = () => randomBytes(16).toString('hex');

export function createRelayServer(options = {}) {
  const {
    port = 8080,
    host = '0.0.0.0',
    log = console,
    random = Math.random,
    tokenGenerator = defaultToken,
    roomTtlMs = DEFAULT_TTL_MS,
    pingIntervalMs = DEFAULT_PING_MS,
    reconnectGraceMs = DEFAULT_RECONNECT_GRACE_MS,
  } = options;

  const httpServer = http.createServer((req, res) => {
    const pathname = (req.url || '/').split('?')[0];
    if ((req.method === 'GET' || req.method === 'HEAD') && (pathname === '/' || pathname === '/health')) {
      res.writeHead(200, { 'content-type': 'application/json; charset=utf-8' });
      if (req.method === 'HEAD') res.end();
      else res.end(JSON.stringify({ ok: true, service: 'chess-kids-relay', protocol: PROTOCOL }));
      return;
    }
    res.writeHead(404, { 'content-type': 'text/plain; charset=utf-8' });
    res.end('Not Found');
  });

  const wss = new WebSocketServer({ server: httpServer, maxPayload: MAX_MESSAGE_BYTES });
  const rooms = new Map();
  let closed = false;

  const ready = new Promise((resolve, reject) => {
    httpServer.once('listening', resolve);
    httpServer.once('error', reject);
  });
  httpServer.listen(port, host);

  const isOpen = (socket) => Boolean(socket && socket.readyState === WebSocket.OPEN);
  const send = (socket, message) => {
    if (!isOpen(socket)) return false;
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
    if (!socket) return;
    socket.roomCode = null;
    socket.color = null;
  }

  function clearGrace(room, color) {
    if (color === 'w' && room.whiteGraceTimer) {
      clearTimeout(room.whiteGraceTimer);
      room.whiteGraceTimer = null;
    }
    if (color === 'b' && room.blackGraceTimer) {
      clearTimeout(room.blackGraceTimer);
      room.blackGraceTimer = null;
    }
  }

  function clearAllGrace(room) {
    clearGrace(room, 'w');
    clearGrace(room, 'b');
  }

  function destroyRoom(room, { notifyOffline = false, notifyError = null } = {}) {
    if (!room) return;
    clearAllGrace(room);
    rooms.delete(room.code);
    for (const socket of [room.white, room.black]) {
      if (!socket) continue;
      if (notifyError) {
        sendError(socket, notifyError);
        try {
          socket.close();
        } catch {
          /* ignore */
        }
      } else if (notifyOffline) {
        send(socket, { type: 'peer-offline' });
      }
      clearSocket(socket);
    }
    room.white = null;
    room.black = null;
    log.info?.(`room ${room.code} closed`);
  }

  function detach(socket) {
    const room = roomFor(socket);
    if (!room) return;
    // Ignore close events from a stale socket that was already replaced by reconnect.
    const isWhite = room.white === socket;
    const isBlack = room.black === socket;
    if (!isWhite && !isBlack) {
      clearSocket(socket);
      return;
    }
    const color = isWhite ? 'w' : 'b';
    const other = isWhite ? room.black : room.white;
    clearSocket(socket);
    if (isWhite) room.white = null;
    else room.black = null;

    if (socket.intentionalLeave || reconnectGraceMs <= 0) {
      destroyRoom(room, { notifyOffline: true });
      return;
    }

    if (isOpen(other)) {
      send(other, { type: 'peer-reconnecting', graceMs: reconnectGraceMs });
    }
    clearGrace(room, color);
    const timer = setTimeout(() => {
      if (rooms.get(room.code) !== room) return;
      if ((color === 'w' && room.white) || (color === 'b' && room.black)) return;
      destroyRoom(room, { notifyOffline: true });
    }, reconnectGraceMs);
    timer.unref?.();
    if (color === 'w') room.whiteGraceTimer = timer;
    else room.blackGraceTimer = timer;
  }

  function createRoom(socket) {
    if (socket.roomCode) return sendError(socket, 'already-in-room');
    let code = randomCode(random);
    while (rooms.has(code)) code = randomCode(random);
    const whiteToken = tokenGenerator();
    const room = {
      code,
      createdAt: Date.now(),
      started: false,
      ply: 0,
      lastMove: null,
      white: socket,
      black: null,
      whiteToken,
      blackToken: null,
      whiteGraceTimer: null,
      blackGraceTimer: null,
      restartFrom: null,
      restartSwap: false,
      drawOfferFrom: null,
      undoFrom: null,
      undoPly: null,
    };
    rooms.set(code, room);
    socket.roomCode = code;
    socket.color = 'w';
    send(socket, { type: 'created', room: code, color: 'w', token: whiteToken });
    log.info?.(`room ${code} created`);
  }

  function joinRoom(socket, rawCode) {
    if (socket.roomCode) return sendError(socket, 'already-in-room');
    const code = typeof rawCode === 'string' ? rawCode.toUpperCase() : '';
    const room = rooms.get(code);
    if (!room) return sendError(socket, 'room-not-found');
    if (room.black || room.blackToken) return sendError(socket, 'room-full');
    const blackToken = tokenGenerator();
    room.black = socket;
    room.blackToken = blackToken;
    socket.roomCode = code;
    socket.color = 'b';
    send(socket, { type: 'joined', room: code, color: 'b', token: blackToken });
    if (isOpen(room.white)) {
      room.started = true;
      send(room.white, { type: 'start' });
      send(socket, { type: 'start' });
      log.info?.(`room ${code} started`);
    } else {
      // Host is temporarily in disconnect grace (e.g. switched apps to share code).
      send(socket, { type: 'peer-reconnecting', graceMs: reconnectGraceMs });
    }
  }

  function reconnectRoom(socket, message) {
    if (socket.roomCode) return sendError(socket, 'already-in-room');
    const code = typeof message.room === 'string' ? message.room.toUpperCase() : '';
    const token = typeof message.token === 'string' ? message.token : '';
    const room = rooms.get(code);
    if (!room) return sendError(socket, 'room-not-found');
    const seat = token && token === room.whiteToken ? 'w' : token && token === room.blackToken ? 'b' : null;
    if (!seat) return sendError(socket, 'invalid-token');

    const oldSocket = seat === 'w' ? room.white : room.black;
    clearGrace(room, seat);
    if (seat === 'w') room.white = socket;
    else room.black = socket;
    socket.roomCode = code;
    socket.color = seat;

    if (oldSocket && oldSocket !== socket) {
      clearSocket(oldSocket);
      try {
        oldSocket.terminate();
      } catch {
        /* already closed */
      }
    }

    const other = peerOf(room, socket);
    const peerConnected = isOpen(other);
    send(socket, {
      type: 'reconnected',
      room: code,
      color: seat,
      started: room.started,
      peerConnected,
      ply: room.ply,
      ...(room.lastMove ? { lastMove: room.lastMove } : {}),
    });

    if (!room.started && isOpen(room.white) && isOpen(room.black)) {
      room.started = true;
      send(room.white, { type: 'start' });
      send(room.black, { type: 'start' });
      log.info?.(`room ${code} started`);
      return;
    }

    if (peerConnected) {
      send(other, { type: 'peer-reconnected' });
    }
    // Re-deliver any pending incoming collaborative request so the reconnecting player sees it.
    if (room.started) {
      if (room.restartFrom && room.restartFrom !== seat) {
        send(socket, { type: 'restart-request', ...(room.restartSwap ? { swapColors: true } : {}) });
      }
      if (room.drawOfferFrom && room.drawOfferFrom !== seat) {
        send(socket, { type: 'draw-offer', by: room.drawOfferFrom });
      }
      if (room.undoFrom && room.undoFrom !== seat && room.undoPly === room.ply) {
        send(socket, { type: 'undo-request', ply: room.undoPly, by: room.undoFrom });
      }
    }
  }

  function forwardMove(socket, message) {
    const room = roomFor(socket);
    if (!room || !room.started) return sendError(socket, 'not-in-room');
    const other = peerOf(room, socket);
    if (!isOpen(other)) return sendError(socket, 'peer-reconnecting');
    if (!Number.isInteger(message.ply) || !validMove(message.move)) return sendError(socket, 'invalid-move');
    const turn = room.ply % 2 === 0 ? 'w' : 'b';
    if (socket.color !== turn) return sendError(socket, 'not-your-turn');
    if (message.ply !== room.ply) return sendError(socket, 'bad-ply');
    const move = normalMove(message.move);
    room.ply++;
    room.lastMove = { ply: message.ply, by: socket.color, move };
    room.drawOfferFrom = null;
    room.undoFrom = null;
    room.undoPly = null;
    send(other, { type: 'move', ply: message.ply, by: socket.color, move });
  }

  function forwardSync(socket) {
    const room = roomFor(socket);
    if (!room || !room.started) return sendError(socket, 'not-in-room');
    if (isOpen(room.white) && room.white !== socket) send(room.white, { type: 'sync-request' });
  }

  function acceptState(socket, message) {
    const room = roomFor(socket);
    if (!room || !room.started) return sendError(socket, 'not-in-room');
    if (socket.color !== 'w') return sendError(socket, 'not-authority');
    if (!Array.isArray(message.moves) || message.moves.length > MAX_MOVES || !message.moves.every(validMove)) {
      return sendError(socket, 'invalid-state');
    }
    const moves = message.moves.map(normalMove);
    room.ply = moves.length;
    room.lastMove = moves.length
      ? { ply: moves.length - 1, by: (moves.length - 1) % 2 === 0 ? 'w' : 'b', move: moves.at(-1) }
      : null;
    room.drawOfferFrom = null;
    room.undoFrom = null;
    room.undoPly = null;
    send(room.black, { type: 'state', moves });
  }

  function commitRestart(room, answeredBy, swapColors) {
    room.ply = 0;
    room.lastMove = null;
    room.restartFrom = null;
    room.restartSwap = false;
    room.drawOfferFrom = null;
    room.undoFrom = null;
    room.undoPly = null;
    if (swapColors) {
      const oldWhite = room.white;
      const oldBlack = room.black;
      const oldWhiteToken = room.whiteToken;
      const oldBlackToken = room.blackToken;
      const oldWhiteTimer = room.whiteGraceTimer;
      const oldBlackTimer = room.blackGraceTimer;
      room.white = oldBlack;
      room.black = oldWhite;
      room.whiteToken = oldBlackToken;
      room.blackToken = oldWhiteToken;
      room.whiteGraceTimer = oldBlackTimer;
      room.blackGraceTimer = oldWhiteTimer;
      if (room.white) room.white.color = 'w';
      if (room.black) room.black.color = 'b';
      send(room.white, { type: 'restart', accepted: true, by: answeredBy, color: 'w', swapped: true });
      send(room.black, { type: 'restart', accepted: true, by: answeredBy, color: 'b', swapped: true });
    } else {
      send(room.white, { type: 'restart', accepted: true, by: answeredBy });
      send(room.black, { type: 'restart', accepted: true, by: answeredBy });
    }
  }

  function requestRestart(socket, message) {
    const room = roomFor(socket);
    if (!room || !room.started) return sendError(socket, 'not-in-room');
    const swap = Boolean(message.swapColors);
    // If both players request restart concurrently, treat the second request as mutual agreement.
    if (room.restartFrom && room.restartFrom !== socket.color) {
      commitRestart(room, socket.color, Boolean(room.restartSwap || swap));
      return;
    }
    room.restartFrom = socket.color;
    room.restartSwap = swap;
    send(peerOf(room, socket), { type: 'restart-request', ...(swap ? { swapColors: true } : {}) });
  }

  function answerRestart(socket, message) {
    const room = roomFor(socket);
    if (!room || !room.started) return sendError(socket, 'not-in-room');
    if (!room.restartFrom || room.restartFrom === socket.color) return sendError(socket, 'no-restart-request');
    if (typeof message.accepted !== 'boolean') return sendError(socket, 'invalid-message');
    const requester = room.restartFrom === 'w' ? room.white : room.black;
    const swap = Boolean(room.restartSwap);
    if (message.accepted) {
      commitRestart(room, socket.color, swap);
    } else {
      room.restartFrom = null;
      room.restartSwap = false;
      send(requester, { type: 'restart', accepted: false, by: socket.color });
    }
  }

  function offerDraw(socket) {
    const room = roomFor(socket);
    if (!room || !room.started) return sendError(socket, 'not-in-room');
    if (room.drawOfferFrom && room.drawOfferFrom !== socket.color) {
      room.drawOfferFrom = null;
      send(room.white, { type: 'draw-agreed', by: socket.color });
      send(room.black, { type: 'draw-agreed', by: socket.color });
      return;
    }
    room.drawOfferFrom = socket.color;
    send(peerOf(room, socket), { type: 'draw-offer', by: socket.color });
  }

  function answerDraw(socket, message) {
    const room = roomFor(socket);
    if (!room || !room.started) return sendError(socket, 'not-in-room');
    if (!room.drawOfferFrom || room.drawOfferFrom === socket.color) return sendError(socket, 'no-draw-offer');
    if (typeof message.accepted !== 'boolean') return sendError(socket, 'invalid-message');
    const requester = room.drawOfferFrom === 'w' ? room.white : room.black;
    room.drawOfferFrom = null;
    if (message.accepted) {
      send(room.white, { type: 'draw-agreed', by: socket.color });
      send(room.black, { type: 'draw-agreed', by: socket.color });
    } else {
      send(requester, { type: 'draw-declined', by: socket.color });
    }
  }

  function requestUndo(socket, message) {
    const room = roomFor(socket);
    if (!room || !room.started) return sendError(socket, 'not-in-room');
    if (room.ply <= 0) return sendError(socket, 'cannot-undo');
    if (!Number.isInteger(message.ply) || message.ply !== room.ply) return sendError(socket, 'bad-ply');
    const lastMover = (room.ply - 1) % 2 === 0 ? 'w' : 'b';
    if (socket.color !== lastMover) return sendError(socket, 'cannot-undo');
    room.undoFrom = socket.color;
    room.undoPly = room.ply;
    send(peerOf(room, socket), { type: 'undo-request', ply: room.ply, by: socket.color });
  }

  function answerUndo(socket, message) {
    const room = roomFor(socket);
    if (!room || !room.started) return sendError(socket, 'not-in-room');
    if (!room.undoFrom || room.undoFrom === socket.color || room.undoPly !== room.ply) {
      room.undoFrom = null;
      room.undoPly = null;
      return sendError(socket, 'no-undo-request');
    }
    if (typeof message.accepted !== 'boolean') return sendError(socket, 'invalid-message');
    const requester = room.undoFrom === 'w' ? room.white : room.black;
    room.undoFrom = null;
    room.undoPly = null;
    if (message.accepted) {
      room.ply = Math.max(0, room.ply - 1);
      room.lastMove = null;
      send(room.white, { type: 'undo', accepted: true, ply: room.ply, by: socket.color });
      send(room.black, { type: 'undo', accepted: true, ply: room.ply, by: socket.color });
    } else {
      send(requester, { type: 'undo', accepted: false, by: socket.color });
    }
  }

  function notifyBoth(socket, type) {
    const room = roomFor(socket);
    if (!room || !room.started) return sendError(socket, 'not-in-room');
    room.drawOfferFrom = null;
    room.undoFrom = null;
    room.undoPly = null;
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
      case 'reconnect':
        return reconnectRoom(socket, message);
      case 'move':
        return forwardMove(socket, message);
      case 'sync-request':
        return forwardSync(socket);
      case 'state':
        return acceptState(socket, message);
      case 'restart-request':
        return requestRestart(socket, message);
      case 'restart-answer':
        return answerRestart(socket, message);
      case 'draw-offer':
        return offerDraw(socket);
      case 'draw-answer':
        return answerDraw(socket, message);
      case 'undo-request':
        return requestUndo(socket, message);
      case 'undo-answer':
        return answerUndo(socket, message);
      case 'resign':
      case 'draw':
        return notifyBoth(socket, message.type);
      case 'leave':
        socket.intentionalLeave = true;
        detach(socket);
        return socket.close();
      default:
        return sendError(socket, 'unknown-type');
    }
  }

  wss.on('connection', (socket) => {
    socket.isAlive = true;
    socket.roomCode = null;
    socket.color = null;
    socket.intentionalLeave = false;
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
            for (const room of [...rooms.values()]) {
              if (now - room.createdAt < roomTtlMs) continue;
              destroyRoom(room, { notifyError: 'room-expired' });
            }
          },
          Math.min(roomTtlMs, 60 * 1000),
        )
      : null;
  ttlTimer?.unref?.();

  return {
    server: wss,
    httpServer,
    rooms,
    ready,
    get port() {
      return httpServer.address()?.port ?? port;
    },
    async close() {
      if (closed) return;
      closed = true;
      if (pingTimer) clearInterval(pingTimer);
      if (ttlTimer) clearInterval(ttlTimer);
      for (const room of rooms.values()) clearAllGrace(room);
      rooms.clear();
      for (const socket of wss.clients) socket.terminate();
      await new Promise((resolve) => wss.close(resolve));
      await new Promise((resolve) => httpServer.close(resolve));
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
