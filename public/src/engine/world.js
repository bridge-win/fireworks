/**
 * Real places as the stage. Every scene is a credited night photograph mapped onto the sky by
 * viewing angle, with its true horizon at eye level. Two masks tell the shaders what the camera saw:
 * solid things (buildings, hills) that hide fireworks behind them, and water that mirrors them.
 */
import * as THREE from "three";
import { FLASHES } from "./pyro.js";

const FADE_OUT = 0.22, FADE_IN = 0.6; // seconds
const SWAY = 0.085; // idle camera drift that the photo must cover, radians
const TILT = 1.13; // the camera looks up, so the view widens toward its top corners
const MIN_SKY = 0.42; // photographed sky above the horizon, as tan(elevation)

const PHOTO = /* glsl */ `
  uniform sampler2D uPhoto, uMask, uNoise;
  uniform vec4 uMap; // focus u, horizon v (from top), units of view per photo width, per photo height
  uniform float uCyl, uGain, uTime;
  uniform vec3 uFlashPos[${FLASHES}]; uniform vec3 uFlashCol[${FLASHES}];
  /** View direction to photo coordinates, v measured from the top edge. */
  vec2 photoUv(vec3 d) {
    float fwd = max(-d.z, 0.02);
    vec2 p = uCyl > 0.5 ? vec2(atan(d.x, -d.z), d.y / length(d.xz)) : vec2(d.x, d.y) / fwd;
    return vec2(uMap.x + p.x / uMap.z, uMap.y - p.y / uMap.w);
  }
  float inside(vec2 uv) { return step(0.0, uv.x) * step(uv.x, 1.0) * step(0.0, uv.y) * step(uv.y, 1.0); }
  float solidAt(vec2 uv) { return texture2D(uMask, vec2(uv.x, 1.0 - clamp(uv.y, 0.003, 0.997) * 0.5)).r * inside(uv); }
  float waterAt(vec2 uv) { return texture2D(uMask, vec2(uv.x, 0.5 - clamp(uv.y, 0.003, 0.997) * 0.5)).r * inside(uv); }
  /** Undo the film curve of the final pass, so the photo reaches the screen as it was taken. */
  vec3 toScene(vec3 c) { return -log(1.0 - min(pow(c, vec3(2.2)), vec3(0.97))) / 1.15 * uGain; }
`;

const DOME_VERT = /* glsl */ `
  varying vec3 vDir, vW;
  void main() {
    vec4 w = modelMatrix * vec4(position, 1.0);
    vW = w.xyz; vDir = w.xyz - cameraPosition;
    vDir.y *= sign(modelMatrix[1][1]); // the mirrored world looks up where we look down
    gl_Position = projectionMatrix * viewMatrix * w;
  }
`;

const PHOTO_FRAG = /* glsl */ `
  ${PHOTO}
  uniform float uOccluder, uHide; varying vec3 vDir;
  void main() {
    vec3 d = normalize(vDir);
    vec2 uv = photoUv(d);
    float solid = solidAt(uv);
    #ifdef OCCLUDER
      if (solid < 0.01) discard;
    #endif
    float water = waterAt(uv);
    if (water > 0.0) { // real water keeps moving: small ripples, larger toward the viewer
      float near = clamp((uv.y - uMap.y) * 3.0, 0.0, 1.0);
      vec2 n = texture2D(uNoise, vec2(uv.x * 9.0, uv.y * 34.0 / (0.3 + near)) + uTime * vec2(0.010, 0.032)).rg - 0.5;
      vec2 moved = uv + vec2(n.x * 0.0016, n.x * 0.0050) * (0.15 + near) * water;
      uv = mix(uv, moved, step(0.5, waterAt(moved)));
    }
    vec3 photo = toScene(texture2D(uPhoto, vec2(uv.x, 1.0 - uv.y)).rgb);
    // Above the frame the same sky simply continues, darkening toward the zenith.
    float past = max(-uv.x, uv.x - 1.0);
    float open = max(smoothstep(0.16, 0.0, uv.y), smoothstep(-0.02, 0.0, past)) * (1.0 - solid);
    if (open > 0.0) {
      float x = clamp(uv.x, 0.06, 0.94);
      vec3 sky = vec3(0.0);
      for (int i = -2; i <= 2; i++) sky += textureLod(uPhoto, vec2(clamp(x + float(i) * 0.05, 0.03, 0.97), min(1.0 - uv.y, 0.955)), 6.5).rgb;
      photo = mix(photo, toScene(sky / 5.0) * mix(1.0, 0.45, smoothstep(0.0, -1.2, uv.y)), open);
    }
    vec3 light = vec3(0.0), haze = vec3(0.0);
    for (int i = 0; i < ${FLASHES}; i++) {
      float c = max(dot(d, normalize(uFlashPos[i] - cameraPosition * vec3(1.0, 0.2, 1.0))), 0.0);
      haze += uFlashCol[i] * (pow(c, 30.0) * 0.016 + pow(c, 5.0) * 0.0022);
      light += uFlashCol[i] * (0.02 + 0.10 * pow(c, 6.0));
    }
    // Bursts brighten what the photo shows; they never invent surfaces of their own.
    vec3 col = photo * (1.0 + light * (0.35 + 0.65 * solid)) + (photo + 0.004) * light * solid * 0.5 + haze * (1.0 - max(solid, water));
    #ifdef OCCLUDER
      gl_FragColor = vec4(col * (1.0 - uOccluder), solid * uHide);
    #else
      gl_FragColor = vec4(col, 1.0);
    #endif
  }
`;

const WATER_FRAG = /* glsl */ `
  ${PHOTO}
  uniform sampler2D uMirror; uniform vec2 uScreen; varying vec3 vW, vDir;
  void main() {
    float water = waterAt(photoUv(normalize(vDir)));
    if (water < 0.01) discard;
    float dist = length(vDir);
    vec2 a = texture2D(uNoise, vW.xz * vec2(0.020, 0.055) + vec2(uTime * 0.012, uTime * 0.020)).rg;
    vec2 b = texture2D(uNoise, vW.xz * vec2(0.085, 0.19) - vec2(uTime * 0.021, uTime * 0.013)).rg;
    float n = (a.r - 0.5) * 1.2 + (b.r - 0.5) * 0.8;
    vec2 uv = gl_FragCoord.xy / uScreen, amp = vec2(0.008, 0.034) * (0.35 + 34.0 / dist);
    uv.x += n * amp.x;
    vec3 r = vec3(0.0);
    for (int i = 0; i < 6; i++) { // vertical smear = long light paths on rippled water
      float s = (float(i) - 2.5) / 2.5;
      r += texture2D(uMirror, clamp(uv + vec2(n * amp.x * s, (n + s * 0.75) * amp.y), 0.001, 0.999)).rgb;
    }
    float fres = 1.15 + 0.75 * smoothstep(20.0, 160.0, dist);
    vec3 col = r / 6.0 * fres * vec3(0.84, 0.92, 1.0) * (0.8 + n * 1.1);
    for (int i = 0; i < ${FLASHES}; i++) {
      vec3 l = uFlashPos[i] - vW; col += uFlashCol[i] * 0.016 * max(0.0, 0.6 + n * 2.0) / (1.0 + dot(l, l) * 0.0010);
    }
    gl_FragColor = vec4(max(col, 0.0) * water, 1.0);
  }
`;

export class NightWorld {
  constructor(uniforms, { onError } = {}) {
    this.onError = onError;
    this.uniforms = {
      ...uniforms, uMirror: { value: null }, uScreen: { value: new THREE.Vector2(1, 1) },
      uPhoto: { value: null }, uMask: { value: null }, uMap: { value: new THREE.Vector4(0.5, 0.6, 2, 1.3) },
      uCyl: { value: 0 }, uGain: { value: 0 }, uOccluder: { value: 0 }, uHide: { value: 1 },
    };
    const material = (vertexShader, fragmentShader, extra) =>
      new THREE.ShaderMaterial({ vertexShader, fragmentShader, uniforms: this.uniforms, ...extra });
    const dome = new THREE.SphereGeometry(420, 48, 32);
    const add = (mesh, order) => {
      mesh.renderOrder = order;
      mesh.frustumCulled = false;
      mesh.visible = false;
      return mesh;
    };
    this.backdrop = add(new THREE.Mesh(dome, material(DOME_VERT, PHOTO_FRAG, { side: THREE.DoubleSide, depthWrite: false })), -10);
    /** The photographed buildings again, drawn over fireworks that burst behind them. */
    this.occluder = add(new THREE.Mesh(dome, material(DOME_VERT, PHOTO_FRAG, {
      side: THREE.DoubleSide, depthWrite: false, transparent: true, defines: { OCCLUDER: 1 },
    })), 12);
    this.group = new THREE.Group().add(this.backdrop, this.occluder); // mirrored together with the fireworks
    this.water = add(new THREE.Mesh(new THREE.PlaneGeometry(1000, 560).rotateX(-Math.PI / 2), material(DOME_VERT, WATER_FRAG, {
      transparent: true, depthWrite: false, blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneFactor,
    })), 4);
    this.loader = new THREE.TextureLoader();
    this.fade = 0;
    this.yawLimit = 0;
    this.frontTime = 0;
  }

  /** Load a scene and cross to it; the current one stays until the new photo is ready. */
  async setScene(scene) {
    const ticket = (this.ticket = Symbol(scene.id));
    let textures;
    try {
      textures = await Promise.all([scene.image_url, scene.mask_url].map((url) => this.loader.loadAsync(url)));
    } catch (err) {
      if (this.ticket === ticket) this.onError?.(scene, err);
      return false;
    }
    if (this.ticket !== ticket) {
      textures.forEach((t) => t.dispose());
      return false;
    }
    for (const t of textures) t.anisotropy = 4;
    this.pending?.textures.forEach((t) => t.dispose());
    this.pending = { scene, textures };
    return true;
  }

  _swap() {
    const { scene, textures: [photo, mask] } = this.pending, { uniforms } = this;
    uniforms.uPhoto.value?.dispose();
    uniforms.uMask.value?.dispose();
    uniforms.uPhoto.value = photo;
    uniforms.uMask.value = mask;
    uniforms.uCyl.value = scene.panorama ? 1 : 0;
    this.scene = scene;
    this.pending = null;
    this.backdrop.visible = true;
    this.occluder.visible = scene.behind;
    this.water.visible = scene.water;
    const canvas = document.createElement("canvas");
    [canvas.width, canvas.height] = [256, 256];
    const ctx = canvas.getContext("2d", { willReadFrequently: true });
    ctx.drawImage(mask.image, 0, 0, mask.image.width, mask.image.height / 2, 0, 0, 256, 256);
    this.solid = ctx.getImageData(0, 0, 256, 256).data;
    this.fit(this.halfView);
  }

  /** Is there a building, hill or ground in this direction? Mirrors photoUv() in the shader. */
  isSolid({ x, y, z }) {
    if (!this.scene?.behind || z >= 0) return false;
    const map = this.uniforms.uMap.value, pano = this.scene.panorama;
    const u = map.x + (pano ? Math.atan2(x, -z) : x / -z) / map.z, v = map.y - y / (pano ? Math.hypot(x, z) : -z) / map.w;
    if (u < 0 || u >= 1 || v < 0) return false;
    return v >= 1 || this.solid[(Math.floor(v * 256) * 256 + Math.floor(u * 256)) * 4] > 110;
  }

  /** For the next seconds fireworks burst in front of the buildings instead of behind them. */
  bringToFront(seconds) {
    this.frontTime = Math.max(this.frontTime, seconds);
  }

  /** Scale the photo so it always fills the view, including the camera's sway. */
  fit(halfView) {
    this.halfView = halfView;
    const { scene, uniforms } = this;
    if (!scene) return;
    const { width, height } = uniforms.uPhoto.value.image, aspect = width / height;
    const reach = halfView + SWAY, half = (scene.panorama ? reach : Math.tan(reach)) * TILT;
    const w = Math.max(half * 2, (MIN_SKY / scene.horizon) * aspect), edge = half / w;
    const focus = Math.min(1 - edge, Math.max(edge, scene.focus));
    uniforms.uMap.value.set(focus, scene.horizon, w, w / aspect);
    const side = Math.min(focus, 1 - focus) * w;
    this.yawLimit = Math.max(0, (scene.panorama ? side / TILT : Math.atan(side / TILT)) - halfView);
  }

  update(dt) {
    if (this.pending) {
      this.fade = this.scene ? Math.max(0, this.fade - dt / FADE_OUT) : 0;
      if (this.fade === 0) this._swap();
    } else if (this.scene) this.fade = Math.min(1, this.fade + dt / FADE_IN);
    this.frontTime = Math.max(0, this.frontTime - dt);
    const hide = this.uniforms.uHide;
    hide.value += ((this.frontTime > 0 ? 0 : 1) - hide.value) * (1 - Math.exp(-dt * (this.frontTime > 0 ? 30 : 2.5)));
    this.uniforms.uGain.value = this.fade * (this.scene?.gain ?? 0);
  }

  /** While mirroring, buildings only hide fireworks: their own reflection is already in the photo. */
  setMirroring(on) {
    this.backdrop.visible = !on && Boolean(this.scene);
    this.water.visible = !on && Boolean(this.scene?.water);
    this.uniforms.uOccluder.value = on ? 1 : 0;
  }
}
