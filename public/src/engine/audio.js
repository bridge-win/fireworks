/**
 * Firework and bell acoustics, built only from field recordings (credits: contract.audio_credits):
 * the mortar's launch blast, the burst, its echo, crackling stars, and a great temple bell.
 * No launch or burst is ever dropped: when voices run out the oldest tail is faded instead.
 */
const NEAR = ["boom1", "boom2", "boom3", "boom4", "boom5", "boom6"], FAR = ["far1", "far2"], LAUNCH = ["launch1", "launch2"], CRACKLE = ["crackle1", "crackle2"];
const MAX_VOICES = 40, BELLS = 3, BELL_HOLD = 1.0, BELL_TAIL = 6.5;
const PENTATONIC = [1.0, 1.1225, 1.2599, 1.4983, 1.6818, 2.0, 2.2449, 2.5198, 2.9966, 3.3636];
const pick = (list) => list[Math.floor(Math.random() * list.length)];

export class PyroAudioEngine {
  constructor() {
    this.ctx = null;
    this.enabled = true;
    this.volume = 0.8;
    this.speedOfSound = true;
    this.samples = {};
    this.voices = [];
    this.bells = [];
    this._pending = [];
    this.onStateChange = null;
    this._files = Object.fromEntries([...NEAR, ...FAR, ...LAUNCH, ...CRACKLE, "bell"].map((name) => [name, fetch(`./audio/${name}.mp3`).then((r) => {
      if (!r.ok) throw new Error(`audio ${name}: HTTP ${r.status}`);
      return r.arrayBuffer();
    }).catch((err) => console.warn(err.message))]));
  }

  /** Creates/resumes the AudioContext and pre-decodes samples; call on load and inside gestures. */
  unlock() {
    if ("audioSession" in navigator) {
      try { navigator.audioSession.type = "playback"; } catch {}
    }
    if (!this.ctx) {
      const Ctx = window.AudioContext || window.webkitAudioContext;
      if (!Ctx) return false;
      this.ctx = new Ctx({ latencyHint: "interactive" });
      this.ctx.addEventListener("statechange", () => this._onStateChange());
      this._buildGraph();
    }
    if (this.ctx.state !== "running") {
      // A 1-sample silent kick helps legacy iOS Safari / WebViews enter "running" on the first gesture.
      try {
        const kick = this.ctx.createBufferSource();
        kick.buffer = this.ctx.createBuffer(1, 1, this.ctx.sampleRate);
        kick.connect(this.ctx.destination);
        kick.start(0);
      } catch {}
      this.ctx.resume().catch(() => {});
    }
    return true;
  }

  _onStateChange() {
    const ready = this.ready;
    if (ready && this._pending.length) {
      const now = performance.now();
      const jobs = this._pending.splice(0);
      for (const job of jobs) if (now - job.t < 600) job.fn();
    }
    this.onStateChange?.(ready);
  }

  _defer(fn) {
    if (!this.enabled || !this.ctx || this.ctx.state === "running") return false;
    this._pending.push({ t: performance.now(), fn });
    if (this._pending.length > 2) this._pending.shift();
    return true;
  }

  get ready() {
    return Boolean(this.enabled && this.ctx && this.ctx.state === "running");
  }

  /** Fireworks run through a compressor on their own bus; the bell bypasses it and can push them down. */
  _buildGraph() {
    const { ctx } = this;
    this.master = ctx.createGain();
    this.master.gain.value = this.enabled ? this.volume : 0;
    const limiter = ctx.createDynamicsCompressor();
    Object.entries({ threshold: -3, knee: 2, ratio: 20, attack: 0.002, release: 0.15 }).forEach(([k, v]) => { limiter[k].value = v; });
    this.master.connect(limiter).connect(ctx.destination);

    this.fireworks = ctx.createGain();
    const comp = ctx.createDynamicsCompressor();
    Object.entries({ threshold: -14, knee: 14, ratio: 5, attack: 0.003, release: 0.22 }).forEach(([k, v]) => { comp[k].value = v; });
    this.fireworks.connect(comp).connect(this.master);

    const reverb = ctx.createConvolver();
    reverb.buffer = this._openAir();
    this.space = ctx.createGain();
    this.space.gain.value = 0.4;
    this.space.connect(reverb).connect(this.fireworks);

    for (const [name, file] of Object.entries(this._files)) {
      file.then((data) => data && ctx.decodeAudioData(data)).then((buffer) => { if (buffer) this.samples[name] = buffer; })
        .catch((err) => console.warn(`audio ${name} could not be decoded`, err));
    }
  }

  /** Diffuse, dark reverberation of a wide valley. */
  _openAir() {
    const rate = this.ctx.sampleRate, buffer = this.ctx.createBuffer(2, rate * 3, rate);
    for (let c = 0; c < 2; c++) {
      const data = buffer.getChannelData(c);
      let y = 0;
      for (let i = 0; i < data.length; i++) {
        const t = i / rate;
        data[i] = y += ((Math.random() * 2 - 1) * Math.exp(-t * 2.1) * Math.min(1, t / 0.03) - y) * 0.09;
      }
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

  /** One recorded voice: source → low-pass → gain → pan → bus (+ space send). */
  _play(name, { at = 0, gain = 1, rate = 1, pan = 0, freq = 18000, send = 0.3, stopAfter = 0 } = {}) {
    const buffer = this.samples[name];
    if (!buffer) return;
    const { ctx } = this, source = ctx.createBufferSource(), filter = ctx.createBiquadFilter(), g = ctx.createGain(), p = ctx.createStereoPanner();
    const startAt = ctx.currentTime + at;
    source.buffer = buffer;
    source.playbackRate.value = rate;
    filter.type = "lowpass";
    filter.frequency.value = Math.min(freq, ctx.sampleRate * 0.45);
    p.pan.value = Math.max(-0.85, Math.min(0.85, pan));
    g.gain.setValueAtTime(gain, startAt);
    source.connect(filter).connect(g).connect(p).connect(this.fireworks);
    if (send) {
      const s = ctx.createGain();
      s.gain.value = send;
      p.connect(s).connect(this.space);
    }
    source.start(startAt);
    if (stopAfter > 0) {
      g.gain.exponentialRampToValueAtTime(0.0008, startAt + stopAfter);
      source.stop(startAt + stopAfter + 0.04);
    }
    this._track(source, g);
  }

  _delay(distance, near) {
    return this.speedOfSound ? Math.min(1.4, distance / 343) * (near ? 0.22 : 1) : 0;
  }

  /** The lifting charge firing the shell out of its mortar. The climb itself is silent, as it is from the crowd. */
  lift(opts = {}) {
    if (!this.ready) {
      if (opts.near) this._defer(() => this.lift(opts));
      return;
    }
    const { pan = 0, power = 0.3, distance = 300, near = false } = opts;
    this._play(pick(LAUNCH), { at: this._delay(distance, near), gain: (near ? 0.8 : 0.3) * (0.7 + power * 0.5), rate: (1.05 - power * 0.3) * (0.92 + Math.random() * 0.16), pan, freq: near ? 9000 : 3200, send: 0.18 });
  }

  /** Shell burst: sharp up close, air-absorbed thud far away, chest-deep weight for big shells, then the echo. */
  burst(opts = {}) {
    if (!this.ready) {
      if (opts.near) this._defer(() => this.burst(opts));
      return;
    }
    const { pan = 0, power = 0.35, distance = 300, near = false } = opts;
    const at = this._delay(distance, near), air = Math.exp(-distance / 420), rate = (1.24 - power * 0.6) * (0.94 + Math.random() * 0.12);
    const level = (near ? 1 : 0.52) * (0.5 + power * 0.62), name = pick(near ? NEAR.slice(2) : NEAR);
    this._play(name, { at, gain: level * 1.2, rate, pan, freq: near ? 15000 : 1500 + air * 9000, send: 0.3 });
    if (near || power > 0.5) this._play(name, { at, gain: level * (0.5 + power * 0.7), rate: rate * 0.5, pan: pan * 0.5, freq: 160, send: 0 });
    this._play(pick(FAR), { at: at + 0.32 + Math.random() * 0.3, gain: level * 0.32, rate: rate * 0.86, pan: -pan * 0.6, freq: 850, send: 0.4 });
  }

  /** Secondary sounds that follow a burst. */
  effect(kind, { pan = 0, distance = 300, near = false, gain = 1 }) {
    if (!this.ready) return;
    const at = this._delay(distance, near), level = gain * (near ? 1 : 0.55);
    if (kind === "crackle") this._play(pick(CRACKLE), { at, gain: 0.5 * level, rate: 0.85 + Math.random() * 0.3, pan, freq: near ? 14000 : 7000, send: 0.25 });
    else if (kind === "pops") for (let i = 0; i < 7; i++) this._play(pick(NEAR), { at: at + Math.random() * 0.6, gain: (0.12 + Math.random() * 0.16) * level, rate: 1.5 + Math.random() * 0.6, pan: pan + (Math.random() - 0.5) * 0.8, freq: 5200, send: 0.2 });
    else if (kind === "report") this.burst({ pan, distance, near, power: 0.35 * gain });
  }

  /** Great bell stroke with a compact ~6.5s tail. Fireworks duck while it speaks and return as it fades. */
  strikeBell(power = 0.5, level = 1) {
    const buffer = this.samples.bell;
    if (!this.ready || !buffer) return;
    const { ctx } = this, t = ctx.currentTime, source = ctx.createBufferSource(), filter = ctx.createBiquadFilter(), g = ctx.createGain();
    const peak = (0.75 + power * 0.45) * level;
    source.buffer = buffer;
    filter.type = "lowpass";
    filter.frequency.value = 1400 + power * 7000; // a soft stroke wakes fewer overtones
    g.gain.setValueAtTime(peak, t);
    g.gain.setValueAtTime(peak, t + BELL_HOLD);
    g.gain.exponentialRampToValueAtTime(Math.max(0.0008, peak * 0.005), t + BELL_TAIL - 0.5);
    g.gain.linearRampToValueAtTime(0, t + BELL_TAIL);
    source.connect(filter).connect(g).connect(this.master);
    source.start(t);
    source.stop(t + BELL_TAIL + 0.05);
    const bell = { source, gain: g };
    this.bells.push(bell);
    source.onended = () => { this.bells = this.bells.filter((b) => b !== bell); };
    if (this.bells.length > BELLS) {
      const old = this.bells.shift();
      old.gain.gain.cancelScheduledValues(t);
      old.gain.gain.setValueAtTime(Math.max(0.0001, old.gain.gain.value), t);
      old.gain.gain.setTargetAtTime(0, t, 0.15);
      try { old.source.stop(t + 0.6); } catch {}
    }
    const duck = this.fireworks.gain;
    duck.cancelScheduledValues(t);
    duck.setTargetAtTime(0.16, t, 0.03);
    duck.setTargetAtTime(1, t + 2.5, 1.1);
  }

  /** Real bell sample tuned to pentatonic ratios for blessing chain combos (no oscillator synthesis). */
  chime(step = 0, pan = 0, power = 0.5) {
    if (!this.ready || !this.samples.bell) return;
    const rate = PENTATONIC[Math.min(PENTATONIC.length - 1, Math.max(0, step))] * 1.5;
    this._play("bell", { gain: 0.24 + power * 0.16, rate, pan, freq: 6400, send: 0.45, stopAfter: 1.4 });
  }

  /** Layered recorded temple bell resonance when entering Yongle Bell Zone mode. */
  zoneChord() {
    if (!this.ready || !this.samples.bell) return;
    [1.0, 1.4983, 2.0, 2.5198].forEach((rate, i) => {
      this._play("bell", { at: i * 0.06, gain: 0.26 - i * 0.03, rate, pan: (i - 1.5) * 0.25, freq: 5200, send: 0.5, stopAfter: 3.2 });
    });
  }
}
