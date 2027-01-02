/**
 * Yongle Bell (永乐大钟, Ming dynasty, ~6.75 m tall, 46.5 t) as an interactive 3D object:
 * the sutra-covered bronze body and its loop crown, hanging low over the lake.
 * 46 tonnes hardly move when struck, so the sway stays below one degree.
 */
import * as THREE from "three";

// Heart Sutra — stands in for the ~230,000 characters of scripture cast on the original.
const SUTRA = "觀自在菩薩行深般若波羅蜜多時照見五蘊皆空度一切苦厄舍利子色不異空空不異色色即是空空即是色受想行識亦復如是舍利子是諸法空相不生不滅不垢不淨不增不減是故空中無色無受想行識無眼耳鼻舌身意無色聲香味觸法無眼界乃至無意識界無無明亦無無明盡乃至無老死亦無老死盡無苦集滅道無智亦無得以無所得故菩提薩埵依般若波羅蜜多故心無罣礙無罣礙故無有恐怖遠離顛倒夢想究竟涅槃三世諸佛依般若波羅蜜多故得阿耨多羅三藐三菩提故知般若波羅蜜多是大神咒是大明咒是無上咒是無等等咒能除一切苦真實不虛";
const PROFILE = [[1.66, 0], [1.68, 0.1], [1.6, 0.3], [1.5, 0.75], [1.41, 1.4], [1.34, 2.2], [1.29, 3.1], [1.23, 4], [1.14, 4.62], [0.98, 5.05], [0.72, 5.32], [0.4, 5.46], [0, 5.5]];

function inscriptionTexture() {
  const canvas = document.createElement("canvas");
  canvas.width = 2048;
  canvas.height = 1024;
  const ctx = canvas.getContext("2d");
  ctx.fillStyle = "#8a8a8a";
  ctx.fillRect(0, 0, 2048, 1024);
  ctx.font = '600 21px "Songti SC","STSong","SimSun","Noto Serif SC",serif';
  ctx.fillStyle = "#d9d9d9";
  const zones = [[70, 300], [350, 610], [660, 850]];
  let c = 0;
  for (const [top, bottom] of zones) {
    for (let x = 6; x < 2048; x += 25) for (let y = top + 20; y < bottom; y += 23) ctx.fillText(SUTRA[c++ % SUTRA.length], x, y);
  }
  ctx.fillStyle = "#bdbdbd";
  for (const y of [40, 52, 318, 330, 628, 640, 868, 880, 984]) ctx.fillRect(0, y, 2048, 6);
  for (let i = 0; i < 8; i++) { // raised strike bosses
    const g = ctx.createRadialGradient(128 + i * 256, 926, 4, 128 + i * 256, 926, 34);
    g.addColorStop(0, "#fff");
    g.addColorStop(1, "#8a8a8a");
    ctx.fillStyle = g;
    ctx.fillRect(88 + i * 256, 890, 80, 74);
  }
  const texture = new THREE.CanvasTexture(canvas);
  texture.wrapS = THREE.RepeatWrapping;
  texture.anisotropy = 8;
  return texture;
}

export class YongleBell {
  constructor(renderer) {
    this.renderer = renderer;
    this.group = new THREE.Group();
    this.pull = this.swing = this.swingV = 0;
    const text = inscriptionTexture();
    this.bronze = new THREE.MeshStandardMaterial({ color: 0x8b8c74, metalness: 0.72, roughness: 0.5, map: text, bumpMap: text, bumpScale: 1.8, envMapIntensity: 1, side: THREE.DoubleSide });
    this.plain = new THREE.MeshStandardMaterial({ color: 0x5c5d4b, metalness: 0.75, roughness: 0.52 });
    const mesh = (geometry, material, y, parent) => {
      const m = new THREE.Mesh(geometry, material);
      m.position.y = y;
      parent.add(m);
      return m;
    };
    this.hanging = new THREE.Group(); // pivots at the crown
    this.hanging.position.y = 7;
    this.group.add(this.hanging);
    const curve = new THREE.CatmullRomCurve3(PROFILE.map(([r, y]) => new THREE.Vector3(r, y, 0)));
    const outline = curve.getPoints(64).map((p) => new THREE.Vector2(Math.max(0, p.x), p.y));
    const body = new THREE.LatheGeometry(outline, 128), rim = new THREE.TorusGeometry(1.67, 0.06, 10, 128).rotateX(Math.PI / 2);
    for (const geometry of [body, rim]) { // the mouth is cast as eight waves
      const p = geometry.attributes.position;
      for (let i = 0; i < p.count; i++) {
        const x = p.getX(i), y = p.getY(i), z = p.getZ(i), fall = geometry === rim ? 1 : Math.max(0, 1 - y / 0.9) ** 2, wave = Math.cos(Math.atan2(z, x) * 8) * fall;
        p.setXYZ(i, x * (1 + wave * 0.006), y - (0.5 + wave * 0.5) * 0.12 * fall, z * (1 + wave * 0.006));
      }
      geometry.computeVertexNormals();
    }
    mesh(body, this.bronze, -6.75, this.hanging);
    mesh(rim, this.plain, -6.7, this.hanging);
    for (const a of [0, Math.PI / 2]) mesh(new THREE.TorusGeometry(0.42, 0.12, 10, 24, Math.PI).rotateY(a), this.plain, -1.3, this.hanging);

    const lamp = new THREE.PointLight(0xffe0b8, 210, 0, 2); // a lantern off to one side
    lamp.position.set(6, 2, 7);
    this.flash = new THREE.PointLight(0xffffff, 0, 0, 2);
    this.flash.position.set(0, 14, -9);
    this.fill = new THREE.PointLight(0xffffff, 0, 0, 2);
    this.fill.position.set(-5, 11, 8);
    this.group.add(lamp, this.flash, this.fill);
    this.hitArea = mesh(new THREE.BoxGeometry(3.9, 7, 3.9), new THREE.MeshBasicMaterial({ visible: false }), 3.3, this.group);
    this.raycaster = new THREE.Raycaster();
  }

  /** Reflect the place the bell hangs in (supports both 360° panoramas and 3D relief photos). */
  setSurroundings(sky, scene = {}) {
    const look = scene.look || {};
    const heading = look.heading ?? 0.5;
    const exposure = look.exposure ?? (scene.gain ? scene.gain * 0.45 : 0.35);
    const flip = scene.mode === "pano360" ? 0 : 1;
    const generator = new THREE.PMREMGenerator(this.renderer), envScene = new THREE.Scene();
    envScene.add(new THREE.Mesh(new THREE.SphereGeometry(50, 48, 24), new THREE.ShaderMaterial({
      side: THREE.BackSide, uniforms: { sky: { value: sky } },
      vertexShader: "varying vec3 d; void main() { d = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }",
      fragmentShader: `uniform sampler2D sky; varying vec3 d;
        void main() { vec3 n = normalize(d); float v = min(acos(abs(n.y)) / 1.5707963, 0.999);
          vec2 uv = vec2(fract(atan(n.x, -n.z) / 6.2831853 + ${heading.toFixed(4)}), ${flip ? "1.0 - v" : "v"});
          gl_FragColor = vec4(pow(texture2D(sky, uv).rgb, vec3(2.2)) * ${(0.35 + exposure).toFixed(3)} * (n.y < 0.0 ? 0.5 : 1.0), 1.0); }`,
    })));
    const { texture } = generator.fromScene(envScene, 0.02);
    generator.dispose();
    this.bronze.envMap?.dispose();
    this.bronze.envMap = this.plain.envMap = texture;
    this.bronze.needsUpdate = this.plain.needsUpdate = true;
  }

  hitTest(ndc, camera) {
    this.raycaster.setFromCamera(ndc, camera);
    return this.raycaster.intersectObject(this.hitArea, false).length > 0;
  }

  /** Screen position (NDC) just above the crown, for the blessing text. */
  anchor(camera) {
    return new THREE.Vector3(0, 7.1, 0).applyMatrix4(this.group.matrixWorld).project(camera);
  }

  /** Lean back very slightly while a strike is being drawn. */
  draw(power) {
    this.pull = power;
  }

  strike(power) {
    this.pull = 0;
    this.swingV -= 0.016 + power * 0.026;
  }

  update(dt, flashColor) {
    this.swingV += ((this.pull * 0.004 - this.swing) * 9 - this.swingV * 0.5) * dt;
    this.swing += this.swingV * dt;
    this.hanging.rotation.z = this.swing;
    const peak = Math.max(...flashColor, 0.001);
    for (const light of [this.flash, this.fill]) light.color.setRGB(flashColor[0] / peak, flashColor[1] / peak, flashColor[2] / peak);
    this.flash.intensity = Math.min(900, peak * 80);
    this.fill.intensity = Math.min(260, peak * 24);
  }
}
