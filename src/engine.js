// Main-thread client for the practice engines. Level 1 moves use the
// self-developed worker (src/engine-worker.js); medium and highest levels and
// all review analyses use Stockfish through src/stockfish.js when it is
// available. Only the latest request can resolve; a cancelled or superseded
// reply is dropped. When Stockfish is unavailable, move requests fall back to
// the self-developed engine with the same level parameters, and analysis
// resolves to null so the review shows rule facts only.
import { StockfishSession } from './stockfish.js';

export class EngineClient {
  #createWorker;
  #timeoutMs;
  #stockfish = null;
  #prepared = false;
  #worker = null;
  #pending = null;
  #nextId = 1;

  constructor(createWorker, { timeoutMs = 8000, stockfish = null } = {}) {
    if (typeof createWorker !== 'function') throw new Error('EngineClient 需要一个创建 Worker 的函数');
    this.#createWorker = createWorker;
    this.#timeoutMs = timeoutMs;
    this.#stockfish = typeof stockfish === 'function' ? new StockfishSession(stockfish) : null;
  }

  // Pre-creates the Stockfish thread and completes the UCI handshake. Called
  // when the practice page opens; other pages never load the engine.
  warmup() {
    this.#prepared = true;
    if (!this.#stockfish) return Promise.resolve(false);
    return this.#stockfish.warmup().then(
      () => true,
      () => false,
    );
  }

  request(fen, level) {
    return this.#dispatch('move', fen, level, '引擎计算超时');
  }

  analyze(fen) {
    return this.#dispatch('analyze', fen, undefined, '引擎分析超时');
  }

  #usesStockfish(pending) {
    if (!this.#stockfish || !this.#prepared || this.#stockfish.disabled) return false;
    return (
      pending.kind === 'analyze' || pending.level === 'owl' || pending.level === 'knight' || Number(pending.level) >= 2
    );
  }

  #dispatch(kind, fen, level, timeoutMessage) {
    // An idle worker is kept for the next request; a running search is stopped first.
    if (this.#pending) this.cancel();
    const id = this.#nextId++;
    return new Promise((resolve, reject) => {
      const pending = {
        id,
        kind,
        fen,
        level,
        resolve,
        reject,
        timeoutMessage,
        timer: null,
        backend: null,
        fellBack: false,
      };
      this.#pending = pending;
      if (this.#usesStockfish(pending)) {
        this.#askStockfish(pending);
      } else if (kind === 'analyze') {
        // Stockfish is the only review analysis backend; without it only rule facts remain.
        this.#finish(pending, null);
      } else {
        this.#askLocal(pending);
      }
    });
  }

  #finish(pending, value) {
    if (this.#pending !== pending) return;
    this.#pending = null;
    if (pending.timer) clearTimeout(pending.timer);
    pending.resolve(value);
  }

  #fail(pending, error) {
    if (this.#pending !== pending) return;
    this.#pending = null;
    if (pending.timer) clearTimeout(pending.timer);
    pending.reject(error);
  }

  #askStockfish(pending) {
    pending.backend = 'stockfish';
    const session = this.#stockfish;
    pending.timer = setTimeout(() => {
      if (this.#pending !== pending) return;
      // Timeout drops the Stockfish thread; the rejection below triggers fallback.
      session.abort(new Error(pending.timeoutMessage));
    }, this.#timeoutMs);
    const reply = pending.kind === 'analyze' ? session.analyze(pending.fen) : session.move(pending.fen, pending.level);
    reply.then(
      (result) => {
        if (this.#pending !== pending) return;
        this.#finish(pending, result);
      },
      () => {
        if (this.#pending !== pending) return;
        this.#stockfishFailed(pending);
      },
    );
  }

  #stockfishFailed(pending) {
    if (pending.timer) clearTimeout(pending.timer);
    pending.timer = null;
    if (pending.kind === 'analyze') {
      // Review falls back to rule facts only.
      this.#finish(pending, null);
      return;
    }
    if (pending.fellBack) {
      this.#fail(pending, new Error('电脑引擎暂时不可用'));
      return;
    }
    pending.fellBack = true;
    this.#askLocal(pending);
  }

  #askLocal(pending) {
    pending.backend = 'local';
    let worker;
    try {
      worker = this.#ensureLocal();
    } catch (error) {
      this.#fail(pending, error);
      return;
    }
    pending.timer = setTimeout(() => {
      if (this.#pending !== pending) return;
      const error = new Error(pending.timeoutMessage);
      this.#dropLocal();
      this.#fail(pending, error);
    }, this.#timeoutMs);
    const localLevel = pending.level === 'owl' ? 1 : pending.level === 'knight' ? 2 : pending.level;
    worker.postMessage({ id: pending.id, fen: pending.fen, level: localLevel });
  }

  #ensureLocal() {
    if (this.#worker) return this.#worker;
    const worker = this.#createWorker();
    worker.onmessage = (event) => {
      const pending = this.#pending;
      if (!pending || pending.backend !== 'local' || event.data?.id !== pending.id) return;
      this.#pending = null;
      if (pending.timer) clearTimeout(pending.timer);
      if (event.data.error) pending.reject(new Error(event.data.error));
      else pending.resolve(event.data.move ?? null);
    };
    worker.onerror = (event) => {
      const pending = this.#pending;
      this.#dropLocal();
      if (pending && pending.backend === 'local') this.#fail(pending, new Error(event?.message || '引擎运行失败'));
    };
    this.#worker = worker;
    return worker;
  }

  #dropLocal() {
    if (!this.#worker) return;
    const worker = this.#worker;
    this.#worker = null;
    worker.terminate();
  }

  cancel(reason = new Error('引擎请求已取消')) {
    const pending = this.#pending;
    this.#pending = null;
    if (pending) {
      if (pending.timer) clearTimeout(pending.timer);
      // Stockfish is stopped, not terminated, so the thread stays warm.
      if (pending.backend === 'stockfish') this.#stockfish.cancel();
      pending.reject(reason);
    }
    if (!pending || pending.backend === 'local') this.#dropLocal();
  }

  terminate() {
    this.cancel();
    if (this.#stockfish) this.#stockfish.terminate();
    this.#prepared = false;
  }
}
