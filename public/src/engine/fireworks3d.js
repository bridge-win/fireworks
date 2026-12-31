/**
 * 3D Pyrotechnics WebGL Stage Engine — fireworks.xvis.cc
 * Three.js + HDR UnrealBloomPass + Custom GLSL Particles + 3D Urban Skyline + Mirror Water Reflections
 * Includes seamless Canvas2D fallback if WebGL/CDN fails.
 */

import { generateShellParticles, generateTextShellParticles } from "./shells.js";

const MAX_PARTICLES = 26000;
const HORIZON_Y = -22;

const VERT_SHADER = /* glsl */ `
  attribute float aSize;
  attribute float aAlpha;
  attribute float aTwinkle;
  varying vec3 vColor;
  varying float vAlpha;
  varying float vTwinkle;
  void main() {
    vColor = color;
    vAlpha = aAlpha;
    vTwinkle = aTwinkle;
    vec4 mvPosition = modelViewMatrix * vec4(position, 1.0);
    float dist = max(12.0, -mvPosition.z);
    gl_PointSize = clamp(aSize * (340.0 / dist), 1.2, 46.0);
    gl_Position = projectionMatrix * mvPosition;
  }
`;

const FRAG_SHADER = /* glsl */ `
  varying vec3 vColor;
  varying float vAlpha;
  varying float vTwinkle;
  void main() {
    vec2 cxy = 2.0 * gl_PointCoord - 1.0;
    float r2 = dot(cxy, cxy);
    if (r2 > 1.0) discard;
    float glow = exp(-r2 * 3.4);
    float core = exp(-r2 * 11.0);
    vec3 col = mix(vColor, vec3(1.0, 0.98, 0.94), core * 0.65);
    float alpha = glow * vAlpha * vTwinkle;
    gl_FragColor = vec4(col * (1.0 + core * 0.9), alpha);
  }
`;

export class Fireworks3DEngine {
  constructor({ container, contract, audio, onStats }) {
    this.container = container;
    this.contract = contract;
    this.audio = audio;
    this.onStats = onStats;

    this.shellsById = new Map(contract.shells.map((s) => [s.id, s]));
    this.config = {
      activeShellIds: contract.blessing_presets[0].shells.slice(),
      palette: contract.blessing_presets[0].palette.slice(),
      launchRate: contract.blessing_presets[0].launch_rate,
      burstScale: contract.blessing_presets[0].burst_scale,
      trailFactor: 1.0,
      gravityFactor: 1.0,
      crackleIntensity: 0.55,
      clickInstant: false,
      calmMode: false,
      autoLaunch: true,
    };

    this.rockets = [];
    this.sparks = [];
    this.flashes = [];
    this.totalLaunched = 0;
    this.running = true;
    this.mode = "webgl";

    this.nextAutoTimer = 0.25;
    this.lastFrame = performance.now();
    this.lastStatsPush = 0;
    this.pointerNdc = { x: 0, y: 0 };
    this.cameraTargetX = 0;
    this.cameraTargetY = 6;

    this._raf = null;
    this._boundResize = () => this._onResize();
  }

  async init() {
    try {
      const THREE = await import("three");
      const { EffectComposer } = await import("three/addons/postprocessing/EffectComposer.js");
      const { RenderPass } = await import("three/addons/postprocessing/RenderPass.js");
      const { UnrealBloomPass } = await import("three/addons/postprocessing/UnrealBloomPass.js");

      this.THREE = THREE;
      this._initThree(THREE, EffectComposer, RenderPass, UnrealBloomPass);
      this.mode = "webgl";
    } catch (err) {
      console.warn("WebGL/Three.js unavailable, switching to Canvas2D fallback:", err);
      this._initCanvas2D();
      this.mode = "canvas2d";
    }

    this._bindInteractions();
    window.addEventListener("resize", this._boundResize);

    // Opening celebratory 2-shell welcome volley
    setTimeout(() => {
      if (this.running) {
        this.launchRandom({ x: -16, targetY: 22 });
        setTimeout(() => this.launchRandom({ x: 14, targetY: 26 }), 420);
      }
    }, 240);

    this._loop(performance.now());
  }

  _initThree(THREE, EffectComposer, RenderPass, UnrealBloomPass) {
    const w = this.container.clientWidth || window.innerWidth;
    const h = this.container.clientHeight || window.innerHeight;

    this.scene = new THREE.Scene();
    this.scene.fog = new THREE.FogExp2(0x070a14, 0.0042);

    this.camera = new THREE.PerspectiveCamera(52, w / h, 0.5, 420);
    this.camera.position.set(0, 6, 86);
    this.camera.lookAt(0, 8, 0);

    this.renderer = new THREE.WebGLRenderer({
      antialias: false,
      powerPreference: "high-performance",
      alpha: false,
    });
    this.renderer.setSize(w, h);
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.15;
    this.container.innerHTML = "";
    this.container.appendChild(this.renderer.domElement);

    // Post-processing HDR Selective Bloom
    this.composer = new EffectComposer(this.renderer);
    this.composer.addPass(new RenderPass(this.scene, this.camera));
    this.bloomPass = new UnrealBloomPass(new THREE.Vector2(w, h), 1.15, 0.55, 0.14);
    this.composer.addPass(this.bloomPass);

    this._buildNightSkyAndStars(THREE);
    this._buildCitySkylineAndWater(THREE);
    this._buildParticleBuffers(THREE);
    this._buildFlashLights(THREE);
  }

  _buildNightSkyAndStars(THREE) {
    // Twinkling deep-space starfield
    const count = 900;
    const pos = new Float32Array(count * 3);
    const col = new Float32Array(count * 3);
    for (let i = 0; i < count; i++) {
      pos[i * 3] = (Math.random() - 0.5) * 320;
      pos[i * 3 + 1] = HORIZON_Y + 6 + Math.random() * 145;
      pos[i * 3 + 2] = -140 - Math.random() * 90;
      const tint = 0.72 + Math.random() * 0.28;
      col[i * 3] = tint * 0.92;
      col[i * 3 + 1] = tint * 0.95;
      col[i * 3 + 2] = tint;
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute("position", new THREE.BufferAttribute(pos, 3));
    geo.setAttribute("color", new THREE.BufferAttribute(col, 3));
    const mat = new THREE.PointsMaterial({
      size: 1.1,
      vertexColors: true,
      transparent: true,
      opacity: 0.78,
      depthWrite: false,
    });
    this.scene.add(new THREE.Points(geo, mat));
  }

  _buildCitySkylineAndWater(THREE) {
    // Ambient twilight fill so skyline silhouette reads cleanly
    this.scene.add(new THREE.AmbientLight(0x1b2744, 1.35));

    // Dark mirror river water plane
    const waterGeo = new THREE.PlaneGeometry(360, 140);
    const waterMat = new THREE.MeshStandardMaterial({
      color: 0x060a14,
      roughness: 0.16,
      metalness: 0.82,
    });
    const water = new THREE.Mesh(waterGeo, waterMat);
    water.rotation.x = -Math.PI / 2;
    water.position.set(0, HORIZON_Y, 12);
    this.scene.add(water);

    // Procedural 3D Urban Waterfront Skyline (for festive city warmth)
    const skylineGroup = new THREE.Group();
    const buildingMat = new THREE.MeshStandardMaterial({
      color: 0x0d1322,
      roughness: 0.65,
      metalness: 0.3,
    });

    const windowPositions = [];
    const windowColors = [];
    const warmAmber = new THREE.Color(0xffcf77);
    const coolWhite = new THREE.Color(0xbcd4ff);

    for (let i = 0; i < 64; i++) {
      const x = -110 + i * 3.5 + (Math.random() - 0.5) * 1.6;
      const z = -26 - Math.random() * 24;
      const bw = 2.0 + Math.random() * 3.2;
      const bd = 2.2 + Math.random() * 3.2;
      // Central iconic cluster taller than edges
      const centerBoost = Math.max(0, 1 - Math.abs(x) / 68);
      const bh = 4.5 + Math.random() * (9 + centerBoost * 15);

      const mesh = new THREE.Mesh(new THREE.BoxGeometry(bw, bh, bd), buildingMat);
      mesh.position.set(x, HORIZON_Y + bh / 2, z);
      skylineGroup.add(mesh);

      // Optional spire on iconic central skyscrapers
      if (bh > 19 && Math.random() < 0.55) {
        const spire = new THREE.Mesh(new THREE.ConeGeometry(0.18, 4.5, 6), buildingMat);
        spire.position.set(x, HORIZON_Y + bh + 2.2, z);
        skylineGroup.add(spire);
      }

      // Warm lit apartment/office windows
      const rows = Math.floor(bh / 1.5);
      const cols = Math.max(1, Math.floor(bw / 0.85));
      for (let r = 1; r < rows; r++) {
        for (let c = 0; c < cols; c++) {
          if (Math.random() < 0.28) {
            const wx = x - bw * 0.36 + (cols > 1 ? (c / (cols - 1)) * bw * 0.72 : 0);
            const wy = HORIZON_Y + r * 1.4;
            const wz = z + bd * 0.51;
            windowPositions.push(wx, wy, wz);
            const wc = Math.random() < 0.72 ? warmAmber : coolWhite;
            windowColors.push(wc.r * 0.75, wc.g * 0.75, wc.b * 0.75);
          }
        }
      }
    }
    this.scene.add(skylineGroup);

    // Render city windows as crisp glowing points
    if (windowPositions.length > 0) {
      const wGeo = new THREE.BufferGeometry();
      wGeo.setAttribute("position", new THREE.Float32BufferAttribute(windowPositions, 3));
      wGeo.setAttribute("color", new THREE.Float32BufferAttribute(windowColors, 3));
      const wMat = new THREE.PointsMaterial({
        size: 0.75,
        vertexColors: true,
        transparent: true,
        opacity: 0.82,
      });
      this.scene.add(new THREE.Points(wGeo, wMat));
    }
  }

  _buildParticleBuffers(THREE) {
    this.posArr = new Float32Array(MAX_PARTICLES * 3);
    this.colArr = new Float32Array(MAX_PARTICLES * 3);
    this.sizeArr = new Float32Array(MAX_PARTICLES);
    this.alphaArr = new Float32Array(MAX_PARTICLES);
    this.twinkleArr = new Float32Array(MAX_PARTICLES);

    this.pGeo = new THREE.BufferGeometry();
    this.pGeo.setAttribute("position", new THREE.BufferAttribute(this.posArr, 3));
    this.pGeo.setAttribute("color", new THREE.BufferAttribute(this.colArr, 3));
    this.pGeo.setAttribute("aSize", new THREE.BufferAttribute(this.sizeArr, 1));
    this.pGeo.setAttribute("aAlpha", new THREE.BufferAttribute(this.alphaArr, 1));
    this.pGeo.setAttribute("aTwinkle", new THREE.BufferAttribute(this.twinkleArr, 1));

    const mat = new THREE.ShaderMaterial({
      vertexShader: VERT_SHADER,
      fragmentShader: FRAG_SHADER,
      vertexColors: true,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });

    this.pointsMesh = new THREE.Points(this.pGeo, mat);
    this.pointsMesh.frustumCulled = false;
    this.scene.add(this.pointsMesh);
  }

  _buildFlashLights(THREE) {
    this.flashLights = [];
    for (let i = 0; i < 4; i++) {
      const light = new THREE.PointLight(0xffd166, 0, 140, 1.5);
      light.position.set(0, 20, 0);
      this.scene.add(light);
      this.flashLights.push({ light, life: 0, maxLife: 0.55, peak: 0 });
    }
  }

  _triggerSkyFlash(origin, rgb, isMega) {
    if (this.mode !== "webgl" || this.config.calmMode) return;
    const slot = this.flashLights.reduce((a, b) => (a.life < b.life ? a : b));
    slot.light.position.set(origin.x, origin.y, origin.z + 10);
    slot.light.color.setRGB(rgb.r, rgb.g, rgb.b);
    slot.peak = isMega ? 16 : 9;
    slot.maxLife = isMega ? 0.65 : 0.42;
    slot.life = slot.maxLife;
  }

  _initCanvas2D() {
    this.canvas2d = document.createElement("canvas");
    this.ctx2d = this.canvas2d.getContext("2d");
    this.container.innerHTML = "";
    this.container.appendChild(this.canvas2d);
    this._onResize();
  }

  _bindInteractions() {
    const el = this.container;
    el.addEventListener("pointermove", (e) => {
      const rect = el.getBoundingClientRect();
      this.pointerNdc.x = ((e.clientX - rect.left) / rect.width) * 2 - 1;
      this.pointerNdc.y = -((e.clientY - rect.top) / rect.height) * 2 + 1;
      if (!this.config.calmMode) {
        this.cameraTargetX = this.pointerNdc.x * 6.5;
        this.cameraTargetY = 6 + this.pointerNdc.y * 2.8;
      }
    });

    el.addEventListener("pointerdown", (e) => {
      if (e.button !== 0) return;
      this.audio.unlock();
      const rect = el.getBoundingClientRect();
      const ndcX = ((e.clientX - rect.left) / rect.width) * 2 - 1;
      const ndcY = -((e.clientY - rect.top) / rect.height) * 2 + 1;
      const world = this._unprojectToFireworkPlane(ndcX, ndcY);
      this.launchAtTarget(world, { isMega: true, instant: this.config.clickInstant });
    });
  }

  _unprojectToFireworkPlane(ndcX, ndcY) {
    if (this.mode === "webgl" && this.THREE && this.camera) {
      const vec = new this.THREE.Vector3(ndcX, ndcY, 0.5);
      vec.unproject(this.camera);
      const dir = vec.sub(this.camera.position).normalize();
      const t = -this.camera.position.z / dir.z;
      const pos = this.camera.position.clone().add(dir.multiplyScalar(t));
      return {
        x: Math.max(-54, Math.min(54, pos.x)),
        y: Math.max(HORIZON_Y + 8, Math.min(44, pos.y)),
        z: (Math.random() - 0.5) * 10,
      };
    }
    return {
      x: ndcX * 42,
      y: Math.max(HORIZON_Y + 10, ndcY * 32 + 10),
      z: 0,
    };
  }

  updateConfig(partial) {
    Object.assign(this.config, partial);
    if (this.bloomPass) {
      this.bloomPass.strength = this.config.calmMode ? 0.72 : 1.15;
    }
  }

  setRunning(flag) {
    this.running = Boolean(flag);
    if (this.running) {
      this.lastFrame = performance.now();
    }
  }

  _pickShellDef(explicitId) {
    if (explicitId && this.shellsById.has(explicitId)) {
      return this.shellsById.get(explicitId);
    }
    const pool =
      this.config.activeShellIds.length > 0
        ? this.config.activeShellIds
        : ["chrysanthemum"];
    const id = pool[Math.floor(Math.random() * pool.length)];
    return this.shellsById.get(id) || this.contract.shells[0];
  }

  launchRandom(overrides = {}) {
    const x = overrides.x ?? (Math.random() - 0.5) * 68;
    const z = overrides.z ?? -6 - Math.random() * 20;
    const targetY = overrides.targetY ?? 12 + Math.random() * 24;
    this.launchAtTarget(
      { x, y: targetY, z },
      {
        shellId: overrides.shellId,
        isMega: Boolean(overrides.isMega),
        instant: false,
      },
    );
  }

  launchAtTarget(target, { shellId = null, isMega = false, instant = false } = {}) {
    const shellDef = this._pickShellDef(shellId);
    this.totalLaunched += 1;
    const pan = Math.max(-0.85, Math.min(0.85, target.x / 50));

    if (instant) {
      this._detonate(target, shellDef, isMega);
      return;
    }

    const startX = target.x + (Math.random() - 0.5) * 7;
    const startY = HORIZON_Y + 0.5;
    const startZ = target.z;
    const flightTime = isMega ? 0.72 : 0.85 + Math.random() * 0.35;
    const g = 14;
    const vx = (target.x - startX) / flightTime;
    const vy = (target.y - startY + 0.5 * g * flightTime * flightTime) / flightTime;
    const vz = (target.z - startZ) / flightTime;

    this.rockets.push({
      x: startX,
      y: startY,
      z: startZ,
      vx,
      vy,
      vz,
      g,
      age: 0,
      fuse: flightTime,
      shellDef,
      isMega,
      wobblePhase: Math.random() * Math.PI * 2,
    });

    this.audio.playLaunch(pan, isMega);
  }

  /** Grand Salvo: synchronized multi-shell celebration across the skyline + center 2027 text shell */
  triggerGrandSalvo(wishText = "2027") {
    this.audio.unlock();
    const positions = [-34, -18, 18, 34];
    positions.forEach((x, idx) => {
      setTimeout(() => {
        if (!this.running) return;
        this.launchAtTarget(
          { x, y: 18 + (idx % 2) * 8 + Math.random() * 4, z: -8 - Math.random() * 8 },
          { isMega: idx === 1 || idx === 2 },
        );
      }, idx * 130);
    });
    setTimeout(() => {
      if (this.running) {
        this.launchTextShell(wishText, { x: 0, y: 24, z: -2 });
      }
    }, 320);
  }

  /** Launch a glowing 3D Katamono text/number shell (e.g., "2027" or short blessing) */
  launchTextShell(text = "2027", target = { x: 0, y: 24, z: -2 }) {
    this.audio.unlock();
    this.totalLaunched += 1;
    const particles = generateTextShellParticles({
      text,
      origin: target,
      palette: this.config.palette,
      burstScale: this.config.burstScale * 1.15,
    });
    for (let i = 0; i < particles.length; i++) {
      if (this.sparks.length >= MAX_PARTICLES - 500) break;
      const p = particles[i];
      p.age = 0;
      p.splitDone = true;
      p.history = [];
      this.sparks.push(p);
    }
    this._spawnShockwaveRing(target, { r: 1.0, g: 0.86, b: 0.45 });
    this._triggerSkyFlash(target, { r: 1.0, g: 0.82, b: 0.4 }, true);
    this.audio.playExplosion({
      pan: Math.max(-0.85, Math.min(0.85, target.x / 50)),
      scale: 1.35 * this.config.burstScale,
      distanceMeters: 150,
      shellType: "kamuro",
      crackleIntensity: this.config.crackleIntensity,
    });
  }

  _spawnShockwaveRing(origin, rgb) {
    if (this.config.calmMode) return;
    const ringCount = 56;
    for (let i = 0; i < ringCount; i++) {
      if (this.sparks.length >= MAX_PARTICLES - 200) break;
      const a = (i / ringCount) * Math.PI * 2;
      const spd = 28 * this.config.burstScale;
      this.sparks.push({
        x: origin.x,
        y: origin.y,
        z: origin.z,
        vx: Math.cos(a) * spd,
        vy: Math.sin(a) * spd,
        vz: 0,
        color: { r: 1.0, g: 0.96, b: 0.88 },
        endColor: rgb,
        size: 1.9,
        life: 0.38,
        age: 0,
        drag: 0.92,
        gravity: 0.4,
        trailLen: 2,
        twinkle: 0.1,
        crackle: false,
        splitAt: 0,
        splitDone: true,
        isCloud: false,
        history: [],
      });
    }
  }

  _detonate(origin, shellDef, isMega) {
    const generated = generateShellParticles({
      shellDef,
      origin,
      palette: this.config.palette,
      burstScale: this.config.burstScale,
      trailFactor: this.config.trailFactor,
      gravityFactor: this.config.gravityFactor,
      crackleIntensity: this.config.crackleIntensity,
      isMega,
    });

    for (let i = 0; i < generated.length; i++) {
      if (this.sparks.length >= MAX_PARTICLES - 500) break;
      const p = generated[i];
      p.age = 0;
      p.splitDone = false;
      p.history = [];
      this.sparks.push(p);
    }

    if (generated.length > 0) {
      this._triggerSkyFlash(origin, generated[0].color, isMega);
      if (isMega) {
        this._spawnShockwaveRing(origin, generated[0].color);
      }
    }

    const pan = Math.max(-0.88, Math.min(0.88, origin.x / 50));
    const distMeters = Math.hypot(origin.x * 2.2, (origin.y - HORIZON_Y) * 2.6, 120 - origin.z * 2);
    this.audio.playExplosion({
      pan,
      scale: (isMega ? 1.35 : 0.92) * this.config.burstScale,
      distanceMeters: distMeters,
      shellType: shellDef.id,
      crackleIntensity: this.config.crackleIntensity,
    });
  }

  _stepSimulation(dt) {
    // 1. Continuous organic auto-launcher
    if (this.config.autoLaunch) {
      this.nextAutoTimer -= dt;
      if (this.nextAutoTimer <= 0) {
        const rate = this.config.calmMode
          ? Math.max(0.35, this.config.launchRate * 0.45)
          : this.config.launchRate;
        this.launchRandom();
        // Occasional natural paired volley for realistic show rhythm
        if (!this.config.calmMode && Math.random() < 0.24) {
          setTimeout(() => {
            if (this.running && this.config.autoLaunch) this.launchRandom();
          }, 180 + Math.random() * 240);
        }
        const baseInterval = 1.15 / Math.max(0.25, rate);
        this.nextAutoTimer = baseInterval * (0.55 + Math.random() * 0.95);
      }
    }

    // 2. Update ascending rockets
    for (let i = this.rockets.length - 1; i >= 0; i--) {
      const r = this.rockets[i];
      r.age += dt;
      r.vy -= r.g * dt;
      const sway = Math.sin(r.age * 9 + r.wobblePhase) * 0.9;
      r.x += (r.vx + sway) * dt;
      r.y += r.vy * dt;
      r.z += r.vz * dt;

      // Emit glowing rocket ascent trail sparks
      if (this.sparks.length < MAX_PARTICLES - 200) {
        this.sparks.push({
          x: r.x + (Math.random() - 0.5) * 0.35,
          y: r.y,
          z: r.z,
          vx: (Math.random() - 0.5) * 1.4,
          vy: -3.5 - Math.random() * 2.5,
          vz: (Math.random() - 0.5) * 1.4,
          color: { r: 1.0, g: 0.84, b: 0.48 },
          endColor: { r: 1.0, g: 0.45, b: 0.15 },
          size: r.isMega ? 2.6 : 1.9,
          life: 0.42 + Math.random() * 0.2,
          age: 0,
          drag: 0.94,
          gravity: 5.0,
          trailLen: 2,
          twinkle: 0.3,
          crackle: false,
          splitAt: 0,
          splitDone: true,
          isCloud: false,
          history: [],
        });
      }

      if (r.age >= r.fuse) {
        this._detonate({ x: r.x, y: r.y, z: r.z }, r.shellDef, r.isMega);
        this.rockets.splice(i, 1);
      }
    }

    // 3. Update active burst sparks
    const dragPow = dt * 60;
    const spawned = [];
    for (let i = this.sparks.length - 1; i >= 0; i--) {
      const s = this.sparks[i];
      s.age += dt;
      if (s.age >= s.life || s.y < HORIZON_Y - 1) {
        this.sparks.splice(i, 1);
        continue;
      }

      if (s.trailLen > 2) {
        s.history.push(s.x, s.y, s.z);
        const maxCoords = s.trailLen * 3;
        if (s.history.length > maxCoords) {
          s.history.splice(0, 3);
        }
      }

      const d = Math.pow(s.drag, dragPow);
      s.vx *= d;
      s.vy = s.vy * d - s.gravity * dt;
      s.vz *= d;
      s.x += s.vx * dt;
      s.y += s.vy * dt;
      s.z += s.vz * dt;

      // Crossette secondary 4-way split
      if (s.splitAt > 0 && !s.splitDone && s.age / s.life >= s.splitAt) {
        s.splitDone = true;
        const dirs = [
          [1, 0, 0],
          [-1, 0, 0],
          [0, 1, 0],
          [0, -1, 0],
        ];
        for (const [dx, dy, dz] of dirs) {
          spawned.push({
            x: s.x,
            y: s.y,
            z: s.z,
            vx: s.vx * 0.35 + dx * 12,
            vy: s.vy * 0.35 + dy * 12,
            vz: s.vz * 0.35 + dz * 12 + (Math.random() - 0.5) * 4,
            color: s.color,
            endColor: s.endColor,
            size: 2.1,
            life: 0.78 + Math.random() * 0.25,
            age: 0,
            drag: 0.96,
            gravity: 5.2,
            trailLen: 5,
            twinkle: 0.45,
            crackle: false,
            splitAt: 0,
            splitDone: true,
            isCloud: false,
            history: [],
          });
        }
      }
    }

    for (let i = 0; i < spawned.length && this.sparks.length < MAX_PARTICLES - 200; i++) {
      this.sparks.push(spawned[i]);
    }

    // 4. Decay dynamic flash lights
    if (this.flashLights) {
      for (const slot of this.flashLights) {
        if (slot.life > 0) {
          slot.life = Math.max(0, slot.life - dt);
          const ratio = slot.life / slot.maxLife;
          slot.light.intensity = slot.peak * ratio * ratio;
        }
      }
    }
  }

  _renderWebGL(now) {
    // Smooth subtle 3D parallax camera
    this.camera.position.x += (this.cameraTargetX - this.camera.position.x) * 0.035;
    this.camera.position.y += (this.cameraTargetY - this.camera.position.y) * 0.035;
    this.camera.lookAt(0, 8, 0);

    let ptr = 0;
    const writePoint = (x, y, z, r, g, b, size, alpha, twinkle) => {
      if (ptr >= MAX_PARTICLES) return;
      const i3 = ptr * 3;
      this.posArr[i3] = x;
      this.posArr[i3 + 1] = y;
      this.posArr[i3 + 2] = z;
      this.colArr[i3] = r;
      this.colArr[i3 + 1] = g;
      this.colArr[i3 + 2] = b;
      this.sizeArr[ptr] = size;
      this.alphaArr[ptr] = alpha;
      this.twinkleArr[ptr] = twinkle;
      ptr += 1;
    };

    // Draw rocket heads
    for (let i = 0; i < this.rockets.length; i++) {
      const r = this.rockets[i];
      writePoint(r.x, r.y, r.z, 1.0, 0.94, 0.72, r.isMega ? 5.2 : 3.6, 1.0, 1.0);
    }

    // Draw sparks + trails + liquid water reflections
    const tSec = now * 0.001;
    for (let i = 0; i < this.sparks.length; i++) {
      const s = this.sparks[i];
      const progress = s.age / s.life;
      const fade = s.isCloud ? Math.sin(Math.min(1, progress) * Math.PI) * 0.65 : Math.pow(1 - progress, 1.35);
      const r = s.color.r + (s.endColor.r - s.color.r) * progress;
      const g = s.color.g + (s.endColor.g - s.color.g) * progress;
      const b = s.color.b + (s.endColor.b - s.color.b) * progress;

      let tw = 1.0;
      if (s.crackle && progress > 0.42) {
        tw = Math.sin(tSec * 52 + i * 13.7) > 0.3 ? 1.55 : 0.12;
      } else if (s.twinkle > 0.15) {
        tw = 1.0 - s.twinkle * 0.45 * (0.5 + 0.5 * Math.sin(tSec * 22 + i * 7.1));
      }

      // Main star head
      writePoint(s.x, s.y, s.z, r, g, b, s.size, fade, tw);

      // Trail points
      const hist = s.history;
      const segs = hist.length / 3;
      const step = segs > 8 ? 2 : 1;
      for (let h = 0; h < segs; h += step) {
        const frac = (h + 1) / (segs + 1);
        writePoint(
          hist[h * 3],
          hist[h * 3 + 1],
          hist[h * 3 + 2],
          r * 0.9,
          g * 0.85,
          b * 0.85,
          s.size * (0.42 + frac * 0.45),
          fade * frac * 0.46,
          1.0,
        );
      }

      // Subtle mirror water reflection below horizon (every 3rd spark to stay crisp & fast)
      if (i % 3 === 0 && s.y > HORIZON_Y + 2) {
        const mirrorY = HORIZON_Y - (s.y - HORIZON_Y) * 0.52;
        const rippleX = s.x + Math.sin(tSec * 4.5 + s.y * 0.6) * 0.55;
        writePoint(rippleX, mirrorY, s.z, r * 0.68, g * 0.68, b * 0.72, s.size * 1.1, fade * 0.24, 1.0);
      }
    }

    this.pGeo.setDrawRange(0, ptr);
    this.pGeo.attributes.position.needsUpdate = true;
    this.pGeo.attributes.color.needsUpdate = true;
    this.pGeo.attributes.aSize.needsUpdate = true;
    this.pGeo.attributes.aAlpha.needsUpdate = true;
    this.pGeo.attributes.aTwinkle.needsUpdate = true;

    this.composer.render();
  }

  _renderCanvas2D() {
    const ctx = this.ctx2d;
    const w = this.canvas2d.width;
    const h = this.canvas2d.height;
    ctx.fillStyle = "rgba(7, 9, 15, 0.22)";
    ctx.fillRect(0, 0, w, h);

    const sx = w / 110;
    const sy = h / 72;
    const cx = w * 0.5;
    const cy = h * 0.62;

    for (const r of this.rockets) {
      ctx.fillStyle = "#FFF1C4";
      ctx.beginPath();
      ctx.arc(cx + r.x * sx, cy - r.y * sy, 2.5, 0, Math.PI * 2);
      ctx.fill();
    }

    for (const s of this.sparks) {
      const alpha = Math.max(0, 1 - s.age / s.life);
      ctx.fillStyle = `rgba(${Math.round(s.color.r * 255)}, ${Math.round(s.color.g * 255)}, ${Math.round(s.color.b * 255)}, ${alpha})`;
      ctx.beginPath();
      ctx.arc(cx + s.x * sx, cy - s.y * sy, Math.max(1.2, s.size * 0.75), 0, Math.PI * 2);
      ctx.fill();
    }
  }

  _loop(now) {
    this._raf = requestAnimationFrame((t) => this._loop(t));
    if (!this.running) return;

    const dt = Math.min(0.05, Math.max(0.001, (now - this.lastFrame) / 1000));
    this.lastFrame = now;

    this._stepSimulation(dt);
    if (this.mode === "webgl") {
      this._renderWebGL(now);
    } else {
      this._renderCanvas2D();
    }

    if (this.onStats && now - this.lastStatsPush > 300) {
      this.lastStatsPush = now;
      this.onStats({
        particles: this.sparks.length,
        launched: this.totalLaunched,
        renderer: this.mode === "webgl" ? "3D WebGL · HDR Bloom" : "Canvas2D Fallback",
      });
    }
  }

  _onResize() {
    const w = this.container.clientWidth || window.innerWidth;
    const h = this.container.clientHeight || window.innerHeight;
    if (this.mode === "webgl" && this.renderer && this.camera) {
      this.camera.aspect = w / h;
      this.camera.updateProjectionMatrix();
      this.renderer.setSize(w, h);
      this.composer.setSize(w, h);
    } else if (this.canvas2d) {
      this.canvas2d.width = w;
      this.canvas2d.height = h;
    }
  }
}
