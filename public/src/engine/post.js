/** HDR pipeline: half-float scene → thresholded 6-level dual-filter bloom → CAS-sharpened filmic composite. */
import * as THREE from "three";

const VERT = "varying vec2 vUv; void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }";
const DOWN = /* glsl */ `
  uniform sampler2D tex; uniform vec2 texel; uniform float first; varying vec2 vUv;
  vec3 s(float x, float y) { return min(texture2D(tex, vUv + vec2(x, y) * texel).rgb, vec3(40.0)); }
  // Soft-knee HDR luminance threshold: only intense firework stars & highlights bloom, keeping architecture razor-sharp.
  vec3 firefly(vec3 c) {
    float l = max(c.r, max(c.g, c.b));
    float th = 1.05, knee = 0.50;
    float rq = clamp(l - th + knee, 0.0, 2.0 * knee);
    float gain = max((rq * rq) / (4.0 * knee + 1e-5), l - th) / max(l, 1e-4);
    return c * gain / (1.0 + l * 0.14);
  }
  vec3 box(vec3 a, vec3 b, vec3 c, vec3 d) {
    vec3 m = (a + b + c + d) * 0.25;
    return first > 0.5 ? firefly(m) : m;
  }
  void main() {
    vec3 a=s(-2.,2.), b=s(0.,2.), c=s(2.,2.), d=s(-2.,0.), e=s(0.,0.), f=s(2.,0.), g=s(-2.,-2.), h=s(0.,-2.), i=s(2.,-2.);
    vec3 j=s(-1.,1.), k=s(1.,1.), l=s(-1.,-1.), m=s(1.,-1.);
    gl_FragColor = vec4(box(j,k,l,m)*0.5 + (box(a,b,d,e)+box(b,c,e,f)+box(d,e,g,h)+box(e,f,h,i))*0.125, 1.0);
  }
`;
const UP = /* glsl */ `
  uniform sampler2D tex; uniform vec2 texel; uniform float gain; varying vec2 vUv;
  vec3 s(float x, float y) { return texture2D(tex, vUv + vec2(x, y) * texel).rgb; }
  void main() {
    vec3 c = s(0.,0.)*4. + (s(-1.,0.)+s(1.,0.)+s(0.,-1.)+s(0.,1.))*2. + s(-1.,-1.)+s(1.,-1.)+s(-1.,1.)+s(1.,1.);
    gl_FragColor = vec4(c / 16.0 * gain, 1.0);
  }
`;
const FINAL = /* glsl */ `
  uniform sampler2D tex, bloom; uniform vec2 uTexel; uniform float uExposure, uBloom, uSeed, uSharp; varying vec2 vUv;
  float rnd(vec2 p) { return fract(sin(dot(p, vec2(12.9898, 78.233)) + uSeed) * 43758.5453); }
  vec3 sharpSample(vec2 uv) {
    vec3 c = texture2D(tex, uv).rgb;
    vec3 n = texture2D(tex, uv + vec2(0.0, uTexel.y)).rgb;
    vec3 s = texture2D(tex, uv - vec2(0.0, uTexel.y)).rgb;
    vec3 e = texture2D(tex, uv + vec2(uTexel.x, 0.0)).rgb;
    vec3 w = texture2D(tex, uv - vec2(uTexel.x, 0.0)).rgb;
    vec3 avg = (n + s + e + w) * 0.25;
    vec3 mn = min(c, min(min(n, s), min(e, w)));
    vec3 mx = max(c, max(max(n, s), max(e, w)));
    // Clamped contrast-adaptive sharpening: crisp architectural edges & sparks with zero halo ringing.
    return clamp(c + (c - avg) * uSharp, mn * 0.92, mx * 1.08);
  }
  void main() {
    vec3 c = sharpSample(vUv) + texture2D(bloom, vUv).rgb * uBloom;
    vec2 q = vUv - 0.5; c *= 1.0 - dot(q, q) * 0.22;
    c *= uExposure;
    float peak = max(c.r, max(c.g, c.b)); // roll off to white only when truly overexposed
    c = mix(c, vec3(peak), smoothstep(2.8, 14.0, peak) * 0.52);
    c = 1.0 - exp(-c);
    c = max(pow(c, vec3(1.0 / 2.2)) - 0.018, 0.0) * 1.018;
    // Crisp dark-night clarity: gently deepen shadows while keeping highlights luminous.
    c = clamp(mix(c, c * c * (3.0 - 2.0 * c), 0.14), 0.0, 1.0) + (rnd(gl_FragCoord.xy) - 0.5) / 180.0;
    gl_FragColor = vec4(c, 1.0);
  }
`;

export class HdrPipeline {
  constructor(renderer, levels = 6) {
    this.renderer = renderer;
    this.levels = levels;
    const options = { type: THREE.HalfFloatType, depthBuffer: false };
    this.scene = new THREE.WebGLRenderTarget(4, 4, { type: THREE.HalfFloatType });
    this.down = Array.from({ length: levels }, () => new THREE.WebGLRenderTarget(4, 4, options));
    const pass = (fragmentShader, uniforms, extra) =>
      new THREE.ShaderMaterial({ vertexShader: VERT, fragmentShader, uniforms, depthTest: false, depthWrite: false, ...extra });
    this.downMat = pass(DOWN, { tex: { value: null }, texel: { value: new THREE.Vector2() }, first: { value: 0 } });
    this.upMat = pass(UP, { tex: { value: null }, texel: { value: new THREE.Vector2() }, gain: { value: 1 } }, {
      transparent: true, blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneFactor,
    });
    this.finalMat = pass(FINAL, {
      tex: { value: this.scene.texture }, bloom: { value: this.down[0].texture },
      uTexel: { value: new THREE.Vector2(1 / 1000, 1 / 1000) },
      uExposure: { value: 1 }, uBloom: { value: 0.22 }, uSeed: { value: 0 }, uSharp: { value: 0.36 },
    });
    this.quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), this.finalMat);
    this.quad.frustumCulled = false;
    this.quadScene = new THREE.Scene().add(this.quad);
    this.camera = new THREE.Camera();
  }

  setSize(w, h) {
    this.scene.setSize(w, h);
    this.finalMat.uniforms.uTexel.value.set(1 / Math.max(1, w), 1 / Math.max(1, h));
    this.down.forEach((rt, i) => rt.setSize(Math.max(2, w >> (i + 1)), Math.max(2, h >> (i + 1))));
  }

  _draw(material, target) {
    this.quad.material = material;
    this.renderer.setRenderTarget(target);
    this.renderer.render(this.quadScene, this.camera);
  }

  finish() {
    const autoClear = this.renderer.autoClear;
    this.renderer.autoClear = false;
    let source = this.scene;
    this.down.forEach((rt, i) => {
      this.downMat.uniforms.tex.value = source.texture;
      this.downMat.uniforms.texel.value.set(1 / source.width, 1 / source.height);
      this.downMat.uniforms.first.value = i === 0 ? 1 : 0;
      this._draw(this.downMat, rt);
      source = rt;
    });
    for (let i = this.levels - 1; i > 0; i--) {
      this.upMat.uniforms.tex.value = this.down[i].texture;
      this.upMat.uniforms.texel.value.set(1 / this.down[i].width, 1 / this.down[i].height);
      this.upMat.uniforms.gain.value = i > 3 ? 0.48 : 0.84; // tight radiant glow around stars without milky wash
      this._draw(this.upMat, this.down[i - 1]);
    }
    this.finalMat.uniforms.uSeed.value = Math.random() * 10;
    this._draw(this.finalMat, null);
    this.renderer.autoClear = autoClear;
  }
}
