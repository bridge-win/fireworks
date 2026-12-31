/**
 * Yongle Bell (永乐大钟, Ming dynasty, ~6.75 m tall, 46.5 t) as an interactive 3D object:
 * the sutra-covered bronze body and its loop crown, swinging and glowing when struck.
 * Lives in camera space so it stays reachable on every screen size.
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
    this.group = new THREE.Group();
    this.model = new THREE.Group();
    this.group.add(this.model);
    this.pull = 0;
    this.glow = 0;
    this.swing = 0;
    this.swingV = 0;

    const text = inscriptionTexture(), environment = this._environment(renderer);
    this.bronze = new THREE.MeshStandardMaterial({
      color: 0xa8834e, metalness: 0.9, roughness: 0.38, map: text, bumpMap: text, bumpScale: 2.2, envMap: environment, envMapIntensity: 0.9,
      emissive: 0xffa63a, emissiveMap: text, emissiveIntensity: 0, side: THREE.DoubleSide,
    });
    const std = (color, roughness, metalness) => new THREE.MeshStandardMaterial({ color, roughness, metalness, envMap: environment, envMapIntensity: 0.7 });
    const plain = std(0x9a7038, 0.42, 0.9);
    const mesh = (geometry, material, x = 0, y = 0, z = 0, parent = this.model) => {
      const m = new THREE.Mesh(geometry, material);
      m.position.set(x, y, z);
      parent.add(m);
      return m;
    };

    this.hanging = new THREE.Group(); // pivots at the crown
    this.hanging.position.y = 7;
    this.model.add(this.hanging);
    const curve = new THREE.CatmullRomCurve3(PROFILE.map(([r, y]) => new THREE.Vector3(r, y, 0)));
    const outline = curve.getPoints(64).map((p) => new THREE.Vector2(Math.max(0, p.x), p.y));
    this.body = mesh(new THREE.LatheGeometry(outline, 72), this.bronze, 0, -6.75, 0, this.hanging);
    mesh(new THREE.TorusGeometry(1.67, 0.07, 10, 72).rotateX(Math.PI / 2), plain, 0, -6.68, 0, this.hanging);
    for (const a of [0, Math.PI / 2]) mesh(new THREE.TorusGeometry(0.42, 0.12, 10, 24, Math.PI).rotateY(a), plain, 0, -1.3, 0, this.hanging);

    this.ringMaterial = new THREE.ShaderMaterial({
      uniforms: { uAge: { value: 99 }, uPower: { value: 0 } }, transparent: true, depthWrite: false,
      blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneFactor,
      vertexShader: "varying vec2 vP; void main() { vP = position.xy; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }",
      fragmentShader: /* glsl */ `
        uniform float uAge, uPower; varying vec2 vP;
        void main() {
          float r = length(vP), I = 0.0;
          for (int i = 0; i < 4; i++) {
            float a = uAge - float(i) * 0.42; if (a < 0.0) continue;
            float w = r - 1.6 - a * 5.2; I += exp(-w * w * (9.0 / (1.0 + a * 1.4))) * exp(-a * 1.25);
          }
          gl_FragColor = vec4(vec3(1.0, 0.62, 0.22) * I * uPower * smoothstep(12.0, 7.0, r), 1.0);
        }`,
    });
    const rings = mesh(new THREE.CircleGeometry(12, 48), this.ringMaterial, 0, 2.8, -2.5);
    rings.renderOrder = 20;

    this.lights = new THREE.Group();
    const lamp = new THREE.PointLight(0xffb45e, 120, 0, 2);
    lamp.position.set(4.5, -1.5, 8);
    const rim = new THREE.PointLight(0x7fa4ff, 110, 0, 2);
    rim.position.set(-7, 9, 4);
    this.flash = new THREE.PointLight(0xffffff, 0, 0, 2);
    this.flash.position.set(7, 11, 7);
    this.model.add(lamp, rim, this.flash);
    this.hitArea = mesh(new THREE.BoxGeometry(3.9, 7, 3.4), new THREE.MeshBasicMaterial({ visible: false }), 0, 3.3, 0);
    this.model.rotation.set(0.04, 0, 0);
    this.raycaster = new THREE.Raycaster();
  }

  _environment(renderer) {
    const scene = new THREE.Scene();
    const panel = (color, intensity, w, h, x, y, z) => {
      const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshBasicMaterial({ color: new THREE.Color(color).multiplyScalar(intensity), side: THREE.DoubleSide }));
      m.position.set(x, y, z);
      m.lookAt(0, 0, 0);
      scene.add(m);
    };
    scene.background = new THREE.Color(0x05070d);
    panel(0xffb866, 5, 5, 9, 9, 1, 6);
    panel(0x5f86ff, 2.4, 3, 12, -10, 3, 3);
    panel(0xff7a3c, 1.8, 16, 2.5, 0, -7, 5);
    panel(0xffe2b8, 3, 1.2, 9, 3, 4, 10);
    const generator = new THREE.PMREMGenerator(renderer);
    const { texture } = generator.fromScene(scene, 0.03);
    generator.dispose();
    return texture;
  }

  /** Hang the bell at bottom centre, resting just above the ignite button. */
  layout(camera, aspect, viewHeight) {
    const depth = 40, full = 2 * Math.tan((camera.fov * Math.PI) / 360) * depth, scale = (full * (aspect < 0.9 ? 0.17 : 0.23)) / 6.6;
    this.group.position.set(0, full * (Math.min(0.2, 112 / viewHeight) - 0.5), -depth);
    this.group.scale.setScalar(scale);
  }

  hitTest(ndc, camera) {
    this.raycaster.setFromCamera(ndc, camera);
    return this.raycaster.intersectObject(this.hitArea, false).length > 0;
  }

  /** Screen-space centre (NDC) used to anchor labels. */
  anchor(camera) {
    return new THREE.Vector3(0, 6.6, 0).applyMatrix4(this.model.matrixWorld).project(camera);
  }

  /** Lean the bell back while a strike is being charged. */
  draw(power) {
    this.pull = power;
  }

  /** The bell answers in the same frame it is struck. */
  strike(power, onHit) {
    this.pull = 0;
    this.glow = 0.12 + power * 0.3;
    this.swingV -= 0.35 + power * 0.55;
    this.ringMaterial.uniforms.uAge.value = 0;
    this.ringMaterial.uniforms.uPower.value = 0.16 + power * 0.3;
    onHit?.(power);
  }

  update(dt, flashColor) {
    this.swingV += ((this.pull * 0.13 - this.swing) * 9 - this.swingV * 0.6) * dt;
    this.swing += this.swingV * dt;
    this.hanging.rotation.z = this.swing;
    this.body.rotation.y += dt * 0.08; // slow turn shows the scripture wrapping the whole body
    this.glow *= Math.exp(-dt * 0.75);
    this.bronze.emissiveIntensity = this.glow * 1.5;
    this.ringMaterial.uniforms.uAge.value += dt;
    const peak = Math.max(...flashColor, 0.001);
    this.flash.color.setRGB(flashColor[0] / peak, flashColor[1] / peak, flashColor[2] / peak);
    this.flash.intensity = Math.min(900, peak * 90);
  }
}
