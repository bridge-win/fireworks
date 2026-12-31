/** Real-footage gallery: filter chips, photo/video lightbox, and one-tap "same style in 3D". */

const FILTERS = [
  ["全部", () => true],
  ["2027 跨年", (it) => it.category === "nye_2027"],
  ["2026 跨年", (it) => it.category === "nye_2026"],
  ["摄影", (it) => it.category === "photo"],
  ["名场面", (it) => ["china_blessing", "world_festival", "landmark"].includes(it.category)],
];
const PLAY = `<span class="play-circle" aria-hidden="true"><svg width="20" height="20" viewBox="0 0 24 24" fill="currentColor"><path d="M7 4l13 8-13 8z"/></svg></span>`;
const $ = (id) => document.getElementById(id);

export class RealGallery {
  constructor({ items, onSimulatePreset }) {
    this.items = items || [];
    this.onSimulatePreset = onSimulatePreset;
    this.current = null;
    this.alt = false;
  }

  mount() {
    const wrap = $("gallery-filters");
    wrap.replaceChildren(...FILTERS.map(([label, test], i) => {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "chip";
      btn.textContent = label;
      btn.setAttribute("aria-pressed", String(i === 0));
      btn.addEventListener("click", () => {
        for (const el of wrap.children) el.setAttribute("aria-pressed", String(el === btn));
        this.render(test);
      });
      return btn;
    }));
    this._bindModal();
    this.render(FILTERS[0][1]);
  }

  render(test) {
    const shown = this.items.filter(test);
    $("gallery-state").innerHTML = shown.length ? "" : '<div class="state-box"><h3 class="state-title">这里还没有内容</h3><p class="state-desc">换个分类看看。</p></div>';
    $("gallery-grid").replaceChildren(...shown.map((item) => this._card(item)));
  }

  _card(item) {
    const card = document.createElement("article");
    card.className = "gallery-card";
    card.innerHTML = `
      <button type="button" class="card-media" aria-label="${item.youtube_video_id ? "播放" : "查看"} ${item.title_zh}">
        <img src="${item.image_url}" alt="" loading="lazy" decoding="async" />
        ${item.youtube_video_id ? PLAY : ""}
      </button>
      <div class="card-body">
        <div>
          <h3 class="card-title">${item.title_zh}</h3>
          <p class="card-meta tabular">${item.city_zh} · ${item.event_date}</p>
          <a class="card-link" href="${item.source_url}" target="_blank" rel="noopener noreferrer">${item.credit || "来源"}</a>
        </div>
        <button type="button" class="chip">放同款</button>
      </div>`;
    card.querySelector(".card-media").addEventListener("click", () => this.openModal(item));
    card.querySelector(".chip").addEventListener("click", () => this.onSimulatePreset(item.preset_id, item.title_zh));
    return card;
  }

  _bindModal() {
    $("video-modal").addEventListener("click", (e) => { if (e.target === e.currentTarget) this.closeModal(); });
    $("modal-close").addEventListener("click", () => this.closeModal());
    $("modal-alt-angle").addEventListener("click", () => {
      this.alt = !this.alt;
      this._loadMedia();
    });
    $("modal-sim-3d").addEventListener("click", () => {
      const item = this.current;
      this.closeModal();
      this.onSimulatePreset(item.preset_id, item.title_zh);
    });
  }

  openModal(item) {
    this.current = item;
    this.alt = false;
    this.opener = document.activeElement;
    $("modal-title").textContent = item.title_zh;
    $("modal-desc").textContent = item.highlight_zh;
    $("modal-source-link").href = item.source_url;
    this._loadMedia();
    $("video-modal").classList.add("is-open");
    $("video-modal").setAttribute("aria-hidden", "false");
    $("modal-close").focus();
  }

  _loadMedia() {
    const { youtube_video_id: id, alt_video_id: altId, image_url: image, title_zh: title } = this.current, alt = $("modal-alt-angle");
    alt.hidden = !altId;
    alt.textContent = this.alt ? "主视角" : "换个机位";
    $("modal-video-wrap").innerHTML = id
      ? `<iframe src="https://www.youtube-nocookie.com/embed/${this.alt ? altId : id}?autoplay=1&rel=0" title="${title}" allow="autoplay; encrypted-media; picture-in-picture" allowfullscreen></iframe>`
      : `<img src="${image}" alt="${title}" />`;
  }

  closeModal() {
    $("video-modal").classList.remove("is-open");
    $("video-modal").setAttribute("aria-hidden", "true");
    $("modal-video-wrap").innerHTML = "";
    this.current = null;
    this.opener?.focus();
  }

  isModalOpen() {
    return this.current !== null;
  }
}
