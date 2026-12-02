"""Office props (PRD §7): one library object per SM_ prop, plus the door and bell clips.

Run inside Blender: exec(open(r"<repo>/art/blender/scripts/build_office.py").read())
Collection OfficeProps: each prop at its own origin (floor contact, front = -Y), laid out in a row at
y = 8 for review; exported to SM_OfficeProps.glb at the origin. The shell and the placed preview come
from art/layout.json (build_layout.py).
"""
import math
import os
import sys

import bpy

SCRIPTS = r"C:\Users\jorge\Documents\Jorge\Claude\Agent Office Widget\Agent-Office-Widget\art\blender\scripts"
if SCRIPTS not in sys.path:
    sys.path.insert(0, SCRIPTS)
import importlib

import bkit

importlib.reload(bkit)
from bkit import Builder, fresh_collection, material, tris

# ------------------------------------------------------------------------- palette (sRGB)
C = {
    "wood": "#b08457", "wood_dark": "#7a5a3a", "metal": "#8d949c", "metal_dark": "#5d636b",
    "plastic": "#2b2f36", "plastic_mid": "#454b55", "key": "#d6d8dc", "cream": "#e8dfcc",
    "fabric": "#7f93a3", "fabric_cap": "#c9ccd1", "seat": "#dddddd", "cushion": "#5d6f8f",
    "cushion_dark": "#4d5d7a", "gold": "#d8b84a", "paper": "#f4f1e8", "line": "#9aa3ad",
    "brown": "#7a4e2d", "cardboard": "#c49a6c", "tape": "#e2cf9e", "green": "#4f8a4b",
    "green_dark": "#3c6e3a", "terracotta": "#b86b4b", "soil": "#4a3a2c", "water": "#9cc8e8",
    "white": "#f2f2ee", "red": "#c0443c", "blue": "#3d6fa8", "yellow": "#d9b23c",
    "carpet_a": "#7d8794", "carpet_b": "#76808d", "slab": "#8e877a", "wall": "#e6e1d6",
    "base": "#6f6a60", "trim": "#cfc8b9", "glass_frame": "#9aa1a8", "door": "#6b4f36",
}

M_PROPS = material("M_Props", "vcol")
M_SCREEN = material("M_Screen", "emit", "#1b2026", 1.0)
M_LAMP = material("M_LampHead", "emit", "#555b63", 1.0)
M_LIGHT = material("M_LightPanel", "emit", "#fff3d6", 1.5)
M_GLASS = material("M_Glass", "glass", "#cfe6f2", alpha=0.25)
M_PLATE = material("M_NamePlate", "flat", "#f4f1e8")

DESK_W, DESK_D, DESK_H = 1.3, 0.7, 0.74
SEAT_TOP = 0.215  # Termi's thighs rest here when seated (hips 0.27, thigh radius 0.045)


# ------------------------------------------------------------------------- props


def desk(coll):
    b = Builder()
    b.box((DESK_W, DESK_D, 0.05), (0, 0, DESK_H - 0.025), C["wood"])
    b.box((0.4, DESK_D * 0.9, DESK_H - 0.05), (0.43, 0, (DESK_H - 0.05) / 2), C["metal"])
    for i in range(3):  # drawer fronts on the worker's side (+Y)
        b.box((0.34, 0.012, 0.19), (0.43, DESK_D * 0.45 + 0.006, 0.12 + i * 0.21), C["metal_dark"])
    for y in (-DESK_D / 2 + 0.05, DESK_D / 2 - 0.05):
        b.box((0.05, 0.05, DESK_H - 0.05), (-DESK_W / 2 + 0.05, y, (DESK_H - 0.05) / 2), C["metal"])
    b.box((0.85, 0.02, 0.36), (-0.2, -DESK_D / 2 + 0.06, 0.45), C["wood_dark"])  # modesty panel, camera side
    return b.make("SM_Desk", coll, [M_PROPS])


def cubicle_desk(coll):
    b = Builder()
    top = 0.75
    b.box((1.3, 0.6, 0.05), (0, 0, top - 0.025), C["wood"])
    for x in (-0.6, 0.6):
        for y in (-0.25, 0.25):
            b.box((0.04, 0.04, top - 0.05), (x, y, (top - 0.05) / 2), C["metal"])
    return b.make("SM_CubicleDesk", coll, [M_PROPS])


def monitor(coll):
    b = Builder()
    b.box((0.18, 0.12, 0.015), (0, 0, 0.0075), C["plastic"])
    b.box((0.04, 0.03, 0.1), (0, 0.02, 0.06), C["plastic"])
    b.box((0.46, 0.04, 0.3), (0, 0, 0.22), C["plastic"], bevel=0.008)
    b.box((0.3, 0.05, 0.18), (0, 0.035, 0.22), C["plastic_mid"], taper=(0.8, 0.6))  # rear hump
    b.plane(0.4, 0.24, (0, -0.0205, 0.225), C["white"], mat=1)
    return b.make("SM_DeskMonitor", coll, [M_PROPS, M_SCREEN])


def keyboard(coll):
    b = Builder()
    b.box((0.36, 0.12, 0.018), (0, 0, 0.009), C["plastic_mid"])
    b.box((0.33, 0.09, 0.008), (0, 0, 0.022), C["key"])
    return b.make("SM_Keyboard", coll, [M_PROPS])


def mouse(coll):
    b = Builder()
    b.box((0.05, 0.08, 0.025), (0, 0, 0.0125), C["plastic_mid"], taper=(0.8, 0.8))
    return b.make("SM_Mouse", coll, [M_PROPS])


def desk_lamp(coll):
    b = Builder()
    b.cyl(0.06, 0.02, (0, 0, 0.01), C["metal_dark"], seg=6)
    b.box((0.025, 0.025, 0.3), (0, 0, 0.17), C["metal"])
    b.sphere(0.075, (0, 0, 0.37), C["white"], seg=8, rings=5, mat=1)
    return b.make("SM_DeskLamp", coll, [M_PROPS, M_LAMP])


def name_plate(coll):
    b = Builder()
    faces = b.box((0.22, 0.06, 0.05), (0, 0, 0.025), C["wood_dark"], taper=(1, 0.15))
    for f in faces:  # the slanted face towards the camera (-Y) gets the canvas texture
        f.normal_update()
        if f.normal.y < -0.5:
            f.material_index = 1
    ob = b.make("SM_NamePlate", coll, [M_PROPS, M_PLATE])
    me = ob.data
    uv = me.uv_layers.new(name="UVMap")
    for p in me.polygons:
        for li in p.loop_indices:
            co = me.vertices[me.loops[li].vertex_index].co
            uv.data[li].uv = ((co.x + 0.11) / 0.22, co.z / 0.05) if p.material_index == 1 else (0, 0)
    return ob


def office_chair(coll):
    b = Builder()
    for i in range(5):
        a = i * 72
        r = math.radians(a)
        b.box((0.2, 0.03, 0.025), (math.cos(r) * 0.1, math.sin(r) * 0.1, 0.035), C["plastic"], rot=(0, 0, a))
        b.box((0.03, 0.03, 0.025), (math.cos(r) * 0.2, math.sin(r) * 0.2, 0.0125), C["plastic_mid"])
    b.cyl(0.02, 0.11, (0, 0, 0.095), C["metal"], seg=6)
    base = b.make("SM_OfficeChair", coll, [M_PROPS])
    # Seat swivels about the column top (child object, PRD §9.4 step 4). Tinted with the session colour.
    s = Builder()
    s.box((0.34, 0.32, 0.06), (0, -0.02, SEAT_TOP - 0.15 - 0.03), C["seat"], bevel=0.015, tint=True)
    s.box((0.04, 0.03, 0.2), (0, 0.15, 0.12), C["plastic"])
    s.box((0.32, 0.05, 0.22), (0, 0.17, 0.3), C["seat"], bevel=0.015, tint=True)
    s.make("SM_OfficeChair_Seat", coll, [M_PROPS], loc=(0, 0, 0.15), parent=base)
    return base


def partition(coll):
    b = Builder()
    b.box((0.06, 1.1, 0.92), (0, 0, 0.46), C["fabric"])
    b.box((0.07, 1.12, 0.03), (0, 0, 0.935), C["fabric_cap"])
    return b.make("SM_CubiclePartition", coll, [M_PROPS])


def reception(coll):
    b = Builder()
    b.arc(0.55, 0.82, 0.0, 0.08, -90, 90, C["base"], seg=10)
    b.arc(0.55, 0.8, 0.08, 1.0, -90, 90, C["cream"], seg=10)
    b.arc(0.5, 0.88, 1.0, 1.05, -92, 92, C["wood"], seg=10)
    b.arc(0.3, 0.55, 0.0, 0.72, -90, 90, C["wood_dark"], seg=6)  # inner work shelf
    return b.make("SM_ReceptionCounter", coll, [M_PROPS])


def service_bell(coll):
    b = Builder()
    b.cyl(0.065, 0.015, (0, 0, 0.0075), C["wood_dark"], seg=8)
    b.dome(0.055, (0, 0, 0.015), C["gold"], seg=8, rings=2)
    b.cyl(0.008, 0.02, (0, 0, 0.078), C["gold"], seg=4)
    return b.make("SM_ServiceBell", coll, [M_PROPS])


def standing_table(coll):
    b = Builder()
    b.cyl(0.5, 0.05, (0, 0, 1.025), C["wood"], seg=12)
    b.cyl(0.04, 1.0, (0, 0, 0.5), C["metal"], seg=6)
    b.cyl(0.25, 0.03, (0, 0, 0.015), C["metal_dark"], seg=8)
    return b.make("SM_StandingTable", coll, [M_PROPS])


def mug(coll):
    b = Builder()
    b.cyl(0.035, 0.08, (0, 0, 0.04), C["white"], seg=6)
    b.box((0.012, 0.03, 0.05), (0.045, 0, 0.04), C["white"])
    return b.make("SM_Mug", coll, [M_PROPS])


def paper(coll):
    b = Builder()
    b.box((0.12, 0.004, 0.16), (0, 0, 0.08), C["paper"])
    for i in range(4):
        b.box((0.08, 0.002, 0.006), (0, -0.003, 0.13 - i * 0.025), C["line"])
    return b.make("SM_Paper", coll, [M_PROPS])


def briefcase(coll):
    """Origin at the top of the handle, so it hangs from the hand socket."""
    b = Builder()
    b.box((0.26, 0.07, 0.18), (0, 0, -0.12), C["brown"])
    b.box((0.08, 0.015, 0.015), (0, 0, -0.0075), C["plastic"])
    for x in (-0.035, 0.035):
        b.box((0.012, 0.015, 0.03), (x, 0, -0.02), C["plastic"])
    b.box((0.03, 0.074, 0.02), (0, 0, -0.06), C["gold"])
    return b.make("SM_Briefcase", coll, [M_PROPS])


def filing_cabinet(coll):
    b = Builder()
    b.box((0.45, 0.6, 1.0), (0, 0, 0.5), C["metal"])
    for i in range(3):
        z = 0.18 + i * 0.32
        b.box((0.4, 0.012, 0.28), (0, -0.306, z), C["metal_dark"] if i % 2 else C["metal"])
        b.box((0.12, 0.02, 0.02), (0, -0.316, z + 0.08), C["plastic"])
    return b.make("SM_FilingCabinet", coll, [M_PROPS])


def box_stack(coll):
    b = Builder()
    for size, center, rot in (
        ((0.5, 0.4, 0.35), (0, 0, 0.175), 0),
        ((0.45, 0.38, 0.3), (0.03, -0.02, 0.5), 8),
        ((0.3, 0.3, 0.22), (-0.05, 0.02, 0.76), -12),
    ):
        b.box(size, center, C["cardboard"], rot=(0, 0, rot))
        b.box((size[0] + 0.004, 0.06, 0.004), (center[0], center[1], center[2] + size[2] / 2), C["tape"], rot=(0, 0, rot))
    return b.make("SM_BoxStack", coll, [M_PROPS])


def bookshelf(coll):
    b = Builder()
    w, d, h = 0.8, 0.3, 1.5
    for x in (-w / 2 + 0.02, w / 2 - 0.02):
        b.box((0.04, d, h), (x, 0, h / 2), C["wood_dark"])
    b.box((w, 0.02, h), (0, d / 2 - 0.01, h / 2), C["wood_dark"])
    for z in (0.02, 0.5, 0.98, h - 0.02):
        b.box((w, d, 0.04), (0, 0, z), C["wood"])
    # Books as a few coloured blocks per shelf (block = several spines at this size).
    books = [C["red"], C["blue"], C["yellow"], C["green"], C["paper"]]
    for row, z in enumerate((0.04, 0.52, 1.0)):
        x = -w / 2 + 0.06
        for k, bw in enumerate((0.22, 0.16, 0.18)):
            bh = 0.26 + 0.05 * ((row + k) % 3)
            b.box((bw, 0.2, bh), (x + bw / 2, 0, z + bh / 2), books[(row * 2 + k) % len(books)])
            x += bw + 0.03
    return b.make("SM_Bookshelf", coll, [M_PROPS])


def couch(coll):
    b = Builder()
    b.box((1.6, 0.7, 0.22), (0, 0, 0.13), C["cushion_dark"])
    for x in (-0.38, 0.38):
        b.box((0.74, 0.56, 0.12), (x, -0.06, 0.3), C["cushion"], bevel=0.03)
    b.box((1.6, 0.18, 0.5), (0, 0.26, 0.45), C["cushion"], bevel=0.03)
    for x in (-0.78, 0.78):
        b.box((0.14, 0.7, 0.42), (x, 0, 0.29), C["cushion_dark"], bevel=0.03)
    for x in (-0.7, 0.7):
        for y in (-0.28, 0.28):
            b.box((0.05, 0.05, 0.04), (x, y, 0.02), C["wood_dark"])
    return b.make("SM_Couch", coll, [M_PROPS])


def coffee_table(coll):
    b = Builder()
    b.box((0.8, 0.5, 0.04), (0, 0, 0.33), C["wood"])
    b.box((0.7, 0.4, 0.02), (0, 0, 0.1), C["wood_dark"])
    for x in (-0.36, 0.36):
        for y in (-0.21, 0.21):
            b.box((0.04, 0.04, 0.31), (x, y, 0.155), C["wood_dark"])
    return b.make("SM_CoffeeTable", coll, [M_PROPS])


def plant(coll):
    b = Builder()
    b.cyl(0.18, 0.35, (0, 0, 0.175), C["terracotta"], seg=8, r2=0.2)
    b.cyl(0.18, 0.01, (0, 0, 0.35), C["soil"], seg=8)
    b.ico(0.28, (0, 0, 0.7), C["green"], scale=(1, 1, 1.2))
    b.ico(0.2, (0.15, -0.08, 0.95), C["green_dark"])
    b.ico(0.18, (-0.14, 0.1, 1.0), C["green"])
    return b.make("SM_Plant", coll, [M_PROPS])


def water_cooler(coll):
    b = Builder()
    b.box((0.32, 0.32, 0.95), (0, 0, 0.475), C["white"], bevel=0.02)
    b.box((0.2, 0.02, 0.12), (0, -0.165, 0.75), C["plastic_mid"])
    b.box((0.03, 0.03, 0.04), (-0.05, -0.18, 0.72), C["red"])
    b.box((0.03, 0.03, 0.04), (0.05, -0.18, 0.72), C["blue"])
    b.cyl(0.14, 0.36, (0, 0, 1.13), C["water"], seg=8, r2=0.1)
    return b.make("SM_WaterCooler", coll, [M_PROPS])


def door(coll):
    """Origin on the hinge; the leaf runs along -Y. +Z rotation opens it into the room (+X)."""
    b = Builder()
    b.box((0.05, 1.0, 2.08), (0, -0.5, 1.04), C["door"])
    b.box((0.052, 0.1, 0.5), (0, -0.5, 1.3), C["wood_dark"])  # window strip / panel
    for x in (-0.04, 0.04):
        b.box((0.03, 0.12, 0.025), (x, -0.88, 1.0), C["metal"])
    return b.make("SM_Door", coll, [M_PROPS])


def wall_clock(coll):
    """Face points -Y (into the room on the back wall). Hands rotate about local Y; 12 o'clock = +Z."""
    b = Builder()
    b.cyl(0.2, 0.04, (0, 0, 0), C["plastic"], seg=8, rot=(90, 0, 0))
    b.cyl(0.18, 0.005, (0, -0.0225, 0), C["white"], seg=8, rot=(90, 0, 0))
    base = b.make("SM_WallClock", coll, [M_PROPS])
    for name, length, width, y in (("SM_WallClock_HourHand", 0.1, 0.018, -0.03), ("SM_WallClock_MinuteHand", 0.15, 0.012, -0.034)):
        h = Builder()
        h.box((width, 0.003, length), (0, 0, length / 2 - 0.015), C["plastic"])
        h.make(name, coll, [M_PROPS], loc=(0, y, 0), parent=base)
    return base


def light_panel(coll):
    """Wall-mounted light bar on the trim; lit face points down-and-out (-Y)."""
    b = Builder()
    b.box((0.9, 0.08, 0.05), (0, 0, 0), C["trim"])
    b.plane(0.86, 0.04, (0, -0.0405, -0.005), C["white"], mat=1)
    return b.make("SM_CeilingLight", coll, [M_PROPS, M_LIGHT])


def meeting_room(coll):
    """2.2 × 2.9 m glass room for the back-left corner: glass on the front (-Y) and room (+X) sides,
    door gap on the +X side. Origin at the floor centre."""
    b = Builder()
    w, d, h = 2.2, 2.9, 2.2
    fr = C["glass_frame"]
    posts = [(-w / 2, -d / 2), (w / 2, -d / 2), (w / 2, d / 2), (w / 2, -d / 2 + 0.9), (w / 2, -d / 2 + 1.7)]
    for x, y in posts:
        b.box((0.05, 0.05, h), (x, y, h / 2), fr)
    b.box((w, 0.05, 0.05), (0, -d / 2, h), fr)
    b.box((0.05, d, 0.05), (w / 2, 0, h), fr)
    b.box((w, 0.04, 0.04), (0, -d / 2, 0.02), fr)
    b.box((0.04, 0.9, 0.04), (w / 2, -d / 2 + 0.45, 0.02), fr)
    b.box((0.04, d / 2 - 0.25, 0.04), (w / 2, d / 2 - (d / 2 - 0.25) / 2, 0.02), fr)
    b.plane(w, h, (0, -d / 2, h / 2), C["white"], mat=1)
    b.plane(0.85, h, (w / 2, -d / 2 + 0.45, h / 2), C["white"], rot=(0, 0, 90), mat=1)
    b.plane(d / 2 - 0.25, h, (w / 2, d / 2 - (d / 2 - 0.25) / 2, h / 2), C["white"], rot=(0, 0, 90), mat=1)
    # Table and four stools.
    b.box((0.7, 1.3, 0.04), (-0.1, 0.1, 0.62), C["wood"])
    b.cyl(0.05, 0.6, (-0.1, 0.1, 0.3), C["metal"], seg=6)
    b.cyl(0.25, 0.02, (-0.1, 0.1, 0.01), C["metal_dark"], seg=8)
    for x, y in ((-0.65, -0.2), (-0.65, 0.4), (0.45, -0.2), (0.45, 0.4)):
        b.cyl(0.13, 0.05, (x, y, 0.2), C["cushion"], seg=8)
        b.cyl(0.025, 0.18, (x, y, 0.09), C["metal"], seg=4)
    return b.make("SM_MeetingRoomGlass", coll, [M_PROPS, M_GLASS])


def elevator(coll):
    """Against a wall, front = -Y. Door leaves are children (SM_Elevator_DoorL/R, origin at their
    bottom centre) so the renderer can slide them apart along local X when an agent arrives or leaves."""
    b = Builder()
    for x in (-0.59, 0.59):
        b.box((0.12, 0.15, 2.2), (x, 0, 1.1), C["metal"])
    b.box((1.3, 0.15, 0.25), (0, 0, 2.075), C["metal"])
    b.box((1.06, 0.02, 1.95), (0, 0.06, 0.975), C["plastic"])  # dark cab behind the doors
    b.box((0.06, 0.012, 0.12), (0.59, -0.081, 1.1), C["yellow"])  # call button
    b.box((0.3, 0.012, 0.07), (0, -0.081, 2.08), C["plastic"])  # floor indicator
    base = b.make("SM_Elevator", coll, [M_PROPS])
    for side, x in (("L", -0.265), ("R", 0.265)):
        d = Builder()
        d.box((0.53, 0.04, 1.95), (0, 0, 0.975), C["glass_frame"])
        d.make(f"SM_Elevator_Door{side}", coll, [M_PROPS], loc=(x, -0.03, 0), parent=base)
    return base


def copier(coll):
    b = Builder()
    b.box((0.66, 0.56, 0.55), (0, 0, 0.275), C["key"])
    for z in (0.15, 0.4):
        b.box((0.6, 0.012, 0.2), (0, -0.286, z), C["metal"])
    b.box((0.7, 0.6, 0.3), (0, 0, 0.7), C["white"])
    b.box((0.6, 0.5, 0.04), (0, 0.02, 0.87), C["plastic_mid"])
    b.box((0.25, 0.12, 0.04), (0.18, -0.25, 0.88), C["plastic"], rot=(20, 0, 0))
    b.box((0.2, 0.3, 0.02), (-0.42, 0, 0.62), C["white"])  # output tray
    b.box((0.18, 0.26, 0.02), (-0.42, 0, 0.64), C["paper"])
    return b.make("SM_Copier", coll, [M_PROPS])


def low_shelf(coll):
    b = Builder()
    for x in (-0.435, 0.435):
        b.box((0.03, 0.35, 0.75), (x, 0, 0.375), C["fabric_cap"])
    b.box((0.9, 0.35, 0.03), (0, 0, 0.735), C["fabric_cap"])
    for z in (0.05, 0.38):
        b.box((0.84, 0.33, 0.03), (0, 0, z), C["fabric_cap"])
    b.box((0.84, 0.02, 0.7), (0, 0.165, 0.37), C["metal"])
    b.box((0.3, 0.25, 0.28), (-0.2, 0.02, 0.205), C["blue"])  # binders
    b.box((0.25, 0.25, 0.26), (0.22, 0.02, 0.525), C["red"])
    return b.make("SM_LowShelf", coll, [M_PROPS])


def kitchen_counter(coll):
    b = Builder()
    b.box((2.2, 0.56, 0.84), (0, 0.02, 0.42), C["white"])
    b.box((2.22, 0.62, 0.05), (0, 0, 0.875), C["base"])
    b.box((0.5, 0.36, 0.012), (0.3, 0, 0.903), C["metal"])  # sink
    b.box((0.03, 0.03, 0.22), (0.3, 0.22, 1.0), C["metal"])  # tap
    b.box((0.03, 0.14, 0.03), (0.3, 0.16, 1.1), C["metal"])
    for x in (-0.81, -0.27, 0.27, 0.81):
        b.box((0.5, 0.012, 0.7), (x, -0.266, 0.4), C["cream"])
    b.box((0.48, 0.35, 0.28), (-0.65, 0.08, 1.04), C["plastic"])  # microwave
    b.box((0.3, 0.01, 0.2), (-0.7, -0.1, 1.04), C["plastic_mid"])
    b.box((0.18, 0.2, 0.3), (0.85, 0.12, 1.05), C["plastic_mid"])  # coffee maker
    return b.make("SM_KitchenCounter", coll, [M_PROPS])


def fridge(coll):
    b = Builder()
    b.box((0.7, 0.66, 1.8), (0, 0.02, 0.9), C["white"])
    b.box((0.66, 0.03, 0.5), (0, -0.325, 1.52), C["key"])
    b.box((0.66, 0.03, 1.18), (0, -0.325, 0.66), C["key"])
    for z in (1.4, 0.95):
        b.box((0.03, 0.04, 0.3), (0.27, -0.355, z), C["metal"])
    b.box((0.12, 0.006, 0.15), (-0.1, -0.343, 1.0), C["paper"])  # notes on the door
    b.box((0.1, 0.006, 0.1), (0.05, -0.343, 1.2), C["yellow"])
    return b.make("SM_Fridge", coll, [M_PROPS])


def vending_machine(coll):
    """Body is tinted (vertex alpha) so one model gives the row of differently coloured machines."""
    b = Builder()
    b.box((0.8, 0.7, 1.8), (0, 0, 0.9), C["white"], tint=True)
    b.box((0.5, 0.012, 1.2), (-0.1, -0.355, 1.05), C["plastic"])  # window
    for i, c in enumerate((C["red"], C["yellow"], C["green"], C["blue"])):
        b.box((0.44, 0.01, 0.12), (-0.1, -0.362, 0.6 + i * 0.28), c)
    b.box((0.14, 0.012, 0.3), (0.29, -0.355, 1.2), C["plastic_mid"])  # keypad
    b.box((0.5, 0.02, 0.12), (-0.1, -0.355, 0.22), C["plastic"])  # pickup slot
    return b.make("SM_VendingMachine", coll, [M_PROPS])


def round_table(coll):
    b = Builder()
    b.cyl(0.4, 0.04, (0, 0, 0.7), C["wood"], seg=10)
    b.cyl(0.04, 0.66, (0, 0, 0.35), C["metal"], seg=6)
    b.cyl(0.25, 0.03, (0, 0, 0.015), C["metal_dark"], seg=6)
    return b.make("SM_RoundTable", coll, [M_PROPS])


def conference_table(coll):
    b = Builder()
    b.box((2.0, 0.9, 0.05), (0, 0, 0.695), C["wood"])
    for x in (-0.6, 0.6):
        b.box((0.15, 0.5, 0.62), (x, 0, 0.36), C["wood_dark"])
        b.box((0.2, 0.7, 0.04), (x, 0, 0.02), C["metal_dark"])
    b.box((0.3, 0.15, 0.02), (0, 0, 0.73), C["plastic"])  # cable box
    return b.make("SM_ConferenceTable", coll, [M_PROPS])


PROPS = [
    desk, office_chair, monitor, keyboard, mouse, desk_lamp, name_plate, mug, paper, briefcase,
    cubicle_desk, partition, reception, service_bell, standing_table, filing_cabinet, box_stack,
    bookshelf, couch, coffee_table, plant, water_cooler, door, wall_clock, light_panel, meeting_room,
    elevator, copier, low_shelf, kitchen_counter, fridge, vending_machine, round_table, conference_table,
]

# ------------------------------------------------------------------------- clips on props


def key_clip(ob, name, path, keys, length):
    act = bpy.data.actions.get(name)
    if act:
        bpy.data.actions.remove(act)
    act = bpy.data.actions.new(name)
    act.use_fake_user = True
    ob.animation_data_create()
    ob.animation_data.action = act
    for frame, value in keys:
        setattr(ob, path, value)
        ob.keyframe_insert(path, frame=frame)
    act.use_frame_range = True
    act.frame_start, act.frame_end = 0, length
    act["loop"] = False
    setattr(ob, path, keys[0][1])


def build_clips(lib):
    d = lib["SM_Door"]
    o = math.radians(85)
    key_clip(d, "door_open_close", "rotation_euler", [(0, (0, 0, 0)), (8, (0, 0, o)), (28, (0, 0, o)), (40, (0, 0, 0))], 40)
    bell = lib["SM_ServiceBell"]
    key_clip(bell, "bell_ding", "scale", [(0, (1, 1, 1)), (2, (1.15, 1.15, 0.7)), (5, (0.95, 0.95, 1.12)), (8, (1, 1, 1))], 8)


# ------------------------------------------------------------------------- main

if getattr(bpy.context, "object", None) and bpy.context.object.mode != "OBJECT":
    bpy.ops.object.mode_set(mode="OBJECT")
props_coll = fresh_collection("OfficeProps")

lib = {}
for i, fn in enumerate(PROPS):
    ob = fn(props_coll)
    ob.location = (i % 9 * 1.6 - 6.4, 8 + i // 9 * 2.2, 0)  # review row behind the office
    lib[ob.name] = ob
build_clips(lib)

report = {name: tris(ob) + sum(tris(c) for c in ob.children) for name, ob in lib.items()}
print("props:", ", ".join(f"{k[3:]} {v}" for k, v in report.items()))
