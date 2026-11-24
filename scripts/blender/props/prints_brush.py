# The fingerprint kit, held (src/play2/tools/DustSheet.tsx): a round dusting brush (a soft dark head of
# fibre, a brass ferrule, a black lacquered handle) lying across the desk by a small glass jar of black
# powder, its lid off. Posed, lit, lined and exported as the other held items are (items_common.py).
#
#   <bpy python> scripts/blender/props/prints_brush.py            # renders and writes assets/items/brush.png, @2x, @3x
#   SAMPLES=24 <bpy python> scripts/blender/props/prints_brush.py --draft
import math
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from items_common import SIZE, Item, M, bpy, cyl, export, kit, paint, shoot, sphere, tube, turned  # noqa: E402


def brush():
    """A dusting brush lying across the desk, and a jar of powder standing behind it."""
    b = M.brass("ferrule", age=0.35, brushed=0.4, wear=0.7)
    lacquer = M.ebony("handle", gloss=0.85)
    fibre = M.felt("fibre", (0.15, 0.14, 0.14), nap=1.0)
    # The brush, along +x, lying on the desk (its axis a little above it), head to the left.
    ang = math.radians(-18)
    ca, sa = math.cos(ang), math.sin(ang)

    def at(x, z=0.17):
        return (x * ca, x * sa - 0.25, z)

    handle = turned([(0, 0), (0.075, 0), (0.095, 0.15), (0.085, 1.15), (0.06, 1.62), (0.07, 1.68), (0.05, 1.74), (0, 1.76)], lacquer, axis="X", name="handle")
    ferrule = turned([(0, 0), (0.12, 0), (0.135, 0.04), (0.13, 0.30), (0.11, 0.34), (0, 0.34)], b, axis="X", name="ferrule")
    # The head: a soft tuft of fibre swelling out of the ferrule to a full round dome, its surface fuzzed.
    head = turned([(0, 0), (0.125, 0), (0.2, -0.1), (0.29, -0.28), (0.33, -0.48), (0.31, -0.66), (0.22, -0.8), (0.1, -0.86), (0, -0.87)], fibre, axis="X", name="head", bevel=0)
    head.scale = (1.0, 1.0, 0.82)
    lumps = head.modifiers.new("lumps", "DISPLACE")
    tex = bpy.data.textures.new("fluff", "CLOUDS")
    tex.noise_scale = 0.01
    lumps.texture, lumps.strength = tex, 0.035
    paint(head, fibre)
    for ob, x0 in ((handle, -0.05), (ferrule, -0.38)):
        ob.location = (x0, 0, 0)
    head.location = (-0.36, 0, 0)
    brush_parts = [handle, ferrule, head]
    for ob in brush_parts:
        x, y, z = ob.location
        ob.location = (x * ca - 0.15, x * sa - 0.25, 0.17)
        ob.rotation_euler = (ob.rotation_euler[0], ob.rotation_euler[1], ob.rotation_euler[2] + ang)
    # The jar: a short glass pot, black powder two-thirds up inside it, its lid lying by it.
    glass = M.glass("jar", tint=(0.80, 0.86, 0.84), rim=0.25, density=0.2)
    jar = turned([(0, 0), (0.30, 0), (0.33, 0.03), (0.33, 0.52), (0.30, 0.56), (0.30, 0.62), (0.27, 0.62), (0.27, 0.58), (0.29, 0.55), (0.29, 0.06), (0, 0.06)], glass, location=(0.55, 0.42, 0), name="jar")
    powder = paint(cyl(0.285, 0.36, (0.55, 0.42, 0.06 + 0.18), name="powder", segments=40, bevel=0.0), M.felt("powder", (0.02, 0.018, 0.02), nap=0.4))
    lid = paint(cyl(0.33, 0.08, (1.18, 0.05, 0.04), name="lid", segments=48, bevel=0.015), M.brass("lid", age=0.5, brushed=0.6))
    return Item(brush_parts + [jar, powder, lid], roll=0, lean=36, tip=0, plain=[powder], margin=1.06)


if __name__ == "__main__":
    out = export.scratch("items")
    src = shoot(brush, os.path.join(out, "brush.png"))
    if "--draft" not in sys.argv:
        export.export(src, "assets/items/brush.png", sizes=(SIZE, SIZE), canvas=True)
    print(src)
