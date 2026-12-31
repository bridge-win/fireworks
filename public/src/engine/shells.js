/**
 * 20 World Signature Pyrotechnic Shell Physics Generators + 3D Katamono Text — fireworks.xvis.cc
 * Covers China (Liuyang), Japan (Hanabi Warimono/Senrin/Phoenix), Italy (Farfalle), Malta (Beraq), and Classic Grand Finale.
 */

const TWO_PI = Math.PI * 2;

function hexToRgb(hex) {
  const clean = hex.replace("#", "");
  const num = parseInt(clean, 16);
  return {
    r: ((num >> 16) & 255) / 255,
    g: ((num >> 8) & 255) / 255,
    b: (num & 255) / 255,
  };
}

function pick(arr) {
  return arr[Math.floor(Math.random() * arr.length)];
}

function fibSphereDir(i, n, jitter = 0.06) {
  const phi = Math.acos(1 - (2 * (i + 0.5)) / n);
  const theta = Math.PI * (1 + Math.sqrt(5)) * i;
  const dx = Math.sin(phi) * Math.cos(theta) + (Math.random() - 0.5) * jitter;
  const dy = Math.cos(phi) + (Math.random() - 0.5) * jitter;
  const dz = Math.sin(phi) * Math.sin(theta) + (Math.random() - 0.5) * jitter;
  const len = Math.hypot(dx, dy, dz) || 1;
  return { x: dx / len, y: dy / len, z: dz / len };
}

/**
 * Generates an array of 3D spark descriptors for any of the 20 global shell types.
 */
export function generateShellParticles({
  shellDef,
  origin,
  palette,
  burstScale = 1.0,
  trailFactor = 1.0,
  gravityFactor = 1.0,
  crackleIntensity = 0.5,
  isMega = false,
}) {
  const type = shellDef.id;
  const colors = (palette && palette.length > 0 ? palette : shellDef.default_colors).map(hexToRgb);
  const primary = pick(colors);
  const secondary = colors.length > 1 ? pick(colors.filter((c) => c !== primary)) || primary : primary;
  const tertiary = colors.length > 2 ? colors[2] : secondary;

  const scale = burstScale * (isMega ? 1.5 : 1.0);
  const baseCount = Math.round(shellDef.particle_count * (isMega ? 1.38 : 1.0));
  const baseSpeed = shellDef.speed * scale;
  const gravity = shellDef.gravity * gravityFactor;
  const drag = shellDef.drag;
  const trailLen = Math.max(3, Math.round(shellDef.trail_length * trailFactor));

  const out = [];
  const pushStar = (p) => {
    out.push({
      x: origin.x + (p.ox || 0),
      y: origin.y + (p.oy || 0),
      z: origin.z + (p.oz || 0),
      vx: p.vx,
      vy: p.vy,
      vz: p.vz,
      color: p.color || primary,
      endColor: p.endColor || p.color || primary,
      size: (p.size || 2.3) * (isMega ? 1.15 : 1.0),
      life: p.life || 2.0 + Math.random() * 0.7,
      drag: p.drag ?? drag,
      gravity: p.gravity ?? gravity,
      trailLen: p.trailLen ?? trailLen,
      twinkle: p.twinkle ?? 0.25,
      crackle: p.crackle ?? false,
      splitAt: p.splitAt ?? 0,
      splitType: p.splitType ?? "cross",
      spin: p.spin ?? 0,
      flutter: p.flutter ?? 0,
      phase: Math.random() * TWO_PI,
      isCloud: p.isCloud ?? false,
    });
  };

  if (type === "chrysanthemum") {
    for (let i = 0; i < baseCount; i++) {
      const d = fibSphereDir(i, baseCount, 0.08);
      const isPistil = i < baseCount * 0.22;
      const spd = baseSpeed * (isPistil ? 0.52 : 0.92 + Math.random() * 0.16);
      pushStar({
        vx: d.x * spd,
        vy: d.y * spd,
        vz: d.z * spd,
        color: isPistil ? secondary : primary,
        size: isPistil ? 2.5 : 2.1,
        life: isPistil ? 1.45 + Math.random() * 0.3 : 2.2 + Math.random() * 0.5,
        twinkle: 0.35,
      });
    }
  } else if (type === "kamuro") {
    const goldA = hexToRgb("#FFD27A");
    const goldB = hexToRgb("#FFF1C4");
    const goldC = hexToRgb("#FFBA49");
    for (let i = 0; i < baseCount; i++) {
      const d = fibSphereDir(i, baseCount, 0.14);
      const spd = baseSpeed * (0.48 + Math.random() * 0.62);
      pushStar({
        vx: d.x * spd,
        vy: d.y * spd,
        vz: d.z * spd,
        color: i % 3 === 0 ? goldB : i % 2 === 0 ? goldA : goldC,
        endColor: goldC,
        size: 2.3 + Math.random() * 0.9,
        life: 2.9 + Math.random() * 0.9,
        twinkle: 0.72,
        crackle: crackleIntensity > 0.45 && i % 9 === 0,
      });
    }
  } else if (type === "willow") {
    const willowA = hexToRgb("#FFBA49");
    const willowB = hexToRgb("#FFEAC0");
    for (let i = 0; i < baseCount; i++) {
      const d = fibSphereDir(i, baseCount, 0.12);
      const spd = baseSpeed * (0.75 + Math.random() * 0.3);
      pushStar({
        vx: d.x * spd,
        vy: d.y * spd + 2.2,
        vz: d.z * spd,
        color: i % 2 === 0 ? willowA : willowB,
        size: 2.0,
        life: 3.2 + Math.random() * 0.9,
        twinkle: 0.45,
      });
    }
  } else if (type === "peony") {
    for (let i = 0; i < baseCount; i++) {
      const d = fibSphereDir(i, baseCount, 0.05);
      const spd = baseSpeed * (0.94 + Math.random() * 0.1);
      pushStar({
        vx: d.x * spd,
        vy: d.y * spd,
        vz: d.z * spd,
        color: i % 4 === 0 ? secondary : primary,
        size: 3.0,
        life: 1.55 + Math.random() * 0.35,
        trailLen: Math.max(3, Math.round(trailLen * 0.45)),
        twinkle: 0.18,
      });
    }
  } else if (type === "crossette") {
    for (let i = 0; i < baseCount; i++) {
      const d = fibSphereDir(i, baseCount, 0.07);
      const spd = baseSpeed * (0.85 + Math.random() * 0.2);
      pushStar({
        vx: d.x * spd,
        vy: d.y * spd,
        vz: d.z * spd,
        color: i % 2 === 0 ? primary : secondary,
        size: 3.6,
        life: 1.25 + Math.random() * 0.2,
        splitAt: 0.48,
        splitType: "cross",
        twinkle: 0.2,
      });
    }
  } else if (type === "palm") {
    const arms = isMega ? 10 : 7;
    const gold = hexToRgb("#FFB347");
    for (let a = 0; a < arms; a++) {
      const angle = (a / arms) * TWO_PI + (Math.random() - 0.5) * 0.25;
      const elev = 0.25 + Math.random() * 0.45;
      const dirX = Math.cos(angle) * Math.cos(elev);
      const dirY = Math.sin(elev);
      const dirZ = Math.sin(angle) * Math.cos(elev);
      const starsPerArm = Math.floor(baseCount / arms);
      for (let s = 0; s < starsPerArm; s++) {
        const frac = 0.35 + (s / starsPerArm) * 0.72;
        pushStar({
          vx: dirX * baseSpeed * frac + (Math.random() - 0.5) * 1.4,
          vy: dirY * baseSpeed * frac + (Math.random() - 0.5) * 1.4,
          vz: dirZ * baseSpeed * frac + (Math.random() - 0.5) * 1.4,
          color: s > starsPerArm - 4 ? secondary : gold,
          size: 3.1 - (1 - frac) * 0.9,
          life: 2.3 + Math.random() * 0.5,
          twinkle: 0.4,
        });
      }
    }
  } else if (type === "saturn") {
    const ringCount = Math.floor(baseCount * 0.62);
    const coreCount = baseCount - ringCount;
    const tiltX = (Math.random() - 0.5) * 1.1;
    const tiltZ = (Math.random() - 0.5) * 0.7;
    const cosX = Math.cos(tiltX);
    const sinX = Math.sin(tiltX);
    const cosZ = Math.cos(tiltZ);
    const sinZ = Math.sin(tiltZ);

    for (let i = 0; i < ringCount; i++) {
      const theta = (i / ringCount) * TWO_PI;
      const rx = Math.cos(theta);
      const rz = Math.sin(theta);
      const y1 = -rz * sinX;
      const z1 = rz * cosX;
      const x2 = rx * cosZ - y1 * sinZ;
      const y2 = rx * sinZ + y1 * cosZ;
      const spd = baseSpeed * (1.05 + (Math.random() - 0.5) * 0.06);
      pushStar({
        vx: x2 * spd,
        vy: y2 * spd,
        vz: z1 * spd,
        color: primary,
        size: 2.6,
        life: 2.1 + Math.random() * 0.35,
        twinkle: 0.25,
      });
    }
    for (let i = 0; i < coreCount; i++) {
      const d = fibSphereDir(i, coreCount, 0.08);
      const spd = baseSpeed * 0.48;
      pushStar({
        vx: d.x * spd,
        vy: d.y * spd,
        vz: d.z * spd,
        color: secondary,
        size: 2.6,
        life: 1.8 + Math.random() * 0.3,
      });
    }
  } else if (type === "horsetail") {
    const gold = hexToRgb("#FFCB6B");
    const silver = hexToRgb("#E8EEF5");
    for (let i = 0; i < baseCount; i++) {
      const theta = Math.random() * TWO_PI;
      const spread = 0.2 + Math.random() * 0.85;
      pushStar({
        vx: Math.cos(theta) * baseSpeed * spread * 0.55,
        vy: baseSpeed * (0.45 + Math.random() * 0.55),
        vz: Math.sin(theta) * baseSpeed * spread * 0.55,
        color: i % 4 === 0 ? silver : gold,
        size: 2.2,
        life: 2.9 + Math.random() * 0.8,
        twinkle: 0.65,
      });
    }
  } else if (type === "crackle") {
    const white = hexToRgb("#FFFFFF");
    for (let i = 0; i < baseCount; i++) {
      const d = fibSphereDir(i, baseCount, 0.14);
      const spd = baseSpeed * (0.65 + Math.random() * 0.45);
      pushStar({
        vx: d.x * spd,
        vy: d.y * spd,
        vz: d.z * spd,
        color: i % 2 === 0 ? white : primary,
        size: 2.4,
        life: 1.7 + Math.random() * 0.8,
        twinkle: 0.95,
        crackle: true,
      });
    }
  } else if (type === "ghost") {
    for (let i = 0; i < baseCount; i++) {
      const d = fibSphereDir(i, baseCount, 0.06);
      const spd = baseSpeed * (0.9 + Math.random() * 0.12);
      pushStar({
        vx: d.x * spd,
        vy: d.y * spd,
        vz: d.z * spd,
        color: primary,
        endColor: secondary,
        size: 2.8,
        life: 2.2 + (d.y + 1) * 0.25,
        twinkle: 0.3,
      });
    }
  } else if (type === "auspicious_cloud") {
    const rainbow = [
      hexToRgb("#FF6B8B"),
      hexToRgb("#FFA94D"),
      hexToRgb("#FFE066"),
      hexToRgb("#69DB7C"),
      hexToRgb("#4DABF7"),
      hexToRgb("#9775FA"),
    ];
    const white = hexToRgb("#FFF8F0");
    for (let i = 0; i < baseCount; i++) {
      const band = i % rainbow.length;
      const isFlash = i % 6 === 0;
      const angle = (band / rainbow.length) * TWO_PI + (Math.random() - 0.5) * 0.9;
      const r = (0.3 + Math.random() * 0.85) * baseSpeed;
      pushStar({
        ox: (band - 2.5) * 2.4 * scale,
        oy: Math.sin(band * 1.1) * 1.8 * scale,
        vx: Math.cos(angle) * r * 0.9,
        vy: Math.sin(angle) * r * 0.55 + 2.2,
        vz: (Math.random() - 0.5) * r * 0.6,
        color: isFlash ? white : rainbow[band],
        size: isFlash ? 2.5 : 5.8 + Math.random() * 2.6,
        life: isFlash ? 1.4 + Math.random() * 0.7 : 3.2 + Math.random() * 0.9,
        drag: isFlash ? 0.96 : 0.925,
        gravity: isFlash ? 3.5 : 0.9,
        trailLen: isFlash ? 4 : 3,
        twinkle: isFlash ? 0.92 : 0.12,
        isCloud: !isFlash,
      });
    }
  } else if (type === "gate_of_heaven") {
    const goldA = hexToRgb("#FFD166");
    const goldB = hexToRgb("#FF9F1C");
    const whiteGold = hexToRgb("#FFF8E7");
    const width = 14 * scale;
    const height = 16 * scale;
    const archCount = Math.floor(baseCount * 0.44);
    const curtainCount = baseCount - archCount;

    for (let i = 0; i < archCount; i++) {
      const t = i / archCount;
      let px = 0;
      let py = 0;
      if (t < 0.3) {
        px = -width * 0.5;
        py = -height * 0.4 + (t / 0.3) * height * 0.65;
      } else if (t < 0.7) {
        const a = Math.PI - ((t - 0.3) / 0.4) * Math.PI;
        px = Math.cos(a) * width * 0.5;
        py = height * 0.25 + Math.sin(a) * (width * 0.45);
      } else {
        px = width * 0.5;
        py = height * 0.25 - ((t - 0.7) / 0.3) * height * 0.65;
      }
      pushStar({
        ox: px,
        oy: py,
        vx: (Math.random() - 0.5) * 1.4,
        vy: (Math.random() - 0.5) * 1.1,
        vz: (Math.random() - 0.5) * 1.4,
        color: i % 3 === 0 ? whiteGold : goldA,
        size: 2.8,
        life: 2.8 + Math.random() * 0.6,
        drag: 0.94,
        gravity: 1.7,
        twinkle: 0.5,
      });
    }

    for (let i = 0; i < curtainCount; i++) {
      const u = (Math.random() - 0.5) * width * 0.92;
      const archY = height * 0.25 + Math.sqrt(Math.max(0, 1 - (u / (width * 0.5)) ** 2)) * (width * 0.42);
      pushStar({
        ox: u,
        oy: archY - Math.random() * 2.5,
        vx: (Math.random() - 0.5) * 1.1,
        vy: -2.5 - Math.random() * 5.0,
        vz: (Math.random() - 0.5) * 1.4,
        color: i % 2 === 0 ? goldA : goldB,
        endColor: goldB,
        size: 2.3,
        life: 2.9 + Math.random() * 0.9,
        drag: 0.982,
        gravity: 11.2 * gravityFactor,
        trailLen: Math.max(10, Math.round(16 * trailFactor)),
        twinkle: 0.68,
      });
    }
  } else if (type === "jellyfish") {
    const blueA = hexToRgb("#1E90FF");
    const cyan = hexToRgb("#4CC9F0");
    const mist = hexToRgb("#E0FBFC");
    const domeCount = Math.floor(baseCount * 0.55);
    const tentacleCount = baseCount - domeCount;

    for (let i = 0; i < domeCount; i++) {
      const phi = Math.random() * Math.PI * 0.48;
      const theta = Math.random() * TWO_PI;
      const spd = baseSpeed * (0.75 + Math.random() * 0.22);
      pushStar({
        vx: Math.sin(phi) * Math.cos(theta) * spd,
        vy: Math.cos(phi) * spd * 0.78 + 2.5,
        vz: Math.sin(phi) * Math.sin(theta) * spd,
        color: i % 3 === 0 ? mist : cyan,
        endColor: blueA,
        size: 2.5,
        life: 2.3 + Math.random() * 0.5,
        gravity: 4.8 * gravityFactor,
        twinkle: 0.45,
      });
    }

    const strands = 12;
    for (let i = 0; i < tentacleCount; i++) {
      const s = i % strands;
      const theta = (s / strands) * TWO_PI;
      const ringR = baseSpeed * 0.28;
      pushStar({
        vx: Math.cos(theta) * ringR + (Math.random() - 0.5) * 1.4,
        vy: -1.5 - Math.random() * 7.5,
        vz: Math.sin(theta) * ringR + (Math.random() - 0.5) * 1.4,
        color: i % 2 === 0 ? blueA : cyan,
        endColor: mist,
        size: 2.1,
        life: 2.8 + Math.random() * 0.8,
        gravity: 8.6 * gravityFactor,
        trailLen: Math.max(10, Math.round(16 * trailFactor)),
        twinkle: 0.6,
      });
    }
  } else if (type === "sanshakudama") {
    // 日本正三尺玉: Triple concentric Warimono (Outer Gold Kamuro -> Middle Color-Shift -> Inner Ruby Core)
    const gold = hexToRgb("#FFD27A");
    const outerN = Math.floor(baseCount * 0.48);
    const midN = Math.floor(baseCount * 0.32);
    const innerN = baseCount - outerN - midN;

    for (let i = 0; i < outerN; i++) {
      const d = fibSphereDir(i, outerN, 0.05);
      const spd = baseSpeed * (1.02 + Math.random() * 0.08);
      pushStar({
        vx: d.x * spd,
        vy: d.y * spd,
        vz: d.z * spd,
        color: gold,
        endColor: primary,
        size: 2.4,
        life: 3.0 + Math.random() * 0.6,
        twinkle: 0.6,
      });
    }
    for (let i = 0; i < midN; i++) {
      const d = fibSphereDir(i, midN, 0.05);
      const spd = baseSpeed * 0.66;
      pushStar({
        vx: d.x * spd,
        vy: d.y * spd,
        vz: d.z * spd,
        color: secondary,
        endColor: tertiary,
        size: 2.6,
        life: 2.4 + Math.random() * 0.4,
        twinkle: 0.35,
      });
    }
    for (let i = 0; i < innerN; i++) {
      const d = fibSphereDir(i, innerN, 0.05);
      const spd = baseSpeed * 0.34;
      pushStar({
        vx: d.x * spd,
        vy: d.y * spd,
        vz: d.z * spd,
        color: hexToRgb("#FF2A55"),
        endColor: hexToRgb("#FFF8E7"),
        size: 2.8,
        life: 1.9 + Math.random() * 0.3,
        twinkle: 0.5,
      });
    }
  } else if (type === "senrin") {
    // 日本千轮菊: 18 carrier pods shoot outward, then burst simultaneously into mini colored flowers!
    const podCount = isMega ? 22 : 16;
    const flowerPalette = [
      hexToRgb("#FF4D6D"),
      hexToRgb("#FFD166"),
      hexToRgb("#22E655"),
      hexToRgb("#4CC9F0"),
      hexToRgb("#C77DFF"),
    ];
    for (let i = 0; i < podCount; i++) {
      const d = fibSphereDir(i, podCount, 0.2);
      const spd = baseSpeed * (0.65 + Math.random() * 0.5);
      const col = flowerPalette[i % flowerPalette.length];
      pushStar({
        vx: d.x * spd,
        vy: d.y * spd,
        vz: d.z * spd,
        color: col,
        endColor: hexToRgb("#FFF8E7"),
        size: 3.3,
        life: 0.95 + Math.random() * 0.25,
        splitAt: 0.52,
        splitType: "flower",
        trailLen: 6,
        twinkle: 0.3,
      });
    }
  } else if (type === "nagaoka_phoenix") {
    // 日本长冈凤凰展翅: Majestic symmetrical wide-span golden wings arching across the skyline
    const gold = hexToRgb("#FFD166");
    const amber = hexToRgb("#FF8C42");
    const white = hexToRgb("#FFF8E7");
    for (let i = 0; i < baseCount; i++) {
      const side = i % 2 === 0 ? 1 : -1;
      const u = Math.random(); // 0 = body, 1 = wingtip
      const wingX = side * (2 + u * 26 * scale);
      const wingArc = Math.sin(u * Math.PI) * 14 * scale + u * 6 * scale;
      const featherSpread = (Math.random() - 0.5) * (3.5 + u * 5.0);
      pushStar({
        ox: wingX * 0.22,
        oy: wingArc * 0.15,
        vx: side * (6 + u * baseSpeed * 0.92),
        vy: Math.sin(u * Math.PI) * baseSpeed * 0.55 + featherSpread * 0.6,
        vz: (Math.random() - 0.5) * 6.0,
        color: u > 0.72 ? white : i % 3 === 0 ? amber : gold,
        endColor: amber,
        size: 2.3 + (1 - u) * 0.9,
        life: 2.7 + Math.random() * 0.7,
        trailLen: Math.max(12, Math.round(18 * trailFactor)),
        twinkle: 0.62,
      });
    }
  } else if (type === "farfalle") {
    // 意大利旋风蝴蝶 (Farfalle / Tourbillon): Spinning jet-propelled corkscrew helices in 3D
    const silver = hexToRgb("#F8FAFC");
    for (let i = 0; i < baseCount; i++) {
      const d = fibSphereDir(i, baseCount, 0.15);
      const spd = baseSpeed * (0.65 + Math.random() * 0.45);
      pushStar({
        vx: d.x * spd,
        vy: d.y * spd,
        vz: d.z * spd,
        color: i % 3 === 0 ? silver : i % 2 === 0 ? primary : secondary,
        endColor: silver,
        size: 2.7,
        life: 2.1 + Math.random() * 0.6,
        spin: (i % 2 === 0 ? 1 : -1) * (10 + Math.random() * 8),
        trailLen: Math.max(12, Math.round(18 * trailFactor)),
        twinkle: 0.55,
      });
    }
  } else if (type === "maltese_beraq") {
    // 马耳他连环光环爆: Two orthogonal tilted geometric rings + crisp titanium flash core
    const white = hexToRgb("#FFFFFF");
    const ringN = Math.floor(baseCount * 0.38);
    const coreN = baseCount - ringN * 2;
    for (let rIdx = 0; rIdx < 2; rIdx++) {
      const tilt = rIdx === 0 ? 0.55 : -0.65;
      const col = rIdx === 0 ? primary : secondary;
      for (let i = 0; i < ringN; i++) {
        const theta = (i / ringN) * TWO_PI;
        const rx = Math.cos(theta);
        const ry = Math.sin(theta) * Math.sin(tilt);
        const rz = Math.sin(theta) * Math.cos(tilt);
        const spd = baseSpeed * (rIdx === 0 ? 1.05 : 0.78);
        pushStar({
          vx: rx * spd,
          vy: ry * spd,
          vz: rz * spd,
          color: col,
          endColor: white,
          size: 2.6,
          life: 2.1 + Math.random() * 0.3,
          twinkle: 0.85,
          crackle: i % 5 === 0,
        });
      }
    }
    for (let i = 0; i < coreN; i++) {
      const d = fibSphereDir(i, coreN, 0.2);
      const spd = baseSpeed * (0.25 + Math.random() * 0.4);
      pushStar({
        vx: d.x * spd,
        vy: d.y * spd,
        vz: d.z * spd,
        color: white,
        size: 3.1,
        life: 1.5 + Math.random() * 0.5,
        twinkle: 0.95,
        crackle: true,
      });
    }
  } else if (type === "tree_of_life") {
    // 中国浏阳 · 生命之树: Glowing emerald canopy + golden trunk + cascading golden tassels
    const emeraldA = hexToRgb("#22E655");
    const emeraldB = hexToRgb("#38D39F");
    const gold = hexToRgb("#FFD166");
    const amber = hexToRgb("#FF9F1C");
    const trunkN = Math.floor(baseCount * 0.22);
    const canopyN = Math.floor(baseCount * 0.46);
    const tasselN = baseCount - trunkN - canopyN;

    // Trunk
    for (let i = 0; i < trunkN; i++) {
      const t = i / trunkN;
      pushStar({
        ox: (Math.random() - 0.5) * (2.6 - t * 1.2) * scale,
        oy: (-11 + t * 14) * scale,
        vx: (Math.random() - 0.5) * 1.2,
        vy: (Math.random() - 0.5) * 1.2,
        vz: (Math.random() - 0.5) * 1.2,
        color: i % 2 === 0 ? gold : amber,
        size: 2.6,
        life: 2.9 + Math.random() * 0.4,
        drag: 0.94,
        gravity: 1.2,
      });
    }
    // Lush emerald 3D crown canopy
    for (let i = 0; i < canopyN; i++) {
      const d = fibSphereDir(i, canopyN, 0.22);
      const r = (0.4 + Math.random() * 0.65) * 12 * scale;
      pushStar({
        ox: d.x * r * 1.25,
        oy: 6 * scale + d.y * r * 0.68,
        oz: d.z * r * 0.9,
        vx: d.x * 3.5,
        vy: d.y * 2.2,
        vz: d.z * 3.5,
        color: i % 2 === 0 ? emeraldA : emeraldB,
        endColor: gold,
        size: 2.7,
        life: 3.1 + Math.random() * 0.6,
        drag: 0.94,
        gravity: 1.5,
        twinkle: 0.45,
      });
    }
    // Cascading golden tassel sparks pouring from canopy
    for (let i = 0; i < tasselN; i++) {
      const a = Math.random() * TWO_PI;
      const rad = (3 + Math.random() * 11) * scale;
      pushStar({
        ox: Math.cos(a) * rad,
        oy: 4 * scale + (Math.random() - 0.5) * 3,
        oz: Math.sin(a) * rad * 0.6,
        vx: (Math.random() - 0.5) * 1.2,
        vy: -2.0 - Math.random() * 4.5,
        vz: (Math.random() - 0.5) * 1.2,
        color: gold,
        endColor: amber,
        size: 2.2,
        life: 2.8 + Math.random() * 0.8,
        drag: 0.98,
        gravity: 9.8 * gravityFactor,
        trailLen: Math.max(10, Math.round(16 * trailFactor)),
        twinkle: 0.72,
      });
    }
  } else if (type === "falling_leaves") {
    // 落叶飞鱼: Darting swimming fish comets + slow fluttering multi-color leaves
    const leafColors = [
      hexToRgb("#FF6B6B"),
      hexToRgb("#FFD93D"),
      hexToRgb("#6BCB77"),
      hexToRgb("#4D96FF"),
      hexToRgb("#F472B6"),
    ];
    for (let i = 0; i < baseCount; i++) {
      const isFish = i % 3 === 0;
      const d = fibSphereDir(i, baseCount, 0.25);
      const spd = baseSpeed * (isFish ? 1.05 : 0.62 + Math.random() * 0.35);
      pushStar({
        vx: d.x * spd,
        vy: d.y * spd,
        vz: d.z * spd,
        color: leafColors[i % leafColors.length],
        size: isFish ? 2.5 : 3.2,
        life: isFish ? 1.7 + Math.random() * 0.4 : 3.4 + Math.random() * 0.9,
        drag: isFish ? 0.978 : 0.925,
        gravity: isFish ? 2.2 : 2.6 * gravityFactor,
        spin: isFish ? (i % 2 === 0 ? 7.5 : -7.5) : 0,
        flutter: isFish ? 0 : 7.0 + Math.random() * 4.0,
        trailLen: isFish ? 14 : 6,
        twinkle: isFish ? 0.4 : 0.75,
      });
    }
  }

  return out;
}

/**
 * Katamono 3D Text/Number Pattern Shell (e.g., "2027", "新年快乐", "万事顺遂")
 * Upgraded with dual-layer core + shimmer rendering and responsive portrait scaling.
 */
export function generateTextShellParticles({
  text = "2027",
  origin = { x: 0, y: 20, z: -4 },
  palette = ["#FFD166", "#FF2A2A", "#FFF1C4"],
  burstScale = 1.0,
  widthScale = 1.0,
}) {
  const clean = String(text || "2027").trim().slice(0, 6) || "2027";
  const canvas = document.createElement("canvas");
  const w = 320;
  const h = 112;
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext("2d");
  if (!ctx) return [];

  ctx.clearRect(0, 0, w, h);
  ctx.fillStyle = "#ffffff";
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  const fontSize = clean.length <= 2 ? 78 : clean.length <= 4 ? 64 : 46;
  ctx.font = `800 ${fontSize}px "PingFang SC", "Hiragino Sans GB", "Microsoft YaHei", "Inter", sans-serif`;
  ctx.fillText(clean, w / 2, h / 2 + 2);

  const img = ctx.getImageData(0, 0, w, h).data;
  const colors = palette.map(hexToRgb);
  const brightWhite = hexToRgb("#FFF9E8");
  const goldCore = hexToRgb("#FFE082");
  const step = clean.length <= 4 ? 3 : 2;
  const out = [];
  const baseScale = 0.165 * Math.min(1.45, Math.max(0.85, burstScale)) * widthScale;

  for (let y = 0; y < h; y += step) {
    for (let x = 0; x < w; x += step) {
      const alpha = img[(y * w + x) * 4 + 3];
      if (alpha > 120) {
        const dx = (x - w / 2) * baseScale;
        const dy = (h / 2 - y) * baseScale;
        const isEdge = alpha < 235;
        const col = isEdge ? colors[(x + y) % colors.length] : (Math.random() < 0.45 ? brightWhite : goldCore);
        const targetEnd = colors[(x * 3 + y) % colors.length];
        out.push({
          x: origin.x + dx * 0.12,
          y: origin.y + dy * 0.12,
          z: origin.z,
          vx: dx * 1.18 + (Math.random() - 0.5) * 0.28,
          vy: dy * 1.18 + 1.55 + (Math.random() - 0.5) * 0.28,
          vz: (Math.random() - 0.5) * 0.9,
          color: col,
          endColor: targetEnd,
          size: isEdge ? 2.85 : 3.25,
          life: 4.1 + Math.random() * 0.75,
          drag: 0.902,
          gravity: 0.92,
          trailLen: 5,
          twinkle: isEdge ? 0.62 : 0.36,
          crackle: false,
          splitAt: 0,
          splitType: "cross",
          spin: 0,
          flutter: 0,
          phase: Math.random() * TWO_PI,
          isCloud: false,
        });
      }
    }
  }
  return out;
}
