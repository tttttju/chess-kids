// Main-thread adapter for the Stockfish WebAssembly worker (lite single-threaded
// build). It only creates the worker, sends UCI text commands and parses replies;
// it contains no chess rules and never touches the page. Positions sent here must
// already be legal positions from src/rules.js.

// Score convention shared with analyzePosition in engine-search.js: centipawns
// from the side to move, and mate scores near ±MATE_SCORE so review thresholds
// treat a missed mate as a large loss.
export const MATE_SCORE = 100000;

// Starting parameters from the design document; the calibration report records
// what they actually produce. Medium difficulty is tuned by child playtesting.
export const STOCKFISH_DEFAULTS = Object.freeze({
  moveTimeMs: 500,
  owlSkill: 0,
  owlDepth: 5,
  owlTimeMs: 180,
  mediumSkill: 3,
  knightSkill: 6,
  knightDepth: 10,
  knightTimeMs: 400,
  fullSkill: 20,
  reviewDepth: 14,
  reviewTimeMs: 1500,
  handshakeTimeoutMs: 8000,
});

// The lite single-threaded build is ~1.8 MB, needs no special response headers
// and runs as a classic Web Worker next to its .wasm file.
export function createStockfishWorker() {
  return new Worker(new URL('../node_modules/stockfish/bin/stockfish-19-lite-single.js', import.meta.url));
}

const MOVE_PATTERN = /^([a-h][1-8])([a-h][1-8])([qrbn])?$/;

// Parses `bestmove e2e4 ponder e7e5`, `bestmove e7e8q` or `bestmove (none)`.
// Returns null when the line is not a usable bestmove line.
export function parseBestMove(line) {
  if (typeof line !== 'string') return null;
  const tokens = line.trim().split(/\s+/);
  if (tokens[0] !== 'bestmove') return null;
  const token = tokens[1];
  if (token === '(none)' || token === '0000') return { none: true, move: null };
  if (typeof token !== 'string') return null;
  const match = MOVE_PATTERN.exec(token);
  if (!match) return null;
  return {
    none: false,
    move: { from: match[1], to: match[2], ...(match[3] ? { promotion: match[3] } : {}) },
  };
}

// Parses one UCI `info` line into its depth, score and node count. Bound scores
// (lowerbound/upperbound) are incomplete evaluations and are ignored.
export function parseInfo(line) {
  if (typeof line !== 'string') return null;
  const tokens = line.trim().split(/\s+/);
  if (tokens[0] !== 'info' || tokens[1] === 'string') return null;
  if (tokens.includes('lowerbound') || tokens.includes('upperbound')) return null;
  let depth = null;
  let cp = null;
  let mate = null;
  let nodes = 0;
  for (let index = 0; index < tokens.length; index++) {
    const token = tokens[index];
    if (token === 'pv') break;
    if (token === 'depth') depth = Number(tokens[++index]);
    else if (token === 'nodes') nodes = Number(tokens[++index]);
    else if (token === 'score') {
      const kind = tokens[++index];
      const value = Number(tokens[++index]);
      if (kind === 'cp' && Number.isFinite(value)) cp = value;
      else if (kind === 'mate' && Number.isFinite(value)) mate = value;
    }
  }
  if (!Number.isInteger(depth) || depth < 0) return null;
  if (cp === null && mate === null) return null;
  return {
    depth,
    ...(cp !== null ? { cp } : {}),
    ...(mate !== null ? { mate } : {}),
    nodes: Number.isFinite(nodes) ? nodes : 0,
  };
}

// Converts the final bestmove line and the deepest info line of an analysis
// reply into the same object shape as analyzePosition in engine-search.js.
// Stockfish reports scores from the side to move, which is the existing
// convention, so the score is passed through without negating.
export function analyzeReply(lines, { depth = STOCKFISH_DEFAULTS.reviewDepth } = {}) {
  let best = null;
  let info = null;
  let failed = false;
  for (const raw of Array.isArray(lines) ? lines : [lines]) {
    if (typeof raw !== 'string') continue;
    const line = raw.trim();
    if (!line) continue;
    if (line.startsWith('info string')) {
      if (line.includes('CRITICAL ERROR')) failed = true;
      continue;
    }
    if (line.startsWith('info')) {
      const parsed = parseInfo(line);
      if (parsed && (!info || parsed.depth >= info.depth)) info = parsed;
      continue;
    }
    if (line.startsWith('bestmove')) best = parseBestMove(line);
  }
  const failure = {
    bestMove: null,
    score: null,
    completedDepth: 0,
    nodes: 0,
    aborted: true,
    failed: true,
    terminal: null,
  };
  if (failed || !best) return failure;
  if (best.none) {
    return {
      bestMove: null,
      score: null,
      completedDepth: 0,
      nodes: info?.nodes ?? 0,
      aborted: false,
      failed: false,
      terminal: info?.mate === 0 ? 'checkmate' : 'stalemate',
    };
  }
  if (!info) return failure;
  let score;
  let mateIn = null;
  let matedIn = null;
  if (info.mate !== undefined) {
    const distance = Math.max(1, Math.abs(info.mate));
    const magnitude = MATE_SCORE - (2 * distance - 1);
    score = info.mate < 0 ? -magnitude : magnitude;
    if (info.mate > 0) mateIn = info.mate;
    else matedIn = distance;
  } else {
    score = info.cp;
  }
  return {
    bestMove: best.move,
    score,
    completedDepth: info.depth,
    nodes: info.nodes,
    aborted: info.depth < depth,
    failed: false,
    terminal: null,
    mateIn,
    matedIn,
  };
}

// One UCI session with a Stockfish worker. Requests are serialized by the
// EngineClient: at most one search is active. Cancelling sends `stop` and keeps
// the thread for the next request; a timeout or engine error drops the thread
// so the next request starts a fresh one; file load or handshake failure marks
// the session disabled for the rest of the page session.
// Basic FEN shape check. Legal positions are guaranteed by src/rules.js before
// they reach the engine; this only keeps malformed input from hard-aborting
// Stockfish, which the adapter reports as a failed request.
function isFenFormat(fen) {
  if (typeof fen !== 'string') return false;
  const fields = fen.trim().split(/\s+/);
  if (fields.length !== 6) return false;
  const ranks = fields[0].split('/');
  if (ranks.length !== 8) return false;
  for (const rank of ranks) {
    let width = 0;
    for (const ch of rank) {
      if (ch >= '1' && ch <= '8') width += Number(ch);
      else if (/[prnbqkPRNBQK]/.test(ch)) width += 1;
      else return false;
    }
    if (width !== 8) return false;
  }
  if (!/^[wb]$/.test(fields[1])) return false;
  if (!/^(-|K?Q?k?q?)$/.test(fields[2]) || fields[2] === '') return false;
  if (!/^(-|[a-h][36])$/.test(fields[3])) return false;
  return /^\d+$/.test(fields[4]) && /^\d+$/.test(fields[5]);
}

export class StockfishSession {
  #createWorker;
  #options;
  #worker = null;
  #status = 'idle';
  #ready = null;
  #resolveReady = null;
  #rejectReady = null;
  #handshakeTimer = null;
  #request = null;
  #waiting = null;
  #generation = 0;
  #ignoreBestMoves = 0;
  #deferred = null;

  constructor(createWorker, options = {}) {
    if (typeof createWorker !== 'function') throw new Error('Stockfish 需要一个创建 Worker 的函数');
    this.#createWorker = createWorker;
    this.#options = { ...STOCKFISH_DEFAULTS, ...options };
  }

  get disabled() {
    return this.#status === 'disabled';
  }

  get options() {
    return this.#options;
  }

  // Starts the thread and completes the UCI handshake. Resolves when ready;
  // rejects when the engine cannot start.
  warmup() {
    if (this.#status === 'ready') return Promise.resolve();
    if (this.#status === 'starting') return this.#ready;
    if (this.#status === 'disabled') return Promise.reject(new Error('Stockfish 不可用'));
    let resolve;
    let reject;
    const ready = new Promise((res, rej) => {
      resolve = res;
      reject = rej;
    });
    ready.catch(() => {});
    this.#ready = ready;
    this.#resolveReady = resolve;
    this.#rejectReady = reject;
    this.#status = 'starting';
    let worker;
    try {
      worker = this.#createWorker();
    } catch (error) {
      this.#disable(error instanceof Error ? error : new Error(String(error)));
      return ready;
    }
    this.#worker = worker;
    worker.onmessage = (event) => this.#onMessage(event?.data);
    worker.onerror = (event) => {
      const error = new Error(event?.message || 'Stockfish 加载失败');
      if (this.#status === 'starting') this.#disable(error);
      else this.#crash(error);
    };
    this.#handshakeTimer = setTimeout(
      () => this.#disable(new Error('Stockfish 启动超时')),
      this.#options.handshakeTimeoutMs,
    );
    this.#send('uci');
    return ready;
  }

  move(fen, level = 3) {
    const profile = level === 'owl' || level === 'knight' ? level : Number(level) >= 3 ? 3 : 2;
    return this.#enqueue({ kind: 'move', fen, level: profile });
  }

  analyze(fen) {
    return this.#enqueue({ kind: 'analyze', fen });
  }

  // Cancels the active or queued search without dropping the thread: the late
  // bestmove reply belongs to the cancelled request and is ignored, and a
  // request queued before that reply waits until the engine is idle again.
  cancel() {
    this.#generation++;
    const waiting = this.#waiting;
    this.#waiting = null;
    const deferred = this.#deferred;
    this.#deferred = null;
    const request = this.#request;
    this.#request = null;
    const error = new Error('引擎请求已取消');
    if (waiting) waiting.reject(error);
    if (deferred) {
      deferred.reject(error);
      return;
    }
    if (!request) return;
    this.#ignoreBestMoves++;
    this.#send('stop');
    request.reject(error);
  }

  // Drops the thread after a timeout or fatal error; the next request starts a
  // new one (unless the session was disabled by a startup failure).
  abort(reason = new Error('Stockfish 已停止')) {
    this.#generation++;
    const waiting = this.#waiting;
    this.#waiting = null;
    const deferred = this.#deferred;
    this.#deferred = null;
    const request = this.#request;
    this.#request = null;
    const rejectReady = this.#rejectReady;
    this.#reset();
    if (waiting) waiting.reject(reason);
    if (deferred) deferred.reject(reason);
    if (request) request.reject(reason);
    if (rejectReady) rejectReady(reason);
  }

  // Ends the thread for good, e.g. when leaving the practice page.
  terminate() {
    this.#generation++;
    const waiting = this.#waiting;
    this.#waiting = null;
    const deferred = this.#deferred;
    this.#deferred = null;
    const request = this.#request;
    this.#request = null;
    const rejectReady = this.#rejectReady;
    this.#reset();
    const error = new Error('引擎已停止');
    if (waiting) waiting.reject(error);
    if (deferred) deferred.reject(error);
    if (request) request.reject(error);
    if (rejectReady) rejectReady(error);
  }

  #enqueue(spec) {
    if (this.#request || this.#waiting) this.cancel();
    const generation = this.#generation;
    return new Promise((resolve, reject) => {
      const waiting = { reject };
      const start = () => {
        if (this.#waiting === waiting) this.#waiting = null;
        if (generation !== this.#generation) {
          reject(new Error('引擎请求已取消'));
          return;
        }
        if (this.#status !== 'ready') {
          reject(new Error('Stockfish 不可用'));
          return;
        }
        const request = { ...spec, lines: [], resolve, reject };
        this.#request = request;
        if (!isFenFormat(spec.fen)) {
          this.#crash(new Error('Stockfish 拒绝了局面或命令'));
          return;
        }
        if (this.#ignoreBestMoves > 0) this.#deferred = request;
        else this.#dispatch(request);
      };
      if (this.#status === 'ready') start();
      else {
        this.#waiting = waiting;
        this.warmup().then(start, reject);
      }
    });
  }

  #dispatch(request) {
    if (this.#ignoreBestMoves > 0) {
      this.#deferred = request;
      return;
    }
    if (this.#request !== request) return;
    if (request.kind === 'move') {
      // Set Skill Level explicitly before every move so switching between
      // owl / bishop / knight / tower opponents always uses the exact tier.
      if (request.level === 'owl') {
        this.#send(`setoption name Skill Level value ${this.#options.owlSkill}`);
        this.#send(`position fen ${request.fen}`);
        this.#send(`go depth ${this.#options.owlDepth} movetime ${this.#options.owlTimeMs}`);
      } else if (request.level === 'knight') {
        this.#send(`setoption name Skill Level value ${this.#options.knightSkill}`);
        this.#send(`position fen ${request.fen}`);
        this.#send(`go depth ${this.#options.knightDepth} movetime ${this.#options.knightTimeMs}`);
      } else {
        const skill = request.level === 2 ? this.#options.mediumSkill : this.#options.fullSkill;
        this.#send(`setoption name Skill Level value ${skill}`);
        this.#send(`position fen ${request.fen}`);
        this.#send(`go movetime ${this.#options.moveTimeMs}`);
      }
    } else {
      this.#send(`position fen ${request.fen}`);
      this.#send(`go depth ${this.#options.reviewDepth} movetime ${this.#options.reviewTimeMs}`);
    }
  }

  #onMessage(data) {
    if (typeof data !== 'string') return;
    const line = data.trim();
    if (!line) return;
    if (this.#status === 'starting') {
      if (line === 'uciok') {
        // Let the engine callback unwind before sending the next command.
        queueMicrotask(() => {
          if (this.#status === 'starting') this.#send('isready');
        });
      } else if (line === 'readyok') this.#onReady();
      return;
    }
    if (this.#status !== 'ready') return;
    if (this.#ignoreBestMoves > 0) {
      if (line.startsWith('bestmove')) {
        this.#ignoreBestMoves--;
        if (this.#ignoreBestMoves === 0 && this.#deferred) {
          const deferred = this.#deferred;
          this.#deferred = null;
          // Wait for the current engine callback to unwind before sending new
          // commands, so a synchronous test transport cannot re-enter the engine.
          queueMicrotask(() => {
            if (this.#request === deferred && this.#status === 'ready' && this.#ignoreBestMoves === 0) {
              this.#dispatch(deferred);
            }
          });
        }
      }
      return;
    }
    const request = this.#request;
    if (!request) return;
    if (line.startsWith('info string')) {
      if (line.includes('CRITICAL ERROR')) this.#crash(new Error('Stockfish 拒绝了局面或命令'));
      return;
    }
    if (line.startsWith('info')) {
      if (request.kind === 'analyze') request.lines.push(line);
      return;
    }
    if (line.startsWith('bestmove')) {
      this.#request = null;
      if (request.kind === 'move') {
        const parsed = parseBestMove(line);
        if (!parsed) {
          const error = new Error('Stockfish 回复无法解析');
          this.#crash(error);
          request.reject(error);
        } else request.resolve(parsed.move);
        return;
      }
      const analysis = analyzeReply([...request.lines, line], { depth: this.#options.reviewDepth });
      request.resolve(analysis);
      if (analysis.failed) this.#crash(new Error('Stockfish 分析失败'));
    }
  }

  #onReady() {
    clearTimeout(this.#handshakeTimer);
    this.#handshakeTimer = null;
    this.#status = 'ready';
    const resolve = this.#resolveReady;
    this.#resolveReady = null;
    this.#rejectReady = null;
    if (resolve) resolve();
  }

  #send(command) {
    if (!this.#worker) return;
    try {
      this.#worker.postMessage(command);
    } catch (error) {
      this.#crash(error instanceof Error ? error : new Error(String(error)));
    }
  }

  // Startup failure: fallback applies for the rest of the page session.
  #disable(error) {
    const waiting = this.#waiting;
    this.#waiting = null;
    const deferred = this.#deferred;
    this.#deferred = null;
    const request = this.#request;
    this.#request = null;
    const rejectReady = this.#rejectReady;
    this.#reset();
    this.#status = 'disabled';
    if (waiting) waiting.reject(error);
    if (deferred) deferred.reject(error);
    if (request) request.reject(error);
    if (rejectReady) rejectReady(error);
  }

  // Runtime failure: drop the thread, recreate it on the next request.
  #crash(error) {
    const waiting = this.#waiting;
    this.#waiting = null;
    const deferred = this.#deferred;
    this.#deferred = null;
    const request = this.#request;
    this.#request = null;
    const rejectReady = this.#rejectReady;
    this.#reset();
    if (waiting) waiting.reject(error);
    if (deferred) deferred.reject(error);
    if (request) request.reject(error);
    if (rejectReady) rejectReady(error);
  }

  #reset() {
    if (this.#handshakeTimer !== null) clearTimeout(this.#handshakeTimer);
    this.#handshakeTimer = null;
    this.#ready = null;
    this.#resolveReady = null;
    this.#rejectReady = null;
    this.#ignoreBestMoves = 0;
    this.#deferred = null;
    this.#status = 'idle';
    if (this.#worker) {
      const worker = this.#worker;
      this.#worker = null;
      worker.onmessage = null;
      worker.onerror = null;
      try {
        worker.terminate?.();
      } catch {
        /* the worker may already be gone */
      }
    }
  }
}
