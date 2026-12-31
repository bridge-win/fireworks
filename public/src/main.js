/**
 * App Bootstrap & Orchestration — fireworks.xvis.cc
 */

import { PyroAudioEngine } from "./engine/audio.js";
import { Fireworks3DEngine } from "./engine/fireworks3d.js";
import { PyroStudio } from "./ui/studio.js";
import { RealGallery } from "./ui/gallery.js";

async function bootstrap() {
  const galleryState = document.getElementById("gallery-state");
  let contract;

  try {
    const res = await fetch("./data/contract.json");
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    contract = await res.json();
  } catch (err) {
    if (galleryState) {
      galleryState.innerHTML = `
        <div class="state-box">
          <h3 class="state-title">数据加载失败</h3>
          <p class="state-desc">无法读取 contract.json，请检查网络连接或本地服务器配置。</p>
          <button type="button" class="btn-secondary" onclick="location.reload()">重试加载</button>
        </div>
      `;
    }
    console.error("Failed to load contract.json:", err);
    return;
  }

  const audio = new PyroAudioEngine();
  const stageWrap = document.getElementById("fireworks-canvas-wrap");
  const themeEl = document.getElementById("telemetry-theme");
  const statsEl = document.getElementById("telemetry-stats");
  const wishToast = document.getElementById("wish-toast");
  const hintEl = document.getElementById("stage-hint");

  let wishTimer = null;
  const showWish = (msg) => {
    if (!wishToast) return;
    wishToast.textContent = `✦ ${msg}`;
    wishToast.classList.add("is-visible");
    clearTimeout(wishTimer);
    wishTimer = setTimeout(() => wishToast.classList.remove("is-visible"), 4200);
  };

  const engine = new Fireworks3DEngine({
    container: stageWrap,
    contract,
    audio,
    onStats: ({ particles, launched, renderer }) => {
      if (statsEl) {
        statsEl.textContent = `${renderer} · 粒子 ${particles.toLocaleString()} · 已升空 ${launched}`;
      }
    },
  });

  await engine.init();

  const studio = new PyroStudio({
    contract,
    engine,
    audio,
    onThemeChange: (name) => {
      if (themeEl) themeEl.textContent = name;
    },
    onWish: showWish,
  });
  studio.mount();

  // Hide initial click hint after first interaction
  stageWrap.addEventListener(
    "pointerdown",
    () => {
      if (hintEl) hintEl.classList.add("is-hidden");
    },
    { once: true },
  );

  // Two-Tab Switcher
  const tabBtns = document.querySelectorAll(".tab-btn");
  const tabPanels = {
    stage: document.getElementById("panel-stage"),
    gallery: document.getElementById("panel-gallery"),
  };

  const switchTab = (tabName) => {
    tabBtns.forEach((btn) => {
      const active = btn.dataset.tab === tabName;
      btn.setAttribute("aria-selected", String(active));
    });
    tabPanels.stage.classList.toggle("is-active", tabName === "stage");
    tabPanels.gallery.classList.toggle("is-active", tabName === "gallery");
    engine.setRunning(tabName === "stage");
    if (tabName === "gallery") {
      window.scrollTo({ top: 0, behavior: "instant" });
    }
  };

  tabBtns.forEach((btn) => {
    btn.addEventListener("click", () => switchTab(btn.dataset.tab));
  });

  // Tab 2: Real Fireworks Gallery
  const gallery = new RealGallery({
    items: contract.gallery,
    onSimulatePreset: (presetId, titleZh) => {
      switchTab("stage");
      audio.unlock();
      studio.applyPreset(presetId, { firePreview: true });
      showWish(`正在 3D 舞台模拟「${titleZh}」同款焰火氛围`);
    },
  });
  gallery.mount();

  // Floating Dock Actions
  const salvoBtn = document.getElementById("btn-salvo");
  if (salvoBtn) {
    salvoBtn.addEventListener("click", () => {
      engine.triggerGrandSalvo("2027");
      showWish("2027 祈福齐射 · 愿新的一年万事顺遂、平安喜乐");
    });
  }

  // Quick-Launch Signature Shells Bar
  document.querySelectorAll(".quick-pill").forEach((btn) => {
    btn.addEventListener("click", () => {
      audio.unlock();
      if (btn.dataset.quickText) {
        engine.launchTextShell(btn.dataset.quickText, { x: 0, y: 24, z: -2 });
        showWish(`点亮 ${btn.dataset.quickText} 专属祈福字幕弹`);
      } else if (btn.dataset.quickShell) {
        engine.launchAtTarget(
          { x: (Math.random() - 0.5) * 18, y: 22 + Math.random() * 6, z: -4 },
          { shellId: btn.dataset.quickShell, isMega: true, instant: false },
        );
      }
    });
  });

  const wishQuickBtn = document.getElementById("btn-quick-wish");
  const drawer = document.getElementById("studio-drawer");
  const studioToggleBtn = document.getElementById("btn-toggle-studio");

  const setDrawerOpen = (open) => {
    drawer.classList.toggle("is-collapsed", !open);
    studioToggleBtn.setAttribute("aria-pressed", String(open));
  };

  if (studioToggleBtn) {
    studioToggleBtn.addEventListener("click", () => {
      const isCollapsed = drawer.classList.contains("is-collapsed");
      setDrawerOpen(isCollapsed);
    });
  }

  const drawerCloseBtn = document.getElementById("btn-close-studio");
  if (drawerCloseBtn) {
    drawerCloseBtn.addEventListener("click", () => setDrawerOpen(false));
  }

  if (wishQuickBtn) {
    wishQuickBtn.addEventListener("click", () => {
      setDrawerOpen(true);
      const input = document.getElementById("wish-input");
      if (input) setTimeout(() => input.focus(), 160);
    });
  }

  // 3D Cinematic Orbit Tour Toggle
  const orbitBtn = document.getElementById("btn-orbit");
  let orbitOn = false;
  if (orbitBtn) {
    orbitBtn.addEventListener("click", () => {
      orbitOn = !orbitOn;
      engine.updateConfig({ orbitTour: orbitOn });
      orbitBtn.setAttribute("aria-pressed", String(orbitOn));
    });
  }

  // Sound Mute Toggle
  const soundBtn = document.getElementById("btn-sound");
  let soundOn = true;
  if (soundBtn) {
    soundBtn.addEventListener("click", () => {
      audio.unlock();
      soundOn = !soundOn;
      audio.setEnabled(soundOn);
      soundBtn.setAttribute("aria-pressed", String(soundOn));
      soundBtn.querySelector("span").textContent = soundOn ? "音效开" : "已静音";
    });
  }

  // Calm Mode Toggle (Stilva Design Invariant)
  const calmBtn = document.getElementById("btn-calm");
  const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  let calmOn = reducedMotion;
  const syncCalm = () => {
    document.documentElement.dataset.calm = calmOn ? "true" : "false";
    engine.updateConfig({ calmMode: calmOn });
    if (calmBtn) {
      calmBtn.setAttribute("aria-pressed", String(calmOn));
    }
  };
  syncCalm();
  if (calmBtn) {
    calmBtn.addEventListener("click", () => {
      calmOn = !calmOn;
      syncCalm();
    });
  }

  // Live 2027 New Year / Fire Goat Lunar New Year Countdown (tabular-nums)
  const countdownLabel = document.getElementById("countdown-label");
  const countdownVal = document.getElementById("countdown-value");
  const nye2027 = new Date("2027-01-01T00:00:00").getTime();
  const lny2027 = new Date(contract.app.lunar_new_year_2027.date).getTime();

  const updateCountdown = () => {
    const now = Date.now();
    let target = nye2027;
    let label = "距 2027 跨年";
    if (now >= nye2027) {
      target = lny2027;
      label = `距 ${contract.app.lunar_new_year_2027.zodiac_zh}春节`;
    }
    const diff = Math.max(0, target - now);
    const days = Math.floor(diff / 86400000);
    const hrs = Math.floor((diff % 86400000) / 3600000);
    const mins = Math.floor((diff % 3600000) / 60000);
    const secs = Math.floor((diff % 60000) / 1000);
    const pad = (n) => String(n).padStart(2, "0");

    if (countdownLabel) countdownLabel.textContent = label;
    if (countdownVal) {
      countdownVal.textContent =
        days > 0
          ? `${days}天 ${pad(hrs)}:${pad(mins)}:${pad(secs)}`
          : `${pad(hrs)}:${pad(mins)}:${pad(secs)}`;
    }
  };
  updateCountdown();
  setInterval(updateCountdown, 1000);

  // Idle UI Auto-Hide (hide all menus after 3.5s without touch/mouse/scroll/key on stage tab)
  const appShell = document.querySelector(".app-shell");
  let idleTimer = null;
  const IDLE_HIDE_MS = 3500;

  const isTyping = () => {
    const tag = document.activeElement?.tagName;
    return tag === "INPUT" || tag === "TEXTAREA";
  };

  const canAutoHide = () =>
    tabPanels.stage.classList.contains("is-active") &&
    drawer.classList.contains("is-collapsed") &&
    !gallery.isModalOpen() &&
    !isTyping();

  const scheduleIdleHide = () => {
    clearTimeout(idleTimer);
    if (!appShell) return;
    if (!canAutoHide()) {
      appShell.classList.remove("is-ui-hidden");
      return;
    }
    idleTimer = setTimeout(() => {
      if (canAutoHide()) {
        appShell.classList.add("is-ui-hidden");
      }
    }, IDLE_HIDE_MS);
  };

  const wakeUI = () => {
    if (!appShell) return;
    appShell.classList.remove("is-ui-hidden");
    scheduleIdleHide();
  };

  ["pointermove", "pointerdown", "touchstart", "touchmove", "wheel", "keydown"].forEach((evt) => {
    window.addEventListener(evt, wakeUI, { passive: true });
  });

  tabBtns.forEach((btn) => btn.addEventListener("click", wakeUI));
  if (studioToggleBtn) studioToggleBtn.addEventListener("click", wakeUI);
  if (drawerCloseBtn) drawerCloseBtn.addEventListener("click", wakeUI);

  scheduleIdleHide();

  // Keyboard Shortcuts
  window.addEventListener("keydown", (e) => {
    if (e.target.tagName === "INPUT" || e.target.tagName === "TEXTAREA") return;
    if (e.key === "Escape") {
      if (gallery.isModalOpen()) {
        gallery.closeModal();
      } else if (!drawer.classList.contains("is-collapsed")) {
        setDrawerOpen(false);
      }
    } else if (e.code === "Space" && tabPanels.stage.classList.contains("is-active")) {
      e.preventDefault();
      engine.triggerGrandSalvo();
    } else if (e.key.toLowerCase() === "g") {
      const next = tabPanels.stage.classList.contains("is-active") ? "gallery" : "stage";
      switchTab(next);
    } else if (e.key.toLowerCase() === "m") {
      if (soundBtn) soundBtn.click();
    }
  });
}

bootstrap();
