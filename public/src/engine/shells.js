/**
 * World pyrotechnic shell designs. Each design emits star descriptors once; because flight is
 * closed-form, multi-break shells simply schedule child stars at the parent's future position.
 * Distances are world units (1 unit ≈ 3 m); a star's travel ≈ speed / drag.
 */
import { FX } from "./pyro.js";

const TAU = Math.PI * 2;
const rnd = (a = 1, b = 0) => b + Math.random() * (a - b);
const jitter = (a) => (Math.random() - 0.5) * 2 * a;
const pick = (list) => list[Math.floor(Math.random() * list.length)];

const cache = new Map();
/** sRGB hex → linear HDR triple, saturation-boosted the way burning metal salts look. */
export function hdr(hex, gain = 1) {
  const key = hex + gain;
  if (!cache.has(key)) {
    const n = parseInt(hex.slice(1), 16);
    const c = [n >> 16, (n >> 8) & 255, n & 255].map((v) => (v / 255) ** 2.2);
    const l = (c[0] + c[1] + c[2]) / 3;
    const boost = 1.5 / Math.max(0.35, Math.max(...c));
    cache.set(key, c.map((v) => Math.max(0.012, l + (v - l) * 1.18) * boost * gain));
  }
  return cache.get(key);
}

const GOLD = "#FFB84D", SILVER = "#E6F0FF", AMBER = "#FF8A1F", WARM = "#FFE2A8";

/** Position of a star t seconds after its birth (mirrors the shader). */
export function flight(s, t) {
  const e = (1 - Math.exp(-s.k * t)) / s.k, vy = -s.g / s.k;
  return { x: s.x + s.vx * e, y: s.y + vy * t + (s.vy - vy) * e, z: s.z + s.vz * e };
}

function sphere(n, fn, noise = 0.11) {
  const spin = Math.random() * TAU;
  for (let i = 0; i < n; i++) {
    const y = 1 - (2 * (i + 0.5)) / n, r = Math.sqrt(1 - y * y), a = i * 2.399963 + spin;
    fn(Math.cos(a) * r + jitter(noise), y + jitter(noise), Math.sin(a) * r + jitter(noise), i);
  }
}

function ring(n, tiltX, tiltZ, fn) {
  const cx = Math.cos(tiltX), sx = Math.sin(tiltX), cz = Math.cos(tiltZ), sz = Math.sin(tiltZ);
  for (let i = 0; i < n; i++) {
    const a = ((i + jitter(0.45)) / n) * TAU, q = rnd(1.05, 0.95), x = Math.cos(a) * q, z = Math.sin(a) * q, y1 = -z * sx, z1 = z * cx;
    fn(x * cz - y1 * sz, x * sz + y1 * cz, z1, i);
  }
}

/** b: {emit, x, y, z, t, R, n(count), pal[hex], trail, grav, crackle, boom(sound cue), facing} */
const DESIGNS = {
  chrysanthemum(b) {
    const [outer, inner = outer, tip = inner] = b.pal;
    sphere(b.n(230), (x, y, z) => b.star(x, y, z, b.R * rnd(1.03, 0.95), 2.1, {
      life: rnd(2.7, 2.2), g: 2.2, colA: hdr(outer), colB: hdr(tip), change: 0.62, streak: 0.75, size: 1.05, gold: 0.25,
    }));
    sphere(b.n(80), (x, y, z) => b.star(x, y, z, b.R * 0.45, 2.3, { life: rnd(2, 1.6), g: 1.8, colA: hdr(inner), streak: 0.3, size: 1.0 }));
  },
  peony(b) {
    const [a, c = a, d = c] = b.pal;
    sphere(b.n(260), (x, y, z) => b.star(x, y, z, b.R * rnd(1.02, 0.97), 2.4, {
      life: rnd(2.1, 1.8), g: 2, colA: hdr(a, 1.2), colB: hdr(c, 1.2), change: 0.5, streak: 0.13, size: 1.35,
    }), 0.04);
    sphere(b.n(90), (x, y, z) => b.star(x, y, z, b.R * 0.5, 2.4, { life: 1.7, g: 1.8, colA: hdr(d, 1.2), streak: 0.1, size: 1.2 }));
  },
  kamuro(b) {
    sphere(b.n(300), (x, y, z, i) => b.star(x, y, z, b.R * 1.12 * rnd(1.04, 0.86), 1.7, {
      life: rnd(4.6, 3.6), g: 4.4, colA: hdr(WARM), colB: hdr(AMBER), change: 0.7, gold: 0.95, streak: 1.25,
      size: 1, ember: 0.75, emberLife: i % 2 ? 1.9 : 0, fx: FX.GLITTER,
    }), 0.1);
  },
  willow(b) {
    sphere(b.n(190), (x, y, z) => b.star(x, y * 0.8 + 0.28, z, b.R * rnd(1.05, 0.85), 1.45, {
      life: rnd(5.4, 4.3), g: 5, colA: hdr(GOLD), colB: hdr(AMBER, 0.7), change: 0.55, gold: 0.98, streak: 2.2,
      size: 0.95, ember: 0.7, emberLife: 2.2,
    }), 0.12);
  },
  crossette(b) {
    sphere(b.n(26), (x, y, z, i) => {
      const col = hdr(b.pal[i % b.pal.length], 1.2), at = 0.95 + jitter(0.05);
      const s = b.star(x, y, z, b.R * 0.95, 1.5, { life: at, g: 1.8, colA: hdr(WARM), streak: 0.5, gold: 0.7, size: 1.5 });
      const p = flight(s, at), a0 = Math.random() * TAU;
      for (let q = 0; q < 4; q++) {
        const a = a0 + (q * TAU) / 4;
        b.starAt(p, b.t + at, Math.cos(a) * 0.9, Math.sin(a) * 0.9, jitter(0.5), b.R * 0.42, 2.2, {
          life: rnd(1.8, 1.4), g: 2, colA: col, streak: 0.8, size: 1.3,
        });
      }
    });
    b.cue("pops", 0.95, 0.8);
  },
  palm(b) {
    const arms = Math.round(9 + b.R / 7);
    for (let i = 0; i < arms; i++) {
      const a = (i / arms) * TAU + jitter(0.15), up = rnd(0.95, 0.25);
      for (let j = 0; j < 7; j++) {
        b.star(Math.cos(a) + jitter(0.03), up + jitter(0.03), Math.sin(a) + jitter(0.03), b.R * (0.86 + j * 0.05), 1.55, {
          life: rnd(3.6, 3.1), g: 5.4, colA: hdr(WARM, 1.3), colB: hdr(GOLD), change: 0.5, gold: 0.92, streak: 1.3,
          size: 1.7, ember: 0.75, emberLife: 1.2, fx: FX.GLITTER,
        });
      }
    }
    sphere(b.n(46), (x, y, z) => b.star(x, y, z, b.R * 0.35, 2.6, { life: 1.5, g: 2, colA: hdr(b.pal[2] || "#22E655", 1.3), streak: 0.15, size: 1.3 }));
  },
  saturn(b) {
    const [r, core = r, r2 = core] = b.pal, tx = jitter(0.5) + 0.35, tz = jitter(0.6);
    ring(b.n(96), tx, tz, (x, y, z) => b.star(x, y, z, b.R * 1.25, 2.1, { life: rnd(2.5, 2.3), g: 1.5, colA: hdr(r, 1.4), streak: 0.3, size: 1.35 }));
    ring(b.n(80), tx, tz, (x, y, z) => b.star(x, y, z, b.R * 1.08, 2.1, { life: rnd(2.4, 2.2), g: 1.5, colA: hdr(r2, 1.2), streak: 0.2, size: 1.1 }));
    sphere(b.n(150), (x, y, z) => b.star(x, y, z, b.R * 0.66, 2.3, { life: rnd(2.4, 2), g: 1.5, colA: hdr(core, 1.1), streak: 0.35, size: 1.1 }), 0.03);
  },
  horsetail(b) {
    for (let i = 0, n = b.n(170); i < n; i++) {
      const a = Math.random() * TAU, r = rnd(0.55, 0.08);
      b.star(Math.cos(a) * r, rnd(0.95, 0.55), Math.sin(a) * r, b.R * 0.95, 1.25, {
        life: rnd(5, 4), g: 7.4, colA: hdr(i % 5 ? GOLD : SILVER), colB: hdr(AMBER, 0.6), change: 0.6, gold: i % 5 ? 0.97 : 0.3,
        streak: 1.7, size: 0.85, ember: 0.45, emberLife: 1.4,
      });
    }
  },
  crackle(b) {
    sphere(b.n(210), (x, y, z) => b.star(x, y, z, b.R * rnd(1.05, 0.7), 2, {
      life: rnd(3.8, 3), g: 2.6, colA: hdr(GOLD), change: rnd(0.5, 0.36), fx: FX.CRACKLE, gold: 0.7, streak: 0.55, size: 1.3,
    }), 0.12);
    b.cue("crackle", 1.25, 1);
  },
  ghost(b) { // colour front sweeps across the ball (時差式)
    const dir = pick([[1, 0, 0], [0, 1, 0], [0.7, 0.7, 0]]);
    for (let layer = 0; layer < 3; layer++) {
      const col = b.pal[layer % b.pal.length];
      sphere(b.n(125), (x, y, z) => {
        const d = (x * dir[0] + y * dir[1] + z * dir[2] + 1) / 2;
        b.star(x, y, z, b.R, 2.6, {
          life: 1.4 + layer * 0.75 + d * 0.55, g: 1.1, colA: hdr(col, 1.35), change: 0.06 + (layer * 0.62 + d * 0.5) / (1.4 + layer * 0.75 + d * 0.55),
          fx: layer ? FX.GHOST : FX.NONE, streak: 0.1, size: 1.35,
        });
      }, 0.02);
    }
  },
  auspicious_cloud(b) { // 七彩祥云: overlapping dye bursts; fine sparks hang in lit, tinted smoke and sift down
    const pal = ["#FF4F7E", "#FF8A3A", "#FFD94A", "#56E07C", "#3FA2FF", "#9468FF"];
    for (let i = 0; i < 11; i++) {
      const u = i / 10, hue = u * 5, near = Math.min(5, Math.floor(hue)), t = Math.abs(u - 0.5) * 0.5 + rnd(0.12);
      const c = b.at((u - 0.5) * b.R * 2.1, Math.sin(u * 7) * b.R * 0.16 + jitter(b.R * 0.07), jitter(b.R * 0.2));
      sphere(b.n(58), (x, y, z) => {
        const hex = pal[Math.min(5, near + (Math.random() < hue - near ? 1 : 0))], reach = b.R * 0.46 * Math.cbrt(rnd(1, 0.03));
        b.starAt(c, b.t + t, x, y * 0.72 + 0.1, z, reach, 2.5, {
          life: rnd(4.8, 2.4), g: rnd(2.4, 0.8), colA: hdr(hex, 0.8), streak: rnd(0.9, 0.35), size: rnd(0.75, 0.45), fx: Math.random() < 0.3 ? FX.STROBE : FX.NONE,
          ember: 0.3, emberLife: Math.random() < 0.3 ? 1.8 : 0,
        });
      }, 0.3);
      b.smoke(c, b.R * 0.62, 0.42, t, hdr(pal[Math.min(5, Math.round(hue))], 0.11));
    }
  },
  gate_of_heaven(b) { // 天空之门: gerbs on an airborne arch pour a gold spark curtain for several seconds
    const w = b.R * 0.95, h = b.R * 1.05, burn = 3.4, gust = jitter(0.05);
    for (let i = 0, n = b.n(760); i < n; i++) {
      const u = Math.random(), a = Math.PI * u, lag = Math.abs(u - 0.5) * 0.8;
      const p = b.at(Math.cos(a) * w + jitter(0.35), Math.sin(a) * h - h * 0.25 + jitter(0.35), jitter(0.7));
      b.starAt(p, b.t + lag + rnd(burn), Math.cos(a) * rnd(0.1) + jitter(0.07) + gust, rnd(0.1, -0.04), jitter(0.09), b.R, 0.75, {
        life: rnd(3.2, 1.5), g: rnd(15, 9), colA: hdr(Math.random() < 0.2 ? SILVER : WARM, 0.9), colB: hdr(AMBER), change: 0.5, gold: 0.92,
        streak: rnd(0.6, 0.25), size: rnd(0.8, 0.4), ember: 0.4, emberLife: i % 4 ? 0 : 0.9, fx: FX.GLITTER,
      });
    }
    for (let i = 0; i < 7; i++) {
      const a = Math.PI * (i / 6);
      b.smoke(b.at(Math.cos(a) * w, Math.sin(a) * h - h * 0.3, 0), b.R * 0.4, 0.26, 0.5 + rnd(1.4), hdr(GOLD, 0.05));
    }
    b.cue("crackle", 0.15, 0.45);
  },
  jellyfish(b) {
    const blue = ["#1E7BFF", "#35C8FF", "#C9F6FF"];
    sphere(b.n(260), (x, y, z) => { if (y > -0.05) b.star(x, y * 0.82, z, b.R * 0.95, 2.6, {
      life: rnd(3.6, 3.1), g: 0.7, colA: hdr(blue[1], 1.3), colB: hdr(blue[0], 1.5), change: 0.45, streak: 0.18, size: 1.3,
    }); }, 0.03);
    for (let i = 0; i < 26; i++) {
      const a = (i / 26) * TAU, r = rnd(0.85, 0.25);
      b.star(Math.cos(a) * r, -0.12, Math.sin(a) * r, b.R * 0.8, 1.9, {
        life: rnd(4.8, 4), g: 5.6, colA: hdr(blue[1]), colB: hdr(blue[2]), change: 0.7, streak: 1.7, size: 0.85, swirl: -1.1, ember: 0.25, emberLife: 1.2,
      });
    }
    for (let i = 0; i < 46; i++) b.star(jitter(1), rnd(0.6), jitter(1), b.R * 0.6, 2.4, { life: 4, g: 0.8, colA: hdr(blue[2]), fx: FX.STROBE, size: 1.1 });
  },
  sanshakudama(b) { // triple-petal giant with a kamuro finish
    const [g, c1 = "#22E655", c2 = "#FF2A55", c3 = "#4CC9F0"] = b.pal;
    sphere(b.n(300), (x, y, z, i) => b.star(x, y, z, b.R * 1.28 * rnd(1.02, 0.96), 1.75, {
      life: rnd(4.6, 4), g: 3.6, colA: hdr(c2, 1.2), colB: hdr(g), change: 0.34, gold: 0.75, streak: 1.05, size: 1.15,
      ember: 0.45, emberLife: i % 3 ? 0 : 1.3, fx: FX.GLITTER,
    }), 0.05);
    [[c1, 0.82, 140], [c3, 0.52, 80], [WARM, 0.26, 36]].forEach(([c, r, n]) =>
      sphere(b.n(n), (x, y, z) => b.star(x, y, z, b.R * r, 2, { life: rnd(2.7, 2.4), g: 1.8, colA: hdr(c, 1.3), streak: 0.28, size: 1.25 }), 0.03));
  },
  yaeshin(b) { // 四重芯: four concentric cores, each changing colour once
    const pal = ["#FF3355", "#FFD34D", "#2FE36B", "#3A8BFF", "#C46BFF"];
    pal.forEach((c, i) => sphere(b.n(220 - i * 44), (x, y, z) => b.star(x, y, z, b.R * (1.15 - i * 0.23), 2.15, {
      life: 2.8 - i * 0.16, g: 1.7, colA: hdr(c, 1.25), colB: hdr(pal[(i + 1) % 5], 1.25), change: 0.6, streak: i ? 0.16 : 0.7, size: i ? 1.15 : 1.05,
    }), 0.06));
  },
  senrin(b) { // thousand-flower: a silent carrier, then dozens of small blossoms
    sphere(Math.round(18 + b.R * 0.9), (x, y, z, i) => {
      const at = rnd(1.35, 0.85), s = b.star(x, y, z, b.R * 1.05 * Math.cbrt(rnd(1, 0.15)), 2, { life: at, g: 1.4, colA: hdr(GOLD, 0.35), size: 0.6 });
      const p = flight(s, at), col = hdr(b.pal[i % b.pal.length], 1.3);
      sphere(b.n(24), (u, v, w) => b.starAt(p, b.t + at, u, v, w, b.R * 0.27, 3, { life: rnd(1.6, 1.2), g: 1.6, colA: col, streak: 0.22, size: 0.95 }));
      b.flash(p, col, 0.35, at);
    }, 0.12);
    b.cue("pops", 0.95, 1);
  },
  nagaoka_phoenix(b) {
    for (const side of [-1, 1]) for (let f = 0; f < 15; f++) {
      const u = f / 14, a = 0.12 + u * 1.15, len = b.R * (1.75 - u * 0.75);
      for (let j = 0; j < b.n(9); j++) b.star(side * Math.cos(a) + jitter(0.02), Math.sin(a) + jitter(0.02), jitter(0.12), len * (0.62 + j * 0.055), 1.7, {
        t: u * 0.28, life: rnd(4.2, 3.4), g: 3.9, colA: hdr(u < 0.35 ? "#FF7A2A" : WARM), colB: hdr(AMBER), change: 0.6, gold: 0.88,
        streak: 1.4, size: 1.05, ember: 0.45, emberLife: j % 2 ? 1.3 : 0, fx: FX.GLITTER,
      });
    }
    for (let i = 0; i < 30; i++) b.star(jitter(0.16), -rnd(1, 0.45), jitter(0.1), b.R * 1.2, 1.6, { t: 0.2, life: 3.8, g: 2.4, colA: hdr("#FF4A2A"), colB: hdr(GOLD), change: 0.4, gold: 0.6, streak: 1.2, size: 1, swirl: -0.7 });
    for (let i = 0; i < 26; i++) b.star(jitter(0.12), rnd(1.05, 0.75), jitter(0.1), b.R * 0.8, 2.3, { life: 3, g: 1, colA: hdr(WARM, 1.4), streak: 0.25, size: 1.35 });
  },
  farfalle(b) {
    sphere(Math.round(16 + b.R * 0.4), (x, y, z, i) => b.star(x, y, z, b.R * rnd(1.05, 0.7), 1.3, {
      life: rnd(3.5, 2.8), g: 1.8, colA: hdr(i % 3 ? SILVER : b.pal[i % b.pal.length], 1.3), streak: 0.62, size: 1.35, swirl: rnd(2.4, 1.5), ember: 0.8, emberLife: 0.75,
    }), 0.2);
    b.cue("whirl", 0.1, 0.7);
  },
  maltese_beraq(b) {
    const reports = 5;
    for (let i = 0; i < reports; i++) {
      const t = i * 0.42, c = b.pal[i % b.pal.length], ty = i * 0.55 + 0.25;
      ring(b.n(62), ty, i * 0.7 - 1.2, (x, y, z) => b.star(x, y, z, b.R * (0.72 + i * 0.12), 2.3, { t, life: rnd(2.2, 1.9), g: 1.2, colA: hdr(c, 1.45), streak: 0.28, size: 1.3 }));
      sphere(b.n(26), (x, y, z) => b.star(x, y, z, b.R * 0.3, 3, { t, life: 0.9, g: 1, colA: hdr("#FFFFFF", 1.6), streak: 0.1, size: 1.2 }));
      if (i) { b.flash(b.at(0, 0, 0), hdr(c), 0.9, t); b.cue("report", t, 0.85); }
    }
  },
  tree_of_life(b) {
    for (let i = 0; i < 70; i++) {
      const u = i / 70, p = b.at(Math.sin(u * 5) * 0.8, -b.R * (1.25 - u * 1.25), jitter(0.8));
      b.starAt(p, b.t + u * 0.5, jitter(0.05), 0.08, jitter(0.05), b.R, 2, { life: rnd(4.4, 3.8), g: 0.5, colA: hdr(GOLD), gold: 0.9, streak: 0.3, size: 1.2, ember: 0.4, emberLife: 1 });
    }
    for (let i = 0; i < 11; i++) {
      const a = Math.PI * (0.02 + (i / 10) * 0.96), leaf = hdr(i % 3 ? "#2BEA62" : "#A6F24A", 1.15);
      for (let j = 0; j < 6; j++) {
        const s = b.star(Math.cos(a) + jitter(0.12), Math.sin(a) * 0.8 + jitter(0.1), jitter(0.55), b.R * (0.5 + j * 0.12), 2, { t: 0.45, life: 1.05, g: 1, colA: hdr(GOLD), gold: 0.9, streak: 0.95, size: 1 });
        const p = flight(s, 1.05);
        sphere(b.n(15), (x, y, z, q) => b.starAt(p, b.t + 1.5, x, y, z, b.R * 0.22, 2.6, {
          life: rnd(3.4, 2.4), g: q % 4 ? 0.7 : 3, colA: q % 4 ? leaf : hdr(GOLD), streak: q % 4 ? 0.12 : 0.9, gold: q % 4 ? 0 : 0.9, size: 1.1,
        }));
      }
    }
    b.cue("pops", 1.5, 0.6);
  },
  falling_leaves(b) {
    sphere(b.n(74), (x, y, z, i) => b.star(x, y, z, b.R * rnd(1.05, 0.5), 2.2, {
      life: rnd(6.5, 5), g: 5.2, colA: hdr(b.pal[i % b.pal.length], 1.25), streak: 0.42, size: 1.5, swirl: -rnd(2.6, 1.4),
    }), 0.2);
  },
  strobe(b) { // 满天星
    sphere(b.n(230), (x, y, z) => b.star(x, y, z, b.R * 1.1 * Math.cbrt(rnd(1, 0.1)), 2.2, {
      life: rnd(5.4, 3.6), g: 2.4, colA: hdr("#F4F8FF", 1.1), fx: FX.STROBE, size: 1.3,
    }), 0.1);
    b.cue("crackle", 1.1, 0.35);
  },
  time_rain(b) { // 时雨柳: golden rain that ends in crackling silver
    sphere(b.n(180), (x, y, z) => b.star(x, y * 0.8 + 0.2, z, b.R * rnd(1.08, 0.8), 1.55, {
      life: rnd(5.2, 4.2), g: 4.6, colA: hdr(GOLD), change: rnd(0.72, 0.56), fx: FX.CRACKLE, gold: 0.95, streak: 1.4, size: 1.1, ember: 0.35, emberLife: 1.1,
    }), 0.1);
    b.cue("crackle", 2.6, 0.9);
  },
  golden_coins(b) { // 爆金币: golden willow plus golden blossom, coins raining down
    DESIGNS.willow({ ...b, n: (v) => Math.round(b.n(v) * 0.7) });
    sphere(b.n(150), (x, y, z) => b.star(x, y, z, b.R * 0.95 * Math.cbrt(rnd(1, 0.2)), 2, {
      t: 0.12, life: rnd(4.6, 3.2), g: 3.4, colA: hdr("#FFC93A", 1.5), fx: FX.STROBE, size: 1.9,
    }), 0.1);
    b.cue("crackle", 1, 0.8);
  },
  blue_meteor(b) { // 蓝色流星雨
    for (let i = 0, n = b.n(46); i < n; i++) {
      const p = b.at(jitter(b.R * 1.5), b.R * rnd(0.9, 0.1), jitter(b.R * 0.4));
      b.starAt(p, b.t + rnd(1.7), 0.36 + jitter(0.12), -0.6 + jitter(0.14), jitter(0.1), b.R * rnd(1.7, 1.1), 1.1, {
        life: rnd(2.5, 1.7), g: 1.6, colA: hdr("#8FE3FF", 1.4), colB: hdr("#1F6BFF", 1.6), change: 0.35, streak: 1.05, size: 1.4, ember: 0.4, emberLife: 1, fx: FX.GLITTER,
      });
    }
    b.cue("whirl", 0.2, 0.4);
  },
  heart(b) {
    const col = hdr("#FF2F62", 1.5), n = b.n(120), yaw = b.facing;
    for (const [scale, gain] of [[1, 1], [0.62, 0]]) for (let i = 0; i < n * scale; i++) {
      const a = ((i + jitter(0.4)) / (n * scale)) * TAU, hx = 16 * Math.sin(a) ** 3 / 16, hy = (13 * Math.cos(a) - 5 * Math.cos(2 * a) - 2 * Math.cos(3 * a) - Math.cos(4 * a)) / 16;
      b.star(hx * Math.cos(yaw), hy, -hx * Math.sin(yaw) + jitter(0.04), b.R * scale * rnd(1.04, 0.96), 2.6, { life: rnd(3.5, 2.6), g: rnd(1.4, 0.8), colA: gain ? col : hdr("#FFC1D0", 1.2), streak: 0.42, size: rnd(1.3, 0.85) });
    }
  },
  comet_fan(b) { // 孔雀开屏: ground comets opening like a peacock tail
    const base = { x: b.x, y: 1, z: b.z }, n = 17, h = b.y;
    for (let i = 0; i < n; i++) {
      const u = i / (n - 1) - 0.5, a = u * 1.75, t = b.t + Math.abs(u) * 0.55, col = hdr(b.pal[i % b.pal.length], 1.3), life = 1.9;
      const s = b.starAt(base, t, Math.sin(a), Math.cos(a), jitter(0.05), h * 1.45, 1, { life, g: 5.2, colA: hdr(WARM, 1.2), colB: col, change: 0.5, gold: 0.75, streak: 0.95, size: 1.9, ember: 0.7, emberLife: 1.1 });
      const p = flight(s, life);
      sphere(b.n(26), (x, y, z) => b.starAt(p, t + life, x, y, z, b.R * 0.34, 2.7, { life: rnd(1.9, 1.4), g: 1.8, colA: col, streak: 0.22, size: 1.05 }));
      b.flash(p, col, 0.3, t - b.t + life);
    }
    b.cue("pops", 1.9, 1);
  },
  niagara(b) { // waterfall curtain
    const n = b.n(210), w = b.R * 2.3, top = Math.max(16, b.y - b.R * 0.35);
    for (let i = 0; i < n; i++) {
      const p = { x: b.x + (Math.random() - 0.5) * w, y: top + jitter(0.3), z: b.z + jitter(0.6) };
      b.starAt(p, b.t + rnd(3.2), jitter(0.05), -0.05, jitter(0.06), b.R, 0.9, {
        life: rnd(3.2, 2.1), g: rnd(12, 8), colA: hdr(SILVER, 1.2), colB: hdr(GOLD), change: 0.55, gold: 0.55, streak: 1, size: 1, ember: 0.5, emberLife: 1, fx: FX.GLITTER,
      });
    }
    b.cue("crackle", 0.2, 0.7);
  },
};

export const DESIGN_IDS = Object.keys(DESIGNS);
/** Ground-fired effects start at the water, so they skip the rising shell. */
export const GROUND = new Set(["comet_fan", "niagara"]);

/**
 * Build one burst. `sink` = {star, smoke, flash, cue}. Returns the number of stars emitted.
 */
export function detonate(id, sink, o) {
  let count = 0;
  const b = {
    ...o,
    n: (v) => Math.max(4, Math.round(v * o.density)),
    at: (dx, dy, dz) => ({ x: o.x + dx * Math.cos(o.facing) + dz * Math.sin(o.facing), y: o.y + dy, z: o.z + dz * Math.cos(o.facing) - dx * Math.sin(o.facing) }),
    /** Star thrown from the shell centre so it would coast `reach` units before stalling. */
    star: (dx, dy, dz, reach, k, p) => b.starAt(o, o.t + (p.t || 0), dx, dy, dz, reach, k, p),
    starAt(c, t, dx, dy, dz, reach, k, p) {
      const v = reach * k, s = {
        ...p, x: c.x, y: c.y, z: c.z, t, vx: dx * v, vy: dy * v, vz: dz * v, k,
        g: p.g * o.grav, life: p.life * (0.85 + o.trail * 0.15), streak: (p.streak || 0) * o.trail,
        emberLife: (p.emberLife || 0) * o.trail, colB: p.colB || p.colA, size: p.size * o.starSize,
      };
      if (s.fx === FX.CRACKLE && Math.random() > o.crackle * 1.6) s.fx = FX.NONE;
      sink.star(s);
      count++;
      return s;
    },
    flash: (p, col, power, delay = 0) => sink.flash(p, col, power, o.t + delay),
    smoke: (p, size, density, delay = 0, tint) => sink.smoke(p, size, density, o.t + delay, tint),
    cue: (kind, delay, gain) => sink.cue(kind, o, o.t + delay, gain),
    sub: (sid, dx, dy, delay, scale, pal) => { count += detonate(sid, sink, { ...o, ...b.at(dx, dy, 0), t: o.t + delay, R: o.R * scale, density: o.density * 0.6, pal }); },
  };
  (DESIGNS[id] || DESIGNS.chrysanthemum)(b);
  return count;
}

let glyphCanvas;
/** Rasterise text into evenly spaced points, normalised to unit height. */
export function glyphPoints(text, budget) {
  glyphCanvas ||= document.createElement("canvas");
  const size = 120, ctx = glyphCanvas.getContext("2d", { willReadFrequently: true });
  const font = `800 ${size}px "PingFang SC","Hiragino Sans GB","Microsoft YaHei","Noto Sans SC",sans-serif`;
  ctx.font = font;
  const w = Math.ceil(ctx.measureText(text).width) + 8, h = Math.round(size * 1.25);
  glyphCanvas.width = w;
  glyphCanvas.height = h;
  ctx.font = font;
  ctx.textBaseline = "middle";
  ctx.fillText(text, 4, h / 2);
  const px = ctx.getImageData(0, 0, w, h).data;
  let ink = 0;
  for (let i = 3; i < px.length; i += 4) if (px[i] > 127) ink++;
  const step = Math.max(3, Math.sqrt(ink / budget)), points = [];
  let row = 0;
  for (let y = step / 2; y < h; y += step * 0.87, row++) {
    for (let x = (row % 2) * step * 0.5; x < w; x += step) {
      if (px[(Math.floor(y) * w + Math.floor(x)) * 4 + 3] > 127) points.push([(x - w / 2) / size, (h / 2 - y) / size]);
    }
  }
  return { points, aspect: w / size };
}

/** Fire text into the sky: stars fly from the burst point and lock into the glyph shapes. */
export function detonateText(text, sink, { x, y, z, t, height, facing, colors, budget, hold = 4.6 }) {
  const { points } = glyphPoints(text, budget);
  const cos = Math.cos(facing), sin = Math.sin(facing), k = 3.1;
  const colA = hdr(colors[0], 1.45), colB = hdr(colors[1] || colors[0], 1.35), loose = 0.1 / Math.sqrt(budget / 200);
  for (const [px, py] of points) {
    const dx = (px + jitter(loose * 0.18)) * height, dy = (py + jitter(loose * 0.18)) * height;
    sink.star({
      x, y, z, t, vx: dx * cos * k, vy: dy * k + 0.35, vz: -dx * sin * k, k, g: rnd(0.75, 0.35), life: rnd(hold + 0.9, hold - 0.4),
      colA, colB, change: rnd(0.5, 0.34), streak: 0.5, gold: 0.55, size: rnd(1.12, 0.72), fx: FX.GLITTER,
      ember: 0.42, emberLife: Math.random() < 0.3 ? 1.5 : 0,
    });
  }
  return points.length;
}
