/**
 * Cinema-Grade 3D Pyrotechnics WebGL Engine v2.0 — fireworks.xvis.cc
 * Features:
 * - Three.js + HDR UnrealBloomPass
 * - Continuous 3D Silk Streak Lines (LineSegments) + Custom GLSL Glowing Star Heads
 * - Volumetric Illuminated Pyrotechnic Smoke Plumes
 * - 4 Switchable 3D World Landmark Skylines (Victoria Harbour, Sydney Bridge, Dubai Burj, Liuyang River)
 * - Interactive 3D Orbit Camera + Zoom + Cinematic Auto-Orbit + Click-to-Mega-Firework
 * - Graceful Canvas2D Fallback
 */

import { generateShellParticles, generateTextShellParticles } from "./shells.js";

const MAX_POINTS = 22000;
const MAX_LINE_SEGS = 32000; // 64,000 vertices for continuous glowing 3D streaks
const MAX_SMOKE = 260;
const HORIZON_Y = -22;

const POINT_VERT = /* glsl */ `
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
    gl_PointSize = clamp(aSize * (360.0 / dist), 1.4, 52.0);
    gl_Position = projectionMatrix * mvPosition;
  }
`;

const POINT_FRAG = /* glsl */ `
  varying vec3 vColor;
  varying float vAlpha;
  varying float vTwinkle;
  void main() {
    vec2 cxy = 2.0 * gl_PointCoord - 1.0;
    float r2 = dot(cxy, cxy);
    if (r2 > 1.0) discard;
    float glow = exp(-r2 * 3.3);
    float core = exp(-r2 * 12.0);
    vec3 col = mix(vColor, vec3(1.0, 0.98, 0.94), core * 0.68);
    float alpha = glow * vAlpha * vTwinkle;
    gl_FragColor = vec4(col * (1.05 + core * 0.95), alpha);
  }
`;

const SMOKE_VERT = /* glsl */ `
  attribute float aSize;
  attribute float aAlpha;
  varying vec3 vColor;
  varying float vAlpha;
  void main() {
    vColor = color;
    vAlpha = aAlpha;
    vec4 mvPosition = modelViewMatrix * vec4(position, 1.0);
    float dist = max(16.0, -mvPosition.z);
    gl_PointSize = clamp(aSize * (420.0 / dist), 8.0, 140.0);
    gl_Position = projectionMatrix * mvPosition;
  }
`;

const SMOKE_FRAG = /* glsl */ `
  varying vec3 vColor;
  varying float vAlpha;
  void main() {
    vec2 cxy = 2.0 * gl_PointCoord - 1.0;
    float r2 = dot(cxy, cxy);
    if (r2 > 1.0) discard;
    float puff = pow(1.0 - r2, 2.2);
    gl_FragColor = vec4(vColor, puff * vAlpha);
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
      orbitTour: false,
      skylineId: contract.blessing_presets[0].skyline_id || "victoria_harbour",
    };

    this.rockets = [];
    this.sparks = [];
    this.smokePuffs = [];
    this.totalLaunched = 0;
    this.running = true;
    this.mode = "webgl";

    this.blessingMessages =
      Array.isArray(contract.blessing_messages) && contract.blessing_messages.length > 0
        ? contract.blessing_messages
        : ["新年快乐", "万事顺遂", "平安喜乐", "福运满堂", "心想事成", "鸿运当头"];
    this.blessingIndex = 0;
    this.nextBlessingTimer = 14.5;

    this.nextAutoTimer = 0.2;
    this.lastFrame = performance.now();
    this.lastStatsPush = 0;

    // 3D Spherical Orbit Camera state (portrait mobile automatically pulls back)
    const initAspect = (container.clientWidth || window.innerWidth) / (container.clientHeight || window.innerHeight);
    this.camYaw = 0;
    this.camPitch = 0.08;
    this.camDist = initAspect < 0.8 ? 112 : initAspect < 1.1 ? 98 : 86;
    this.targetYaw = 0;
    this.targetPitch = 0.08;
    this.targetDist = this.camDist;
    this._dragState = null;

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

    // Dazzling opening show: symmetrical multi-shell salute + "2027" + universal blessing firework text
    setTimeout(() => {
      if (!this.running) return;
      this.launchAtTarget({ x: -30, y: 20, z: -12 }, { shellId: "kamuro", isMega: false });
      this.launchAtTarget({ x: 30, y: 20, z: -12 }, { shellId: "kamuro", isMega: false });
      setTimeout(() => {
        if (!this.running) return;
        this.launchAtTarget({ x: -16, y: 27, z: -14 }, { shellId: "sanshakudama", isMega: true });
        this.launchAtTarget({ x: 16, y: 27, z: -14 }, { shellId: "senrin", isMega: true });
      }, 280);
      setTimeout(() => {
        if (!this.running) return;
        this.launchAtTarget({ x: 0, y: 29, z: -18 }, { shellId: "auspicious_cloud", isMega: true });
        this.launchBlessingPair(this.blessingMessages[0]);
        this.blessingIndex = 1 % this.blessingMessages.length;
      }, 680);
      setTimeout(() => {
        if (!this.running) return;
        this.launchAtTarget({ x: -34, y: 24, z: -16 }, { shellId: "nagaoka_phoenix", isMega: false });
        this.launchAtTarget({ x: 34, y: 24, z: -16 }, { shellId: "tree_of_life", isMega: false });
      }, 1450);
    }, 180);

    this._loop(performance.now());
  }

  _initThree(THREE, EffectComposer, RenderPass, UnrealBloomPass) {
    const w = this.container.clientWidth || window.innerWidth;
    const h = this.container.clientHeight || window.innerHeight;

    this.scene = new THREE.Scene();
    this.scene.fog = new THREE.FogExp2(0x070a14, 0.0038);

    this.camera = new THREE.PerspectiveCamera(52, w / h, 0.5, 480);
    this.camera.position.set(0, 8, this.camDist);
    this.camera.lookAt(0, 8, 0);

    this.renderer = new THREE.WebGLRenderer({
      antialias: false,
      powerPreference: "high-performance",
      alpha: false,
    });
    this.renderer.setSize(w, h);
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.18;
    this.container.innerHTML = "";
    this.container.appendChild(this.renderer.domElement);

    // HDR Selective Bloom
    this.composer = new EffectComposer(this.renderer);
    this.composer.addPass(new RenderPass(this.scene, this.camera));
    this.bloomPass = new UnrealBloomPass(new THREE.Vector2(w, h), 1.22, 0.58, 0.14);
    this.composer.addPass(this.bloomPass);

    this._buildNightSkyAndStars(THREE);
    this._buildWaterAndLighting(THREE);
    this._buildSkylines(THREE);
    this._buildParticleAndStreakBuffers(THREE);
    this._buildSmokeBuffer(THREE);
    this._buildFlashLights(THREE);
  }

  _buildNightSkyAndStars(THREE) {
    const count = 1100;
    const pos = new Float32Array(count * 3);
    const col = new Float32Array(count * 3);
    for (let i = 0; i < count; i++) {
      const theta = Math.random() * Math.PI * 2;
      const phi = Math.random() * Math.PI * 0.46;
      const r = 190 + Math.random() * 60;
      pos[i * 3] = Math.sin(phi) * Math.cos(theta) * r;
      pos[i * 3 + 1] = HORIZON_Y + Math.cos(phi) * r;
      pos[i * 3 + 2] = Math.sin(phi) * Math.sin(theta) * r;
      const tint = 0.72 + Math.random() * 0.28;
      col[i * 3] = tint * 0.9;
      col[i * 3 + 1] = tint * 0.95;
      col[i * 3 + 2] = tint;
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute("position", new THREE.BufferAttribute(pos, 3));
    geo.setAttribute("color", new THREE.BufferAttribute(col, 3));
    const mat = new THREE.PointsMaterial({
      size: 1.15,
      vertexColors: true,
      transparent: true,
      opacity: 0.8,
      depthWrite: false,
    });
    this.scene.add(new THREE.Points(geo, mat));
  }

  _buildWaterAndLighting(THREE) {
    this.scene.add(new THREE.AmbientLight(0x1b2744, 1.4));

    const waterGeo = new THREE.PlaneGeometry(460, 260);
    const waterMat = new THREE.MeshStandardMaterial({
      color: 0x050912,
      roughness: 0.14,
      metalness: 0.86,
    });
    const water = new THREE.Mesh(waterGeo, waterMat);
    water.rotation.x = -Math.PI / 2;
    water.position.set(0, HORIZON_Y, 0);
    this.scene.add(water);
  }

  _buildSkylines(THREE) {
    this.skylineGroups = new Map();
    const buildingMat = new THREE.MeshStandardMaterial({
      color: 0x0d1322,
      roughness: 0.62,
      metalness: 0.32,
    });
    const steelMat = new THREE.MeshStandardMaterial({
      color: 0x162036,
      roughness: 0.45,
      metalness: 0.65,
    });
    const sailMat = new THREE.MeshStandardMaterial({
      color: 0x1d2942,
      roughness: 0.35,
      metalness: 0.25,
    });

    const addWindowPoints = (group, positions, colors) => {
      if (positions.length === 0) return;
      const geo = new THREE.BufferGeometry();
      geo.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
      geo.setAttribute("color", new THREE.Float32BufferAttribute(colors, 3));
      group.add(
        new THREE.Points(
          geo,
          new THREE.PointsMaterial({ size: 0.78, vertexColors: true, transparent: true, opacity: 0.86 }),
        ),
      );
    };

    const warmAmber = new THREE.Color(0xffcf77);
    const coolWhite = new THREE.Color(0xbcd4ff);
    const goldBeacon = new THREE.Color(0xffa94d);

    // 1. Victoria Harbour — Modern Dense Waterfront Metropolis
    const gVic = new THREE.Group();
    const vicPos = [];
    const vicCol = [];
    for (let i = 0; i < 66; i++) {
      const x = -114 + i * 3.5 + (Math.random() - 0.5) * 1.4;
      const z = -28 - Math.random() * 24;
      const bw = 2.0 + Math.random() * 3.1;
      const bd = 2.2 + Math.random() * 3.0;
      const centerBoost = Math.max(0, 1 - Math.abs(x) / 68);
      const bh = 4.5 + Math.random() * (9 + centerBoost * 16);
      const m = new THREE.Mesh(new THREE.BoxGeometry(bw, bh, bd), buildingMat);
      m.position.set(x, HORIZON_Y + bh / 2, z);
      gVic.add(m);
      if (bh > 20 && Math.random() < 0.6) {
        const sp = new THREE.Mesh(new THREE.ConeGeometry(0.2, 5.2, 6), steelMat);
        sp.position.set(x, HORIZON_Y + bh + 2.6, z);
        gVic.add(sp);
      }
      const rows = Math.floor(bh / 1.5);
      const cols = Math.max(1, Math.floor(bw / 0.85));
      for (let r = 1; r < rows; r++) {
        for (let c = 0; c < cols; c++) {
          if (Math.random() < 0.28) {
            vicPos.push(x - bw * 0.36 + (cols > 1 ? (c / (cols - 1)) * bw * 0.72 : 0), HORIZON_Y + r * 1.4, z + bd * 0.52);
            const wc = Math.random() < 0.72 ? warmAmber : coolWhite;
            vicCol.push(wc.r * 0.75, wc.g * 0.75, wc.b * 0.75);
          }
        }
      }
    }
    addWindowPoints(gVic, vicPos, vicCol);
    this.scene.add(gVic);
    this.skylineGroups.set("victoria_harbour", gVic);

    // 2. Sydney Harbour — 3D Arch Bridge + Opera House Sails
    const gSyd = new THREE.Group();
    const sydPos = [];
    const sydCol = [];
    const bridgeZ = -30;
    // Deck
    const deck = new THREE.Mesh(new THREE.BoxGeometry(92, 1.1, 3.2), steelMat);
    deck.position.set(-8, HORIZON_Y + 6.5, bridgeZ);
    gSyd.add(deck);
    // Stone Pylons
    for (const px of [-42, 26]) {
      const pylon = new THREE.Mesh(new THREE.BoxGeometry(4.2, 15.5, 4.4), buildingMat);
      pylon.position.set(px, HORIZON_Y + 7.75, bridgeZ);
      gSyd.add(pylon);
    }
    // Bridge Arch + Suspenders + Arch Lights
    const archSegs = 28;
    for (let i = 0; i <= archSegs; i++) {
      const t = i / archSegs;
      const ax = -42 + t * 68;
      const ay = HORIZON_Y + 6.5 + Math.sin(t * Math.PI) * 14.5;
      const node = new THREE.Mesh(new THREE.BoxGeometry(2.7, 0.9, 2.2), steelMat);
      node.position.set(ax, ay, bridgeZ);
      gSyd.add(node);
      if (i > 1 && i < archSegs - 1 && i % 2 === 0) {
        const h = ay - (HORIZON_Y + 6.5);
        const cable = new THREE.Mesh(new THREE.BoxGeometry(0.18, h, 0.18), steelMat);
        cable.position.set(ax, HORIZON_Y + 6.5 + h / 2, bridgeZ);
        gSyd.add(cable);
      }
      sydPos.push(ax, ay + 0.5, bridgeZ + 1.2);
      sydCol.push(goldBeacon.r, goldBeacon.g, goldBeacon.b);
    }
    // Iconic Opera House Sails on the right
    for (let s = 0; s < 4; s++) {
      const sh = 6.5 + (s % 2) * 2.8;
      const sail = new THREE.Mesh(new THREE.ConeGeometry(3.4, sh, 4), sailMat);
      sail.position.set(36 + s * 4.2, HORIZON_Y + sh * 0.45, bridgeZ + 6);
      sail.rotation.z = -0.22;
      gSyd.add(sail);
    }
    addWindowPoints(gSyd, sydPos, sydCol);
    this.scene.add(gSyd);
    this.skylineGroups.set("sydney_harbour", gSyd);

    // 3. Dubai Burj Khalifa — Towering 3D Stepped Spire
    const gDub = new THREE.Group();
    const dubPos = [];
    const dubCol = [];
    const tiers = [
      { w: 7.5, h: 9, y: 4.5 },
      { w: 5.8, h: 9, y: 13.5 },
      { w: 4.2, h: 8, y: 22 },
      { w: 2.8, h: 7.5, y: 29.7 },
      { w: 1.6, h: 7, y: 37 },
      { w: 0.6, h: 6.5, y: 43.5 },
    ];
    for (const tier of tiers) {
      const mesh = new THREE.Mesh(new THREE.BoxGeometry(tier.w, tier.h, tier.w), steelMat);
      mesh.position.set(0, HORIZON_Y + tier.y, -32);
      gDub.add(mesh);
      for (let r = 0; r < 6; r++) {
        dubPos.push((Math.random() - 0.5) * tier.w * 0.8, HORIZON_Y + tier.y - tier.h * 0.4 + (r / 6) * tier.h, -32 + tier.w * 0.52);
        dubCol.push(coolWhite.r, coolWhite.g, coolWhite.b);
      }
    }
    // Flanking Downtown Dubai Towers
    for (let i = 0; i < 34; i++) {
      const side = i % 2 === 0 ? 1 : -1;
      const x = side * (12 + Math.floor(i / 2) * 5.2);
      const bh = 6 + Math.random() * 14;
      const m = new THREE.Mesh(new THREE.BoxGeometry(3.2, bh, 3.2), buildingMat);
      m.position.set(x, HORIZON_Y + bh / 2, -34 - Math.random() * 14);
      gDub.add(m);
      dubPos.push(x, HORIZON_Y + bh - 1, -32);
      dubCol.push(warmAmber.r * 0.8, warmAmber.g * 0.8, warmAmber.b * 0.8);
    }
    addWindowPoints(gDub, dubPos, dubCol);
    this.scene.add(gDub);
    this.skylineGroups.set("dubai_burj", gDub);

    // 4. Liuyang River — Misty Mountains + Eastern Waterside Pavilion
    const gLiu = new THREE.Group();
    const liuPos = [];
    const liuCol = [];
    const mtnMat = new THREE.MeshStandardMaterial({ color: 0x0b1220, roughness: 0.9, metalness: 0.08 });
    for (let i = 0; i < 9; i++) {
      const mx = -95 + i * 24;
      const mh = 12 + (i % 3) * 7 + Math.random() * 4;
      const mtn = new THREE.Mesh(new THREE.ConeGeometry(22 + Math.random() * 8, mh, 5), mtnMat);
      mtn.position.set(mx, HORIZON_Y + mh * 0.45, -52 - (i % 2) * 14);
      gLiu.add(mtn);
    }
    // Eastern Pavilion Silhouette on Left Waterfront
    const pavBase = new THREE.Mesh(new THREE.BoxGeometry(9, 4.2, 6), buildingMat);
    pavBase.position.set(-22, HORIZON_Y + 2.1, -24);
    gLiu.add(pavBase);
    const roof1 = new THREE.Mesh(new THREE.ConeGeometry(7.2, 3.2, 4), steelMat);
    roof1.position.set(-22, HORIZON_Y + 5.6, -24);
    roof1.rotation.y = Math.PI / 4;
    gLiu.add(roof1);
    const roof2 = new THREE.Mesh(new THREE.ConeGeometry(4.8, 2.6, 4), steelMat);
    roof2.position.set(-22, HORIZON_Y + 8.1, -24);
    roof2.rotation.y = Math.PI / 4;
    gLiu.add(roof2);
    // Warm waterfront lanterns along the river promenade
    for (let lx = -65; lx <= 65; lx += 6.5) {
      liuPos.push(lx, HORIZON_Y + 1.1, -22);
      liuCol.push(goldBeacon.r, goldBeacon.g * 0.85, goldBeacon.b * 0.55);
    }
    addWindowPoints(gLiu, liuPos, liuCol);
    this.scene.add(gLiu);
    this.skylineGroups.set("liuyang_river", gLiu);

    this.setSkyline(this.config.skylineId);
  }

  setSkyline(skylineId) {
    this.config.skylineId = skylineId;
    if (!this.skylineGroups) return;
    for (const [id, group] of this.skylineGroups) {
      group.visible = id === skylineId;
    }
  }

  _buildParticleAndStreakBuffers(THREE) {
    // 1. Glowing Star Heads
    this.posArr = new Float32Array(MAX_POINTS * 3);
    this.colArr = new Float32Array(MAX_POINTS * 3);
    this.sizeArr = new Float32Array(MAX_POINTS);
    this.alphaArr = new Float32Array(MAX_POINTS);
    this.twinkleArr = new Float32Array(MAX_POINTS);

    this.pGeo = new THREE.BufferGeometry();
    this.pGeo.setAttribute("position", new THREE.BufferAttribute(this.posArr, 3));
    this.pGeo.setAttribute("color", new THREE.BufferAttribute(this.colArr, 3));
    this.pGeo.setAttribute("aSize", new THREE.BufferAttribute(this.sizeArr, 1));
    this.pGeo.setAttribute("aAlpha", new THREE.BufferAttribute(this.alphaArr, 1));
    this.pGeo.setAttribute("aTwinkle", new THREE.BufferAttribute(this.twinkleArr, 1));

    const pMat = new THREE.ShaderMaterial({
      vertexShader: POINT_VERT,
      fragmentShader: POINT_FRAG,
      vertexColors: true,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });

    this.pointsMesh = new THREE.Points(this.pGeo, pMat);
    this.pointsMesh.frustumCulled = false;
    this.scene.add(this.pointsMesh);

    // 2. Continuous 3D Luminous Silk Streak Lines (LineSegments)
    this.linePosArr = new Float32Array(MAX_LINE_SEGS * 2 * 3);
    this.lineColArr = new Float32Array(MAX_LINE_SEGS * 2 * 3);
    this.lineGeo = new THREE.BufferGeometry();
    this.lineGeo.setAttribute("position", new THREE.BufferAttribute(this.linePosArr, 3));
    this.lineGeo.setAttribute("color", new THREE.BufferAttribute(this.lineColArr, 3));

    const lMat = new THREE.LineBasicMaterial({
      vertexColors: true,
      transparent: true,
      opacity: 0.76,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });

    this.linesMesh = new THREE.LineSegments(this.lineGeo, lMat);
    this.linesMesh.frustumCulled = false;
    this.scene.add(this.linesMesh);
  }

  _buildSmokeBuffer(THREE) {
    this.smokePos = new Float32Array(MAX_SMOKE * 3);
    this.smokeCol = new Float32Array(MAX_SMOKE * 3);
    this.smokeSize = new Float32Array(MAX_SMOKE);
    this.smokeAlpha = new Float32Array(MAX_SMOKE);

    this.smokeGeo = new THREE.BufferGeometry();
    this.smokeGeo.setAttribute("position", new THREE.BufferAttribute(this.smokePos, 3));
    this.smokeGeo.setAttribute("color", new THREE.BufferAttribute(this.smokeCol, 3));
    this.smokeGeo.setAttribute("aSize", new THREE.BufferAttribute(this.smokeSize, 1));
    this.smokeGeo.setAttribute("aAlpha", new THREE.BufferAttribute(this.smokeAlpha, 1));

    const sMat = new THREE.ShaderMaterial({
      vertexShader: SMOKE_VERT,
      fragmentShader: SMOKE_FRAG,
      vertexColors: true,
      transparent: true,
      depthWrite: false,
      blending: THREE.NormalBlending,
    });

    this.smokeMesh = new THREE.Points(this.smokeGeo, sMat);
    this.smokeMesh.frustumCulled = false;
    this.scene.add(this.smokeMesh);
  }

  _buildFlashLights(THREE) {
    this.flashLights = [];
    for (let i = 0; i < 4; i++) {
      const light = new THREE.PointLight(0xffd166, 0, 155, 1.4);
      light.position.set(0, 20, 0);
      this.scene.add(light);
      this.flashLights.push({ light, life: 0, maxLife: 0.55, peak: 0, rgb: { r: 1, g: 0.85, b: 0.5 } });
    }
  }

  _triggerSkyFlash(origin, rgb, isMega) {
    if (this.mode !== "webgl" || this.config.calmMode) return;
    const slot = this.flashLights.reduce((a, b) => (a.life < b.life ? a : b));
    slot.light.position.set(origin.x, origin.y, origin.z + 10);
    slot.light.color.setRGB(rgb.r, rgb.g, rgb.b);
    slot.rgb = rgb;
    slot.peak = isMega ? 18 : 10;
    slot.maxLife = isMega ? 0.68 : 0.44;
    slot.life = slot.maxLife;
  }

  _spawnSmoke(origin, rgb, isMega) {
    if (this.mode !== "webgl" || this.config.calmMode) return;
    const count = isMega ? 8 : 4;
    for (let i = 0; i < count; i++) {
      if (this.smokePuffs.length >= MAX_SMOKE) this.smokePuffs.shift();
      this.smokePuffs.push({
        x: origin.x + (Math.random() - 0.5) * 6,
        y: origin.y + (Math.random() - 0.5) * 6,
        z: origin.z + (Math.random() - 0.5) * 6,
        vx: 0.6 + Math.random() * 0.9,
        vy: 0.5 + Math.random() * 0.8,
        vz: (Math.random() - 0.5) * 0.5,
        r: rgb.r * 0.45 + 0.14,
        g: rgb.g * 0.45 + 0.15,
        b: rgb.b * 0.45 + 0.18,
        size: (isMega ? 14 : 9) + Math.random() * 8,
        age: 0,
        life: 3.4 + Math.random() * 1.8,
      });
    }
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

    el.addEventListener("pointerdown", (e) => {
      if (e.button !== 0 && e.button !== 2) return;
      this.audio.unlock();
      this._dragState = {
        startX: e.clientX,
        startY: e.clientY,
        lastX: e.clientX,
        lastY: e.clientY,
        moved: false,
        button: e.button,
      };
    });

    el.addEventListener("pointermove", (e) => {
      if (this._dragState) {
        const dx = e.clientX - this._dragState.lastX;
        const dy = e.clientY - this._dragState.lastY;
        const total = Math.hypot(e.clientX - this._dragState.startX, e.clientY - this._dragState.startY);
        if (total > 8) {
          this._dragState.moved = true;
          this.targetYaw -= dx * 0.0065;
          this.targetPitch = Math.max(-0.14, Math.min(0.42, this.targetPitch + dy * 0.0045));
        }
        this._dragState.lastX = e.clientX;
        this._dragState.lastY = e.clientY;
      }
    });

    const finishPointer = (e) => {
      if (!this._dragState) return;
      const wasClick = !this._dragState.moved && this._dragState.button === 0;
      this._dragState = null;
      if (wasClick) {
        const rect = el.getBoundingClientRect();
        const ndcX = ((e.clientX - rect.left) / rect.width) * 2 - 1;
        const ndcY = -((e.clientY - rect.top) / rect.height) * 2 + 1;
        const world = this._unprojectToFireworkPlane(ndcX, ndcY);
        this.launchAtTarget(world, { isMega: true, instant: this.config.clickInstant });
      }
    };

    el.addEventListener("pointerup", finishPointer);
    el.addEventListener("pointercancel", () => {
      this._dragState = null;
    });
    el.addEventListener("contextmenu", (e) => e.preventDefault());

    el.addEventListener(
      "wheel",
      (e) => {
        if (this.mode !== "webgl") return;
        this.targetDist = Math.max(54, Math.min(126, this.targetDist + e.deltaY * 0.04));
      },
      { passive: true },
    );
  }

  _unprojectToFireworkPlane(ndcX, ndcY) {
    if (this.mode === "webgl" && this.THREE && this.camera) {
      const vec = new this.THREE.Vector3(ndcX, ndcY, 0.5);
      vec.unproject(this.camera);
      const dir = vec.sub(this.camera.position).normalize();
      const targetPlaneNormal = new this.THREE.Vector3(0, 0, 1);
      const denom = dir.dot(targetPlaneNormal);
      if (Math.abs(denom) > 0.05) {
        const t = -this.camera.position.z / dir.z;
        if (t > 5 && t < 240) {
          const pos = this.camera.position.clone().add(dir.multiplyScalar(t));
          return {
            x: Math.max(-56, Math.min(56, pos.x)),
            y: Math.max(HORIZON_Y + 8, Math.min(46, pos.y)),
            z: (Math.random() - 0.5) * 10,
          };
        }
      }
    }
    return {
      x: ndcX * 42,
      y: Math.max(HORIZON_Y + 10, ndcY * 32 + 10),
      z: 0,
    };
  }

  updateConfig(partial) {
    Object.assign(this.config, partial);
    if (partial.skylineId) {
      this.setSkyline(partial.skylineId);
    }
    if (this.bloomPass) {
      this.bloomPass.strength = this.config.calmMode ? 0.72 : 1.22;
    }
  }

  setRunning(flag) {
    this.running = Boolean(flag);
    if (this.running) this.lastFrame = performance.now();
  }

  _pickShellDef(explicitId) {
    if (explicitId && this.shellsById.has(explicitId)) {
      return this.shellsById.get(explicitId);
    }
    const pool =
      this.config.activeShellIds.length > 0 ? this.config.activeShellIds : ["chrysanthemum"];
    const id = pool[Math.floor(Math.random() * pool.length)];
    return this.shellsById.get(id) || this.contract.shells[0];
  }

  launchRandom(overrides = {}) {
    const x = overrides.x ?? (Math.random() - 0.5) * 68;
    const z = overrides.z ?? -6 - Math.random() * 20;
    const targetY = overrides.targetY ?? 12 + Math.random() * 24;
    this.launchAtTarget(
      { x, y: targetY, z },
      { shellId: overrides.shellId, isMega: Boolean(overrides.isMega), instant: false },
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

  _getTextWidthScale() {
    const w = this.container.clientWidth || window.innerWidth;
    const h = this.container.clientHeight || window.innerHeight;
    const aspect = w / Math.max(1, h);
    if (aspect < 0.65) return 0.72;
    if (aspect < 0.85) return 0.84;
    if (aspect < 1.1) return 0.94;
    return 1.0;
  }

  launchBlessingPair(blessingText = "新年快乐") {
    const widthScale = this._getTextWidthScale();
    this.launchTextShell("2027", { x: 0, y: 27, z: -2 }, { widthScale: widthScale * 1.08 });
    if (blessingText && blessingText !== "2027") {
      setTimeout(() => {
        if (!this.running) return;
        this.launchTextShell(blessingText, { x: 0, y: 12.5, z: -2 }, { widthScale: widthScale * 0.94 });
      }, 360);
    }
  }

  triggerGrandSalvo(wishText = "2027") {
    this.audio.unlock();
    const positions = [-36, -20, 20, 36];
    positions.forEach((x, idx) => {
      setTimeout(() => {
        if (!this.running) return;
        this.launchAtTarget(
          { x, y: 17 + (idx % 2) * 9 + Math.random() * 4, z: -10 - Math.random() * 8 },
          { isMega: idx === 1 || idx === 2 },
        );
      }, idx * 120);
    });
    setTimeout(() => {
      if (!this.running) return;
      const text = wishText && wishText !== "2027" ? wishText : this.blessingMessages[this.blessingIndex % this.blessingMessages.length];
      this.blessingIndex = (this.blessingIndex + 1) % this.blessingMessages.length;
      this.launchBlessingPair(text);
    }, 300);
  }

  launchTextShell(text = "2027", target = { x: 0, y: 25, z: -2 }, opts = {}) {
    this.audio.unlock();
    this.totalLaunched += 1;
    const widthScale = opts.widthScale ?? this._getTextWidthScale();
    const particles = generateTextShellParticles({
      text,
      origin: target,
      palette: this.config.palette,
      burstScale: this.config.burstScale * 1.12,
      widthScale,
    });
    for (let i = 0; i < particles.length; i++) {
      if (this.sparks.length >= MAX_POINTS - 500) break;
      const p = particles[i];
      p.age = 0;
      p.splitDone = true;
      p.history = [];
      this.sparks.push(p);
    }
    this._spawnShockwaveRing(target, { r: 1.0, g: 0.86, b: 0.45 });
    this._triggerSkyFlash(target, { r: 1.0, g: 0.82, b: 0.4 }, true);
    this._spawnSmoke(target, { r: 1.0, g: 0.82, b: 0.4 }, true);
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
      if (this.sparks.length >= MAX_POINTS - 200) break;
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
        life: 0.36,
        age: 0,
        drag: 0.92,
        gravity: 0.4,
        trailLen: 3,
        twinkle: 0.1,
        crackle: false,
        splitAt: 0,
        splitType: "cross",
        spin: 0,
        flutter: 0,
        phase: 0,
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
      if (this.sparks.length >= MAX_POINTS - 500) break;
      const p = generated[i];
      p.age = 0;
      p.splitDone = false;
      p.history = [];
      this.sparks.push(p);
    }

    if (generated.length > 0) {
      this._triggerSkyFlash(origin, generated[0].color, isMega);
      this._spawnSmoke(origin, generated[0].color, isMega);
      if (isMega) this._spawnShockwaveRing(origin, generated[0].color);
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
    // 1. Continuous organic auto-launcher (denser multi-shell salves + periodic 2027 blessing text)
    if (this.config.autoLaunch) {
      this.nextAutoTimer -= dt;
      if (this.nextAutoTimer <= 0) {
        const rate = this.config.calmMode
          ? Math.max(0.35, this.config.launchRate * 0.45)
          : this.config.launchRate;
        this.launchRandom();
        if (!this.config.calmMode && Math.random() < 0.45) {
          setTimeout(() => {
            if (this.running && this.config.autoLaunch) this.launchRandom();
          }, 160 + Math.random() * 220);
        }
        const baseInterval = 0.95 / Math.max(0.25, rate);
        this.nextAutoTimer = baseInterval * (0.55 + Math.random() * 0.85);
      }

      if (!this.config.calmMode) {
        this.nextBlessingTimer -= dt;
        if (this.nextBlessingTimer <= 0) {
          const msg = this.blessingMessages[this.blessingIndex % this.blessingMessages.length];
          this.blessingIndex = (this.blessingIndex + 1) % this.blessingMessages.length;
          this.launchAtTarget({ x: -28, y: 20, z: -14 }, { shellId: "kamuro", isMega: false });
          this.launchAtTarget({ x: 28, y: 20, z: -14 }, { shellId: "senrin", isMega: false });
          this.launchBlessingPair(msg);
          this.nextBlessingTimer = 14.5 + Math.random() * 3.0;
        }
      }
    }

    // 2. Update rockets
    for (let i = this.rockets.length - 1; i >= 0; i--) {
      const r = this.rockets[i];
      r.age += dt;
      r.vy -= r.g * dt;
      const sway = Math.sin(r.age * 9 + r.wobblePhase) * 0.9;
      r.x += (r.vx + sway) * dt;
      r.y += r.vy * dt;
      r.z += r.vz * dt;

      if (this.sparks.length < MAX_POINTS - 200) {
        this.sparks.push({
          x: r.x + (Math.random() - 0.5) * 0.3,
          y: r.y,
          z: r.z,
          vx: (Math.random() - 0.5) * 1.4,
          vy: -3.5 - Math.random() * 2.5,
          vz: (Math.random() - 0.5) * 1.4,
          color: { r: 1.0, g: 0.85, b: 0.5 },
          endColor: { r: 1.0, g: 0.45, b: 0.15 },
          size: r.isMega ? 2.6 : 1.9,
          life: 0.44 + Math.random() * 0.2,
          age: 0,
          drag: 0.94,
          gravity: 5.0,
          trailLen: 4,
          twinkle: 0.3,
          crackle: false,
          splitAt: 0,
          splitType: "cross",
          spin: 0,
          flutter: 0,
          phase: 0,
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

    // 3. Update sparks + helical spin + leaf flutter + Crossette/Senrin splits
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
        if (s.history.length > maxCoords) s.history.splice(0, 3);
      }

      const d = Math.pow(s.drag, dragPow);
      s.vx *= d;
      s.vy = s.vy * d - s.gravity * dt;
      s.vz *= d;

      // Italian Farfalle / Tourbillon 3D corkscrew spin
      if (s.spin !== 0) {
        const ang = s.age * s.spin + s.phase;
        s.vx += Math.cos(ang) * 24 * dt;
        s.vz += Math.sin(ang) * 24 * dt;
      }

      // Falling Leaves lateral aerodynamic flutter
      if (s.flutter > 0) {
        const fl = Math.sin(s.age * s.flutter + s.phase) * 9.5;
        s.x += fl * dt;
      }

      s.x += s.vx * dt;
      s.y += s.vy * dt;
      s.z += s.vz * dt;

      if (s.splitAt > 0 && !s.splitDone && s.age / s.life >= s.splitAt) {
        s.splitDone = true;
        if (s.splitType === "flower") {
          // Japanese Senrin: mini 16-star colorful flower burst!
          for (let k = 0; k < 16; k++) {
            const phi = Math.acos(1 - (2 * (k + 0.5)) / 16);
            const theta = Math.PI * (1 + Math.sqrt(5)) * k;
            const spd = 9.5 + Math.random() * 2.5;
            spawned.push({
              x: s.x,
              y: s.y,
              z: s.z,
              vx: Math.sin(phi) * Math.cos(theta) * spd,
              vy: Math.cos(phi) * spd,
              vz: Math.sin(phi) * Math.sin(theta) * spd,
              color: s.color,
              endColor: s.endColor,
              size: 2.2,
              life: 1.05 + Math.random() * 0.3,
              age: 0,
              drag: 0.955,
              gravity: 4.5,
              trailLen: 6,
              twinkle: 0.55,
              crackle: false,
              splitAt: 0,
              splitType: "cross",
              spin: 0,
              flutter: 0,
              phase: 0,
              splitDone: true,
              isCloud: false,
              history: [],
            });
          }
        } else {
          // Crossette 4-way perpendicular fracture
          const dirs = [[1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0]];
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
              life: 0.8 + Math.random() * 0.25,
              age: 0,
              drag: 0.96,
              gravity: 5.2,
              trailLen: 6,
              twinkle: 0.45,
              crackle: false,
              splitAt: 0,
              splitType: "cross",
              spin: 0,
              flutter: 0,
              phase: 0,
              splitDone: true,
              isCloud: false,
              history: [],
            });
          }
        }
      }
    }

    for (let i = 0; i < spawned.length && this.sparks.length < MAX_POINTS - 200; i++) {
      this.sparks.push(spawned[i]);
    }

    // 4. Update volumetric smoke puffs
    for (let i = this.smokePuffs.length - 1; i >= 0; i--) {
      const m = this.smokePuffs[i];
      m.age += dt;
      if (m.age >= m.life) {
        this.smokePuffs.splice(i, 1);
        continue;
      }
      m.x += m.vx * dt;
      m.y += m.vy * dt;
      m.z += m.vz * dt;
      m.size += 2.2 * dt;
    }

    // 5. Decay dynamic flash lights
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
    // 3D Spherical Orbit Camera update
    if (this.config.orbitTour && !this.config.calmMode && !this._dragState) {
      this.targetYaw = Math.sin(now * 0.00022) * 0.58;
      this.targetPitch = 0.08 + Math.sin(now * 0.00017) * 0.07;
    }
    this.camYaw += (this.targetYaw - this.camYaw) * 0.06;
    this.camPitch += (this.targetPitch - this.camPitch) * 0.06;
    this.camDist += (this.targetDist - this.camDist) * 0.08;

    const lookY = 8;
    this.camera.position.x = Math.sin(this.camYaw) * Math.cos(this.camPitch) * this.camDist;
    this.camera.position.y = lookY + Math.sin(this.camPitch) * this.camDist;
    this.camera.position.z = Math.cos(this.camYaw) * Math.cos(this.camPitch) * this.camDist;
    this.camera.lookAt(0, lookY, 0);

    let pPtr = 0;
    let lPtr = 0;

    const writePoint = (x, y, z, r, g, b, size, alpha, twinkle) => {
      if (pPtr >= MAX_POINTS) return;
      const i3 = pPtr * 3;
      this.posArr[i3] = x;
      this.posArr[i3 + 1] = y;
      this.posArr[i3 + 2] = z;
      this.colArr[i3] = r;
      this.colArr[i3 + 1] = g;
      this.colArr[i3 + 2] = b;
      this.sizeArr[pPtr] = size;
      this.alphaArr[pPtr] = alpha;
      this.twinkleArr[pPtr] = twinkle;
      pPtr += 1;
    };

    const writeSeg = (x1, y1, z1, r1, g1, b1, x2, y2, z2, r2, g2, b2) => {
      if (lPtr >= MAX_LINE_SEGS) return;
      const i6 = lPtr * 6;
      this.linePosArr[i6] = x1;
      this.linePosArr[i6 + 1] = y1;
      this.linePosArr[i6 + 2] = z1;
      this.linePosArr[i6 + 3] = x2;
      this.linePosArr[i6 + 4] = y2;
      this.linePosArr[i6 + 5] = z2;
      this.lineColArr[i6] = r1;
      this.lineColArr[i6 + 1] = g1;
      this.lineColArr[i6 + 2] = b1;
      this.lineColArr[i6 + 3] = r2;
      this.lineColArr[i6 + 4] = g2;
      this.lineColArr[i6 + 5] = b2;
      lPtr += 1;
    };

    // Rockets
    for (let i = 0; i < this.rockets.length; i++) {
      const r = this.rockets[i];
      writePoint(r.x, r.y, r.z, 1.0, 0.94, 0.72, r.isMega ? 5.2 : 3.6, 1.0, 1.0);
    }

    // Sparks + Continuous 3D Silk Streaks + Mirror Water Reflections
    const tSec = now * 0.001;
    for (let i = 0; i < this.sparks.length; i++) {
      const s = this.sparks[i];
      const progress = s.age / s.life;
      const fade = s.isCloud
        ? Math.sin(Math.min(1, progress) * Math.PI) * 0.65
        : Math.pow(1 - progress, 1.32);
      const r = s.color.r + (s.endColor.r - s.color.r) * progress;
      const g = s.color.g + (s.endColor.g - s.color.g) * progress;
      const b = s.color.b + (s.endColor.b - s.color.b) * progress;

      let tw = 1.0;
      if (s.crackle && progress > 0.42) {
        tw = Math.sin(tSec * 52 + i * 13.7) > 0.3 ? 1.55 : 0.12;
      } else if (s.twinkle > 0.15) {
        tw = 1.0 - s.twinkle * 0.45 * (0.5 + 0.5 * Math.sin(tSec * 22 + i * 7.1));
      }

      writePoint(s.x, s.y, s.z, r, g, b, s.size, fade, tw);

      // Continuous glowing silk ribbon streaks
      const hist = s.history;
      const segs = hist.length / 3;
      if (!s.isCloud && segs >= 2) {
        let prevX = s.x;
        let prevY = s.y;
        let prevZ = s.z;
        let prevF = fade * 0.85;
        for (let h = segs - 1; h >= 0; h--) {
          const hx = hist[h * 3];
          const hy = hist[h * 3 + 1];
          const hz = hist[h * 3 + 2];
          const curF = fade * (h / segs) * 0.78;
          writeSeg(prevX, prevY, prevZ, r * prevF, g * prevF, b * prevF, hx, hy, hz, r * curF, g * curF, b * curF);
          prevX = hx;
          prevY = hy;
          prevZ = hz;
          prevF = curF;
        }
      }

      // Mirror water reflection below horizon
      if (i % 3 === 0 && s.y > HORIZON_Y + 2) {
        const mirrorY = HORIZON_Y - (s.y - HORIZON_Y) * 0.5;
        const rippleX = s.x + Math.sin(tSec * 4.5 + s.y * 0.6) * 0.6;
        writePoint(rippleX, mirrorY, s.z, r * 0.68, g * 0.68, b * 0.72, s.size * 1.15, fade * 0.25, 1.0);
      }
    }

    this.pGeo.setDrawRange(0, pPtr);
    this.pGeo.attributes.position.needsUpdate = true;
    this.pGeo.attributes.color.needsUpdate = true;
    this.pGeo.attributes.aSize.needsUpdate = true;
    this.pGeo.attributes.aAlpha.needsUpdate = true;
    this.pGeo.attributes.aTwinkle.needsUpdate = true;

    this.lineGeo.setDrawRange(0, lPtr * 2);
    this.lineGeo.attributes.position.needsUpdate = true;
    this.lineGeo.attributes.color.needsUpdate = true;

    // Volumetric Smoke illuminated by active flash lights
    let sPtr = 0;
    const activeFlash = this.flashLights.find((f) => f.life > 0);
    for (let i = 0; i < this.smokePuffs.length && sPtr < MAX_SMOKE; i++) {
      const m = this.smokePuffs[i];
      const prog = m.age / m.life;
      const a = Math.sin(Math.min(1, prog) * Math.PI) * 0.14;
      const boost = activeFlash ? (activeFlash.life / activeFlash.maxLife) * 0.35 : 0;
      const i3 = sPtr * 3;
      this.smokePos[i3] = m.x;
      this.smokePos[i3 + 1] = m.y;
      this.smokePos[i3 + 2] = m.z;
      this.smokeCol[i3] = Math.min(1, m.r + (activeFlash ? activeFlash.rgb.r * boost : 0));
      this.smokeCol[i3 + 1] = Math.min(1, m.g + (activeFlash ? activeFlash.rgb.g * boost : 0));
      this.smokeCol[i3 + 2] = Math.min(1, m.b + (activeFlash ? activeFlash.rgb.b * boost : 0));
      this.smokeSize[sPtr] = m.size;
      this.smokeAlpha[sPtr] = a;
      sPtr += 1;
    }
    this.smokeGeo.setDrawRange(0, sPtr);
    this.smokeGeo.attributes.position.needsUpdate = true;
    this.smokeGeo.attributes.color.needsUpdate = true;
    this.smokeGeo.attributes.aSize.needsUpdate = true;
    this.smokeGeo.attributes.aAlpha.needsUpdate = true;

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
        renderer: this.mode === "webgl" ? "3D HDR Silk Trails" : "Canvas2D Fallback",
      });
    }
  }

  _onResize() {
    const w = this.container.clientWidth || window.innerWidth;
    const h = this.container.clientHeight || window.innerHeight;
    const aspect = w / Math.max(1, h);
    if (this.mode === "webgl" && this.renderer && this.camera) {
      this.camera.aspect = aspect;
      this.camera.updateProjectionMatrix();
      this.renderer.setSize(w, h);
      this.composer.setSize(w, h);
      if (!this._dragState) {
        this.targetDist = aspect < 0.8 ? 112 : aspect < 1.1 ? 98 : 86;
      }
    } else if (this.canvas2d) {
      this.canvas2d.width = w;
      this.canvas2d.height = h;
    }
  }
}
