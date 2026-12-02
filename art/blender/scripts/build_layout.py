"""Office shell + placed preview, read from art/layout.json (written by `npm run layout:export`
from src/renderer/layout.ts, the single source of truth for the floor plan).

Run in office.blend after build_office.py: exec(open(r"<repo>/art/blender/scripts/build_layout.py").read())
Collections:
  OfficeShell    SM_OfficeShell (floors, walls, trim; exported) and SM_OfficeShell_Glass (the glass
                 panes above the low walls, separate so the renderer can choose how to draw them).
  OfficePreview  copies of the OfficeProps placed like the renderer does (not exported).
Renderer frame (x, z, rot about +y) -> Blender (x, -z), rotZ = rot.
"""
import json
import math
import os
import sys

import bpy

SCRIPTS = r"C:\Users\jorge\Documents\Jorge\Claude\Agent Office Widget\Agent-Office-Widget\art\blender\scripts"
REPO = os.path.dirname(os.path.dirname(os.path.dirname(SCRIPTS)))
if SCRIPTS not in sys.path:
    sys.path.insert(0, SCRIPTS)
import importlib

import bkit

importlib.reload(bkit)
from bkit import Builder, fresh_collection, material, tris

with open(os.path.join(REPO, "art", "layout.json"), encoding="utf-8") as f:
    L = json.load(f)

M_PROPS = material("M_Props", "vcol")
M_GLASS = material("M_Glass", "glass", "#cfe6f2", alpha=0.25)
H, LOW, T = L["wallHeight"], L["lowWall"], L["wallThickness"]
GLASS_TOP = 2.2
WALL, LOW_WALL, SLAB, BASE, FRAME = "#e6e1d6", "#d9d3c6", "#5f584e", "#6f6a60", "#8e877a"


def wall_box(w):
    """(size, centre) of a wall in Blender, from its renderer centre line."""
    along_x = abs(w["x1"] - w["x0"]) > abs(w["z1"] - w["z0"])
    length = math.hypot(w["x1"] - w["x0"], w["z1"] - w["z0"])
    sx, sy = (length, T) if along_x else (T, length)
    cx, cz = (w["x0"] + w["x1"]) / 2, (w["z0"] + w["z1"]) / 2
    return sx, sy, cx, -cz, along_x


def shell(coll):
    b = Builder()
    for fl in L["floors"]:
        w, d = fl["x1"] - fl["x0"], fl["z1"] - fl["z0"]
        cx, cy = (fl["x0"] + fl["x1"]) / 2, -(fl["z0"] + fl["z1"]) / 2
        if not fl.get("overlay"):
            b.box((w + 0.3, d + 0.3, 0.15), (cx, cy, -0.095), SLAB)
        b.plane(w, d, (cx, cy, 0.0005 if fl.get("overlay") else -0.001), fl["colour"], rot=(-90, 0, 0))
    for w in L["walls"]:
        sx, sy, cx, cy, along_x = wall_box(w)
        y0 = w.get("y0", 0.0)
        low = w["h"] < H - 0.5 and not y0
        b.box((sx, sy, w["h"]), (cx, cy, y0 + w["h"] / 2), LOW_WALL if low else WALL)
        if w.get("glass"):
            b.box((sx, sy, 0.05), (cx, cy, GLASS_TOP + 0.025), FRAME)  # rail
            for px, pz in ((w["x0"], w["z0"]), (w["x1"], w["z1"])):
                b.box((0.05, 0.05, GLASS_TOP - LOW), (px, -pz, LOW + (GLASS_TOP - LOW) / 2), FRAME)
    # Skirting along the back wall's room side.
    back = max((w for w in L["walls"] if abs(w["z0"] - w["z1"]) < 1e-6), key=lambda w: abs(w["x1"] - w["x0"]))
    b.box((abs(back["x1"] - back["x0"]), 0.02, 0.08), ((back["x0"] + back["x1"]) / 2, -back["z0"] - T / 2 - 0.01, 0.04), BASE)
    main = b.make("SM_OfficeShell", coll, [M_PROPS])

    g = Builder()
    for w in L["walls"]:
        if w.get("glass"):
            sx, sy, cx, cy, along_x = wall_box(w)
            g.box((sx, 0.02, GLASS_TOP - LOW) if along_x else (0.02, sy, GLASS_TOP - LOW), (cx, cy, LOW + (GLASS_TOP - LOW) / 2), "#ffffff")
    g.make("SM_OfficeShell_Glass", coll, [M_GLASS])
    return main


def place(lib, coll, p):
    name = p["prop"]
    rot = math.radians(p.get("rot", 0.0))
    loc = (p["x"], -p["z"], p.get("y", 0.0))
    src = lib.get(name)
    if src is None:  # not modelled: footprint box, so the preview still shows the gap
        f = L["footprints"][name]
        b = Builder()
        b.box((f["w"], f["d"], f["h"]), (f.get("ox", 0.0), -f.get("oz", 0.0), 0 if f.get("centred") else f["h"] / 2), f["colour"])
        ob = b.make(f"BX_{name[3:]}", coll, [M_PROPS])
    else:
        ob = src.copy()
        ob.animation_data_clear()
        coll.objects.link(ob)
        for child in src.children:
            c = child.copy()
            c.animation_data_clear()
            coll.objects.link(c)
            c.parent = ob
    ob.location = loc
    ob.rotation_euler = (0, 0, rot)
    ob.scale = (1, 1, 1)
    return ob


if getattr(bpy.context, "object", None) and bpy.context.object.mode != "OBJECT":
    bpy.ops.object.mode_set(mode="OBJECT")
for stale in ("V2_Shell", "V2_Preview"):
    c = bpy.data.collections.get(stale)
    if c:
        for o in list(c.all_objects):
            bpy.data.objects.remove(o, do_unlink=True)
        bpy.data.collections.remove(c)
lib = {o.name: o for o in bpy.data.collections["OfficeProps"].objects if o.parent is None}
shell_coll = fresh_collection("OfficeShell")
prev_coll = fresh_collection("OfficePreview")
shell(shell_coll)
missing = sorted({p["prop"] for p in L["placements"] if p["prop"] not in lib})
for p in L["placements"]:
    place(lib, prev_coll, p)
for o in bpy.data.collections["OfficeProps"].all_objects:
    o.hide_set(True)

shell_tris = {o.name: tris(o) for o in shell_coll.objects}
total = sum(shell_tris.values()) + sum(tris(o) for o in prev_coll.all_objects if o.type == "MESH")
print(f"layout: {len(L['placements'])} placements, shell {shell_tris}, whole office {total} tris, not modelled: {missing or 'none'}")
