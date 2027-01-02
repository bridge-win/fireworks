/** Rings the Yongle Bell: by hand for a blessing, and by itself at the traditional times. */
import { nextRinging, strokeGap } from "../engine/bell-calendar.js";

const GRACE = 90e3; // still ring if a throttled tab wakes up this late

export class BellKeeper {
  constructor({ engine, audio, blessings, onStrike }) {
    Object.assign(this, { engine, audio, blessings, onStrike });
    this.auto = true;
    this.ringing = null;
    this.count = 0;
    this.el = document.getElementById("bell-label");
    this.title = this.el.querySelector("b");
    this.sub = this.el.querySelector("span");
    this.next = nextRinging(Date.now());
    this._idleText();
    setInterval(() => this._tick(), 1000);
  }

  _idleText() {
    const at = new Date(this.next.at), day = at.toDateString() === new Date().toDateString() ? "" : "明日 ";
    this.title.textContent = "轻触敲钟祈福";
    this.sub.textContent = `下一响 ${day}${at.toTimeString().slice(0, 5)} · ${this.next.name}`;
  }

  _tick() {
    const now = Date.now();
    if (now >= this.next.at) {
      const due = this.next;
      this.next = nextRinging(now);
      if (this.auto && now - due.at < GRACE) this.ring(due);
      else if (!this.ringing) this._idleText();
    }
    const { x, y } = this.engine.bell.anchor(this.engine.camera);
    this.el.style.translate = `${((x + 1) / 2) * innerWidth}px ${((1 - y) / 2) * innerHeight}px`;
  }

  /** Automatic sequence; a hand strike never interrupts it. */
  ring(event) {
    clearTimeout(this.ringing);
    const hour = new Date().getHours(), night = event.strikes < 108 && (hour >= 23 || hour < 5);
    let i = 0;
    const stroke = () => {
      const power = i % 18 === 17 ? 0.9 : 0.6, n = ++i;
      const show = () => {
        this.title.textContent = event.name;
        this.sub.textContent = event.strikes > 1 ? `第 ${n} / ${event.strikes} 响 · ${event.blessing}` : event.blessing;
      };
      this._strike(power, night ? 0.4 : 0.9, show);
      document.body.classList.add("is-ringing");
      if (i < event.strikes) this.ringing = setTimeout(stroke, strokeGap(i - 1, event.strikes, event.name) * 1000);
      else this.ringing = setTimeout(() => {
        this.ringing = null;
        document.body.classList.remove("is-ringing");
        this._idleText();
      }, 9000);
    };
    stroke();
  }

  _strike(power, level, onHit) {
    const sound = () => { this.audio.strikeBell(power, level); onHit(); };
    if (this.engine.running && !document.hidden) this.engine.bell.strike(power, sound);
    else sound(); // no frames to animate, but the bell must still be heard
  }

  strikeByHand(power) {
    const wish = this.blessings[this.count % this.blessings.length];
    this._strike(power, 1, () => {
      this.count++;
      navigator.vibrate?.([20, 30, 60]);
      if (!this.ringing) {
        this.title.textContent = wish;
        this.sub.textContent = `祈福第 ${this.count} 响`;
        clearTimeout(this.reset);
        this.reset = setTimeout(() => { if (!this.ringing) this._idleText(); }, 7000);
      }
      this.onStrike?.(power);
      if (power > 0.8 && this.engine.time > this.engine.quietUntil) this.engine.writeSky([wish]);
    });
  }
}
