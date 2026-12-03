"""Build Termi (PRD §6) from scratch in the open Blender scene.

Run inside Blender: exec(open(r"<repo>/art/blender/scripts/build_termi.py").read())

Conventions (PRD §9.4): metres, origin on the floor between the feet, facing -Y
(becomes +Z after glTF's Y-up export, the renderer's "front"). Character's right = -X.
Each part is its own object named after the bone it will be rigidly bound to.
Colours are vertex colours in the `Col` attribute (exported as COLOR_0); its alpha (0/1) marks
parts the renderer tints with the session colour (tie, screen bezel trim, antenna ball).
"""
import math

import bmesh
import bpy
from mathutils import Matrix, Vector

COLLECTION = "Termi"

PALETTE = {
    "casing": (0.91, 0.89, 0.83),
    "casing_back": (0.80, 0.77, 0.70),
    "screen": (0.06, 0.08, 0.10),
    "body": (0.60, 0.64, 0.68),
    "limb": (0.36, 0.39, 0.43),
    "hand": (0.85, 0.87, 0.89),
    "foot": (0.21, 0.23, 0.26),
    "tint": (1.0, 1.0, 1.0),  # tinted at runtime; white so the tint shows true
    "dark": (0.15, 0.16, 0.18),
}
PREVIEW_TINT = (0.95, 0.55, 0.16, 1.0)  # desk 1 orange, preview only


def srgb_to_linear(c):
    return c / 12.92 if c <= 0.04045 else ((c + 0.055) / 1.055) ** 2.4


# --------------------------------------------------------------------------- scene


def reset_collection():
    coll = bpy.data.collections.get(COLLECTION)
    if coll:
        for ob in list(coll.objects):
            bpy.data.objects.remove(ob, do_unlink=True)
    else:
        coll = bpy.data.collections.new(COLLECTION)
        bpy.context.scene.collection.children.link(coll)
    for name in ("Cube",):
        ob = bpy.data.objects.get(name)
        if ob:
            bpy.data.objects.remove(ob, do_unlink=True)
    for m in list(bpy.data.meshes):
        if m.users == 0:
            bpy.data.meshes.remove(m)
    return coll


def body_material():
    mat = bpy.data.materials.get("M_Termi_Body") or bpy.data.materials.new("M_Termi_Body")
    mat.use_nodes = True
    nt = mat.node_tree
    nt.nodes.clear()
    out = nt.nodes.new("ShaderNodeOutputMaterial")
    bsdf = nt.nodes.new("ShaderNodeBsdfPrincipled")
    col = nt.nodes.new("ShaderNodeVertexColor")
    col.layer_name = "Col"
    rgb = nt.nodes.new("ShaderNodeRGB")
    rgb.outputs[0].default_value = tuple(srgb_to_linear(c) for c in PREVIEW_TINT[:3]) + (1.0,)
    mul = nt.nodes.new("ShaderNodeMix")
    mul.data_type = "RGBA"
    mul.blend_type = "MULTIPLY"
    mul.inputs["Factor"].default_value = 1.0
    mix = nt.nodes.new("ShaderNodeMix")
    mix.data_type = "RGBA"
    links = nt.links
    links.new(col.outputs["Color"], mul.inputs[6])
    links.new(rgb.outputs[0], mul.inputs[7])
    links.new(col.outputs["Alpha"], mix.inputs["Factor"])
    links.new(col.outputs["Color"], mix.inputs[6])
    links.new(mul.outputs[2], mix.inputs[7])
    links.new(mix.outputs[2], bsdf.inputs["Base Color"])
    bsdf.inputs["Roughness"].default_value = 0.8
    links.new(bsdf.outputs[0], out.inputs[0])
    return mat


def screen_material():
    mat = bpy.data.materials.get("M_Termi_Screen") or bpy.data.materials.new("M_Termi_Screen")
    mat.use_nodes = True
    nt = mat.node_tree
    nt.nodes.clear()
    out = nt.nodes.new("ShaderNodeOutputMaterial")
    em = nt.nodes.new("ShaderNodeEmission")
    em.inputs["Color"].default_value = (0.25, 0.85, 0.65, 1.0)
    em.inputs["Strength"].default_value = 1.0
    nt.links.new(em.outputs[0], out.inputs[0])
    return mat


# --------------------------------------------------------------------------- mesh helpers


def finish(name, bm, color, coll, mat, tint=False, bone=None):
    """bmesh -> object with Col corner colours (alpha = tint mask)."""
    bm.normal_update()
    me = bpy.data.meshes.new(name)
    bm.to_mesh(me)
    bm.free()
    # Alpha is the tint mask (glTF exports one colour set: COLOR_0 RGBA).
    lin = tuple(srgb_to_linear(c) for c in PALETTE[color]) + (1.0 if tint else 0.0,)
    col = me.color_attributes.new("Col", "BYTE_COLOR", "CORNER")
    for i in range(len(me.loops)):
        col.data[i].color = lin
    me.color_attributes.active_color = col
    me.materials.append(mat)
    for p in me.polygons:
        p.use_smooth = False  # PSX: flat shading
    ob = bpy.data.objects.new(name, me)
    ob["bone"] = bone or name
    coll.objects.link(ob)
    return ob


def box(size, center, bevel=0.0, segments=1, taper_bottom=None):
    bm = bmesh.new()
    bmesh.ops.create_cube(bm, size=1.0)
    bmesh.ops.scale(bm, vec=Vector(size), verts=bm.verts)
    if taper_bottom:
        for v in bm.verts:
            if v.co.z < 0:
                v.co.x *= taper_bottom
    if bevel > 0:
        bmesh.ops.bevel(bm, geom=list(bm.edges), offset=bevel, segments=segments, profile=0.5, affect="EDGES", clamp_overlap=True)
    bmesh.ops.translate(bm, vec=Vector(center), verts=bm.verts)
    return bm


def cylinder(radius, z0, z1, x=0.0, y=0.0, segments=8, radius_top=None):
    bm = bmesh.new()
    bmesh.ops.create_cone(bm, cap_ends=True, cap_tris=False, segments=segments, radius1=radius, radius2=radius_top or radius, depth=z1 - z0)
    bmesh.ops.translate(bm, vec=Vector((x, y, (z0 + z1) / 2)), verts=bm.verts)
    return bm


def ball(radius, center, scale=(1, 1, 1), segments=8, rings=6):
    bm = bmesh.new()
    bmesh.ops.create_uvsphere(bm, u_segments=segments, v_segments=rings, radius=radius)
    bmesh.ops.scale(bm, vec=Vector(scale), verts=bm.verts)
    bmesh.ops.translate(bm, vec=Vector(center), verts=bm.verts)
    return bm


def plane(w, h, center):
    """Vertical plane facing -Y."""
    bm = bmesh.new()
    bmesh.ops.create_grid(bm, x_segments=1, y_segments=1, size=0.5)
    bmesh.ops.scale(bm, vec=Vector((w, h, 1)), verts=bm.verts)
    bmesh.ops.rotate(bm, cent=Vector(), matrix=Matrix.Rotation(math.radians(90), 3, "X"), verts=bm.verts)
    bmesh.ops.translate(bm, vec=Vector(center), verts=bm.verts)
    return bm


# --------------------------------------------------------------------------- Termi

# Key heights (m). Head is ~40% of the height (PRD §6).
FOOT_H = 0.06
KNEE_Z = 0.14
HIP_Z = 0.24
CHEST_TOP = 0.57
HEAD_BOTTOM = 0.60
HEAD_TOP = 0.98
SHOULDER_Z = 0.53
ELBOW_Z = 0.41
WRIST_Z = 0.31
HEAD_FRONT_Y = -0.17


def build():
    coll = reset_collection()
    body = body_material()
    scr = screen_material()

    for side, sx in (("L", 1), ("R", -1)):
        x = 0.09 * sx
        finish(f"foot.{side}", box((0.11, 0.17, FOOT_H), (x, -0.025, FOOT_H / 2), 0.025, 2), "foot", coll, body, bone=f"foot.{side}")
        finish(f"shin.{side}", cylinder(0.038, FOOT_H - 0.01, KNEE_Z, x), "limb", coll, body, bone=f"shin.{side}")
        finish(f"thigh.{side}", cylinder(0.045, KNEE_Z, HIP_Z + 0.02, x), "limb", coll, body, bone=f"thigh.{side}")
        ax = 0.215 * sx
        finish(f"upper_arm.{side}", cylinder(0.04, ELBOW_Z, SHOULDER_Z, ax), "limb", coll, body, bone=f"upper_arm.{side}")
        finish(f"shoulder.{side}", ball(0.055, (0.2 * sx, 0, SHOULDER_Z), segments=8, rings=5), "body", coll, body, bone=f"upper_arm.{side}")
        finish(f"forearm.{side}", cylinder(0.037, WRIST_Z, ELBOW_Z + 0.01, ax), "limb", coll, body, bone=f"forearm.{side}")
        finish(f"hand.{side}", ball(0.055, (ax, -0.005, WRIST_Z - 0.04), scale=(0.8, 0.95, 1.15)), "hand", coll, body, bone=f"hand.{side}")

    finish("hips", box((0.28, 0.2, 0.09), (0, 0, HIP_Z + 0.02), 0.03, 2), "limb", coll, body, bone="hips")
    finish("chest", box((0.34, 0.24, CHEST_TOP - 0.27), (0, 0, (CHEST_TOP + 0.27) / 2), 0.075, 2, taper_bottom=0.9), "body", coll, body, bone="chest")
    finish("neck", cylinder(0.05, CHEST_TOP - 0.01, HEAD_BOTTOM + 0.01), "dark", coll, body, bone="neck")

    # Tie: knot + tapered blade (tinted).
    finish("tie_knot", box((0.05, 0.03, 0.04), (0, -0.118, 0.545), 0.008, 1), "tint", coll, body, tint=True, bone="chest")
    blade = box((0.065, 0.02, 0.15), (0, -0.122, 0.45), 0.006, 1, taper_bottom=1.25)
    finish("tie_blade", blade, "tint", coll, body, tint=True, bone="chest")

    # Head: CRT monitor. Bezel box, tapered tube behind, recessed screen, tinted trim, antenna.
    head_h = HEAD_TOP - HEAD_BOTTOM
    head_cz = (HEAD_TOP + HEAD_BOTTOM) / 2
    finish("head", box((0.46, 0.30, head_h), (0, -0.02, head_cz), 0.035, 2), "casing", coll, body, bone="head")
    finish("head_tube", box((0.32, 0.17, head_h * 0.68), (0, 0.2, head_cz - 0.01), 0.03, 1), "casing_back", coll, body, bone="head")
    sw, sh = 0.34, 0.26
    fy = HEAD_FRONT_Y - 0.006
    t = 0.022
    for name, size, c in (
        ("trim_top", (sw + 2 * t, 0.016, t), (0, fy, head_cz + sh / 2 + t / 2)),
        ("trim_bottom", (sw + 2 * t, 0.016, t), (0, fy, head_cz - sh / 2 - t / 2)),
        ("trim_left", (t, 0.016, sh), (sw / 2 + t / 2, fy, head_cz)),
        ("trim_right", (t, 0.016, sh), (-sw / 2 - t / 2, fy, head_cz)),
    ):
        finish(name, box(size, c), "tint", coll, body, tint=True, bone="head")
    # Just in front of the casing, behind the trim (which sticks out further): reads as recessed.
    screen = finish("screen", plane(sw, sh, (0, HEAD_FRONT_Y - 0.003, head_cz)), "screen", coll, scr, bone="head")
    screen.data.materials[0] = scr
    finish("antenna", cylinder(0.008, HEAD_TOP - 0.01, HEAD_TOP + 0.07, x=0.13, y=0.04, segments=6), "dark", coll, body, bone="antenna")
    finish("antenna_ball", ball(0.022, (0.13, 0.04, HEAD_TOP + 0.085), segments=6, rings=4), "tint", coll, body, tint=True, bone="antenna")

    return coll


if __name__ == "__main__":  # build_staff.py imports the helpers without building
    coll = build()
    tris = 0
    for ob in coll.objects:
        ob.data.calc_loop_triangles()
        tris += len(ob.data.loop_triangles)
    print(f"Termi blockout: {len(coll.objects)} parts, {tris} triangles")
