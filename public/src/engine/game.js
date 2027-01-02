/**
 * Interactive blessing game layer ("祈福连爆 · 永乐钟鸣"):
 * Glowing 3D blessing orbs rise over the real-world skyline. Tap, swipe, or fire shells
 * near them to trigger domino Flash Chains with pentatonic chimes, charge the Yongle Bell
 * gauge to 100%, and strike the bell for an 8-second slow-motion Zone finale.
 */
import * as THREE from "three";

const MAX_ORBS = 18;
const STORE_BEST = "fireworks_best_score";
const TYPES = [
  { name: "平安", color: "#FFD166", rgb: [1.0, 0.82, 0.40], pts: 100, charge: 9, shell: "chrysanthemum" },
  { name: "喜乐", color: "#FF5E7E", rgb: [1.0, 0.37, 0.50], pts: 120, charge: 10, shell: "peony" },
  { name: "安康", color: "#4CE0B3", rgb: [0.30, 0.88, 0.70], pts: 120, charge: 10, shell: "brocade" },
  { name: "鸿运", color: "#C084FC", rgb: [0.75, 0.52, 0.99], pts: 220, charge: 16, shell: "kamuro" },
];
const RANKS = [
  [0, "点灯人"], [1500, "祈福使"], [5000, "烟火匠"], [12000, "星河主"], [25000, "钟鸣大德"],
];
const FORTUNES = [
  "上上签 · 万事顺遂", "大吉 · 喜乐安康", "鸿运 · 财源广进",
  "祥瑞 · 阖家团圆", "吉签 · 步步高升", "顺遂 · 岁岁平安",
];

export class PyroGame {
  constructor({ engine, audio, onToast, onBellZone }) {
    Object.assign(this, { engine, audio, onToast, onBellZone });
    this.enabled = true;
    this.orbs = [];
    this.score = 0;
    this.best = this._loadBest();
    this.combo = 0;
    this.comboTimer = 0;
    this.energy = 0; // 0..100
    this.zoneTime = 0;
    this.spawnTimer = 1.1;
    this.rankIdx = 0;
    this._pulse = 0;

    this._initMesh();
    this._bindHud();
    this._renderHud();
  }

  _loadBest() {
    try { return Number(localStorage.getItem(STORE_BEST)) || 0; } catch { return 0; }
  }

  _saveBest() {
    if (this.score > this.best) {
      this.best = this.score;
      try { localStorage.setItem(STORE_BEST, String(this.best)); } catch { /* ignore */ }
    }
  }

  _initMesh() {
    this.pos = new Float32Array(MAX_ORBS * 3);
    this.col = new Float32Array(MAX_ORBS * 3);
    this.size = new Float32Array(MAX_ORBS);
    this.phase = new Float32Array(MAX_ORBS);
    const geo = new THREE.BufferGeometry();
    geo.setAttribute("position", new THREE.BufferAttribute(this.pos, 3));
    geo.setAttribute("aCol", new THREE.BufferAttribute(this.col, 3));
    geo.setAttribute("aSize", new THREE.BufferAttribute(this.size, 1));
    geo.setAttribute("aPhase", new THREE.BufferAttribute(this.phase, 1));
    this.uniforms = { uTime: { value: 0 }, uPx: this.engine.pyro.uniforms.uPx };
    const mat = new THREE.ShaderMaterial({
      uniforms: this.uniforms,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      vertexShader: /* glsl */ `
        attribute vec3 aCol;
        attribute float aSize;
        attribute float aPhase;
        uniform float uTime, uPx;
        varying vec3 vCol;
        varying float vPulse;
        void main() {
          vCol = aCol;
          vPulse = 0.86 + 0.14 * sin(uTime * 4.5 + aPhase);
          vec4 mv = modelViewMatrix * vec4(position, 1.0);
          gl_Position = projectionMatrix * mv;
          gl_PointSize = clamp((aSize * vPulse * uPx) / max(1.0, -mv.z), 0.0, 128.0);
        }`,
      fragmentShader: /* glsl */ `
        varying vec3 vCol;
        varying float vPulse;
        void main() {
          vec2 p = gl_PointCoord * 2.0 - 1.0;
          float r = length(p);
          if (r > 1.0) discard;
          float core = exp(-r * r * 14.0);
          float ring = exp(-pow(r - 0.56, 2.0) * 55.0) * 0.72;
          float rays = exp(-abs(p.x) * 14.0) * exp(-abs(p.y) * 2.2) + exp(-abs(p.y) * 14.0) * exp(-abs(p.x) * 2.2);
          float halo = exp(-r * r * 3.0) * 0.45;
          vec3 c = vCol * (halo + ring + rays * 0.45) + vec3(1.0, 0.96, 0.88) * core * 1.65;
          gl_FragColor = vec4(c * vPulse, smoothstep(1.0, 0.1, r));
        }`,
    });
    this.points = new THREE.Points(geo, mat);
    this.points.frustumCulled = false;
    this.points.renderOrder = 12;
    this.engine.mirrored.add(this.points);
  }

  _bindHud() {
    const $ = (id) => document.getElementById(id);
    this.hud = $("game-hud");
    this.elScore = $("game-score");
    this.elRank = $("game-rank");
    this.elMult = $("game-mult");
    this.elFill = $("game-zone-fill");
    this.elZoneBtn = $("btn-zone");
    this.elZoneLabel = $("game-zone-label");
    this.elZoneBtn?.addEventListener("click", () => {
      if (this.energy >= 100 && this.zoneTime <= 0) this.onBellZone?.();
    });
  }

  setEnabled(flag) {
    this.enabled = Boolean(flag);
    this.points.visible = this.enabled;
    if (this.hud) this.hud.hidden = !this.enabled;
    if (!this.enabled) {
      this.orbs = [];
      if (this.zoneTime > 0) this._endZone(false);
    }
  }

  _spawn() {
    if (this.orbs.length >= (this.zoneTime > 0 ? 15 : 9)) return;
    const { halfW, top } = this.engine;
    const roll = Math.random();
    const type = roll > 0.84 ? TYPES[3] : TYPES[Math.floor(Math.random() * 3)];
    this.orbs.push({
      x: (Math.random() * 2 - 1) * halfW * 0.78,
      y: top * 0.16,
      z: -4 - Math.random() * 14,
      vx: (Math.random() - 0.5) * 2.6,
      vy: (this.zoneTime > 0 ? 9.5 : 5.4) + Math.random() * 2.6,
      maxY: top * (0.68 + Math.random() * 0.2),
      size: type === TYPES[3] ? 8.6 : 7.0,
      phase: Math.random() * 6.283,
      type,
      dead: false,
    });
  }

  /** Direct tap or swipe-through hit check in world space. Returns true if an orb was ignited. */
  tryHit(p, radius = 12) {
    if (!this.enabled || !this.orbs.length) return false;
    let best = null, bestD = radius;
    for (const o of this.orbs) {
      if (o.dead) continue;
      const d = Math.hypot(o.x - p.x, o.y - p.y);
      if (d < bestD) { bestD = d; best = o; }
    }
    if (!best) return false;
    this._detonateOrb(best, 0, false);
    return true;
  }

  /** Any manual firework burst can Flash-Chain nearby rising orbs. */
  onBurst(p, power, near) {
    if (!this.enabled || !near) return;
    const r = 13 + power * 15;
    let hits = 0;
    for (const o of this.orbs) {
      if (!o.dead && Math.hypot(o.x - p.x, o.y - p.y) <= r) {
        this._detonateOrb(o, hits++, false);
      }
    }
  }

  /** Striking the Yongle Great Bell triggers Zone (at 100%) or Resonant Sky Clear (< 100%). */
  onBellStrike(power) {
    if (!this.enabled) return;
    if (this.energy >= 100 && this.zoneTime <= 0) {
      this._startZone();
      return;
    }
    // Resonant wave: detonate all live orbs in the sky with +50% blessing bonus
    const live = this.orbs.filter((o) => !o.dead);
    if (live.length) {
      live.forEach((o, i) => setTimeout(() => this._detonateOrb(o, i, true), i * 65));
      this.onToast?.(`钟鸣共振 · 引爆 ${live.length} 枚祈福星弹`);
    }
    this.energy = Math.min(100, this.energy + Math.round(12 + power * 10));
    this._renderHud();
  }

  _detonateOrb(orb, depth, fromBell) {
    if (orb.dead) return;
    orb.dead = true;
    this.combo++;
    this.comboTimer = 3.2;
    const mult = Math.min(8, 1 + Math.floor(this.combo / 3));
    const zoneBonus = this.zoneTime > 0 ? 2 : 1;
    const bellBonus = fromBell ? 1.5 : 1;
    const pts = Math.round(orb.type.pts * mult * zoneBonus * bellBonus);
    this.score += pts;
    this._saveBest();

    if (this.zoneTime <= 0) {
      this.energy = Math.min(100, this.energy + orb.type.charge + Math.min(6, depth * 2));
    }

    const pan = Math.max(-0.8, Math.min(0.8, orb.x / Math.max(1, this.engine.halfW)));
    this.audio.chime(Math.min(9, (this.combo - 1) % 10), pan, Math.min(1, 0.4 + depth * 0.12));
    this.engine.burstAt(
      { x: orb.x, y: orb.y, z: orb.z },
      orb.type.shell,
      Math.min(0.78, 0.36 + depth * 0.08 + (this.zoneTime > 0 ? 0.15 : 0)),
      { near: true, palette: [orb.type.color, "#FFE5A8", "#FFFFFF"], echo: false }
    );

    // Flash Chain: ignite nearby orbs in a staggered domino wave
    if (depth < 5) {
      const chainR = 19 + (this.zoneTime > 0 ? 6 : 0);
      for (const other of this.orbs) {
        if (!other.dead && Math.hypot(other.x - orb.x, other.y - orb.y) < chainR) {
          setTimeout(() => this._detonateOrb(other, depth + 1, fromBell), 85);
        }
      }
    }

    this._checkRank();
    this._renderHud();
  }

  _checkRank() {
    let idx = 0;
    for (let i = 0; i < RANKS.length; i++) if (this.score >= RANKS[i][0]) idx = i;
    if (idx > this.rankIdx) {
      this.rankIdx = idx;
      this.onToast?.(`福运晋升 ·「${RANKS[idx][1]}」`);
      this.engine.writeSky([RANKS[idx][1]]);
    }
  }

  _startZone() {
    this.zoneTime = 8.0;
    this.energy = 100;
    this.engine.zoneActive = true;
    document.body.classList.add("is-zone");
    this.audio.zoneChord();
    this.onToast?.("永乐钟鸣 · 福运时刻开启（8秒双倍连爆）");
    for (let i = 0; i < 6; i++) this._spawn();
    this._renderHud();
  }

  _endZone(celebrate = true) {
    this.zoneTime = 0;
    this.energy = 0;
    this.engine.zoneActive = false;
    document.body.classList.remove("is-zone");
    if (celebrate) {
      const fortune = FORTUNES[Math.floor(Math.random() * FORTUNES.length)];
      this.onToast?.(`福运满载 · ${fortune}`);
      this.engine.grandSalvo(["福运满堂", fortune.split(" · ")[1] || "万事顺遂"]);
    }
    this._renderHud();
  }

  update(dt, real) {
    if (!this.enabled) return;
    this._pulse += real;
    this.uniforms.uTime.value = this._pulse;

    if (this.comboTimer > 0) {
      this.comboTimer -= real;
      if (this.comboTimer <= 0) {
        this.combo = 0;
        this._renderHud();
      }
    }

    if (this.zoneTime > 0) {
      this.zoneTime -= real;
      this.energy = Math.max(0, (this.zoneTime / 8.0) * 100);
      if (this.zoneTime <= 0) this._endZone(true);
      else this._renderHud();
    }

    this.spawnTimer -= real;
    if (this.spawnTimer <= 0) {
      this._spawn();
      this.spawnTimer = this.zoneTime > 0 ? 0.45 : 1.35 + Math.random() * 0.7;
    }

    // Advance orbs
    for (const o of this.orbs) {
      if (o.dead) continue;
      o.x += o.vx * dt + Math.sin(this._pulse * 1.4 + o.phase) * 1.1 * dt;
      o.y += o.vy * dt;
      if (o.y > o.maxY) o.dead = true;
    }
    this.orbs = this.orbs.filter((o) => !o.dead);

    // Sync GPU buffers
    for (let i = 0; i < MAX_ORBS; i++) {
      const o = this.orbs[i];
      if (o) {
        this.pos[i * 3] = o.x;
        this.pos[i * 3 + 1] = o.y;
        this.pos[i * 3 + 2] = o.z;
        this.col[i * 3] = o.type.rgb[0];
        this.col[i * 3 + 1] = o.type.rgb[1];
        this.col[i * 3 + 2] = o.type.rgb[2];
        this.size[i] = o.size;
        this.phase[i] = o.phase;
      } else {
        this.pos[i * 3 + 1] = -999;
        this.size[i] = 0;
      }
    }
    const geo = this.points.geometry;
    geo.attributes.position.needsUpdate = true;
    geo.attributes.aCol.needsUpdate = true;
    geo.attributes.aSize.needsUpdate = true;
    geo.attributes.aPhase.needsUpdate = true;
  }

  _renderHud() {
    if (!this.hud) return;
    const mult = Math.min(8, 1 + Math.floor(this.combo / 3));
    this.elScore.textContent = this.score.toLocaleString("en-US");
    this.elRank.textContent = RANKS[this.rankIdx][1];
    this.elMult.textContent = this.combo >= 2 ? `连爆 ×${mult}` : `最高 ${this.best.toLocaleString("en-US")}`;
    this.elMult.classList.toggle("is-hot", this.combo >= 3);
    this.elFill.style.width = `${Math.round(this.energy)}%`;
    const ready = this.energy >= 100 && this.zoneTime <= 0;
    this.elZoneBtn.classList.toggle("is-ready", ready);
    this.elZoneBtn.classList.toggle("is-active", this.zoneTime > 0);
    this.elZoneLabel.textContent = this.zoneTime > 0
      ? `福运时刻 ${this.zoneTime.toFixed(1)}s`
      : ready ? "撞大钟 · 开启福运时刻" : `钟鸣充能 ${Math.round(this.energy)}%`;
  }
}
