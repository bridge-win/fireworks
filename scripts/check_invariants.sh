#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$ROOT_DIR"

echo "=== [1/5] Syncing & Validating Single Source of Truth (shared/contract.json) ==="
mkdir -p public/data
cp shared/contract.json public/data/contract.json

python3 - << 'EOF'
import json, pathlib, re

contract_path = pathlib.Path("shared/contract.json")
public_path = pathlib.Path("public/data/contract.json")
data = json.loads(contract_path.read_text(encoding="utf-8"))
assert contract_path.read_bytes() == public_path.read_bytes(), "public/data/contract.json out of sync"

assert len(data["shells"]) >= 36, f"Expected at least 36 shells, got {len(data['shells'])}"
assert len(data["blessing_presets"]) == 8, f"Expected 8 presets, got {len(data['blessing_presets'])}"
china_scenes = [s for s in data["scenes"] if s.get("scope") == "china"]
global_scenes = [s for s in data["scenes"] if s.get("scope") == "global"]
assert len(china_scenes) >= 15, f"Expected at least 15 China scenes, got {len(china_scenes)}"
assert len(global_scenes) >= 10, f"Expected at least 10 Global scenes, got {len(global_scenes)}"
assert len(data["gallery"]) >= 20, f"Expected at least 20 gallery entries, got {len(data['gallery'])}"

shell_ids = {s["id"] for s in data["shells"]}
preset_ids = {p["id"] for p in data["blessing_presets"]}
scene_ids = {k["id"] for k in data["scenes"]}
assert len(scene_ids) == len(data["scenes"]), "Duplicate scene id"

for p in data["blessing_presets"]:
    for sid in p["shells"]:
        assert sid in shell_ids, f"Unknown shell id {sid} in preset {p['id']}"

used_scene_files = set()
for s in data["scenes"]:
    sid = s["id"]
    assert s.get("credit") and s.get("source_url", "").startswith("https://"), f"Missing credit/source in scene {sid}"
    assert (pathlib.Path("public") / s["thumb_url"]).is_file(), f"Missing thumb for {sid}"
    used_scene_files.add(pathlib.Path(s["thumb_url"]).name)
    if s.get("mode") == "pano360":
        for size in ("4k", "8k"):
            f = pathlib.Path(f"public/scenes/{sid}-{size}.webp")
            assert f.is_file(), f"Missing panorama {sid}-{size}"
            used_scene_files.add(f.name)
    else:
        assert 0 < s["horizon"] < 1 and 0 <= s["focus"] <= 1 and 0 < s["gain"] <= 1.2, f"Scene {sid} is badly calibrated"
        assert (pathlib.Path("public") / s["image_url"]).is_file(), f"Missing photo for {sid}"
        assert (pathlib.Path("public") / s["maps_url"]).is_file(), f"Missing 3D maps for {sid}"
        used_scene_files.add(pathlib.Path(s["image_url"]).name)
        used_scene_files.add(pathlib.Path(s["maps_url"]).name)
    if s.get("osm_url"):
        assert (pathlib.Path("public") / s["osm_url"]).is_file(), f"Missing OSM 3D surround for {sid}"
        used_scene_files.add(pathlib.Path(s["osm_url"]).name)

stray = {f.name for f in pathlib.Path("public/scenes").iterdir() if f.is_file()} - used_scene_files
assert not stray, f"Unused scene files: {sorted(stray)}"

for g in data["gallery"]:
    if g["category"] == "photo":
        assert g["credit"], f"Missing photo credit in {g['id']}"
        assert (pathlib.Path("public") / g["image_url"]).is_file(), f"Missing photo {g['image_url']}"
    else:
        assert len(g["youtube_video_id"]) == 11, f"Invalid YouTube ID in {g['id']}"
    assert g["source_url"].startswith("https://"), f"Invalid source_url in {g['id']}"
    assert g["preset_id"] in preset_ids, f"Unknown preset_id {g['preset_id']} in {g['id']}"

played = set(re.findall(r"\b(?:boom|far|launch|crackle|bell)\d*\b", pathlib.Path("public/src/engine/audio.js").read_text(encoding="utf-8")))
for f in pathlib.Path("public/audio").glob("*.mp3"):
    assert f.stem in played or f.stem.rstrip("0123456789") in played, f"Unused recording {f}"

designs = pathlib.Path("public/src/engine/shells.js").read_text(encoding="utf-8")
for sid in shell_ids:
    assert f"\n  {sid}(b) {{" in designs, f"Shell {sid} has no 3D design"

print(f"OK: contract.json verified ({len(shell_ids)} shells, {len(preset_ids)} presets, {len(scene_ids)} real 3D scenes [{len(china_scenes)} China, {len(global_scenes)} Global], {len(data['gallery'])} gallery).")

def rel_lum(hex_str):
    h = hex_str.lstrip("#")
    r, g, b = [int(h[i:i+2], 16) / 255.0 for i in (0, 2, 4)]
    def lin(c):
        return c / 12.92 if c <= 0.03928 else ((c + 0.055) / 1.055) ** 2.4
    return 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b)

def ratio(c1, c2):
    l1, l2 = rel_lum(c1), rel_lum(c2)
    hi, lo = max(l1, l2), min(l1, l2)
    return (hi + 0.05) / (lo + 0.05)

t = data["design_tokens"]
s01 = ratio(t["surface_0"], t["surface_1"])
s12 = ratio(t["surface_1"], t["surface_2"])
assert s01 >= t["min_surface_ratio"], f"surface_0/surface_1 ratio {s01:.3f} < {t['min_surface_ratio']}"
assert s12 >= t["min_surface_ratio"], f"surface_1/surface_2 ratio {s12:.3f} < {t['min_surface_ratio']}"

for ink_key in ("text_primary", "text_secondary", "text_muted"):
    c = ratio(t[ink_key], t["surface_2"])
    assert c >= t["min_text_contrast"], f"{ink_key} vs surface_2 contrast {c:.2f} < {t['min_text_contrast']}"

accent_cta = ratio(t["accent"], t["accent_ink"])
assert accent_cta >= t["min_text_contrast"], f"accent/accent_ink contrast {accent_cta:.2f} < {t['min_text_contrast']}"

print(f"OK: WCAG & Stilva surface ratios passed (s0/s1={s01:.2f}, s1/s2={s12:.2f}, primary={ratio(t['text_primary'], t['surface_2']):.2f}:1, muted={ratio(t['text_muted'], t['surface_2']):.2f}:1, accent={accent_cta:.2f}:1).")
EOF

echo "=== [2/5] Checking Repo Doc Budget (<= 5 .md files, AGENTS.md <= 80L & <= 12KB) ==="
MD_COUNT=$(find . -maxdepth 3 -name "*.md" -not -path "./.git/*" -not -path "./node_modules/*" | wc -l | tr -d ' ')
if [ "$MD_COUNT" -gt 5 ]; then
  echo "FAIL: Found $MD_COUNT .md files (max 5 allowed)."
  exit 1
fi
AGENTS_LINES=$(wc -l < AGENTS.md | tr -d ' ')
AGENTS_BYTES=$(wc -c < AGENTS.md | tr -d ' ')
if [ "$AGENTS_LINES" -gt 80 ] || [ "$AGENTS_BYTES" -gt 12288 ]; then
  echo "FAIL: AGENTS.md exceeds budget (${AGENTS_LINES}L, ${AGENTS_BYTES}B)."
  exit 1
fi
echo "OK: ${MD_COUNT} .md files; AGENTS.md is ${AGENTS_LINES} lines (${AGENTS_BYTES} bytes)."

echo "=== [3/5] Checking Anti-Slop & Accessibility Invariants ==="
if grep -rn "bg-clip-text\|alert(" public/src public/styles public/index.html; then
  echo "FAIL: Forbidden anti-slop pattern detected."
  exit 1
fi
if ! grep -q "tabular-nums" public/styles/tokens.css; then
  echo "FAIL: tabular-nums missing from tokens.css."
  exit 1
fi
if ! grep -q "prefers-reduced-motion" public/styles/tokens.css; then
  echo "FAIL: prefers-reduced-motion missing from tokens.css."
  exit 1
fi
if grep -rnE "class=\"(topbar|countdown-pill|dock-btn)|btn-ignite|btn-quick|has\(\"debug\"\)|__stage" public/src public/index.html; then
  echo "FAIL: The retired toolbar, launch buttons or debug hook came back."
  exit 1
fi
echo "OK: Anti-slop & accessibility tokens verified."

echo "=== [4/5] Checking Required Files & Local Imports ==="
for f in \
  public/index.html \
  public/styles/tokens.css \
  public/styles/app.css \
  public/src/main.js \
  public/src/engine/audio.js \
  public/src/engine/shells.js \
  public/src/engine/fireworks3d.js \
  public/src/engine/pyro.js \
  public/src/engine/world.js \
  public/src/engine/post.js \
  public/src/engine/bell.js \
  public/src/engine/bell-calendar.js \
  public/src/engine/game.js \
  public/src/ui/press.js \
  public/src/ui/bell-keeper.js \
  public/vendor/three.module.min.js \
  public/audio/boom1.mp3 \
  public/audio/launch1.mp3 \
  public/audio/bell.mp3 \
  public/src/ui/studio.js \
  public/src/ui/scenes.js \
  public/src/ui/gallery.js \
  public/data/contract.json \
  public/_headers \
  wrangler.toml \
  scripts/deploy_cf.sh; do
  [ -f "$f" ] || { echo "FAIL: Missing $f"; exit 1; }
done
echo "OK: All required runtime & Cloudflare deploy files exist."

echo "=== [5/5] Checking Gzipped Bundle Budget (< 60 KB) ==="
GZIP_BYTES=$(cat public/styles/*.css public/src/*.js public/src/engine/*.js public/src/ui/*.js | gzip -c | wc -c | tr -d ' ')
if [ "$GZIP_BYTES" -gt 61440 ]; then
  echo "FAIL: Gzipped local JS+CSS bundle is ${GZIP_BYTES} bytes (> 60 KB budget)."
  exit 1
fi
echo "OK: Local JS+CSS gzipped bundle is ${GZIP_BYTES} bytes (well under 60 KB budget)."
echo "ALL INVARIANT GATES PASSED."
