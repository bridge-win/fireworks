# fireworks.xvis.cc

Interactive 3D New Year fireworks with a strikeable Yongle Bell, 44 real global 3D scenes, optional blessing chain gameplay, and a gallery of real shows. Pure static ES modules on Cloudflare Workers Static Assets.

## Repo map
- `shared/contract.json` — single source of truth: tokens, 36 shells, 8 presets, 44 real 3D scenes, gallery, photo and audio credits.
- `public/src/engine/` — `fireworks3d.js` (director, camera, free-roam, presses), `pyro.js` (GPU stars/embers/smoke), `shells.js` (effect designs, sky text), `world.js` (360° panorama & 3D relief stages, occlusion, water), `post.js` (HDR thresholded bloom + CAS), `bell.js` + `bell-calendar.js` (Yongle Bell model & ringing times), `game.js` (optional blessing-orb Flash Chain mode), `audio.js` (real recordings & mixing).
- `public/src/ui/` — `press.js` (tap/hold, free-roam, edge swipe, orbit, bell), `bell-keeper.js`, `scenes.js` (exact scene picker), `studio.js`, `gallery.js`.
- `public/vendor/` Three.js r170 · `public/audio/` real recordings · `public/scenes/` 360° panorama & depth-mapped night scenes (`scripts/build_scenes.py`) · `public/gallery/` CC-licensed photos (all credits in the contract).

## Commands
```bash
bash scripts/check_invariants.sh                      # contract, contrast, budgets
python3 -m http.server 8787 --directory public        # local preview
bash scripts/deploy_cf.sh                             # production deploy
```
