/** Night environment: sky dome, four landmark skylines with procedural windows, and reflective water. */
import * as THREE from "three";
import { FLASHES } from "./pyro.js";

const FLASH_LIGHT = /* glsl */ `
  uniform vec3 uFlashPos[${FLASHES}]; uniform vec3 uFlashCol[${FLASHES}];
`;

const SKY_FRAG = /* glsl */ `
  ${FLASH_LIGHT}
  uniform float uTime; varying vec3 vDir; varying vec3 vPos;
  float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
  void main() {
    vec3 d = normalize(vDir); float h = max(d.y, 0.0);
    vec3 col = mix(vec3(0.0050, 0.0066, 0.0170), vec3(0.0012, 0.0019, 0.0060), pow(h, 0.45));
    col += vec3(0.026, 0.012, 0.009) * exp(-h * 14.0) + vec3(0.0050, 0.0028, 0.0100) * exp(-h * 3.4);
    vec2 g = vec2(atan(d.x, -d.z) * 64.0, d.y * 72.0), id = floor(g), f = fract(g) - 0.5;
    float r = hash(id);
    vec2 o = vec2(hash(id + 3.1), hash(id + 7.7)) * 0.6 - 0.3;
    float star = smoothstep(0.10, 0.0, length((f - o) * vec2(1.0, 0.9))) * step(0.90, r);
    col += star * (0.10 + 0.5 * fract(r * 77.0)) * (0.75 + 0.25 * sin(uTime * 2.0 + r * 90.0)) * smoothstep(0.06, 0.4, h) * vec3(0.85, 0.92, 1.1);
    for (int i = 0; i < ${FLASHES}; i++) {
      float c = max(dot(d, normalize(uFlashPos[i] - cameraPosition * vec3(1.0, 0.2, 1.0))), 0.0);
      col += uFlashCol[i] * (pow(c, 30.0) * 0.016 + pow(c, 5.0) * 0.0022);
    }
    gl_FragColor = vec4(col, 1.0);
  }
`;

const CITY_VERT = /* glsl */ `
  attribute vec3 aKind; // window seed, window density, emissive
  varying vec3 vP, vN, vKind;
  void main() {
    vP = position; vN = normal; vKind = aKind;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;
const CITY_FRAG = /* glsl */ `
  ${FLASH_LIGHT}
  uniform float uTime; varying vec3 vP, vN, vKind;
  float hash(vec2 p) { return fract(sin(dot(p, vec2(41.3, 289.1))) * 43758.5453); }
  void main() {
    vec3 n = normalize(vN);
    float haze = smoothstep(40.0, 190.0, -vP.z);
    vec3 col = vec3(0.0022, 0.0030, 0.0065) * (0.7 + 0.5 * n.y + 0.3 * n.x);
    if (vKind.y > 0.0 && abs(n.y) < 0.4) {
      vec2 uv = vec2(abs(n.x) > 0.6 ? vP.z : vP.x, vP.y) / vec2(0.62, 0.86) + vKind.x * 17.0;
      vec2 id = floor(uv), f = fract(uv);
      float fw = max(fwidth(uv.x), fwidth(uv.y));
      float r = hash(id + vKind.x), lit = step(1.0 - vKind.y, r);
      float mask = smoothstep(0.16, 0.24, f.x) * smoothstep(0.84, 0.76, f.x) * smoothstep(0.22, 0.32, f.y) * smoothstep(0.80, 0.70, f.y);
      vec3 w = mix(vec3(1.0, 0.62, 0.27), vec3(0.55, 0.78, 1.0), step(0.80, hash(id.yx + 5.0 + vKind.x)));
      float I = lit * mask * (0.18 + 0.7 * hash(id + 9.0));
      col += w * mix(I, vKind.y * 0.10, smoothstep(0.35, 0.95, fw)) * 0.62;
    }
    for (int i = 0; i < ${FLASHES}; i++) {
      vec3 l = uFlashPos[i] - vP; float d2 = dot(l, l);
      col += uFlashCol[i] * (max(dot(n, l) / sqrt(d2), 0.0) * 0.075 + 0.010) / (1.0 + d2 * 0.0010);
    }
    col = mix(col, vec3(0.0085, 0.0075, 0.0150), haze * 0.6);
    col += vKind.z * vec3(1.0, 0.58, 0.22);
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
    float n = (a.r - 0.5) * 1.2 + (b.r - 0.5) * 0.8;
    vec2 uv = gl_FragCoord.xy / uScreen, amp = vec2(0.008, 0.034) * (0.35 + 34.0 / dist);
    uv.x += n * amp.x;
    vec3 r = vec3(0.0);
    for (int i = 0; i < 6; i++) { // vertical smear = long light paths on rippled water
      float s = (float(i) - 2.5) / 2.5;
      r += texture2D(uMirror, clamp(uv + vec2(n * amp.x * s, (n + s * 0.75) * amp.y), 0.001, 0.999)).rgb;
    }
    r /= 6.0;
    float fres = 1.15 + 0.75 * smoothstep(20.0, 160.0, dist);
    vec3 col = vec3(0.0010, 0.0020, 0.0052) + r * fres * vec3(0.84, 0.92, 1.0) * (0.8 + n * 1.1);
    for (int i = 0; i < ${FLASHES}; i++) {
      vec3 l = uFlashPos[i] - vP; col += uFlashCol[i] * 0.016 * max(0.0, 0.6 + n * 2.0) / (1.0 + dot(l, l) * 0.0010);
    }
    gl_FragColor = vec4(col, 1.0);
  }
`;

const LAMP_VERT = /* glsl */ `
  attribute vec4 aLamp; uniform float uPx; varying vec3 vCol;
  void main() {
    vec4 mv = modelViewMatrix * vec4(position, 1.0);
    float px = aLamp.w * uPx / max(1.0, -mv.z);
    gl_PointSize = clamp(px, 2.0, 60.0); vCol = aLamp.rgb * min(1.0, px * px / 4.0);
    gl_Position = projectionMatrix * mv;
  }
`;
const LAMP_FRAG = /* glsl */ `
  varying vec3 vCol;
  void main() { vec2 q = gl_PointCoord * 2.0 - 1.0; float d = dot(q, q); if (d > 1.0) discard; gl_FragColor = vec4(vCol * (exp(-d * 9.0) * 1.6 + exp(-d * 2.5) * 0.12), 1.0); }
`;

/** Deterministic random so each skyline looks the same on every visit. */
function seeded(seed) {
  let s = seed;
  return () => ((s = (s * 16807) % 2147483647) - 1) / 2147483646;
}

/** Merges transformed geometry into one draw call and collects lamps. */
class SkylineBuilder {
  constructor(seed) {
    this.rand = seeded(seed);
    this.pos = []; this.nor = []; this.kind = []; this.lamps = []; this.lampCol = [];
  }

  add(geometry, [x, y, z], { rot = [0, 0, 0], scale = [1, 1, 1], windows = 0, glow = 0 } = {}) {
    const g = geometry.index ? geometry.toNonIndexed() : geometry.clone();
    g.applyMatrix4(new THREE.Matrix4().compose(
      new THREE.Vector3(x, y, z), new THREE.Quaternion().setFromEuler(new THREE.Euler(...rot)), new THREE.Vector3(...scale)));
    g.computeVertexNormals();
    this.pos.push(...g.attributes.position.array);
    this.nor.push(...g.attributes.normal.array);
    const seed = this.rand();
    for (let i = 0; i < g.attributes.position.count; i++) this.kind.push(seed, windows, glow);
    return this;
  }

  box(x, z, w, h, d, windows = 0.3, y = 0, options = {}) {
    return this.add(new THREE.BoxGeometry(w, h, d), [x, y + h / 2, z], { windows, ...options });
  }

  lamp(x, y, z, rgb = [1.6, 0.95, 0.42], size = 0.9) {
    this.lamps.push(x, y, z);
    this.lampCol.push(...rgb, size);
    return this;
  }

  /** Background city blocks: three depth layers, taller toward the centre. */
  city({ span = 170, max = 24, density = 0.3, z = -62, gap = 0 }) {
    for (const [layer, count] of [[0, 46], [1, 54], [2, 60]]) {
      for (let i = 0; i < count; i++) {
        const x = (i / (count - 1) - 0.5) * 2 * (span + layer * 45) + (this.rand() - 0.5) * 4;
        if (Math.abs(x) < gap && layer < 2) continue;
        const peak = Math.exp(-((x / (span * 0.55)) ** 2));
        const h = 3.5 + this.rand() ** 1.7 * max * (0.35 + 0.8 * peak) * (0.8 + layer * 0.28);
        const w = 3 + this.rand() * 4.4, zz = z - layer * 26 - this.rand() * 14;
        this.box(x, zz, w, h, 3 + this.rand() * 4, density * (0.55 + this.rand() * 0.9));
        if (h > 13 && this.rand() > 0.45) {
          this.box(x, zz, w * 0.62, 2.4, 2.4, density, h);
          if (h > 18) this.box(x, zz, 0.28, 5, 0.28, 0, h + 2).lamp(x, h + 7, zz, [2.4, 0.18, 0.12], 0.8);
        }
      }
    }
    for (let x = -span; x <= span; x += 4.2) this.lamp(x + this.rand(), 0.9, z + 6, this.rand() > 0.25 ? undefined : [0.7, 1.1, 1.6], 0.75);
    this.box(0, z + 3, span * 2.6, 0.9, 5, 0);
    return this;
  }

  build(materials) {
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute("position", new THREE.Float32BufferAttribute(this.pos, 3));
    geometry.setAttribute("normal", new THREE.Float32BufferAttribute(this.nor, 3));
    geometry.setAttribute("aKind", new THREE.Float32BufferAttribute(this.kind, 3));
    const lamps = new THREE.BufferGeometry();
    lamps.setAttribute("position", new THREE.Float32BufferAttribute(this.lamps, 3));
    lamps.setAttribute("aLamp", new THREE.Float32BufferAttribute(this.lampCol, 4));
    const group = new THREE.Group();
    const points = new THREE.Points(lamps, materials.lamp);
    points.renderOrder = 2;
    points.frustumCulled = false;
    group.add(new THREE.Mesh(geometry, materials.city), points);
    return group;
  }
}

const cone = (r, h, n = 4) => new THREE.ConeGeometry(r, h, n);

const SKYLINES = {
  victoria_harbour() {
    const b = new SkylineBuilder(11).city({ max: 25, density: 0.38 });
    b.box(-34, -58, 6.4, 30, 6.4, 0.5).box(-34, -58, 5, 5, 5, 0.6, 30).box(-34, -58, 3.2, 3, 3.2, 0.7, 35).lamp(-34, 39, -58, [1.5, 1.7, 2.2], 1.6);
    b.box(40, -60, 6, 38, 6, 0.45).add(cone(4.2, 5), [40, 40.5, -60], { rot: [0, Math.PI / 4, 0], glow: 0.1 }).lamp(40, 43.6, -60, [2.2, 1.3, 0.5], 1.6);
    for (const [dx, h] of [[0, 25], [1.7, 21], [-1.7, 18]]) b.box(-14 + dx, -56, 3.2, h, 3.6, 0.32).add(cone(2.4, 3.4), [-14 + dx, h + 1.7, -56], { rot: [0, Math.PI / 4, 0] });
    for (const dx of [-1, 1]) b.box(-14 + dx, -56, 0.16, 9, 0.16, 0, 27);
    return b;
  },
  sydney_harbour() {
    const b = new SkylineBuilder(23).city({ max: 15, density: 0.34, z: -84 });
    const z = -52, half = 38, deck = 7;
    b.box(-10, z, 150, 0.9, 4, 0, deck);
    for (const x of [-half - 10, half - 10]) for (const dz of [-2.6, 2.6]) b.box(x, z + dz, 4, 15, 2.6, 0).lamp(x, 15.6, z + dz, undefined, 1.4);
    const arch = (u, lift) => [-10 - half + u * half * 2, deck - 2 + Math.sin(u * Math.PI) * lift, z];
    for (const lift of [17.5, 21]) for (let i = 0; i < 34; i++) {
      const p = arch(i / 34, lift), q = arch((i + 1) / 34, lift), len = Math.hypot(q[0] - p[0], q[1] - p[1]);
      b.add(new THREE.BoxGeometry(len + 0.2, 0.62, 3.4), [(p[0] + q[0]) / 2, (p[1] + q[1]) / 2, z], { rot: [0, 0, Math.atan2(q[1] - p[1], q[0] - p[0])] });
      if (lift === 21) {
        b.lamp(p[0], p[1] + 0.6, z + 1.8, [1.9, 1.15, 0.5], 0.85);
        const low = arch(i / 34, 17.5);
        b.add(new THREE.BoxGeometry(0.22, p[1] - low[1] + 0.3, 3), [p[0], (p[1] + low[1]) / 2, z]);
        if (low[1] > deck) b.box(p[0], z, 0.16, low[1] - deck, 0.16, 0, deck);
      }
    }
    for (let x = -82; x < 64; x += 5) b.lamp(x, deck + 1.6, z + 2.2, undefined, 0.6);
    b.box(47, -44, 27, 1.6, 12, 0.5);
    const shell = new THREE.SphereGeometry(5.6, 18, 12, 0, Math.PI, 0, Math.PI / 2);
    [[38, 1.15], [42, 0.98], [46, 0.78], [51, 1], [55, 0.8], [58.5, 0.55]].forEach(([x, s], i) =>
      b.add(shell, [x, 1.5, -43 + (i % 2) * 1.4], { rot: [0, i === 5 ? -0.6 : 0.45, -0.34], scale: [0.62 * s, 1.75 * s, 0.85 * s], glow: 0.055 }));
    return b;
  },
  dubai_burj() {
    const b = new SkylineBuilder(37).city({ max: 17, density: 0.34, gap: 13 });
    [[8.4, 11], [6.9, 10], [5.5, 9], [4.2, 9], [3, 8], [1.9, 7.5], [1, 7]].reduce((y, [w, h], i) => {
      b.box(0, -62, w, h, w, 0.55, y);
      for (const [dx, dz] of [[1, 0], [-1, 0], [0, 1]]) b.box(dx * w * 0.52, -62 + dz * w * 0.52, w * 0.55, h * (0.86 - i * 0.05), w * 0.55, 0.55, y);
      b.lamp(w * 0.5, y + h, -59, [1.5, 1.7, 2.2], 0.7).lamp(-w * 0.5, y + h, -59, [1.5, 1.7, 2.2], 0.7);
      return y + h;
    }, 0);
    b.box(0, -62, 0.32, 9, 0.32, 0, 61.5).lamp(0, 70.8, -62, [2.6, 0.3, 0.2], 1.5);
    return b;
  },
  liuyang_river() {
    const b = new SkylineBuilder(53);
    for (let i = 0; i < 26; i++) {
      const x = (i / 25 - 0.5) * 360, h = 12 + b.rand() * 24;
      b.add(cone(24 + b.rand() * 16, h, 9), [x, h / 2 - 2, -118 - b.rand() * 46], { rot: [0, b.rand() * 3, 0] });
    }
    const pagoda = (x, z, tiers, s) => {
      let y = 0.8;
      for (let i = 0; i < tiers; i++) {
        const w = (6.4 - i * 0.62) * s;
        b.box(x, z, w * 0.72, 2.5 * s, w * 0.72, 0.62, y).add(cone(w * 0.86, 1.5 * s, 8), [x, y + 3.05 * s, z], { glow: 0.022 });
        for (const dx of [-1, 1]) b.lamp(x + dx * w * 0.72, y + 2.3 * s, z + 1, [2.1, 0.55, 0.16], 0.85);
        y += 3.15 * s;
      }
      b.box(x, z, 0.3, 3.4 * s, 0.3, 0, y).lamp(x, y + 3.6 * s, z, [2.3, 1.4, 0.5], 1.3);
    };
    pagoda(-46, -58, 7, 1.25);
    pagoda(38, -64, 3, 1.35);
    pagoda(58, -70, 5, 1);
    for (let i = 0; i < 40; i++) b.box((b.rand() - 0.5) * 260, -66 - b.rand() * 18, 4 + b.rand() * 5, 2.5 + b.rand() * 4.5, 4, 0.42);
    for (let i = 0; i < 24; i++) { // stone arch bridge
      const u = i / 23, x = -26 + u * 46, y = 1.2 + Math.sin(u * Math.PI) * 5.6;
      b.box(x, -54, 2.2, 1.3, 4, 0, y).lamp(x, y + 2, -51.8, [2, 0.6, 0.18], 0.75);
    }
    for (let x = -130; x <= 130; x += 4.6) b.lamp(x, 1.1, -55, [2.0, 0.72, 0.24], 0.72);
    b.box(0, -60, 460, 0.9, 6, 0);
    return b;
  },
};

export class NightWorld {
  constructor(uniforms) {
    this.uniforms = { ...uniforms, uMirror: { value: null }, uScreen: { value: new THREE.Vector2(1, 1) } };
    this.group = new THREE.Group(); // everything that is mirrored in the water
    const material = (vertexShader, fragmentShader, extra) =>
      new THREE.ShaderMaterial({ vertexShader, fragmentShader, uniforms: this.uniforms, ...extra });

    const sky = new THREE.Mesh(new THREE.SphereGeometry(420, 32, 20), material(
      "varying vec3 vDir, vPos; void main() { vDir = position; vPos = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }",
      SKY_FRAG, { side: THREE.DoubleSide, depthWrite: false }));
    sky.renderOrder = -10;
    sky.frustumCulled = false;
    this.group.add(sky);

    this.materials = {
      city: material(CITY_VERT, CITY_FRAG, { side: THREE.DoubleSide }),
      lamp: material(LAMP_VERT, LAMP_FRAG, { transparent: true, depthWrite: false, blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneFactor }),
    };
    this.skylines = new Map();

    this.water = new THREE.Mesh(new THREE.PlaneGeometry(1000, 560).rotateX(-Math.PI / 2), material(
      "varying vec3 vP; void main() { vec4 w = modelMatrix * vec4(position, 1.0); vP = w.xyz; gl_Position = projectionMatrix * viewMatrix * w; }", WATER_FRAG));
    this.water.renderOrder = -5;
  }

  setSkyline(id) {
    if (!SKYLINES[id]) return;
    if (!this.skylines.has(id)) {
      const group = SKYLINES[id]().build(this.materials);
      this.skylines.set(id, group);
      this.group.add(group);
    }
    for (const [key, group] of this.skylines) group.visible = key === id;
  }
}
