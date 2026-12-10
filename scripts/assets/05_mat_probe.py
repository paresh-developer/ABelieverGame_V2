"""List image textures, sizes and alpha wiring for each material of a character .blend."""
import bpy
def walk(nt, depth=0, seen=None):
    seen = seen or set()
    for n in nt.nodes:
        if n.type == "TEX_IMAGE" and n.image:
            print("   " * depth, "IMG", n.name, n.image.name, tuple(n.image.size), n.image.colorspace_settings.name)
        if n.type == "BSDF_PRINCIPLED":
            a = n.inputs["Alpha"]
            print("   " * depth, "PRINCIPLED alpha", a.default_value, "linked" if a.is_linked else "", [l.from_node.name for l in a.links])
        if n.type in ("MIX_SHADER", "BSDF_TRANSPARENT"):
            print("   " * depth, n.type, n.name)
        if n.type == "GROUP" and n.node_tree and n.node_tree.name not in seen:
            seen.add(n.node_tree.name)
            print("   " * depth, "GROUP", n.node_tree.name)
            walk(n.node_tree, depth + 1, seen)
for m in bpy.data.materials:
    if not m.users or not m.node_tree:
        continue
    print("MAT", m.name, "blend", getattr(m, "blend_method", None), getattr(m, "surface_render_method", None))
    walk(m.node_tree)
eye = bpy.data.objects.get("arjun.high-poly")
if eye:
    import bmesh
    bm = bmesh.new(); bm.from_mesh(eye.data)
    bm.verts.ensure_lookup_table()
    print("eye islands", len(bm.verts), "faces", len(bm.faces))
