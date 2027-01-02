/** Scene picker: choose the real place behind the fireworks from 30 curated global & blessing scenes. */
const STORE = "scene";
const BLESSING_IDS = new Set([
  "beijing", "xian", "lhasa", "hangzhou", "kyoto", "fuji", "seoul",
  "bangkok", "yangon", "amritsar", "rome", "venice", "athens", "istanbul",
]);

export class ScenePicker {
  constructor({ contract, engine, onNotice }) {
    Object.assign(this, { engine, onNotice });
    this.scenes = new Map(contract.scenes.map((s) => [s.id, s]));
    this.regions = ["全部", "祈福圣地", ...new Set(contract.scenes.map((s) => s.region_zh))];
    this.region = this.regions[0];
    this.cards = new Map();
    this.grid = document.getElementById("scene-grid");
    this.pills = document.getElementById("scene-regions");
    this.search = document.getElementById("scene-search");
    this.empty = document.getElementById("scene-empty");
    this.credit = document.getElementById("scene-credit");
    this.label = document.querySelector("#btn-scenes span");
  }

  mount() {
    for (const region of this.regions) {
      const pill = document.createElement("button");
      pill.type = "button";
      pill.className = "filter-pill";
      pill.textContent = region;
      pill.addEventListener("click", () => {
        this.region = region;
        this._filter();
      });
      this.pills.append(pill);
    }
    for (const scene of this.scenes.values()) {
      const card = document.createElement("button");
      card.type = "button";
      card.className = "scene-card";
      card.title = scene.desc_zh;
      const badge = BLESSING_IDS.has(scene.id) ? '<i class="scene-badge">祈福</i>' : "";
      card.innerHTML = `
        <div class="scene-thumb"><img src="${scene.thumb_url}" alt="" width="320" height="200" loading="lazy" decoding="async" />${badge}</div>
        <b>${scene.city_zh}</b><span>${scene.name_zh}</span><small>${scene.desc_zh}</small>`;
      card.addEventListener("click", () => this.select(scene.id, { remember: true }));
      this.grid.append(card);
      this.cards.set(scene.id, card);
    }
    this.search.addEventListener("input", () => this._filter());
    this._filter();
  }

  /** The place in the link, else the visitor's last choice, else nothing. */
  remembered() {
    const ids = [new URLSearchParams(location.search).get("scene")];
    try { ids.push(localStorage.getItem(STORE)); } catch { /* storage blocked */ }
    return ids.find((id) => this.scenes.has(id));
  }

  /** Cycle to the next real-world scene (used by hotkey N or quick switch). */
  next() {
    const ids = [...this.scenes.keys()];
    const idx = ids.indexOf(this.current);
    this.select(ids[(idx + 1) % ids.length], { remember: true });
  }

  async select(id, { remember = false } = {}) {
    const scene = this.scenes.get(id);
    this._mark(id, true);
    const shown = await this.engine.setScene(scene);
    if (this.wanted !== id) return; // a later choice won
    if (!shown) {
      this._mark(this.current, false);
      return;
    }
    this.current = id;
    this._mark(id, false);
    this.label.textContent = scene.city_zh;
    this.credit.innerHTML = `${scene.name_zh} · 实景摄影 <a href="${scene.source_url}" target="_blank" rel="noopener">${scene.credit}</a>（经裁切）`;
    if (remember) {
      try { localStorage.setItem(STORE, id); } catch { /* storage blocked */ }
    }
  }

  failed(scene) {
    this.onNotice(`${scene.city_zh}实景加载失败，请重试`);
  }

  _mark(id, loading) {
    this.wanted = id;
    for (const [key, card] of this.cards) {
      card.classList.toggle("is-selected", key === id);
      card.classList.toggle("is-loading", loading && key === id);
      card.setAttribute("aria-pressed", String(key === id));
    }
  }

  _filter() {
    const query = this.search.value.trim().toLowerCase();
    let shown = 0;
    for (const [id, card] of this.cards) {
      const s = this.scenes.get(id);
      const regionMatch = this.region === "全部"
        || (this.region === "祈福圣地" ? BLESSING_IDS.has(id) : s.region_zh === this.region);
      const hit = regionMatch
        && [s.city_zh, s.city_en, s.country_zh, s.name_zh, s.name_en, s.desc_zh].join(" ").toLowerCase().includes(query);
      card.hidden = !hit;
      shown += hit;
    }
    this.empty.hidden = shown > 0;
    for (const pill of this.pills.children) {
      const on = pill.textContent === this.region;
      pill.classList.toggle("is-active", on);
      pill.setAttribute("aria-pressed", String(on));
    }
  }
}
