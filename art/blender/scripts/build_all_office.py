"""Rebuild the office (props + layout from art/layout.json; run `npm run layout:export` first) in a fresh empty file, save art/blender/office.blend.
Then run export_office.py (separately) for assets/SM_OfficeProps.glb and assets/SM_OfficeShell.glb.

Run inside Blender: exec(open(r"<repo>/art/blender/scripts/build_all_office.py").read())
This replaces the open file: save anything you need first.
"""
import os

import bpy

SCRIPTS = r"C:\Users\jorge\Documents\Jorge\Claude\Agent Office Widget\Agent-Office-Widget\art\blender\scripts"
REPO = os.path.dirname(os.path.dirname(os.path.dirname(SCRIPTS)))  # scripts -> blender -> art -> repo

bpy.ops.wm.read_homefile(use_empty=True)
bpy.context.scene.render.fps = 24
for script in ("build_office.py", "build_layout.py"):  # props, then shell + preview from art/layout.json
    path = os.path.join(SCRIPTS, script)
    exec(compile(open(path, encoding="utf-8").read(), path, "exec"), {"__name__": "__main__", "__file__": path})
bpy.ops.wm.save_as_mainfile(filepath=os.path.join(REPO, "art", "blender", "office.blend"))
print("saved", bpy.data.filepath)

# Export in a separate run of export_office.py: after read_homefile this run's context has no
# active object, which the glTF exporter needs.
