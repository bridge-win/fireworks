"""Turn credited night photographs into stage scenes (photo + mask + thumbnail).

Usage: python scripts/build_scenes.py SOURCE_DIR [scene_id ...]
Needs: pillow numpy opencv-python-headless torch transformers

SOURCE_DIR holds the untouched originals as <scene_id>.jpg, downloaded from each scene's
source_url in shared/contract.json. The optional "crop" [left, top, right, bottom] there is in
fractions of the original. Pixels are only cropped and resized, never repainted.
Mask: top half = solid things that hide the sky, bottom half = open water.
"""
import json
import pathlib
import sys

import cv2
import numpy as np
import torch
from PIL import Image
from transformers import AutoImageProcessor, SegformerForSemanticSegmentation

ROOT = pathlib.Path(__file__).resolve().parent.parent
OUT = ROOT / "public" / "scenes"
MODEL = "nvidia/segformer-b4-finetuned-ade-512-512"
SKY, WATER = {"sky"}, {"water", "sea", "river", "lake"}
WIDTH, MASK_WIDTH, THUMB = 2560, 1280, (320, 200)
Image.MAX_IMAGE_PIXELS = None


def guided(guide, p, radius, eps):
    """Guided filter: snap a coarse probability map to the edges in the photo."""
    box = lambda x: cv2.blur(x, (radius, radius))
    mg, mp = box(guide), box(p)
    a = (box(guide * p) - mg * mp) / (box(guide * guide) - mg * mg + eps)
    return np.clip(box(a) * guide + box(mp - a * mg), 0, 1)


def probabilities(model, processor, device, image):
    """Sky and water probability, averaged over a normal and a brightened exposure."""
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


def build(scene, source, tools):
    image = Image.open(source / f"{scene['id']}.jpg").convert("RGB")
    left, top, right, bottom = scene.get("crop", [0, 0, 1, 1])
    w, h = image.size
    image = image.crop((round(left * w), round(top * h), round(right * w), round(bottom * h)))
    width = min(WIDTH, image.width)
    image = image.resize((width, round(width * image.height / image.width)), Image.LANCZOS)
    image.save(OUT / f"{scene['id']}.webp", quality=80, method=6)
    thumb = image.copy()
    ratio, focus = THUMB[0] / THUMB[1], scene["focus"]
    tw = min(thumb.width, round(thumb.height * ratio))
    th = round(tw / ratio)
    x = int(np.clip(focus * thumb.width - tw / 2, 0, thumb.width - tw))
    y = int(np.clip(scene["horizon"] * thumb.height - th * 0.7, 0, thumb.height - th))
    thumb.crop((x, y, x + tw, y + th)).resize(THUMB, Image.LANCZOS).save(OUT / f"{scene['id']}-thumb.webp", quality=74, method=6)

    small = image.resize((MASK_WIDTH, round(MASK_WIDTH * image.height / image.width)), Image.LANCZOS)
    size = small.size
    sky, water = (cv2.resize(p.astype(np.float32), size, interpolation=cv2.INTER_CUBIC) for p in probabilities(*tools, small))
    luma = cv2.cvtColor(np.asarray(small), cv2.COLOR_RGB2GRAY).astype(np.float32) / 255
    guide = np.sqrt(luma)
    solid = 1 - guided(guide, (sky > 0.5).astype(np.float32), 9, 4e-4)
    solid = np.clip((solid - 0.25) / 0.5, 0, 1)
    row = round(scene["horizon"] * size[1])
    solid[min(size[1] - 1, row + 8):] = 1  # there is no sky below the horizon
    labels = cv2.connectedComponents((solid > 0.4).astype(np.uint8))[1]
    solid[(labels > 0) & (labels != labels[-1, 0])] = 0  # nothing floats free in the sky
    wet = np.clip((guided(guide, (water > 0.5).astype(np.float32), 9, 4e-3) - 0.25) / 0.5, 0, 1)
    wet[:max(0, row - 2)] = 0
    if not scene["water"]:
        wet[:] = 0
    stacked = np.vstack([solid, wet])
    Image.fromarray((stacked * 255).astype(np.uint8)).save(OUT / f"{scene['id']}-mask.webp", quality=60, method=6)
    print(f"{scene['id']}: {image.size}, solid {solid.mean():.2f}, water {wet.mean():.2f}", flush=True)


def main():
    source, wanted = pathlib.Path(sys.argv[1]), set(sys.argv[2:])
    device = "mps" if torch.backends.mps.is_available() else "cuda" if torch.cuda.is_available() else "cpu"
    model = SegformerForSemanticSegmentation.from_pretrained(MODEL).to(device).eval()
    tools = (model, AutoImageProcessor.from_pretrained(MODEL), device)
    OUT.mkdir(parents=True, exist_ok=True)
    for scene in json.loads((ROOT / "shared" / "contract.json").read_text(encoding="utf-8"))["scenes"]:
        if not wanted or scene["id"] in wanted:
            build(scene, source, tools)


if __name__ == "__main__":
    main()
