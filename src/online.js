// Thin browser WebSocket wrapper. It adds the protocol version, parses JSON,
// derives sensible LAN/HTTPS defaults and exposes callbacks; it knows nothing
// about chess or rooms.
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

// Infers the most helpful default relay URL for the current page:
// - Optional preconfigured wss:// URL (via <meta name="chess-kids-relay"> or global)
// - On HTTP (localhost or home LAN IP), ws://<hostname>:8080
// - On unconfigured HTTPS, empty string so the user is not misled by localhost
export function defaultRelayUrl(loc = globalThis.location, configuredUrl = '') {
  const protocol = String(loc?.protocol ?? '').toLowerCase();
  const explicit =
    configuredUrl ||
    globalThis.__CHESS_KIDS_RELAY_URL__ ||
    globalThis.document?.querySelector?.('meta[name="chess-kids-relay"]')?.getAttribute?.('content') ||
    '';
  const normalizedExplicit = normalizeRelayUrl(explicit);
  if (normalizedExplicit && !needsSecureRelay(protocol, normalizedExplicit)) {
    return normalizedExplicit;
  }
  if (protocol === 'https:') return '';
  const hostname = String(loc?.hostname ?? '').trim();
  if (protocol === 'http:' && hostname) {
    const formatted = hostname.includes(':') && !hostname.startsWith('[') ? `[${hostname}]` : hostname;
    return `ws://${formatted}:8080`;
  }
  return DEFAULT_RELAY_URL;
}

export function relayHostLabel(relayUrl) {
  const normalized = normalizeRelayUrl(relayUrl);
  if (!normalized) return '';
  try {
    return new URL(normalized).host;
  } catch {
    return '';
  }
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
    this.#abortOpen = null;
  }

  #abortOpen = null;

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
      const finish = () => {
        clearTimeout(timer);
        this.#abortOpen = null;
      };
      const timer = setTimeout(() => {
        if (settled) return;
        settled = true;
        finish();
        try {
          socket.close();
        } catch {
          /* already closed */
        }
        reject(new Error('连接超时'));
      }, this.timeoutMs);
      this.#abortOpen = () => {
        if (settled) return;
        settled = true;
        finish();
        try {
          socket.close();
        } catch {
          /* already closed */
        }
        reject(new Error('已取消连接'));
      };
      socket.onopen = () => {
        if (settled) return;
        settled = true;
        finish();
        this.opened = true;
        resolve(this);
      };
      socket.onerror = (event) => {
        if (!settled) {
          settled = true;
          finish();
          reject(event?.error || new Error('连接失败'));
        }
        this.onError(event);
      };
      socket.onclose = (event) => {
        if (!settled) {
          settled = true;
          finish();
          reject(new Error('连接已关闭'));
        }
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
    if (this.#abortOpen) {
      this.#abortOpen();
      return;
    }
    if (!this.socket) return;
    try {
      this.socket.close();
    } catch {
      /* already closed */
    }
  }
}
