/**
 * Pyro Studio Customizer, 3D Skyline Switcher & 20-Shell World Picker — fireworks.xvis.cc
 */

export class PyroStudio {
  constructor({ contract, engine, audio, onThemeChange, onWish }) {
    this.contract = contract;
    this.engine = engine;
    this.audio = audio;
    this.onThemeChange = onThemeChange;
    this.onWish = onWish;

    this.activePresetId = contract.blessing_presets[0].id;
    this.activeSkylineId = contract.blessing_presets[0].skyline_id || "victoria_harbour";
    this.activeShellIds = new Set(contract.blessing_presets[0].shells);
    this.presetButtons = new Map();
    this.skylineButtons = new Map();
    this.shellButtons = new Map();
  }

  mount() {
    this._renderSkylines();
    this._renderPresets();
    this._renderShells();
    this._bindSliders();
    this._bindToggles();
    this._bindWishForm();
    this.applyPreset(this.activePresetId, { firePreview: false });
  }

  _renderSkylines() {
    const grid = document.getElementById("skyline-grid");
    if (!grid || !this.contract.skylines) return;
    grid.innerHTML = "";
    for (const sky of this.contract.skylines) {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "shell-chip";
      btn.innerHTML = `
        <span class="shell-chip-title">${sky.name_zh}</span>
        <span class="shell-chip-sub">${sky.desc_zh}</span>
      `;
      btn.addEventListener("click", () => {
        this.setSkyline(sky.id);
      });
      grid.appendChild(btn);
      this.skylineButtons.set(sky.id, btn);
    }
  }

  setSkyline(skylineId) {
    this.activeSkylineId = skylineId;
    for (const [id, btn] of this.skylineButtons) {
      const active = id === skylineId;
      btn.classList.toggle("is-selected", active);
      btn.setAttribute("aria-pressed", String(active));
    }
    this.engine.updateConfig({ skylineId });
  }

  _renderPresets() {
    const container = document.getElementById("preset-list");
    container.innerHTML = "";
    for (const preset of this.contract.blessing_presets) {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "preset-btn";
      btn.dataset.presetId = preset.id;

      const dots = preset.palette
        .slice(0, 5)
        .map((c) => `<span class="swatch-dot" style="background:${c}"></span>`)
        .join("");

      btn.innerHTML = `
        <span class="preset-name">
          <span>${preset.name_zh}</span>
          <span class="swatch-row">${dots}</span>
        </span>
        <span class="preset-desc">${preset.desc_zh}</span>
      `;
      btn.addEventListener("click", () => {
        this.audio.unlock();
        this.applyPreset(preset.id, { firePreview: true });
      });
      container.appendChild(btn);
      this.presetButtons.set(preset.id, btn);
    }
  }

  _renderShells() {
    const grid = document.getElementById("shell-grid");
    grid.innerHTML = "";
    for (const shell of this.contract.shells) {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "shell-chip";
      btn.title = `${shell.name_en} (${shell.origin_zh || "全球"}) · ${shell.chemistry}`;
      const dotColor = shell.default_colors[0] || "#FFD166";
      const originTag = shell.origin_zh ? `<span style="margin-left:auto;font-size:10px;color:var(--text-muted);font-weight:400">${shell.origin_zh}</span>` : "";

      btn.innerHTML = `
        <span class="shell-chip-title">
          <span class="swatch-dot" style="background:${dotColor}"></span>
          <span>${shell.name_zh}</span>
          ${originTag}
        </span>
        <span class="shell-chip-sub">${shell.blessing_zh}</span>
      `;

      btn.addEventListener("click", () => {
        this.audio.unlock();
        if (this.activeShellIds.has(shell.id)) {
          if (this.activeShellIds.size > 1) {
            this.activeShellIds.delete(shell.id);
          }
        } else {
          this.activeShellIds.add(shell.id);
        }
        this._syncShellState();
        this.engine.launchRandom({ shellId: shell.id, isMega: true });
      });

      grid.appendChild(btn);
      this.shellButtons.set(shell.id, btn);
    }
  }

  applyPreset(presetId, { firePreview = true } = {}) {
    const preset =
      this.contract.blessing_presets.find((p) => p.id === presetId) ||
      this.contract.blessing_presets[0];
    this.activePresetId = preset.id;
    this.activeShellIds = new Set(preset.shells);

    for (const [id, btn] of this.presetButtons) {
      btn.classList.toggle("is-active", id === preset.id);
    }
    if (preset.skyline_id) {
      this.setSkyline(preset.skyline_id);
    }
    this._syncShellState();

    this._setSlider("slider-rate", "val-rate", preset.launch_rate, (v) => `${v.toFixed(2)}×`);
    this._setSlider("slider-scale", "val-scale", preset.burst_scale, (v) => `${v.toFixed(2)}×`);

    this.engine.updateConfig({
      activeShellIds: Array.from(this.activeShellIds),
      palette: preset.palette.slice(),
      launchRate: preset.launch_rate,
      burstScale: preset.burst_scale,
    });

    if (this.onThemeChange) {
      this.onThemeChange(preset.name_zh);
    }

    if (firePreview) {
      this.engine.triggerGrandSalvo();
    }
  }

  _syncShellState() {
    for (const [id, btn] of this.shellButtons) {
      const selected = this.activeShellIds.has(id);
      btn.classList.toggle("is-selected", selected);
      btn.setAttribute("aria-pressed", String(selected));
    }
    const countEl = document.getElementById("selected-shell-count");
    if (countEl) {
      countEl.textContent = `${this.activeShellIds.size} / ${this.contract.shells.length}`;
    }
    this.engine.updateConfig({
      activeShellIds: Array.from(this.activeShellIds),
    });
  }

  _setSlider(inputId, labelId, value, formatter) {
    const input = document.getElementById(inputId);
    const label = document.getElementById(labelId);
    if (input) input.value = String(value);
    if (label) label.textContent = formatter(Number(value));
  }

  _bindSliders() {
    const bind = (inputId, labelId, formatter, onChange) => {
      const input = document.getElementById(inputId);
      const label = document.getElementById(labelId);
      if (!input) return;
      input.addEventListener("input", () => {
        const val = Number(input.value);
        if (label) label.textContent = formatter(val);
        onChange(val);
      });
    };

    bind("slider-rate", "val-rate", (v) => `${v.toFixed(2)}×`, (v) =>
      this.engine.updateConfig({ launchRate: v }),
    );
    bind("slider-scale", "val-scale", (v) => `${v.toFixed(2)}×`, (v) =>
      this.engine.updateConfig({ burstScale: v }),
    );
    bind("slider-trail", "val-trail", (v) => `${Math.round(v * 100)}%`, (v) =>
      this.engine.updateConfig({ trailFactor: v }),
    );
    bind("slider-gravity", "val-gravity", (v) => `${v.toFixed(2)}g`, (v) =>
      this.engine.updateConfig({ gravityFactor: v }),
    );
    bind("slider-crackle", "val-crackle", (v) => `${Math.round(v * 100)}%`, (v) =>
      this.engine.updateConfig({ crackleIntensity: v }),
    );
    bind("slider-volume", "val-volume", (v) => `${Math.round(v * 100)}%`, (v) => {
      this.audio.unlock();
      this.audio.setVolume(v);
    });
  }

  _bindToggles() {
    const autoEl = document.getElementById("toggle-auto");
    if (autoEl) {
      autoEl.addEventListener("change", () =>
        this.engine.updateConfig({ autoLaunch: autoEl.checked }),
      );
    }

    const instantEl = document.getElementById("toggle-instant");
    if (instantEl) {
      instantEl.addEventListener("change", () =>
        this.engine.updateConfig({ clickInstant: instantEl.checked }),
      );
    }

    const sosEl = document.getElementById("toggle-sos");
    if (sosEl) {
      sosEl.addEventListener("change", () =>
        this.audio.setSpeedOfSound(sosEl.checked),
      );
    }
  }

  _bindWishForm() {
    const form = document.getElementById("wish-form");
    const input = document.getElementById("wish-input");
    if (!form || !input) return;

    form.addEventListener("submit", (e) => {
      e.preventDefault();
      const text = input.value.trim() || "2027 岁岁平安，城市灯火长明";
      input.value = "";
      this.audio.unlock();
      const shortSkyText = text.replace(/\s+/g, "").slice(0, 4) || "2027";
      this.engine.triggerGrandSalvo(shortSkyText);
      if (this.onWish) this.onWish(text);
    });
  }
}
