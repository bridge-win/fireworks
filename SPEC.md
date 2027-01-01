# SPEC.md — fireworks.xvis.cc

## Product invariants
1. **Real first**: every stage background is a credited real night photograph — either a 360° HDRI panorama (`pano360`) or a 3D depth-sculpted panoramic landmark (`relief3d`, using offline SegFormer solid/water masks + Depth-Anything-V2 3D relief depth) with real parallax, building occlusion, dynamic HDR flash illumination, and 3D mirrored water. Sounds are real recordings; effects imitate real shells. No synthesised sound, drawn cities, glow rings or decorative extras.
2. **Global prayer scenes & exact picker**: 32 curated real prayer/blessing landmarks (16 China + 16 International), selectable directly from the floating Scene Picker (`换景`) with region filters (`全部` / `中国祈福` / `海外祈福`), search, thumbnails, and URL `?scene=` / `localStorage` persistence.
2. **Two tabs**: a full-viewport 3D stage and a gallery of real fireworks (videos + credited photos).
3. **The sky is never empty**: without input, every shell launches in rotation, with periodic "2027 + blessing" sky text and small finales.
4. **Tap = launch**: a tap anywhere sends up a shell that bursts at the finger; force or hold time sets its size. No launch button.
5. **Free-roam 3D navigation & hidden menus**: scroll wheel, two-finger pinch, `W/A/S/D` or arrow keys, and the auto-hiding floating glass Walk Pad smoothly move forward, backward, left, right, and reset view inside the 3D scene; right-drag or two-finger drag orbits. Menus remain hidden at rest until an edge hover or vertical swipe reveals the tab pill, four dock buttons (bell, scene, wish, effect), and walk pad.
6. **Everything is audible**: each shell has a launch blast and a burst, never an ascent sound. Automatic shells obey the speed of sound.
7. **Yongle Bell**: stands in the 3D world; the camera glides beside it to strike. It sways under half a degree, and its sound ducks the fireworks. It stays in frame while the camera orbits. Rings itself on each hour (1), each double-hour 时辰 (3), dawn 05:00 / dusk 19:00 (18), the exact moment of each solar term (24), and New Year / Spring Festival midnight (108). Solar-term days and lunar festivals name every bell of that day.
8. **Portable assets**: Three.js, audio, panoramas and photos are self-hosted; no runtime CDN dependency.
9. **Degradation**: resolution adapts to frame rate; phones load 4K panoramas only; without WebGL2 the stage shows an explanation and the gallery still works.

## Engine model
Stars are stateless GPU instances: linear drag + gravity solved in closed form in the vertex shader, so multi-break shells are scheduled at launch and the CPU does no per-particle work. One simulation clock drives picture and sound.

## Bell sound
No licensed recording of the Yongle Bell itself was found. `bell.mp3` layers two licensed real bell recordings (listed in the contract), tuned to partials measured from the real bell (dominant 164.2 Hz). An authorised recording can replace the file directly.
