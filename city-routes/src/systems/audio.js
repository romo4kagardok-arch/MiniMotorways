// Звук: все эффекты и музыка синтезируются через Web Audio API — никаких
// внешних файлов и лицензионных ограничений. Музыка — спокойный
// генеративный эмбиент на пентатонике.

const PENTA = [0, 2, 4, 7, 9];
const midiToFreq = (m) => 440 * Math.pow(2, (m - 69) / 12);

export class AudioManager {
  constructor(settings) {
    this.settings = settings;
    this.ctx = null;
    this.available = !!(window.AudioContext || window.webkitAudioContext);
    this.last = new Map();
    this.musicWanted = false;
    this.musicTimer = null;
    this.nextBeat = 0;
    this.beat = 0;
    this.chord = 0;
  }

  _ensure() {
    if (!this.available) return null;
    if (!this.ctx) {
      const AC = window.AudioContext || window.webkitAudioContext;
      try {
        this.ctx = new AC();
      } catch {
        this.available = false;
        return null;
      }
      const ctx = this.ctx;
      this.master = ctx.createGain();
      this.master.gain.value = 0.9;
      this.master.connect(ctx.destination);
      this.sfx = ctx.createGain();
      this.sfx.connect(this.master);
      this.music = ctx.createGain();
      this.music.connect(this.master);
      this.reverb = ctx.createConvolver();
      this.reverb.buffer = this._impulse(2.4);
      this.reverbGain = ctx.createGain();
      this.reverbGain.gain.value = 0.35;
      this.reverb.connect(this.reverbGain);
      this.reverbGain.connect(this.master);
      this.noiseBuf = this._noiseBuffer();
      this.applyVolumes();
    }
    if (this.ctx.state === 'suspended') this.ctx.resume().catch(() => {});
    return this.ctx;
  }

  _impulse(seconds) {
    const ctx = this.ctx;
    const len = Math.floor(ctx.sampleRate * seconds);
    const buf = ctx.createBuffer(2, len, ctx.sampleRate);
    for (let c = 0; c < 2; c++) {
      const data = buf.getChannelData(c);
      for (let i = 0; i < len; i++) data[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / len, 2.6);
    }
    return buf;
  }

  _noiseBuffer() {
    const ctx = this.ctx;
    const buf = ctx.createBuffer(1, ctx.sampleRate * 0.5, ctx.sampleRate);
    const d = buf.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    return buf;
  }

  /** Вызывается при первом жесте пользователя (требование браузеров). */
  unlock() {
    const ctx = this._ensure();
    if (ctx && this.musicWanted) this._startScheduler();
  }

  applyVolumes() {
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    this.sfx.gain.setTargetAtTime(this.settings.sfxVolume * 0.9, t, 0.05);
    this.music.gain.setTargetAtTime(this.settings.musicVolume * 0.55, t, 0.2);
  }

  suspend() {
    if (this.ctx && this.ctx.state === 'running') this.ctx.suspend().catch(() => {});
  }

  resume() {
    if (this.ctx && this.ctx.state === 'suspended') this.ctx.resume().catch(() => {});
  }

  // --- Примитивы -------------------------------------------------------------

  _tone({ freq, type = 'sine', dur = 0.2, gain = 0.2, attack = 0.005, when = 0, slideTo = 0, dest = null, reverb = 0, filter = 0 }) {
    const ctx = this.ctx;
    const t0 = ctx.currentTime + when;
    const osc = ctx.createOscillator();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, t0);
    if (slideTo) osc.frequency.exponentialRampToValueAtTime(slideTo, t0 + dur);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t0);
    g.gain.exponentialRampToValueAtTime(gain, t0 + attack);
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
    let node = osc;
    if (filter) {
      const f = ctx.createBiquadFilter();
      f.type = 'lowpass';
      f.frequency.value = filter;
      osc.connect(f);
      node = f;
    }
    node.connect(g);
    g.connect(dest || this.sfx);
    if (reverb) {
      const s = ctx.createGain();
      s.gain.value = reverb;
      g.connect(s);
      s.connect(this.reverb);
    }
    osc.start(t0);
    osc.stop(t0 + dur + 0.05);
  }

  _noise({ dur = 0.1, gain = 0.15, freq = 1200, type = 'bandpass', when = 0 }) {
    const ctx = this.ctx;
    const t0 = ctx.currentTime + when;
    const src = ctx.createBufferSource();
    src.buffer = this.noiseBuf;
    const f = ctx.createBiquadFilter();
    f.type = type;
    f.frequency.value = freq;
    const g = ctx.createGain();
    g.gain.setValueAtTime(gain, t0);
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
    src.connect(f);
    f.connect(g);
    g.connect(this.sfx);
    src.start(t0);
    src.stop(t0 + dur + 0.02);
  }

  _rate(name, minGap) {
    const now = performance.now();
    const prev = this.last.get(name) || 0;
    if (now - prev < minGap) return false;
    this.last.set(name, now);
    return true;
  }

  // --- Эффекты ----------------------------------------------------------------

  play(name, opts = {}) {
    if (!this.available || this.settings.sfxVolume <= 0.001) return;
    const ctx = this._ensure();
    if (!ctx || ctx.state !== 'running') return;
    try {
      this._play(name, opts);
    } catch (err) {
      console.warn('Ошибка звука', err);
    }
  }

  _play(name, opts) {
    switch (name) {
      case 'tick': {
        if (!this._rate('tick', 35)) return;
        const step = Math.min(opts.step || 0, 24);
        this._tone({ freq: 520 * Math.pow(2, (PENTA[step % 5] + 12 * Math.floor(step / 5)) / 36), type: 'triangle', dur: 0.06, gain: 0.05 });
        this._noise({ dur: 0.03, gain: 0.03, freq: 3000 });
        break;
      }
      case 'build':
        this._tone({ freq: 220, slideTo: 150, dur: 0.16, gain: 0.12, type: 'sine' });
        this._noise({ dur: 0.08, gain: 0.05, freq: 900, type: 'lowpass' });
        break;
      case 'erase':
        this._noise({ dur: 0.2, gain: 0.1, freq: 700, type: 'lowpass' });
        this._tone({ freq: 180, slideTo: 90, dur: 0.18, gain: 0.08 });
        break;
      case 'spawn': {
        if (!this._rate('spawn', 120)) return;
        const base = 72 + PENTA[(opts.color || 0) % 5];
        this._tone({ freq: midiToFreq(base), dur: 0.35, gain: 0.07, reverb: 0.4 });
        this._tone({ freq: midiToFreq(base + 7), dur: 0.45, gain: 0.05, when: 0.08, reverb: 0.4 });
        break;
      }
      case 'arrive': {
        if (!this._rate('arrive', 70)) return;
        const note = 76 + PENTA[(opts.color || 0) % 5] + (opts.fast ? 12 : 0);
        this._tone({ freq: midiToFreq(note), type: 'triangle', dur: 0.22, gain: 0.06, reverb: 0.3 });
        break;
      }
      case 'pin':
        if (!this._rate('pin', 250)) return;
        this._tone({ freq: midiToFreq(84 + PENTA[(opts.color || 0) % 5]), dur: 0.08, gain: 0.018 });
        break;
      case 'warn':
        if (!this._rate('warn', 1500)) return;
        this._tone({ freq: 880, type: 'triangle', dur: 0.14, gain: 0.09, filter: 2500 });
        this._tone({ freq: 660, type: 'triangle', dur: 0.18, gain: 0.09, when: 0.16, filter: 2500 });
        break;
      case 'critical':
        if (!this._rate('critical', 2500)) return;
        for (let i = 0; i < 3; i++) this._tone({ freq: 990, type: 'square', dur: 0.09, gain: 0.04, when: i * 0.14, filter: 1800 });
        break;
      case 'honk':
        if (!this._rate('honk', 2600)) return;
        this._tone({ freq: 392, type: 'square', dur: 0.12, gain: 0.025, filter: 1200 });
        this._tone({ freq: 494, type: 'square', dur: 0.14, gain: 0.025, when: 0.13, filter: 1200 });
        break;
      case 'vanish':
        if (!this._rate('vanish', 300)) return;
        this._noise({ dur: 0.25, gain: 0.05, freq: 2400 });
        break;
      case 'reward':
        [0, 4, 7, 12].forEach((n, i) => this._tone({ freq: midiToFreq(72 + n), dur: 0.4, gain: 0.07, when: i * 0.09, reverb: 0.5 }));
        break;
      case 'unlock':
        [0, 7, 12, 16, 19].forEach((n, i) => this._tone({ freq: midiToFreq(76 + n), type: 'triangle', dur: 0.35, gain: 0.05, when: i * 0.07, reverb: 0.6 }));
        break;
      case 'goal':
        [0, 4, 7].forEach((n, i) => this._tone({ freq: midiToFreq(79 + n), dur: 0.3, gain: 0.06, when: i * 0.07, reverb: 0.4 }));
        break;
      case 'gameover':
        [7, 3, 0, -5].forEach((n, i) => this._tone({ freq: midiToFreq(64 + n), type: 'triangle', dur: 0.7, gain: 0.08, when: i * 0.22, reverb: 0.6 }));
        break;
      case 'click':
        if (!this._rate('click', 40)) return;
        this._tone({ freq: 1400, dur: 0.03, gain: 0.04, type: 'triangle' });
        break;
      case 'error':
        if (!this._rate('error', 400)) return;
        this._tone({ freq: 200, type: 'triangle', dur: 0.12, gain: 0.06, filter: 900 });
        break;
      default:
        break;
    }
  }

  // --- Музыка -----------------------------------------------------------------

  startMusic() {
    this.musicWanted = true;
    if (this.ctx && this.ctx.state === 'running') this._startScheduler();
  }

  stopMusic() {
    this.musicWanted = false;
    if (this.musicTimer) {
      clearInterval(this.musicTimer);
      this.musicTimer = null;
    }
  }

  _startScheduler() {
    if (this.musicTimer || !this.ctx) return;
    this.nextBeat = this.ctx.currentTime + 0.2;
    this.musicTimer = setInterval(() => this._schedule(), 200);
  }

  _schedule() {
    const ctx = this.ctx;
    if (!ctx || ctx.state !== 'running' || this.settings.musicVolume <= 0.001) {
      if (ctx) this.nextBeat = ctx.currentTime + 0.2;
      return;
    }
    const beatLen = 60 / 66;
    const chords = [[48, 55, 64, 71], [45, 52, 60, 67], [41, 48, 57, 64], [43, 50, 59, 62]];
    while (this.nextBeat < ctx.currentTime + 0.8) {
      const when = this.nextBeat - ctx.currentTime;
      const beatInBar = this.beat % 4;
      if (beatInBar === 0) {
        const chord = chords[this.chord % chords.length];
        for (const n of chord) {
          this._tone({ freq: midiToFreq(n), type: 'triangle', dur: beatLen * 4.4, gain: 0.03, attack: 0.9, when, dest: this.music, reverb: 0.5, filter: 1100 });
        }
        this._tone({ freq: midiToFreq(chord[0] - 12), type: 'sine', dur: beatLen * 3.5, gain: 0.05, attack: 0.2, when, dest: this.music });
        this.chord++;
      }
      if (Math.random() < 0.5) {
        const oct = Math.random() < 0.5 ? 72 : 84;
        const note = oct + PENTA[Math.floor(Math.random() * 5)];
        const off = Math.random() < 0.5 ? 0 : beatLen / 2;
        this._tone({ freq: midiToFreq(note), type: 'sine', dur: 1.1, gain: 0.025, attack: 0.01, when: when + off, dest: this.music, reverb: 0.7 });
      }
      this.beat++;
      this.nextBeat += beatLen;
    }
  }
}
