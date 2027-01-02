import * as THREE from "three";
import { FLASHES } from "./pyro.js";
const FADE_OUT = 0.22, FADE_IN = 0.65, SWAY = 0.14, TILT = 1.13, MIN_SKY = 0.42, MIN_GROUND = 0.36;
const FLASH_LIGHT = /* glsl */ `uniform vec3 uFlashPos[${FLASHES}]; uniform vec3 uFlashCol[${FLASHES}];`;
const PANO_VERT = /* glsl */ `
  uniform float uFlip; varying vec3 vDir;
  void main() { vDir = position; gl_Position = projectionMatrix * viewMatrix * vec4(cameraPosition + position * vec3(1.0, uFlip, 1.0), 1.0); }
`;
const PANO_FRAG = /* glsl */ `
  ${FLASH_LIGHT}
  uniform sampler2D uSkyA, uSkyB; uniform vec4 uLookA, uLookB; uniform float uFade; varying vec3 vDir;
  vec3 photo(sampler2D sky, vec4 look, vec3 d) {
    vec2 uv = vec2(atan(d.x, -d.z) / 6.2831853 + look.x, min(acos(clamp(d.y, 0.0, 1.0)) / 1.5707963, 0.9995));
    vec3 c = pow(texture2D(sky, uv, -0.5).rgb, vec3(look.z));
    return c * look.y * (1.0 + look.w * pow(max(c.r, max(c.g, c.b)), 4.0));
  }
  void main() {
    vec3 d = normalize(vDir);
    vec3 col = mix(photo(uSkyA, uLookA, d), uFade > 0.0 ? photo(uSkyB, uLookB, d) : vec3(0.0), uFade);
    vec3 lit = vec3(0.0);
    for (int i = 0; i < ${FLASHES}; i++) {
      float c = max(dot(d, normalize(uFlashPos[i] - cameraPosition * vec3(1.0, 0.2, 1.0))), 0.0);
      lit += uFlashCol[i]; col += uFlashCol[i] * (pow(c, 48.0) * 0.0035 + pow(c, 12.0) * 0.00025);
    }
    col *= 1.0 + lit * 0.06 * exp(-max(d.y, 0.0) * 10.0);
    gl_FragColor = vec4(max(col - vec3(0.0035), vec3(0.0)), 1.0);
  }
`;
const WATER_LOOP = /* glsl */ `
    float dist = length(vDir);
    vec2 a = texture2D(uNoise, vW.xz * vec2(0.020, 0.055) + vec2(uTime * 0.012, uTime * 0.020)).rg;
    vec2 b = texture2D(uNoise, vW.xz * vec2(0.085, 0.19) - vec2(uTime * 0.021, uTime * 0.013)).rg;
    float n = (a.r - 0.5) * 1.2 + (b.r - 0.5) * 0.8;
`;
const PANO_WATER_FRAG = /* glsl */ `
  ${FLASH_LIGHT}
  uniform sampler2D uMirror, uNoise; uniform vec2 uScreen; uniform float uTime; varying vec3 vW, vDir;
  void main() {
    ${WATER_LOOP}
    n /= 1.0 + dist * 0.004;
    vec2 uv = gl_FragCoord.xy / uScreen, amp = vec2(0.008, 0.034) * (0.12 + 34.0 / dist);
    uv.x += n * amp.x;
    vec3 r = vec3(0.0);
    for (int i = 0; i < 6; i++) { float s = (float(i) - 2.5) / 2.5; r += texture2D(uMirror, clamp(uv + vec2(n * amp.x * s, (n + s * 0.75) * amp.y), 0.001, 0.999)).rgb; }
    vec3 col = vec3(0.0008, 0.0014, 0.0026) + (r / 6.0) * (0.62 + 0.36 * smoothstep(20.0, 400.0, dist)) * vec3(0.88, 0.95, 1.0) * (1.0 + n * 1.1);
    for (int i = 0; i < ${FLASHES}; i++) { vec3 l = uFlashPos[i] - vW; col += uFlashCol[i] * 0.005 * max(0.0, 0.6 + n * 2.0) / (1.0 + dot(l, l) * 0.0010); }
    gl_FragColor = vec4(max(col, 0.0), 1.0);
  }
`;
const PHOTO_UV = /* glsl */ `
  vec2 photoUv(vec3 d) {
    if (d.z > -0.02) return vec2(-2.0);
    vec2 p = uCyl > 0.5 ? vec2(atan(d.x, -d.z), d.y / max(length(d.xz), 0.02)) : vec2(d.x, d.y) / (-d.z);
    return vec2(uMap.x + p.x / uMap.z, uMap.y - p.y / uMap.w);
  }
`;
const RELIEF_COMMON = /* glsl */ `
  uniform sampler2D uPhoto, uMaps, uNoise; uniform vec4 uMap; uniform float uCyl, uGain, uTime, uRelief;
  ${FLASH_LIGHT}
  ${PHOTO_UV}
  float inside(vec2 uv) { return step(0.0, uv.x) * step(uv.x, 1.0) * step(0.0, uv.y) * step(uv.y, 1.0); }
  vec3 mapsAt(vec2 uv) { return texture2D(uMaps, vec2(clamp(uv.x, 0.002, 0.998), 1.0 - clamp(uv.y, 0.002, 0.998))).rgb * inside(uv); }
  vec3 toScene(vec3 c) { return -log(1.0 - min(pow(c, vec3(2.2)), vec3(0.97))) / 1.15 * uGain; }
`;
const RELIEF_VERT = /* glsl */ `
  uniform sampler2D uMaps; uniform vec4 uMap; uniform float uCyl, uRelief;
  varying vec3 vPhotoDir, vViewDir, vW;
  ${PHOTO_UV}
  void main() {
    vec3 dir = normalize(position); vPhotoDir = dir;
    vec2 uv = photoUv(dir);
    float inBox = step(0.0, uv.x) * step(uv.x, 1.0) * step(0.0, uv.y) * step(uv.y, 1.0);
    vec3 m = texture2D(uMaps, vec2(clamp(uv.x, 0.002, 0.998), 1.0 - clamp(uv.y, 0.002, 0.998))).rgb;
    vec4 w = modelMatrix * vec4(position * (1.0 - m.b * smoothstep(0.20, 0.72, m.r) * inBox * uRelief * 0.24), 1.0);
    vW = w.xyz; vViewDir = w.xyz - cameraPosition; vViewDir.y *= sign(modelMatrix[1][1]);
    gl_Position = projectionMatrix * viewMatrix * w;
  }
`;
const RELIEF_FRAG = /* glsl */ `
  ${RELIEF_COMMON}
  uniform float uOccluder, uHide; varying vec3 vPhotoDir, vViewDir;
  float starfield(vec3 d) {
    vec3 cell = floor(d * 220.0), f = fract(d * 220.0) - 0.5;
    float h = fract(sin(dot(cell, vec3(127.1, 311.7, 74.7))) * 43758.5453);
    return step(0.993, h) * smoothstep(0.32, 0.04, length(f)) * (0.3 + 0.7 * fract(h * 19.3)) * smoothstep(0.05, 0.42, d.y);
  }
  void main() {
    vec3 pd = normalize(vPhotoDir), vd = normalize(vViewDir);
    vec2 uv = photoUv(pd);
    vec3 m = mapsAt(uv);
    float solid = m.r, water = m.g;
    #ifdef OCCLUDER
      if (solid < 0.01) discard;
    #endif
    if (water > 0.01) {
      float near = clamp((uv.y - uMap.y) * 3.0, 0.0, 1.0);
      vec2 n = texture2D(uNoise, vec2(uv.x * 9.0, uv.y * 34.0 / (0.3 + near)) + uTime * vec2(0.010, 0.032)).rg - 0.5;
      vec2 moved = uv + vec2(n.x * 0.0016, n.x * 0.0048) * (0.15 + near) * water;
      uv = mix(uv, moved, step(0.45, mapsAt(moved).g));
    }
    vec3 photo = toScene(texture2D(uPhoto, vec2(clamp(uv.x, 0.002, 0.998), 1.0 - clamp(uv.y, 0.002, 0.998)), -0.65).rgb);
    photo = mix(photo, vec3(0.004, 0.006, 0.011), smoothstep(0.985, 1.04, uv.y));
    float past = max(-uv.x, uv.x - 1.0);
    float edgeFade = smoothstep(-0.025, 0.018, past);
    float open = max(smoothstep(0.14, -0.01, uv.y), edgeFade);
    if (open > 0.0) {
      vec3 skyBase = mix(vec3(0.018, 0.028, 0.052), vec3(0.003, 0.005, 0.012), smoothstep(-0.04, 0.65, pd.y));
      vec3 horizonGlow = vec3(0.035, 0.028, 0.022) * exp(-abs(pd.y - 0.02) * 14.0);
      vec3 night360 = (skyBase + horizonGlow) * max(0.35, uGain) + vec3(0.62, 0.72, 0.92) * starfield(pd) * 0.20 * max(0.4, uGain);
      if (pd.y < 0.0) night360 = mix(night360, vec3(0.005, 0.007, 0.012), smoothstep(0.0, -0.22, pd.y));
      photo = mix(photo, night360, open);
    }
    vec3 light = vec3(0.0), haze = vec3(0.0);
    for (int i = 0; i < ${FLASHES}; i++) {
      float c = max(dot(vd, normalize(uFlashPos[i] - cameraPosition * vec3(1.0, 0.2, 1.0))), 0.0);
      haze += uFlashCol[i] * (pow(c, 42.0) * 0.008 + pow(c, 10.0) * 0.0008);
      light += uFlashCol[i] * (0.004 + 0.085 * pow(c, 7.0));
    }
    vec3 col = photo * (1.0 + light * (0.28 + 0.72 * solid)) + (photo + 0.0012) * light * solid * 0.34 + haze * (1.0 - max(solid, water));
    #ifdef OCCLUDER
      gl_FragColor = vec4(col * (1.0 - uOccluder), solid * uHide);
    #else
      gl_FragColor = vec4(col, 1.0);
    #endif
  }
`;
const RELIEF_WATER_VERT = /* glsl */ `
  varying vec3 vW, vDir;
  void main() { vec4 w = modelMatrix * vec4(position, 1.0); vW = w.xyz; vDir = w.xyz - cameraPosition; gl_Position = projectionMatrix * viewMatrix * w; }
`;
const RELIEF_WATER_FRAG = /* glsl */ `
  ${RELIEF_COMMON}
  uniform sampler2D uMirror; uniform vec2 uScreen; varying vec3 vW, vDir;
  void main() {
    float water = mapsAt(photoUv(normalize(vDir))).g;
    if (water < 0.01) discard;
    ${WATER_LOOP}
    vec2 uv = gl_FragCoord.xy / uScreen, amp = vec2(0.008, 0.034) * (0.35 + 34.0 / dist);
    uv.x += n * amp.x;
    vec3 r = vec3(0.0);
    for (int i = 0; i < 6; i++) { float s = (float(i) - 2.5) / 2.5; r += texture2D(uMirror, clamp(uv + vec2(n * amp.x * s, (n + s * 0.75) * amp.y), 0.001, 0.999)).rgb; }
    vec3 col = r / 6.0 * (1.12 + 0.72 * smoothstep(20.0, 160.0, dist)) * vec3(0.84, 0.92, 1.0) * (0.8 + n * 1.1);
    for (int i = 0; i < ${FLASHES}; i++) { vec3 l = uFlashPos[i] - vW; col += uFlashCol[i] * 0.016 * max(0.0, 0.6 + n * 2.0) / (1.0 + dot(l, l) * 0.0010); }
    gl_FragColor = vec4(max(col, 0.0) * water, 1.0);
  }
`;
const OSM_VERT = /* glsl */ `
  attribute vec2 aMeta; varying vec3 vW, vN; varying vec2 vUv, vMeta;
  void main() {
    vec4 w = modelMatrix * vec4(position, 1.0);
    vW = w.xyz; vN = normalize(mat3(modelMatrix) * normal); vUv = uv; vMeta = aMeta;
    gl_Position = projectionMatrix * viewMatrix * w;
  }
`;
const OSM_FRAG = /* glsl */ `
  ${RELIEF_COMMON}
  uniform float uCenterZ;
  varying vec3 vW, vN; varying vec2 vUv, vMeta;
  float h2(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
  void main() {
    vec3 dir = normalize(vW - vec3(0.0, 5.4, uCenterZ));
    vec2 puv = photoUv(dir);
    float inHero = smoothstep(-0.06, 0.10, puv.x) * smoothstep(1.06, 0.90, puv.x) * smoothstep(-0.02, 0.06, puv.y) * step(puv.y, 1.0);
    if (inHero > 0.72) discard;
    float dist = length(vW - cameraPosition), fog = smoothstep(380.0, 105.0, dist);
    vec3 base = mix(vec3(0.008, 0.011, 0.018), vec3(0.014, 0.018, 0.028), clamp(vW.y / 42.0, 0.0, 1.0));
    float isRoof = vMeta.y;
    vec3 lit = base * (0.65 + 0.35 * max(0.0, vN.y));
    if (isRoof < 0.5 && vUv.y > 2.5) {
      // Distant delicate architectural pinpoint window lights (no blocky squares)
      vec2 cell = floor(vec2(vUv.x / 1.7, vUv.y / 2.8));
      vec2 f = fract(vec2(vUv.x / 1.7, vUv.y / 2.8));
      float pane = step(0.32, f.x) * step(f.x, 0.68) * step(0.36, f.y) * step(f.y, 0.64);
      float strip = h2(vec2(floor(cell.x * 0.25), cell.y) + vec2(vMeta.x * 37.1, vMeta.x * 11.3));
      float rnd = h2(cell + vec2(vMeta.x * 73.1, vMeta.x * 19.7));
      float on = step(0.76, rnd * 0.6 + strip * 0.4);
      vec3 winCol = mix(vec3(0.95, 0.62, 0.28), vec3(0.65, 0.78, 1.0), step(0.84, rnd));
      lit += winCol * pane * on * (0.14 + 0.22 * fract(rnd * 17.3));
      lit += vec3(0.045, 0.032, 0.020) * smoothstep(7.0, 0.0, vUv.y);
    }
    for (int i = 0; i < ${FLASHES}; i++) {
      vec3 l = uFlashPos[i] - vW;
      float ndl = max(0.10, dot(normalize(vN), normalize(l)));
      lit += uFlashCol[i] * (0.042 * ndl) / (1.0 + dot(l, l) * 0.00022);
    }
    vec3 skyMist = vec3(0.008, 0.012, 0.022);
    vec3 col = mix(skyMist, lit, fog) * max(0.55, uGain);
    gl_FragColor = vec4(col, (1.0 - inHero) * 0.92);
  }
`;

function buildOsmGeometry(data) {
  const pos = [], norm = [], uvs = [], meta = [];
  const pushTri = (a, b, c, nx, ny, nz, ua, va, ub, vb, uc, vc, seed, roof) => {
    pos.push(a[0], a[1], a[2], b[0], b[1], b[2], c[0], c[1], c[2]);
    norm.push(nx, ny, nz, nx, ny, nz, nx, ny, nz);
    uvs.push(ua, va, ub, vb, uc, vc);
    meta.push(seed, roof, seed, roof, seed, roof);
  };
  const scale = 1.0 / 3.0, minRing = 96; // keep all buildings strictly outside the 68-unit walkable plaza
  data.b.forEach((entry, idx) => {
    const h = entry[0] * scale, raw = [];
    for (let i = 1; i + 1 < entry.length; i += 2) raw.push([entry[i] * scale, entry[i + 1] * scale]);
    if (raw.length < 3) return;
    const rcx = raw.reduce((s, p) => s + p[0], 0) / raw.length, rcz = raw.reduce((s, p) => s + p[1], 0) / raw.length;
    const rad = Math.hypot(rcx, rcz) || 1;
    const shift = rad < minRing ? (minRing + rad * 0.55 - rad) / rad : 0;
    const ox = rcx * shift, oz = rcz * shift;
    const pts = raw.map(([x, z]) => [x + ox, z + oz]);
    const seed = ((idx * 2654435761) % 997) / 997;
    let perim = 0;
    for (let i = 0; i < pts.length; i++) {
      const p0 = pts[i], p1 = pts[(i + 1) % pts.length];
      const dx = p1[0] - p0[0], dz = p1[1] - p0[1], len = Math.hypot(dx, dz);
      if (len < 0.05) continue;
      const nx = dz / len, nz = -dx / len, mLen = len * 3.0, mH = entry[0];
      pushTri([p0[0], -8, p0[1]], [p1[0], -8, p1[1]], [p1[0], h, p1[1]], nx, 0, nz, perim, 0, perim + mLen, 0, perim + mLen, mH, seed, 0);
      pushTri([p0[0], -8, p0[1]], [p1[0], h, p1[1]], [p0[0], h, p0[1]], nx, 0, nz, perim, 0, perim + mLen, mH, perim, mH, seed, 0);
      perim += mLen;
    }
    const cx = rcx + ox, cz = rcz + oz;
    for (let i = 0; i < pts.length; i++) {
      const p0 = pts[i], p1 = pts[(i + 1) % pts.length];
      pushTri([cx, h, cz], [p0[0], h, p0[1]], [p1[0], h, p1[1]], 0, 1, 0, 0, 0, 1, 0, 1, 1, seed, 1);
    }
  });
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute("normal", new THREE.Float32BufferAttribute(norm, 3));
  g.setAttribute("uv", new THREE.Float32BufferAttribute(uvs, 2));
  g.setAttribute("aMeta", new THREE.Float32BufferAttribute(meta, 2));
  return g;
}

export class NightWorld {
  constructor(uniforms, { sharp, maxAnisotropy = 8, onScene, onError } = {}) {
    const black = new THREE.DataTexture(new Uint8Array([0, 0, 0, 255]), 1, 1);
    black.needsUpdate = true;
    this.black = black;
    this.sharp = sharp;
    this.maxAnisotropy = maxAnisotropy;
    this.onScene = onScene;
    this.onError = onError;
    this.uniforms = {
      ...uniforms,
      uMirror: { value: null }, uScreen: { value: new THREE.Vector2(1, 1) }, uFlip: { value: 1 }, uFade: { value: 0 },
      uSkyA: { value: black }, uSkyB: { value: black }, uLookA: { value: new THREE.Vector4(0, 0, 2.2, 0) }, uLookB: { value: new THREE.Vector4(0, 0, 2.2, 0) },
      uPhoto: { value: black }, uMaps: { value: black }, uMap: { value: new THREE.Vector4(0.5, 0.6, 2, 1.3) },
      uCyl: { value: 0 }, uGain: { value: 0 }, uRelief: { value: 1 }, uOccluder: { value: 0 }, uHide: { value: 1 }, uCenterZ: { value: 104 },
    };
    const mat = (vertexShader, fragmentShader, extra) => new THREE.ShaderMaterial({ vertexShader, fragmentShader, uniforms: this.uniforms, ...extra });
    this.panoSky = new THREE.Mesh(new THREE.SphereGeometry(2000, 64, 40), mat(PANO_VERT, PANO_FRAG, { side: THREE.DoubleSide, depthWrite: false, depthTest: false }));
    this.panoSky.renderOrder = -10; this.panoSky.frustumCulled = false; this.panoSky.visible = false;
    this.panoWater = new THREE.Mesh(new THREE.CircleGeometry(4000, 64).rotateX(-Math.PI / 2), mat(RELIEF_WATER_VERT, PANO_WATER_FRAG));
    this.panoWater.renderOrder = -5; this.panoWater.visible = false;
    const dome = new THREE.SphereGeometry(360, 160, 80);
    this.reliefBackdrop = new THREE.Mesh(dome, mat(RELIEF_VERT, RELIEF_FRAG, { side: THREE.DoubleSide, depthWrite: false }));
    this.reliefBackdrop.renderOrder = -10; this.reliefBackdrop.frustumCulled = false; this.reliefBackdrop.visible = false;
    this.reliefOccluder = new THREE.Mesh(dome, mat(RELIEF_VERT, RELIEF_FRAG, { side: THREE.DoubleSide, depthWrite: false, transparent: true, defines: { OCCLUDER: 1 } }));
    this.reliefOccluder.renderOrder = 12; this.reliefOccluder.frustumCulled = false; this.reliefOccluder.visible = false;
    this.reliefWater = new THREE.Mesh(new THREE.PlaneGeometry(1400, 760).rotateX(-Math.PI / 2), mat(RELIEF_WATER_VERT, RELIEF_WATER_FRAG, {
      transparent: true, depthWrite: false, blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneFactor,
    }));
    this.reliefWater.renderOrder = 4; this.reliefWater.visible = false;
    this.osmMat = mat(OSM_VERT, OSM_FRAG, { transparent: true, depthWrite: true, side: THREE.DoubleSide });
    this.osmMesh = null;
    this.group = new THREE.Group().add(this.panoSky, this.reliefBackdrop, this.reliefOccluder);
    this.water = new THREE.Group().add(this.panoWater, this.reliefWater);
    this.loader = new THREE.TextureLoader();
    this.mode = null; this.fade = 0; this.yawLimit = Infinity; this.frontTime = 0; this.halfView = 0.65; this.solid = null; this.centerZ = 104;
  }

  setCenter(z) {
    this.centerZ = z;
    this.uniforms.uCenterZ.value = z;
    if (this.osmMesh) this.osmMesh.position.z = z;
  }

  async _loadBitmap(url) {
    const res = await fetch(url);
    if (!res.ok) throw new Error(`${url}: HTTP ${res.status}`);
    const texture = new THREE.Texture(await createImageBitmap(await res.blob()));
    Object.assign(texture, { flipY: false, generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter, magFilter: THREE.LinearFilter, anisotropy: this.maxAnisotropy, wrapS: THREE.RepeatWrapping, needsUpdate: true });
    return texture;
  }

  _clearExtras() {
    if (this.osmMesh) { this.group.remove(this.osmMesh); this.osmMesh.geometry.dispose(); this.osmMesh = null; }
  }

  async _loadOsm(scene, ticket) {
    if (!scene.osm_url) return;
    try {
      const res = await fetch(`./${scene.osm_url}`);
      if (!res.ok || this.ticket !== ticket) return;
      const data = await res.json();
      if (this.ticket !== ticket || !data?.b?.length) return;
      if (this.osmMesh) { this.group.remove(this.osmMesh); this.osmMesh.geometry.dispose(); }
      this.osmMesh = new THREE.Mesh(buildOsmGeometry(data), this.osmMat);
      this.osmMesh.position.set(0, 0, this.centerZ);
      this.osmMesh.renderOrder = -6;
      this.group.add(this.osmMesh);
    } catch { /* optional 360 surround */ }
  }

  async setScene(scene) {
    if (!scene) return false;
    if (this.scene?.id === scene.id && !this.pending) return true;
    const ticket = (this.ticket = Symbol(scene.id));
    const mode = scene.mode === "pano360" ? "pano360" : "relief3d";
    if (mode === "pano360") {
      const { uniforms: u } = this, { heading, exposure, contrast, highlights } = scene.look;
      for (const size of this.sharp ? ["4k", "8k"] : ["4k"]) {
        let texture;
        try { texture = await this._loadBitmap(`./scenes/${scene.id}-${size}.webp`); }
        catch (err) { if (this.ticket === ticket) this.onError?.(scene, err); return false; }
        if (this.ticket !== ticket) return texture.dispose(), false;
        if (size === "4k") this._activatePano(scene, texture, heading, exposure, contrast, highlights);
        else { const slot = this.fading ? u.uSkyB : u.uSkyA; if (slot.value !== this.black) slot.value.dispose(); slot.value = texture; }
      }
      return true;
    }
    let textures;
    try { textures = await Promise.all([`./${scene.image_url}`, `./${scene.maps_url}`].map((url) => this.loader.loadAsync(url))); }
    catch (err) { if (this.ticket === ticket) this.onError?.(scene, err); return false; }
    if (this.ticket !== ticket) { textures.forEach((t) => t.dispose()); return false; }
    textures[0].anisotropy = this.maxAnisotropy;
    textures[0].minFilter = THREE.LinearMipmapLinearFilter;
    textures[0].magFilter = THREE.LinearFilter;
    textures[1].minFilter = textures[1].magFilter = THREE.LinearFilter;
    textures[1].generateMipmaps = false;
    this.pending?.textures.forEach((t) => t.dispose());
    this.pending = { scene, textures, ticket };
    return true;
  }

  _activatePano(scene, texture, heading, exposure, contrast, highlights) {
    const { uniforms: u } = this;
    this._settlePano(); this._clearExtras();
    const wasRelief = this.mode === "relief3d";
    this.mode = "pano360"; this.scene = scene; this.pending = null; this.solid = null; this.yawLimit = Infinity;
    this.reliefBackdrop.visible = this.reliefOccluder.visible = this.reliefWater.visible = false;
    this.panoSky.visible = this.panoWater.visible = true;
    if (wasRelief && u.uSkyA.value !== this.black) { u.uSkyA.value.dispose(); u.uSkyA.value = this.black; }
    u.uSkyB.value = texture; u.uLookB.value.set(heading, exposure, contrast, highlights);
    this.fading = true;
    this.onScene?.(texture, scene);
  }

  _swapRelief() {
    const { scene, textures: [photo, maps], ticket } = this.pending, { uniforms: u } = this;
    this._clearExtras();
    if (u.uPhoto.value !== this.black) u.uPhoto.value.dispose();
    if (u.uMaps.value !== this.black) u.uMaps.value.dispose();
    u.uPhoto.value = photo; u.uMaps.value = maps;
    u.uCyl.value = scene.panorama ? 1 : 0; u.uRelief.value = scene.relief ?? 1.0;
    this.mode = "relief3d"; this.scene = scene; this.pending = null; this.fading = false; this.yawLimit = Infinity;
    this.panoSky.visible = this.panoWater.visible = false;
    this.reliefBackdrop.visible = true;
    this.reliefOccluder.visible = Boolean(scene.behind);
    this.reliefWater.visible = Boolean(scene.water);
    try {
      const canvas = document.createElement("canvas");
      canvas.width = canvas.height = 256;
      const ctx = canvas.getContext("2d", { willReadFrequently: true });
      ctx.drawImage(maps.image, 0, 0, maps.image.width, maps.image.height, 0, 0, 256, 256);
      this.solid = ctx.getImageData(0, 0, 256, 256).data;
    } catch { this.solid = null; }
    this.fit(this.halfView);
    this._loadOsm(scene, ticket);
    this.onScene?.(photo, scene);
  }

  _settlePano() {
    if (!this.fading) return;
    const { uniforms: u } = this;
    if (u.uSkyA.value !== this.black) u.uSkyA.value.dispose();
    u.uSkyA.value = u.uSkyB.value; u.uLookA.value.copy(u.uLookB.value); u.uFade.value = 0; this.fading = false;
  }

  isSolid({ x, y, z }) {
    if (this.mode !== "relief3d" || !this.scene?.behind || !this.solid || z >= 0) return false;
    const map = this.uniforms.uMap.value, pano = this.scene.panorama;
    const u = map.x + (pano ? Math.atan2(x, -z) : x / -z) / map.z;
    const v = map.y - y / (pano ? Math.hypot(x, z) : -z) / map.w;
    if (u < 0 || u >= 1 || v < 0) return false;
    return v >= 1 || this.solid[(Math.floor(v * 256) * 256 + Math.floor(u * 256)) * 4] > 110;
  }

  bringToFront(seconds) { this.frontTime = Math.max(this.frontTime, seconds); }

  fit(halfView) {
    this.halfView = halfView;
    this.yawLimit = Infinity;
    if (this.mode !== "relief3d" || !this.scene || this.uniforms.uPhoto.value === this.black) return;
    const { scene, uniforms } = this, img = uniforms.uPhoto.value.image;
    if (!img) return;
    const aspect = img.width / img.height, reach = halfView + SWAY, half = (scene.panorama ? reach : Math.tan(reach)) * TILT;
    const w = Math.max(half * 2, (MIN_SKY / scene.horizon) * aspect, (MIN_GROUND / Math.max(0.22, 1 - scene.horizon)) * aspect);
    const edge = half / w, focus = Math.min(1 - edge, Math.max(edge, scene.focus));
    uniforms.uMap.value.set(focus, scene.horizon, w, w / aspect);
  }

  setMirroring(on) {
    this.uniforms.uFlip.value = on ? -1 : 1;
    if (this.mode === "pano360") { this.panoWater.visible = !on; this.panoSky.visible = true; }
    else if (this.mode === "relief3d") {
      this.reliefBackdrop.visible = !on;
      this.reliefWater.visible = !on && Boolean(this.scene?.water);
      this.reliefOccluder.visible = Boolean(this.scene?.behind);
      if (this.osmMesh) this.osmMesh.visible = !on;
      this.uniforms.uOccluder.value = on ? 1 : 0;
    }
  }

  update(dt) {
    if (this.pending) {
      this.fade = this.scene && this.mode === "relief3d" ? Math.max(0, this.fade - dt / FADE_OUT) : 0;
      if (this.fade === 0) this._swapRelief();
    } else if (this.mode === "relief3d" && this.scene) {
      this.fade = Math.min(1, this.fade + dt / FADE_IN);
    }
    if (this.fading && this.mode === "pano360") {
      this.uniforms.uFade.value += dt / 1.4;
      if (this.uniforms.uFade.value >= 1) this._settlePano();
    }
    this.frontTime = Math.max(0, this.frontTime - dt);
    const hide = this.uniforms.uHide;
    hide.value += ((this.frontTime > 0 ? 0 : 1) - hide.value) * (1 - Math.exp(-dt * (this.frontTime > 0 ? 30 : 2.5)));
    this.uniforms.uGain.value = this.fade * (this.scene?.gain ?? 0);
  }
}
