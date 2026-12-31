/**
 * Touch and mouse → fireworks. Tap the sky and a shell bursts exactly there; harder or longer presses
 * make bigger ones, using whatever the hardware can sense: pen / touch pressure, iOS Touch.force,
 * Safari Force Touch trackpads, or a tap's jolt on the phone accelerometer.
 * Swipes that start near the top or bottom edge open the menu instead; two fingers (or the right button) orbit.
 */
const BASE = 0.4, FULL_HOLD = 1.25, SWIPE_STEP = 95, EDGE = 0.16, EDGE_PULL = 34;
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
    // iOS gates motion data behind a permission prompt; we only use it where it is freely available.
    if (window.DeviceMotionEvent && !DeviceMotionEvent.requestPermission) {
      addEventListener("devicemotion", ({ acceleration: a }) => {
        if (a?.z == null) return;
        this.jolts.push({ t: performance.now(), g: Math.hypot(a.x, a.y, a.z) });
        if (this.jolts.length > 40) this.jolts.shift();
      });
    }
  }

  /** 0..1 sensed force for a press that began at `since`; 0 when nothing is measurable. */
  read({ pressure, type, since }) {
    // Hardware without a sensor reports a constant 0, 0.5 or 1.
    const measured = pressure > 0 && pressure !== 0.5 && pressure !== 1;
    const direct = measured && type !== "mouse" ? clamp01(pressure * 1.25) : 0;
    const apple = this.touch > 0 && this.touch < 1 ? clamp01(this.touch * 1.3) : 0;
    const jolt = type === "touch" ? Math.max(0, ...this.jolts.filter((j) => j.t > since - 40 && j.t < since + 130).map((j) => clamp01((j.g - 0.7) / 7))) : 0;
    return Math.max(direct, apple, jolt, type === "mouse" ? this.trackpad : 0);
  }
}

export class PressController {
  constructor({ surface, engine, audio, onBellPull, onBellRelease, onEdgeSwipe }) {
    Object.assign(this, { engine, audio, onBellPull, onBellRelease, onEdgeSwipe });
    this.sensor = new ForceSensor();
    this.active = new Map();
    surface.addEventListener("pointerdown", (e) => this._down(e));
    addEventListener("pointermove", (e) => this._move(e), { passive: true });
    for (const type of ["pointerup", "pointercancel"]) addEventListener(type, (e) => this._up(e));
    surface.addEventListener("contextmenu", (e) => e.preventDefault());
    surface.addEventListener("wheel", (e) => this._orbit(0, e.deltaY * 0.15), { passive: true });
    const tick = () => { this._tick(); requestAnimationFrame(tick); };
    tick();
  }

  _orbit(dx, dy) {
    const { engine } = this, yaw = engine.targetYaw - dx * 0.004;
    engine.targetYaw = engine.besideBell ? Math.max(-0.7, Math.min(0.7, yaw)) : yaw;
    engine.targetPitch = Math.max(-0.12, Math.min(1, engine.targetPitch + dy * 0.004));
  }

  _down(e) {
    const entry = { pressure: e.pressure, type: e.pointerType, since: performance.now(), x: e.clientX, y: e.clientY, x0: e.clientX, y0: e.clientY };
    this.active.set(e.pointerId, entry);
    if (e.button === 2 || e.shiftKey) {
      entry.mode = "orbit";
      return;
    }
    if (e.button !== 0) return void this.active.delete(e.pointerId);
    this.audio.unlock();
    const others = [...this.active.values()].filter((o) => o !== entry && o.type === "touch");
    if (others.length) { // a second finger turns the camera; the first one's shell flies on
      for (const o of [...others, entry]) {
        if (o.shell) this._release(o);
        o.mode = "orbit";
      }
      return;
    }
    const { ndc } = this.engine.worldPoint(e.clientX, e.clientY), v = e.clientY / innerHeight;
    if (this.engine.bell.hitTest(ndc, this.engine.camera)) entry.mode = "bell";
    else if (e.pointerType === "touch" && (v < EDGE || v > 1 - EDGE)) entry.mode = "edge"; // tap or menu swipe? wait for the finger to tell
    else this._fire(entry);
    entry.canPull = e.pointerType === "touch" && entry.mode !== "sky";
  }

  _fire(entry) {
    entry.mode = "sky";
    entry.shell = this.engine.press(this.engine.worldPoint(entry.x, entry.y).p);
    navigator.vibrate?.(12);
  }

  _power(entry) {
    const grow = clamp01(((performance.now() - entry.since) / 1000 - 0.12) / FULL_HOLD), sensed = this.sensor.read(entry);
    const start = sensed > 0 ? 0.2 + sensed * 0.8 : BASE; // a real sensor lets light taps stay light
    return clamp01(Math.max(start, grow > 0 ? BASE + (1 - BASE) * (1 - (1 - grow) ** 1.6) : 0));
  }

  _move(e) {
    const entry = this.active.get(e.pointerId);
    if (!entry) return;
    const dx = e.clientX - entry.x, dy = e.clientY - entry.y;
    entry.pressure = e.pressure;
    if (entry.canPull && this._pullsMenu(entry, e)) {
      if (entry.mode === "sky") this._release(entry); // a slow frame already took the swipe for a tap; its shell flies on
      entry.mode = "spent";
      entry.canPull = false;
      this.onBellPull(0);
      this.onEdgeSwipe();
      return;
    }
    if (entry.mode === "orbit") {
      const fingers = [...this.active.values()].filter((o) => o.mode === "orbit").length;
      this._orbit(dx / fingers, dy / fingers);
    } else if (entry.mode === "sky") {
      if (Math.hypot(dx, dy) < SWIPE_STEP) return;
      if (!entry.shell.released) this._release(entry); // swiping strings smaller shells along the finger's path
      const shell = this.engine.press(this.engine.worldPoint(e.clientX, e.clientY).p);
      shell.power = 0.24;
      shell.released = true;
    } else return;
    entry.x = e.clientX;
    entry.y = e.clientY;
  }

  /** A mostly vertical drag inwards from where the finger landed. */
  _pullsMenu(entry, e) {
    const pull = e.clientY - entry.y0;
    return entry.mode !== "orbit" && Math.abs(pull) > EDGE_PULL && Math.abs(pull) > Math.abs(e.clientX - entry.x0) && entry.y0 < innerHeight * EDGE === pull > 0;
  }

  _tick() {
    for (const entry of this.active.values()) {
      const held = performance.now() - entry.since;
      if (entry.mode === "bell") {
        entry.power = Math.max(this.sensor.read(entry), 0.3 + 0.7 * clamp01(held / 900));
        this.onBellPull(entry.power);
      } else if (entry.mode === "edge" && held > 220) this._fire(entry);
      else if (entry.mode === "sky" && !entry.shell.released) {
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
    if (e.type === "pointercancel" && entry.mode !== "sky") return void this.onBellPull(0);
    if (entry.mode === "edge") this._fire(entry);
    if (entry.mode === "bell") this.onBellRelease(entry.power ?? 0.3);
    else if (entry.mode === "sky" && !entry.shell.released) this._release(entry);
  }
}
