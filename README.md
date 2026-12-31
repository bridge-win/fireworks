# fireworks.xvis.cc

3D interactive New Year blessing fireworks stage + curated global real-world fireworks gallery, built for one-command Cloudflare Workers Static Assets deployment.

## Repo Map
- `shared/contract.json` — Single source of truth for design tokens, 13 pyrotechnic shells, 5 2027 blessing presets, and 10 verified real-world displays.
- `public/index.html` — Application shell (`3D 动画烟花` + `全球实景画廊`) with quick-launch bar & `2027` Katamono text shell.
- `public/styles/` — `tokens.css` (OKLCH/tinted dark system, Calm Mode) & `app.css`.
- `public/src/engine/` — `fireworks3d.js` (Three.js HDR Bloom + 3D skyline/water + shockwave ring + 2D fallback), `shells.js` (13 shells + 3D text shell), `audio.js` (procedural Web Audio).
- `public/src/ui/` — `studio.js` (customizer & blessing wishes) & `gallery.js` (filterable gallery & lightbox).
- `wrangler.toml` & `scripts/deploy_cf.sh` — Default Cloudflare Workers Static Assets deployment for `fireworks.xvis.cc`.
- `scripts/check_invariants.sh` — Automated doc budget, contract, WCAG contrast, and bundle size gate.

## Local Preview & Cloudflare Deploy
```bash
# 1. Verify all invariants
bash scripts/check_invariants.sh

# 2. Local preview
python3 -m http.server 8787 --directory public

# 3. One-command Cloudflare production deploy (https://fireworks.xvis.cc)
bash scripts/deploy_cf.sh
```
