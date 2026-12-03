"""Rebuild Termi from scratch and save art/blender/termi.blend.

Run inside Blender: exec(open(r"<repo>/art/blender/scripts/build_all_termi.py").read())
Order matters: model -> face atlas (+ screen UVs) -> rig (joins parts) -> staff variants -> clips.
"""
import os

import bpy

SCRIPTS = r"C:\Users\jorge\Documents\Jorge\Claude\Agent Office Widget\Agent-Office-Widget\art\blender\scripts"
REPO = os.path.dirname(os.path.dirname(os.path.dirname(SCRIPTS)))  # scripts -> blender -> art -> repo

if bpy.context.object and bpy.context.object.mode != "OBJECT":
    bpy.ops.object.mode_set(mode="OBJECT")
for leftover in ("SK_Termi", "SK_Termi_Rig", "SK_Receptionist", "SK_Manager", "socket_hand_R", "socket_head_top"):
    ob = bpy.data.objects.get(leftover)
    if ob:
        bpy.data.objects.remove(ob, do_unlink=True)

for step in ("build_termi.py", "build_face_atlas.py", "build_rig.py", "build_staff.py", "build_clips.py"):
    path = os.path.join(SCRIPTS, step)
    exec(compile(open(path).read(), path, "exec"), {"__name__": "__main__", "__file__": path})

bpy.ops.wm.save_as_mainfile(filepath=os.path.join(REPO, "art", "blender", "termi.blend"))
print("saved", bpy.data.filepath)
