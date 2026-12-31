/** App bootstrap — fireworks.xvis.cc */
import { PyroAudioEngine } from "./engine/audio.js";
import { Fireworks3DEngine } from "./engine/fireworks3d.js";
import { BellKeeper } from "./ui/bell-keeper.js";
import { RealGallery } from "./ui/gallery.js";
import { PressController } from "./ui/press.js";
import { PyroStudio } from "./ui/studio.js";

const IDLE_MS = 2600;
const $ = (id) => document.getElementById(id);

function showFatal(title, detail) {
  $("fireworks-canvas-wrap").innerHTML = `
    <div class="state-box stage-error">
      <h3 class="state-title">${title}</h3>
      <p class="state-desc">${detail}</p>
      <button type="button" class="btn-secondary" onclick="location.reload()">重新加载</button>
    </div>`;
}

function startCountdown(contract, onArrive) {
  const spring = contract.app.lunar_new_year_2027;
  const targets = [
    { at: new Date(2027, 0, 1).getTime(), label: "距 2027 跨年", rows: ["2027", "新年快乐"] },
    { at: new Date(spring.date).getTime(), label: `距${spring.zodiac_zh}春节`, rows: ["2027", "春节快乐"] },
  ];
  const pad = (n) => String(n).padStart(2, "0");
  let target = targets.find((t) => t.at > Date.now());
  const tick = () => {
    if (target && Date.now() >= target.at) {
      onArrive(target.rows);
      target = targets.find((t) => t.at > Date.now());
    }
    if (!target) {
      $("countdown-label").parentElement.hidden = true;
      return;
    }
    const s = Math.floor((target.at - Date.now()) / 1000), days = Math.floor(s / 86400);
    $("countdown-label").textContent = target.label;
    $("countdown-value").textContent = `${days ? `${days}天 ` : ""}${pad(Math.floor(s / 3600) % 24)}:${pad(Math.floor(s / 60) % 60)}:${pad(s % 60)}`;
  };
  tick();
  setInterval(tick, 1000);
}

async function bootstrap() {
  let contract;
  try {
    const res = await fetch("./data/contract.json");
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    contract = await res.json();
  } catch (err) {
    console.error("Failed to load contract.json:", err);
    showFatal("数据加载失败", "请检查网络后重试。");
    return;
  }

  const { body } = document;
  const nowPlaying = $("now-playing"), toast = $("wish-toast");
  let toastTimer;
  const showWish = (text) => {
    toast.textContent = text;
    toast.classList.add("is-visible");
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => toast.classList.remove("is-visible"), 4200);
  };

  const audio = new PyroAudioEngine();
  const engine = new Fireworks3DEngine({
    container: $("fireworks-canvas-wrap"),
    contract,
    audio,
    onNowPlaying: (shell) => {
      nowPlaying.firstElementChild.textContent = `${shell.name_zh} · ${shell.origin_zh}`;
      nowPlaying.lastElementChild.textContent = shell.blessing_zh;
    },
  });
  try {
    engine.init();
  } catch (err) {
    console.error("WebGL2 init failed:", err);
    showFatal("当前浏览器无法启用 3D 夜空", "请开启硬件加速或更换新版浏览器；上方「实景」仍可浏览。");
  }
  const live = Boolean(engine.bell);

  // ---- tabs & gallery (usable even without WebGL) ----
  const panels = { stage: $("panel-stage"), gallery: $("panel-gallery") };
  const switchTab = (name) => {
    for (const btn of document.querySelectorAll(".tab-btn")) btn.setAttribute("aria-selected", String(btn.dataset.tab === name));
    for (const [key, panel] of Object.entries(panels)) panel.classList.toggle("is-active", key === name);
    if (live) engine.setRunning(name === "stage");
    scrollTo({ top: 0, behavior: "instant" });
    wake();
  };
  for (const btn of document.querySelectorAll(".tab-btn")) btn.addEventListener("click", () => switchTab(btn.dataset.tab));

  // ---- auto-hide every control once the visitor stops touching or moving ----
  const drawer = $("studio-drawer"), drawerToggle = $("btn-toggle-studio");
  const setDrawer = (open) => {
    drawer.classList.toggle("is-collapsed", !open);
    drawer.inert = !open;
    drawerToggle.setAttribute("aria-pressed", String(open));
  };
  setDrawer(false);
  let idleTimer;
  const wake = () => {
    body.classList.remove("is-idle");
    clearTimeout(idleTimer);
    idleTimer = setTimeout(() => {
      const typing = document.activeElement?.matches("input[type=text], input[type=search]");
      if (typing || !panels.stage.classList.contains("is-active")) return wake();
      setDrawer(false);
      body.classList.add("is-idle");
    }, IDLE_MS);
  };
  for (const type of ["pointermove", "pointerdown", "keydown", "wheel", "focusin"]) addEventListener(type, wake, { passive: true });
  drawer.addEventListener("scroll", wake, { passive: true, capture: true });
  wake();

  let studio;
  const gallery = new RealGallery({
    items: contract.gallery,
    onSimulatePreset: (presetId, title) => {
      if (!live) return;
      switchTab("stage");
      audio.unlock();
      studio.applyPreset(presetId, { firePreview: true });
      showWish(`${title} · 同款烟花`);
    },
  });
  gallery.mount();
  if (!live) return;

  studio = new PyroStudio({
    contract, engine, audio,
    onWish: (text) => {
      setDrawer(false);
      engine.grandSalvo([text]);
      showWish(`心愿已升空：${text}`);
    },
  });
  studio.mount();

  const keeper = new BellKeeper({ engine, audio, blessings: contract.blessing_messages });
  $("toggle-bell").addEventListener("change", (e) => { keeper.auto = e.target.checked; });
  new PressController({
    surface: engine.container, igniteButton: $("btn-ignite"), engine, audio,
    onBellPull: (power) => engine.bell.draw(power),
    onBellRelease: (power) => keeper.strikeByHand(power),
  });
  addEventListener("pointerdown", () => setTimeout(() => $("stage-hint").classList.add("is-hidden"), 6000), { once: true });
  for (const type of ["pointerdown", "keydown", "touchend"]) addEventListener(type, () => audio.unlock(), { passive: true });

  // ---- buttons ----
  $("btn-salvo").addEventListener("click", () => engine.grandSalvo(["2027", contract.blessing_messages[engine.blessing++ % contract.blessing_messages.length]]));
  $("btn-quick-wish").addEventListener("click", () => {
    setDrawer(true);
    $("wish-input").focus();
  });
  drawerToggle.addEventListener("click", () => setDrawer(drawer.classList.contains("is-collapsed")));
  $("btn-close-studio").addEventListener("click", () => setDrawer(false));

  const soundBtn = $("btn-sound");
  soundBtn.addEventListener("click", () => {
    audio.setEnabled(!audio.enabled);
    soundBtn.setAttribute("aria-pressed", String(audio.enabled));
    soundBtn.querySelector("span").textContent = audio.enabled ? "音效开" : "已静音";
  });

  const calm = $("toggle-calm");
  const applyCalm = () => {
    document.documentElement.dataset.calm = String(calm.checked);
    engine.updateConfig({ calmMode: calm.checked });
  };
  calm.checked = matchMedia("(prefers-reduced-motion: reduce)").matches;
  calm.addEventListener("change", applyCalm);
  applyCalm();

  startCountdown(contract, (rows) => engine.grandSalvo(rows));

  addEventListener("keydown", (e) => {
    if (e.target.matches("input[type=text], input[type=search]")) return;
    const onStage = panels.stage.classList.contains("is-active");
    if (e.key === "Escape") {
      if (gallery.isModalOpen()) gallery.closeModal();
      else setDrawer(false);
    } else if (e.code === "Space" && onStage && !e.target.closest("button")) {
      e.preventDefault();
      if (!e.repeat) engine.grandSalvo(null);
    } else if (e.key.toLowerCase() === "g") switchTab(onStage ? "gallery" : "stage");
    else if (e.key.toLowerCase() === "m") soundBtn.click();
  });

  if (new URLSearchParams(location.search).has("debug")) window.__stage = { engine, audio, keeper, studio };
}

bootstrap();
