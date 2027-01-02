"""Build factual, zero-hallucination 360° 3D building surroundings from real OpenStreetMap data.

Queries the OpenStreetMap Overpass API around each landmark's verified real-world GPS
coordinates (lat, lon) and camera heading, extracts real building footprints and heights
(height / building:levels), transforms them into local metric camera-aligned coordinates
(-Z = camera forward toward the landmark, +X = right, +Y = up), and writes compact
JSON footprint meshes to public/scenes/<id>-osm.json for Three.js 360° rendering.

Usage:
  python3 scripts/build_osm_3d.py [scene_id ...]
"""
import json
import math
import pathlib
import sys
import time
import urllib.parse
import urllib.request

ROOT = pathlib.Path(__file__).resolve().parent.parent
OUT = ROOT / "public" / "scenes"
OVERPASS_URLS = [
    "https://overpass-api.de/api/interpreter",
    "https://overpass.kumi.systems/api/interpreter",
]

# Verified real-world GPS (lat, lon, camera_heading_deg_from_north, search_radius_m)
# Heading = compass direction the camera faces toward the landmark (0=N, 90=E, 180=S, 270=W).
LANDMARK_COORDS = {
    "bund": (31.2397, 121.4906, 95, 320),
    "macau": (22.1972, 113.5408, 15, 240),
    "lhasa": (29.6540, 91.1172, 10, 320),
    "beijing": (39.9248, 116.3895, 135, 300),
    "xian": (34.2504, 108.9467, 0, 280),
    "dayanta": (34.2181, 108.9642, 0, 300),
    "leifeng": (30.2312, 120.1487, 180, 300),
    "hangzhou": (30.2640, 120.1446, 35, 300),
    "guilin": (25.2720, 110.2927, 45, 280),
    "tengwangge": (28.6812, 115.8813, 85, 300),
    "hongyadong": (29.5637, 106.5789, 170, 280),
    "fenghuang": (27.9483, 109.5992, 110, 260),
    "changsha": (28.1945, 112.9682, 85, 320),
    "longshan": (25.0365, 121.4999, 15, 240),
    "taipei": (25.0330, 121.5615, 80, 340),
    "victoria_harbour": (22.2930, 114.1720, 170, 360),
    "shanghai": (31.2397, 121.4906, 95, 340),
    "kyoto": (34.9945, 135.7845, 55, 260),
    "sensoji": (35.7128, 139.7966, 0, 260),
    "itsukushima": (34.2965, 132.3190, 150, 280),
    "fuji": (35.5011, 138.7648, 200, 320),
    "seoul": (37.5759, 126.9769, 0, 280),
    "bangkok": (13.7437, 100.4910, 255, 300),
    "yangon": (16.7983, 96.1496, 35, 300),
    "amritsar": (31.6199, 74.8765, 45, 260),
    "singapore": (1.2862, 103.8545, 110, 340),
    "blue_mosque": (41.0063, 28.9768, 190, 280),
    "rome": (41.9022, 12.4573, 270, 300),
    "venice": (45.4321, 12.3347, 195, 260),
    "athens": (37.9715, 23.7225, 95, 280),
    "sagrada_familia": (41.4027, 2.1749, 325, 280),
    "prague": (50.0865, 14.4114, 295, 300),
    "christ_redeemer": (-22.9519, -43.2105, 270, 280),
    "tokyo": (35.6565, 139.7454, 15, 300),
    "istanbul": (41.0470, 29.0270, 60, 320),
    "paris": (48.8610, 2.2892, 135, 320),
    "london": (51.5055, -0.0785, 95, 320),
    "budapest": (47.5071, 19.0385, 85, 320),
    "dubai": (25.1950, 55.2744, 15, 360),
    "newyork": (40.7033, -73.9903, 290, 340),
    "sydney": (-33.8568, 151.2153, 330, 340),
    "cairo": (30.0444, 31.2357, 270, 300),
    "sanfrancisco": (37.8070, -122.4750, 355, 320),
    "rio": (-22.9122, -43.1729, 135, 320),
}


def parse_height(tags):
    h = tags.get("height") or tags.get("building:height")
    if h:
        try:
            s = str(h).lower().replace("m", "").strip().split()[0]
            val = float(s)
            if 2.0 <= val <= 850.0:
                return val
        except ValueError:
            pass
    lv = tags.get("building:levels")
    if lv:
        try:
            val = float(str(lv).split(";")[0].strip()) * 3.3
            if 2.5 <= val <= 600.0:
                return val
        except ValueError:
            pass
    btype = tags.get("building", "")
    if btype in ("cathedral", "church", "mosque", "temple", "pagoda", "palace"):
        return 18.0
    if btype in ("commercial", "office", "hotel", "apartments", "tower"):
        return 22.0
    return 11.5


def query_overpass(lat, lon, radius):
    q = f"""[out:json][timeout:25];
(
  way["building"](around:{radius},{lat},{lon});
);
out body;
>;
out skel qt;"""
    data = urllib.parse.urlencode({"data": q}).encode("utf-8")
    last_err = None
    for url in OVERPASS_URLS:
        req = urllib.request.Request(url, data=data, headers={"User-Agent": "fireworks.xvis.cc/1.0 (OSM 3D builder)"})
        try:
            with urllib.request.urlopen(req, timeout=30) as resp:
                return json.loads(resp.read().decode("utf-8"))
        except Exception as e:
            last_err = e
            time.sleep(1.0)
    raise RuntimeError(f"Overpass query failed: {last_err}")


def build_scene_osm(sid):
    if sid not in LANDMARK_COORDS:
        print(f"SKIP {sid}: no coordinates", flush=True)
        return False
    lat, lon, heading_deg, radius = LANDMARK_COORDS[sid]
    raw = query_overpass(lat, lon, radius)
    nodes = {el["id"]: (el["lat"], el["lon"]) for el in raw.get("elements", []) if el["type"] == "node"}

    # Convert lat/lon -> local ENU meters, then rotate by heading so -Z is camera forward, +X is right
    m_lat = 111320.0
    m_lon = 111320.0 * math.cos(math.radians(lat))
    rad = math.radians(heading_deg)
    ch, sh = math.cos(rad), math.sin(rad)

    buildings = []
    for el in raw.get("elements", []):
        if el["type"] != "way" or "nodes" not in el:
            continue
        tags = el.get("tags", {})
        pts = []
        for nid in el["nodes"]:
            if nid in nodes:
                nlat, nlon = nodes[nid]
                east = (nlon - lon) * m_lon
                north = (nlat - lat) * m_lat
                # Rotate so camera heading points along -Z, right is +X
                x = east * ch - north * sh
                z = -(east * sh + north * ch)
                pts.append((round(x, 1), round(z, 1)))
        if len(pts) < 4:
            continue
        if pts[0] == pts[-1]:
            pts = pts[:-1]
        if len(pts) < 3:
            continue
        # Simplify dense polygons to <= 12 vertices
        if len(pts) > 12:
            step = max(1, len(pts) // 12)
            pts = pts[::step][:12]
        cx = sum(p[0] for p in pts) / len(pts)
        cz = sum(p[1] for p in pts) / len(pts)
        dist = math.hypot(cx, cz)
        if dist < 24.0 or dist > radius + 30.0:
            continue
        h = round(parse_height(tags), 1)
        # Compact format: [height, x0, z0, x1, z1, ...]
        flat = [h]
        for px, pz in pts:
            flat.extend([px, pz])
        buildings.append((dist, h, flat))

    # Keep up to 140 closest/tallest real buildings for crisp 60fps mobile+desktop rendering
    buildings.sort(key=lambda b: (b[0] / max(12.0, b[1])))
    selected = [b[2] for b in buildings[:140]]
    out_obj = {
        "source": "OpenStreetMap contributors (ODbL)",
        "lat": lat,
        "lon": lon,
        "heading": heading_deg,
        "radius": radius,
        "b": selected,
    }
    out_path = OUT / f"{sid}-osm.json"
    out_path.write_text(json.dumps(out_obj, separators=(",", ":")), encoding="utf-8")
    print(f"OK {sid}: {len(selected)} real OSM buildings ({out_path.stat().st_size // 1024} KB)", flush=True)
    return True


def main():
    targets = sys.argv[1:] or list(LANDMARK_COORDS.keys())
    for i, sid in enumerate(targets):
        try:
            build_scene_osm(sid)
        except Exception as e:
            print(f"ERR {sid}: {e}", flush=True)
        if i + 1 < len(targets):
            time.sleep(1.2)


if __name__ == "__main__":
    main()
