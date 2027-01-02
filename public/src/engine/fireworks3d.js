/**
 * Stage director: first-person walking & sky-tilt camera, ground-placed fuse-lit fireworks,
 * press-to-charge aerial launches, choreography, and the Yongle Bell.
 * One simulation clock drives picture and sound together.
 */
import * as THREE from "three";
import { PyroSystem, FX, FLASHES } from "./pyro.js";
import { NightWorld } from "./world.js";
import { GroundPyroDeck } from "./ground.js";
import { HdrPipeline } from "./post.js";
import { YongleBell } from "./bell.js";
import { detonate, detonateText, glyphPoints, hdr, GROUND } from "./shells.js";

const METERS = 3; // one world unit
const REBASE = 900; // seconds before GPU time is rebased to keep float precision
const EYE_HEIGHT = 5.4;
const PITCH_MIN = -0.78; // look down at ground right in front of feet
const PITCH_MAX = 1.38; // crane head up almost straight into the zenith sky
const DEFAULT_PITCH = 0.22;
const WALK_RADIUS = 68;
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const lerp = (a, b, t) => a + (b - a) * t;
const rand = (a, b) => a + Math.random() * (b - a);

function detectSoftwareGl() {
  try {
    const gl = document.createElement("canvas").getContext("webgl2");
    if (!gl) return true;
    const ext = gl.getExtension("WEBGL_debug_renderer_info");
    const gpu = String(gl.getParameter(ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER));
    gl.getExtension("WEBGL_lose_context")?.loseContext();
    return /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(gpu);
  } catch {
    return false;
  }
}

export class Fireworks3DEngine {
  constructor({ container, contract, audio, onGroundNotice }) {
    this.container = container;
    this.audio = audio;
    this.onGroundNotice = onGroundNotice;
    this.shells = new Map(contract.shells.map((s) => [s.id, s]));
    this.blessings = contract.blessing_messages;
    this.config = {
      activeShellIds: contract.shells.map((s) => s.id), palette: null, launchRate: 1, burstScale: 1, trailFactor: 1,
      gravityFactor: 1, crackleIntensity: 0.6, calmMode: false, autoLaunch: true, orbitTour: false,
    };
    const coarse = matchMedia("(pointer: coarse)").matches;
    this.mobile = coarse || Math.min(innerWidth, innerHeight) < 560;
    this.isSoftwareGl = detectSoftwareGl();
    this.maxRatio = this.isSoftwareGl ? 1 : 2;
    this.quality = 1;
    this.time = 0;
    this.shake = 0;
    this.events = [];
    this.flashes = Array.from({ length: FLASHES }, () => ({ t: -99, x: 0, y: -999, z: 0, c: [0, 0, 0], decay: 5 }));
    this.presses = new Set();
    this.rotation = this.handRotation = 0;
    this.inHand = null;
    this.beat = 0;
    this.nextBeat = 0.4;
    this.blessing = 0;
    this.quietUntil = 0;
    this.yaw = this.targetYaw = this.bellYaw = 0;
    this.pitch = this.targetPitch = DEFAULT_PITCH;
    this.walkX = this.targetWalkX = 0;
    this.walkY = this.targetWalkY = 0;
    this.walkZ = this.targetWalkZ = 0;
    this.stride = 0;
    this.moveEnergy = 0;
    this.closeUp = this.targetCloseUp = 0;
    this.running = true;
    this.launched = 0;
    this._tmpVec = new THREE.Vector3();
    this._tmpNdc = new THREE.Vector2();
    this._lastWarnAt = -99;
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
    const maxAniso = Math.min(16, this.renderer.capabilities.getMaxAnisotropy());
    this.bell = new YongleBell(this.renderer);
    this.world = new NightWorld(this.pyro.uniforms, {
      sharp: !this.mobile && this.renderer.capabilities.maxTextureSize >= 8192,
      maxAnisotropy: maxAniso,
      onScene: (texture, scene) => this.bell.setSurroundings(texture, scene),
    });
    this.ground = new GroundPyroDeck(this.pyro.uniforms, { maxAnisotropy: maxAniso });
    this.post = new HdrPipeline(this.renderer);
    this.mirror = new THREE.WebGLRenderTarget(4, 4, { type: THREE.HalfFloatType });
    this.world.uniforms.uMirror.value = this.mirror.texture;

    this.scene = new THREE.Scene();
    this.mirrored = new THREE.Group().add(this.world.group, this.bell.group, this.ground.group, this.pyro.group);
    this.camera = new THREE.PerspectiveCamera(56, 1, 0.4, 6000);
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
    this.dist = lerp(104, 146, portrait);
    this.lookY = lerp(33, 45, portrait);
    const tilt = Math.atan((this.lookY - EYE_HEIGHT) / this.dist), half = (this.camera.fov * Math.PI) / 360;
    this.top = EYE_HEIGHT + this.dist * Math.tan(tilt + half);
    this.halfW = this.dist * Math.tan(half) * this.aspect;
    this.world?.fit(Math.atan(Math.tan(half) * this.aspect));
    this.ground?.setCenter(this.dist);
    this.pyro.uniforms.uPx.value = ph / (2 * Math.tan(half));
    this.pyro.uniforms.uRes.value.set(pw, ph);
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
      this.ground?.clear();
      this.resetView();
      if (Number.isFinite(this.world.yawLimit)) {
        this.targetYaw = clamp(this.targetYaw, -this.world.yawLimit, this.world.yawLimit);
      }
    }
    return ok;
  }

  /** First-person walking along the horizontal camera facing direction (WASD / Shift sprint / arrows / wheel). */
  move({ forward = 0, right = 0, up = 0, sprint = false } = {}) {
    if (this.besideBell && (Math.abs(forward) > 0.2 || Math.abs(right) > 0.2)) this.besideBell = false;
    const mul = sprint ? 1.85 : 1;
    const sy = Math.sin(this.yaw), cy = Math.cos(this.yaw);
    const dx = (-sy * forward + cy * right) * mul;
    const dz = (-cy * forward - sy * right) * mul;
    let nx = this.targetWalkX + dx, nz = this.targetWalkZ + dz;
    const r = Math.hypot(nx, nz);
    if (r > WALK_RADIUS) {
      nx = (nx / r) * WALK_RADIUS;
      nz = (nz / r) * WALK_RADIUS;
    }
    this.targetWalkX = nx;
    this.targetWalkZ = nz;
    this.targetWalkY = clamp(this.targetWalkY + up, -1.8, 22);
    const step = Math.hypot(dx, dz);
    if (step > 0.001) {
      this.stride += step * (sprint ? 0.52 : 0.36);
      this.moveEnergy = Math.min(1, this.moveEnergy + step * 0.14);
    }
  }

  /** Smoothly turn head left/right and tilt up toward the zenith sky or down toward the ground. */
  look({ dyaw = 0, dpitch = 0 } = {}) {
    const limit = this.besideBell ? 0.7 : (this.world?.yawLimit ?? Infinity);
    const nextYaw = this.targetYaw + dyaw;
    this.targetYaw = Number.isFinite(limit) ? clamp(nextYaw, -limit, limit) : nextYaw;
    this.targetPitch = clamp(this.targetPitch + dpitch, PITCH_MIN, PITCH_MAX);
  }

  /** Tilt head up toward the night sky to admire overhead bursts. */
  lookAtSky() {
    this.targetPitch = 0.88;
  }

  /** Tilt head gently down toward the ground terrace to place fireworks. */
  lookAtGround() {
    this.targetPitch = -0.34;
  }

  /** Glide smoothly back to the ideal framed vantage point. */
  resetView() {
    this.targetWalkX = this.targetWalkY = this.targetWalkZ = 0;
    this.targetYaw = 0;
    this.targetPitch = DEFAULT_PITCH;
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
    const dx = x - c.x, dz = z - c.z;
    const rightDot = dx * Math.cos(this.yaw) - dz * Math.sin(this.yaw);
    const dist = Math.hypot(dx, y - c.y, dz);
    return { pan: clamp(rightDot / Math.max(18, dist * 0.7), -1, 1) * 0.85, distance: dist * METERS };
  }

  // ---- launching ----

  _palette(def) {
    const custom = this.config.palette;
    if (!custom?.length) return def.default_colors;
    const shift = Math.floor(Math.random() * custom.length);
    return custom.map((_, i) => custom[(i + shift) % custom.length]);
  }

  /** Stage coordinates (x right, z towards the viewer) → world, relative to forward stage. */
  _place({ x, y, z }) {
    const c = Math.cos(this.yaw), s = Math.sin(this.yaw);
    return { x: x * c + z * s, y, z: z * c - x * s };
  }

  /** Rising shell from an explicit `from` mortar position (or derived ground point) to `to`. */
  _ascend(to, { duration, power = 0.3, near = false, color = "#FFC871", from: origin } = {}) {
    const from = origin || { x: to.x + rand(-0.09, 0.09) * to.y, y: 0.6, z: to.z };
    const k = 1.1, E = Math.exp(-k * duration), A = (1 - E) / k;
    const c = Math.max(0, (E - 0.1) / (1 - E)), vy = (to.y - from.y) / (-c * duration + (1 + c) * A), t = this.time;
    this.pyro.addStar({
      ...from, t, vx: (to.x - from.x) / A, vy, vz: (to.z - from.z) / A, k, g: c * vy * k, life: duration, size: 1 + power * 0.9, colA: hdr(color, 1.2), colB: hdr(color, 1.2),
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
      const a = rand(-0.4, 0.4), az = rand(0, Math.PI * 2);
      const sp = rand(8, 22);
      this.pyro.addStar({ ...from, t, vx: Math.sin(a) * Math.cos(az) * sp, vy: Math.cos(a) * rand(12, 36), vz: Math.sin(a) * Math.sin(az) * sp, k: 2.6, g: 16, life: rand(0.3, 0.85), size: 0.5, colA: puff, colB: puff, gold: 0.9, streak: 0.13 });
    }
    this.pyro.addSmoke(from.x, from.y + 1.4, from.z, 0, 3, 0, t, 3.4, 7 + power * 6, 0.12);
  }

  /** Burst at `p` right now. power 0..1 controls size, density, light, sound and camera. */
  burstAt(p, shellId, power, { near = false, palette } = {}) {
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
    if (near && !config.calmMode) this.shake = Math.max(this.shake, power * power * 0.8);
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

  /** Effect for a visitor's press: their pick, else a rotation of aerial shells. */
  nextInHand() {
    if (this.inHand) return this.inHand;
    const ids = this.config.activeShellIds.filter((id) => !GROUND.has(id));
    return ids.length ? ids[this.handRotation++ % ids.length] : this.nextShell();
  }

  // ---- ground firework placement & fuse ignition ----

  /** Raycast a pointer position onto the walkable stone terrace; returns null if aiming at sky. */
  pickGround(clientX, clientY) {
    if (this.besideBell || !this.ground) return null;
    const rect = this.container.getBoundingClientRect();
    this._tmpNdc.set(((clientX - rect.left) / rect.width) * 2 - 1, 1 - ((clientY - rect.top) / rect.height) * 2);
    return this.ground.pickGround(this._tmpNdc, this.camera);
  }

  /** Place a 3D firework mortar/cake at ground point `pt` and ignite its fuse. */
  placeGroundFirework(pt, { shellId = this.inHand || this.nextShell(), shots } = {}) {
    const def = this.shells.get(shellId) || this.shells.values().next().value;
    const isGround = GROUND.has(def.id);
    const nShots = shots ?? (isGround ? 1 : (Math.random() < 0.35 ? 3 : 1));
    const item = this.ground.placeAndLight(pt, { shellId: def.id, def, shots: nShots });
    this.audio.fuse(this._acoustics(pt));
    this.onGroundNotice?.(`已点燃「${def.name_zh}」引信（3.6秒后发射）· 按 S / Shift 跑开并抬头看天空`);
    return item;
  }

  /** Drop and ignite a firework on the ground 9 units ahead of the player's current facing direction. */
  dropFireworkAtFeet() {
    if (this.besideBell) this.besideBell = false;
    const sy = Math.sin(this.yaw), cy = Math.cos(this.yaw);
    const px = this.camera.position.x - sy * 9;
    const pz = this.camera.position.z - cy * 9;
    const relX = px, relZ = pz - this.dist;
    const r = Math.hypot(relX, relZ);
    const clampedX = r > WALK_RADIUS ? (relX / r) * WALK_RADIUS : relX;
    const clampedZ = this.dist + (r > WALK_RADIUS ? (relZ / r) * WALK_RADIUS : relZ);
    return this.placeGroundFirework({ x: clampedX, y: 0.04, z: clampedZ });
  }

  _fireGroundItem(it) {
    const from = { x: it.pos.x, y: it.isCake ? 1.45 : 2.35, z: it.pos.z };
    const distToCam = Math.hypot(from.x - this.camera.position.x, from.z - this.camera.position.z);
    const near = distToCam < 95;
    if (GROUND.has(it.shellId)) {
      this._muzzle(from, 0.85);
      this.audio.lift({ ...this._acoustics(from), power: 0.85, near });
      this.launched++;
      this.burstAt({ x: from.x, y: 26, z: from.z }, it.shellId, 0.78, { near });
      return;
    }
    const shots = it.shots || 1;
    for (let i = 0; i < shots; i++) {
      this._after(i * 0.55, () => {
        const sid = i === 0 ? it.shellId : this.nextInHand();
        const peakY = lerp(52, 82, Math.random());
        const target = { x: from.x + rand(-6, 6), y: peakY, z: from.z + rand(-6, 6) };
        const T = this._ascend(target, { from, duration: lerp(1.35, 1.85, (peakY - 50) / 36), power: 0.78, near, color: "#FFE09E" });
        this._after(T, () => {
          this.world.bringToFront(3.2);
          this.burstAt(target, sid, shots > 1 ? rand(0.56, 0.78) : 0.82, { near: true });
        });
      });
    }
    if (this.pitch < 0.32 && distToCam < 80) {
      this.onGroundNotice?.("烟花已升空！右键上拖或按 T 抬头看天空");
    }
  }

  // ---- press-to-charge aerial sky launches ----

  worldPoint(clientX, clientY) {
    const rect = this.container.getBoundingClientRect();
    const v = new THREE.Vector3(((clientX - rect.left) / rect.width) * 2 - 1, 1 - ((clientY - rect.top) / rect.height) * 2, 0.5);
    const ndc = new THREE.Vector2(v.x, v.y);
    const dir = v.unproject(this.camera).sub(this.camera.position).normalize();
    const range = clamp(this.dist * 0.92, 76, 132);
    const p = this.camera.position.clone().addScaledVector(dir, range);
    return { ndc, p: { x: p.x, y: Math.max(18, p.y), z: p.z } };
  }

  /** Finger down on sky: shell leaves mortar immediately and heads to the tapped sky point. */
  press(target, shellId = this.nextInHand()) {
    const ground = GROUND.has(shellId), ascent = ground ? 0.12 : lerp(0.42, 0.68, clamp(target.y / this.top, 0, 1));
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
      } else if (this.time >= p.sparkAt) {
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
    this.world.bringToFront(8.2);
    this.quietUntil = this.time + 6.4;
  }

  grandSalvo(rows) {
    const w = this.halfW * 0.86;
    if (rows) {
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
    if (quiet) {
      const side = beat % 2 ? 1 : -1;
      return this.launch({ shellId: "willow", x: side * w, y: top * 0.36, z: -24, power: 0.16 });
    }
    if (beat % 11 === 2) {
      const rows = ["2027", this.blessings[this.blessing++ % this.blessings.length]];
      this.nextBeat = this.time + 2.6;
      this._after(1.8, () => this.writeSky(rows));
      return;
    }
    if (beat % 11 === 10) {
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
    this.time += real;

    if (this.events.length) {
      const due = this.events.filter((e) => e.t <= this.time);
      if (due.length) {
        this.events = this.events.filter((e) => e.t > this.time);
        due.sort((a, b) => a.t - b.t).forEach((e) => e.fn());
      }
    }
    this._updatePresses();
    this._direct();
    if (this.time > REBASE) this._rebase();

    this.ground.update(real, {
      time: this.time,
      pyro: this.pyro,
      audio: this.audio,
      camera: this.camera,
      acoustics: (p) => this._acoustics(p),
      onFire: (it) => this._fireGroundItem(it),
    });

    const fuseState = this.ground.burningStatus(this.camera);
    if (fuseState.count > 0 && fuseState.minFuse < 1.35 && fuseState.minDist < 16 && this.time - this._lastWarnAt > 3.2) {
      this._lastWarnAt = this.time;
      this.onGroundNotice?.("引信即将燃尽！按 S + Shift 快跑开，抬头看烟花");
    }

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
    this.ground.placed.forEach((it) => { it.sparkAt -= d; it.sizzleAt -= d; });
    this.nextBeat -= d;
    this.quietUntil -= d;
    this._lastWarnAt -= d;
    this.time = 0;
  }

  /** First-person ground explorer with true pitch tilt (-45° ground to +79° zenith) + smooth transition to Yongle Bell. */
  _moveCamera(dt) {
    const now = performance.now(), limit = this.world?.yawLimit ?? Infinity;
    const sway = this.config.calmMode ? 0 : Math.sin(now * 0.00007) * (Number.isFinite(limit) ? Math.min(0.05, limit * 0.35) : 0.04);
    if (this.config.orbitTour && !this.besideBell) {
      if (Number.isFinite(limit)) this.targetYaw = Math.sin(now * 0.00018) * limit * 0.88;
      else this.targetYaw += dt * 0.05;
    }
    if (Number.isFinite(limit)) this.targetYaw = clamp(this.targetYaw, -limit, limit);
    const ease = 1 - Math.exp(-dt * 6.5);
    this.yaw += (this.targetYaw + sway - this.yaw) * ease;
    this.pitch += (this.targetPitch - this.pitch) * ease;
    this.walkX += (this.targetWalkX - this.walkX) * ease;
    this.walkY += (this.targetWalkY - this.walkY) * ease;
    this.walkZ += (this.targetWalkZ - this.walkZ) * ease;
    this.moveEnergy *= Math.exp(-dt * 7.5);
    this.closeUp += (this.targetCloseUp - this.closeUp) * (1 - Math.exp(-dt * 2.4));
    this.shake *= Math.exp(-dt * 5.5);
    this._placeBell(ease);

    const { yaw, pitch, dist, portrait, walkX, walkY, walkZ } = this, j = this.shake, t = now * 0.001;
    const k = this.closeUp, u = k * k * (3 - 2 * k), bell = this.bell.group.position;
    const bob = this.config.calmMode ? 0 : Math.sin(this.stride) * 0.24 * this.moveEnergy;

    // First-person eye position on the walkable terrace
    const fpX = walkX;
    const fpY = Math.max(1.8, EYE_HEIGHT + walkY + bob);
    const fpZ = dist + walkZ;
    // True spherical look direction: yaw rotates left/right, pitch tilts down to ground or straight up to zenith sky
    const cp = Math.cos(pitch), sp = Math.sin(pitch);
    const dirX = -Math.sin(yaw) * cp, dirY = sp, dirZ = -Math.cos(yaw) * cp;
    const lookDist = 60;
    const fpLookX = fpX + dirX * lookDist;
    const fpLookY = fpY + dirY * lookDist;
    const fpLookZ = fpZ + dirZ * lookDist;

    // Bell close-up pose
    const around = (o, x, z) => [o.x + x * Math.cos(yaw) + z * Math.sin(yaw), o.z + z * Math.cos(yaw) - x * Math.sin(yaw)];
    const [cx, cz] = around(bell, lerp(8, 1.5, portrait), lerp(22, 29, portrait));
    const [lx, lz] = around(bell, lerp(3.2, 0.4, portrait), 0);

    this.camera.position.set(
      lerp(fpX, cx, u) + Math.sin(t * 71) * j * 0.6,
      lerp(fpY, 3 + Math.max(0, pitch) * 8, u) + Math.sin(t * 83) * j * 0.6,
      lerp(fpZ, cz, u)
    );
    this.camera.lookAt(
      lerp(fpLookX, lx, u) + Math.sin(t * 59) * j * 0.5,
      lerp(fpLookY, lerp(11.2, 13, portrait), u) + Math.sin(t * 67) * j * 0.6,
      lerp(fpLookZ, lz, u)
    );
    this.camera.updateMatrixWorld();
  }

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
    this.targetYaw = Math.round(this.yaw / (Math.PI * 2)) * Math.PI * 2;
    this.targetPitch = on ? 0 : DEFAULT_PITCH;
  }

  _render() {
    const { renderer, mirrored, world, pyro } = this, { uPx, uRes } = pyro.uniforms;
    const px = uPx.value;
    // Pass 1: quarter-res mirror pass for water reflections
    mirrored.scale.y = -1;
    pyro.emberMesh.visible = false;
    this.ground.deck.visible = false;
    world.setMirroring(true);
    uPx.value = px / 4;
    uRes.value.set(this.mirror.width, this.mirror.height);
    renderer.setRenderTarget(this.mirror);
    renderer.clear();
    renderer.render(this.scene, this.camera);
    // Pass 2: main HDR scene pass
    mirrored.scale.y = 1;
    pyro.emberMesh.visible = true;
    this.ground.deck.visible = true;
    world.setMirroring(false);
    uPx.value = px;
    uRes.value.set(this.pixels.w, this.pixels.h);
    world.uniforms.uScreen.value.copy(uRes.value);
    renderer.setRenderTarget(this.post.scene);
    renderer.clear();
    renderer.render(this.scene, this.camera);
    const calm = this.config.calmMode;
    this.post.finalMat.uniforms.uExposure.value = (calm ? 0.92 : 1.14) / (1 + this._energy() * 0.11);
    this.post.finalMat.uniforms.uBloom.value = calm ? 0.09 : 0.20;
    this.post.finish();
  }

  /** Keep crisp clarity: modest floor (0.78) and automatic recovery back to 1.0 when frames stay fast. */
  _adapt(dt) {
    if (this.isSoftwareGl || dt > 0.25) return;
    this.avg = lerp(this.avg ?? 0.016, dt, 0.04);
    this.settle = (this.settle ?? 90) - 1;
    if (this.settle > 0) return;
    if (this.avg > 0.028 && this.quality > 0.78) this.quality = Math.max(0.78, this.quality - 0.11);
    else if (this.avg < 0.017 && this.quality < 1) this.quality = Math.min(1, this.quality + 0.11);
    else return;
    this.settle = 120;
    this.resize();
  }
}
