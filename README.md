# fireworks.xvis.cc

Interactive 3D New Year fireworks with a strikeable Yongle Bell, plus a gallery of real shows. Pure static ES modules on Cloudflare Workers Static Assets.

## Repo map
- `shared/contract.json` — single source of truth: tokens, 36 shells, presets, scenes, gallery, photo and audio credits.
- `public/src/engine/` — `fireworks3d.js` (director, camera, presses), `pyro.js` (GPU stars/embers/smoke), `shells.js` (effect designs, sky text), `world.js` (panorama sky, water), `post.js` (HDR bloom), `bell.js` + `bell-calendar.js` (bell model, ringing times), `audio.js` (recordings, mixing).
- `public/src/ui/` — `press.js` (tap/hold, edge swipe, orbit, bell), `bell-keeper.js`, `studio.js`, `gallery.js`.
- `public/vendor/` Three.js r170 · `public/audio/` real recordings · `public/scenes/` CC0 night panoramas (Poly Haven) · `public/gallery/` CC-licensed photos (all credits in the contract).

## Commands
```bash
bash scripts/check_invariants.sh                      # contract, contrast, budgets
python3 -m http.server 8787 --directory public        # preview; add ?debug for window.__stage
bash scripts/deploy_cf.sh                             # production deploy
```
