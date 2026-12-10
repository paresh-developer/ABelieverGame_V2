"""Print the node graph of a saved character's skin material (open blend/characters/<id>.blend first)."""
import bpy

body = next(o for o in bpy.data.objects if o.name.endswith(".body"))
mat = body.material_slots[0].material


def dump(nt, depth=0):
    pad = "  " * depth
    print(pad + "TREE", nt.name)
    for n in nt.nodes:
        extra = n.image.name if getattr(n, "image", None) else ""
        print(pad, " node", n.type, n.name, extra)
    for l in nt.links:
        print(pad, " link", l.from_node.name, l.from_socket.name, "->", l.to_node.name, l.to_socket.name)
    for n in nt.nodes:
        if n.type == "GROUP" and n.node_tree:
            dump(n.node_tree, depth + 1)


dump(mat.node_tree)
