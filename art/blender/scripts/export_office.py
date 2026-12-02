"""Export the office (run after build_office.py, in office.blend).

SM_OfficeProps.glb: every prop from the OfficeProps collection as a named node at the origin (the
renderer places copies), children kept (chair seat, clock hands), clips door_open_close and bell_ding.
SM_OfficeShell.glb: shell pieces in world position.
"""
import importlib
import os
import sys

import bpy

SCRIPTS = r"C:\Users\jorge\Documents\Jorge\Claude\Agent Office Widget\Agent-Office-Widget\art\blender\scripts"
REPO = os.path.dirname(os.path.dirname(os.path.dirname(SCRIPTS)))
if SCRIPTS not in sys.path:
    sys.path.insert(0, SCRIPTS)
import gltf_export

importlib.reload(gltf_export)

if getattr(bpy.context, "object", None) and bpy.context.object.mode != "OBJECT":
    bpy.ops.object.mode_set(mode="OBJECT")

props = list(bpy.data.collections["OfficeProps"].all_objects)
roots = [o for o in props if o.parent is None]
saved = {o.name: tuple(o.location) for o in roots}
for o in roots:
    o.location = (0, 0, 0)  # the review row is only for looking at them in Blender
bpy.context.view_layer.update()
try:
    gltf_export.export(
        os.path.join(REPO, "art", "export", "SM_OfficeProps.glb"), props,
        export_animations=True, export_animation_mode="ACTIONS", export_force_sampling=True,
        export_reset_pose_bones=True,
    )
finally:
    for o in roots:
        o.location = saved[o.name]

shell = list(bpy.data.collections["OfficeShell"].objects)
gltf_export.export(os.path.join(REPO, "art", "export", "SM_OfficeShell.glb"), shell, export_animations=False)
