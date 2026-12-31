/** Real night surroundings: a photographed 360° horizon, infinitely far away, meeting a 3D lake that mirrors everything. */
import * as THREE from "three";
import { FLASHES } from "./pyro.js";

const FLASH_LIGHT = /* glsl */ `
  uniform vec3 uFlashPos[${FLASHES}]; uniform vec3 uFlashCol[${FLASHES}];
`;

const SKY_VERT = /* glsl */ `
  uniform float uFlip; varying vec3 vDir;
  void main() { // centred on the eye, so the photo's horizon always meets the water's
    vDir = position;
    gl_Position = projectionMatrix * viewMatrix * vec4(cameraPosition + position * vec3(1.0, uFlip, 1.0), 1.0);
  }
`;
const SKY_FRAG = /* glsl */ `
  ${FLASH_LIGHT}
  uniform sampler2D uSkyA, uSkyB; uniform vec4 uLookA, uLookB; uniform float uFade; varying vec3 vDir;
  // look: heading of the picture centre (turns), exposure, contrast, highlight gain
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
      col += uFlashCol[i] * (pow(c, 34.0) * 0.0045 + pow(c, 6.0) * 0.0005);
    }
    col *= 1.0 + lit * 0.10 * exp(-max(d.y, 0.0) * 9.0); // bursts light up the far shore
    gl_FragColor = vec4(col, 1.0);
  }
`;

const WATER_FRAG = /* glsl */ `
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
    for (int i = 0; i < 6; i++) { // vertical smear = long light paths on rippled water
      float s = (float(i) - 2.5) / 2.5;
      r += texture2D(uMirror, clamp(uv + vec2(n * amp.x * s, (n + s * 0.75) * amp.y), 0.001, 0.999)).rgb;
    }
    r /= 6.0;
    float fres = 0.62 + 0.36 * smoothstep(20.0, 400.0, dist);
    vec3 col = vec3(0.0008, 0.0014, 0.0026) + r * fres * vec3(0.88, 0.95, 1.0) * (1.0 + n * 1.1);
    for (int i = 0; i < ${FLASHES}; i++) {
      vec3 l = uFlashPos[i] - vP; col += uFlashCol[i] * 0.005 * max(0.0, 0.6 + n * 2.0) / (1.0 + dot(l, l) * 0.0010);
    }
    gl_FragColor = vec4(col, 1.0);
  }
`;

export class NightWorld {
  constructor(uniforms, { sharp, onScene }) {
    const black = new THREE.DataTexture(new Uint8Array([0, 0, 0, 255]), 1, 1);
    black.needsUpdate = true;
    this.uniforms = {
      ...uniforms, uMirror: { value: null }, uScreen: { value: new THREE.Vector2(1, 1) }, uFlip: { value: 1 }, uFade: { value: 0 },
      uSkyA: { value: black }, uSkyB: { value: black }, uLookA: { value: new THREE.Vector4(0, 0, 2.2, 0) }, uLookB: { value: new THREE.Vector4(0, 0, 2.2, 0) },
    };
    this.sharp = sharp;
    this.onScene = onScene;
    this.group = new THREE.Group(); // everything that is mirrored in the water
    const material = (vertexShader, fragmentShader, extra) =>
      new THREE.ShaderMaterial({ vertexShader, fragmentShader, uniforms: this.uniforms, ...extra });
    const sky = new THREE.Mesh(new THREE.SphereGeometry(2000, 64, 40), material(SKY_VERT, SKY_FRAG, { side: THREE.DoubleSide, depthWrite: false, depthTest: false }));
    sky.renderOrder = -10;
    sky.frustumCulled = false;
    this.group.add(sky);
    this.water = new THREE.Mesh(new THREE.CircleGeometry(4000, 64).rotateX(-Math.PI / 2), material(
      "varying vec3 vP; void main() { vec4 w = modelMatrix * vec4(position, 1.0); vP = w.xyz; gl_Position = projectionMatrix * viewMatrix * w; }", WATER_FRAG));
    this.water.renderOrder = -5;
  }

  async _load(url) {
    const res = await fetch(url);
    if (!res.ok) throw new Error(`${url}: HTTP ${res.status}`);
    const texture = new THREE.Texture(await createImageBitmap(await res.blob()));
    Object.assign(texture, { flipY: false, generateMipmaps: false, minFilter: THREE.LinearFilter, wrapS: THREE.RepeatWrapping, needsUpdate: true });
    return texture;
  }

  /** Cross-fade to another photographed place; the sharp version replaces the quick one when it arrives. */
  async setScene(scene) {
    if (this.scene === scene) return;
    this.scene = scene;
    const { uniforms: u } = this, { heading, exposure, contrast, highlights } = scene.look;
    for (const size of this.sharp ? ["4k", "8k"] : ["4k"]) {
      let texture;
      try {
        texture = await this._load(`./scenes/${scene.id}-${size}.webp`);
      } catch (err) {
        console.warn("scene could not be loaded", err);
        return;
      }
      if (this.scene !== scene) return texture.dispose();
      if (size === "4k") {
        this._settle();
        u.uSkyB.value = texture;
        u.uLookB.value.set(heading, exposure, contrast, highlights);
        this.fading = true;
        this.onScene?.(texture, scene);
      } else {
        const slot = this.fading ? u.uSkyB : u.uSkyA;
        slot.value.dispose();
        slot.value = texture;
      }
    }
  }

  _settle() {
    if (!this.fading) return;
    const { uniforms: u } = this;
    u.uSkyA.value.dispose();
    u.uSkyA.value = u.uSkyB.value;
    u.uLookA.value.copy(u.uLookB.value);
    u.uFade.value = 0;
    this.fading = false;
  }

  update(dt) {
    if (!this.fading) return;
    this.uniforms.uFade.value += dt / 1.4;
    if (this.uniforms.uFade.value >= 1) this._settle();
  }
}
