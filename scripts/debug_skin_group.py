import bpy, os
out = os.path.join(os.path.dirname(bpy.data.filepath), "..", "logs", "debug_skin_group.txt")
mat = bpy.data.materials["Brahman.body"]
with open(out, "w") as f:
    def dump(nt, indent=""):
        f.write(f"{indent}TREE {nt.name}\n")
        for n in nt.nodes:
            extra = ""
            if n.type == "TEX_IMAGE" and n.image:
                extra = f" image={n.image.name}"
            if n.type in ("MIX", "MIX_RGB"):
                extra = f" blend={n.blend_type}"
            f.write(f"{indent}  {n.type} '{n.name}'{extra}\n")
        for l in nt.links:
            f.write(f"{indent}  LINK {l.from_node.name}.{l.from_socket.identifier} -> {l.to_node.name}.{l.to_socket.identifier}\n")
        for n in nt.nodes:
            if n.type == "GROUP" and n.node_tree:
                dump(n.node_tree, indent + "    ")
    dump(mat.node_tree)
