"""Shared glTF export call: exporter options drift between Blender versions, so only pass known ones."""
import os

import bpy

BASE = dict(
    export_format="GLB",
    use_selection=True,
    export_yup=True,
    export_apply=False,
    export_vertex_color="ACTIVE",
    export_all_vertex_colors=False,
    export_normals=True,
    export_materials="EXPORT",
    export_image_format="AUTO",
    export_extras=True,
)


def export(filepath, objects, **opts):
    for ob in bpy.context.view_layer.objects:
        ob.select_set(False)
    for ob in objects:
        ob.hide_set(False)
        ob.select_set(True)
    bpy.context.view_layer.objects.active = objects[0]
    merged = {**BASE, **opts, "filepath": filepath}
    known = set(bpy.ops.export_scene.gltf.get_rna_type().properties.keys())
    skipped = sorted(k for k in merged if k not in known)
    if skipped:
        print("glTF exporter lacks options:", skipped)
    os.makedirs(os.path.dirname(filepath), exist_ok=True)
    bpy.ops.export_scene.gltf(**{k: v for k, v in merged.items() if k in known})
    print(f"exported {filepath} ({os.path.getsize(filepath) / 1024:.0f} KB)")
