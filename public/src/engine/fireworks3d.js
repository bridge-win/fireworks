/**
 * Stage director: camera, launches, choreography, press-to-charge shells and the bell.
 * One simulation clock drives picture and sound together.
 */
import * as THREE from "three";
import { PyroSystem, FX, FLASHES } from "./pyro.js";
import { NightWorld } from "./world.js";
import { HdrPipeline } from "./post.js";
import { YongleBell } from "./bell.js";
import { detonate, detonateText, glyphPoints, hdr, GROUND } from "./shells.js";

const METERS = 3; // one world unit
const REBASE = 900; // seconds before GPU time is rebased to keep float precision
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const lerp = (a, b, t) => a + (b - a) * t;
const rand = (a, b) => a + Math.random() * (b - a);

export class Fireworks3DEngine {
  constructor({ container, contract, audio, onSceneError }) {
    this.container = container;
    this.audio = audio;
    this.onSceneError = onSceneError;
    this.shells = new Map(contract.shells.map((s) => [s.id, s]));
    this.blessings = contract.blessing_messages;
    this.config = {
      activeShellIds: contract.shells.map((s) => s.id), palette: null, launchRate: 1, burstScale: 1, trailFactor: 1,
      gravityFactor: 1, crackleIntensity: 0.6, calmMode: false, autoLaunch: true, orbitTour: false,
    };
    const coarse = matchMedia("(pointer: coarse)").matches;
    this.mobile = coarse || Math.min(innerWidth, innerHeight) < 560;
    this.maxRatio = 2;
    this.quality = 1;
    this.time = 0;
    this.slow = 0;
    this.hitstop = 0;
    this.zoneActive = false;
    this.shake = 0;
    this.kickX = 0;
    this.kickY = 0;
    this.game = null;
    this.events = [];
    this.flashes = Array.from({ length: FLASHES }, () => ({ t: -99, x: 0, y: -999, z: 0, c: [0, 0, 0], decay: 5 }));
    this.presses = new Set();
    this.rotation = this.handRotation = 0;
    this.inHand = null; // effect the visitor picked for their own presses
    this.beat = 0;
    this.nextBeat = 0.4;
    this.blessing = 0;
    this.quietUntil = 0;
    this.yaw = this.targetYaw = this.bellYaw = 0;
    this.pitch = this.targetPitch = 0;
    this.walkX = this.targetWalkX = 0;
    this.walkY = this.targetWalkY = 0;
    this.walkZ = this.targetWalkZ = 0;
    this.closeUp = this.targetCloseUp = 0; // 0 = whole sky, 1 = beside the bell
    this.running = true;
    this.launched = 0;
    this.sink = {
      star: (s) => this.pyro.addStar(s),
      flash: (p, c, power, t) => this._at(t, () => this._flash(p, c, power)),
      smoke: (p, size, density, t, tint) => this._smoke(p, size, density, t, tint),
      cue: (kind, o, t, gain) => this._at(t, () => this.audio.effect(kind, { ...this._acoustics(o), near: o.near, gain })),
    };
  }

  init() {
    this.renderer = new THREE.WebGLRenderer({ antialias: false, alpha: false, powerPreference: "high-performance" });
    this.renderer.setClearColor(0x03050b, 1);
    this.container.replaceChildren(this.renderer.domElement);
    this.pyro = new PyroSystem(this.mobile
      ? { stars: 9000, trails: 1900, embers: 34, smoke: 70 }
      : { stars: 18000, trails: 4200, embers: 52, smoke: 130 });
    this.bell = new YongleBell(this.renderer);
    this.world = new NightWorld(this.pyro.uniforms, {
      sharp: !this.mobile && this.renderer.capabilities.maxTextureSize >= 8192,
      maxAnisotropy: Math.min(16, this.renderer.capabilities.getMaxAnisotropy()),
      onScene: (texture, scene) => this.bell.setSurroundings(texture, scene),
      onError: this.onSceneError,
    });
    this.post = new HdrPipeline(this.renderer);
    this.mirror = new THREE.WebGLRenderTarget(4, 4, { type: THREE.HalfFloatType });
    this.world.uniforms.uMirror.value = this.mirror.texture;

    this.scene = new THREE.Scene();
    this.mirrored = new THREE.Group().add(this.world.group, this.bell.group, this.pyro.group);
    this.camera = new THREE.PerspectiveCamera(54, 1, 1, 6000);
    this.scene.add(this.mirrored, this.world.water, this.camera);

    this.resize();
    addEventListener("resize", () => this.resize());
    document.addEventListener("visibilitychange", () => { this.last = performance.now(); });
    this.last = performance.now();
    this.renderer.setAnimationLoop((now) => this._frame(now));
  }

  resize() {
    const w = this.container.clientWidth || innerWidth, h = this.container.clientHeight || innerHeight;
    const ratio = Math.min(devicePixelRatio || 1, this.maxRatio) * this.quality;
    this.aspect = w / h;
    this.renderer.setPixelRatio(ratio);
    this.renderer.setSize(w, h);
    const pw = Math.floor(w * ratio), ph = Math.floor(h * ratio);
    this.post.setSize(pw, ph);
    this.mirror.setSize(Math.max(2, pw >> 2), Math.max(2, ph >> 2));
    this.pixels = { w: pw, h: ph };

    const portrait = clamp((1.25 - this.aspect) / 0.7, 0, 1);
    this.camera.aspect = this.aspect;
    this.camera.updateProjectionMatrix();
    this.dist = lerp(104, 150, portrait);
    this.lookY = lerp(33, 45, portrait);
    const tilt = Math.atan((this.lookY - 7) / this.dist), half = (this.camera.fov * Math.PI) / 360;
    this.top = 7 + this.dist * Math.tan(tilt + half);
    this.halfW = this.dist * Math.tan(half) * this.aspect;
    this.world?.fit(Math.atan(Math.tan(half) * this.aspect));
    this.pyro.uniforms.uPx.value = ph / (2 * Math.tan(half));
    this.pyro.uniforms.uRes.value.set(pw, ph);
    // The bell hangs low over the water between the shore and the barges.
    this.portrait = portrait;
    this.bell.group.scale.setScalar(lerp(1.5, 1.75, portrait));
  }

  setRunning(flag) {
    this.running = flag;
    this.last = performance.now();
    this.renderer?.setAnimationLoop(flag ? (now) => this._frame(now) : null);
  }

  updateConfig(partial) {
    Object.assign(this.config, partial);
    if (partial.activeShellIds) this.rotation = 0;
  }

  async setScene(scene) {
    const ok = await this.world.setScene(scene);
    if (ok) {
      this.resetView();
      if (Number.isFinite(this.world.yawLimit)) {
        this.targetYaw = clamp(this.targetYaw, -this.world.yawLimit, this.world.yawLimit);
      }
    }
    return ok;
  }

  /** Smooth 3D free-roam movement along camera facing direction (forward/back, strafe left/right, rise/lower). */
  move({ forward = 0, right = 0, up = 0 } = {}) {
    if (this.besideBell && (Math.abs(forward) > 0.2 || Math.abs(right) > 0.2)) this.besideBell = false;
    this.targetWalkZ = clamp(this.targetWalkZ - forward, -58, 52);
    this.targetWalkX = clamp(this.targetWalkX + right, -42, 42);
    this.targetWalkY = clamp(this.targetWalkY + up, -3.5, 24);
  }

  /** Glide smoothly back to the ideal framed vantage point. */
  resetView() {
    this.targetWalkX = this.targetWalkY = this.targetWalkZ = 0;
    this.targetYaw = this.targetPitch = 0;
  }

  // ---- timing ----

  _at(t, fn) {
    if (t <= this.time) return fn();
    this.events.push({ t, fn });
  }

  _after(seconds, fn) {
    this._at(this.time + seconds, fn);
  }

  // ---- light, smoke, acoustics ----

  _flash(p, color, power) {
    const slot = this.flashes.reduce((a, b) => (a.t < b.t ? a : b));
    const k = power * (this.config.calmMode ? 2 : 5.5);
    Object.assign(slot, { t: this.time, x: p.x, y: p.y, z: p.z, c: color.map((v) => v * k), decay: lerp(6, 2.1, clamp(power, 0, 1.4) / 1.4) });
  }

  _smoke(p, size, density, t, tint) {
    density *= this.config.calmMode ? 0.18 : 0.34;
    for (let i = 0, n = this.mobile ? 1 : 2; i < n; i++) {
      this.pyro.addSmoke(p.x + rand(-0.25, 0.25) * size, p.y + rand(-0.2, 0.2) * size, p.z + rand(-0.25, 0.1) * size,
        rand(-0.4, 0.7) * size * 0.28, rand(-0.2, 0.5) * size * 0.25, 0, t, rand(2.2, 4.0), size * rand(0.75, 1.15), density, tint);
    }
  }

  _acoustics({ x, y, z }) {
    const c = this.camera.position;
    return { pan: clamp((x * Math.cos(this.yaw) - z * Math.sin(this.yaw)) / this.halfW, -1, 1) * 0.8, distance: Math.hypot(x - c.x, y - c.y, z - c.z) * METERS };
  }

  // ---- launching ----

  _palette(def) {
    const custom = this.config.palette;
    if (!custom?.length) return def.default_colors;
    const shift = Math.floor(Math.random() * custom.length);
    return custom.map((_, i) => custom[(i + shift) % custom.length]);
  }

  /** Stage coordinates (x right, z towards the viewer) → world, for whichever side the camera is on. */
  _place({ x, y, z }) {
    const c = Math.cos(this.yaw), s = Math.sin(this.yaw);
    return { x: x * c + z * s, y, z: z * c - x * s };
  }

  /** Rising shell; returns seconds until it reaches `to`. */
  _ascend(to, { duration, power = 0.3, near = false, color = "#FFC871" }) {
    const from = { x: to.x + rand(-0.09, 0.09) * to.y, y: 0.6, z: to.z }, k = 1.1, E = Math.exp(-k * duration), A = (1 - E) / k;
    const c = Math.max(0, (E - 0.1) / (1 - E)), vy = (to.y - from.y) / (-c * duration + (1 + c) * A), t = this.time;
    this.pyro.addStar({
      ...from, t, vx: (to.x - from.x) / A, vy, vz: 0, k, g: c * vy * k, life: duration, size: 1 + power * 0.9, colA: hdr(color, 1.2), colB: hdr(color, 1.2),
      gold: 0.8, streak: 0.4 + power * 0.25, ember: 0.65 + power * 0.4, emberLife: 0.75 + power * 0.6, fx: FX.GLITTER, swirl: -0.12,
    });
    this._muzzle(from, power);
    this.launched++;
    this.audio.lift({ ...this._acoustics(from), power, near });
    return duration;
  }

  /** Flash, sparks and smoke where the shell leaves its mortar. */
  _muzzle(from, power) {
    const t = this.time, puff = hdr("#FFB060");
    this.pyro.addStar({ ...from, t, vx: 0, vy: 0, vz: 0, k: 1, g: 0, life: 0.22, size: 5 + power * 7, colA: puff, colB: puff, fx: FX.HALO });
    for (let i = 0; i < 9 + power * 16; i++) {
      const a = rand(-0.4, 0.4);
      this.pyro.addStar({ ...from, t, vx: Math.sin(a) * rand(8, 24), vy: Math.cos(a) * rand(12, 36), vz: rand(-5, 5), k: 2.6, g: 16, life: rand(0.3, 0.85), size: 0.5, colA: puff, colB: puff, gold: 0.9, streak: 0.13 });
    }
    this.pyro.addSmoke(from.x, 2, from.z, 0, 3, 0, t, 3.4, 7 + power * 6, 0.12);
  }

  /** Burst at `p` right now. power 0..1 controls size, density, light, sound and camera. */
  burstAt(p, shellId, power, { near = false, palette, echo = true } = {}) {
    const def = this.shells.get(shellId) || this.shells.values().next().value, { config } = this, ground = GROUND.has(def.id);
    const pal = palette || this._palette(def), R = lerp(14, 50, power ** 1.15) * config.burstScale;
    const crowd = clamp(1.25 - this._energy() * 0.12, 0.62, 1);
    const options = {
      ...p, t: this.time, R, pal, near, density: lerp(0.68, 1.75, power) * (this.mobile ? 0.6 : 1) * crowd, trail: config.trailFactor,
      grav: config.gravityFactor, crackle: config.crackleIntensity, starSize: lerp(0.88, 1.3, power) * (this.mobile ? 1.25 : 1), facing: this.yaw,
    };
    detonate(def.id, this.sink, options);
    const col = hdr(pal[0]);
    this._flash(ground ? { ...p, y: 4 } : p, col, (0.35 + power * 1.05) * (ground ? 0.4 : 1));
    if (!ground) this.pyro.addStar({ ...p, t: this.time, vx: 0, vy: 0, vz: 0, k: 1, g: 0, life: 0.3 + power * 0.18, size: R * (config.calmMode ? 0.4 : 0.85), colA: hdr("#FFF1DC", 0.9), colB: col, change: 0.4, fx: FX.HALO });
    this._smoke(ground ? { ...p, y: 5 } : p, R * (ground ? 0.4 : 1.05), 0.1 + power * 0.05, this.time + 0.05);
    this.audio.burst({ ...this._acoustics(p), power, near });
    if (near && !config.calmMode) {
      this.shake = Math.max(this.shake, power * power * 0.95);
      const nx = clamp(p.x / Math.max(1, this.halfW), -1, 1);
      this.kickX = clamp(this.kickX - nx * power * 0.8, -1.6, 1.6);
      this.kickY = clamp(this.kickY - power * 0.7, -1.4, 1.4);
      if (this.game?.enabled && power >= 0.72) this.hitstop = Math.max(this.hitstop, 0.032);
    }
    if (echo) this.game?.onBurst(p, power, near);
  }

  /** Launch a complete shell: blast → climb → burst. x and z are stage coordinates. */
  launch({ shellId, x, y, z = -6, power = 0.35, duration, palette }) {
    const p = this._place({ x, y, z });
    if (GROUND.has(shellId)) {
      const from = { ...p, y: 0.6 };
      this._muzzle(from, power);
      this.audio.lift({ ...this._acoustics(from), power });
      this.launched++;
      return this.burstAt(p, shellId, power, { palette });
    }
    const T = this._ascend(p, { duration: duration || lerp(1.35, 2.15, y / this.top) * rand(0.94, 1.08), power });
    this._after(T, () => this.burstAt(p, shellId, power, { palette }));
  }

  /** Next effect in strict rotation, so every selected shell gets its turn. */
  nextShell() {
    const ids = this.config.activeShellIds;
    return ids[this.rotation++ % ids.length];
  }

  /** Effect for a visitor's press: their pick, else a rotation of aerial shells so it always opens at the finger. */
  nextInHand() {
    if (this.inHand) return this.inHand;
    const ids = this.config.activeShellIds.filter((id) => !GROUND.has(id));
    return ids.length ? ids[this.handRotation++ % ids.length] : this.nextShell();
  }

  // ---- press-to-charge ----

  worldPoint(clientX, clientY) {
    const rect = this.container.getBoundingClientRect();
    const v = new THREE.Vector3(((clientX - rect.left) / rect.width) * 2 - 1, 1 - ((clientY - rect.top) / rect.height) * 2, 0.5);
    const ndc = new THREE.Vector2(v.x, v.y);
    const dir = v.unproject(this.camera).sub(this.camera.position).normalize();
    const n = new THREE.Vector3(Math.sin(this.yaw), 0, Math.cos(this.yaw)), d = -n.dot(this.camera.position) / n.dot(dir);
    const p = this.camera.position.clone().addScaledVector(dir, d > 35 && d < 320 ? d : clamp(this.dist + this.walkZ, 50, 220));
    return { ndc, p: { x: p.x, y: Math.max(9, p.y), z: p.z } };
  }

  /** Finger down: the shell leaves the mortar in this very frame and heads for the finger. */
  press(target, shellId = this.nextInHand()) {
    const ground = GROUND.has(shellId), ascent = ground ? 0.12 : lerp(0.42, 0.68, clamp(target.y / this.top, 0, 1));
    if (this.world.isSolid(new THREE.Vector3(target.x, target.y, target.z).sub(this.camera.position))) this.world.bringToFront(3.5);
    const press = { target, shellId, power: 0.12, arrive: this.time + ascent, released: false, sparkAt: 0 };
    if (ground) {
      const from = { ...target, y: 0.6 };
      this._muzzle(from, 0.5);
      this.audio.lift({ ...this._acoustics(from), power: 0.5, near: true });
      this.launched++;
    } else this._ascend(target, { duration: ascent, power: 0.45, near: true, color: "#FFE0A0" });
    this.presses.add(press);
    return press;
  }

  _updatePresses() {
    for (const p of this.presses) {
      if (this.time < p.arrive) continue;
      if (p.released) {
        this.presses.delete(p);
        if (GROUND.has(p.shellId)) p.target.y = Math.max(p.target.y, 24);
        this.burstAt(p.target, p.shellId, p.power, { near: true });
      } else if (this.time >= p.sparkAt) { // held: the shell hangs there burning, shedding more sparks the longer it waits
        p.sparkAt = this.time + 0.03;
        const col = hdr("#FFD9A0", 1.2);
        for (let i = 0; i < 1 + p.power * 6; i++) this.pyro.addStar({
          ...p.target, t: this.time, vx: rand(-4, 4) * (0.4 + p.power), vy: rand(-2, 5) * (0.4 + p.power), vz: rand(-3, 3), k: 1.2, g: rand(10, 16),
          life: rand(0.5, 1.3), size: rand(0.35, 0.7), colA: col, colB: hdr("#FF8A1F"), change: 0.4, gold: 0.92, streak: 0.22,
        });
        this.pyro.addStar({ ...p.target, t: this.time, vx: 0, vy: 0, vz: 0, k: 1, g: 0, life: 0.09, size: 1.2 + p.power * 2.2, colA: col, colB: col });
      }
    }
  }

  // ---- text ----

  /** Write rows of text in the sky; long rows shrink to the visible width. */
  writeSky(rows, { colors = [["#FF3B30", "#FFC24A"], ["#FFD36B", "#FF7A3C"]], hold } = {}) {
    const width = this.halfW * 2 * 0.84, facing = this.yaw;
    const layout = rows.filter(Boolean).map((text, i) => {
      const { aspect } = glyphPoints(text, 60);
      return { text, height: Math.min(width / aspect, this.top * (i ? 0.17 : 0.22)), colors: colors[i % colors.length] };
    });
    const total = layout.reduce((sum, r) => sum + r.height * 1.3, 0);
    let y = this.top * 0.62 + total / 2;
    layout.forEach((row, i) => {
      y -= row.height * 0.65;
      const p = this._place({ x: 0, y, z: 4 });
      y -= row.height * 0.65;
      this._after(i * 0.35, () => {
        const T = this._ascend(p, { duration: 1.5, power: 0.6 });
        this._after(T, () => {
          detonateText(row.text, this.sink, { ...p, t: this.time, height: row.height, facing, colors: row.colors, hold, budget: (this.mobile ? 210 : 430) * [...row.text].length });
          this._flash(p, hdr(row.colors[0]), 0.8);
          this.audio.burst({ ...this._acoustics(p), power: 0.6 });
          this._after(0.9, () => this.audio.effect("crackle", { ...this._acoustics(p), gain: 0.4 }));
        });
      });
    });
    this.quietUntil = this.time + 6.4; // keep the sky behind the words calm
    this.world.bringToFront(8.5); // and the words readable
  }

  /** Rapid volley across the whole river, preceded by sky text when `rows` is given. */
  grandSalvo(rows) {
    const w = this.halfW * 0.86;
    if (rows) { // words first, on a clear sky; the volley follows as applause
      this.writeSky(rows);
      for (const s of [-1, 1]) this.launch({ shellId: "willow", x: s * w * 0.9, y: this.top * 0.34, z: -20, power: 0.14 });
      this._after(6, () => this.grandSalvo(null));
      return;
    }
    for (let i = 0; i < 10; i++) this._after(i * 0.13, () => {
      const u = i / 9 - 0.5;
      this.launch({ shellId: this.nextShell(), x: u * 2 * w, y: this.top * (0.5 + 0.22 * Math.cos(u * 3)), z: rand(-22, -6), power: rand(0.24, 0.42), duration: 1.25 });
    });
    this._after(2.3, () => {
      for (const s of [-0.6, 0, 0.6]) this.launch({ shellId: "kamuro", x: s * w, y: this.top * (s ? 0.62 : 0.72), z: -14, power: 0.6 });
    });
  }

  // ---- automatic show ----

  _direct() {
    if (!this.config.autoLaunch || this.time < this.nextBeat) return;
    const pace = this.config.launchRate * (this.config.calmMode ? 0.5 : 1), w = this.halfW * 0.78, top = this.top;
    const quiet = this.time < this.quietUntil, beat = this.beat++;
    this.nextBeat = this.time + rand(1.25, 2.1) / pace;
    if (quiet) { // low side shells only, so the message stays readable
      const side = beat % 2 ? 1 : -1;
      return this.launch({ shellId: "willow", x: side * w, y: top * 0.36, z: -24, power: 0.16 });
    }
    if (beat % 11 === 2) {
      const rows = ["2027", this.blessings[this.blessing++ % this.blessings.length]];
      this.nextBeat = this.time + 2.6; // let the last effect fade so the words stand on a clear sky
      this._after(1.8, () => this.writeSky(rows));
      return;
    }
    if (beat % 11 === 10) { // miniature finale
      for (let i = 0; i < 9; i++) this._after(i * 0.24, () => this.launch({
        shellId: i % 3 ? this.nextShell() : "kamuro", x: rand(-w, w), y: top * rand(0.42, 0.76), z: rand(-26, -4), power: rand(0.22, 0.5),
      }));
      this.nextBeat = this.time + 5 / pace;
      return;
    }
    const hero = this.nextShell(), figure = beat % 4;
    const ground = GROUND.has(hero), y = top * (ground ? 0.52 : rand(0.58, 0.72));
    if (figure === 0 || ground) this.launch({ shellId: hero, x: rand(-0.3, 0.3) * w, y, power: rand(0.5, 0.66) });
    else if (figure === 1) for (const s of [-1, 1]) this.launch({ shellId: hero, x: s * w * 0.6, y: y * 0.94, power: 0.42, duration: 1.7 });
    else if (figure === 2) {
      this.launch({ shellId: hero, x: rand(-0.65, 0.65) * w, y, power: rand(0.42, 0.6) });
      for (let i = 0; i < 3; i++) this._after(0.35 + i * 0.3, () => this.launch({ shellId: ["peony", "strobe", "chrysanthemum"][i], x: rand(-w, w), y: top * rand(0.34, 0.5), z: rand(-28, -14), power: rand(0.08, 0.2) }));
    } else {
      this.launch({ shellId: hero, x: 0, y: top * 0.7, power: 0.52 });
      for (const s of [-1, 1]) this._after(0.5, () => this.launch({ shellId: "chrysanthemum", x: s * w * 0.85, y: top * 0.46, z: -18, power: 0.2 }));
    }
  }

  // ---- frame ----

  _energy() {
    return this.flashes.reduce((sum, f) => sum + (Math.max(...f.c) / 10) * Math.exp(-(this.time - f.t) * f.decay), 0);
  }

  _frame(now) {
    const real = Math.min(0.05, (now - this.last) / 1000);
    this._adapt((now - this.last) / 1000);
    this.last = now;
    this.slow = Math.max(0, this.slow - real / 0.9);
    let dt = real * (this.zoneActive ? 0.42 : lerp(1, 0.3, Math.sin(Math.min(1, this.slow * 1.6) * Math.PI * 0.5)));
    if (this.hitstop > 0) {
      this.hitstop = Math.max(0, this.hitstop - real);
      dt = real * 0.08;
    }
    this.time += dt;

    if (this.events.length) {
      const due = this.events.filter((e) => e.t <= this.time);
      if (due.length) {
        this.events = this.events.filter((e) => e.t > this.time);
        due.sort((a, b) => a.t - b.t).forEach((e) => e.fn());
      }
    }
    this._updatePresses();
    this._direct();
    this.game?.update(dt, real);
    if (this.time > REBASE) this._rebase();

    const { uniforms } = this.pyro, flashSum = [0, 0, 0];
    uniforms.uTime.value = this.time;
    uniforms.uWind.value = 0.9 + Math.sin(this.time * 0.07) * 0.6;
    this.flashes.forEach((f, i) => {
      const k = Math.exp(-(this.time - f.t) * f.decay);
      uniforms.uFlashPos.value[i].set(f.x, f.y, f.z);
      uniforms.uFlashCol.value[i].set(f.c[0] * k, f.c[1] * k, f.c[2] * k);
      f.c.forEach((v, j) => { flashSum[j] += v * k; });
    });
    this.pyro.flush();
    this.bell.update(real, flashSum);
    this.world.update(real);
    this._moveCamera(real);
    this._render();
  }

  _rebase() {
    const d = this.time;
    this.pyro.shiftTime(d);
    this.events.forEach((e) => { e.t -= d; });
    this.flashes.forEach((f) => { f.t -= d; });
    this.presses.forEach((p) => { p.arrive -= d; p.sparkAt -= d; });
    this.nextBeat -= d;
    this.quietUntil -= d;
    this.time = 0;
  }

  /** Two viewpoints share one orbit: the whole sky from the shore, or low over the water beside the bell. */
  _moveCamera(dt) {
    const now = performance.now(), limit = this.world?.yawLimit ?? Infinity;
    const sway = this.config.calmMode ? 0 : Math.sin(now * 0.00007) * (Number.isFinite(limit) ? Math.min(0.08, limit * 0.45) : 0.1);
    if (this.config.orbitTour && !this.besideBell) {
      if (Number.isFinite(limit)) this.targetYaw = Math.sin(now * 0.00018) * limit * 0.88;
      else this.targetYaw += dt * 0.05;
    }
    if (Number.isFinite(limit)) this.targetYaw = clamp(this.targetYaw, -limit, limit);
    const ease = 1 - Math.exp(-dt * 4.8);
    this.yaw += (this.targetYaw + sway - this.yaw) * ease;
    this.pitch += (this.targetPitch - this.pitch) * ease;
    this.walkX += (this.targetWalkX - this.walkX) * ease;
    this.walkY += (this.targetWalkY - this.walkY) * ease;
    this.walkZ += (this.targetWalkZ - this.walkZ) * ease;
    this.closeUp += (this.targetCloseUp - this.closeUp) * (1 - Math.exp(-dt * 2.2));
    this.shake *= Math.exp(-dt * 5.5);
    const kickDecay = Math.exp(-dt * 9.5);
    this.kickX *= kickDecay;
    this.kickY *= kickDecay;
    this._placeBell(ease);
    const { yaw, dist, portrait, walkX, walkY, walkZ } = this, j = this.shake, t = now * 0.001, k = this.closeUp, u = k * k * (3 - 2 * k), bell = this.bell.group.position;
    const around = (o, x, z) => [o.x + x * Math.cos(yaw) + z * Math.sin(yaw), o.z + z * Math.cos(yaw) - x * Math.sin(yaw)];
    const [wx, wz] = around({ x: 0, z: 0 }, walkX, dist + walkZ);
    const [wlx, wlz] = around({ x: 0, z: 0 }, walkX * 0.45, walkZ * 0.35);
    const [cx, cz] = around(bell, lerp(8, 1.5, portrait), lerp(22, 29, portrait)), [lx, lz] = around(bell, lerp(3.2, 0.4, portrait), 0);
    const camY = Math.max(2.2, 7 + walkY + this.pitch * 26);
    this.camera.position.set(lerp(wx, cx, u) + Math.sin(t * 71) * j * 0.6 + this.kickX, lerp(camY, 3 + Math.max(0, this.pitch) * 8, u) + Math.sin(t * 83) * j * 0.6 + this.kickY, lerp(wz, cz, u));
    this.camera.lookAt(lerp(wlx, lx, u) + Math.sin(t * 59) * j * 0.5 + this.kickX * 0.4, lerp(this.lookY + walkY * 0.65 + this.pitch * 22, lerp(11.2, 13, portrait), u) + Math.sin(t * 67) * j * 0.6 + this.kickY * 0.5, lerp(wlz, lz, u));
    this.camera.updateMatrixWorld();
  }

  /** The bell drifts round with an orbiting visitor, so it never leaves the frame; up close it stands still. */
  _placeBell(ease) {
    const home = Math.round(this.yaw / (Math.PI * 2)) * Math.PI * 2, reach = lerp(lerp(0.42, 0.16, this.portrait), 1, this.closeUp), z = this.dist * 0.44;
    if (this.besideBell) this.bellYaw += (home - this.bellYaw) * ease;
    this.bellYaw = clamp(this.bellYaw, this.yaw - reach, this.yaw + reach);
    this.bell.group.position.set(Math.sin(this.bellYaw) * z, 0.9, Math.cos(this.bellYaw) * z);
    this.bell.group.rotation.y = this.bellYaw;
  }

  get besideBell() {
    return this.targetCloseUp === 1;
  }

  set besideBell(on) {
    this.targetCloseUp = on ? 1 : 0;
    this.targetYaw = Math.round(this.yaw / (Math.PI * 2)) * Math.PI * 2; // the bell and the bursts line up again
    this.targetPitch = 0;
  }

  _render() {
    const { renderer, mirrored, world, pyro } = this, { uPx, uRes } = pyro.uniforms;
    const px = uPx.value;
    // Pass 1: the world flipped about the waterline, at quarter resolution.
    mirrored.scale.y = -1;
    pyro.emberMesh.visible = false;
    world.setMirroring(true);
    uPx.value = px / 4;
    uRes.value.set(this.mirror.width, this.mirror.height);
    renderer.setRenderTarget(this.mirror);
    renderer.clear();
    renderer.render(this.scene, this.camera);
    // Pass 2: the real view into the HDR buffer.
    mirrored.scale.y = 1;
    pyro.emberMesh.visible = true;
    world.setMirroring(false);
    uPx.value = px;
    uRes.value.set(this.pixels.w, this.pixels.h);
    world.uniforms.uScreen.value.copy(uRes.value);
    renderer.setRenderTarget(this.post.scene);
    renderer.clear();
    renderer.render(this.scene, this.camera);
    const calm = this.config.calmMode;
    this.post.finalMat.uniforms.uExposure.value = (calm ? 0.90 : 1.12) / (1 + this._energy() * 0.11);
    this.post.finalMat.uniforms.uBloom.value = calm ? 0.10 : 0.22;
    this.post.finish();
  }

  /** Trade resolution for frame rate when the device cannot keep up. */
  _adapt(dt) {
    if (dt > 0.25) return;
    this.avg = lerp(this.avg ?? 0.016, dt, 0.04);
    this.settle = (this.settle ?? 90) - 1;
    if (this.settle > 0) return;
    if (this.avg > 0.024 && this.quality > 0.5) this.quality = Math.max(0.5, this.quality - 0.14);
    else if (this.avg < 0.0135 && this.quality < 1 && !this.dropped) this.quality = Math.min(1, this.quality + 0.1);
    else return;
    if (this.avg > 0.024) this.dropped = true;
    this.settle = 120;
    this.resize();
  }
}
