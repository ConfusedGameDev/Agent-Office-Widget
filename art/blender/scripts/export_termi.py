"""Export Termi to assets/SK_Termi.glb (PRD §9.4). Run after build_all_termi.py.

One skinned mesh (COLOR_0 = vertex colour, alpha = tint mask; screen UVs on cell 0), the rig,
the socket empties and every clip as a glTF animation named after its Action.
"""
import os

import bpy

SCRIPTS = r"C:\Users\jorge\Documents\Jorge\Claude\Agent Office Widget\Agent-Office-Widget\art\blender\scripts"
REPO = os.path.dirname(os.path.dirname(os.path.dirname(SCRIPTS)))  # scripts -> blender -> art -> repo
OUT = os.path.join(REPO, "art", "export", "SK_Termi.glb")  # raw; tools/optimize-assets.ts writes assets/

if bpy.context.object and bpy.context.object.mode != "OBJECT":
    bpy.ops.object.mode_set(mode="OBJECT")

objs = list(bpy.data.collections["Termi"].objects)
for ob in bpy.context.view_layer.objects:
    ob.select_set(ob in objs)
bpy.context.view_layer.objects.active = bpy.data.objects["SK_Termi_Rig"]

# Rest pose for export; actions carry the motion.
arm = bpy.data.objects["SK_Termi_Rig"]
arm.animation_data.action = None
for pb in arm.pose.bones:
    pb.rotation_euler = (0, 0, 0)
    pb.location = (0, 0, 0)
bpy.context.scene.frame_set(0)

os.makedirs(os.path.dirname(OUT), exist_ok=True)
OPTS = dict(
    filepath=OUT,
    export_format="GLB",
    use_selection=True,
    export_yup=True,
    export_apply=False,
    export_vertex_color="ACTIVE",
    export_all_vertex_colors=False,
    export_normals=True,
    export_texcoord=True,
    export_materials="EXPORT",
    export_image_format="AUTO",
    export_skins=True,
    export_def_bones=False,
    export_animations=True,
    export_animation_mode="ACTIONS",
    export_force_sampling=True,
    export_frame_step=1,
    export_anim_single_armature=True,
    export_reset_pose_bones=True,
    export_extras=True,
)
# Exporter options drift between Blender versions: pass only the ones this build knows.
known = set(bpy.ops.export_scene.gltf.get_rna_type().properties.keys())
skipped = sorted(k for k in OPTS if k not in known)
if skipped:
    print("glTF exporter lacks options:", skipped)
bpy.ops.export_scene.gltf(**{k: v for k, v in OPTS.items() if k in known})
print(f"exported {OUT} ({os.path.getsize(OUT) / 1024:.0f} KB)")
