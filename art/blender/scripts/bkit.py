"""Small low-poly modelling kit shared by the office scripts.

A Builder collects primitives into one bmesh, painting each piece's corners with a vertex colour
(`Col`, sRGB hex in, linear stored; alpha = session-tint mask) and a material slot index.
Blender axes: +Z up, -Y = the model's front (glTF +Z, the renderer's camera side).
"""
import math

import bmesh
import bpy
from mathutils import Euler, Matrix, Vector


def lin(hex_or_rgb):
    if isinstance(hex_or_rgb, str):
        h = hex_or_rgb.lstrip("#")
        rgb = tuple(int(h[i : i + 2], 16) / 255 for i in (0, 2, 4))
    else:
        rgb = hex_or_rgb
    return tuple(c / 12.92 if c <= 0.04045 else ((c + 0.055) / 1.055) ** 2.4 for c in rgb)


class Builder:
    def __init__(self):
        self.bm = bmesh.new()
        self.col = self.bm.loops.layers.color.new("Col")

    # -- internals
    def _new(self, fn):
        before = set(self.bm.faces)
        fn()
        return [f for f in self.bm.faces if f not in before]

    def _xf(self, faces, center, rot):
        verts = list({v for f in faces for v in f.verts})
        if rot:
            m = Euler(tuple(math.radians(a) for a in rot), "XYZ").to_matrix()
            bmesh.ops.rotate(self.bm, cent=Vector(), matrix=m, verts=verts)
        bmesh.ops.translate(self.bm, vec=Vector(center), verts=verts)

    def _paint(self, faces, color, mat, tint):
        c = lin(color) + (1.0 if tint else 0.0,)
        for f in faces:
            f.material_index = mat
            for loop in f.loops:
                loop[self.col] = c

    def _done(self, faces, center, rot, color, mat, tint):
        self._xf(faces, center, rot)
        self._paint(faces, color, mat, tint)
        return faces

    # -- primitives (all centred on `center`, rotated by `rot` degrees XYZ about that centre)
    def box(self, size, center, color, bevel=0.0, seg=1, rot=None, mat=0, tint=False, taper=None):
        def fn():
            vs = bmesh.ops.create_cube(self.bm, size=1.0)["verts"]
            bmesh.ops.scale(self.bm, vec=Vector(size), verts=vs)
            if taper:  # shrink the top face: (x factor, y factor)
                for v in vs:
                    if v.co.z > 0:
                        v.co.x *= taper[0]
                        v.co.y *= taper[1]
            if bevel:
                edges = list({e for v in vs for e in v.link_edges})
                bmesh.ops.bevel(self.bm, geom=edges, offset=bevel, segments=seg, profile=0.5, affect="EDGES", clamp_overlap=True)

        return self._done(self._new(fn), center, rot, color, mat, tint)

    def cyl(self, r, h, center, color, seg=8, r2=None, rot=None, mat=0, tint=False):
        def fn():
            bmesh.ops.create_cone(self.bm, cap_ends=True, cap_tris=False, segments=seg, radius1=r, radius2=r if r2 is None else r2, depth=h)

        return self._done(self._new(fn), center, rot, color, mat, tint)

    def sphere(self, r, center, color, scale=(1, 1, 1), seg=8, rings=5, rot=None, mat=0, tint=False):
        def fn():
            vs = bmesh.ops.create_uvsphere(self.bm, u_segments=seg, v_segments=rings, radius=r)["verts"]
            bmesh.ops.scale(self.bm, vec=Vector(scale), verts=vs)

        return self._done(self._new(fn), center, rot, color, mat, tint)

    def dome(self, r, center, color, seg=8, rings=3, mat=0, tint=False):
        """Upper hemisphere with a flat bottom, base at center."""
        def fn():
            vs = bmesh.ops.create_uvsphere(self.bm, u_segments=seg, v_segments=rings * 2, radius=r)["verts"]
            low = [v for v in vs if v.co.z < -1e-5]
            bmesh.ops.delete(self.bm, geom=low, context="VERTS")
            edges = [e for e in self.bm.edges if e.is_boundary]
            bmesh.ops.holes_fill(self.bm, edges=edges, sides=0)

        return self._done(self._new(fn), center, None, color, mat, tint)

    def ico(self, r, center, color, scale=(1, 1, 1), subdiv=1, mat=0, tint=False):
        def fn():
            vs = bmesh.ops.create_icosphere(self.bm, subdivisions=subdiv, radius=r)["verts"]
            bmesh.ops.scale(self.bm, vec=Vector(scale), verts=vs)

        return self._done(self._new(fn), center, None, color, mat, tint)

    def plane(self, w, h, center, color, rot=None, mat=0, tint=False):
        """Quad in the XZ plane facing -Y (before `rot`)."""
        def fn():
            vs = bmesh.ops.create_grid(self.bm, x_segments=1, y_segments=1, size=0.5)["verts"]
            bmesh.ops.scale(self.bm, vec=Vector((w, h, 1)), verts=vs)
            bmesh.ops.rotate(self.bm, cent=Vector(), matrix=Matrix.Rotation(math.radians(90), 3, "X"), verts=vs)

        return self._done(self._new(fn), center, rot, color, mat, tint)

    def arc(self, r0, r1, z0, z1, a0, a1, color, seg=10, center=(0, 0, 0), mat=0, tint=False):
        """Solid ring sector between radii r0 < r1, heights z0..z1, angles a0..a1 (degrees from +X)."""
        def fn():
            rings = []
            for i in range(seg + 1):
                a = math.radians(a0 + (a1 - a0) * i / seg)
                c, s = math.cos(a), math.sin(a)
                rings.append([self.bm.verts.new((r * c, r * s, z)) for r, z in ((r0, z0), (r1, z0), (r1, z1), (r0, z1))])
            for i in range(seg):
                for k in range(4):
                    self.bm.faces.new((rings[i][k], rings[i][(k + 1) % 4], rings[i + 1][(k + 1) % 4], rings[i + 1][k]))
            self.bm.faces.new(rings[0])
            self.bm.faces.new(list(reversed(rings[-1])))

        faces = self._new(fn)
        bmesh.ops.recalc_face_normals(self.bm, faces=faces)
        return self._done(faces, center, None, color, mat, tint)

    # -- output
    def make(self, name, coll, mats, loc=(0, 0, 0), parent=None):
        self.bm.normal_update()
        me = bpy.data.meshes.get(name)
        if me:
            bpy.data.meshes.remove(me)
        me = bpy.data.meshes.new(name)
        self.bm.to_mesh(me)
        self.bm.free()
        me.color_attributes.active_color = me.color_attributes["Col"]
        # bmesh-made layers get no render colour; the glTF exporter reads that one for COLOR_0.
        me.color_attributes.render_color_index = me.color_attributes.active_color_index
        for m in mats:
            me.materials.append(m)
        for p in me.polygons:
            p.use_smooth = False
        ob = bpy.data.objects.new(name, me)
        coll.objects.link(ob)
        if parent:
            ob.parent = parent
        ob.location = loc
        return ob


def tris(ob):
    ob.data.calc_loop_triangles()
    return len(ob.data.loop_triangles)


def material(name, kind, color="#ffffff", strength=1.0, alpha=1.0, preview_tint="#f28c28"):
    """kind: 'vcol' (vertex colour, alpha = tint mask), 'emit', 'glass', 'flat'."""
    mat = bpy.data.materials.get(name) or bpy.data.materials.new(name)
    mat.use_nodes = True
    nt = mat.node_tree
    nt.nodes.clear()
    out = nt.nodes.new("ShaderNodeOutputMaterial")
    links = nt.links
    if kind == "emit":
        em = nt.nodes.new("ShaderNodeEmission")
        em.inputs["Color"].default_value = lin(color) + (1.0,)
        em.inputs["Strength"].default_value = strength
        links.new(em.outputs[0], out.inputs[0])
        return mat
    bsdf = nt.nodes.new("ShaderNodeBsdfPrincipled")
    bsdf.inputs["Roughness"].default_value = 0.8
    links.new(bsdf.outputs[0], out.inputs[0])
    if kind == "vcol":
        col = nt.nodes.new("ShaderNodeVertexColor")
        col.layer_name = "Col"
        rgb = nt.nodes.new("ShaderNodeRGB")
        rgb.outputs[0].default_value = lin(preview_tint) + (1.0,)
        mul = nt.nodes.new("ShaderNodeMix")
        mul.data_type = "RGBA"
        mul.blend_type = "MULTIPLY"
        mul.inputs["Factor"].default_value = 1.0
        mix = nt.nodes.new("ShaderNodeMix")
        mix.data_type = "RGBA"
        links.new(col.outputs["Color"], mul.inputs[6])
        links.new(rgb.outputs[0], mul.inputs[7])
        links.new(col.outputs["Alpha"], mix.inputs["Factor"])
        links.new(col.outputs["Color"], mix.inputs[6])
        links.new(mul.outputs[2], mix.inputs[7])
        links.new(mix.outputs[2], bsdf.inputs["Base Color"])
    else:
        bsdf.inputs["Base Color"].default_value = lin(color) + (1.0,)
    if kind == "glass":
        bsdf.inputs["Alpha"].default_value = alpha
        bsdf.inputs["Roughness"].default_value = 0.1
        for attr, val in (("surface_render_method", "BLENDED"), ("blend_method", "BLEND")):
            try:
                setattr(mat, attr, val)
            except (AttributeError, TypeError):
                pass
    return mat


def fresh_collection(name, parent=None):
    coll = bpy.data.collections.get(name)
    if coll:
        for ob in list(coll.all_objects):
            bpy.data.objects.remove(ob, do_unlink=True)
    else:
        coll = bpy.data.collections.new(name)
        (parent or bpy.context.scene.collection).children.link(coll)
    return coll
