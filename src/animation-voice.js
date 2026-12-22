// 规则动画页的配音适配器：把「课号-段落号」映射到通用 VoicePlayer 的 id/group，
// 对外保持第一期的 API 与「读完再走」语义不变。核心逻辑见 voice-player.js。
import { VoicePlayer, textHash } from './voice-player.js';

export { textHash };

export class AnimationVoice {
  constructor(options = {}) {
    this.core = new VoicePlayer({ baseUrl: 'assets/audio/rules/', ...options, clips: [] });
    this.setClips(options.clips || []);
  }

  setClips(clips) {
    this.core.setClips(
      clips.map((c) => ({ id: `${c.lesson}-${c.point}`, file: c.file, seconds: c.seconds, group: c.lesson })),
    );
  }

  get unlocked() {
    return this.core.unlocked;
  }

  unlock() {
    this.core.unlock();
  }

  setEnabled(on) {
    this.core.setEnabled(on);
  }

  setRate(rate) {
    this.core.setRate(rate);
  }

  setPaused(paused) {
    this.core.setPaused(paused);
  }

  prepare(lesson) {
    this.core.prepare(lesson);
  }

  say(lesson, point) {
    return this.core.say(`${lesson}-${point}`);
  }

  cancel() {
    this.core.cancel();
  }
}
