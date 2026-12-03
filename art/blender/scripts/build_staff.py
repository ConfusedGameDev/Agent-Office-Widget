"""Staff variants of Termi (PRD §6.1): SK_Receptionist and SK_Manager. Run after build_rig.py.

Each variant is built from Termi's part helpers (build_termi.py) with its own silhouette and fixed
colours (no session tint: vertex-colour alpha 0), every part rigidly bound to a bone of the shared
SK_Termi_Rig, then joined into one mesh in the Termi collection. Same rig = every clip plays on them;
the renderer shows SK_Termi, SK_Receptionist or SK_Manager (src/renderer/termi.ts).

- Receptionist: rounded casing in a warm cream, rose trim, headset with a mic boom, blouse,
  skirt (two halves on the thighs, so it follows the legs when she sits), no tie.
- Manager: Termi's casing; black suit (jacket, sleeves, trousers), white shirt front, dark tie, lapels.
"""
import math
import os

import bpy

SCRIPTS = r"C:\Users\jorge\Documents\Jorge\Claude\Agent Office Widget\Agent-Office-Widget\art\blender\scripts"
_path = os.path.join(SCRIPTS, "build_termi.py")
T = {"__name__": "build_termi", "__file__": _path}
exec(compile(open(_path).read(), _path, "exec"), T)

T["PALETTE"].update(
    {
        # Receptionist
        "r_casing": (0.95, 0.88, 0.86),
        "r_casing_back": (0.85, 0.77, 0.75),
        "r_trim": (0.80, 0.42, 0.56),
        "r_blouse": (0.52, 0.70, 0.78),
        "r_skirt": (0.27, 0.29, 0.42),
        "r_headset": (0.13, 0.14, 0.16),
        "r_mic": (0.80, 0.42, 0.56),
        # Manager
        "m_suit": (0.08, 0.08, 0.10),
        "m_shirt": (0.95, 0.95, 0.93),
        "m_tie": (0.22, 0.10, 0.14),
        "m_shoe": (0.05, 0.05, 0.06),
    }
)
finish, box, cylinder, ball, plane = T["finish"], T["box"], T["cylinder"], T["ball"], T["plane"]
FOOT_H, KNEE_Z, HIP_Z, CHEST_TOP = T["FOOT_H"], T["KNEE_Z"], T["HIP_Z"], T["CHEST_TOP"]
HEAD_BOTTOM, HEAD_TOP, SHOULDER_Z, ELBOW_Z, WRIST_Z, HEAD_FRONT_Y = (
    T["HEAD_BOTTOM"], T["HEAD_TOP"], T["SHOULDER_Z"], T["ELBOW_Z"], T["WRIST_Z"], T["HEAD_FRONT_Y"],
)
RIG = "SK_Termi_Rig"


def build_variant(variant):
    """Parts for one variant in a fresh collection; returns it."""
    cname = f"Staff_{variant}"
    coll = bpy.data.collections.get(cname)
    if coll:
        for ob in list(coll.objects):
            bpy.data.objects.remove(ob, do_unlink=True)
    else:
        coll = bpy.data.collections.new(cname)
        bpy.context.scene.collection.children.link(coll)
    body = T["body_material"]()
    scr = T["screen_material"]()
    r = variant == "Receptionist"
    pre = variant[0] + "_"

    def part(name, bm, color, bone):
        return finish(pre + name, bm, color, coll, body, bone=bone)

    limb = "m_suit" if not r else "limb"
    for side, sx in (("L", 1), ("R", -1)):
        x = 0.09 * sx
        part(f"foot.{side}", box((0.11, 0.17, FOOT_H), (x, -0.025, FOOT_H / 2), 0.025, 2), "m_shoe" if not r else "foot", f"foot.{side}")
        part(f"shin.{side}", cylinder(0.038 if not r else 0.032, FOOT_H - 0.01, KNEE_Z, x), limb, f"shin.{side}")
        if r:
            # Skirt halves ride the thighs: seated, they become her lap.
            part(f"skirt.{side}", box((0.18, 0.15, HIP_Z + 0.05 - KNEE_Z + 0.03), (0.062 * sx, 0, (HIP_Z + 0.05 + KNEE_Z - 0.03) / 2), 0.0, 1, taper_bottom=1.22), "r_skirt", f"thigh.{side}")
        else:
            part(f"thigh.{side}", cylinder(0.047, KNEE_Z, HIP_Z + 0.02, x), limb, f"thigh.{side}")
        ax = 0.215 * sx
        part(f"upper_arm.{side}", cylinder(0.04 if not r else 0.036, ELBOW_Z, SHOULDER_Z, ax), "m_suit" if not r else "r_blouse", f"upper_arm.{side}")
        part(f"shoulder.{side}", ball(0.055 if not r else 0.05, (0.2 * sx, 0, SHOULDER_Z), segments=8, rings=5), "m_suit" if not r else "r_blouse", f"upper_arm.{side}")
        part(f"forearm.{side}", cylinder(0.037 if not r else 0.033, WRIST_Z, ELBOW_Z + 0.01, ax), "m_suit" if not r else "limb", f"forearm.{side}")
        part(f"hand.{side}", ball(0.055 if not r else 0.05, (ax, -0.005, WRIST_Z - 0.04), scale=(0.8, 0.95, 1.15)), "hand" if r else "m_shirt", f"hand.{side}")

    part("hips", box((0.28, 0.2, 0.09), (0, 0, HIP_Z + 0.02), 0.03, 2), "r_skirt" if r else "m_suit", "hips")
    if r:
        # Blouse: a narrower waist, a light collar.
        part("chest", box((0.30, 0.22, CHEST_TOP - 0.27), (0, 0, (CHEST_TOP + 0.27) / 2), 0.08, 2, taper_bottom=0.82), "r_blouse", "chest")
        part("collar", box((0.14, 0.04, 0.03), (0, -0.1, CHEST_TOP - 0.02)), "m_shirt", "chest")
    else:
        part("chest", box((0.36, 0.25, CHEST_TOP - 0.27), (0, 0, (CHEST_TOP + 0.27) / 2), 0.075, 2, taper_bottom=0.92), "m_suit", "chest")
        # Shirt V, tie and lapels on the jacket front.
        part("shirt", box((0.10, 0.02, 0.17), (0, -0.122, 0.48), 0.0, 1, taper_bottom=0.35), "m_shirt", "chest")
        part("tie_knot", box((0.04, 0.03, 0.035), (0, -0.132, 0.545), 0.008, 1), "m_tie", "chest")
        part("tie_blade", box((0.05, 0.02, 0.14), (0, -0.136, 0.45), 0.006, 1, taper_bottom=1.25), "m_tie", "chest")
        for sx in (1, -1):
            lap = box((0.035, 0.015, 0.17), (0.07 * sx, -0.128, 0.48))
            T["bmesh"].ops.rotate(lap, cent=T["Vector"]((0.07 * sx, -0.128, 0.48)), matrix=T["Matrix"].Rotation(math.radians(-14 * sx), 3, "Y"), verts=lap.verts)
            part(f"lapel{'L' if sx > 0 else 'R'}", lap, "m_suit", "chest")
    part("neck", cylinder(0.05 if not r else 0.042, CHEST_TOP - 0.01, HEAD_BOTTOM + 0.01), "dark", "neck")

    # Head: the CRT. Receptionist's casing is rounder (bigger bevel, more segments).
    head_h = HEAD_TOP - HEAD_BOTTOM
    cz = (HEAD_TOP + HEAD_BOTTOM) / 2
    part("head", box((0.46, 0.30, head_h), (0, -0.02, cz), 0.07 if r else 0.035, 2), "r_casing" if r else "casing", "head")
    part("head_tube", box((0.32, 0.17, head_h * 0.68), (0, 0.2, cz - 0.01), 0.05 if r else 0.03, 1), "r_casing_back" if r else "casing_back", "head")
    sw, sh = 0.34, 0.26
    fy = HEAD_FRONT_Y - 0.006
    t = 0.022
    trim = "r_trim" if r else "dark"
    for name, size, c in (
        ("trim_top", (sw + 2 * t, 0.016, t), (0, fy, cz + sh / 2 + t / 2)),
        ("trim_bottom", (sw + 2 * t, 0.016, t), (0, fy, cz - sh / 2 - t / 2)),
        ("trim_left", (t, 0.016, sh), (sw / 2 + t / 2, fy, cz)),
        ("trim_right", (t, 0.016, sh), (-sw / 2 - t / 2, fy, cz)),
    ):
        part(name, box(size, c), trim, "head")
    screen = part("screen", plane(sw, sh, (0, HEAD_FRONT_Y - 0.003, cz)), "screen", "head")
    screen.data.materials[0] = scr
    map_screen_uvs(screen)
    if r:
        # Headset: band over the top, ear cups on the sides, mic boom to the front on her right (-X).
        part("headset_band", box((0.50, 0.035, 0.025), (0, 0.0, HEAD_TOP + 0.01), 0.008, 1), "r_headset", "head")
        for sx in (1, -1):
            part(f"headset_side{sx}", box((0.022, 0.035, 0.16), (0.245 * sx, 0.0, HEAD_TOP - 0.07)), "r_headset", "head")
            part(f"headset_cup{sx}", box((0.04, 0.10, 0.10), (0.25 * sx, 0.0, cz + 0.01)), "r_headset", "head")
        part("mic_boom", box((0.014, 0.16, 0.014), (-0.262, -0.09, cz - 0.04)), "r_headset", "head")
        part("mic", ball(0.02, (-0.255, -0.175, cz - 0.045), segments=6, rings=4), "r_mic", "head")
        part("antenna", cylinder(0.008, HEAD_TOP - 0.01, HEAD_TOP + 0.07, x=0.13, y=0.04, segments=6), "dark", "antenna")
        part("antenna_ball", ball(0.024, (0.13, 0.04, HEAD_TOP + 0.085), segments=6, rings=4), "r_trim", "antenna")
    else:
        part("antenna", cylinder(0.008, HEAD_TOP - 0.01, HEAD_TOP + 0.07, x=0.13, y=0.04, segments=6), "dark", "antenna")
        part("antenna_ball", ball(0.022, (0.13, 0.04, HEAD_TOP + 0.085), segments=6, rings=4), "dark", "antenna")
    return coll


def map_screen_uvs(ob):
    """Same as build_face_atlas.map_screen_uvs: the screen quad shows atlas cell 0."""
    me = ob.data
    uv = me.uv_layers.get("UVMap") or me.uv_layers.new(name="UVMap")
    xs = [v.co.x for v in me.vertices]
    zs = [v.co.z for v in me.vertices]
    x0, x1, z0, z1 = min(xs), max(xs), min(zs), max(zs)
    for loop in me.loops:
        co = me.vertices[loop.vertex_index].co
        uv.data[loop.index].uv = ((x1 - co.x) / (x1 - x0) * 0.25, 0.75 + (co.z - z0) / (z1 - z0) * 0.25)


def join_variant(variant, coll, arm):
    name = f"SK_{variant}"
    old = bpy.data.objects.get(name)
    if old:
        bpy.data.objects.remove(old, do_unlink=True)
    parts = [o for o in coll.objects if o.type == "MESH" and "bone" in o]
    for ob in parts:
        if not ob.data.uv_layers.get("UVMap"):
            ob.data.uv_layers.new(name="UVMap")
        ob.vertex_groups.clear()
        vg = ob.vertex_groups.new(name=ob["bone"])
        vg.add(list(range(len(ob.data.vertices))), 1.0, "REPLACE")
    target = next(o for o in parts if o.name.endswith("_head"))
    with bpy.context.temp_override(active_object=target, selected_editable_objects=parts, selected_objects=parts):
        bpy.ops.object.join()
    target.name = name
    target.data.name = name
    del target["bone"]
    # Into the Termi collection (export_termi.py exports that), parented and skinned to the shared rig.
    termi = bpy.data.collections["Termi"]
    termi.objects.link(target)
    coll.objects.unlink(target)
    bpy.data.collections.remove(coll)
    target.parent = arm
    mod = target.modifiers.new("Armature", "ARMATURE")
    mod.object = arm
    target.data.calc_loop_triangles()
    return target


if bpy.context.object and bpy.context.object.mode != "OBJECT":
    bpy.ops.object.mode_set(mode="OBJECT")
arm = bpy.data.objects[RIG]
for variant in ("Receptionist", "Manager"):
    mesh = join_variant(variant, build_variant(variant), arm)
    one = all(len(v.groups) == 1 for v in mesh.data.vertices)
    print(f"{mesh.name}: {len(mesh.data.loop_triangles)} tris, groups {len(mesh.vertex_groups)}, one influence per vertex: {one}")
