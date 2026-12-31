/** Effect picker: tap an effect to hold it "in hand", switch theme, fine-tune if wanted. */

const pct = (v) => `${Math.round(v * 100)}%`, times = (v) => `${v.toFixed(2)}×`;
const SLIDERS = {
  rate: [times, "launchRate"], scale: [times, "burstScale"], trail: [pct, "trailFactor"],
  gravity: [(v) => `${v.toFixed(2)}g`, "gravityFactor"], crackle: [pct, "crackleIntensity"], volume: [pct, null],
};
const $ = (id) => document.getElementById(id);

export class PyroStudio {
  constructor({ contract, engine, audio }) {
    Object.assign(this, { contract, engine, audio });
  }

  mount() {
    const { shells, blessing_presets: presets } = this.contract;
    this.shellChips = this._chips("shell-grid", [{ id: null, name_zh: "轮放", default_colors: ["#F3F5FA"] }, ...shells], (s) => {
      const btn = document.createElement("button");
      btn.className = "shell-chip";
      btn.title = s.id ? `${s.name_en} · ${s.origin_zh} · ${s.blessing_zh}` : "每次点击换一种效果";
      btn.innerHTML = `<i style="--a:${s.default_colors[0]};--b:${s.default_colors[1] || s.default_colors[0]}"></i><span>${s.name_zh}</span>`;
      return btn;
    }, (s) => this.pick(s.id, true));
    const text = (item) => {
      const btn = document.createElement("button");
      btn.className = "chip";
      btn.textContent = item.short_zh;
      btn.title = item.name_zh;
      return btn;
    };
    this.presetChips = this._chips("preset-list", presets, text, (p) => this.applyPreset(p.id));

    for (const [key, [format, field]] of Object.entries(SLIDERS)) $(`slider-${key}`).addEventListener("input", (e) => {
      const v = Number(e.target.value);
      $(`val-${key}`).textContent = format(v);
      if (field) this.engine.updateConfig({ [field]: v });
      else this.audio.setVolume(v);
    });
    $("toggle-auto").addEventListener("change", (e) => this.engine.updateConfig({ autoLaunch: e.target.checked }));
    $("toggle-sos").addEventListener("change", (e) => this.audio.setSpeedOfSound(e.target.checked));
    $("toggle-orbit").addEventListener("change", (e) => this.engine.updateConfig({ orbitTour: e.target.checked }));
    this.applyPreset(presets[0].id, { firePreview: false });
    this.pick(null);
    this._credits();
  }

  _chips(containerId, items, build, onPick) {
    const chips = new Map(items.map((item) => {
      const btn = build(item);
      btn.type = "button";
      btn.addEventListener("click", () => {
        this.audio.unlock();
        onPick(item);
      });
      return [item.id, btn];
    }));
    $(containerId).replaceChildren(...chips.values());
    return chips;
  }

  _mark(chips, activeId) {
    for (const [id, btn] of chips) btn.setAttribute("aria-pressed", String(id === activeId));
  }

  /** Hold one effect in hand (null = rotate through all of them). */
  pick(shellId, preview = false) {
    const { engine } = this, shell = engine.shells.get(shellId);
    engine.inHand = shellId;
    this._mark(this.shellChips, shellId);
    $("hand-label").textContent = shell ? "点夜空，只放它" : "点一次换一种";
    if (preview && shell) engine.launch({ shellId, x: 0, y: engine.top * 0.64, power: 0.62, duration: 1.2 });
  }

  _credits() {
    const { audio_credits: audio, scene_credits: scenes } = this.contract;
    const rows = [...audio.map((c) => [c.files.join("、"), c]), [`${Object.values(scenes.files).join("、")} (Poly Haven)`, scenes]];
    $("credits").innerHTML = rows.map(([name, c]) => `<li><a href="${c.source_url}" target="_blank" rel="noopener noreferrer">${name}</a> · ${c.license}</li>`).join("");
  }

  applyPreset(presetId, { firePreview = true } = {}) {
    const { blessing_presets: presets } = this.contract, preset = presets.find((p) => p.id === presetId) || presets[0];
    this._mark(this.presetChips, preset.id);
    for (const [key, value] of [["rate", preset.launch_rate], ["scale", preset.burst_scale]]) {
      $(`slider-${key}`).value = String(value);
      $(`val-${key}`).textContent = SLIDERS[key][0](value);
    }
    this.engine.updateConfig({ activeShellIds: preset.shells.slice(), palette: preset.palette.slice(), launchRate: preset.launch_rate, burstScale: preset.burst_scale });
    if (firePreview) this.engine.grandSalvo(null);
  }
}
