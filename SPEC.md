# SPEC.md — fireworks.xvis.cc

## §0 Product Invariants
1. **Two-Tab Architecture**: Tab 1 (`3D 祈福烟花`) is a full-viewport 3D WebGL pyrotechnic stage with real-time audio and customization; Tab 2 (`全球实景画廊`) is a verified real-world global fireworks photo/video gallery.
2. **Continuous Realistic Launch**: Fireworks continuously launch upward from the waterfront horizon at organic intervals with ascent comet trails, gravity droop, air drag, bloom, and water reflections.
3. **Click-to-Mega-Firework**: Clicking or tapping anywhere on the 3D stage launches or detonates an oversized (1.8x) customized firework at that exact 3D position with shockwave glow and stereo-panned sound.
4. **13 Pyrotechnic Shells & 2027 Blessing Presets**: Supports Chrysanthemum, Kamuro, Willow, Peony, Crossette, Palm, Saturn, Horsetail, Crackle, Ghost, Liuyang Auspicious Clouds, Gate of Heaven, and Blue Tears Jellyfish, plus 5 curated 2027 Fire Goat / Blessing presets.
5. **Procedural Web Audio**: Zero external audio files required; synthesizes mortar thump, ascent hiss, pressure-wave boom, stereo panning, outdoor reverb, bismuth crackle, and optional 343 m/s speed-of-sound delay.
6. **Verified Real Gallery**: All 10 gallery entries bind to verified YouTube IDs and primary sources in `shared/contract.json`, with 4-state UI (loading, populated, empty, error) and one-click "Simulate in 3D" bridge.
7. **Graceful Degradation**: If WebGL or CDN Three.js fails to load, falls back seamlessly to a high-DPI 2D Canvas pyrotechnic renderer without breaking interactions.

## Current Behavior
- Live header displays `fireworks.xvis.cc` brand, 2-tab switcher, real-time 2027 countdown (`tabular-nums`), audio toggle, and Calm Mode toggle.
- Collapsible Pyro Studio drawer lets users select active shell types, choose 2027 blessing themes, tune launch rate/scale/trail/gravity/crackle/volume, trigger Grand Salvo (`Space`), or send a floating sky wish.
- Real Gallery tab supports category filtering, keyword search, YouTube lightbox playback (`Esc` to close), alternate angle switching, and direct 3D preset simulation.
