// 通用配音播放器：纯逻辑，不操作 DOM。音频对象来自注入的 audioFactory，计时器
// 可注入以便测试。任何音频故障都静默放行，绝不阻塞调用方。规则动画页通过
// animation-voice.js 的适配器使用它；主站豆豆语音直接使用。
// 语义：say 读完才 resolve；新 say 打断旧的；暂停挂起、恢复继续；失败静默。

// 与 scripts/build-voice-manifest.mjs 共用的 FNV-1a 文本哈希（按 UTF-16 码元）。
export function textHash(str) {
  let h = 0x811c9dc5;
  for (let i = 0; i < str.length; i += 1) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h.toString(16).padStart(8, '0');
}

// 看门狗上限按最慢倍速计算，倍速切换不会误伤仍在朗读的段落。
const SLOWEST_RATE = 0.75;

export class VoicePlayer {
  constructor({
    clips = [],
    audioFactory = null,
    baseUrl = '',
    timers = null,
    watchdogMs = 2000,
    enabled = true,
    volume = null,
    onActive = null,
  } = {}) {
    this.audioFactory = audioFactory;
    this.baseUrl = baseUrl;
    this.timers = timers || {
      setTimeout: (fn, ms) => setTimeout(fn, ms),
      clearTimeout: (id) => clearTimeout(id),
      now: () => Date.now(),
    };
    this.watchdogMs = watchdogMs;
    this.enabled = enabled;
    this.volume = volume;
    this.onActive = onActive;
    this.unlocked = false;
    this.paused = false;
    this.rate = 1;
    this.clips = new Map();
    this.setClips(clips);
    this.prepared = new Map();
    this.current = null;
    this.held = null;
    this.seq = null;
    this.active = false;
  }

  // clips: [{ id, file, seconds, group }]。group 供 prepare 按组预加载。
  setClips(clips) {
    this.clips = new Map(clips.map((c) => [c.id, c]));
  }

  // 浏览器自动播放策略：首次用户交互后由页面调用。
  unlock() {
    this.unlocked = true;
  }

  setEnabled(on) {
    this.enabled = Boolean(on);
    if (!this.enabled) this.cancel();
  }

  setRate(rate) {
    this.rate = rate;
    for (const audio of this.prepared.values()) this._applyRate(audio);
    if (this.current) this._applyRate(this.current.audio);
  }

  // 音量（0–1）：数值或取值函数；refreshVolume 把它应用到已建音频上。
  setVolume(volume) {
    this.volume = volume;
    this.refreshVolume();
  }

  refreshVolume() {
    for (const audio of this.prepared.values()) this._applyVolume(audio);
    if (this.current) this._applyVolume(this.current.audio);
  }

  setPaused(paused) {
    this.paused = Boolean(paused);
    if (this.paused) {
      const cur = this.current;
      if (cur) {
        try {
          cur.audio.pause();
        } catch {
          /* 音频故障静默 */
        }
        this.timers.clearTimeout(cur.timer);
        cur.remaining -= this.timers.now() - cur.armedAt;
      }
      return;
    }
    if (this.held) {
      const { clips, resolve } = this.held;
      this.held = null;
      if (this.enabled && this.unlocked) this._playQueue(clips, resolve);
      else resolve();
      return;
    }
    const cur = this.current;
    if (cur) {
      cur.armedAt = this.timers.now();
      cur.timer = this.timers.setTimeout(cur.finish, Math.max(cur.remaining, 0));
      try {
        const p = cur.audio.play();
        if (p && typeof p.catch === 'function') p.catch(cur.finish);
      } catch {
        cur.finish();
      }
    }
  }

  // 预加载一组音频，释放其他组。group 为空时不预加载。
  prepare(group) {
    for (const audio of this.prepared.values()) {
      try {
        audio.pause();
      } catch {
        /* 音频故障静默 */
      }
    }
    this.prepared.clear();
    if (!this.enabled || typeof this.audioFactory !== 'function') return;
    for (const clip of this.clips.values()) {
      const inGroup = Array.isArray(clip.group) ? clip.group.includes(group) : clip.group === group;
      if (!inGroup) continue;
      try {
        const audio = this.audioFactory(this.baseUrl + clip.file);
        if (!audio) continue;
        audio.preload = 'auto';
        this._applyRate(audio);
        this._applyVolume(audio);
        this.prepared.set(clip.file, audio);
      } catch {
        /* 预加载失败静默，say 时再试 */
      }
    }
  }

  // 朗读一条或按序朗读多条；不可用时立即 resolve。新 say 打断旧的。
  say(ids) {
    const list = (Array.isArray(ids) ? ids : [ids]).map((id) => this.clips.get(id)).filter(Boolean);
    if (!this.enabled || !this.unlocked || !list.length || typeof this.audioFactory !== 'function') {
      return Promise.resolve();
    }
    if (this.paused) {
      this.cancel();
      return new Promise((resolve) => {
        this.held = { clips: list, resolve };
      });
    }
    return new Promise((resolve) => this._playQueue(list, resolve));
  }

  // 切课/新事件/关闭：结束等待中的朗读，调用方的等待立即结束。
  cancel() {
    if (this.held) {
      this.held.resolve();
      this.held = null;
    }
    if (this.seq) {
      const seq = this.seq;
      this.seq = null;
      seq.cancelled = true;
      seq.resolve();
    }
    if (this.current) this.current.finish();
    this._setActive(false);
  }

  _setActive(active) {
    if (this.active === active) return;
    this.active = active;
    try {
      this.onActive?.(active);
    } catch {
      /* 回调故障静默 */
    }
  }

  _playQueue(clips, resolve) {
    this.cancel();
    const seq = { clips, index: 0, resolve, cancelled: false };
    this.seq = seq;
    const step = () => {
      if (seq.cancelled) return;
      if (this.paused) {
        this.seq = null;
        this.held = { clips: seq.clips.slice(seq.index), resolve };
        this._setActive(false);
        return;
      }
      if (seq.index >= seq.clips.length) {
        this.seq = null;
        this._setActive(false);
        resolve();
        return;
      }
      this._playClip(seq.clips[seq.index++], step);
    };
    step();
  }

  _applyRate(audio) {
    try {
      audio.playbackRate = this.rate;
    } catch {
      /* 音频故障静默 */
    }
  }

  _applyVolume(audio) {
    if (this.volume == null) return;
    try {
      const value = typeof this.volume === 'function' ? this.volume() : this.volume;
      audio.volume = Math.max(0, Math.min(1, value));
    } catch {
      /* 音频故障静默 */
    }
  }

  _playClip(clip, next) {
    let audio = this.prepared.get(clip.file);
    if (!audio) {
      try {
        audio = this.audioFactory(this.baseUrl + clip.file);
      } catch {
        next();
        return;
      }
      if (!audio) {
        next();
        return;
      }
    }
    let done = false;
    const finish = () => {
      if (done) return;
      done = true;
      // 非预加载的临时音频不进 this.prepared，播完随 cur 释放，不累积。
      this.timers.clearTimeout(cur.timer);
      audio.removeEventListener?.('ended', finish);
      audio.removeEventListener?.('error', finish);
      if (this.current === cur) this.current = null;
      try {
        audio.pause();
      } catch {
        /* 音频故障静默 */
      }
      next();
    };
    const limit = (clip.seconds * 1000) / SLOWEST_RATE + this.watchdogMs;
    const cur = { audio, finish, remaining: limit, armedAt: this.timers.now(), timer: null };
    cur.timer = this.timers.setTimeout(finish, limit);
    this.current = cur;
    audio.addEventListener?.('ended', finish);
    audio.addEventListener?.('error', finish);
    this._applyRate(audio);
    this._applyVolume(audio);
    try {
      audio.currentTime = 0;
    } catch {
      /* 未加载完成时可能不允许 seek，忽略 */
    }
    this._setActive(true);
    try {
      const p = audio.play();
      if (p && typeof p.catch === 'function') p.catch(finish);
    } catch {
      finish();
    }
  }
}
