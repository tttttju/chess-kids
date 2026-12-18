// 规则动画页的配音播放器：纯逻辑，不操作 DOM。音频对象来自注入的 audioFactory，
// 计时器可注入以便测试。任何音频故障都静默放行，绝不阻塞动画脚本。
// 偏好与解锁由页面负责；本模块只关心「读完再走」的同步语义。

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

export class AnimationVoice {
  constructor({
    clips = [],
    audioFactory = null,
    baseUrl = 'assets/audio/rules/',
    timers = null,
    watchdogMs = 2000,
    enabled = true,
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
    this.unlocked = false;
    this.paused = false;
    this.rate = 1;
    this.clips = new Map();
    this.setClips(clips);
    this.prepared = new Map();
    this.current = null;
    this.held = null;
  }

  setClips(clips) {
    this.clips = new Map(clips.map((c) => [`${c.lesson}-${c.point}`, c]));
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
      const { lesson, point, resolve } = this.held;
      this.held = null;
      const clip = this.clips.get(`${lesson}-${point}`);
      if (clip && this.enabled && this.unlocked) this._play(clip).then(resolve);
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

  // 进入一课时预加载该课全部段落，释放上一课。
  prepare(lesson) {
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
      if (clip.lesson !== lesson) continue;
      try {
        const audio = this.audioFactory(this.baseUrl + clip.file);
        if (!audio) continue;
        audio.preload = 'auto';
        this._applyRate(audio);
        this.prepared.set(clip.file, audio);
      } catch {
        /* 预加载失败静默，say 时再试 */
      }
    }
  }

  // 朗读一课的一条讲义；不可用时立即 resolve，保持原动画节奏。
  say(lesson, point) {
    const clip = this.clips.get(`${lesson}-${point}`);
    if (!this.enabled || !this.unlocked || !clip || typeof this.audioFactory !== 'function') {
      return Promise.resolve();
    }
    if (this.paused) {
      return new Promise((resolve) => {
        this.held = { lesson, point, resolve };
      });
    }
    return this._play(clip);
  }

  // 切课/重播/关闭配音：结束等待中的朗读，动画立即继续。
  cancel() {
    if (this.held) {
      this.held.resolve();
      this.held = null;
    }
    if (this.current) this.current.finish();
  }

  _applyRate(audio) {
    try {
      audio.playbackRate = this.rate;
    } catch {
      /* 音频故障静默 */
    }
  }

  _play(clip) {
    this.cancel();
    let audio = this.prepared.get(clip.file);
    if (!audio) {
      try {
        audio = this.audioFactory(this.baseUrl + clip.file);
      } catch {
        return Promise.resolve();
      }
      if (!audio) return Promise.resolve();
      this.prepared.set(clip.file, audio);
    }
    return new Promise((resolve) => {
      let done = false;
      const finish = () => {
        if (done) return;
        done = true;
        this.timers.clearTimeout(cur.timer);
        audio.removeEventListener?.('ended', finish);
        audio.removeEventListener?.('error', finish);
        if (this.current === cur) this.current = null;
        try {
          audio.pause();
        } catch {
          /* 音频故障静默 */
        }
        resolve();
      };
      const limit = (clip.seconds * 1000) / SLOWEST_RATE + this.watchdogMs;
      const cur = { audio, finish, remaining: limit, armedAt: this.timers.now(), timer: null };
      cur.timer = this.timers.setTimeout(finish, limit);
      this.current = cur;
      audio.addEventListener?.('ended', finish);
      audio.addEventListener?.('error', finish);
      this._applyRate(audio);
      try {
        audio.currentTime = 0;
      } catch {
        /* 未加载完成时可能不允许 seek，忽略 */
      }
      try {
        const p = audio.play();
        if (p && typeof p.catch === 'function') p.catch(finish);
      } catch {
        finish();
      }
    });
  }
}
