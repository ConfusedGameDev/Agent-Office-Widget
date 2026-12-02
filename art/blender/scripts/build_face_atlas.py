"""Termi's screen-face atlas (PRD §6): 256×256, 4×4 cells of 64 px, chosen at runtime by UV offset.

Run inside Blender: exec(open(r"<repo>/art/blender/scripts/build_face_atlas.py").read())
Creates image `T_Termi_Face`, saves it to art/textures/termi_face.png, maps the screen's UVs to
cell 0 and hooks the image into M_Termi_Screen (closest filtering, emissive).

Each face is drawn on a 32×32 grid and scaled ×2 (chunky PSX pixels). Cell index = row * 4 + col,
row 0 at the top. The renderer shows cell i with texture offset (col / 4, -row / 4).
"""
import os

import bpy
import numpy as np

# scripts -> blender -> art -> repo
REPO = os.path.dirname(os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))) if "__file__" in dir() else None
OUT = os.path.join(REPO or r"C:\Users\jorge\Documents\Jorge\Claude\Agent Office Widget\Agent-Office-Widget", "art", "textures", "termi_face.png")

# Order is the contract with the renderer (also written to assets.manifest.json).
FACES = [
    "neutral", "blink", "sleepy", "thinking",
    "typing", "reading", "question", "alert",
    "happy", "error", "sleeping", "nod",
    "reading_b", "focused", "off", "spare",
]

BG = (16, 30, 26)
SCAN = (11, 22, 19)
FG = (125, 255, 190)
GLOW = (40, 110, 84)

GLYPHS = {
    "?": [".###.", "#...#", "....#", "...#.", "..#..", ".....", "..#.."],
    "!": ["..#..", "..#..", "..#..", "..#..", "..#..", ".....", "..#.."],
    ">": ["#....", ".#...", "..#..", "...#.", "..#..", ".#...", "#...."],
    "_": [".....", ".....", ".....", ".....", ".....", ".....", "#####"],
    "z": ["#####", "...#.", "..#..", ".#...", "#####"],
    "x": ["#...#", ".#.#.", "..#..", ".#.#.", "#...#"],
    "^": ["..#..", ".#.#.", "#...#"],
}


class Face:
    def __init__(self):
        self.px = np.zeros((32, 32), dtype=np.uint8)  # 0 bg, 1 fg

    def rect(self, x, y, w, h):
        self.px[y : y + h, x : x + w] = 1
        return self

    def glyph(self, ch, x, y, scale=1):
        for r, row in enumerate(GLYPHS[ch]):
            for c, v in enumerate(row):
                if v == "#":
                    self.px[y + r * scale : y + (r + 1) * scale, x + c * scale : x + (c + 1) * scale] = 1
        return self

    def eyes(self, dx=0, dy=0, w=4, h=7):
        return self.rect(8 + dx, 8 + dy, w, h).rect(20 + dx, 8 + dy, w, h)

    def mouth(self, w=8, dy=0, x=None):
        return self.rect(x if x is not None else 16 - w // 2, 22 + dy, w, 2)


def draw(name):
    f = Face()
    if name == "neutral":
        f.eyes().mouth(6)
    elif name == "blink":
        f.rect(7, 13, 6, 2).rect(19, 13, 6, 2).mouth(6)
    elif name == "sleepy":
        f.rect(7, 11, 6, 2).rect(19, 11, 6, 2).rect(8, 13, 4, 2).rect(20, 13, 4, 2).mouth(4)
    elif name == "thinking":
        f.eyes(dx=2, dy=-3, w=3, h=5)
        for x in (10, 15, 20):
            f.rect(x, 22, 2, 2)
    elif name == "typing":
        f.glyph(">", 5, 9, 2).glyph("_", 16, 9, 2)
    elif name == "reading":
        f.eyes(dx=-3, dy=3, w=4, h=5).mouth(4, dy=2)
    elif name == "reading_b":
        f.eyes(dx=3, dy=3, w=4, h=5).mouth(4, dy=2)
    elif name == "question":
        f.glyph("?", 11, 5, 2)
        f.px[5:19, 11:21] |= 0  # keep shape; bottom dot already in glyph
    elif name == "alert":
        f.glyph("!", 11, 5, 2)
    elif name == "happy":
        f.glyph("^", 6, 9, 2).glyph("^", 18, 9, 2)
        f.rect(10, 20, 12, 2).rect(9, 18, 2, 2).rect(21, 18, 2, 2)
    elif name == "error":
        f.glyph("x", 6, 8, 2).glyph("x", 18, 8, 2).mouth(10, dy=1)
    elif name == "sleeping":
        f.rect(7, 13, 6, 2).rect(19, 13, 6, 2).glyph("z", 21, 20).glyph("z", 25, 15)
    elif name == "nod":
        f.glyph("^", 6, 11, 2).glyph("^", 18, 11, 2).mouth(6, dy=1)
    elif name == "focused":
        f.rect(7, 11, 6, 4).rect(19, 11, 6, 4).rect(6, 9, 7, 1).rect(19, 9, 7, 1).mouth(8, dy=1)
    elif name == "off":
        pass
    elif name == "spare":
        f.eyes().mouth(6)
    return f.px


def build_atlas():
    img = np.zeros((256, 256, 3), dtype=np.float32)
    for i, name in enumerate(FACES):
        row, col = divmod(i, 4)
        px = draw(name)
        cell = np.empty((32, 32, 3), dtype=np.float32)
        cell[:] = BG
        cell[1::2] = SCAN  # scanlines on odd rows
        if name != "off":
            # 1-px glow around the glyph, then the glyph.
            glow = np.zeros_like(px)
            for dy in (-1, 0, 1):
                for dx in (-1, 0, 1):
                    glow |= np.roll(np.roll(px, dy, 0), dx, 1)
            cell[(glow == 1) & (px == 0)] = GLOW
            cell[px == 1] = FG
        else:
            cell[:] = (8, 12, 11)
        big = cell.repeat(2, 0).repeat(2, 1)
        img[row * 64 : (row + 1) * 64, col * 64 : (col + 1) * 64] = big
    return img / 255.0


def to_blender_image(arr):
    name = "T_Termi_Face"
    old = bpy.data.images.get(name)
    if old:
        bpy.data.images.remove(old)
    im = bpy.data.images.new(name, 256, 256, alpha=False)
    # Set colour space BEFORE writing pixels: changing it afterwards reloads (and blanks) the buffer.
    im.colorspace_settings.name = "sRGB"
    rgba = np.ones((256, 256, 4), dtype=np.float32)
    rgba[..., :3] = arr[::-1]  # Blender images start at the bottom row
    im.pixels.foreach_set(rgba.ravel())
    im.update()
    os.makedirs(os.path.dirname(OUT), exist_ok=True)
    im.filepath_raw = OUT
    im.file_format = "PNG"
    im.save()
    return im


def map_screen_uvs():
    """Screen quad -> cell 0 (top-left): u in [0, .25], v in [.75, 1]."""
    ob = bpy.data.objects.get("screen")
    if not ob:
        return
    me = ob.data
    uv = me.uv_layers.get("UVMap") or me.uv_layers.new(name="UVMap")
    xs = [v.co.x for v in me.vertices]
    zs = [v.co.z for v in me.vertices]
    x0, x1, z0, z1 = min(xs), max(xs), min(zs), max(zs)
    for loop in me.loops:
        co = me.vertices[loop.vertex_index].co
        # Facing -Y: the viewer's left is +X, so u runs from +X to -X.
        u = (x1 - co.x) / (x1 - x0)
        v = (co.z - z0) / (z1 - z0)
        uv.data[loop.index].uv = (u * 0.25, 0.75 + v * 0.25)


def hook_material(im):
    mat = bpy.data.materials["M_Termi_Screen"]
    nt = mat.node_tree
    nt.nodes.clear()
    out = nt.nodes.new("ShaderNodeOutputMaterial")
    tex = nt.nodes.new("ShaderNodeTexImage")
    tex.image = im
    tex.interpolation = "Closest"
    em = nt.nodes.new("ShaderNodeEmission")
    em.inputs["Strength"].default_value = 1.0
    nt.links.new(tex.outputs["Color"], em.inputs["Color"])
    nt.links.new(em.outputs[0], out.inputs[0])


atlas = build_atlas()
image = to_blender_image(atlas)
map_screen_uvs()
hook_material(image)
print(f"face atlas: {len(FACES)} faces -> {OUT}")
