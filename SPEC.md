# SPEC.md — fireworks.xvis.cc

## Product invariants
1. **Two tabs**: a full-viewport 3D stage and a gallery of real fireworks (videos + credited photos).
2. **The sky is never empty**: without input, every selected shell launches in strict rotation, with periodic "2027 + blessing" sky text and mini finales.
3. **Press = launch**: the shell leaves the mortar in the same frame as pointer-down and bursts at the finger. Force (pen, Touch.force, Safari Force Touch, tap jolt on the accelerometer) or hold time sets its size: 五寸玉 → 尺玉 → 二尺玉 → 三尺玉. Swipe paints a string of shells; the translucent ignite button does the same from the dock.
4. **Everything is audible**: each shell has a lift-off thump + ascent and a burst + echo. When voices run out, the oldest tail is faded, never the new sound. Automatic shells obey the speed of sound; the visitor's own shells use a shortened delay so feedback stays immediate.
5. **Yongle Bell**: strikeable 3D bell. Rings itself on each hour (1), each double-hour 时辰 (3), dawn 05:00 / dusk 19:00 (18), the exact moment of each solar term (24), and New Year / Spring Festival midnight (108).
6. **Idle = clean**: after 2.6 s without touch or movement, all chrome hides; only the faint ignite button remains.
7. **Portable assets**: Three.js, audio and photos are self-hosted; no runtime CDN dependency.
8. **Degradation**: resolution adapts to frame rate; without WebGL2 the stage shows an explanation and the gallery still works.
9. **Real places only**: every backdrop in `scenes` is a credited photograph, only cropped and resized; no generated buildings. Fireworks burst behind its real skyline and reflect only in its real water. Sky text and shells tapped onto a building come to the front so they stay visible. Visitors pick a scene from the 换景 list (region filter, search); the choice is remembered and `?scene=<id>` links to it.

## Engine model
Stars are stateless GPU instances: linear drag + gravity solved in closed form in the vertex shader, so multi-break shells are scheduled at launch and the CPU does no per-particle work. One simulation clock drives picture and sound (slow motion affects both).
