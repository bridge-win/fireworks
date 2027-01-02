# fireworks.xvis.cc

Interactive 3D New Year fireworks with a strikeable Yongle Bell, plus a gallery of real shows. Pure static ES modules on Cloudflare Workers Static Assets.

## Repo map
- `shared/contract.json` — single source of truth: tokens, 28 shells, presets, scenes, gallery, audio credits.
- `public/src/engine/` — `fireworks3d.js` (director, camera, presses), `pyro.js` (GPU stars/embers/smoke), `shells.js` (effect designs, sky text), `world.js` (real photo scenes, occlusion, water), `post.js` (HDR bloom), `bell.js` + `bell-calendar.js` (bell model, ringing times), `audio.js`.
- `public/src/ui/` — `press.js` (force/hold input), `bell-keeper.js`, `studio.js`, `scenes.js` (scene picker), `gallery.js`.
- `public/vendor/` Three.js r170 · `public/audio/` public-domain recordings · `public/gallery/` CC-licensed photos (credits in the contract).
- `public/scenes/` — per scene a cropped night photo, its solid/water mask and a thumbnail. To add one: add its entry to the contract, put the original in a folder as `<id>.jpg`, run `scripts/build_scenes.py FOLDER <id>`.

## Commands
```bash
bash scripts/check_invariants.sh                      # contract, contrast, budgets
python3 -m http.server 8787 --directory public        # preview; add ?debug for window.__stage
bash scripts/deploy_cf.sh                             # production deploy
```
