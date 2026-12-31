/**
 * 13 Pyrotechnic Shell Physics Generators — fireworks.xvis.cc
 * Grounded in verified metallic-salt chemistry & 2026→2027 Liuyang blessing forms.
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
 * Generates an array of 3D spark descriptors for a shell detonation at (ox, oy, oz).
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

  const scale = burstScale * (isMega ? 1.55 : 1.0);
  const baseCount = Math.round(shellDef.particle_count * (isMega ? 1.45 : 1.0));
  const baseSpeed = shellDef.speed * scale;
  const gravity = shellDef.gravity * gravityFactor;
  const drag = shellDef.drag;
  const trailLen = Math.max(2, Math.round(shellDef.trail_length * trailFactor));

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
      size: (p.size || 2.2) * (isMega ? 1.18 : 1.0),
      life: p.life || 1.9 + Math.random() * 0.7,
      drag: p.drag ?? drag,
      gravity: p.gravity ?? gravity,
      trailLen: p.trailLen ?? trailLen,
      twinkle: p.twinkle ?? 0.25,
      crackle: p.crackle ?? false,
      splitAt: p.splitAt ?? 0,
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
        size: isPistil ? 2.4 : 2.1,
        life: isPistil ? 1.4 + Math.random() * 0.3 : 2.1 + Math.random() * 0.5,
        twinkle: 0.35,
      });
    }
  } else if (type === "kamuro") {
    const goldA = hexToRgb("#FFD27A");
    const goldB = hexToRgb("#FFF1C4");
    const goldC = hexToRgb("#FFBA49");
    for (let i = 0; i < baseCount; i++) {
      const d = fibSphereDir(i, baseCount, 0.14);
      const spd = baseSpeed * (0.45 + Math.random() * 0.65);
      pushStar({
        vx: d.x * spd,
        vy: d.y * spd,
        vz: d.z * spd,
        color: i % 3 === 0 ? goldB : i % 2 === 0 ? goldA : goldC,
        endColor: goldC,
        size: 2.3 + Math.random() * 1.0,
        life: 2.8 + Math.random() * 0.9,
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
        life: 3.1 + Math.random() * 0.9,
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
        size: 2.9,
        life: 1.55 + Math.random() * 0.35,
        trailLen: Math.max(2, Math.round(trailLen * 0.5)),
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
        twinkle: 0.2,
      });
    }
  } else if (type === "palm") {
    const arms = isMega ? 10 : 7;
    const gold = hexToRgb("#FFB347");
    const tip = secondary;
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
          color: s > starsPerArm - 4 ? tip : gold,
          size: 3.1 - (1 - frac) * 0.9,
          life: 2.2 + Math.random() * 0.5,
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
      const ry = 0;
      const rz = Math.sin(theta);
      // Rotate ring in 3D
      const y1 = ry * cosX - rz * sinX;
      const z1 = ry * sinX + rz * cosX;
      const x2 = rx * cosZ - y1 * sinZ;
      const y2 = rx * sinZ + y1 * cosZ;
      const spd = baseSpeed * (1.05 + (Math.random() - 0.5) * 0.06);
      pushStar({
        vx: x2 * spd,
        vy: y2 * spd,
        vz: z1 * spd,
        color: primary,
        size: 2.5,
        life: 2.0 + Math.random() * 0.35,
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
        life: 1.7 + Math.random() * 0.3,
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
    const shiftTo = secondary;
    for (let i = 0; i < baseCount; i++) {
      const d = fibSphereDir(i, baseCount, 0.06);
      const spd = baseSpeed * (0.9 + Math.random() * 0.12);
      pushStar({
        vx: d.x * spd,
        vy: d.y * spd,
        vz: d.z * spd,
        color: primary,
        endColor: shiftTo,
        size: 2.7,
        life: 2.2 + (d.y + 1) * 0.25,
        twinkle: 0.3,
      });
    }
  } else if (type === "auspicious_cloud") {
    // 浏阳七彩祥云: billowing rainbow cloud clusters + white flash stars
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
        size: isFlash ? 2.5 : 5.6 + Math.random() * 2.6,
        life: isFlash ? 1.4 + Math.random() * 0.7 : 3.2 + Math.random() * 0.9,
        drag: isFlash ? 0.96 : 0.925,
        gravity: isFlash ? 3.5 : 0.9,
        trailLen: isFlash ? 4 : 6,
        twinkle: isFlash ? 0.92 : 0.12,
        isCloud: !isFlash,
      });
    }
  } else if (type === "gate_of_heaven") {
    // 浏阳天空之门: glowing 3D golden portal arch + dense downward spark curtain
    const goldA = hexToRgb("#FFD166");
    const goldB = hexToRgb("#FF9F1C");
    const whiteGold = hexToRgb("#FFF8E7");
    const width = 14 * scale;
    const height = 16 * scale;
    const archCount = Math.floor(baseCount * 0.45);
    const curtainCount = baseCount - archCount;

    // 1. Portal perimeter (left pillar + top arch + right pillar)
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
        vx: (Math.random() - 0.5) * 1.6,
        vy: (Math.random() - 0.5) * 1.2,
        vz: (Math.random() - 0.5) * 1.6,
        color: i % 3 === 0 ? whiteGold : goldA,
        size: 2.8,
        life: 2.7 + Math.random() * 0.6,
        drag: 0.94,
        gravity: 1.8,
        twinkle: 0.5,
      });
    }

    // 2. Sheer golden waterfall curtain pouring down from arch
    for (let i = 0; i < curtainCount; i++) {
      const u = (Math.random() - 0.5) * width * 0.92;
      const archY = height * 0.25 + Math.sqrt(Math.max(0, 1 - (u / (width * 0.5)) ** 2)) * (width * 0.42);
      pushStar({
        ox: u,
        oy: archY - Math.random() * 2.5,
        vx: (Math.random() - 0.5) * 1.2,
        vy: -2.5 - Math.random() * 5.0,
        vz: (Math.random() - 0.5) * 1.5,
        color: i % 2 === 0 ? goldA : goldB,
        endColor: goldB,
        size: 2.3,
        life: 2.8 + Math.random() * 0.9,
        drag: 0.982,
        gravity: 11.2 * gravityFactor,
        trailLen: Math.max(8, Math.round(14 * trailFactor)),
        twinkle: 0.68,
      });
    }
  } else if (type === "jellyfish") {
    // 蓝眼泪水母: Copper-blue glowing dome cap + hanging tentacles
    const blueA = hexToRgb("#1E90FF");
    const cyan = hexToRgb("#4CC9F0");
    const mist = hexToRgb("#E0FBFC");
    const domeCount = Math.floor(baseCount * 0.55);
    const tentacleCount = baseCount - domeCount;

    for (let i = 0; i < domeCount; i++) {
      const u = Math.random();
      const phi = u * Math.PI * 0.48; // Upper hemisphere dome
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
        trailLen: Math.max(8, Math.round(14 * trailFactor)),
        twinkle: 0.6,
      });
    }
  }

  return out;
}

/**
 * Katamono 3D Text/Number Pattern Shell (e.g., "2027", "福", "平安")
 * Renders text to an offscreen canvas and maps lit pixels into 3D glowing stars.
 */
export function generateTextShellParticles({
  text = "2027",
  origin = { x: 0, y: 20, z: -4 },
  palette = ["#FFD166", "#FF2A2A", "#FFF1C4"],
  burstScale = 1.0,
}) {
  const clean = String(text || "2027").trim().slice(0, 6) || "2027";
  const canvas = document.createElement("canvas");
  const w = 220;
  const h = 84;
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext("2d");
  if (!ctx) return [];

  ctx.clearRect(0, 0, w, h);
  ctx.fillStyle = "#ffffff";
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  const fontSize = clean.length <= 2 ? 58 : clean.length <= 4 ? 48 : 34;
  ctx.font = `700 ${fontSize}px "PingFang SC", "Inter", sans-serif`;
  ctx.fillText(clean, w / 2, h / 2 + 2);

  const img = ctx.getImageData(0, 0, w, h).data;
  const colors = palette.map(hexToRgb);
  const step = clean.length <= 4 ? 3 : 2;
  const out = [];
  const scaleX = 0.24 * burstScale;
  const scaleY = 0.24 * burstScale;

  for (let y = 0; y < h; y += step) {
    for (let x = 0; x < w; x += step) {
      const alpha = img[(y * w + x) * 4 + 3];
      if (alpha > 130) {
        const dx = (x - w / 2) * scaleX;
        const dy = (h / 2 - y) * scaleY;
        const col = colors[(x + y) % colors.length];
        out.push({
          x: origin.x + dx * 0.15,
          y: origin.y + dy * 0.15,
          z: origin.z,
          vx: dx * 1.15 + (Math.random() - 0.5) * 0.45,
          vy: dy * 1.15 + 1.6 + (Math.random() - 0.5) * 0.45,
          vz: (Math.random() - 0.5) * 1.4,
          color: col,
          endColor: hexToRgb("#FFF8E7"),
          size: 2.55,
          life: 2.6 + Math.random() * 0.45,
          drag: 0.915,
          gravity: 1.65,
          trailLen: 4,
          twinkle: 0.55,
          crackle: false,
          splitAt: 0,
          isCloud: false,
        });
      }
    }
  }
  return out;
}
