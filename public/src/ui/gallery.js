/**
 * Global Real Fireworks Gallery & Video Lightbox — fireworks.xvis.cc
 * Implements 4-state UI (loading, populated, empty, error) and 1-click "Simulate in 3D".
 */

const CATEGORY_LABELS = {
  all: "全部实景",
  nye_2027: "2027 跨年",
  nye_2026: "2026 跨年",
  photo: "实拍摄影",
  china_blessing: "中国名场面",
  world_festival: "世界花火祭",
  landmark: "地标大秀",
};

const PLAY_BADGE = `<span class="card-play-badge"><span class="play-circle" aria-hidden="true">
  <svg width="20" height="20" viewBox="0 0 24 24" fill="currentColor"><polygon points="7 4 20 12 7 20 7 4"></polygon></svg>
</span></span>`;

export class RealGallery {
  constructor({ items, onSimulatePreset }) {
    this.items = items || [];
    this.onSimulatePreset = onSimulatePreset;
    this.activeCategory = "all";
    this.searchQuery = "";
    this.currentModalItem = null;
    this.usingAltVideo = false;
  }

  mount() {
    this._renderFilterPills();
    this._bindSearch();
    this._bindModal();
    this.render();
  }

  _renderFilterPills() {
    const wrap = document.getElementById("gallery-filters");
    if (!wrap) return;
    wrap.innerHTML = "";
    for (const [key, label] of Object.entries(CATEGORY_LABELS)) {
      const count =
        key === "all"
          ? this.items.length
          : this.items.filter((it) => it.category === key).length;
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = `filter-pill${key === this.activeCategory ? " is-active" : ""}`;
      btn.dataset.category = key;
      btn.textContent = `${label} (${count})`;
      btn.addEventListener("click", () => {
        this.activeCategory = key;
        wrap.querySelectorAll(".filter-pill").forEach((el) => {
          el.classList.toggle("is-active", el.dataset.category === key);
        });
        this.render();
      });
      wrap.appendChild(btn);
    }
  }

  _bindSearch() {
    const input = document.getElementById("gallery-search");
    if (!input) return;
    input.addEventListener("input", () => {
      this.searchQuery = input.value.trim().toLowerCase();
      this.render();
    });
  }

  _getFiltered() {
    return this.items.filter((item) => {
      if (this.activeCategory !== "all" && item.category !== this.activeCategory) {
        return false;
      }
      if (!this.searchQuery) return true;
      const hay = [
        item.title_zh,
        item.title_en,
        item.city_zh,
        item.city_en,
        item.country_zh,
        item.highlight_zh,
      ]
        .join(" ")
        .toLowerCase();
      return hay.includes(this.searchQuery);
    });
  }

  render() {
    const grid = document.getElementById("gallery-grid");
    const stateSlot = document.getElementById("gallery-state");
    if (!grid || !stateSlot) return;

    const filtered = this._getFiltered();
    if (filtered.length === 0) {
      grid.innerHTML = "";
      stateSlot.innerHTML = `
        <div class="state-box">
          <h3 class="state-title">没有匹配的全球烟花实景</h3>
          <p class="state-desc">尝试切换分类或清空搜索关键词，浏览悉尼、浏阳、迪拜、台北 101 与长冈花火等实景。</p>
          <button type="button" class="btn-secondary" id="btn-reset-gallery">重置筛选条件</button>
        </div>
      `;
      const resetBtn = document.getElementById("btn-reset-gallery");
      if (resetBtn) {
        resetBtn.addEventListener("click", () => {
          this.activeCategory = "all";
          this.searchQuery = "";
          const input = document.getElementById("gallery-search");
          if (input) input.value = "";
          this._renderFilterPills();
          this.render();
        });
      }
      return;
    }

    stateSlot.innerHTML = "";
    grid.innerHTML = "";

    for (const item of filtered) {
      const card = document.createElement("article");
      card.className = "gallery-card";

      card.innerHTML = `
        <button type="button" class="card-media" aria-label="${item.youtube_video_id ? "播放" : "查看"} ${item.title_zh}">
          <img src="${item.image_url}" alt="${item.title_zh}" loading="lazy" decoding="async" />
          ${item.youtube_video_id ? PLAY_BADGE : ""}
          <span class="card-location-tag">${item.city_zh} · ${item.country_zh}</span>
          <span class="card-date-tag tabular">${item.event_date}</span>
        </button>
        <div class="card-body">
          <h3 class="card-title">${item.title_zh}</h3>
          <p class="card-highlight">${item.highlight_zh}</p>
          <div class="card-footer">
            <a class="card-link" href="${item.source_url}" target="_blank" rel="noopener noreferrer">${item.credit || "来源"} ↗</a>
            <button type="button" class="icon-btn btn-sim-3d">同款 3D</button>
          </div>
        </div>
      `;

      const mediaBtn = card.querySelector(".card-media");
      mediaBtn.addEventListener("click", () => this.openModal(item));

      const simBtn = card.querySelector(".btn-sim-3d");
      simBtn.addEventListener("click", () => {
        if (this.onSimulatePreset) this.onSimulatePreset(item.preset_id, item.title_zh);
      });

      grid.appendChild(card);
    }
  }

  _bindModal() {
    const backdrop = document.getElementById("video-modal");
    const closeBtn = document.getElementById("modal-close");
    const altBtn = document.getElementById("modal-alt-angle");
    const simBtn = document.getElementById("modal-sim-3d");

    if (backdrop) {
      backdrop.addEventListener("click", (e) => {
        if (e.target === backdrop) this.closeModal();
      });
    }
    if (closeBtn) {
      closeBtn.addEventListener("click", () => this.closeModal());
    }
    if (altBtn) {
      altBtn.addEventListener("click", () => {
        if (!this.currentModalItem || !this.currentModalItem.alt_video_id) return;
        this.usingAltVideo = !this.usingAltVideo;
        this._loadModalIframe();
      });
    }
    if (simBtn) {
      simBtn.addEventListener("click", () => {
        if (!this.currentModalItem) return;
        const item = this.currentModalItem;
        this.closeModal();
        if (this.onSimulatePreset) this.onSimulatePreset(item.preset_id, item.title_zh);
      });
    }
  }

  openModal(item) {
    this.currentModalItem = item;
    this.usingAltVideo = false;
    const backdrop = document.getElementById("video-modal");
    const titleEl = document.getElementById("modal-title");
    const descEl = document.getElementById("modal-desc");
    const srcEl = document.getElementById("modal-source-link");
    const altBtn = document.getElementById("modal-alt-angle");

    if (titleEl) titleEl.textContent = `${item.title_zh} (${item.city_zh} · ${item.event_date})`;
    if (descEl) descEl.textContent = item.highlight_zh;
    if (srcEl) srcEl.href = item.source_url;
    if (altBtn) {
      altBtn.style.display = item.alt_video_id ? "inline-flex" : "none";
      altBtn.textContent = "切换备用机位";
    }

    this._loadModalIframe();
    if (backdrop) {
      backdrop.classList.add("is-open");
      backdrop.setAttribute("aria-hidden", "false");
    }
  }

  _loadModalIframe() {
    const wrap = document.getElementById("modal-video-wrap");
    const altBtn = document.getElementById("modal-alt-angle");
    if (!wrap || !this.currentModalItem) return;
    if (!this.currentModalItem.youtube_video_id) {
      wrap.innerHTML = `<img src="${this.currentModalItem.image_url}" alt="${this.currentModalItem.title_zh}" />`;
      return;
    }
    const vid = this.usingAltVideo && this.currentModalItem.alt_video_id
      ? this.currentModalItem.alt_video_id
      : this.currentModalItem.youtube_video_id;

    if (altBtn && this.currentModalItem.alt_video_id) {
      altBtn.textContent = this.usingAltVideo ? "切回主视角" : "切换备用机位";
    }

    wrap.innerHTML = `
      <iframe
        src="https://www.youtube-nocookie.com/embed/${vid}?autoplay=1&rel=0"
        title="${this.currentModalItem.title_zh}"
        allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture"
        allowfullscreen
      ></iframe>
    `;
  }

  closeModal() {
    const backdrop = document.getElementById("video-modal");
    const wrap = document.getElementById("modal-video-wrap");
    if (backdrop) {
      backdrop.classList.remove("is-open");
      backdrop.setAttribute("aria-hidden", "true");
    }
    if (wrap) wrap.innerHTML = "";
    this.currentModalItem = null;
  }

  isModalOpen() {
    const backdrop = document.getElementById("video-modal");
    return Boolean(backdrop && backdrop.classList.contains("is-open"));
  }
}
