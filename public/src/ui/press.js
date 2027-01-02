/**
 * Touch, mouse and keyboard → fireworks + free-roam 3D exploration + optional blessing orb hits.
 * - Tap/hold sky: launch firework (longer/harder = larger burst).
 * - Wheel or two-finger pinch or W/S/↑/↓: walk forward / backward in 3D space.
 * - A/D/←/→: strafe left / right; E/Q: rise / lower; R: reset view.
 * - Right/middle/Shift-drag or two-finger drag: look around.
 * - Vertical single-finger swipe on touch: reveal menu & walk pad.
 */
const BASE = 0.4, FULL_HOLD = 1.25, SWIPE_STEP = 95, PULL = 34;
const WALK_SPEED = 42, ELEV_SPEED = 18;
const clamp01 = (v) => Math.min(1, Math.max(0, v));

class ForceSensor {
  constructor() {
    this.trackpad = 0;
    this.touch = 0;
    this.jolts = [];
    addEventListener("webkitmouseforcewillbegin", (e) => e.preventDefault());
    addEventListener("webkitmouseforcechanged", (e) => { this.trackpad = clamp01((e.webkitForce - 1) / 1.7); });
    addEventListener("mouseup", () => { this.trackpad = 0; });
    const read = (e) => { this.touch = Math.max(0, ...Array.from(e.touches, (t) => t.force || 0)); };
    for (const type of ["touchstart", "touchmove", "touchforcechange", "touchend"]) addEventListener(type, read, { passive: true });
    if (window.DeviceMotionEvent && !DeviceMotionEvent.requestPermission) {
      addEventListener("devicemotion", ({ acceleration: a }) => {
        if (a?.z == null) return;
        this.jolts.push({ t: performance.now(), g: Math.hypot(a.x, a.y, a.z) });
        if (this.jolts.length > 40) this.jolts.shift();
      });
    }
  }

  read({ pressure, type, since }) {
    const measured = pressure > 0 && pressure !== 0.5 && pressure !== 1;
    const direct = measured && type !== "mouse" ? clamp01(pressure * 1.25) : 0;
    const apple = this.touch > 0 && this.touch < 1 ? clamp01(this.touch * 1.3) : 0;
    const jolt = type === "touch" ? Math.max(0, ...this.jolts.filter((j) => j.t > since - 40 && j.t < since + 130).map((j) => clamp01((j.g - 0.7) / 7))) : 0;
    return Math.max(direct, apple, jolt, type === "mouse" ? this.trackpad : 0);
  }
}

export class PressController {
  constructor({ surface, engine, audio, game, onBellPull, onBellRelease, onEdgeSwipe, onMove }) {
    Object.assign(this, { engine, audio, game, onBellPull, onBellRelease, onEdgeSwipe, onMove });
    this.sensor = new ForceSensor();
    this.active = new Map();
    this.keys = new Set();
    this.padMove = { forward: 0, right: 0, up: 0 };
    this.pinchDist = 0;
    this.lastTick = performance.now();

    surface.addEventListener("pointerdown", (e) => this._down(e));
    addEventListener("pointermove", (e) => this._move(e), { passive: true });
    for (const type of ["pointerup", "pointercancel"]) addEventListener(type, (e) => this._up(e));
    surface.addEventListener("contextmenu", (e) => e.preventDefault());
    surface.addEventListener("wheel", (e) => {
      e.preventDefault();
      if (e.shiftKey) {
        this._orbit(0, e.deltaY * 0.16);
      } else if (e.ctrlKey) {
        // Trackpad pinch gesture on macOS Chrome/Safari
        this.engine.move({ forward: -e.deltaY * 0.65 });
      } else {
        this.engine.move({ forward: -e.deltaY * 0.16, right: e.deltaX * 0.1 });
      }
      this.onMove?.();
    }, { passive: false });

    addEventListener("keydown", (e) => {
      if (e.target.matches("input, textarea") || e.metaKey || e.ctrlKey || e.altKey) return;
      const k = e.key.toLowerCase();
      if (k === "r") {
        this.engine.resetView();
        this.onMove?.();
        return;
      }
      if (["w", "a", "s", "d", "q", "e", "arrowup", "arrowdown", "arrowleft", "arrowright"].includes(k)) {
        if (k.startsWith("arrow")) e.preventDefault();
        this.keys.add(k);
      }
    });
    addEventListener("keyup", (e) => this.keys.delete(e.key.toLowerCase()));
    addEventListener("blur", () => { this.keys.clear(); this.setPad(null); });

    const tick = (now) => {
      this._tick(Math.min(0.05, (now - this.lastTick) / 1000));
      this.lastTick = now;
      requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
  }

  /** Set continuous movement vector from the on-screen glass walk pad. */
  setPad(dir) {
    this.padMove = { forward: 0, right: 0, up: 0 };
    if (dir === "forward") this.padMove.forward = 1;
    else if (dir === "back") this.padMove.forward = -1;
    else if (dir === "left") this.padMove.right = -1;
    else if (dir === "right") this.padMove.right = 1;
    else if (dir === "up") this.padMove.up = 1;
    else if (dir === "down") this.padMove.up = -1;
  }

  _orbit(dx, dy) {
    const { engine } = this, yaw = engine.targetYaw - dx * 0.004;
    const limit = engine.besideBell ? 0.7 : (engine.world?.yawLimit ?? Infinity);
    engine.targetYaw = Number.isFinite(limit) ? Math.max(-limit, Math.min(limit, yaw)) : yaw;
    engine.targetPitch = Math.max(-0.18, Math.min(0.95, engine.targetPitch + dy * 0.004));
  }

  _touchOrbitPair() {
    return [...this.active.values()].filter((o) => o.mode === "orbit" && o.type === "touch");
  }

  _down(e) {
    const entry = { pressure: e.pressure, type: e.pointerType, since: performance.now(), x: e.clientX, y: e.clientY, x0: e.clientX, y0: e.clientY };
    this.active.set(e.pointerId, entry);
    if (e.button === 2 || e.button === 1 || e.shiftKey) {
      entry.mode = "orbit";
      return;
    }
    if (e.button !== 0) return void this.active.delete(e.pointerId);
    this.audio.unlock();
    const others = [...this.active.values()].filter((o) => o !== entry && o.type === "touch");
    if (others.length) { // two fingers: pinch to walk forward/back, drag to look around
      for (const o of [...others, entry]) {
        if (o.shell) this._release(o);
        o.mode = "orbit";
        o.canPull = false;
      }
      const [a, b] = this._touchOrbitPair();
      this.pinchDist = a && b ? Math.hypot(a.x - b.x, a.y - b.y) : 0;
      return;
    }
    const { ndc, p } = this.engine.worldPoint(e.clientX, e.clientY);
    if (this.engine.bell.hitTest(ndc, this.engine.camera)) entry.mode = "bell";
    else if (this.game?.enabled && this.game.tryHit(p, 13)) {
      navigator.vibrate?.(16);
      entry.mode = "orb";
    } else this._fire(entry);
    entry.canPull = e.pointerType === "touch" && entry.mode !== "orbit";
  }

  _fire(entry) {
    entry.mode = "sky";
    entry.shell = this.engine.press(this.engine.worldPoint(entry.x, entry.y).p);
    navigator.vibrate?.(12);
  }

  _power(entry) {
    const grow = clamp01(((performance.now() - entry.since) / 1000 - 0.12) / FULL_HOLD), sensed = this.sensor.read(entry);
    const start = sensed > 0 ? 0.2 + sensed * 0.8 : BASE;
    return clamp01(Math.max(start, grow > 0 ? BASE + (1 - BASE) * (1 - (1 - grow) ** 1.6) : 0));
  }

  _move(e) {
    const entry = this.active.get(e.pointerId);
    if (!entry) return;
    const dx = e.clientX - entry.x, dy = e.clientY - entry.y;
    entry.pressure = e.pressure;
    if (entry.canPull && this._pullsMenu(entry, e)) {
      if (entry.mode === "sky") this._release(entry);
      entry.mode = "spent";
      entry.canPull = false;
      this.onBellPull(0);
      this.onEdgeSwipe();
      return;
    }
    entry.x = e.clientX;
    entry.y = e.clientY;
    if (entry.mode === "orbit") {
      const pair = this._touchOrbitPair();
      if (pair.length >= 2) {
        const dist = Math.hypot(pair[0].x - pair[1].x, pair[0].y - pair[1].y);
        if (this.pinchDist > 0) {
          const delta = dist - this.pinchDist;
          if (Math.abs(delta) > 0.6) {
            this.engine.move({ forward: delta * 0.28 });
            this.onMove?.();
          }
        }
        this.pinchDist = dist;
        this._orbit(dx / pair.length, dy / pair.length);
      } else {
        this._orbit(dx, dy);
      }
    } else if (entry.mode === "sky" || entry.mode === "orb") {
      const { p } = this.engine.worldPoint(e.clientX, e.clientY);
      if (this.game?.enabled && this.game.tryHit(p, 12)) {
        navigator.vibrate?.(12);
        return;
      }
      if (entry.mode !== "sky" || Math.hypot(dx, dy) < SWIPE_STEP) return;
      if (!entry.shell.released) this._release(entry);
      const shell = this.engine.press(p);
      shell.power = 0.24;
      shell.released = true;
    }
  }

  _pullsMenu(entry, e) {
    const pull = e.clientY - entry.y0;
    return entry.mode !== "orbit" && Math.abs(pull) > PULL && Math.abs(pull) > Math.abs(e.clientX - entry.x0);
  }

  _tick(dt) {
    // Keyboard + on-screen glass walk pad smooth continuous 3D roaming
    const k = this.keys;
    const fwd = (k.has("w") || k.has("arrowup") ? 1 : 0) - (k.has("s") || k.has("arrowdown") ? 1 : 0) + this.padMove.forward;
    const rgt = (k.has("d") || k.has("arrowright") ? 1 : 0) - (k.has("a") || k.has("arrowleft") ? 1 : 0) + this.padMove.right;
    const up = (k.has("e") ? 1 : 0) - (k.has("q") ? 1 : 0) + this.padMove.up;
    if (fwd || rgt || up) {
      this.engine.move({ forward: fwd * WALK_SPEED * dt, right: rgt * WALK_SPEED * 0.8 * dt, up: up * ELEV_SPEED * dt });
      this.onMove?.();
    }

    for (const entry of this.active.values()) {
      const held = performance.now() - entry.since;
      if (entry.mode === "bell") {
        entry.power = Math.max(this.sensor.read(entry), 0.3 + 0.7 * clamp01(held / 900));
        this.onBellPull(entry.power);
      } else if (entry.mode === "sky" && !entry.shell.released) {
        entry.shell.power = this._power(entry);
        if (held > (FULL_HOLD + 1.1) * 1000) this._release(entry);
      }
    }
  }

  _release(entry) {
    entry.shell.power = Math.max(entry.shell.power, this._power(entry));
    entry.shell.released = true;
    if (entry.shell.power > 0.6) navigator.vibrate?.([30, 40, Math.round(entry.shell.power * 120)]);
  }

  _up(e) {
    const entry = this.active.get(e.pointerId);
    if (!entry) return;
    this.active.delete(e.pointerId);
    if (entry.mode === "orbit") this.pinchDist = 0;
    if (e.type === "pointercancel" && entry.mode !== "sky") return void this.onBellPull(0);
    if (entry.mode === "bell") this.onBellRelease(entry.power ?? 0.3);
    else if (entry.mode === "sky" && !entry.shell.released) this._release(entry);
  }
}
