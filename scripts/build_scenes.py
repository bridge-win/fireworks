"""Build 3D relief stage assets from credited night photographs.

Generates per scene in public/scenes/:
  - <id>.webp        : clean high-res real night photograph (max 2560px wide)
  - <id>-maps.webp   : 3-channel RGB map (R = solid occlusion, G = water mask, B = smooth 3D depth)
  - <id>-thumb.webp  : 320x200 thumbnail for the Scene Picker

Usage:
  uv run --python 3.12 --with pillow --with numpy --with opencv-python-headless --with torch --with transformers \
    python3 scripts/build_scenes.py SOURCE_DIR [scene_id ...]
"""
import json
import pathlib
import sys

import cv2
import numpy as np
import torch
from PIL import Image
from transformers import (
    AutoImageProcessor,
    AutoModelForDepthEstimation,
    SegformerForSemanticSegmentation,
)

ROOT = pathlib.Path(__file__).resolve().parent.parent
OUT = ROOT / "public" / "scenes"
SEG_MODEL = "nvidia/segformer-b4-finetuned-ade-512-512"
DEPTH_MODEL = "depth-anything/Depth-Anything-V2-Small-hf"
SKY, WATER = {"sky"}, {"water", "sea", "river", "lake"}
WIDTH, MAP_WIDTH, THUMB = 2560, 1024, (320, 200)
Image.MAX_IMAGE_PIXELS = None


def guided(guide, p, radius, eps):
    """Guided filter: snap a coarse probability map to crisp edges in the photo."""
    box = lambda x: cv2.blur(x, (radius, radius))
    mg, mp = box(guide), box(p)
    a = (box(guide * p) - mg * mp) / (box(guide * guide) - mg * mg + eps)
    return np.clip(box(a) * guide + box(mp - a * mg), 0, 1)


def seg_probabilities(model, processor, device, image):
    """Sky and water probability, averaged over normal and shadow-lifted exposures."""
    ids = model.config.id2label
    total = None
    for gamma in (1.0, 0.55):
        lifted = Image.fromarray((255 * (np.asarray(image) / 255.0) ** gamma).astype(np.uint8))
        inputs = processor(lifted, return_tensors="pt", do_resize=True, size={"height": 768, "width": 1152}).to(device)
        with torch.no_grad():
            p = model(**inputs).logits.softmax(1)[0].float().cpu().numpy()
        total = p if total is None else total + p
    pick = lambda names: sum(total[i] for i in ids if ids[i].split(",")[0] in names) / 2
    return pick(SKY), pick(WATER)


def depth_map(model, processor, device, image):
    """Relative monocular depth (higher = closer to viewer) via Depth-Anything-V2."""
    lifted = Image.fromarray((255 * (np.asarray(image) / 255.0) ** 0.72).astype(np.uint8))
    inputs = processor(images=lifted, return_tensors="pt").to(device)
    with torch.no_grad():
        pred = model(**inputs).predicted_depth[0].float().cpu().numpy()
    return pred


def find_source(source_dir, sid):
    for ext in (".jpg", ".jpeg", ".png", ".webp"):
        p = source_dir / f"{sid}{ext}"
        if p.is_file():
            return p
    return None


def build(scene, source_dir, tools):
    seg_model, seg_proc, depth_model, depth_proc, device = tools
    src = find_source(source_dir, scene["id"])
    if src is None:
        print(f"SKIP {scene['id']}: no source image in {source_dir}", flush=True)
        return

    image = Image.open(src).convert("RGB")
    if "crop" in scene:
        left, top, right, bottom = scene["crop"]
        w, h = image.size
        image = image.crop((round(left * w), round(top * h), round(right * w), round(bottom * h)))
    width = min(WIDTH, image.width)
    if image.width != width:
        image = image.resize((width, round(width * image.height / image.width)), Image.LANCZOS)
    image.save(OUT / f"{scene['id']}.webp", quality=82, method=6)

    # Crisp 16:10 thumbnail centered around focus & horizon
    thumb = image.copy()
    ratio, focus = THUMB[0] / THUMB[1], scene.get("focus", 0.5)
    tw = min(thumb.width, round(thumb.height * ratio))
    th = round(tw / ratio)
    x = int(np.clip(focus * thumb.width - tw / 2, 0, max(0, thumb.width - tw)))
    y = int(np.clip(scene.get("horizon", 0.6) * thumb.height - th * 0.68, 0, max(0, thumb.height - th)))
    thumb.crop((x, y, x + tw, y + th)).resize(THUMB, Image.LANCZOS).save(
        OUT / f"{scene['id']}-thumb.webp", quality=76, method=6
    )

    small = image.resize((MAP_WIDTH, round(MAP_WIDTH * image.height / image.width)), Image.LANCZOS)
    size = small.size  # (W, H)
    sky, water = (
        cv2.resize(p.astype(np.float32), size, interpolation=cv2.INTER_CUBIC)
        for p in seg_probabilities(seg_model, seg_proc, device, small)
    )
    luma = cv2.cvtColor(np.asarray(small), cv2.COLOR_RGB2GRAY).astype(np.float32) / 255.0
    guide = np.sqrt(luma)

    # R: Solid occlusion mask (buildings, pagodas, mountains, terrain)
    solid = 1.0 - guided(guide, (sky > 0.48).astype(np.float32), 9, 4e-4)
    solid = np.clip((solid - 0.25) / 0.5, 0.0, 1.0)
    row = round(scene.get("horizon", 0.6) * size[1])
    solid[min(size[1] - 1, row + 8):] = 1.0
    labels = cv2.connectedComponents((solid > 0.4).astype(np.uint8))[1]
    solid[(labels > 0) & (labels != labels[-1, 0])] = 0.0

    # G: Water surface mask
    wet = np.clip((guided(guide, (water > 0.48).astype(np.float32), 9, 4e-3) - 0.25) / 0.5, 0.0, 1.0)
    wet[:max(0, row - 2)] = 0.0
    if not scene.get("water", False):
        wet[:] = 0.0

    # B: Smooth 3D relief depth map (0 = sky/far, 1 = nearest foreground)
    raw_depth = cv2.resize(depth_map(depth_model, depth_proc, device, small).astype(np.float32), size, interpolation=cv2.INTER_CUBIC)
    solid_pixels = raw_depth[solid > 0.5]
    if solid_pixels.size > 100:
        lo, hi = np.percentile(solid_pixels, [5, 97])
        depth = np.clip((raw_depth - lo) / max(hi - lo, 1e-4), 0.0, 1.0)
    else:
        depth = np.zeros_like(raw_depth)
    # Zero out sky depth, gently smooth for artifact-free 3D mesh displacement
    depth = depth * solid
    depth = cv2.GaussianBlur(depth, (21, 21), 6.0) * np.clip(solid * 1.4, 0.0, 1.0)
    # Feather depth to zero near image borders so the 3D dome blends seamlessly into 360° sky
    edge_x = np.minimum(np.linspace(0, 1, size[0]), np.linspace(1, 0, size[0]))
    edge_x = np.clip(edge_x / 0.08, 0.0, 1.0)[None, :]
    depth *= edge_x

    packed = np.stack([solid, wet, depth], axis=-1)
    Image.fromarray((np.clip(packed, 0, 1) * 255).astype(np.uint8)).save(
        OUT / f"{scene['id']}-maps.webp", quality=82, method=6
    )
    print(
        f"OK {scene['id']}: {image.size}, solid={solid.mean():.2f}, water={wet.mean():.2f}, depth={depth.mean():.2f}",
        flush=True,
    )


def main():
    source_dir, wanted = pathlib.Path(sys.argv[1]), set(sys.argv[2:])
    device = "mps" if torch.backends.mps.is_available() else "cuda" if torch.cuda.is_available() else "cpu"
    print(f"Loading SegFormer + Depth-Anything-V2 on {device}...", flush=True)
    seg_model = SegformerForSemanticSegmentation.from_pretrained(SEG_MODEL).to(device).eval()
    seg_proc = AutoImageProcessor.from_pretrained(SEG_MODEL)
    depth_model = AutoModelForDepthEstimation.from_pretrained(DEPTH_MODEL).to(device).eval()
    depth_proc = AutoImageProcessor.from_pretrained(DEPTH_MODEL)
    tools = (seg_model, seg_proc, depth_model, depth_proc, device)
    OUT.mkdir(parents=True, exist_ok=True)
    contract = json.loads((ROOT / "shared" / "contract.json").read_text(encoding="utf-8"))
    for scene in contract["scenes"]:
        if scene.get("mode", "relief3d") != "relief3d":
            continue
        if not wanted or scene["id"] in wanted:
            build(scene, source_dir, tools)


if __name__ == "__main__":
    main()
