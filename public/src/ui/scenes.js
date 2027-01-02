/** Exact 3D prayer scene picker: filter by China / Global, search by name/city/blessing, and pick any scene directly. */
const STORE = "scene";
const $ = (id) => document.getElementById(id);

export class ScenePicker {
  constructor({ contract, engine, onSelect, onNotice }) {
    Object.assign(this, { contract, engine, onSelect, onNotice });
    this.scenes = new Map(contract.scenes.map((s) => [s.id, s]));
    this.cards = new Map();
    this.scope = "all";
    this.current = null;
  }

  mount() {
    const china = this.contract.scenes.filter((s) => s.scope === "china").length;
    const global = this.contract.scenes.filter((s) => s.scope === "global").length;
    const scopes = [
      ["all", `全部 ${this.contract.scenes.length}`],
      ["china", `中国祈福 ${china}`],
      ["global", `海外祈福 ${global}`],
    ];
    this.pills = new Map();
    const filterBox = $("scene-filters");
    for (const [id, label] of scopes) {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "chip";
      btn.textContent = label;
      btn.addEventListener("click", () => {
        this.scope = id;
        this._filter();
      });
      filterBox.append(btn);
      this.pills.set(id, btn);
    }

    const grid = $("scene-grid");
    for (const scene of this.scenes.values()) {
      const card = document.createElement("button");
      card.type = "button";
      card.className = "scene-card";
      card.dataset.scene = scene.id;
      card.title = `${scene.city_zh} · ${scene.name_zh} — ${scene.desc_zh}`;
      card.innerHTML = `
        <div class="scene-thumb"><img src="./${scene.thumb_url}" alt="${scene.name_zh}" width="320" height="200" loading="lazy" decoding="async" /></div>
        <div class="scene-meta">
          <div class="scene-head"><b>${scene.name_zh}</b><span class="scene-city">${scene.city_zh}</span></div>
          <p class="scene-blessing">${scene.blessing_zh}</p>
        </div>`;
      card.addEventListener("click", () => this.select(scene.id, { remember: true, announce: true }));
      grid.append(card);
      this.cards.set(scene.id, card);
    }

    this.search = $("scene-search");
    this.search.addEventListener("input", () => this._filter());
    this.empty = $("scene-empty");
    this.currentLabel = $("scene-current-label");
    this.creditBox = $("scene-credit");
    this._filter();
  }

  /** Pick scene from URL ?scene=..., else localStorage, else first scene. */
  initialId() {
    const ids = [new URLSearchParams(location.search).get("scene")];
    try { ids.push(localStorage.getItem(STORE)); } catch { /* storage blocked */ }
    return ids.find((id) => this.scenes.has(id)) || this.contract.scenes[0].id;
  }

  /** Cycle to the next real-world scene (hotkey N). */
  next() {
    const ids = [...this.scenes.keys()];
    const idx = ids.indexOf(this.current);
    this.select(ids[(idx + 1) % ids.length], { remember: true, announce: true });
  }

  failed(scene) {
    this.onNotice?.(`${scene.name_zh}加载失败，请重试`);
  }

  async select(id, { remember = false, announce = false } = {}) {
    const scene = this.scenes.get(id);
    if (!scene) return;
    this.wanted = id;
    this._mark(id, true);
    const ok = await this.engine.setScene(scene);
    if (this.wanted !== id) return;
    if (!ok) {
      this._mark(this.current, false);
      this.failed(scene);
      return;
    }
    this.current = id;
    this._mark(id, false);
    this.currentLabel.textContent = `${scene.city_zh} · ${scene.name_zh}`;
    this.creditBox.innerHTML = scene.source_url
      ? `实景：${scene.name_zh} · <a href="${scene.source_url}" target="_blank" rel="noopener noreferrer">${scene.credit}</a>`
      : `实景：${scene.name_zh}`;
    if (remember) {
      try { localStorage.setItem(STORE, id); } catch { /* storage blocked */ }
    }
    if (announce) this.onSelect?.(scene);
  }

  _mark(id, loading) {
    for (const [key, card] of this.cards) {
      const on = key === id;
      card.classList.toggle("is-selected", on);
      card.classList.toggle("is-loading", loading && on);
      card.setAttribute("aria-pressed", String(on));
    }
  }

  _filter() {
    const q = this.search.value.trim().toLowerCase();
    let shown = 0;
    for (const [id, card] of this.cards) {
      const s = this.scenes.get(id);
      const hit = (this.scope === "all" || s.scope === this.scope)
        && (!q || [s.name_zh, s.name_en, s.city_zh, s.city_en, s.country_zh, s.blessing_zh, s.desc_zh].join(" ").toLowerCase().includes(q));
      card.hidden = !hit;
      if (hit) shown++;
    }
    this.empty.hidden = shown > 0;
    for (const [id, btn] of this.pills) btn.setAttribute("aria-pressed", String(id === this.scope));
  }
}
