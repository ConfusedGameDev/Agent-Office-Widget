"""Rig Termi (PRD §6, §9.6). Run after build_termi.py and build_face_atlas.py.

Joins the parts into one mesh `SK_Termi` with one vertex group per part (rigid skinning, one
influence per vertex), builds the armature `SK_Termi_Rig` and the socket empties.
Bones point along their limb; vertical bones use roll 0, so for every bone local X = world X:
rotating about local X swings a limb forwards/backwards (see POSE_SIGN in build_clips.py).
"""
import bpy
from mathutils import Vector

COLLECTION = "Termi"

# name: (head, tail, parent)
BONES = {
    "root": ((0, 0, 0), (0, 0, 0.12), None),
    "hips": ((0, 0, 0.24), (0, 0, 0.31), "root"),
    "spine": ((0, 0, 0.31), (0, 0, 0.43), "hips"),
    "chest": ((0, 0, 0.43), (0, 0, 0.57), "spine"),
    "neck": ((0, 0, 0.57), (0, 0, 0.61), "chest"),
    "head": ((0, 0, 0.61), (0, 0, 0.98), "neck"),
    "antenna": ((0.13, 0.04, 0.98), (0.13, 0.04, 1.08), "head"),
}
for side, sx in (("L", 1), ("R", -1)):
    BONES.update(
        {
            f"shoulder.{side}": ((0.06 * sx, 0, 0.53), (0.2 * sx, 0, 0.53), "chest"),
            f"upper_arm.{side}": ((0.215 * sx, 0, 0.53), (0.215 * sx, 0, 0.41), f"shoulder.{side}"),
            f"forearm.{side}": ((0.215 * sx, 0, 0.41), (0.215 * sx, 0, 0.31), f"upper_arm.{side}"),
            f"hand.{side}": ((0.215 * sx, 0, 0.31), (0.215 * sx, 0, 0.22), f"forearm.{side}"),
            f"thigh.{side}": ((0.09 * sx, 0, 0.25), (0.09 * sx, 0, 0.14), "hips"),
            f"shin.{side}": ((0.09 * sx, 0, 0.14), (0.09 * sx, 0, 0.05), f"thigh.{side}"),
            f"foot.{side}": ((0.09 * sx, 0, 0.05), (0.09 * sx, -0.1, 0.03), f"shin.{side}"),
        }
    )

SOCKETS = {
    "socket_hand_R": ("hand.R", (-0.215, -0.03, 0.25)),
    "socket_head_top": ("head", (0, 0, 1.12)),
}


def ensure_object_mode():
    if bpy.context.object and bpy.context.object.mode != "OBJECT":
        bpy.ops.object.mode_set(mode="OBJECT")


def remove(name):
    ob = bpy.data.objects.get(name)
    if ob:
        bpy.data.objects.remove(ob, do_unlink=True)


def build_armature(coll):
    remove("SK_Termi_Rig")
    arm_data = bpy.data.armatures.new("SK_Termi_Rig")
    arm = bpy.data.objects.new("SK_Termi_Rig", arm_data)
    coll.objects.link(arm)
    arm.show_in_front = True
    bpy.context.view_layer.objects.active = arm
    bpy.ops.object.mode_set(mode="EDIT")
    eb = arm_data.edit_bones
    for name, (head, tail, parent) in BONES.items():
        b = eb.new(name)
        b.head = Vector(head)
        b.tail = Vector(tail)
        b.roll = 0.0
        b.use_deform = name != "root"
    for name, (_h, _t, parent) in BONES.items():
        if parent:
            eb[name].parent = eb[parent]
            eb[name].use_connect = False
    bpy.ops.object.mode_set(mode="OBJECT")
    for pb in arm.pose.bones:
        pb.rotation_mode = "XYZ"
    return arm


def join_parts(coll, arm):
    remove("SK_Termi")
    parts = [o for o in coll.objects if o.type == "MESH" and "bone" in o]
    for ob in parts:
        # Join keeps only the active object's UV layers: give every part one so the screen's survive.
        if not ob.data.uv_layers.get("UVMap"):
            ob.data.uv_layers.new(name="UVMap")
        ob.vertex_groups.clear()
        vg = ob.vertex_groups.new(name=ob["bone"])
        vg.add(list(range(len(ob.data.vertices))), 1.0, "REPLACE")
    target = next(o for o in parts if o.name == "head")
    with bpy.context.temp_override(active_object=target, selected_editable_objects=parts, selected_objects=parts):
        bpy.ops.object.join()
    target.name = "SK_Termi"
    target.data.name = "SK_Termi"
    del target["bone"]
    target.parent = arm
    mod = target.modifiers.new("Armature", "ARMATURE")
    mod.object = arm
    return target


def build_sockets(coll, arm):
    for name, (bone, loc) in SOCKETS.items():
        remove(name)
        e = bpy.data.objects.new(name, None)
        e.empty_display_type = "ARROWS"
        e.empty_display_size = 0.05
        coll.objects.link(e)
        e.parent = arm
        e.parent_type = "BONE"
        e.parent_bone = bone
        # Bone-parented objects sit at the bone's tail; set the world position explicitly.
        bpy.context.view_layer.update()
        e.matrix_world.translation = Vector(loc)


ensure_object_mode()
coll = bpy.data.collections[COLLECTION]
arm = build_armature(coll)
mesh = join_parts(coll, arm)
build_sockets(coll, arm)
mesh.data.calc_loop_triangles()
weights_ok = all(len(v.groups) == 1 for v in mesh.data.vertices)
print(f"rig: {len(arm.data.bones)} bones, mesh {len(mesh.data.loop_triangles)} tris, "
      f"groups {sorted(g.name for g in mesh.vertex_groups)}, one influence per vertex: {weights_ok}")
