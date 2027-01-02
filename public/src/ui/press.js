/**
 * Press → power. Harder presses make bigger shells, using whatever the hardware can sense:
 *   pen / touch pressure, iOS Touch.force, Safari Force Touch trackpads, a tap's jolt on the
 *   phone accelerometer; holding builds power everywhere else.
 */
import { tierOf } from "../engine/fireworks3d.js";

const BASE = 0.4, FULL_HOLD = 1.25, SWIPE_STEP = 95, COMBO_WINDOW = 1300;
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
  read(press) {
    const { pressure, type } = press;
    // Hardware without a sensor reports a constant 0, 0.5 or 1.
    const measured = pressure > 0 && pressure !== 0.5 && pressure !== 1;
    const direct = measured && type !== "mouse" ? clamp01(pressure * 1.25) : 0;
    const apple = this.touch > 0 && this.touch < 1 ? clamp01(this.touch * 1.3) : 0;
    const jolt = type === "touch" ? Math.max(0, ...this.jolts.filter((j) => j.t > press.since - 40 && j.t < press.since + 130).map((j) => clamp01((j.g - 0.7) / 7))) : 0;
    return Math.max(direct, apple, jolt, type === "mouse" ? this.trackpad : 0);
  }
}

export class PressController {
  constructor({ surface, igniteButton, engine, audio, game, onBellPull, onBellRelease }) {
    Object.assign(this, { surface, igniteButton, engine, audio, game, onBellPull, onBellRelease });
    this.sensor = new ForceSensor();
    this.active = new Map();
    this.combo = 0;
    this.lastTap = 0;
    this.comboEl = document.getElementById("combo");
    surface.addEventListener("pointerdown", (e) => this._down(e, false));
    igniteButton.addEventListener("pointerdown", (e) => this._down(e, true));
    igniteButton.addEventListener("click", (e) => { if (e.detail === 0) this._keyboard(); });
    addEventListener("pointermove", (e) => this._move(e), { passive: true });
    for (const type of ["pointerup", "pointercancel"]) addEventListener(type, (e) => this._up(e));
    for (const el of [surface, igniteButton]) el.addEventListener("contextmenu", (e) => e.preventDefault());
    surface.addEventListener("wheel", (e) => {
      engine.targetPitch = Math.min(1, Math.max(-0.15, engine.targetPitch + e.deltaY * 0.0006));
    }, { passive: true });
    const tick = () => { this._tick(); requestAnimationFrame(tick); };
    tick();
  }

  _skyTarget() {
    const { halfW, top } = this.engine;
    return { x: (Math.random() - 0.5) * halfW * 1.1, y: top * (0.55 + Math.random() * 0.17), z: 0 };
  }

  _keyboard() {
    this.audio.unlock();
    this._release(this._start(this._skyTarget(), 0, null));
  }

  _down(e, fromButton) {
    if (e.button === 2 || (e.button === 0 && e.shiftKey)) {
      this.active.set(e.pointerId, { orbit: true, x: e.clientX, y: e.clientY });
      return;
    }
    if (e.button !== 0) return;
    this.audio.unlock();
    const { ndc, p } = this.engine.worldPoint(e.clientX, e.clientY);
    if (!fromButton && this.engine.bell.hitTest(ndc, this.engine.camera)) {
      this.active.set(e.pointerId, { bell: true, since: performance.now(), pressure: e.pressure, type: e.pointerType });
      navigator.vibrate?.(8);
      return;
    }
    if (!fromButton && this.game?.tryHit(p, 13)) {
      navigator.vibrate?.(16);
      this.active.set(e.pointerId, { swipeOnly: true, x: e.clientX, y: e.clientY });
      return;
    }
    const pan = Math.max(-0.8, Math.min(0.8, (e.clientX / innerWidth) * 2 - 1));
    const entry = this._start(fromButton ? this._skyTarget() : p, pan, fromButton ? this.igniteButton : e);
    Object.assign(entry, { pressure: e.pressure, type: e.pointerType, x: e.clientX, y: e.clientY, fromButton });
    this.active.set(e.pointerId, entry);
  }

  _start(target, pan, anchor) {
    const now = performance.now();
    this.combo = now - this.lastTap < COMBO_WINDOW ? this.combo + 1 : 1;
    this.lastTap = now;
    if (this.combo >= 3) {
      this.comboEl.textContent = `连放 ×${this.combo}`;
      this.comboEl.classList.remove("is-pop");
      void this.comboEl.offsetWidth; // restart the pop animation
      this.comboEl.classList.add("is-pop");
      if (this.combo % 10 === 0) this.engine.grandSalvo(null);
    }
    navigator.vibrate?.(14);
    return { press: this.engine.press(target), since: now, hud: anchor && this._hud(anchor), fuse: null, pan };
  }

  /** Charge ring that tracks the finger (or wraps the ignite button). */
  _hud(anchor) {
    const el = document.createElement("div");
    el.className = "charge";
    el.innerHTML = '<i></i><b></b>';
    if (anchor instanceof Element) {
      const r = anchor.getBoundingClientRect();
      el.style.translate = `${r.left + r.width / 2}px ${r.top + r.height / 2}px`;
    } else el.style.translate = `${anchor.clientX}px ${anchor.clientY}px`;
    document.body.append(el);
    return el;
  }

  _power(entry) {
    const held = (performance.now() - entry.since) / 1000, grow = clamp01((held - 0.12) / FULL_HOLD);
    const sensed = this.sensor.read(entry), bonus = Math.min(0.16, Math.max(0, this.combo - 2) * 0.02);
    const start = sensed > 0 ? 0.2 + sensed * 0.8 : BASE; // a real sensor lets light taps stay light
    return clamp01(Math.max(start + bonus, BASE + (1 - BASE) * (1 - (1 - grow) ** 1.6)) - (grow > 0 || sensed === 0 ? 0 : 0.001));
  }

  _move(e) {
    const entry = this.active.get(e.pointerId);
    if (!entry) return;
    if (entry.orbit) {
      this.engine.targetYaw = Math.max(-0.7, Math.min(0.7, this.engine.targetYaw - (e.clientX - entry.x) * 0.003));
      this.engine.targetPitch = Math.max(-0.15, Math.min(1, this.engine.targetPitch + (e.clientY - entry.y) * 0.004));
      entry.x = e.clientX;
      entry.y = e.clientY;
      return;
    }
    entry.pressure = e.pressure;
    if (entry.bell || entry.fromButton) return;
    const { p } = this.engine.worldPoint(e.clientX, e.clientY);
    if (this.game?.tryHit(p, 12)) {
      navigator.vibrate?.(12);
      entry.x = e.clientX;
      entry.y = e.clientY;
      return;
    }
    if (entry.swipeOnly) return;
    if (Math.hypot(e.clientX - entry.x, e.clientY - entry.y) < SWIPE_STEP) return;
    // Swiping paints a string of smaller shells along the finger's path.
    if (!entry.press.released) this._release(entry);
    entry.x = e.clientX;
    entry.y = e.clientY;
    const shot = this.engine.press(p);
    shot.power = 0.24;
    shot.released = true;
  }

  _tick() {
    for (const entry of this.active.values()) {
      if (entry.orbit || entry.swipeOnly) continue;
      if (entry.bell) {
        entry.power = Math.max(this.sensor.read(entry), 0.3 + 0.7 * clamp01((performance.now() - entry.since) / 900));
        this.onBellPull(entry.power);
        continue;
      }
      if (entry.press.released) continue;
      const power = this._power(entry), held = performance.now() - entry.since;
      entry.press.power = power;
      if (held > 160) (entry.fuse ||= this.audio.fuse(entry.pan))?.set(power);
      if (entry.hud) {
        entry.hud.style.setProperty("--power", power.toFixed(3));
        entry.hud.classList.toggle("is-full", power >= 0.92);
        const name = tierOf(power).name, label = entry.hud.lastElementChild;
        if (label.textContent !== name && held > 160) {
          label.textContent = name;
          navigator.vibrate?.(10 + power * 25);
        }
      }
      if (held > (FULL_HOLD + 1.1) * 1000) this._release(entry);
    }
  }

  _release(entry) {
    entry.press.power = Math.max(entry.press.power, this._power(entry));
    entry.press.released = true;
    entry.fuse?.stop();
    entry.hud?.classList.add("is-gone");
    setTimeout(() => entry.hud?.remove(), 420);
    if (entry.press.power > 0.6) navigator.vibrate?.([30, 40, Math.round(entry.press.power * 120)]);
  }

  _up(e) {
    const entry = this.active.get(e.pointerId);
    if (!entry) return;
    this.active.delete(e.pointerId);
    if (entry.bell) this.onBellRelease(entry.power ?? 0.3);
    else if (!entry.orbit && !entry.swipeOnly && !entry.press.released) this._release(entry);
  }
}
