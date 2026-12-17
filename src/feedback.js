// Light sound and motion feedback. Sounds are synthesized with WebAudio, so there
// are no audio files to load or license. Preferences are owned by storage.js.

// Short, quiet tone patterns. `at` is seconds after the first note.
export const TONES = {
  move: [{ freq: 392, duration: 0.05, gain: 0.04 }],
  solved: [
    { freq: 523.25, at: 0, duration: 0.1, gain: 0.05 },
    { freq: 659.25, at: 0.09, duration: 0.12, gain: 0.05 },
    { freq: 783.99, at: 0.19, duration: 0.18, gain: 0.05 },
  ],
  gentle: [{ freq: 196, duration: 0.12, gain: 0.035, type: 'sine' }],
};

export function tonesFor(kind) {
  return TONES[kind] || null;
}

export class Feedback {
  constructor({ prefs, reducedMotion = false, audioFactory = null, onChange = null } = {}) {
    this.prefs = { sound: prefs?.sound !== false, motion: prefs?.motion !== false };
    this.reducedMotion = Boolean(reducedMotion);
    this.audioFactory = audioFactory;
    this.onChange = onChange;
    this.audio = null;
  }

  get soundEnabled() {
    return this.prefs.sound;
  }

  get motionEnabled() {
    return this.prefs.motion && !this.reducedMotion;
  }

  setSound(on) {
    this.prefs = { ...this.prefs, sound: Boolean(on) };
    this.onChange?.({ ...this.prefs });
  }

  setMotion(on) {
    this.prefs = { ...this.prefs, motion: Boolean(on) };
    this.onChange?.({ ...this.prefs });
  }

  // Plays a short synthesized cue. Returns false when silent or unavailable;
  // audio problems never interrupt the lesson.
  play(kind) {
    if (!this.prefs.sound) return false;
    const tones = tonesFor(kind);
    if (!tones || typeof this.audioFactory !== 'function') return false;
    try {
      this.audio ||= this.audioFactory();
      if (!this.audio) return false;
      const now = this.audio.currentTime;
      for (const tone of tones) {
        const oscillator = this.audio.createOscillator();
        const gain = this.audio.createGain();
        oscillator.type = tone.type || 'triangle';
        oscillator.frequency.value = tone.freq;
        const start = now + (tone.at || 0);
        gain.gain.setValueAtTime(0.0001, start);
        gain.gain.exponentialRampToValueAtTime(tone.gain || 0.05, start + 0.01);
        gain.gain.exponentialRampToValueAtTime(0.0001, start + tone.duration);
        oscillator.connect(gain);
        gain.connect(this.audio.destination);
        oscillator.start(start);
        oscillator.stop(start + tone.duration + 0.02);
      }
      if (this.audio.state === 'suspended') this.audio.resume?.();
      return true;
    } catch {
      return false;
    }
  }
}
