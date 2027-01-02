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
    this.next = nextRinging(Date.now());
    setInterval(() => this._tick(), 1000);
  }

  /** Turning the timed bells off also silences a round in progress. */
  setAuto(on) {
    this.auto = on;
    if (on) return;
    clearTimeout(this.ringing);
    this.ringing = null;
  }

  /** The next timed bell in words, e.g. "05:00 晨钟". */
  get upcoming() {
    const { at, name } = this.next, time = new Date(at).toLocaleTimeString("zh-CN", { hour: "2-digit", minute: "2-digit", hour12: false });
    return name.includes(":") ? name : `${time} ${name}`;
  }

  _tick() {
    const now = Date.now();
    if (now < this.next.at) return;
    const due = this.next;
    this.next = nextRinging(now);
    if (this.auto && now - due.at < GRACE) this.ring(due);
  }

  /** Words float above the crown for a few seconds, following the camera. */
  _say(title, detail = "", seconds = 6) {
    this.el.firstElementChild.textContent = title;
    this.el.lastElementChild.textContent = detail;
    this.el.classList.add("is-visible");
    this.until = performance.now() + seconds * 1000;
    if (this.following) return;
    const follow = () => {
      const { x, y } = this.engine.bell.anchor(this.engine.camera);
      this.el.style.translate = `${((x + 1) / 2) * innerWidth}px ${((1 - y) / 2) * innerHeight}px`;
      this.following = performance.now() < this.until + 600;
      this.el.classList.toggle("is-visible", performance.now() < this.until);
      if (this.following) requestAnimationFrame(follow);
    };
    this.following = true;
    follow();
  }

  /** Automatic sequence; a hand strike never interrupts it. */
  ring(event) {
    clearTimeout(this.ringing);
    const hour = new Date().getHours(), night = event.strikes < 108 && (hour >= 23 || hour < 5);
    let i = 0;
    const stroke = () => {
      this._strike(i % 18 === 17 ? 0.9 : 0.6, night ? 0.4 : 1);
      i++;
      this._say(event.name, i === 1 || i === event.strikes ? event.blessing : `第 ${i} 声`, 9);
      this.ringing = i < event.strikes ? setTimeout(stroke, strokeGap(i - 1, event.strikes, event.name) * 1000) : null;
    };
    stroke();
  }

  _strike(power, level) {
    this.engine.bell.strike(power);
    this.audio.strikeBell(power, level);
  }

  strikeByHand(power) {
    const wish = this.blessings[this.count++ % this.blessings.length];
    this._strike(power, 1);
    navigator.vibrate?.([20, 30, 60]);
    if (!this.ringing) this._say(wish, `祈福第 ${this.count} 响`);
    this.onStrike?.(power);
    if (power > 0.85 && this.engine.time > this.engine.quietUntil) this.engine.writeSky([wish]);
  }
}
