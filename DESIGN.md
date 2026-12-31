# DESIGN.md — fireworks.xvis.cc

## Visual Philosophy: "A Tinted Night Sky, One Golden Lamp"
- **Canvas (`--surface-0`)**: `#07090F` (deep night-sky navy obsidian — never pure `#000`).
- **Elevated Surface (`--surface-1`)**: `#171F30` (luminance ratio `1.17` vs `surface-0`).
- **Interactive Surface (`--surface-2`)**: `#202A40` (luminance ratio `1.15` vs `surface-1`).
- **Ink Hierarchy**: Primary `#F3F5FA` (`13.1:1`), Secondary `#A7B4CC` (`6.8:1`), Muted `#8C9BB5` (`5.1:1`) — all verified `>= 4.5:1` WCAG AA against `surface-2`.
- **One Lamp Accent (`--accent`)**: `#F5A623` molten celebratory gold with `#0B0E17` ink (`8.7:1` contrast). Used strictly for the one primary action (sending a wish), the active tab, and the slider thumb.

## Glass, Motion & Typography
- **Floating Glass Only**: `backdrop-filter: blur(18px)` is restricted to the tab pill, bottom dock, effect drawer, wish card, and lightbox. Static gallery cards use solid `--surface-1` with subtle `1px` hairlines (`rgba(243, 245, 250, 0.09)`).
- **Typography**: System geometric sans (`Inter`, `-apple-system`, `PingFang SC`, `Noto Sans SC`) with `font-variant-numeric: tabular-nums` on all timers, counters, and slider values.
- **Calm Mode & Accessibility**: `data-calm="true"` disables glass blur, lowers auto-launch cadence, softens screen flashes, and respects `prefers-reduced-motion`. All interactive controls retain visible `2px` `:focus-visible` rings.
- **Nothing on screen by default**: the sky is the interface. Menus appear only at the edges and stay under six buttons.
