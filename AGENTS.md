# AGENTS.md — fireworks.xvis.cc

## Core Rules
- Single source of truth: `shared/contract.json` owns tokens, shells, 2027 presets, and verified gallery entries. Never duplicate or hardcode diverging copies in UI code.
- Zero-bloat architecture: pure static ES modules (`public/`) + vendored Three.js + Web Audio API; deployable directly to Cloudflare Workers Static Assets (`wrangler.toml`).
- Doc budget: max 5 `.md` files in repo; `AGENTS.md` <= 80 lines and <= 12 KB.
- Always update `TODO.spec` before coding and clear it to empty after verification.

## Design & UX Invariants
- "Tinted Room, One Lamp": keep `--accent` (`#F5A623`) strictly for primary CTA and active tab state (<=10% viewport).
- Never use raw `#000` or `#fff` on surfaces/ink; enforce WCAG AA `>=4.5:1` text contrast and `>=1.12` surface luminance separation.
- Reserve `backdrop-filter` glass strictly for floating overlays (tab pill, dock, effect drawer, wish card, lightbox); never on static gallery cards.
- Use `font-variant-numeric: tabular-nums` on all countdowns, counters, and sliders.
- Support Calm Mode (`data-calm="true"`), `prefers-reduced-motion`, and keyboard navigation (`Space`, `G`, `M`, `Esc`).
- Realism first: real panoramas and real recordings only; no synthesised sound, fake city, glow rings or decorative extras.
- Menus stay hidden until an edge hover or edge swipe; tapping the sky launches, so never add a launch button.
- Every shell must be heard at launch and on burst, with no ascent sound; the bell must stay louder than the fireworks; new effects need a design in `shells.js` and an entry in the contract.

## Verification Commands
```bash
bash scripts/check_invariants.sh
python3 -m http.server 8787 --directory public
```
