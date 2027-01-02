/**
 * Real 3D night surroundings in two seamless modes:
 * 1) `pano360`: 360° upper-hemisphere HDRI panorama over a full 3D mirrored water plane.
 * 2) `relief3d`: credited real night photograph sculpted onto a 3D depth-displaced panoramic
 *    amphitheater (using offline AI depth + solid/water maps) with true 3D camera parallax,
 *    building occlusion behind landmarks, dynamic HDR firework illumination, starlit sky
 *    continuation, and real-time 3D water reflections on real water surfaces.
 */
import * as THREE from "three";
import { FLASHES } from "./pyro.js";

const FADE_OUT = 0.22, FADE_IN = 0.65;
const SWAY = 0.14;
const TILT = 1.13;
const MIN_SKY = 0.42;
const MIN_GROUND = 0.36;

const FLASH_LIGHT = /* glsl */ `
  uniform vec3 uFlashPos[${FLASHES}]; uniform vec3 uFlashCol[${FLASHES}];
`;

// ---- Mode 1: 360° Panorama shaders ----
const PANO_VERT = /* glsl */ `
  uniform float uFlip; varying vec3 vDir;
  void main() {
    vDir = position;
    gl_Position = projectionMatrix * viewMatrix * vec4(cameraPosition + position * vec3(1.0, uFlip, 1.0), 1.0);
  }
`;

const PANO_FRAG = /* glsl */ `
  ${FLASH_LIGHT}
  uniform sampler2D uSkyA, uSkyB; uniform vec4 uLookA, uLookB; uniform float uFade; varying vec3 vDir;
  vec3 photo(sampler2D sky, vec4 look, vec3 d) {
    vec2 uv = vec2(atan(d.x, -d.z) / 6.2831853 + look.x, min(acos(clamp(d.y, 0.0, 1.0)) / 1.5707963, 0.9995));
    vec3 c = pow(texture2D(sky, uv).rgb, vec3(look.z));
    return c * look.y * (1.0 + look.w * pow(max(c.r, max(c.g, c.b)), 4.0));
  }
  void main() {
    vec3 d = normalize(vDir);
    vec3 col = mix(photo(uSkyA, uLookA, d), uFade > 0.0 ? photo(uSkyB, uLookB, d) : vec3(0.0), uFade);
    vec3 lit = vec3(0.0);
    for (int i = 0; i < ${FLASHES}; i++) {
      float c = max(dot(d, normalize(uFlashPos[i] - cameraPosition * vec3(1.0, 0.2, 1.0))), 0.0);
      lit += uFlashCol[i];
      col += uFlashCol[i] * (pow(c, 48.0) * 0.0035 + pow(c, 12.0) * 0.00025);
    }
    col *= 1.0 + lit * 0.06 * exp(-max(d.y, 0.0) * 10.0);
    col = max(col - vec3(0.0035), vec3(0.0));
    gl_FragColor = vec4(col, 1.0);
  }
`;

const PANO_WATER_FRAG = /* glsl */ `
  ${FLASH_LIGHT}
  uniform sampler2D uMirror, uNoise; uniform vec2 uScreen; uniform float uTime; varying vec3 vP;
  void main() {
    float dist = length(vP - cameraPosition);
    vec2 a = texture2D(uNoise, vP.xz * vec2(0.020, 0.055) + vec2(uTime * 0.012, uTime * 0.020)).rg;
    vec2 b = texture2D(uNoise, vP.xz * vec2(0.085, 0.19) - vec2(uTime * 0.021, uTime * 0.013)).rg;
    float calm = 1.0 / (1.0 + dist * 0.004), n = ((a.r - 0.5) * 1.2 + (b.r - 0.5) * 0.8) * calm;
    vec2 uv = gl_FragCoord.xy / uScreen, amp = vec2(0.008, 0.034) * (0.12 + 34.0 / dist);
    uv.x += n * amp.x;
    vec3 r = vec3(0.0);
    for (int i = 0; i < 6; i++) {
      float s = (float(i) - 2.5) / 2.5;
      r += texture2D(uMirror, clamp(uv + vec2(n * amp.x * s, (n + s * 0.75) * amp.y), 0.001, 0.999)).rgb;
    }
    r /= 6.0;
    float fres = 0.62 + 0.36 * smoothstep(20.0, 400.0, dist);
    vec3 col = vec3(0.0008, 0.0014, 0.0026) + r * fres * vec3(0.88, 0.95, 1.0) * (1.0 + n * 1.1);
    for (int i = 0; i < ${FLASHES}; i++) {
      vec3 l = uFlashPos[i] - vP; col += uFlashCol[i] * 0.005 * max(0.0, 0.6 + n * 2.0) / (1.0 + dot(l, l) * 0.0010);
    }
    gl_FragColor = vec4(max(col, 0.0), 1.0);
  }
`;

// ---- Mode 2: 3D Relief Photographic Stage shaders ----
const RELIEF_COMMON = /* glsl */ `
  uniform sampler2D uPhoto, uMaps, uNoise;
  uniform vec4 uMap; // focus u, horizon v (from top), angular width, angular height
  uniform float uCyl, uGain, uTime, uRelief;
  ${FLASH_LIGHT}
  vec2 photoUv(vec3 d) {
    float fwd = max(-d.z, 0.02);
    vec2 p = uCyl > 0.5 ? vec2(atan(d.x, -d.z), d.y / max(length(d.xz), 0.02)) : vec2(d.x, d.y) / fwd;
    return vec2(uMap.x + p.x / uMap.z, uMap.y - p.y / uMap.w);
  }
  float inside(vec2 uv) { return step(0.0, uv.x) * step(uv.x, 1.0) * step(0.0, uv.y) * step(uv.y, 1.0); }
  vec3 mapsAt(vec2 uv) {
    vec2 c = vec2(clamp(uv.x, 0.002, 0.998), 1.0 - clamp(uv.y, 0.002, 0.998));
    return texture2D(uMaps, c).rgb * inside(uv);
  }
  vec3 toScene(vec3 c) { return -log(1.0 - min(pow(c, vec3(2.2)), vec3(0.97))) / 1.15 * uGain; }
`;

const RELIEF_VERT = /* glsl */ `
  uniform sampler2D uMaps;
  uniform vec4 uMap;
  uniform float uCyl, uRelief;
  varying vec3 vPhotoDir, vViewDir, vW;
  vec2 vPhotoUv(vec3 d) {
    float fwd = max(-d.z, 0.02);
    vec2 p = uCyl > 0.5 ? vec2(atan(d.x, -d.z), d.y / max(length(d.xz), 0.02)) : vec2(d.x, d.y) / fwd;
    return vec2(uMap.x + p.x / uMap.z, uMap.y - p.y / uMap.w);
  }
  void main() {
    vec3 dir = normalize(position);
    vPhotoDir = dir;
    vec2 uv = vPhotoUv(dir);
    float inBox = step(0.0, uv.x) * step(uv.x, 1.0) * step(0.0, uv.y) * step(uv.y, 1.0);
    vec3 m = texture2D(uMaps, vec2(clamp(uv.x, 0.002, 0.998), 1.0 - clamp(uv.y, 0.002, 0.998))).rgb;
    // Sculpt solid landmarks inward in 3D space based on real monocular depth for true camera parallax
    float pull = m.b * smoothstep(0.20, 0.72, m.r) * inBox * uRelief;
    vec3 displaced = position * (1.0 - pull * 0.42);
    vec4 w = modelMatrix * vec4(displaced, 1.0);
    vW = w.xyz;
    vViewDir = w.xyz - cameraPosition;
    vViewDir.y *= sign(modelMatrix[1][1]);
    gl_Position = projectionMatrix * viewMatrix * w;
  }
`;

const RELIEF_FRAG = /* glsl */ `
  ${RELIEF_COMMON}
  uniform float uOccluder, uHide;
  varying vec3 vPhotoDir, vViewDir;

  float starfield(vec3 d) {
    vec3 cell = floor(d * 210.0);
    vec3 f = fract(d * 210.0) - 0.5;
    float h = fract(sin(dot(cell, vec3(127.1, 311.7, 74.7))) * 43758.5453);
    float star = step(0.9935, h) * smoothstep(0.32, 0.04, length(f));
    return star * (0.28 + 0.72 * fract(h * 19.3)) * smoothstep(0.08, 0.45, d.y);
  }

  void main() {
    vec3 pd = normalize(vPhotoDir);
    vec3 vd = normalize(vViewDir);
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
    vec3 photo = toScene(texture2D(uPhoto, vec2(clamp(uv.x, 0.002, 0.998), 1.0 - clamp(uv.y, 0.002, 0.998))).rgb);
    photo = mix(photo, vec3(0.004, 0.006, 0.011), smoothstep(0.985, 1.04, uv.y));
    // Seamless dark starlit night sky above and beyond the photographed frame
    float past = max(-uv.x, uv.x - 1.0);
    float open = max(smoothstep(0.14, -0.02, uv.y), smoothstep(-0.02, 0.04, past)) * (1.0 - solid);
    if (open > 0.0) {
      float x = clamp(uv.x, 0.06, 0.94);
      vec3 sky = vec3(0.0);
      for (int i = -2; i <= 2; i++) sky += textureLod(uPhoto, vec2(clamp(x + float(i) * 0.05, 0.03, 0.97), min(1.0 - uv.y, 0.955)), 6.0).rgb;
      vec3 zenith = toScene(sky / 5.0) * mix(1.0, 0.42, smoothstep(0.0, -1.1, uv.y));
      zenith += vec3(0.55, 0.65, 0.85) * starfield(pd) * 0.14 * uGain;
      photo = mix(photo, zenith, open);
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
  void main() {
    vec4 w = modelMatrix * vec4(position, 1.0);
    vW = w.xyz;
    vDir = w.xyz - cameraPosition;
    gl_Position = projectionMatrix * viewMatrix * w;
  }
`;

const RELIEF_WATER_FRAG = /* glsl */ `
  ${RELIEF_COMMON}
  uniform sampler2D uMirror; uniform vec2 uScreen; varying vec3 vW, vDir;
  void main() {
    float water = mapsAt(photoUv(normalize(vDir))).g;
    if (water < 0.01) discard;
    float dist = length(vDir);
    vec2 a = texture2D(uNoise, vW.xz * vec2(0.020, 0.055) + vec2(uTime * 0.012, uTime * 0.020)).rg;
    vec2 b = texture2D(uNoise, vW.xz * vec2(0.085, 0.19) - vec2(uTime * 0.021, uTime * 0.013)).rg;
    float n = (a.r - 0.5) * 1.2 + (b.r - 0.5) * 0.8;
    vec2 uv = gl_FragCoord.xy / uScreen, amp = vec2(0.008, 0.034) * (0.35 + 34.0 / dist);
    uv.x += n * amp.x;
    vec3 r = vec3(0.0);
    for (int i = 0; i < 6; i++) {
      float s = (float(i) - 2.5) / 2.5;
      r += texture2D(uMirror, clamp(uv + vec2(n * amp.x * s, (n + s * 0.75) * amp.y), 0.001, 0.999)).rgb;
    }
    float fres = 1.12 + 0.72 * smoothstep(20.0, 160.0, dist);
    vec3 col = r / 6.0 * fres * vec3(0.84, 0.92, 1.0) * (0.8 + n * 1.1);
    for (int i = 0; i < ${FLASHES}; i++) {
      vec3 l = uFlashPos[i] - vW; col += uFlashCol[i] * 0.016 * max(0.0, 0.6 + n * 2.0) / (1.0 + dot(l, l) * 0.0010);
    }
    gl_FragColor = vec4(max(col, 0.0) * water, 1.0);
  }
`;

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
      uCyl: { value: 0 }, uGain: { value: 0 }, uRelief: { value: 1 }, uOccluder: { value: 0 }, uHide: { value: 1 },
    };

    const mat = (vertexShader, fragmentShader, extra) =>
      new THREE.ShaderMaterial({ vertexShader, fragmentShader, uniforms: this.uniforms, ...extra });

    // Mode 1 meshes (360° HDRI panorama)
    this.panoSky = new THREE.Mesh(new THREE.SphereGeometry(2000, 64, 40), mat(PANO_VERT, PANO_FRAG, { side: THREE.DoubleSide, depthWrite: false, depthTest: false }));
    this.panoSky.renderOrder = -10;
    this.panoSky.frustumCulled = false;
    this.panoSky.visible = false;

    this.panoWater = new THREE.Mesh(new THREE.CircleGeometry(4000, 64).rotateX(-Math.PI / 2), mat(
      "varying vec3 vP; void main() { vec4 w = modelMatrix * vec4(position, 1.0); vP = w.xyz; gl_Position = projectionMatrix * viewMatrix * w; }", PANO_WATER_FRAG));
    this.panoWater.renderOrder = -5;
    this.panoWater.visible = false;

    // Mode 2 meshes (3D depth-sculpted photorealistic stage)
    const dome = new THREE.SphereGeometry(360, 160, 80);
    this.reliefBackdrop = new THREE.Mesh(dome, mat(RELIEF_VERT, RELIEF_FRAG, { side: THREE.DoubleSide, depthWrite: false }));
    this.reliefBackdrop.renderOrder = -10;
    this.reliefBackdrop.frustumCulled = false;
    this.reliefBackdrop.visible = false;

    this.reliefOccluder = new THREE.Mesh(dome, mat(RELIEF_VERT, RELIEF_FRAG, {
      side: THREE.DoubleSide, depthWrite: false, transparent: true, defines: { OCCLUDER: 1 },
    }));
    this.reliefOccluder.renderOrder = 12;
    this.reliefOccluder.frustumCulled = false;
    this.reliefOccluder.visible = false;

    this.reliefWater = new THREE.Mesh(new THREE.PlaneGeometry(1400, 760).rotateX(-Math.PI / 2), mat(RELIEF_WATER_VERT, RELIEF_WATER_FRAG, {
      transparent: true, depthWrite: false, blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneFactor,
    }));
    this.reliefWater.renderOrder = 4;
    this.reliefWater.visible = false;

    this.group = new THREE.Group().add(this.panoSky, this.reliefBackdrop, this.reliefOccluder);
    this.water = new THREE.Group().add(this.panoWater, this.reliefWater);

    this.loader = new THREE.TextureLoader();
    this.mode = null;
    this.fade = 0;
    this.yawLimit = Infinity;
    this.frontTime = 0;
    this.halfView = 0.65;
    this.solid = null;
  }

  async _loadBitmap(url) {
    const res = await fetch(url);
    if (!res.ok) throw new Error(`${url}: HTTP ${res.status}`);
    const texture = new THREE.Texture(await createImageBitmap(await res.blob()));
    Object.assign(texture, { flipY: false, generateMipmaps: false, minFilter: THREE.LinearFilter, wrapS: THREE.RepeatWrapping, needsUpdate: true });
    return texture;
  }

  /** Load and smoothly cross-fade to either a 360° panorama or a 3D depth-sculpted prayer landmark. */
  async setScene(scene) {
    if (!scene) return false;
    if (this.scene?.id === scene.id && !this.pending) return true;
    const ticket = (this.ticket = Symbol(scene.id));
    const mode = scene.mode === "pano360" ? "pano360" : "relief3d";

    if (mode === "pano360") {
      const { uniforms: u } = this, { heading, exposure, contrast, highlights } = scene.look;
      for (const size of this.sharp ? ["4k", "8k"] : ["4k"]) {
        let texture;
        try {
          texture = await this._loadBitmap(`./scenes/${scene.id}-${size}.webp`);
        } catch (err) {
          if (this.ticket === ticket) this.onError?.(scene, err);
          return false;
        }
        if (this.ticket !== ticket) return texture.dispose(), false;
        if (size === "4k") {
          this._activatePano(scene, texture, heading, exposure, contrast, highlights);
        } else {
          const slot = this.fading ? u.uSkyB : u.uSkyA;
          if (slot.value !== this.black) slot.value.dispose();
          slot.value = texture;
        }
      }
      return true;
    }

    // relief3d mode
    let textures;
    try {
      textures = await Promise.all([`./${scene.image_url}`, `./${scene.maps_url}`].map((url) => this.loader.loadAsync(url)));
    } catch (err) {
      if (this.ticket === ticket) this.onError?.(scene, err);
      return false;
    }
    if (this.ticket !== ticket) {
      textures.forEach((t) => t.dispose());
      return false;
    }
    textures[0].anisotropy = this.maxAnisotropy;
    textures[0].minFilter = THREE.LinearMipmapLinearFilter;
    textures[0].magFilter = THREE.LinearFilter;
    textures[1].minFilter = THREE.LinearFilter;
    textures[1].magFilter = THREE.LinearFilter;
    textures[1].generateMipmaps = false;
    this.pending?.textures.forEach((t) => t.dispose());
    this.pending = { scene, textures };
    return true;
  }

  _activatePano(scene, texture, heading, exposure, contrast, highlights) {
    const { uniforms: u } = this;
    this._settlePano();
    const wasRelief = this.mode === "relief3d";
    this.mode = "pano360";
    this.scene = scene;
    this.pending = null;
    this.solid = null;
    this.yawLimit = Infinity;
    this.reliefBackdrop.visible = this.reliefOccluder.visible = this.reliefWater.visible = false;
    this.panoSky.visible = this.panoWater.visible = true;
    if (wasRelief && u.uSkyA.value !== this.black) {
      u.uSkyA.value.dispose();
      u.uSkyA.value = this.black;
    }
    u.uSkyB.value = texture;
    u.uLookB.value.set(heading, exposure, contrast, highlights);
    this.fading = true;
    this.onScene?.(texture, scene);
  }

  _swapRelief() {
    const { scene, textures: [photo, maps] } = this.pending, { uniforms: u } = this;
    if (u.uPhoto.value !== this.black) u.uPhoto.value.dispose();
    if (u.uMaps.value !== this.black) u.uMaps.value.dispose();
    u.uPhoto.value = photo;
    u.uMaps.value = maps;
    u.uCyl.value = scene.panorama ? 1 : 0;
    u.uRelief.value = scene.relief ?? 1.0;
    this.mode = "relief3d";
    this.scene = scene;
    this.pending = null;
    this.fading = false;
    this.panoSky.visible = this.panoWater.visible = false;
    this.reliefBackdrop.visible = true;
    this.reliefOccluder.visible = Boolean(scene.behind);
    this.reliefWater.visible = Boolean(scene.water);
    // Sample solid channel (R) into a tiny lookup buffer so taps on buildings bring bursts to front.
    try {
      const canvas = document.createElement("canvas");
      canvas.width = canvas.height = 256;
      const ctx = canvas.getContext("2d", { willReadFrequently: true });
      ctx.drawImage(maps.image, 0, 0, maps.image.width, maps.image.height, 0, 0, 256, 256);
      this.solid = ctx.getImageData(0, 0, 256, 256).data;
    } catch {
      this.solid = null;
    }
    this.fit(this.halfView);
    this.onScene?.(photo, scene);
  }

  _settlePano() {
    if (!this.fading) return;
    const { uniforms: u } = this;
    if (u.uSkyA.value !== this.black) u.uSkyA.value.dispose();
    u.uSkyA.value = u.uSkyB.value;
    u.uLookA.value.copy(u.uLookB.value);
    u.uFade.value = 0;
    this.fading = false;
  }

  /** Is there a solid landmark in this direction? Mirrors photoUv() in the relief shader. */
  isSolid({ x, y, z }) {
    if (this.mode !== "relief3d" || !this.scene?.behind || !this.solid || z >= 0) return false;
    const map = this.uniforms.uMap.value, pano = this.scene.panorama;
    const u = map.x + (pano ? Math.atan2(x, -z) : x / -z) / map.z;
    const v = map.y - y / (pano ? Math.hypot(x, z) : -z) / map.w;
    if (u < 0 || u >= 1 || v < 0) return false;
    return v >= 1 || this.solid[(Math.floor(v * 256) * 256 + Math.floor(u * 256)) * 4] > 110;
  }

  /** Temporarily pull bursts in front of foreground landmarks (e.g. during sky text / grand salvo). */
  bringToFront(seconds) {
    this.frontTime = Math.max(this.frontTime, seconds);
  }

  /** Scale the relief photograph so it covers the viewport cleanly and compute safe 3D pan arc. */
  fit(halfView) {
    this.halfView = halfView;
    if (this.mode !== "relief3d" || !this.scene || this.uniforms.uPhoto.value === this.black) {
      this.yawLimit = Infinity;
      return;
    }
    const { scene, uniforms } = this;
    const img = uniforms.uPhoto.value.image;
    if (!img) return;
    const aspect = img.width / img.height;
    const reach = halfView + SWAY, half = (scene.panorama ? reach : Math.tan(reach)) * TILT;
    const w = Math.max(
      half * 2,
      (MIN_SKY / scene.horizon) * aspect,
      (MIN_GROUND / Math.max(0.22, 1 - scene.horizon)) * aspect
    ), edge = half / w;
    const focus = Math.min(1 - edge, Math.max(edge, scene.focus));
    uniforms.uMap.value.set(focus, scene.horizon, w, w / aspect);
    const side = Math.min(focus, 1 - focus) * w;
    this.yawLimit = Math.max(0.12, (scene.panorama ? side / TILT : Math.atan(side / TILT)) - halfView * 0.92);
  }

  /** Configure meshes for the quarter-res reflection mirror pass vs main HDR pass. */
  setMirroring(on) {
    this.uniforms.uFlip.value = on ? -1 : 1;
    if (this.mode === "pano360") {
      this.panoWater.visible = !on;
      this.panoSky.visible = true;
    } else if (this.mode === "relief3d") {
      this.reliefBackdrop.visible = !on;
      this.reliefWater.visible = !on && Boolean(this.scene?.water);
      this.reliefOccluder.visible = Boolean(this.scene?.behind);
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
