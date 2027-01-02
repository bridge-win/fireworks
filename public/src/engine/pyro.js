/**
 * Stateless GPU pyrotechnics — every star is one instance whose flight (linear drag + gravity + wind)
 * is solved in closed form in the vertex shader. The CPU only writes a star once, at launch.
 * Three passes share that solution: glowing heads, continuous streak ribbons, and shed embers.
 */
import * as THREE from "three";

const STRIDE = 24;
export const FLASHES = 6;
export const FX = { NONE: 0, STROBE: 1, GLITTER: 2, CRACKLE: 3, GHOST: 4, HALO: 5 };

const PATH = /* glsl */ `
  attribute vec4 a0; // origin.xyz, birth
  attribute vec4 a1; // velocity.xyz, life
  attribute vec4 a2; // drag, gravity, size, seed
  attribute vec4 a3; // colour A (HDR), colour-change point (0..1)
  attribute vec4 a4; // colour B (HDR), fx id + gold-tail fraction / 2
  attribute vec4 a5; // streak seconds, ember life, ember brightness, swirl
  uniform float uTime, uWind;
  float hash(float n) { return fract(sin(n * 127.1) * 43758.5453); }
  vec3 drift() { return vec3(uWind, -a2.y / a2.x, 0.0); }
  vec3 pathAt(float t) {
    vec3 vt = drift();
    vec3 p = a0.xyz + vt * t + (a1.xyz - vt) * (1.0 - exp(-a2.x * t)) / a2.x;
    if (a5.w > 0.0) { // spinning tourbillion
      float w = t * (13.0 + a2.w * 7.0) + a2.w * 40.0, r = a5.w * min(1.0, t * 1.6);
      p += r * vec3(cos(w), sin(w) * 0.6, sin(w));
    } else if (a5.w < 0.0) { // falling-leaf flutter
      float w = t * (2.2 + a2.w * 1.8) + a2.w * 40.0, r = -a5.w * min(1.0, t * 0.5);
      p += r * vec3(sin(w), cos(w * 2.0) * 0.18, cos(w * 0.7));
    }
    return p;
  }
  vec3 velAt(float t) { vec3 vt = drift(); return vt + (a1.xyz - vt) * exp(-a2.x * t); }
`;

const HEAD_VERT = /* glsl */ `
  ${PATH}
  uniform float uPx;
  varying vec3 vCol; varying float vHalo;
  void main() {
    float age = uTime - a0.w, life = a1.w, f = age / life;
    gl_Position = vec4(2.0, 2.0, 2.0, 1.0); gl_PointSize = 0.0; vCol = vec3(0.0); vHalo = 0.0;
    if (age < 0.0 || f >= 1.0) return;
    float fx = floor(a4.w + 0.001);
    vec3 col = mix(a3.rgb, a4.rgb, smoothstep(a3.w - 0.05, a3.w + 0.05, f));
    // No two real stars burn alike: brightness, size, flutter and burn-out all vary per star.
    float gold = fract(a4.w) * 2.0, v1 = hash(a2.w * 17.3), v2 = hash(a2.w * 41.9);
    float I = (1.0 + 2.2 * exp(-age * 7.0)) * smoothstep(1.0, 0.62 + 0.3 * v1, f);
    float size = a2.z;
    if (fx != 5.0) {
      I *= (0.5 + 1.0 * v2 * v2 + 0.25 * v1) * (0.78 + 0.44 * hash(floor(uTime * 30.0 + v1 * 9.0) + a2.w * 91.0)) * mix(1.0, 0.42, gold);
      size *= mix(0.7, 1.12, v1) * mix(1.0, 0.72, gold);
      col = mix(col, vec3(1.5, 1.35, 1.1), 0.55 * exp(-age * 8.0)); // still white-hot from the burst
    }
    vec3 p = pathAt(age);
    if (fx == 1.0) I *= step(0.62, hash(floor(age * (7.0 + a2.w * 5.0)) + a2.w * 311.0)) * 3.2 * smoothstep(0.08, 0.2, f);
    else if (fx == 3.0 && f > a3.w) { // dragon-egg pops, scattered around the star
      float k = floor(age * 26.0) + a2.w * 911.0;
      I = step(0.66, hash(k)) * 6.0 * smoothstep(1.0, 0.85, f);
      col = vec3(1.0, 0.86, 0.62); size *= 0.62;
      p += (vec3(hash(k + 1.0), hash(k + 2.0), hash(k + 3.0)) - 0.5) * 3.4;
    } else if (fx == 4.0) I *= smoothstep(a3.w - 0.05, a3.w + 0.03, f);
    else if (fx == 5.0) { I = exp(-f * 4.5) * (1.0 - f); vHalo = 1.0; }
    vec4 mv = modelViewMatrix * vec4(p, 1.0);
    float px = size * uPx / max(1.0, -mv.z), mn = 2.2;
    I *= min(1.0, px * px / (mn * mn));
    gl_PointSize = clamp(px, mn, 420.0);
    gl_Position = projectionMatrix * mv;
    vCol = col * I;
  }
`;
const HEAD_FRAG = /* glsl */ `
  varying vec3 vCol; varying float vHalo;
  void main() {
    vec2 q = gl_PointCoord * 2.0 - 1.0; float d = dot(q, q);
    if (d > 1.0) discard;
    float core = exp(-d * 13.0), glow = exp(-d * 4.0) * (1.0 - d);
    float lum = dot(vCol, vec3(0.3, 0.5, 0.2));
    vec3 star = vCol * (core * 2.6 + glow * 0.32) + vec3(lum * core * 0.85);
    gl_FragColor = vec4(mix(star, vCol * glow, vHalo), 1.0);
  }
`;

const RIBBON_VERT = /* glsl */ `
  ${PATH}
  uniform vec2 uRes; uniform float uPx;
  varying vec3 vCol; varying float vX, vT, vGrain;
  vec4 clipAt(float t) { return projectionMatrix * modelViewMatrix * vec4(pathAt(t), 1.0); }
  void main() {
    float age = uTime - a0.w, dur = a5.x, life = a1.w;
    gl_Position = vec4(2.0, 2.0, 2.0, 1.0); vCol = vec3(0.0); vX = position.y; vT = 0.0; vGrain = 0.0;
    float head = min(age, life), tail = max(0.0, age - dur);
    if (age <= 0.0 || dur <= 0.0 || tail >= head) return;
    float t = mix(head, tail, position.x), dt = 0.02;
    vec4 c = clipAt(t), c2 = clipAt(max(0.0, t - dt)), c3 = clipAt(t + dt);
    if (c.w < 1.0) return;
    vec2 dir = (c3.xy / c3.w - c2.xy / c2.w) * uRes;
    float len = length(dir); dir = len > 1e-4 ? dir / len : vec2(0.0, 1.0);
    float w = a2.z * 0.30 * uPx / c.w * (1.0 - 0.55 * position.x), mn = 0.9;
    float I = min(1.0, w / mn); w = max(w, mn);
    c.xy += vec2(-dir.y, dir.x) * position.y * w / uRes * 2.0 * c.w;
    gl_Position = c;
    float f = t / life, cool = clamp((age - t) / dur, 0.0, 1.0), gold = fract(a4.w) * 2.0;
    float fx = floor(a4.w + 0.001);
    vec3 col = mix(a3.rgb, a4.rgb, smoothstep(a3.w - 0.05, a3.w + 0.05, f));
    if (fx == 4.0) I *= smoothstep(a3.w - 0.05, a3.w + 0.03, f);
    if (fx == 3.0) I *= 1.0 - smoothstep(a3.w, a3.w + 0.1, f);
    vec3 fire = mix(vec3(1.9, 1.05, 0.42), vec3(0.95, 0.24, 0.03), cool);
    I *= pow(1.0 - cool, 1.5) * smoothstep(1.02, 0.7, f) * (0.5 + 1.6 * exp(-t * 4.0));
    I *= 0.6 + 0.8 * hash(a2.w * 41.9);
    vT = t * 46.0 + a2.w * 200.0; vGrain = gold;
    vCol = mix(col, fire, gold) * I * 0.62;
  }
`;
const RIBBON_FRAG = /* glsl */ `
  varying vec3 vCol; varying float vX, vT, vGrain;
  float hash(float n) { return fract(sin(n * 127.1) * 43758.5453); }
  void main() { // charcoal and metal tails are clouds of separate sparks, not smooth lines
    float n = mix(hash(floor(vT)), hash(floor(vT) + 1.0), fract(vT));
    gl_FragColor = vec4(vCol * exp(-vX * vX * 3.2) * (1.0 - vX * vX) * mix(1.0, 0.15 + 1.9 * n * n, vGrain), 1.0);
  }
`;

const EMBER_VERT = /* glsl */ `
  ${PATH}
  uniform float uPx;
  varying vec3 vCol;
  void main() { // position = (emission slot 0..1, random, random)
    float age = uTime - a0.w, life = a1.w, tau = position.x * life, ea = age - tau;
    float r = hash(position.y * 91.7 + a2.w * 53.0 + life * 17.0), r2 = hash(position.z * 71.3 + a2.w * 29.0 + life * 11.0);
    float el = a5.y * (0.35 + 0.95 * r * r);
    gl_Position = vec4(2.0, 2.0, 2.0, 1.0); gl_PointSize = 0.0; vCol = vec3(0.0);
    if (ea < 0.0 || ea > el || (floor(a4.w + 0.001) == 4.0 && tau / life < a3.w)) return;
    vec3 rnd = vec3(r, r2, hash(r * 13.0 + r2 * 7.0)) - 0.5;
    vec3 v = velAt(tau) * 0.22 + rnd * 3.0;
    vec3 p = pathAt(tau) + v * (1.0 - exp(-2.4 * ea)) / 2.4 + vec3(uWind, -1.9, 0.0) * ea * min(1.0, ea);
    float h = ea / el, gold = fract(a4.w) * 2.0;
    vec3 hot = mix(vec3(2.6, 1.7, 0.8), vec3(1.7, 0.42, 0.05), smoothstep(0.0, 0.75, h));
    vec3 tint = mix(a3.rgb, a4.rgb, smoothstep(a3.w - 0.05, a3.w + 0.05, tau / life));
    float I = a5.z * pow(1.0 - h, 1.3) * smoothstep(1.0, 0.8, tau / life * 0.98);
    if (floor(a4.w + 0.001) == 2.0) I *= 0.35 + 3.4 * step(0.80, hash(floor(uTime * 15.0) + r * 97.0));
    else I *= 0.7 + 0.6 * hash(floor(uTime * 24.0) + r2 * 57.0);
    vec4 mv = modelViewMatrix * vec4(p, 1.0);
    float px = min(a2.z, 1.25) * 0.5 * (0.55 + r2 * 0.7) * uPx / max(1.0, -mv.z), mn = 1.6;
    I *= min(1.0, px * px / (mn * mn));
    gl_PointSize = clamp(px, mn, 18.0);
    gl_Position = projectionMatrix * mv;
    vCol = mix(tint, hot, gold) * I;
  }
`;
const EMBER_FRAG = /* glsl */ `
  varying vec3 vCol;
  void main() {
    vec2 q = gl_PointCoord * 2.0 - 1.0; float d = dot(q, q);
    if (d > 1.0) discard;
    gl_FragColor = vec4(vCol * exp(-d * 4.0) * 1.35, 1.0);
  }
`;

const SMOKE_VERT = /* glsl */ `
  attribute vec4 a0; // origin.xyz, birth
  attribute vec4 a1; // drift.xyz, life
  attribute vec4 a2; // size, seed, density, -
  attribute vec4 a3; // own glow (dye smoke)
  uniform float uTime, uPx, uWind;
  uniform vec3 uFlashPos[${FLASHES}]; uniform vec3 uFlashCol[${FLASHES}];
  varying vec4 vCol; varying float vSeed;
  void main() {
    float age = uTime - a0.w, f = age / a1.w;
    gl_Position = vec4(2.0, 2.0, 2.0, 1.0); gl_PointSize = 0.0; vCol = vec4(0.0); vSeed = a2.y;
    if (age < 0.0 || f >= 1.0) return;
    vec3 p = a0.xyz + a1.xyz * (1.0 - exp(-1.4 * age)) / 1.4 + vec3(uWind * 1.6, 0.35, 0.0) * age;
    vec3 lit = vec3(0.002, 0.003, 0.005) + a3.rgb * (1.0 - f) * (1.0 - f);
    for (int i = 0; i < ${FLASHES}; i++) {
      vec3 d = uFlashPos[i] - p; lit += mix(vec3(dot(uFlashCol[i], vec3(0.33))), uFlashCol[i], 0.45) * 0.09 / (1.0 + dot(d, d) * 0.0075);
    }
    vec4 mv = modelViewMatrix * vec4(p, 1.0);
    gl_PointSize = min(a2.x * (0.4 + 0.95 * sqrt(f)) * uPx / max(1.0, -mv.z), 240.0);
    gl_Position = projectionMatrix * mv;
    vCol = vec4(lit, a2.z * smoothstep(0.0, 0.08, f) * pow(1.0 - f, 1.6));
  }
`;
const SMOKE_FRAG = /* glsl */ `
  uniform sampler2D uNoise; varying vec4 vCol; varying float vSeed;
  void main() {
    vec2 q = gl_PointCoord * 2.0 - 1.0; float d = dot(q, q);
    if (d > 1.0) discard;
    vec2 uv = gl_PointCoord * 0.42 + vec2(vSeed * 7.3, vSeed * 3.1);
    float n = texture2D(uNoise, uv).r * 0.65 + texture2D(uNoise, uv * 2.3).r * 0.35;
    float a = smoothstep(0.36, 0.86, n * (1.25 - d * 0.85)) * (1.0 - d) * vCol.a;
    gl_FragColor = vec4(vCol.rgb, a);
  }
`;

/** Ring buffer of instanced vec4 attributes; uploads only the slots written since last frame. */
class InstancePool {
  constructor(capacity, vec4s) {
    this.capacity = capacity;
    this.stride = vec4s * 4;
    this.data = new Float32Array(capacity * this.stride);
    for (let i = 0; i < capacity; i++) this.data[i * this.stride + 3] = -1e6;
    this.buffer = new THREE.InstancedInterleavedBuffer(this.data, this.stride, 1);
    this.buffer.setUsage(THREE.DynamicDrawUsage);
    this.vec4s = vec4s;
    this.cursor = 0;
    this.pending = 0;
  }

  attach(geometry) {
    for (let i = 0; i < this.vec4s; i++) {
      geometry.setAttribute(`a${i}`, new THREE.InterleavedBufferAttribute(this.buffer, 4, i * 4));
    }
    geometry.instanceCount = this.capacity;
    return geometry;
  }

  /** Returns the write offset of the next slot. */
  next() {
    const offset = this.cursor * this.stride;
    this.cursor = (this.cursor + 1) % this.capacity;
    this.pending = Math.min(this.capacity, this.pending + 1);
    return offset;
  }

  flush() {
    if (!this.pending) return;
    const start = this.cursor - this.pending;
    if (start >= 0) this.buffer.addUpdateRange(start * this.stride, this.pending * this.stride);
    else {
      this.buffer.addUpdateRange(0, this.cursor * this.stride);
      this.buffer.addUpdateRange((start + this.capacity) * this.stride, -start * this.stride);
    }
    this.buffer.needsUpdate = true;
    this.pending = 0;
  }

  shiftTime(dt) {
    for (let i = 0; i < this.capacity; i++) this.data[i * this.stride + 3] -= dt;
    this.pending = this.capacity;
  }
}

function noiseTexture(size = 128) {
  const data = new Uint8Array(size * size * 4);
  const layers = [4, 8, 16, 32].map((n) => ({ n, g: Float32Array.from({ length: n * n }, Math.random) }));
  const smooth = (t) => t * t * (3 - 2 * t);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      let v = 0, amp = 0.5;
      for (const { n, g } of layers) {
        const fx = (x / size) * n, fy = (y / size) * n;
        const x0 = Math.floor(fx), y0 = Math.floor(fy), sx = smooth(fx - x0), sy = smooth(fy - y0);
        const at = (i, j) => g[((y0 + j) % n) * n + ((x0 + i) % n)];
        v += amp * ((at(0, 0) * (1 - sx) + at(1, 0) * sx) * (1 - sy) + (at(0, 1) * (1 - sx) + at(1, 1) * sx) * sy);
        amp *= 0.5;
      }
      data.set([v * 270, v * 270, v * 270, 255], (y * size + x) * 4);
    }
  }
  const tex = new THREE.DataTexture(data, size, size);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.minFilter = tex.magFilter = THREE.LinearFilter;
  tex.needsUpdate = true;
  return tex;
}

export class PyroSystem {
  constructor({ stars, trails, embers, smoke }) {
    this.uniforms = {
      uTime: { value: 0 }, uWind: { value: 0.9 }, uPx: { value: 800 }, uRes: { value: new THREE.Vector2(1, 1) },
      uFlashPos: { value: Array.from({ length: FLASHES }, () => new THREE.Vector3(0, -999, 0)) },
      uFlashCol: { value: Array.from({ length: FLASHES }, () => new THREE.Vector3()) },
      uNoise: { value: noiseTexture() },
    };
    this.stars = new InstancePool(stars, STRIDE / 4);
    this.trails = new InstancePool(trails, STRIDE / 4);
    this.smoke = new InstancePool(smoke, 4);
    this.group = new THREE.Group();

    const material = (vertexShader, fragmentShader, extra = {}) =>
      new THREE.ShaderMaterial({
        vertexShader, fragmentShader, uniforms: this.uniforms,
        transparent: true, depthWrite: false, blending: THREE.CustomBlending,
        blendSrc: THREE.OneFactor, blendDst: THREE.OneFactor, side: THREE.DoubleSide, ...extra,
      });
    const add = (mesh, order) => {
      mesh.frustumCulled = false;
      mesh.renderOrder = order;
      this.group.add(mesh);
      return mesh;
    };
    const geometry = (array, index) => {
      const g = new THREE.InstancedBufferGeometry();
      g.setAttribute("position", new THREE.Float32BufferAttribute(array, 3));
      if (index) g.setIndex(index);
      return g;
    };

    add(new THREE.Points(this.smoke.attach(geometry([0, 0, 0])),
      material(SMOKE_VERT, SMOKE_FRAG, { blending: THREE.NormalBlending })), 5);
    add(new THREE.Points(this.stars.attach(geometry([0, 0, 0])), material(HEAD_VERT, HEAD_FRAG)), 8);

    const SEG = 12, strip = [], index = [];
    for (let i = 0; i <= SEG; i++) strip.push(i / SEG, -1, 0, i / SEG, 1, 0);
    for (let i = 0; i < SEG; i++) index.push(i * 2, i * 2 + 1, i * 2 + 2, i * 2 + 1, i * 2 + 3, i * 2 + 2);
    add(new THREE.Mesh(this.stars.attach(geometry(strip, index)), material(RIBBON_VERT, RIBBON_FRAG)), 7);

    const slots = [];
    for (let i = 0; i < embers; i++) slots.push((i + Math.random()) / embers, Math.random(), Math.random());
    this.emberMesh = add(new THREE.Points(this.trails.attach(geometry(slots)), material(EMBER_VERT, EMBER_FRAG)), 6);
  }

  /** s: {x,y,z,vx,vy,vz,t,life,k,g,size,colA,colB,change,fx,gold,streak,emberLife,ember,swirl,seed} */
  addStar(s) {
    const row = [
      s.x, s.y, s.z, s.t, s.vx, s.vy, s.vz, s.life, s.k, s.g, s.size, s.seed ?? Math.random(),
      s.colA[0], s.colA[1], s.colA[2], s.change ?? 2,
      s.colB[0], s.colB[1], s.colB[2], (s.fx || 0) + Math.min(0.98, s.gold ?? 0) * 0.5,
      s.streak || 0, s.emberLife || 0, s.ember || 0, s.swirl || 0,
    ];
    this.stars.data.set(row, this.stars.next());
    if (s.emberLife > 0) this.trails.data.set(row, this.trails.next());
  }

  addSmoke(x, y, z, vx, vy, vz, t, life, size, density, tint = [0, 0, 0]) {
    this.smoke.data.set([x, y, z, t, vx, vy, vz, life, size, Math.random(), density, 0, ...tint, 0], this.smoke.next());
  }

  shiftTime(dt) {
    for (const pool of [this.stars, this.trails, this.smoke]) pool.shiftTime(dt);
  }

  flush() {
    this.stars.flush();
    this.trails.flush();
    this.smoke.flush();
  }
}
