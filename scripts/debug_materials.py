import bpy, os
out = os.path.join(os.path.dirname(bpy.data.filepath), "..", "debug_materials.txt")
with open(out, "w") as f:
    for ob in bpy.data.objects:
        f.write(f"OBJ {ob.name} type={ob.type} mats={[s.material.name for s in ob.material_slots if s.material]}\n")
    for mat in bpy.data.materials:
        if not mat.use_nodes:
            continue
        f.write(f"\nMAT {mat.name}\n")
        for n in mat.node_tree.nodes:
            extra = ""
            if n.type == "TEX_IMAGE" and n.image:
                extra = f" image={n.image.name} path={n.image.filepath}"
            if n.type == "GROUP" and n.node_tree:
                extra = f" group={n.node_tree.name} inputs={[i.name for i in n.inputs]}"
            f.write(f"  {n.type} {n.name}{extra}\n")
        for l in mat.node_tree.links:
            f.write(f"  LINK {l.from_node.name}.{l.from_socket.name} -> {l.to_node.name}.{l.to_socket.name}\n")
