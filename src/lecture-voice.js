import { textHash } from './voice-player.js';

// 讲义朗读协调器（纯逻辑，不操作 DOM）：底层播放委托给 VoicePlayer。
// - 「读给我听」：按传入片段顺序播放有配音的部分，播放中再点一次即停；
// - 自动朗读：进入一关读一遍任务说明，首次手势解锁后补读一次当前说明；
//   离开关卡或切关重置状态，同一关停留期间不因重渲染重复朗读；
// - 按关懒加载：prepare(courseId) 只预加载该关自己的片段，共享反馈片段随用随取。
export class LectureReader {
  constructor({ player, autoRead = true } = {}) {
    this.player = player;
    this.autoRead = Boolean(autoRead);
    this.currentCourseId = null;
    this.currentInstruction = '';
    this.onLessonPage = false;
    this.lastAutoKey = '';
  }

  setClips(clips) {
    this.player.setClips(
      clips.map((clip) => ({
        id: clip.id || textHash(clip.text),
        file: clip.file,
        seconds: clip.seconds,
        group: clip.lessons,
      })),
    );
  }

  get speaking() {
    return Boolean(this.player.active);
  }

  setAutoRead(on) {
    this.autoRead = Boolean(on);
  }

  unlock() {
    this.player.unlock();
    if (this.autoRead && this.onLessonPage && this.currentInstruction) {
      this.#autoReadNow();
    }
  }

  // 每次路由变化调用：切走或换关时停止当前讲义朗读。
  onRoute({ onLesson, courseId, instruction }) {
    const wasOnLesson = this.onLessonPage;
    this.onLessonPage = Boolean(onLesson);
    if (!onLesson) {
      this.player.cancel();
      this.currentCourseId = null;
      this.lastAutoKey = '';
      return;
    }
    if (this.currentCourseId !== courseId) {
      this.player.cancel();
      this.currentCourseId = courseId;
      this.currentInstruction = instruction || '';
      this.player.prepare(courseId);
      this.lastAutoKey = '';
      if (this.autoRead && this.player.unlocked) this.#autoReadNow();
    } else if (!wasOnLesson) {
      this.currentInstruction = instruction || '';
      if (this.autoRead && this.player.unlocked) this.#autoReadNow();
    }
  }

  cancel() {
    this.player.cancel();
  }

  // 点「读给我听」：朗读中再点一次停止；否则按序朗读说明→反馈→提示。
  toggle(parts) {
    if (this.player.active) {
      this.player.cancel();
      return Promise.resolve();
    }
    return this.speak(parts);
  }

  speak(parts) {
    const ids = [];
    for (const part of Array.isArray(parts) ? parts : [parts]) {
      if (typeof part !== 'string' || !part.trim()) continue;
      const id = textHash(part);
      if (this.player.clips.has(id) && !ids.includes(id)) ids.push(id);
    }
    if (!ids.length) return Promise.resolve();
    return this.player.say(ids);
  }

  #autoReadNow() {
    const key = `${this.currentCourseId}|${this.currentInstruction}`;
    if (!this.currentInstruction || this.lastAutoKey === key) return;
    this.lastAutoKey = key;
    this.speak(this.currentInstruction);
  }
}
