/**
 * Firework and bell acoustics. Bursts use real public-domain recordings (see contract.audio_credits)
 * layered with synthesised pressure waves; lift, ascent, crackle and the bell are synthesised.
 * Every lift-off and every burst is audible: when voices run out the oldest tail is faded, never the new sound.
 */
const NEAR = ["boom1", "boom2", "boom3", "boom4", "boom5", "boom6"], FAR = ["far1", "far2"];
const MAX_VOICES = 56;
// Within the measured range of the Yongle Bell: 22 Hz lowest, main partials below 400 Hz, highest above 860 Hz.
const BELL = [[22, 0.5, 34], [57, 0.62, 30], [88, 0.75, 27], [131, 1, 24], [168, 0.72, 18], [208, 0.8, 15], [262, 0.62, 11], [311, 0.5, 8.5], [377, 0.36, 6], [466, 0.24, 4], [590, 0.17, 2.4], [733, 0.11, 1.5], [862, 0.08, 1]];
const pick = (list) => list[Math.floor(Math.random() * list.length)];

export class PyroAudioEngine {
  constructor() {
    this.ctx = null;
    this.enabled = true;
    this.volume = 0.8;
    this.speedOfSound = true;
    this.samples = {};
    this.voices = [];
    this._files = Object.fromEntries([...NEAR, ...FAR].map((name) => [name, fetch(`./audio/${name}.mp3`).then((r) => {
      if (!r.ok) throw new Error(`audio ${name}: HTTP ${r.status}`);
      return r.arrayBuffer();
    }).catch((err) => console.warn(err.message))]));
  }

  /** Must run inside a user gesture. */
  unlock() {
    try { if (navigator.audioSession) navigator.audioSession.type = "playback"; } catch { /* unsupported */ }
    if (!this.ctx) {
      const Ctx = window.AudioContext || window.webkitAudioContext;
      if (!Ctx) return false;
      this.ctx = new Ctx({ latencyHint: "interactive" });
      this._buildGraph();
    }
    if (this.ctx.state !== "running") this.ctx.resume().catch(() => {});
    return true;
  }

  get ready() {
    return Boolean(this.enabled && this.ctx && this.ctx.state === "running");
  }

  _buildGraph() {
    const { ctx } = this;
    this.master = ctx.createGain();
    this.master.gain.value = this.enabled ? this.volume : 0;
    const comp = ctx.createDynamicsCompressor();
    comp.threshold.value = -14;
    comp.knee.value = 14;
    comp.ratio.value = 5;
    comp.attack.value = 0.003;
    comp.release.value = 0.22;
    this.master.connect(comp).connect(ctx.destination);

    const reverb = ctx.createConvolver();
    reverb.buffer = this._render(3, 2, (t) => (Math.random() * 2 - 1) * Math.exp(-t * 2.1) * (t < 0.03 ? t / 0.03 : 1), 0.09);
    this.space = ctx.createGain();
    this.space.gain.value = 0.5;
    this.space.connect(reverb).connect(this.master);

    this.noise = this._render(2, 1, () => Math.random() * 2 - 1);
    this.crackles = [0, 1, 2].map(() => this._renderCrackle(2.6, 210));
    for (const [name, file] of Object.entries(this._files)) {
      file.then((data) => data && ctx.decodeAudioData(data)).then((buffer) => { if (buffer) this.samples[name] = buffer; })
        .catch((err) => console.warn(`audio ${name} could not be decoded`, err));
    }
    setTimeout(() => { this.bell = this._renderBell(); }, 60);
  }

  /** Render fn(t) into a buffer; `smooth` applies a one-pole low-pass. */
  _render(seconds, channels, fn, smooth = 1) {
    const rate = this.ctx.sampleRate, buffer = this.ctx.createBuffer(channels, Math.floor(rate * seconds), rate);
    for (let c = 0; c < channels; c++) {
      const data = buffer.getChannelData(c);
      let y = 0;
      for (let i = 0; i < data.length; i++) data[i] = y += (fn(i / rate) - y) * smooth;
    }
    return buffer;
  }

  /** Bismuth "dragon eggs": hundreds of 1–4 ms micro-explosions, dense then thinning out. */
  _renderCrackle(seconds, pops) {
    const rate = this.ctx.sampleRate, buffer = this.ctx.createBuffer(1, Math.floor(rate * seconds), rate), data = buffer.getChannelData(0);
    for (let p = 0; p < pops; p++) {
      const start = Math.floor(Math.random() ** 1.5 * (seconds - 0.1) * rate), len = Math.floor(rate * (0.004 + Math.random() * 0.012));
      const gain = 0.12 + Math.random() ** 3 * 0.75, decay = 5 / len, tone = 0.25 + Math.random() * 0.6;
      let y = 0;
      for (let i = 0; i < len; i++) data[start + i] += (y += ((Math.random() * 2 - 1) - y) * tone) * gain * Math.exp(-i * decay);
    }
    return buffer;
  }

  /** Additive bell: each partial is a slightly split pair, giving the slow beating of a great bronze bell. */
  _renderBell() {
    const rate = 22050, seconds = 32, n = rate * seconds, buffer = this.ctx.createBuffer(2, n, rate);
    for (let c = 0; c < 2; c++) {
      const data = buffer.getChannelData(c);
      BELL.forEach(([freq, gain, tau], k) => {
        for (const [split, share] of [[0, 0.62], [0.18 + k * 0.075, 0.38]]) {
          const w = (2 * Math.PI * (freq + split)) / rate, coef = 2 * Math.cos(w) * Math.exp(-1 / (tau * 0.42 * rate)), damp = Math.exp(-2 / (tau * 0.42 * rate));
          const phase = c * 0.5 * (k % 3);
          let y1 = Math.sin(phase - w), y2 = Math.sin(phase - 2 * w);
          for (let i = 0; i < n; i++) {
            const y = coef * y1 - damp * y2;
            y2 = y1;
            y1 = y;
            data[i] += y * gain * share * 0.17;
          }
        }
      });
      for (let i = 0; i < 90; i++) data[i] *= i / 90;
      for (let i = 0; i < rate * 3; i++) data[n - 1 - i] *= i / (rate * 3);
    }
    return buffer;
  }

  setEnabled(enabled) {
    this.enabled = Boolean(enabled);
    this.master?.gain.setTargetAtTime(this.enabled ? this.volume : 0, this.ctx.currentTime, 0.04);
  }

  setVolume(volume) {
    this.volume = Math.min(1, Math.max(0, Number(volume)));
    if (this.enabled) this.master?.gain.setTargetAtTime(this.volume, this.ctx.currentTime, 0.04);
  }

  setSpeedOfSound(flag) {
    this.speedOfSound = Boolean(flag);
  }

  _track(source, gain) {
    const voice = { source, gain };
    this.voices.push(voice);
    source.onended = () => { this.voices = this.voices.filter((v) => v !== voice); };
    if (this.voices.length > MAX_VOICES) {
      const old = this.voices.shift(), t = this.ctx.currentTime;
      old.gain.gain.cancelScheduledValues(t);
      old.gain.gain.setTargetAtTime(0, t, 0.03);
      old.source.stop(t + 0.15);
    }
  }

  /** One buffer voice: source → filter → gain → pan → master (+ space send). */
  _play(buffer, { at = 0, gain = 1, rate = 1, pan = 0, type = "lowpass", freq = 18000, q = 0.7, send = 0.3, offset = 0, length, shape } = {}) {
    if (!buffer) return null;
    const { ctx } = this, t = ctx.currentTime + at;
    const source = ctx.createBufferSource(), filter = ctx.createBiquadFilter(), g = ctx.createGain(), p = ctx.createStereoPanner();
    source.buffer = buffer;
    source.playbackRate.value = rate;
    filter.type = type;
    filter.frequency.value = Math.min(freq, ctx.sampleRate * 0.45);
    filter.Q.value = q;
    p.pan.value = Math.max(-0.85, Math.min(0.85, pan));
    if (shape) shape(g.gain, filter.frequency, t);
    else g.gain.value = gain;
    source.connect(filter).connect(g).connect(p).connect(this.master);
    if (send) {
      const s = ctx.createGain();
      s.gain.value = send;
      p.connect(s).connect(this.space);
    }
    source.start(t, offset);
    if (length) source.stop(t + length);
    this._track(source, g);
    return source;
  }

  _tone(type, t, length, shape, pan = 0) {
    const { ctx } = this, osc = ctx.createOscillator(), g = ctx.createGain(), p = ctx.createStereoPanner();
    osc.type = type;
    p.pan.value = pan;
    shape(osc.frequency, g.gain, t);
    osc.connect(g).connect(p).connect(this.master);
    osc.start(t);
    osc.stop(t + length);
    this._track(osc, g);
  }

  _delay(distance, near) {
    return this.speedOfSound ? Math.min(1.4, distance / 343) * (near ? 0.22 : 1) : 0;
  }

  /**
   * Lift-off: hollow mortar "thoomp", then the shell tearing upward until it bursts.
   * `whistle` 0..1 adds the classic rising-and-falling screech.
   */
  lift({ pan = 0, power = 0.3, ascent = 1.6, distance = 300, near = false, whistle = 0 }) {
    if (!this.ready) return;
    const at = this._delay(distance, near), t = this.ctx.currentTime + at, level = near ? 1 : 0.55;
    this._tone("sine", t, 0.34, (f, g) => {
      f.setValueAtTime(150 - power * 40, t);
      f.exponentialRampToValueAtTime(42, t + 0.16);
      g.setValueAtTime(0.0001, t);
      g.exponentialRampToValueAtTime((0.5 + power * 0.4) * level, t + 0.006);
      g.exponentialRampToValueAtTime(0.0001, t + 0.32);
    }, pan);
    this._play(this.samples.boom6 || this.noise, { at, gain: (0.42 + power * 0.3) * level, rate: 1.5 - power * 0.4, pan, freq: 620, send: 0.12, length: 0.5 });
    this._play(this.noise, { // air rushing past the shell, fading as it climbs away
      at: at + 0.02, pan, type: "bandpass", q: 1.1, send: 0.14, offset: Math.random(), length: ascent + 0.1,
      shape: (g, f, s) => {
        f.setValueAtTime(700, s);
        f.exponentialRampToValueAtTime(2600, s + ascent * 0.45);
        f.exponentialRampToValueAtTime(1500, s + ascent);
        g.setValueAtTime(0.0001, s);
        g.exponentialRampToValueAtTime((0.2 + power * 0.14) * level, s + 0.07);
        g.exponentialRampToValueAtTime(0.012, s + ascent);
        g.linearRampToValueAtTime(0.0001, s + ascent + 0.08);
      },
    });
    if (whistle > 0) {
      const base = 1500 + Math.random() * 700;
      this._tone("triangle", t + 0.05, ascent, (f, g, s) => {
        f.setValueAtTime(base, s);
        for (let i = 1; i <= 14; i++) {
          const u = i / 14;
          f.linearRampToValueAtTime(base * (1 + Math.sin(u * Math.PI * 0.8) * 1.05) * (1 + (i % 2 ? 0.02 : -0.02)), s + ascent * u);
        }
        g.setValueAtTime(0.0001, s);
        g.exponentialRampToValueAtTime(0.055 * whistle * level, s + 0.12);
        g.exponentialRampToValueAtTime(0.0001, s + ascent - 0.02);
      }, pan);
    }
  }

  /** Shell burst: sharp crack up close, air-absorbed thud far away, then the echo off the city. */
  burst({ pan = 0, power = 0.35, distance = 300, near = false, tone = 0 }) {
    if (!this.ready) return;
    const at = this._delay(distance, near), t = this.ctx.currentTime + at;
    const air = Math.exp(-distance / 420), rate = (1.24 - power * 0.6 + tone) * (0.94 + Math.random() * 0.12);
    const level = (near ? 1 : 0.62) * (0.5 + power * 0.62);
    this._play(this.samples[pick(near ? NEAR.slice(2) : NEAR)] || this.noise, {
      at, gain: level * 1.15, rate, pan, freq: near ? 15000 : 1500 + air * 9000, send: 0.32, length: this.samples.boom1 ? undefined : 0.4,
    });
    if (near || power > 0.5) this._play(this.noise, { // leading edge of the blast wave
      at, pan, type: "highpass", freq: 900, send: 0.1, offset: Math.random(), length: 0.09,
      shape: (g, f, s) => { g.setValueAtTime(level * 0.55, s); g.exponentialRampToValueAtTime(0.0001, s + 0.07); },
    });
    const length = 0.45 + power * 1.15;
    this._tone("sine", t, length, (f, g) => { // chest-felt pressure
      f.setValueAtTime(92 - power * 26, t);
      f.exponentialRampToValueAtTime(27, t + length * 0.8);
      g.setValueAtTime(level * (0.4 + power * 0.65), t);
      g.exponentialRampToValueAtTime(0.0001, t + length);
    }, pan * 0.5);
    this._play(this.samples[pick(FAR)], { at: at + 0.32 + Math.random() * 0.3, gain: level * 0.36, rate: rate * 0.86, pan: -pan * 0.6, freq: 850, send: 0.45 });
  }

  /** Secondary effects that follow a burst. */
  effect(kind, { pan = 0, distance = 300, near = false, gain = 1 }) {
    if (!this.ready) return;
    const at = this._delay(distance, near), level = gain * (near ? 1 : 0.6);
    if (kind === "crackle") {
      for (const d of [0, 0.35]) this._play(pick(this.crackles), { at: at + d, gain: 0.55 * level, rate: 0.85 + Math.random() * 0.35, pan: pan + (d ? 0.25 : -0.15), type: "highpass", freq: 700, send: 0.22 });
    } else if (kind === "pops") {
      for (let i = 0; i < 11; i++) this._play(this.samples[pick(NEAR)], { at: at + Math.random() * 0.6, gain: (0.12 + Math.random() * 0.16) * level, rate: 1.7 + Math.random() * 0.9, pan: pan + (Math.random() - 0.5) * 0.8, freq: 5200, send: 0.2, length: 0.4 });
    } else if (kind === "whirl") {
      this._play(this.noise, {
        at, pan, type: "bandpass", q: 3, send: 0.25, length: 1.9,
        shape: (g, f, s) => {
          g.setValueAtTime(0.0001, s);
          for (let i = 0; i < 46; i++) {
            const u = i / 46;
            g.linearRampToValueAtTime(0.32 * level * (1 - u) * (i % 2 ? 1 : 0.18), s + 0.04 + u * 1.8);
            f.linearRampToValueAtTime(1500 + (i % 2 ? 700 : 0) - u * 500, s + 0.04 + u * 1.8);
          }
          g.linearRampToValueAtTime(0.0001, s + 1.88);
        },
      });
    } else if (kind === "report") this.burst({ pan, distance, near, power: 0.35 * gain, tone: 0.35 });
  }

  /** Fuse under the finger: a spitting hiss whose pitch rises with charge. Returns a handle. */
  fuse(pan = 0) {
    if (!this.ready) return null;
    const { ctx } = this, source = ctx.createBufferSource(), f = ctx.createBiquadFilter(), g = ctx.createGain(), p = ctx.createStereoPanner();
    source.buffer = this.crackles[0];
    source.loop = true;
    source.playbackRate.value = 1.3;
    f.type = "bandpass";
    f.frequency.value = 2200;
    f.Q.value = 0.8;
    g.gain.value = 0;
    p.pan.value = pan;
    source.connect(f).connect(g).connect(p).connect(this.master);
    source.start(0, Math.random());
    return {
      set: (power) => {
        const t = ctx.currentTime;
        g.gain.setTargetAtTime(0.1 + power * 0.42, t, 0.05);
        f.frequency.setTargetAtTime(2200 + power * 4200, t, 0.05);
        source.playbackRate.setTargetAtTime(1.3 + power * 1.5, t, 0.05);
      },
      stop: () => {
        g.gain.setTargetAtTime(0, ctx.currentTime, 0.025);
        source.stop(ctx.currentTime + 0.2);
      },
    };
  }

  /** Great bell stroke; harder strokes are louder and brighter. */
  strikeBell(power = 0.5, level = 1) {
    if (!this.ready || !this.bell) return;
    const pan = -0.25, gain = (0.45 + power * 0.6) * level;
    this._play(this.bell, { gain, pan, freq: 420 + power * 1900, q: 0.4, send: 0.3 });
    this._play(this.noise, { // log on bronze
      pan, freq: 480 + power * 500, send: 0.25, offset: Math.random(), length: 0.16,
      shape: (g, f, s) => { g.setValueAtTime(gain * 0.75, s); g.exponentialRampToValueAtTime(0.0001, s + 0.14); },
    });
  }

  /** Quantized pentatonic chime for blessing chain combos (C5..A6). */
  chime(step = 0, pan = 0, power = 0.5) {
    if (!this.ready) return;
    const scale = [523.25, 587.33, 659.25, 783.99, 880, 1046.5, 1174.66, 1318.51, 1567.98, 1760];
    const freq = scale[Math.min(scale.length - 1, Math.max(0, step))];
    const t = this.ctx.currentTime, lvl = 0.14 + power * 0.12;
    this._tone("sine", t, 0.95, (f, g) => {
      f.setValueAtTime(freq, t);
      g.setValueAtTime(0.0001, t);
      g.exponentialRampToValueAtTime(lvl, t + 0.008);
      g.exponentialRampToValueAtTime(0.0001, t + 0.92);
    }, pan);
    this._tone("triangle", t, 0.45, (f, g) => {
      f.setValueAtTime(freq * 2, t);
      g.setValueAtTime(0.0001, t);
      g.exponentialRampToValueAtTime(lvl * 0.28, t + 0.006);
      g.exponentialRampToValueAtTime(0.0001, t + 0.42);
    }, pan);
  }

  /** Warm resonant pentatonic chord when entering Yongle Bell Zone mode. */
  zoneChord() {
    if (!this.ready) return;
    const t = this.ctx.currentTime;
    [130.81, 196.0, 293.66, 440.0, 659.25].forEach((freq, i) => {
      this._tone("sine", t + i * 0.045, 2.8, (f, g) => {
        f.setValueAtTime(freq, t + i * 0.045);
        g.setValueAtTime(0.0001, t + i * 0.045);
        g.exponentialRampToValueAtTime(0.11 - i * 0.012, t + i * 0.045 + 0.06);
        g.exponentialRampToValueAtTime(0.0001, t + i * 0.045 + 2.75);
      }, (i - 2) * 0.22);
    });
  }
}
