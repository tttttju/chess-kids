// Main-thread client for the practice engine worker. Only the latest request can
// resolve; cancel() terminates the worker so an abandoned search cannot land later.
export class EngineClient {
  #createWorker;
  #timeoutMs;
  #worker = null;
  #pending = null;
  #nextId = 1;

  constructor(createWorker, { timeoutMs = 8000 } = {}) {
    if (typeof createWorker !== 'function') throw new Error('EngineClient 需要一个创建 Worker 的函数');
    this.#createWorker = createWorker;
    this.#timeoutMs = timeoutMs;
  }

  #ensure() {
    if (this.#worker) return this.#worker;
    const worker = this.#createWorker();
    worker.onmessage = (event) => {
      const pending = this.#pending;
      if (!pending || event.data?.id !== pending.id) return;
      this.#pending = null;
      clearTimeout(pending.timer);
      if (event.data.error) pending.reject(new Error(event.data.error));
      else pending.resolve(pending.kind === 'analyze' ? (event.data.analysis ?? null) : (event.data.move ?? null));
    };
    worker.onerror = (event) => this.#drop(new Error(event?.message || '引擎运行失败'));
    this.#worker = worker;
    return worker;
  }

  #drop(error = new Error('引擎已停止')) {
    const pending = this.#pending;
    this.#pending = null;
    if (pending) {
      clearTimeout(pending.timer);
      pending.reject(error);
    }
    if (this.#worker) {
      this.#worker.terminate();
      this.#worker = null;
    }
  }

  request(fen, level) {
    return this.#dispatch('move', { fen, level }, '引擎计算超时');
  }

  analyze(fen) {
    return this.#dispatch('analyze', { type: 'analyze', fen, profile: 'review' }, '引擎分析超时');
  }

  #dispatch(kind, payload, timeoutMessage) {
    // An idle worker is kept for the next request; a running search is stopped first.
    if (this.#pending) this.cancel();
    const worker = this.#ensure();
    const id = this.#nextId++;
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        if (this.#pending?.id === id) this.cancel(new Error(timeoutMessage));
      }, this.#timeoutMs);
      this.#pending = { id, kind, resolve, reject, timer };
      worker.postMessage({ id, ...payload });
    });
  }

  cancel(reason = new Error('引擎请求已取消')) {
    const pending = this.#pending;
    this.#pending = null;
    if (pending) {
      clearTimeout(pending.timer);
      pending.reject(reason);
    }
    if (this.#worker) {
      this.#worker.terminate();
      this.#worker = null;
    }
  }

  terminate() {
    this.cancel();
  }
}
