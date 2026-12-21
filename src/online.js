// Thin browser WebSocket wrapper. It adds the protocol version, parses JSON and
// exposes callbacks; it knows nothing about chess or rooms.
export const DEFAULT_RELAY_URL = 'ws://localhost:8080';

export function normalizeRelayUrl(value) {
  const url = String(value ?? '').trim();
  if (!/^wss?:\/\/\S+$/i.test(url)) return null;
  try {
    const parsed = new URL(url);
    return parsed.protocol === 'ws:' || parsed.protocol === 'wss:' ? url.replace(/\/+$/, '') : null;
  } catch {
    return null;
  }
}

export function needsSecureRelay(pageProtocol, relayUrl) {
  if (String(pageProtocol ?? '').toLowerCase() !== 'https:') return false;
  const normalized = normalizeRelayUrl(relayUrl);
  return !normalized || normalized.toLowerCase().startsWith('ws://');
}

export class OnlineConnection {
  constructor(url, { WebSocketImpl = globalThis.WebSocket, timeoutMs = 10000 } = {}) {
    this.url = url;
    this.WebSocketImpl = WebSocketImpl;
    this.timeoutMs = timeoutMs;
    this.socket = null;
    this.opened = false;
    this.onMessage = () => {};
    this.onClose = () => {};
    this.onError = () => {};
  }

  get connected() {
    return Boolean(this.socket) && this.socket.readyState === 1;
  }

  open() {
    if (typeof this.WebSocketImpl !== 'function') {
      return Promise.reject(new Error('浏览器不支持 WebSocket'));
    }
    return new Promise((resolve, reject) => {
      let settled = false;
      let socket;
      try {
        socket = new this.WebSocketImpl(this.url);
      } catch (error) {
        reject(error);
        return;
      }
      this.socket = socket;
      const timer = setTimeout(() => {
        if (settled) return;
        settled = true;
        try {
          socket.close();
        } catch {
          /* already closed */
        }
        reject(new Error('连接超时'));
      }, this.timeoutMs);
      socket.onopen = () => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        this.opened = true;
        resolve(this);
      };
      socket.onerror = (event) => {
        if (!settled) {
          settled = true;
          clearTimeout(timer);
          reject(event?.error || new Error('连接失败'));
        }
        this.onError(event);
      };
      socket.onclose = (event) => {
        this.opened = false;
        this.onClose(event);
      };
      socket.onmessage = (event) => {
        let message;
        try {
          message = JSON.parse(event.data);
        } catch {
          this.onError(new Error('收到无法解析的消息'));
          return;
        }
        if (message?.v !== 1) {
          this.onError(new Error('协议版本不匹配'));
          return;
        }
        this.onMessage(message);
      };
    });
  }

  send(message) {
    if (!this.connected) return false;
    try {
      this.socket.send(JSON.stringify({ v: 1, ...message }));
      return true;
    } catch {
      return false;
    }
  }

  close() {
    if (!this.socket) return;
    try {
      this.socket.close();
    } catch {
      /* already closed */
    }
  }
}
