# SPEC.md — fireworks.xvis.cc

> Implementation-ready technical specification for the 3D fireworks stage, Yongle Bell, real-world gallery, and the phased upgrade to true 360° 3D Gaussian Splatting (`splat3d`) prayer landmarks. See `RESEARCH_3D_SCENES.md` for full data-source and model benchmarks.

---

## 1. Product & Architecture Invariants (Must Never Regress)

1. **Real first:** Every stage background is grounded in real-world capture—360° HDRI panoramas (`pano360`), depth-sculpted photos (`relief3d`), or true 360° 3D Gaussian Splats (`splat3d`). Sounds are real recordings; effects imitate real shells. No synthesised sound, drawn cartoon cities, glow rings, or decorative extras.
2. **Global prayer scenes & exact picker:** Curated real prayer/blessing landmarks (**>= 15 China**, **>= 10 International**, currently 16 + 16 = 32), directly selectable from the floating glass Scene Picker (`#scene-drawer`, opened via `换景`) with region filters (`全部` / `中国祈福` / `海外祈福`), search, lazy thumbnails, URL `?scene=<id>`, and `localStorage` persistence.
3. **Two tabs:** Full-viewport 3D stage (`烟花`) and real-world fireworks gallery (`实景`, verified videos + credited photos).
4. **The sky is never empty:** Without input, every shell launches in strict rotation, with periodic `"2027"` + blessing sky text and small finales.
5. **Tap = launch:** Tapping anywhere on the sky launches a shell bursting at the pointer; pressure or hold time controls burst size. Never add a launch button.
6. **Free-roam 3D navigation & hidden menus:** Scroll wheel, two-finger pinch, `W/A/S/D` or arrow keys, `Q/E` elevation, `R` reset, and the auto-hiding floating glass Walk Pad (`#nav-pad`) move smoothly inside the 3D scene; right/middle/`Shift`-drag or two-finger drag orbits. Menus remain hidden at rest until edge hover or vertical touch swipe reveals the tab pill, exact four dock buttons (`敲钟`, `换景`, `许愿`, `选烟花`), and Walk Pad.
7. **Everything is audible:** Each shell has a launch blast and burst, never an ascent sound. Automatic shells obey speed of sound.
8. **Yongle Bell:** Stands in the 3D world; camera glides beside it on `敲钟`. Sways `< 0.5°`, ducks fireworks audio, stays in frame during orbit. Rings automatically on each hour (`1`), odd-hour 时辰 (`3`), 05:00 dawn / 19:00 dusk (`18`), exact solar-term moments (`24`), and New Year / Spring Festival midnight (`108`), with festival/solar-term naming all day.
9. **Portable runtime & budgets:**
   - Core app JS + CSS (`public/src/**`, `public/styles/**`) must remain **< 60 KB gzipped** (`scripts/check_invariants.sh`).
   - Third-party engines (`three.module.min.js`, `spark.module.min.js`) live under `public/vendor/` via `<script type="importmap">` (self-hosted, no runtime CDN).
   - Large binary 3DGS assets (`.spz` / `.glb`) may be served from Cloudflare R2 (`scenes.fireworks.xvis.cc`) or local `public/scenes/` during development.
   - Repo doc budget: **<= 5 `.md` files**; `AGENTS.md <= 80 lines & <= 12 KB`.
10. **Graceful degradation:** Resolution adapts to frame rate; mobile caps splat budget & loads 4K panoramas only; without WebGL2, stage displays a clear fallback and gallery remains functional.

---

## 2. Deep Audit of Current Baseline (`commit 8f850bc`)

### 2.1 Engine Baseline
- **GPU Pyrotechnics (`public/src/engine/pyro.js`):** Stateless GPU instanced stars, ribbon streaks, shed embers, and low-density wisps (`FLASHES = 6` dynamic point lights). Linear drag + gravity solved in closed form in the vertex shader; zero per-particle CPU loop.
- **HDR Post-Processing (`public/src/engine/post.js`):** `HalfFloatType` render target → soft-knee thresholded (`th = 1.05, knee = 0.50`) 6-level dual-filter bloom → clamped Contrast-Adaptive Sharpening (`sharpSample`, `uSharp = 0.36`) → filmic tone mapping + dithering.
- **World Renderer (`public/src/engine/world.js`):** Currently supports `pano360` (`bund`) and `relief3d` (31 single-view depth-displaced photos).

### 2.2 Critical Gaps Verified in Audit
1. **3D Scene Data Completeness (`0 / 32` true walkable 3D landmarks):**
   - `1 / 32` (`bund`) is a 360° upper-hemisphere panorama (`pano360`, 4K/8K) — seamless 360° look, but buildings are at infinity with no walk-around 3D parallax or solid ground plane.
   - `31 / 32` are single-view 2.5D photos (`relief3d`, 2560px wide, 60–90° FOV). Walking sideways/backward (`walkX`, `walkZ`) plus orbiting exits `[0, 1]` UV space, causing horizontal border-clamping smears (`RELIEF_FRAG`).
   - High-horizon photos (`seoul` `0.85`, `yangon` `0.78`, `sagrada_familia` `0.76`, `singapore` `0.76`, `blue_mosque` `0.74`) have only 15–26% ground pixels and cannot support looking down at a walkable plaza.
2. **Camera & Fireworks-Game Interaction Gaps (Benchmark: *Fireworks Mania*):**
   - Camera currently floats at `y = 7` (~21m high) and `lookAt()` stays anchored near origin `(0, lookY, 0)` instead of true eye-level first-person look.
   - `targetPitch` is clamped to `[-0.18, +0.95]`, preventing the player from looking down at their feet (`-68°`) to place fireworks or looking straight up at zenith (`+85°`) to watch bursts directly overhead.
   - No physical walkable ground surface (`y = 0`), no sprint/run-away physics, no 3D placeable ground mortars/cakes, no burning fuse spark/audio countdown (`fuse.mp3`).

---

## 3. Target Architecture: True 360° Real-World 3D (`splat3d`)

```mermaid
flowchart TD
  subgraph Offline["Offline 3D Asset Pipeline (Build-Time Only)"]
    S1["Public CC Scans\n(Sketchfab / Polycam / OpenHeritage3D)"] --> CLEAN["SuperSplat Cleanup\n(Remove Sky Floaters + Night Relight)"]
    S2["Multi-View Photos / Drone Video\n(10-512 frames per landmark)"] --> GEN["World Labs Atlas API (posedImages2Splats)\nor Self-Hosted HY-World 2.0 / VGGT+3DGS"]
    GEN --> CLEAN
    GEN --> COL["Low-Poly Depth Collider (.glb)\n(splats2Mesh / decimated < 15k tris)"]
    CLEAN --> SPZ["Compressed .spz / .sog\nDesktop <= 2M splats (~8-14 MB)\nMobile <= 650k splats (~3-5 MB)"]
  end

  subgraph Hosting["Static & Edge Delivery"]
    SPZ --> R2["Cloudflare R2 Bucket\n(Immutable Cache + CORS)"]
    COL --> R2
    CONT["shared/contract.json\n(Single Source of Truth)"] --> CF["Cloudflare Workers Static Assets\n(public/ + public/vendor/spark)"]
  end

  subgraph Runtime["Browser WebGL2 Stage (Three.js)"]
    R2 --> NW["NightWorld (world.js)\nModes: pano360 | relief3d | splat3d"]
    CF --> NW
    NW --> SKY["360° Starlit Sky Dome\n(renderOrder -10)"]
    NW --> DEPTH["Depth-Only Collider Prepass\n(colorWrite:false, depthWrite:true)"]
    NW --> SPARK["Spark.js SplatMesh (LoD)\n(True 360° 3D Landmark)"]
    DEPTH --> PYRO["PyroSystem (pyro.js)\nDepth-Tested Against Landmark"]
    SPARK --> POST["HdrPipeline (post.js)\nThreshold Bloom + CAS"]
    PYRO --> POST
    BELL["YongleBell (bell.js)\nPMREM Env + Physics"] --> POST
  end
```

---

## 4. Phased Implementation Plan & Exact Contracts

### Phase P0 — Immediate `relief3d` Zero-Smear Boundary Fix (No New Dependencies)

**Goal:** Eliminate edge-clamping smears on all 31 existing `relief3d` scenes during walk/strafe/orbit before `splat3d` assets roll out.

**Target files:**
- `public/src/engine/world.js`
- `public/src/engine/fireworks3d.js`

**Required changes:**
1. **Dynamic UV-safe camera bounds (`NightWorld.clampCamera`):**
   - In `world.js`, compute exact horizontal/vertical frustum reach at the current camera position `(walkX, walkY, walkZ)` against the radius-360 dome:
     - When `walkZ > 0` (backing away), the effective horizontal half-angle expands by `atan(tan(halfView) * (R + dist + walkZ) / R)`.
     - When `walkX != 0`, horizontal shift consumes `atan(abs(walkX) / (R + dist + walkZ))` of available photo azimuth.
   - Expose `world.bounds(dist, walkZ)` returning `{ yawLimit, maxWalkX, minWalkZ, maxWalkZ }` so `Fireworks3DEngine.move()` and `_moveCamera()` clamp `targetWalkX`, `targetWalkZ`, and `targetYaw` strictly inside valid photo UVs (`[0.02, 0.98]`).
2. **Hard shader guard (`RELIEF_FRAG`):**
   - Never clamp-stretch solid/architecture pixels outside `[0.01, 0.99]`. If `uv.x < 0.01 || uv.x > 0.99`, smoothly feather alpha/color into the ambient night horizon gradient (`mix(photo, horizonSky, smoothstep(0.01, -0.02, min(uv.x, 1.0 - uv.x)))`) rather than repeating edge columns.
3. **Exit gate (P0):**
   - Automated Playwright test sweeping `targetYaw = ±99`, `walkX = ±99`, `walkZ = ±99` on `sagrada_familia`, `lhasa`, `blue_mosque`, `dayanta` confirms zero horizontal edge-smear bands on both `390×844` and `1440×900`.

---

### Phase P1 — True 360° 3D Gaussian Splatting Engine (`mode: "splat3d"`)

**Goal:** Enable full 360° walk-around photorealistic 3D scenes natively inside Three.js without regressing fireworks performance, bell interactions, or the `< 60 KB` local JS+CSS bundle gate.

#### 4.1 Vendoring & Import Map
- Vendor Spark.js (`@sparkjsdev/spark`, MIT license) into `public/vendor/spark.module.min.js` (and companion `.wasm` if required by the pinned version; keep all files self-hosted with zero runtime CDN calls).
- Vendor `GLTFLoader` minimal subset (or Three.js `addons/loaders/GLTFLoader.js` + `DRACOLoader` if colliders are Draco-compressed) under `public/vendor/` so `public/src/**` stays well under the 60 KB gzipped budget.
- Update `<script type="importmap">` in `public/index.html`:
  ```json
  {
    "imports": {
      "three": "./vendor/three.module.min.js",
      "spark": "./vendor/spark.module.min.js"
    }
  }
  ```

#### 4.2 Single Source of Truth Schema (`shared/contract.json`)
Add `mode: "splat3d"` scene entries while keeping `pano360` and `relief3d` backward-compatible:

```json
{
  "id": "sagrada_familia",
  "mode": "splat3d",
  "scope": "global",
  "city_zh": "巴塞罗那",
  "city_en": "Barcelona",
  "country_zh": "西班牙",
  "name_zh": "圣家堂",
  "name_en": "Sagrada Família",
  "blessing_zh": "百年光影 · 梦想成真",
  "desc_zh": "高迪光影圣殿在夜空下闪耀，祈愿所念皆成真",
  "thumb_url": "scenes/sagrada_familia-thumb.webp",
  "splat_url": "https://scenes.fireworks.xvis.cc/sagrada_familia-hd.spz",
  "splat_mobile_url": "https://scenes.fireworks.xvis.cc/sagrada_familia-mobile.spz",
  "collider_url": "https://scenes.fireworks.xvis.cc/sagrada_familia-collider.glb",
  "transform": {
    "position": [0, 0, -45],
    "rotation": [3.14159265, 0, 0],
    "scale": 1.0
  },
  "camera_home": {
    "x": 0,
    "y": 7,
    "z": 90,
    "look_y": 30,
    "yaw": 0
  },
  "walk_bounds": {
    "radius": 140,
    "min_y": 2.2,
    "max_y": 55,
    "min_clearance": 14
  },
  "night_grade": {
    "exposure": 0.78,
    "tint": [0.84, 0.90, 1.04],
    "flash_response": 0.35
  },
  "water": {
    "enabled": false,
    "y": 0
  },
  "sky_tint": "#070B16",
  "credit": "Author / Source · CC BY 4.0",
  "license": "CC BY 4.0",
  "commercial_ok": true,
  "source_url": "https://..."
}
```

#### 4.3 `NightWorld` (`public/src/engine/world.js`) `splat3d` Implementation Contract
1. **Lazy Module Import:** Dynamically `await import("spark")` only on the first `splat3d` scene load so initial page startup on `pano360` pays zero parse cost.
2. **Renderer & Splat Lifecycle:**
   - Attach one persistent `SparkRenderer` to `this.scene` (configured for linear HDR output compatible with `HdrPipeline`'s `HalfFloatType` scene target).
   - On `setScene(scene)` for `mode === "splat3d"`:
     - Pick `url = this.mobile && scene.splat_mobile_url ? scene.splat_mobile_url : scene.splat_url`.
     - Load `SplatMesh({ url, lod: true })` (plus optional `collider_url` via `GLTFLoader`) while keeping the previous scene visible until ready; cancel stale loads via `this.ticket` symbol guard.
     - Apply `scene.transform` (handling `marble_raw_opencv` `rotation.x = Math.PI` cleanly).
     - Cross-fade opacity / exposure over `0.55s`, then **strictly dispose** the previous `SplatMesh` geometry, buffers, and collider meshes (`dispose()`), verifying GPU memory returns to baseline.
3. **True 3D Firework Occlusion (Depth Prepass):**
   - Render the low-poly `collider` mesh with `MeshBasicMaterial({ colorWrite: false, depthWrite: true, side: THREE.FrontSide })` at `renderOrder = -2`.
   - Enable `depthTest: true` (keeping `depthWrite: false`) on `PyroSystem` heads, ribbons, and embers when `mode === "splat3d"`, except during `bringToFront(seconds)` (for `"2027"` sky-text readability).
   - Result: fireworks physically burst behind towers, arches, and roofs from **any 360° camera angle**.
4. **360° Starlit Sky Backdrop:**
   - Add a lightweight procedural 360° midnight sky + starfield dome (`renderOrder = -10`, `depthWrite: false`, tinted by `scene.sky_tint` and lit gently by `uFlashPos`/`uFlashCol`) behind the splat world so looking straight up or spinning 360° is always seamless.
5. **Mirror Pass Performance Guard (`fireworks3d.js`):**
   - When `mode === "splat3d"`:
     - If `!scene.water?.enabled`: skip Pass 1 (`this.mirror`) completely (saves ~25% GPU frame time!).
     - If `scene.water?.enabled`: on mobile, mirror sky + fireworks + Yongle Bell only (`splatMesh.visible = false` in Pass 1); on desktop, mirror coarse LoD splats if `this.avg < 0.018`.
6. **Yongle Bell Environment Reflections (`bell.js`):**
   - Add `bell.setFallbackEnv(skyTint, exposure)` or render a single 128px `CubeCamera` snapshot of the loaded `splat3d` scene into `PMREMGenerator` once per scene load so bronze bell reflections stay realistic.
7. **Free-Roam 360° Camera (`fireworks3d.js` & `press.js`):**
   - On `splat3d` scenes, `yawLimit = Infinity` (true 360° orbit).
   - Movement (`move({ forward, right, up })`) translates along the camera's **world forward (`-sin(yaw), -cos(yaw)`) and right (`cos(yaw), -sin(yaw)`) vectors**, clamped to `scene.walk_bounds` (`radius`, `min_y..max_y`, plus ray/sphere clearance against the collider so the user cannot clip inside walls).
   - Update `ScenePicker` (`public/src/ui/scenes.js`) to show a subtle `360° 3D` badge on `splat3d` / `pano360` cards and a non-blocking progress bar while streaming multi-MB `.spz` files.

#### 4.4 First-Person Fireworks Game Gameplay Spec (Benchmark: *Fireworks Mania*)

**Goal:** Combine effortless tap-sky launching with true first-person fireworks gameplay: **walk across the real 3D plaza → look down → place firework tubes/cakes on the ground → light the fuse → sprint away → look up at the sky and watch them ignite & explode overhead.**

##### A. True First-Person Eye-Level Camera & Full-Sky Look (`fireworks3d.js`, `press.js`)
1. **Grounded Eye-Level Walking:**
   - Default walkable plaza eye height `eyeY = 1.75` (matching `YongleBell`'s real `6.75m` metric scale, or scaled cleanly to scene `camera_home.y`).
   - Replace origin-anchored `camera.lookAt(0, lookY, 0)` with **true spherical FPS look direction** (`forward = (-sin(yaw)*cos(pitch), sin(pitch), -cos(yaw)*cos(pitch))`):
     - `yaw`: unlimited 360° on `splat3d` & `pano360` (clamped safely on legacy `relief3d`).
     - `pitch`: **`[-68°, +85°]` (`[-1.19 rad, +1.48 rad]`)** so the player can look down at the stone ground to place/light fireworks AND tilt all the way up to zenith to watch bursts directly overhead.
2. **Walk, Sprint & Head-Bob:**
   - `W/A/S/D` or `↑/↓/←/→` moves strictly along the player's horizontal facing vector (`-sin(yaw), -cos(yaw)`).
   - Walk speed `4.5 m/s`; hold **`Shift` (Desktop)** or **Sprint toggle / outer thumbstick ring (Mobile)** to **Run Away (`8.5 m/s`)**.
   - Subtle sinusoidal walking head-bob (`±0.04m`, disabled when `calmMode` or `prefers-reduced-motion` is enabled).
   - Collision clamping against `scene.walk_bounds` (`radius`, `min_clearance` around buildings/railings/waterline, and `YongleBell` pedestal).
3. **Intuitive Controls (Desktop + Mobile):**
   - **Desktop:** Right-drag / middle-drag (or optional Pointer Lock toggle `F` / `Esc`) to look freely in 360° + up/down; `W/A/S/D` walk; `Shift` sprint; scroll wheel step forward/back; **Left-click Ground** = place/light firework; **Left-click Sky** = instant aerial launch; `R` = reset position.
   - **Mobile:** Left-bottom virtual thumbstick (appears cleanly with menu or a compact `漫游` mode toggle) for walk + outer-ring sprint; single-finger drag on right half (or two-finger drag) to look around & tilt up/down; tap ground to place/light; tap sky to instant-launch.

##### B. Walkable 3D Ground Surface (`world.js`)
- **`splat3d` scenes:** Raycast ground placement directly against the loaded `.glb` ground collider mesh (`collider_url`) so props sit flush on real steps, plazas, and piers.
- **`pano360` scenes (e.g., Shanghai Bund):** Render a realistic dark wet-granite **waterfront promenade / terrace (`y = 0`)** in the foreground (extending smoothly to the river railing) with PBR roughness + dynamic reflections of burning fuses, muzzle flashes, and aerial bursts, so placed fireworks rest solidly on 3D ground instead of floating over water.

##### C. Place-on-Ground → Light Fuse → Run Away System (`public/src/engine/pyro-ground.js`)
1. **4 Procedural PBR 3D Ground Pyrotechnic Props (self-contained Three.js geometry, `< 4 KB` gzipped):**
   - **`mortar` (礼花炮筒):** Heavy cardboard/fiberglass launch tube on wooden base with angled green visco fuse — launches 1 large aerial shell (uses whichever of the 36 shells is active in `engine.inHand` or rotation).
   - **`cake` (组合盆花箱):** Festive red/gold 12-shot cardboard battery box — fires a choreographed 8–12 shell volley over 6–9 seconds.
   - **`fountain` (地面喷泉):** Conical ground volcano — erupts a 5-second sparkling golden/titanium fountain right on the plaza.
   - **`rocket_rack` (冲天炮架):** Wooden rack holding 3 angled bottle rockets that ignite sequentially `0.7s` apart.
2. **Core Gameplay Loop:**
   - **Aim & Reticle:** Raycasting from pointer/crosshair onto walkable ground (`1.2m–14m` from player) displays a subtle warm-gold placement ring (`#F5A623`).
   - **Place (`放置`):** Tap/click ground to set the 3D prop upright on `y = 0` (up to `12` active props simultaneously on the plaza so users can set up a multi-cake show).
   - **Light Fuse (`点燃引信`):**
     - Clicking/tapping a placed prop lights its fuse (plus an optional `放置即点火` quick toggle in the prop picker so 1 tap places AND lights immediately).
     - **Chain-Fuse Ignition (`连点导火索`):** Props placed within `1.8m` of an igniting prop auto-connect via a thin fuse line and chain-ignite `0.6s` apart.
     - **Light All (`全部点燃`):** Quick action when `>= 2` unlit props sit on the ground.
   - **Burning Fuse & Run-Away Window (`3.5s – 5.0s`):**
     - Visible animated fuse tip shortens toward the tube while spraying sputtering orange sparks (`PyroSystem.addStar`) and casting a flickering local `PointLight` onto the stone tiles.
     - Plays a real field-recorded **fuse hiss loop (`public/audio/fuse.mp3`, CC0, credited in `shared/contract.json`)** spatialized in stereo (`pan` + distance rolloff) via `audio.fuse({ distance, pan })` so the hiss naturally fades behind you as you sprint away.
     - Subtle diegetic prompt (`"引信已点燃 · 跑开抬头看烟花！"`) fades cleanly once the player moves `> 8m` away or tilts upward.
   - **Launch, Proximity Physics & Cleanup:**
     - At `t = 0`, the prop fires from its exact world coordinates `(px, 0.5, pz)` with muzzle flash, embers, and real launch blast audio (`speedOfSound` delay scales accurately with how far the player ran!).
     - Standing too close (`< 6m`) triggers strong camera concussion shake + intense near-field thump, rewarding sprinting back `15–35m` and tilting up (`+50°..+85°`) for the best panoramic sky view.
     - Spent casings emit faint cooling smoke wisps and auto-despawn smoothly after `25s`.

#### 4.5 Hero Proof-of-Concept Target (P1 Exit Gate)
Ship **3–5 flagship `splat3d` landmarks** + **complete FPS Ground-Placement & Run-Away loop** first (recommended hero landmarks: **Sagrada Família**, **Temple of Heaven / 天坛**, **Potala Palace / 布达拉宫**, **Kiyomizu-dera / 清水寺**, **St. Peter's Basilica / 圣彼得大教堂**):
- Desktop (`1440×900`): `>= 50 FPS`, full 360° orbit + walk/sprint + look `-68°..+85°`, place mortar/cake on ground, light fuse (`fuse.mp3` audible), sprint `20m` back, tilt up `+70°`, watch shells burst behind 3D architecture with zero edge smear.
- Mobile (`390×844`): `<= 650k` splats, `>= 30 FPS`, touch walk/sprint + look + ground-tap place/light works smoothly; switching across 10 scenes in a row causes zero WebGL context loss or OOM.

---

### Phase P2 — Offline Asset Pipeline & Batch Scaling to 25+ Prayer Landmarks

**Goal:** Scale from 5 hero `splat3d` landmarks to **>= 15 China + >= 10 International** true 360° 3DGS prayer scenes.

#### 4.6 Offline Pipeline Script (`scripts/build_splats.py`)
Create an offline build/ingest CLI (never bundled into `public/`):
1. **Track A — World Labs Atlas API (`/api/v2/tasks`):**
   - Input: 10–120 curated multi-view real photos (or extracted 4K CC drone video frames) per landmark.
   - Calls `posedImages2Splats` (refined ~2M splats `.spz`) + `splats2Mesh` (decimated `< 15k` triangle `.glb` depth collider).
   - Runs automated mobile decimation (prune low-opacity/small splats to `<= 650k` splats) → `<id>-mobile.spz`.
2. **Track B — Open-Source Self-Hosted (Tencent HY-World 2.0 / HunyuanWorld-Mirror + VGGT):**
   - Input: single/multi-view photos or video frames on cloud A100/H100 GPU.
   - Outputs `.ply` 3DGS + semantic mesh → SuperSplat CLI / script prunes sky floaters, applies night color-grade LUT, compresses to `<id>-hd.spz` & `<id>-mobile.spz`, and exports `<id>-collider.glb`.
3. **Track C — Public CC Scans (Sketchfab / Polycam / OpenHeritage3D):**
   - Verify license (`CC0` / `CC BY` / `CC BY-SA`, `commercial_ok: true`), strip sky/ground stray floaters in SuperSplat, apply night LUT, export `.spz` + `<id>-collider.glb`.
4. **R2 Upload & Manifest Verification:**
   - Upload `*.spz` and `*-collider.glb` to Cloudflare R2 bucket `fireworks-scenes` with `Cache-Control: public, max-age=31536000, immutable` and CORS allowing `https://fireworks.xvis.cc` + `http://localhost:*`.
   - Update `shared/contract.json` and validate via `scripts/check_invariants.sh`.

---

## 5. Verification & Invariant Gates

Update `scripts/check_invariants.sh` alongside P1/P2:
1. **Contract Schema Gate:** Validate every `splat3d` entry has `splat_url`, `thumb_url` (local file exists), `credit`, `license`, `source_url`, valid `walk_bounds`, and `china_scenes >= 15`, `global_scenes >= 10`.
2. **Bundle Budget Gate:** Keep `cat public/styles/*.css public/src/**/*.js | gzip -c` strictly `< 60 KB` (vendored `public/vendor/spark.module.min.js` excluded just like `three.module.min.js`).
3. **Headless Chromium GPU E2E Matrix (Mobile `390×844` + Desktop `1440×900`):**
   - Menu & Walk Pad hidden at rest; exact 4 dock buttons (`敲钟`, `换景`, `许愿`, `选烟花`).
   - Scene Picker filters (`全部`, `中国祈福`, `海外祈福`) and search work accurately.
   - `splat3d` 360° orbit test: rotate `yaw` through `0, π/2, π, 3π/2` — verify non-empty rendered 3D geometry and zero stretched border bands.
   - Walk forward/back/left/right + `Shift` sprint + pitch down (`-60°`) & pitch up (`+80°`) + collider clamp + `R` reset.
   - Ground-placement E2E test: look down at plaza → click ground to place 3D `mortar`/`cake` → click to ignite fuse → verify burning fuse state & `fuse.mp3` playback → sprint `20m` backward → tilt up `+70°` → verify shells launch from the placed prop's world `(x, z)` and burst overhead.
   - Rapid 10× scene-switch stress test with zero WebGL context loss, zero console/page/HTTP errors.
   - Yongle Bell stays framed and audible; fireworks burst cleanly behind the depth collider.

---

## 6. Bell Sound Attribution Note
No licensed recording of the Yongle Bell itself was found. `public/audio/bell.mp3` layers two licensed real bell recordings (listed in `shared/contract.json`), tuned to partials measured from the real bell (dominant `164.2 Hz`). An authorised recording can replace the file directly.
