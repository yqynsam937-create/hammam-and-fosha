type AudioContextLike = AudioContext & {
  createStereoPanner?: () => StereoPannerNode;
};

export class RomanticAudio {
  private context: AudioContextLike | null = null;
  private master: GainNode | null = null;
  private musicGain: GainNode | null = null;
  private effectsGain: GainNode | null = null;
  private musicTimer: number | null = null;
  private ambientTimer: number | null = null;
  private musicStep = 0;
  private musicEnabled = true;
  private effectsEnabled = true;
  private cinematicQuiet = false;
  private volume = 0.34;
  private ambientBuffer: AudioBuffer | null = null;
  private burstBuffer: AudioBuffer | null = null;

  private ensureContext() {
    if (this.context) return this.context;
    if (typeof window === "undefined") return null;
    const AudioContextConstructor = window.AudioContext || (window as Window & { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioContextConstructor) return null;
    try {
      const context = new AudioContextConstructor() as AudioContextLike;
      const master = context.createGain();
      const musicGain = context.createGain();
      const effectsGain = context.createGain();
      musicGain.gain.value = this.musicEnabled ? 0.75 : 0;
      effectsGain.gain.value = this.effectsEnabled ? 0.9 : 0;
      master.gain.value = this.volume;
      musicGain.connect(master);
      effectsGain.connect(master);
      master.connect(context.destination);
      this.context = context;
      this.master = master;
      this.musicGain = musicGain;
      this.effectsGain = effectsGain;
      return context;
    } catch {
      return null;
    }
  }

  start() {
    const context = this.ensureContext();
    if (!context) return;
    void context.resume();
    if (this.musicTimer === null) {
      this.playMusicChord();
      this.playAmbient();
      this.musicTimer = window.setInterval(() => this.playMusicChord(), 2750);
      this.ambientTimer = window.setInterval(() => this.playAmbient(), 9200);
    }
  }

  private playMusicChord() {
    const context = this.ensureContext();
    const gain = this.musicGain;
    if (!context || !gain || !this.musicEnabled || context.state === "closed") return;
    const roots = [196, 220, 174.61, 261.63, 220, 196, 146.83, 174.61];
    const root = roots[this.musicStep % roots.length];
    this.musicStep += 1;
    const now = context.currentTime;
    const chordGain = context.createGain();
    chordGain.gain.setValueAtTime(0.0001, now);
    chordGain.gain.exponentialRampToValueAtTime(0.115, now + 0.46);
    chordGain.gain.exponentialRampToValueAtTime(0.0001, now + 2.62);
    chordGain.connect(gain);
    const notes = [root, root * 1.25, root * 1.5, root * 2];
    notes.forEach((frequency, index) => {
      const oscillator = context.createOscillator();
      const noteGain = context.createGain();
      oscillator.type = index === 3 ? "sine" : "triangle";
      oscillator.frequency.value = frequency;
      noteGain.gain.value = index === 3 ? 0.18 : 0.23;
      oscillator.connect(noteGain);
      noteGain.connect(chordGain);
      oscillator.start(now + index * 0.035);
      oscillator.stop(now + 2.66);
    });
  }

  private playAmbient() {
    const context = this.ensureContext();
    if (!context || !this.musicGain || !this.musicEnabled || context.state === "closed") return;
    const now = context.currentTime;
    // The noise bed is generated once and reused — regenerating 120k+ samples
    // on the main thread every few seconds was a measurable stutter source.
    if (!this.ambientBuffer) {
      const length = Math.floor(context.sampleRate * 2.8);
      const buffer = context.createBuffer(1, length, context.sampleRate);
      const data = buffer.getChannelData(0);
      for (let i = 0; i < length; i += 1) {
        const t = i / length;
        const envelope = Math.sin(Math.PI * t) * 0.45;
        data[i] = (Math.random() * 2 - 1) * envelope;
      }
      this.ambientBuffer = buffer;
    }
    const buffer = this.ambientBuffer;
    const source = context.createBufferSource();
    const filter = context.createBiquadFilter();
    const gain = context.createGain();
    filter.type = "lowpass";
    filter.frequency.value = 520;
    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.linearRampToValueAtTime(0.014, now + 0.8);
    gain.gain.linearRampToValueAtTime(0.0001, now + 2.8);
    source.buffer = buffer;
    source.connect(filter);
    filter.connect(gain);
    gain.connect(this.musicGain);
    source.start(now);
  }

  setMusic(enabled: boolean) {
    this.musicEnabled = enabled;
    const context = this.context;
    const gain = this.musicGain;
    if (context && gain) {
      void context.resume();
      gain.gain.setTargetAtTime(enabled ? (this.cinematicQuiet ? 0.13 : 0.75) : 0, context.currentTime, 0.16);
    }
    if (enabled && this.musicTimer === null && context) this.start();
  }

  setCinematicQuiet(quiet: boolean) {
    this.cinematicQuiet = quiet;
    const context = this.context;
    if (context && this.musicGain) {
      this.musicGain.gain.setTargetAtTime(this.musicEnabled ? (quiet ? 0.13 : 0.75) : 0, context.currentTime, quiet ? 0.65 : 1.1);
    }
  }

  setEffects(enabled: boolean) {
    this.effectsEnabled = enabled;
    const context = this.context;
    if (context && this.effectsGain) {
      this.effectsGain.gain.setTargetAtTime(enabled ? 0.9 : 0, context.currentTime, 0.12);
    }
  }

  setVolume(volume: number) {
    this.volume = Math.min(1, Math.max(0, volume));
    const context = this.context;
    if (context && this.master) this.master.gain.setTargetAtTime(this.volume, context.currentTime, 0.12);
  }

  private tone(frequency: number, duration: number, type: OscillatorType = "sine", peak = 0.16, slide = 0) {
    const context = this.ensureContext();
    if (!context || !this.effectsGain || !this.effectsEnabled || context.state === "closed") return;
    void context.resume();
    const now = context.currentTime;
    const oscillator = context.createOscillator();
    const envelope = context.createGain();
    oscillator.type = type;
    oscillator.frequency.setValueAtTime(frequency, now);
    if (slide) oscillator.frequency.exponentialRampToValueAtTime(Math.max(30, frequency + slide), now + duration * 0.8);
    envelope.gain.setValueAtTime(0.0001, now);
    envelope.gain.exponentialRampToValueAtTime(Math.max(0.002, peak), now + 0.025);
    envelope.gain.exponentialRampToValueAtTime(0.0001, now + duration);
    oscillator.connect(envelope);
    envelope.connect(this.effectsGain);
    oscillator.start(now);
    oscillator.stop(now + duration + 0.04);
  }

  unlock() {
    this.start();
    this.tone(520, 0.35, "sine", 0.17, 260);
    window.setTimeout(() => this.tone(780, 0.56, "triangle", 0.12, 180), 110);
    window.setTimeout(() => this.tone(1046.5, 0.8, "sine", 0.08, 80), 230);
  }

  collect() {
    this.tone(720, 0.18, "sine", 0.12, 420);
    window.setTimeout(() => this.tone(960, 0.25, "triangle", 0.08, 150), 70);
  }

  success() {
    this.tone(523.25, 0.3, "sine", 0.12, 130);
    window.setTimeout(() => this.tone(659.25, 0.34, "sine", 0.12, 160), 95);
    window.setTimeout(() => this.tone(783.99, 0.5, "triangle", 0.1, 180), 190);
  }

  tap() {
    this.tone(440, 0.12, "sine", 0.055, 60);
  }

  footstep() {
    this.tone(112, 0.09, "sine", 0.038, -26);
  }

  wrong() {
    this.tone(240, 0.23, "triangle", 0.07, -45);
  }

  fireworks() {
    const context = this.ensureContext();
    if (!context || !this.effectsGain || !this.effectsEnabled || context.state === "closed") return;
    const now = context.currentTime;
    if (!this.burstBuffer) {
      const length = Math.floor(context.sampleRate * 0.65);
      const buffer = context.createBuffer(1, length, context.sampleRate);
      const data = buffer.getChannelData(0);
      for (let i = 0; i < length; i += 1) {
        const envelope = Math.pow(1 - i / length, 3.1);
        data[i] = (Math.random() * 2 - 1) * envelope;
      }
      this.burstBuffer = buffer;
    }
    const buffer = this.burstBuffer;
    const source = context.createBufferSource();
    const filter = context.createBiquadFilter();
    const gain = context.createGain();
    filter.type = "lowpass";
    filter.frequency.setValueAtTime(1600, now);
    filter.frequency.exponentialRampToValueAtTime(260, now + 0.62);
    gain.gain.value = 0.2;
    source.buffer = buffer;
    source.connect(filter);
    filter.connect(gain);
    gain.connect(this.effectsGain);
    source.start(now);
  }

  stop() {
    if (this.musicTimer !== null) {
      window.clearInterval(this.musicTimer);
      this.musicTimer = null;
    }
    if (this.ambientTimer !== null) {
      window.clearInterval(this.ambientTimer);
      this.ambientTimer = null;
    }
    if (this.context && this.context.state !== "closed") void this.context.close();
    this.context = null;
    this.master = null;
    this.musicGain = null;
    this.effectsGain = null;
    this.ambientBuffer = null;
    this.burstBuffer = null;
  }
}
