import * as THREE from "three";
import { FLASHES, FX } from "./pyro.js";
import { GROUND, hdr } from "./shells.js";
const FUSE_TIME = 3.6, MAX_PLACED = 16, SPENT_LIFE = 18, DECK_Y = 0.04;
function stoneTextures(maxAnisotropy) {
  const s = 512, c = document.createElement("canvas");
  c.width = c.height = s;
  const ctx = c.getContext("2d");
  ctx.fillStyle = "#191f2a";
  ctx.fillRect(0, 0, s, s);
  const rh = s / 8, cw = s / 4;
  for (let r = 0; r < 8; r++) {
    const off = (r % 2) * cw * 0.5;
    for (let k = -1; k <= 4; k++) {
      const x = k * cw + off, y = r * rh, v = 22 + ((r * 37 + k * 73) & 15);
      ctx.fillStyle = `rgb(${v},${v + 4},${v + 11})`;
      ctx.fillRect(x + 2, y + 2, cw - 4, rh - 4);
      ctx.strokeStyle = "rgba(7,10,16,0.85)";
      ctx.lineWidth = 2.5;
      ctx.strokeRect(x + 1, y + 1, cw - 2, rh - 2);
    }
  }
  for (let i = 0; i < 3200; i++) {
    const g = 18 + (i % 24);
    ctx.fillStyle = `rgba(${g},${g + 3},${g + 8},0.22)`;
    ctx.fillRect((i * 7919) % s, (i * 104729) % s, 2, 2);
  }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(16, 16);
  tex.anisotropy = maxAnisotropy;
  return tex;
}
const DECK_VERT = /* glsl */ `
  varying vec3 vW;
  void main() { vec4 w = modelMatrix * vec4(position, 1.0); vW = w.xyz; gl_Position = projectionMatrix * viewMatrix * w; }
`;
const DECK_FRAG = /* glsl */ `
  uniform sampler2D uStone; uniform vec3 uFlashPos[${FLASHES}], uFlashCol[${FLASHES}], uFusePos[4];
  uniform float uFusePow[4], uRadius; uniform vec2 uCenter; varying vec3 vW;
  void main() {
    float edge = 1.0 - smoothstep(0.68, 1.0, length(vW.xz - uCenter) / uRadius);
    if (edge < 0.005) discard;
    vec3 stone = pow(texture2D(uStone, vW.xz * 0.14).rgb, vec3(2.2)), lit = stone * vec3(0.11, 0.14, 0.21), vd = normalize(cameraPosition - vW);
    for (int i = 0; i < ${FLASHES}; i++) {
      vec3 l = uFlashPos[i] - vW, ln = normalize(l);
      float spec = pow(max(0.0, normalize(ln + vd).y), 24.0) * 0.55;
      lit += uFlashCol[i] * (stone * max(0.0, ln.y) * 0.08 + vec3(spec) * 0.022) / (1.0 + dot(l, l) * 0.00042);
    }
    for (int i = 0; i < 4; i++) if (uFusePow[i] > 0.0) {
      vec3 l = uFusePos[i] - vW;
      lit += vec3(2.0, 0.92, 0.28) * (stone * 1.15 + 0.09) * (uFusePow[i] / (1.0 + dot(l, l) * 0.14));
    }
    gl_FragColor = vec4(lit, edge * 0.86);
  }
`;
export class GroundPyroDeck {
  constructor(pyroUniforms, { maxAnisotropy = 8 } = {}) {
    this.group = new THREE.Group();
    this.props = new THREE.Group();
    this.placed = [];
    this.fusePos = Array.from({ length: 4 }, () => new THREE.Vector3(0, -99, 0));
    this.fusePow = new Float32Array(4);
    this.uniforms = {
      uStone: { value: stoneTextures(maxAnisotropy) }, uFlashPos: pyroUniforms.uFlashPos, uFlashCol: pyroUniforms.uFlashCol,
      uFusePos: { value: this.fusePos }, uFusePow: { value: this.fusePow }, uCenter: { value: new THREE.Vector2(0, 104) }, uRadius: { value: 78 },
    };
    this.deck = new THREE.Mesh(
      new THREE.CircleGeometry(82, 64).rotateX(-Math.PI / 2),
      new THREE.ShaderMaterial({ vertexShader: DECK_VERT, fragmentShader: DECK_FRAG, uniforms: this.uniforms, transparent: true, depthWrite: false })
    );
    this.deck.position.set(0, DECK_Y, 104);
    this.deck.renderOrder = -3;
    this.group.add(this.deck, this.props);
    const std = (color, roughness, metalness) => new THREE.MeshStandardMaterial({ color, roughness, metalness });
    this.mWood = std(0x3b2c20, 0.88, 0.05);
    this.mTube = std(0x242a36, 0.65, 0.12);
    this.mBand = std(0xd48b28, 0.32, 0.68);
    this.mCake = std(0x8f2222, 0.62, 0.08);
    this.mFoil = std(0xd9a84e, 0.28, 0.72);
    this.mFuse = std(0x5d7a52, 0.85, 0.04);
    this.mBore = new THREE.MeshBasicMaterial({ color: 0x07090f });
    this.mEmber = new THREE.MeshBasicMaterial({ color: 0xffd780 });
    this.fuseLight = new THREE.PointLight(0xffa640, 0, 26, 2);
    this.reticle = new THREE.Mesh(
      new THREE.RingGeometry(0.95, 1.28, 32).rotateX(-Math.PI / 2),
      new THREE.MeshBasicMaterial({ color: 0xf5a623, transparent: true, opacity: 0.72, depthWrite: false })
    );
    this.reticle.position.y = DECK_Y + 0.03;
    this.reticle.visible = false;
    this.group.add(new THREE.HemisphereLight(0x4b628c, 0x161922, 1.35), this.fuseLight, this.reticle);
    this.plane = new THREE.Plane(new THREE.Vector3(0, 1, 0), -DECK_Y);
    this._ray = new THREE.Raycaster();
    this._hit = new THREE.Vector3();
  }
  setReticle(pt) {
    if (!pt) { this.reticle.visible = false; return; }
    this.reticle.position.set(pt.x, DECK_Y + 0.03, pt.z);
    this.reticle.visible = true;
  }
  setCenter(z) {
    this.deck.position.z = z;
    this.uniforms.uCenter.value.set(0, z);
  }
  pickGround(ndc, camera) {
    this._ray.setFromCamera(ndc, camera);
    if (this._ray.ray.direction.y >= -0.025 || !this._ray.ray.intersectPlane(this.plane, this._hit)) return null;
    const dist = this._hit.distanceTo(camera.position);
    if (dist < 3.5 || dist > 110) return null;
    if (Math.hypot(this._hit.x - this.uniforms.uCenter.value.x, this._hit.z - this.uniforms.uCenter.value.y) > this.uniforms.uRadius.value * 0.92) return null;
    return { x: this._hit.x, y: DECK_Y, z: this._hit.z, dist };
  }
  _buildProp(isCake, accentHex) {
    const g = new THREE.Group();
    const matAccent = accentHex ? new THREE.MeshStandardMaterial({ color: accentHex, roughness: 0.42, metalness: 0.25 }) : this.mBand;
    const add = (geo, mat, y, x = 0, z = 0) => { const m = new THREE.Mesh(geo, mat); m.position.set(x, y, z); g.add(m); return m; };
    if (isCake) {
      add(new THREE.BoxGeometry(1.75, 0.16, 1.75), this.mWood, 0.08);
      add(new THREE.BoxGeometry(1.48, 1.15, 1.48), this.mCake, 0.72);
      add(new THREE.BoxGeometry(1.52, 0.28, 1.52), matAccent, 0.74);
      add(new THREE.BoxGeometry(1.44, 0.06, 1.44), this.mFoil, 1.32);
      for (const ox of [-0.36, 0.36]) for (const oz of [-0.36, 0.36]) add(new THREE.CylinderGeometry(0.18, 0.18, 0.1, 12), this.mBore, 1.33, ox, oz);
    } else {
      add(new THREE.BoxGeometry(1.45, 0.16, 1.45), this.mWood, 0.08);
      add(new THREE.CylinderGeometry(0.46, 0.54, 0.22, 18), this.mWood, 0.24);
      add(new THREE.CylinderGeometry(0.34, 0.36, 2.05, 20), this.mTube, 1.24);
      add(new THREE.CylinderGeometry(0.37, 0.37, 0.26, 20), matAccent, 1.85);
      add(new THREE.TorusGeometry(0.34, 0.04, 8, 20).rotateX(Math.PI / 2), this.mFoil, 2.26);
      add(new THREE.CircleGeometry(0.31, 16).rotateX(-Math.PI / 2), this.mBore, 2.27);
    }
    const r0 = isCake ? 0.74 : 0.35;
    const pts = [[r0, 0.55, 0], [r0 + 0.48, 0.72, 0.12], [r0 + 0.85, 0.42, 0.24], [r0 + 1.12, 0.16, 0.3]].map((v) => new THREE.Vector3(...v));
    const curve = new THREE.CatmullRomCurve3(pts);
    const fuse = add(new THREE.TubeGeometry(curve, 12, 0.038, 6, false), this.mFuse, 0);
    const tip = add(new THREE.SphereGeometry(0.085, 8, 8), this.mEmber, 0.16, r0 + 1.12, 0.3);
    g.rotation.y = Math.random() * Math.PI * 2;
    return { g, curve, fuse, tip, matAccent: accentHex ? matAccent : null };
  }
  placeAndLight(pos, { shellId, def, shots = 1, fuseTime = FUSE_TIME }) {
    while (this.placed.length >= MAX_PLACED) this._remove(this.placed[0]);
    const isCake = shots > 1 || GROUND.has(shellId), built = this._buildProp(isCake, def?.default_colors?.[0]);
    built.g.position.set(pos.x, DECK_Y, pos.z);
    this.props.add(built.g);
    const item = { ...built, pos: { x: pos.x, y: DECK_Y, z: pos.z }, shellId, shots, isCake, fuseTotal: fuseTime, fuseLeft: fuseTime, state: "burning", sparkAt: 0, sizzleAt: 0, spentAge: 0 };
    this.placed.push(item);
    return item;
  }
  _remove(item) {
    this.props.remove(item.g);
    item.fuse.geometry.dispose();
    item.matAccent?.dispose();
    const idx = this.placed.indexOf(item);
    if (idx >= 0) this.placed.splice(idx, 1);
  }
  update(dt, { time, pyro, audio, camera, onFire, acoustics }) {
    let activeFuses = 0, nearestFuse = null, nearestDist = Infinity;
    this.fusePow.fill(0);
    for (let i = this.placed.length - 1; i >= 0; i--) {
      const it = this.placed[i];
      if (it.state === "burning") {
        it.fuseLeft = Math.max(0, it.fuseLeft - dt);
        const frac = it.fuseLeft / it.fuseTotal;
        it.tip.position.copy(it.curve.getPoint(frac));
        it.fuse.scale.setScalar(0.25 + 0.75 * frac);
        const wt = it.tip.getWorldPosition(this._hit);
        if (activeFuses < 4) { this.fusePos[activeFuses].copy(wt); this.fusePow[activeFuses] = 0.75 + Math.random() * 0.55; }
        activeFuses++;
        const d = wt.distanceTo(camera.position);
        if (d < nearestDist) { nearestDist = d; nearestFuse = wt.clone(); }
        if (time >= it.sparkAt) {
          it.sparkAt = time + 0.028;
          const hot = hdr("#FFE29C", 1.35), orange = hdr("#FF7B1C", 1.1);
          for (let k = 0; k < 3; k++) pyro.addStar({ x: wt.x, y: wt.y, z: wt.z, t: time, vx: (Math.random() - 0.5) * 7.5, vy: 1.8 + Math.random() * 5.2, vz: (Math.random() - 0.5) * 7.5, k: 2.2, g: 18, life: 0.16 + Math.random() * 0.24, size: 0.22 + Math.random() * 0.18, colA: hot, colB: orange, change: 0.35, gold: 0.9, streak: 0.09 });
          pyro.addStar({ x: wt.x, y: wt.y, z: wt.z, t: time, vx: 0, vy: 0, vz: 0, k: 1, g: 0, life: 0.07, size: 0.65, colA: hot, colB: hot, fx: FX.HALO });
        }
        if (time >= it.sizzleAt) { it.sizzleAt = time + 0.62; audio.fuse?.(acoustics(wt)); }
        if (it.fuseLeft <= 0) { it.state = "spent"; it.tip.visible = it.fuse.visible = false; onFire(it); }
      } else if (it.state === "spent") {
        it.spentAge += dt;
        if (it.spentAge < 6 && Math.random() < dt * 2.4) pyro.addSmoke(it.pos.x, DECK_Y + (it.isCake ? 1.5 : 2.3), it.pos.z, 0, 1.8, 0, time, 2.2, 2.6, 0.08);
        if (it.spentAge > SPENT_LIFE) this._remove(it);
      }
    }
    this.fuseLight.intensity = nearestFuse ? 14 + Math.random() * 8 : 0;
    if (nearestFuse) this.fuseLight.position.set(nearestFuse.x, nearestFuse.y + 0.45, nearestFuse.z);
  }
  burningStatus(camera) {
    let minFuse = Infinity, minDist = Infinity, count = 0;
    for (const it of this.placed) if (it.state === "burning") {
      count++;
      minFuse = Math.min(minFuse, it.fuseLeft);
      minDist = Math.min(minDist, Math.hypot(it.pos.x - camera.position.x, it.pos.z - camera.position.z));
    }
    return { count, minFuse, minDist };
  }
  clear() { while (this.placed.length) this._remove(this.placed[0]); }
}
