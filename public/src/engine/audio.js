/**
 * Procedural Web Audio Pyrotechnic Synthesizer — fireworks.xvis.cc
 * Zero external audio assets; synthesizes realistic launch thump, ascent hiss,
 * high-altitude pressure-wave boom, stereo panning, outdoor reverb, bismuth crackle,
 * and optional 343 m/s speed-of-sound propagation delay.
 */

export class PyroAudioEngine {
  constructor() {
    this.ctx = null;
    this.masterGain = null;
    this.reverbNode = null;
    this.reverbGain = null;
    this.noiseBuffer = null;
    this.enabled = true;
    this.volume = 0.72;
    this.speedOfSound = false;
  }

  unlock() {
    if (!this.ctx) {
      const AudioCtx = window.AudioContext || window.webkitAudioContext;
      if (!AudioCtx) return false;
      this.ctx = new AudioCtx();

      this.masterGain = this.ctx.createGain();
      this.masterGain.gain.value = this.enabled ? this.volume : 0;

      // Soft dynamics compressor prevents clipping during Grand Salvo
      const comp = this.ctx.createDynamicsCompressor();
      comp.threshold.value = -10;
      comp.knee.value = 18;
      comp.ratio.value = 6;
      comp.attack.value = 0.004;
      comp.release.value = 0.18;

      this.masterGain.connect(comp);
      comp.connect(this.ctx.destination);

      // Procedural outdoor waterfront reverb impulse response (2.4s)
      this.reverbNode = this.ctx.createConvolver();
      this.reverbNode.buffer = this._createOutdoorReverb(2.4, 2.8);
      this.reverbGain = this.ctx.createGain();
      this.reverbGain.gain.value = 0.36;
      this.reverbNode.connect(this.reverbGain);
      this.reverbGain.connect(this.masterGain);

      this.noiseBuffer = this._createNoiseBuffer(2.0);
    }

    if (this.ctx.state === "suspended") {
      this.ctx.resume().catch(() => {});
    }
    return true;
  }

  setEnabled(enabled) {
    this.enabled = Boolean(enabled);
    if (this.masterGain && this.ctx) {
      this.masterGain.gain.setTargetAtTime(
        this.enabled ? this.volume : 0,
        this.ctx.currentTime,
        0.04,
      );
    }
  }

  setVolume(vol) {
    this.volume = Math.max(0, Math.min(1, Number(vol)));
    if (this.masterGain && this.ctx && this.enabled) {
      this.masterGain.gain.setTargetAtTime(
        this.volume,
        this.ctx.currentTime,
        0.04,
      );
    }
  }

  setSpeedOfSound(flag) {
    this.speedOfSound = Boolean(flag);
  }

  _createNoiseBuffer(durationSec) {
    const length = Math.floor(this.ctx.sampleRate * durationSec);
    const buffer = this.ctx.createBuffer(1, length, this.ctx.sampleRate);
    const data = buffer.getChannelData(0);
    let lastOut = 0;
    for (let i = 0; i < length; i++) {
      const white = Math.random() * 2 - 1;
      // Blend white + slightly warm brown noise for richer pyrotechnic texture
      lastOut = (lastOut + 0.04 * white) / 1.04;
      data[i] = white * 0.65 + lastOut * 2.2;
    }
    return buffer;
  }

  _createOutdoorReverb(durationSec, decay) {
    const rate = this.ctx.sampleRate;
    const length = Math.floor(rate * durationSec);
    const impulse = this.ctx.createBuffer(2, length, rate);
    for (let ch = 0; ch < 2; ch++) {
      const channel = impulse.getChannelData(ch);
      for (let i = 0; i < length; i++) {
        const env = Math.pow(1 - i / length, decay);
        // Subtle early skyline reflections around 40-140ms
        const reflection = i % 1800 < 20 ? 1.35 : 1.0;
        channel[i] = (Math.random() * 2 - 1) * env * reflection * 0.55;
      }
    }
    return impulse;
  }

  _createPanner(pan) {
    if (typeof this.ctx.createStereoPanner === "function") {
      const p = this.ctx.createStereoPanner();
      p.pan.value = Math.max(-0.9, Math.min(0.9, pan));
      return p;
    }
    return this.masterGain;
  }

  /** Mortar launch thump (60–110 Hz) + ascending hiss */
  playLaunch(pan = 0, isMega = false) {
    if (!this.enabled || !this.ctx || this.ctx.state !== "running") return;
    const now = this.ctx.currentTime;
    const panner = this._createPanner(pan);
    if (panner !== this.masterGain) panner.connect(this.masterGain);

    // 1. Mortar tube chest thump
    const osc = this.ctx.createOscillator();
    const oscGain = this.ctx.createGain();
    osc.type = "triangle";
    osc.frequency.setValueAtTime(isMega ? 105 : 125, now);
    osc.frequency.exponentialRampToValueAtTime(42, now + 0.14);
    oscGain.gain.setValueAtTime(isMega ? 0.32 : 0.18, now);
    oscGain.gain.exponentialRampToValueAtTime(0.001, now + 0.16);
    osc.connect(oscGain);
    oscGain.connect(panner);
    osc.start(now);
    osc.stop(now + 0.18);

    // 2. Ascending tail hiss
    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuffer;
    const filter = this.ctx.createBiquadFilter();
    filter.type = "bandpass";
    filter.frequency.setValueAtTime(1400, now);
    filter.frequency.exponentialRampToValueAtTime(2800, now + 0.45);
    filter.Q.value = 2.4;

    const hissGain = this.ctx.createGain();
    hissGain.gain.setValueAtTime(0.001, now);
    hissGain.gain.linearRampToValueAtTime(isMega ? 0.1 : 0.055, now + 0.08);
    hissGain.gain.exponentialRampToValueAtTime(0.001, now + 0.55);

    src.connect(filter);
    filter.connect(hissGain);
    hissGain.connect(panner);
    src.start(now);
    src.stop(now + 0.6);
  }

  /** High-altitude shell detonation + reverb + optional crackle/crossette pops */
  playExplosion({
    pan = 0,
    scale = 1.0,
    distanceMeters = 180,
    shellType = "chrysanthemum",
    crackleIntensity = 0.5,
  } = {}) {
    if (!this.enabled || !this.ctx || this.ctx.state !== "running") return;

    const delay = this.speedOfSound ? Math.min(1.2, distanceMeters / 343) : 0;
    const t0 = this.ctx.currentTime + delay;
    const panner = this._createPanner(pan);
    if (panner !== this.masterGain) {
      panner.connect(this.masterGain);
      panner.connect(this.reverbNode);
    }

    const strength = Math.min(1.6, Math.max(0.55, scale));

    // 1. Sub-bass pressure wave (36-85 Hz)
    const subOsc = this.ctx.createOscillator();
    const subGain = this.ctx.createGain();
    subOsc.type = "sine";
    subOsc.frequency.setValueAtTime(86 - strength * 12, t0);
    subOsc.frequency.exponentialRampToValueAtTime(28, t0 + 0.42 * strength);
    subGain.gain.setValueAtTime(0.45 * strength, t0);
    subGain.gain.exponentialRampToValueAtTime(0.001, t0 + 0.52 * strength);
    subOsc.connect(subGain);
    subGain.connect(panner);
    subOsc.start(t0);
    subOsc.stop(t0 + 0.55 * strength);

    // 2. Broadband burst crack + atmospheric lowpass roll-off
    const noise = this.ctx.createBufferSource();
    noise.buffer = this.noiseBuffer;
    const lp = this.ctx.createBiquadFilter();
    lp.type = "lowpass";
    const cutoff =
      shellType === "auspicious_cloud" || shellType === "jellyfish"
        ? 950
        : Math.max(700, 2600 - distanceMeters * 4);
    lp.frequency.setValueAtTime(cutoff, t0);
    lp.frequency.exponentialRampToValueAtTime(220, t0 + 0.9 * strength);

    const nGain = this.ctx.createGain();
    nGain.gain.setValueAtTime(0.001, t0);
    nGain.gain.linearRampToValueAtTime(0.52 * strength, t0 + 0.008);
    nGain.gain.exponentialRampToValueAtTime(0.001, t0 + 0.95 * strength);

    noise.connect(lp);
    lp.connect(nGain);
    nGain.connect(panner);
    noise.start(t0);
    noise.stop(t0 + 1.05 * strength);

    // 3. Crossette secondary crisp pops
    if (shellType === "crossette") {
      this._scheduleMicroPops(t0 + 0.36, 10, 0.28, 1200, 0.14 * strength, panner);
    }

    // 4. Bismuth-oxide crackle / shimmering hiss
    const shouldCrackle =
      shellType === "crackle" ||
      shellType === "kamuro" ||
      shellType === "gate_of_heaven" ||
      (crackleIntensity > 0.35 && Math.random() < crackleIntensity * 0.65);

    if (shouldCrackle && crackleIntensity > 0.05) {
      const count = Math.round(
        (shellType === "crackle" ? 32 : 16) * (0.4 + crackleIntensity),
      );
      this._scheduleMicroPops(
        t0 + 0.28,
        count,
        0.95,
        3600,
        0.09 * strength * (0.5 + crackleIntensity * 0.6),
        panner,
      );
    }
  }

  _scheduleMicroPops(startTime, count, spreadSec, freqHz, peakGain, dest) {
    for (let i = 0; i < count; i++) {
      const offset = startTime + Math.random() * spreadSec;
      const src = this.ctx.createBufferSource();
      src.buffer = this.noiseBuffer;

      const bp = this.ctx.createBiquadFilter();
      bp.type = "bandpass";
      bp.frequency.value = freqHz * (0.7 + Math.random() * 0.7);
      bp.Q.value = 3.2;

      const g = this.ctx.createGain();
      g.gain.setValueAtTime(0.0001, offset);
      g.gain.linearRampToValueAtTime(peakGain * (0.5 + Math.random() * 0.6), offset + 0.003);
      g.gain.exponentialRampToValueAtTime(0.0001, offset + 0.032);

      src.connect(bp);
      bp.connect(g);
      g.connect(dest);
      src.start(offset, Math.random() * 0.6, 0.04);
    }
  }
}
