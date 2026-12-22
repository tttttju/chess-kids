// Sound and motion feedback. Event sounds play from pre-generated samples under
// assets/audio/sfx (decoded after the first user gesture); the original WebAudio
// tones stay as the silent-failure fallback. Preferences are owned by storage.js.
// Pure logic with injected audio/fetch/random, so Node tests need no devices.

// Short, quiet tone patterns for the fallback. `at` is seconds after the first note.
export const TONES = {
  move: [{ freq: 392, duration: 0.05, gain: 0.04 }],
  solved: [
    { freq: 523.25, at: 0, duration: 0.1, gain: 0.05 },
    { freq: 659.25, at: 0.09, duration: 0.12, gain: 0.05 },
    { freq: 783.99, at: 0.19, duration: 0.18, gain: 0.05 },
  ],
  gentle: [{ freq: 196, duration: 0.12, gain: 0.035, type: 'sine' }],
};

// The twelve sample-backed events. scripts/build-sfx-manifest.mjs and the
// manifest coverage test both check against this list.
export const SFX_KINDS = Object.freeze([
  'move',
  'capture',
  'castle',
  'promote',
  'check',
  'blocked',
  'solved',
  'check-passed',
  'win',
  'lose',
  'draw',
  'tap',
]);

// Every event falls back to one of the three original tones when its sample is
// missing or failed to decode, so play never depends on the network.
const SYNTH_FALLBACK = {
  move: 'move',
  capture: 'move',
  castle: 'move',
  promote: 'solved',
  check: 'gentle',
  blocked: 'gentle',
  solved: 'solved',
  'check-passed': 'solved',
  win: 'solved',
  lose: 'gentle',
  draw: 'gentle',
  tap: 'move',
  gentle: 'gentle',
};

export const VOLUME_LEVELS = Object.freeze(['low', 'mid', 'high']);
const VOLUME_GAINS = { low: 0.25, mid: 0.5, high: 0.9 };
const DUCK_FACTOR = 0.5; // -6 dB while narration is playing

export function normalizeVolume(level) {
  return VOLUME_LEVELS.includes(level) ? level : 'mid';
}

export function tonesFor(kind) {
  return TONES[kind] || TONES[SYNTH_FALLBACK[kind]] || null;
}

// Maps move facts from the rules layer to one sound. No chess rules here: the
// caller passes booleans it already got from chess.js. Priority follows the
// design table: castling > promotion > check > capture > plain move.
export function sfxForMove(facts) {
  if (!facts) return 'move';
  if (facts.castle) return 'castle';
  if (facts.promotion) return 'promote';
  if (facts.check) return 'check';
  if (facts.captured) return 'capture';
  return 'move';
}

export class Feedback {
  constructor({
    prefs,
    reducedMotion = false,
    audioFactory = null,
    onChange = null,
    fetcher = null,
    baseUrl = 'assets/audio/sfx/',
    rand = Math.random,
  } = {}) {
    this.prefs = {
      sound: prefs?.sound !== false,
      motion: prefs?.motion !== false,
      sfxVolume: normalizeVolume(prefs?.sfxVolume),
      voiceVolume: normalizeVolume(prefs?.voiceVolume),
      companionVoice: prefs?.companionVoice !== false,
      autoRead: prefs?.autoRead !== false,
    };
    this.reducedMotion = Boolean(reducedMotion);
    this.audioFactory = audioFactory;
    this.onChange = onChange;
    this.fetcher = fetcher;
    this.baseUrl = baseUrl;
    this.rand = rand;
    this.audio = null;
    this.sfxGain = null;
    this.voiceGain = null;
    this.ducked = false;
    this.samples = new Map();
    this.unlockPromise = null;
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

  setSfxVolume(level) {
    this.prefs = { ...this.prefs, sfxVolume: normalizeVolume(level) };
    this.#applyGains();
    this.onChange?.({ ...this.prefs });
  }

  setVoiceVolume(level) {
    this.prefs = { ...this.prefs, voiceVolume: normalizeVolume(level) };
    this.#applyGains();
    this.onChange?.({ ...this.prefs });
  }

  setCompanionVoice(on) {
    this.prefs = { ...this.prefs, companionVoice: Boolean(on) };
    this.onChange?.({ ...this.prefs });
  }

  setAutoRead(on) {
    this.prefs = { ...this.prefs, autoRead: Boolean(on) };
    this.onChange?.({ ...this.prefs });
  }

  // Lowers the sfx bus by 6 dB while narration plays; the voice bus is untouched.
  duck(on) {
    this.ducked = Boolean(on);
    this.#applyGains();
  }

  get sfxGainValue() {
    return VOLUME_GAINS[this.prefs.sfxVolume] * (this.ducked ? DUCK_FACTOR : 1);
  }

  get voiceGainValue() {
    return VOLUME_GAINS[this.prefs.voiceVolume];
  }

  // Called once after the first user gesture: creates the audio graph and
  // decodes the samples. Every failure stays silent; play falls back to tones.
  unlock() {
    this.unlockPromise ||= this.#loadSamples().catch(() => {});
    return this.unlockPromise;
  }

  // Plays an event cue. Returns false when silent or unavailable; audio
  // problems never interrupt the lesson.
  play(kind) {
    if (!this.prefs.sound) return false;
    const tones = tonesFor(kind);
    if (!tones || typeof this.audioFactory !== 'function') return false;
    try {
      if (!this.#ensureAudio()) return false;
      if (this.audio.state === 'suspended') this.audio.resume?.();
      const buffers = this.samples.get(kind);
      if (buffers?.length) return this.#playSample(buffers);
      return this.#playTones(tones);
    } catch {
      return false;
    }
  }

  #applyGains() {
    try {
      if (this.sfxGain) this.sfxGain.gain.value = this.sfxGainValue;
      if (this.voiceGain) this.voiceGain.gain.value = this.voiceGainValue;
    } catch {
      /* audio problems stay silent */
    }
  }

  // Creates the context and the sfx/voice buses through one compressor, so
  // overlapping cues cannot clip. Returns null when audio is unavailable.
  #ensureAudio() {
    if (this.audio) return this.audio;
    this.audio = this.audioFactory();
    if (!this.audio) return null;
    try {
      const compressor = this.audio.createDynamicsCompressor();
      compressor.connect(this.audio.destination);
      this.sfxGain = this.audio.createGain();
      this.sfxGain.connect(compressor);
      this.voiceGain = this.audio.createGain();
      this.voiceGain.connect(compressor);
      this.#applyGains();
    } catch {
      // A context without the full graph still plays tones directly.
      this.sfxGain = null;
      this.voiceGain = null;
    }
    return this.audio;
  }

  async #loadSamples() {
    if (!this.prefs.sound || typeof this.fetcher !== 'function') return;
    if (!this.#ensureAudio() || typeof this.audio.decodeAudioData !== 'function') return;
    const response = await this.fetcher(this.baseUrl + 'manifest.json');
    if (!response?.ok) return;
    const manifest = await response.json();
    if (manifest?.version !== 1 || !manifest.events) return;
    const jobs = [];
    for (const kind of SFX_KINDS) {
      for (const entry of manifest.events[kind] || []) {
        jobs.push(
          (async () => {
            try {
              const file = await this.fetcher(this.baseUrl + entry.file);
              if (!file?.ok) return;
              const buffer = await this.audio.decodeAudioData(await file.arrayBuffer());
              if (!this.samples.has(kind)) this.samples.set(kind, []);
              this.samples.get(kind).push(buffer);
            } catch {
              /* one bad file only loses its own variant */
            }
          })(),
        );
      }
    }
    await Promise.all(jobs);
  }

  #playSample(buffers) {
    const buffer = buffers[Math.min(buffers.length - 1, Math.floor(this.rand() * buffers.length))];
    const source = this.audio.createBufferSource();
    source.buffer = buffer;
    source.playbackRate.value = 0.97 + this.rand() * 0.06;
    const gain = this.audio.createGain();
    gain.gain.value = 0.85 + this.rand() * 0.3;
    source.connect(gain);
    gain.connect(this.sfxGain || this.audio.destination);
    source.start();
    return true;
  }

  #playTones(tones) {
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
      gain.connect(this.sfxGain || this.audio.destination);
      oscillator.start(start);
      oscillator.stop(start + tone.duration + 0.02);
    }
    return true;
  }
}
