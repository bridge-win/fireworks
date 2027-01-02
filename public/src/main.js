/** App bootstrap — fireworks.xvis.cc */
import { PyroAudioEngine } from "./engine/audio.js";
import { Fireworks3DEngine } from "./engine/fireworks3d.js";
import { PyroGame } from "./engine/game.js";
import { BellKeeper } from "./ui/bell-keeper.js";
import { RealGallery } from "./ui/gallery.js";
import { PressController } from "./ui/press.js";
import { ScenePicker } from "./ui/scenes.js";
import { PyroStudio } from "./ui/studio.js";

const MENU_MS = 2600, READING_MS = 9000;
const $ = (id) => document.getElementById(id);

function showFatal(title, detail) {
  $("fireworks-canvas-wrap").innerHTML = `
    <div class="state-box stage-error">
      <h3 class="state-title">${title}</h3>
      <p class="state-desc">${detail}</p>
      <button type="button" class="btn-secondary" onclick="location.reload()">重新加载</button>
    </div>`;
}

/** Fire the greeting at the stroke of New Year and Spring Festival. */
function awaitNewYear(contract, onArrive) {
  const pending = [
    { at: new Date(2027, 0, 1).getTime(), rows: ["2027", "新年快乐"] },
    { at: new Date(contract.app.lunar_new_year_2027.date).getTime(), rows: ["2027", "春节快乐"] },
  ].filter((t) => t.at > Date.now());
  setInterval(() => {
    if (pending.length && Date.now() >= pending[0].at) onArrive(pending.shift().rows);
  }, 1000);
}

async function bootstrap() {
  let contract;
  try {
    const res = await fetch("./data/contract.json", { cache: "no-cache" });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    contract = await res.json();
  } catch (err) {
    console.error("Failed to load contract.json:", err);
    showFatal("数据加载失败", "请检查网络后重试。");
    return;
  }

  const { body } = document, touch = matchMedia("(pointer: coarse)").matches;
  const audio = new PyroAudioEngine();
  let scenePicker;
  const engine = new Fireworks3DEngine({
    container: $("fireworks-canvas-wrap"),
    contract,
    audio,
    onSceneError: (scene, err) => {
      console.error(`Failed to load scene ${scene.id}:`, err);
      scenePicker?.failed(scene);
    },
  });
  try {
    engine.init();
  } catch (err) {
    console.error("WebGL2 init failed:", err);
    showFatal("当前浏览器无法启用 3D 夜空", "请开启硬件加速或更换新版浏览器；「实景」仍可浏览。");
  }
  const live = Boolean(engine.world);

  // ---- tabs & gallery (usable even without WebGL) ----
  const panels = { stage: $("panel-stage"), gallery: $("panel-gallery") }, tabs = [...document.querySelectorAll(".tab-btn")];
  const onStage = () => body.dataset.tab === "stage";
  const switchTab = (name) => {
    body.dataset.tab = name;
    for (const btn of tabs) btn.setAttribute("aria-selected", String(btn.dataset.tab === name));
    for (const [key, panel] of Object.entries(panels)) panel.classList.toggle("is-active", key === name);
    if (live) engine.setRunning(name === "stage");
    scrollTo({ top: 0, behavior: "instant" });
    showMenu(name === "stage" ? 0 : MENU_MS);
  };

  // ---- menus: hidden until the pointer reaches an edge or a finger swipes vertically ----
  const drawer = $("studio-drawer"), studioBtn = $("btn-studio");
  const sceneDrawer = $("scene-drawer"), sceneBtn = $("btn-scene"), sceneSearch = $("scene-search");
  const wishForm = $("wish-form"), wishInput = $("wish-input");
  const setDrawer = (open) => {
    drawer.classList.toggle("is-collapsed", !open);
    drawer.inert = !open;
    studioBtn.setAttribute("aria-pressed", String(open));
  };
  const setSceneDrawer = (open) => {
    sceneDrawer.classList.toggle("is-collapsed", !open);
    sceneDrawer.inert = !open;
    sceneBtn.setAttribute("aria-pressed", String(open));
  };
  const setWish = (open) => {
    wishForm.hidden = !open;
    if (open) wishInput.focus();
    else wishInput.blur();
  };
  let menuTimer;
  const panelOpen = () => !drawer.inert || !sceneDrawer.inert || !wishForm.hidden;
  const showMenu = (ms = MENU_MS) => {
    clearTimeout(menuTimer);
    body.classList.toggle("show-menu", ms > 0);
    if (ms > 0) menuTimer = setTimeout(() => {
      if (document.activeElement === wishInput || document.activeElement === sceneSearch) return showMenu();
      showMenu(0);
      setDrawer(false);
      setSceneDrawer(false);
      setWish(false);
    }, !panelOpen() ? ms : READING_MS);
  };
  let pointerTimer;
  addEventListener("pointermove", (e) => {
    clearTimeout(pointerTimer);
    body.classList.remove("is-idle");
    pointerTimer = setTimeout(() => body.classList.add("is-idle"), MENU_MS);
    if (e.pointerType !== "mouse" || !onStage() || e.buttons) return;
    const edgeX = Math.min(180, Math.max(72, innerWidth * 0.1));
    const edgeY = Math.min(140, Math.max(84, innerHeight * 0.1));
    const atEdge = e.clientX < edgeX || e.clientX > innerWidth - edgeX || e.clientY < edgeY || e.clientY > innerHeight - edgeY;
    if (atEdge || e.target.closest(".tab-nav, .dock, .nav-pad, .studio-drawer, .scene-drawer, .wish-card")) {
      showMenu();
      clearTimeout(menuTimer); // stays while the pointer rests here
    } else if (body.classList.contains("show-menu")) {
      if (!panelOpen()) showMenu(500);
      else showMenu();
    }
  }, { passive: true });
  document.documentElement.addEventListener("mouseleave", () => { if (body.classList.contains("show-menu")) showMenu(); });
  addEventListener("focusin", (e) => { if (e.target.matches(":focus-visible") && e.target.closest(".dock, .tab-nav, .nav-pad, .studio-drawer, .scene-drawer, .wish-card")) showMenu(READING_MS); });
  for (const panel of [drawer, sceneDrawer]) {
    panel.addEventListener("scroll", () => { if (!panel.inert) showMenu(); }, { passive: true, capture: true });
    panel.addEventListener("pointerdown", () => showMenu());
  }
  setDrawer(false);
  setSceneDrawer(false);
  for (const btn of tabs) btn.addEventListener("click", () => switchTab(btn.dataset.tab));
  switchTab("stage");

  let studio;
  const gallery = new RealGallery({
    items: contract.gallery,
    onSimulatePreset: (presetId) => {
      if (!live) return;
      switchTab("stage");
      audio.unlock();
      studio.applyPreset(presetId);
    },
  });
  gallery.mount();
  if (!live) return;

  studio = new PyroStudio({ contract, engine, audio });
  studio.mount();

  // ---- 3D prayer scenes (exact picker) ----
  const hint = $("stage-hint");
  let hintTimer;
  const say = (text) => {
    hint.textContent = text;
    hint.classList.add("is-visible");
    clearTimeout(hintTimer);
    hintTimer = setTimeout(() => hint.classList.remove("is-visible"), 5000);
  };
  scenePicker = new ScenePicker({
    contract, engine,
    onSelect: (scene) => {
      setSceneDrawer(false);
      showMenu(0);
      say(`${scene.city_zh} · ${scene.name_zh} · ${scene.blessing_zh}`);
    },
    onNotice: (msg) => say(msg),
  });
  scenePicker.mount();
  scenePicker.select(scenePicker.initialId());
  sceneBtn.addEventListener("click", () => {
    setDrawer(false);
    setWish(false);
    setSceneDrawer(sceneDrawer.inert);
    showMenu();
  });
  $("btn-close-scenes").addEventListener("click", () => setSceneDrawer(false));

  // ---- wishes ----
  const sendWish = (text) => {
    setWish(false);
    showMenu(0);
    audio.unlock();
    engine.grandSalvo([text]);
  };
  wishForm.addEventListener("submit", (e) => {
    e.preventDefault();
    const text = wishInput.value.replace(/\s+/g, "") || "岁岁平安";
    wishInput.value = "";
    sendWish(text);
  });
  $("wish-chips").replaceChildren(...contract.blessing_messages.slice(0, 6).map((text) => {
    const chip = document.createElement("button");
    chip.type = "button";
    chip.className = "chip";
    chip.textContent = text;
    chip.addEventListener("click", () => sendWish(text));
    return chip;
  }));
  $("btn-wish").addEventListener("click", () => {
    setDrawer(false);
    setSceneDrawer(false);
    setWish(true);
    showMenu();
  });
  studioBtn.addEventListener("click", () => {
    setWish(false);
    setSceneDrawer(false);
    setDrawer(drawer.inert);
    showMenu();
  });
  $("btn-close-studio").addEventListener("click", () => setDrawer(false));

  // ---- optional blessing chain game + Yongle Bell ----
  let keeper;
  const game = new PyroGame({
    engine, audio,
    onToast: (msg) => say(msg),
    onBellZone: () => keeper.strikeByHand(0.95),
  });
  game.setEnabled(false); // default pure scenic stage; toggle on in 选烟花 → 细调
  engine.game = game;
  $("toggle-game").addEventListener("change", (e) => {
    game.setEnabled(e.target.checked);
    if (e.target.checked) say("祈福连爆已开启 · 点划星弹蓄力撞大钟");
  });

  keeper = new BellKeeper({
    engine, audio, blessings: contract.blessing_messages,
    onStrike: (power) => game.onBellStrike(power),
  });
  const bellBtn = $("btn-bell");
  $("toggle-bell").addEventListener("change", (e) => { keeper.setAuto(e.target.checked); });
  const visitBell = (on) => {
    engine.besideBell = on;
    bellBtn.setAttribute("aria-pressed", String(on));
    bellBtn.textContent = on ? "看烟花" : "敲钟";
    if (on) say(keeper.auto ? `点一下大钟祈福 · 下次钟鸣 ${keeper.upcoming}` : "点一下大钟祈福");
  };
  bellBtn.addEventListener("click", () => {
    audio.unlock();
    visitBell(!engine.besideBell);
    showMenu(500);
  });
  const defaultHint = touch ? "点夜空放烟花 · 双指捏合前进后退 · 上下滑动打开菜单" : "点夜空放烟花 · 滚轮或 WASD 前进后退 · 右键环视";
  const tapSoundHint = "轻点屏幕开启声音并放烟花";
  say(defaultHint);

  audio.onStateChange = (ready) => {
    if (ready && hint.textContent === tapSoundHint) hint.classList.remove("is-visible");
  };
  audio.unlock();
  setTimeout(() => {
    if (audio.enabled && !audio.ready && onStage() && !panelOpen()) say(tapSoundHint);
  }, 250);

  const press = new PressController({
    surface: engine.container, engine, audio, game,
    onBellPull: (power) => engine.bell.draw(power),
    onBellRelease: (power) => keeper.strikeByHand(power),
    onEdgeSwipe: () => showMenu(),
  });
  // Floating glass Walk Pad: tap or hold to walk forward/back/left/right, center resets view
  const navPad = $("nav-pad");
  const stopPad = () => {
    press.setPad(null);
    for (const b of navPad.querySelectorAll(".is-held")) b.classList.remove("is-held");
  };
  for (const btn of navPad.querySelectorAll("[data-move]")) {
    const dir = btn.dataset.move;
    btn.addEventListener("pointerdown", (e) => {
      e.preventDefault();
      btn.setPointerCapture?.(e.pointerId);
      btn.classList.add("is-held");
      press.setPad(dir);
      engine.move(dir === "forward" ? { forward: 6 } : dir === "back" ? { forward: -6 } : dir === "left" ? { right: -5 } : { right: 5 });
      showMenu(READING_MS);
    });
    for (const ev of ["pointerup", "pointercancel", "lostpointercapture"]) btn.addEventListener(ev, () => { stopPad(); showMenu(); });
  }
  $("btn-reset-view").addEventListener("click", (e) => {
    e.currentTarget.blur();
    engine.resetView();
    showMenu();
    say("已复位视角");
  });
  engine.container.addEventListener("pointerdown", () => {
    hint.classList.remove("is-visible");
    showMenu(0);
    setDrawer(false);
    setSceneDrawer(false);
    setWish(false);
  });
  for (const type of ["touchstart", "touchend", "pointerdown", "click", "keydown"]) {
    addEventListener(type, () => { if (audio.enabled) audio.unlock(); }, { passive: true, capture: true });
  }
  const resumeAudio = () => { if (!document.hidden && audio.enabled) audio.unlock(); };
  document.addEventListener("visibilitychange", resumeAudio);
  addEventListener("pageshow", resumeAudio);
  document.addEventListener("WeixinJSBridgeReady", () => { if (audio.enabled) audio.unlock(); }, { once: true });

  // ---- preferences ----
  const sound = $("toggle-sound"), calm = $("toggle-calm");
  sound.addEventListener("change", () => audio.setEnabled(sound.checked));
  const applyCalm = () => {
    document.documentElement.dataset.calm = String(calm.checked);
    engine.updateConfig({ calmMode: calm.checked });
  };
  calm.checked = matchMedia("(prefers-reduced-motion: reduce)").matches;
  calm.addEventListener("change", applyCalm);
  applyCalm();

  awaitNewYear(contract, (rows) => engine.grandSalvo(rows));

  addEventListener("keydown", (e) => {
    if (e.key === "Escape") {
      if (gallery.isModalOpen()) gallery.closeModal();
      else if (panelOpen()) {
        setDrawer(false);
        setSceneDrawer(false);
        setWish(false);
      } else if (engine.besideBell) visitBell(false);
      return;
    }
    if (e.target.matches("input, textarea") || e.metaKey || e.ctrlKey || e.altKey) return;
    if (e.code === "Space" && onStage() && !e.target.closest("button, input, summary")) {
      e.preventDefault();
      if (!e.repeat) engine.grandSalvo(null);
    } else if (e.key.toLowerCase() === "g") switchTab(onStage() ? "gallery" : "stage");
    else if (e.key.toLowerCase() === "m") sound.click();
    else if (e.key.toLowerCase() === "n" && onStage()) scenePicker.next();
  });
}

bootstrap();
