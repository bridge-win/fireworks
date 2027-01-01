# RESEARCH_3D_SCENES.md — Real-World 3D Scene Data & World Model Benchmark

> Last verified: 2027-01-02 · Grounded in `fireworks.xvis.cc` (`Three.js` WebGL2 + GPU `PyroSystem` + `YongleBell` + Cloudflare Workers Static Assets).

## Evidence Grading Rubric
- **A**: Official documentation, pricing pages, API specs, or primary technical papers.
- **B**: Inspected source code, SDKs, repositories, or verified release changelogs.
- **C**: Official marketing statements without independent technical verification.
- **D**: Third-party benchmarks, developer reports, or community workflows.

---

## 1. Executive Summary & Root-Cause Diagnosis

### Why the Current Stage Shows Blurry Smeared Edges on 360° Rotation
In the current codebase (`commit 072f853`), 31 of 32 scenes use `mode: "relief3d"` (`public/src/engine/world.js`, `RELIEF_VERT` / `RELIEF_FRAG`):
1. Each `relief3d` scene is a **single-view 2.5D photograph** projected onto a radius-360 hemisphere with monocular depth displacement (`maps.b`).
2. When a user orbits horizontally (`yaw`) or strafes/backs up (`walkX`, `walkZ`), camera rays can exit `[0, 1]` UV space. `RELIEF_FRAG` clamps `uv.x` to `[0.002, 0.998]`, stretching border pixels into blurry horizontal smears, and no back-side or side-wall geometry exists.
3. Only `bund` (`mode: "pano360"`) wraps 360°, and a 360° equirectangular panorama still lacks walk-around 3D parallax around physical buildings.

### Best Recommended Path (2027)
To support **crisp, true 360° walk-around real-world landmarks** inside our existing Three.js GPU fireworks stage:
1. **Runtime 3D Format & Renderer:** **3D Gaussian Splatting (3DGS)** compressed as `.spz` or `.sog`, rendered natively in Three.js via World Labs' MIT-licensed **`Spark.js`** (`sparkjs.dev`, Spark 2.0 streamable LoD) `[A/B]`, paired with a lightweight `.glb` depth/collider mesh for true Z-buffer firework occlusion and walk bounds.
2. **Best Commercial 3D Scene Generator:** **World Labs Atlas** (successor to Marble, which retires Jan 8, 2027) `[A/B]`.
3. **Best Open-Source 3D Scene Generator (Best for Chinese Architecture):** **Tencent HY-World 2.0 + HunyuanWorld-Mirror** `[A/B]`.
4. **Highest Physical Fidelity (Zero AI Hallucination):** **Real multi-angle photos or 4K drone footage → VGGT / COLMAP 4.0 → 3DGS (Postshot / Brush) → SuperSplat `.spz`/`.sog`** `[A/B/D]`.

---

## 2. Public High-Resolution Real-World 3D Data Sources

| Source | Formats Available | Visual Fidelity | Mainland China Coverage | Licensing & Cost | Acquisition & Web Integration Path | Tier |
|:--|:--|:--|:--|:--|:--|:--|
| **FUNES.WORLD** (`funes.world`, Hugging Face) | `.sog` 3DGS, raw multi-view photos, COLMAP poses, `OBJ`/`PLY` | Very High (architectural heritage focus) | Limited flagship monuments | Free; predominantly **CC BY-NC 4.0** (verify before commercial use) | Download `.sog`/`.ply` or raw photo sets; prune sky floaters & night-grade in SuperSplat | `[A/B]` |
| **Sketchfab / Epic Fab** (`sketchfab.com`) | `glTF`/`GLB` photogrammetry meshes & 3DGS | Medium–Very High (scanner-dependent) | Moderate (user scans exist for Temple of Heaven, Forbidden City, pagodas) | Filter by `Downloadable` + `CC0` / `CC BY`; commercial models paid | Download `GLB`/splat, decimate & Draco-compress (`gltf-transform`) or convert splats via SuperSplat | `[B]` |
| **Polycam Explore & SuperSplat** (`poly.cam`, `superspl.at`) | `.ply`, `.sog`, `.spz` 3DGS & LiDAR/drone meshes | High (real drone/LiDAR captures) | Sparse (community-submitted) | Free public downloads (check per-capture license) | Download `.ply` → clean/crop/darken in browser-based **SuperSplat** → export `.sog`/`.spz` (`100 MB → 5–12 MB`) | `[A/B]` |
| **OpenHeritage3D** (`openheritage3d.org`) | Research LiDAR point clouds, UAV/phone imagery, camera poses | Millimeter-grade research scans | Very limited | Free academic / open-heritage licenses | Download posed imagery → train 3DGS locally via Postshot / Brush / Nerfstudio | `[A]` |
| **Google Maps Photorealistic 3D Tiles** | OGC 3D Tiles (aerial photogrammetry meshes) | High at mid/far distance; coarse at street close-up | **No Mainland China coverage** & blocked behind GFW (HK/Macau/Taiwan & global covered) | 1,000 free root sessions/mo (3h streaming each), then ~$6 / 1,000 root requests; **no self-hosting** | Stream in Three.js via NASA-AMMOS `3d-tiles-renderer`; requires custom night-relighting shader (textures are baked daytime) | `[A]` |

### Coverage Gap Reality
- **Overseas prayer landmarks (10+):** Strong public availability across Sketchfab, Polycam, FUNES, and Google 3D Tiles (e.g., Sagrada Família, St. Peter's Basilica, Acropolis, Venice, Kyoto temples, Sydney, Rio).
- **Mainland China prayer landmarks (15+):** No single public open-licensed repository provides ready-made night 3DGS scans for all 15+ Chinese prayer sites (Temple of Heaven, Potala Palace, Dayanta, Leifeng Pagoda, Putuoshan, Emei, Hanshan Temple, etc.). A **hybrid pipeline** (public CC scans where available + multi-view AI/photogrammetric 3DGS generation for the remainder) is mandatory.

---

## 3. AI Model Benchmark for Real-World 3D Scene Generation

| Model | Primary Input | Actual Output | 360° Walk-Around Photorealism | Three.js Integration Fit | Cost / License | Verdict | Tier |
|:--|:--|:--|:--|:--|:--|:--|:--|
| **World Labs Atlas** *(Marble retired Jan 8, 2027)* | Text, 1–512 ordered photos (`posedImages2Splats`), video | Native **`.spz` 3DGS (~2M splats)** + polygon mesh (`splats2Mesh`) | **Best-in-class** (persistent geometry, zero temporal morphing) | **Native:** MIT `Spark.js` (`SplatMesh`) drops directly into Three.js | API credits: ~$0.50 draft (500 cr) / ~$5.00 refined (5,000 cr); failed runs free | **#1 Commercial Winner** | `[A/B/D]` |
| **Tencent HY-World 2.0 + HunyuanWorld-Mirror** | Text, single/multi images, video | Open-source **3DGS + semantically layered 3D meshes** (`HY-Pano 2.0`, `WorldMirror 2.0`) | **Very High** (8K panoramic proxy + feed-forward 3DGS; strong Chinese architectural priors) | **Direct:** export `.ply`/`.spz` → `Spark.js`; meshes → `GLTFLoader` | Open weights on GitHub (`Tencent-Hunyuan/HY-World-2.0`); check Tencent community license terms | **#1 Open-Source Winner** | `[A/B]` |
| **VGGT + Postshot / Brush** *(Photogrammetry Pipeline)* | Real multi-view photos or 4K drone/walkthrough video | True metric/photogrammetric `.ply` → `.spz`/`.sog` 3DGS | **Highest real-world accuracy** (zero hallucinated architecture) | **Direct** via `Spark.js` after SuperSplat cleanup | Open-source (VGGT, Brush, SuperSplat); local GPU or ~$0.50/hr cloud GPU | **#1 When Real Footage Exists** | `[A/B/D]` |
| **OpenAI GPT-6 / 6.2 / 6.3 Astra** | Text, images, video frames, tools | Code, Blender/Three.js scripts, API orchestration (Meshy/World Labs) | **Low natively** (does not emit native photorealistic 3DGS weights itself) | **Orchestrator / coder only** | Commercial API | **Misconception clarified:** agentic orchestrator, not a native 3DGS world renderer | `[A/D]` |
| **Google Project Astra** | Live continuous camera & audio stream | Real-time multimodal spatial understanding & assistant responses | N/A (not a 3D asset generator) | Not applicable | Google Gemini Live / wearable ecosystem | **Not a 3D scene generator** | `[A]` |
| **Claude Opus (5.6 / 3D Builds)** | Text, 2D sketches, dimensions | Explicit code/CAD geometry (`Three.js`, Blender Python, OpenSCAD, `STL`/`GLB`) | **Low for real-world organic/heritage scenes** (excels at hard-surface/parametric objects like `YongleBell`) | Great for engine code & mechanical props; unsuitable for photorealistic temples | Commercial API | **Do not use for real-world landmark scans** | `[A/B/D]` |
| **Google Gemini Veo (Veo 2 / Veo 3)** | Text or reference image | **2D Video (`.mp4`)**, no 3D file | **Indirect only:** orbital video → frame extraction → VGGT/COLMAP → 3DGS; minor frame flicker softens fine stone detail | Two-stage workaround only | Vertex AI / Gemini API per-second video billing | **Fallback synthetic footage generator** when real multi-view photos are unavailable | `[A/D]` |
| **Google DeepMind Genie 3** | Text or image + real-time user control | **Playable 720p 24 fps interactive video stream** (no exported 3D asset) | High interactive video, **no `.spz`/`.glb` export** | **Incompatible** with client-side Three.js fireworks & Yongle Bell | Cloud-hosted interactive streaming | **Cannot integrate into Three.js WebGL stage** | `[A]` |

---

## 4. Key Tradeoffs, Constraints & Risk Matrix

| Constraint / Failure Mode | Impact on `fireworks.xvis.cc` | Concrete Mitigation |
|:--|:--|:--|
| **Asset size & repo bloat** | 25+ `.spz` scenes at `5–15 MB` each = `150–350 MB` (too heavy for Git & Workers Static Assets deployment speed) | Host `.spz` & `.glb` colliders on **Cloudflare R2** (`scenes.fireworks.xvis.cc`) with immutable cache headers; keep Git repo & `public/` lightweight |
| **Mobile Safari WebGL OOM** | Uncompressed `.ply` or `>2M` splats crashes iOS Safari tabs | Ship dual-tier `.spz` or **Spark 2.0 streamable LoD** capped at `<= 650k` splats on mobile (`this.mobile`) and `<= 2M` on desktop; strictly dispose previous `SplatMesh` on scene switch |
| **Daytime scans under night fireworks** | Most public scans & drone captures are daytime; bright blue sky splats look fake behind fireworks | Strip sky splats offline in SuperSplat, let our 360° dark starry dome own the sky, and apply a per-scene `night_grade` shader/color transform + dynamic `uFlashCol` illumination |
| **Fireworks clipping in front of buildings** | Alpha-blended 3DGS splats can sort ambiguously against additive firework billboards | Export companion low-poly depth collider (`.glb`) rendered as depth-only prepass (`colorWrite: false, depthWrite: true`) before fireworks |
| **Non-commercial license contamination** | FUNES.WORLD assets are mostly `CC BY-NC 4.0` | Store explicit `license` and `commercial_ok` fields in `shared/contract.json`; enforce commercial-safe assets (`CC0`/`CC BY`/Atlas paid/own scans) for production releases |

---

## 5. Cost Estimate for 25–32 Full 3DGS Prayer Landmarks

- **Option A — World Labs Atlas API (Fastest, Highest Consistency):**
  - 25 refined `.spz` worlds (~2M splats each) × ~$5.00 (`5,000` credits) ≈ **$125 USD one-time** (plus ~$15 for draft iterations / `splats2Mesh` colliders). Zero ongoing per-user API cost once `.spz` files are stored on Cloudflare R2 (`~$0.015/GB/mo`, zero egress fees).
- **Option B — Open-Source Self-Hosted (Tencent HY-World 2.0 + VGGT + SuperSplat):**
  - Rent 1× A100/H100 cloud GPU (~$2–$3/hr) for ~6–10 hours ≈ **$15–$30 USD one-time**. Requires slightly more manual QA/cleanup in SuperSplat.
- **Option C — Hybrid (Recommended):**
  - Pull 8–10 crisp CC-licensed overseas landmarks from Sketchfab/Polycam/OpenHeritage3D (`$0`) + generate 16–20 missing China & global night temples via World Labs Atlas or HY-World 2.0 (**$20–$95 one-time**).
